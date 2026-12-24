/* 生活账本 · 前端交互 */
(function () {
  'use strict';

  const initial = window.__LEDGER__;
  if (!initial) return;

  let state = initial;
  let filter = 'all';
  let txType = 'expense';
  let selectedCat = '';
  let editingId = '';

  const $ = (sel, ctx) => (ctx || document).querySelector(sel);

  function formatAmountInput(input) {
    if (!input) return;
    input.addEventListener('blur', () => {
      const value = String(input.value || '').trim().replace(/[,，\s]/g, '');
      if (/^\d+(\.\d{1,2})?$/.test(value)) input.value = Number(value).toFixed(2);
    });
  }
  formatAmountInput($('#txAmount'));
  formatAmountInput($('#budgetAmount'));
  const rawApi = window.yxApi;
  let retryBox = null;
  function showRetry(request) {
    if (!retryBox) {
      retryBox = document.createElement('div');
      retryBox.className = 'ledger-retry';
      retryBox.setAttribute('role', 'alert');
      document.body.appendChild(retryBox);
    }
    retryBox.innerHTML = '';
    const text = document.createElement('span');
    text.textContent = '请求失败，请检查网络后重试。';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-ghost btn-sm';
    button.textContent = '重试';
    button.addEventListener('click', () => { retryBox.remove(); retryBox = null; request(); });
    retryBox.appendChild(text);
    retryBox.appendChild(button);
  }
  function api(url, options) {
    const request = () => Promise.resolve()
      .then(() => rawApi(url, options))
      .catch(() => { showRetry(request); return { ok: false, message: '网络请求失败' }; });
    return request();
  }

  const fmt = (cents) =>
    (Number(cents || 0) / 100).toLocaleString('zh-CN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const esc = (value) =>
    String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));

  const catColor = (name) => {
    const found = (state.categories || []).find((item) => item.name === name);
    return found ? found.color : '#8592a3';
  };

  const todayStr = () => {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  };

  const defaultDate = () => {
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return state.month === currentMonth ? todayStr() : `${state.month}-01`;
  };

  /* ----------------------------- 渲染 ---------------------------------- */

  function render(data) {
    state = data;
    const picker = $('#monthPicker');
    if (picker) picker.value = state.month;
    const exportBtn = $('#exportBtn');
    if (exportBtn) exportBtn.href = '/api/ledger/export?month=' + state.month;
    renderStats();
    renderChart();
    renderCats();
    renderTx();
  }

  function renderStats() {
    const s = state.summary;
    const set = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    set('statIncome', '¥ ' + fmt(s.income));
    set('statExpense', '¥ ' + fmt(s.expense));
    set('statBalance', '¥ ' + fmt(s.balance));
    set('statIncomeCount', s.incomeCount || 0);
    set('statExpenseCount', s.expenseCount || 0);
    set(
      'balanceHint',
      s.balance >= 0 ? '略有盈余，继续保持' : '花得有点多，下月温柔一点'
    );

    const budgetEl = document.getElementById('statBudget');
    const bar = document.getElementById('budgetBar');
    const hint = document.getElementById('budgetHint');
    if (s.budget) {
      if (budgetEl) budgetEl.textContent = '¥ ' + fmt(s.budget);
      if (bar) bar.style.width = s.budgetPercent + '%';
      if (hint) {
        hint.textContent =
          s.expense > s.budget
            ? `超出预算 ¥${fmt(s.expense - s.budget)}`
            : `已用 ${s.budgetPercent}%，还余 ¥${fmt(s.budgetLeft)}`;
      }
    } else {
      if (budgetEl) budgetEl.textContent = '未设置';
      if (bar) bar.style.width = '0';
      if (hint) hint.textContent = '设一个数，给花钱一点边界';
    }
  }

  function renderChart() {
    const host = document.getElementById('trendChart');
    if (!host) return;
    const trend = state.trend || [];
    const hasData = trend.some((item) => item.income || item.expense);
    if (!trend.length || !hasData) {
      host.innerHTML = '<p class="chart-empty">还没有足够的数据，先记几笔吧。</p>';
      return;
    }

    const compact = window.innerWidth < 720;
    const W = compact ? 380 : 620;
    const H = compact ? 200 : 240;
    const padL = compact ? 14 : 46;
    const padR = compact ? 8 : 12;
    const padT = compact ? 12 : 14;
    const padB = compact ? 26 : 30;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const maxValue = Math.max(1, ...trend.map((item) => Math.max(item.income, item.expense)));
    const step = maxValue > 0 ? Math.pow(10, Math.floor(Math.log10(maxValue))) / 2 : 100;
    const niceMax = Math.max(step, Math.ceil((maxValue * 1.12) / step) * step);

    const groupW = innerW / trend.length;
    const barW = Math.min(22, groupW * 0.26);
    const gap = Math.min(6, groupW * 0.06);

    const yOf = (value) => padT + innerH - (value / niceMax) * innerH;

    const axisLabel = (value) => {
      const yuan = value / 100;
      if (yuan >= 10000) return (yuan / 10000).toFixed(yuan % 10000 === 0 ? 0 : 1) + '万';
      return Math.round(yuan).toLocaleString('zh-CN');
    };

    let grid = '';
    for (let i = 0; i <= 4; i += 1) {
      const y = padT + (innerH / 4) * i;
      const value = niceMax - (niceMax / 4) * i;
      grid += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="currentColor" stroke-opacity="0.09" stroke-dasharray="3 5" />`;
      if (!compact) {
        grid += `<text x="${padL - 8}" y="${y + 3.5}" text-anchor="end" font-size="10" fill="currentColor" fill-opacity="0.45">${axisLabel(
          value
        )}</text>`;
      }
    }

    let bars = '';
    trend.forEach((item, index) => {
      const cx = padL + groupW * index + groupW / 2;
      const incomeH = Math.max(item.income > 0 ? 2 : 0, (item.income / niceMax) * innerH);
      const expenseH = Math.max(item.expense > 0 ? 2 : 0, (item.expense / niceMax) * innerH);
      const label = item.month.slice(5) + '月';
      bars += `
        <g>
          <rect x="${cx - barW - gap / 2}" y="${padT + innerH - incomeH}" width="${barW}" height="${incomeH}" rx="4" fill="#128a5e" opacity="0.9">
            <title>${item.month} 收入 ¥${fmt(item.income)}</title>
          </rect>
          <rect x="${cx + gap / 2}" y="${padT + innerH - expenseH}" width="${barW}" height="${expenseH}" rx="4" fill="#d6455a" opacity="0.92">
            <title>${item.month} 支出 ¥${fmt(item.expense)}</title>
          </rect>
          <text x="${cx}" y="${H - 10}" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.5">${label}</text>
        </g>`;
    });

    host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="近六个月收支柱状图" style="color: var(--ink)">${grid}${bars}</svg>`;
  }

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderChart, 160);
  });

  function renderCats() {
    const host = document.getElementById('catList');
    const empty = document.getElementById('catEmpty');
    const insight = document.getElementById('catInsight');
    if (!host) return;
    const list = (state.summary.categories || []).filter((item) => item.type === 'expense');
    if (!list.length) {
      host.innerHTML = '';
      if (empty) empty.hidden = false;
      if (insight) insight.textContent = '';
      return;
    }
    if (empty) empty.hidden = true;
    if (insight) {
      insight.textContent = `本月支出最多的是「${list[0].name}」，占 ${list[0].percent}%。`;
    }
    host.innerHTML = list
      .map(
        (item) => `
      <li class="cat-row" style="--c:${item.color}">
        <span class="cat-row__dot"></span>
        <div class="cat-row__info">
          <div class="cat-row__top"><span>${esc(item.name)}</span><em>${item.percent}%</em></div>
          <div class="cat-row__bar"><i style="width:${item.percent}%"></i></div>
        </div>
        <span class="cat-row__amount">¥${fmt(item.amount)}</span>
      </li>`
      )
      .join('');
  }

  function renderTx() {
    const host = document.getElementById('txList');
    const empty = document.getElementById('txEmpty');
    if (!host) return;
    const list = (state.transactions || []).filter((tx) => filter === 'all' || tx.type === filter);

    host.innerHTML = list
      .map((tx) => {
        const color = catColor(tx.category);
        return `
        <li class="tx" data-id="${esc(tx.id)}" data-type="${tx.type}">
          <span class="tx__icon" style="color:${color};background:${color}1f">${esc(tx.category.slice(0, 1))}</span>
          <div class="tx__main">
            <strong>${esc(tx.note || tx.category)}</strong>
            <span>${esc(tx.date)} · ${esc(tx.category)}</span>
          </div>
          <span class="tx__amount tx__amount--${tx.type}">${tx.type === 'income' ? '+' : '−'}¥${fmt(tx.amount)}</span>
          <button class="tx__action" type="button" data-edit="${esc(tx.id)}">编辑</button>
          <button class="tx__action tx__action--danger" type="button" data-delete="${esc(tx.id)}">删除</button>
        </li>`;
      })
      .join('');

    if (empty) empty.hidden = list.length > 0;
  }

  /* ----------------------------- 提示 ---------------------------------- */

  let toastWrap = null;
  function toast(message, type) {
    if (!toastWrap) {
      toastWrap = document.createElement('div');
      toastWrap.className = 'toasts';
      document.body.appendChild(toastWrap);
    }
    const el = document.createElement('div');
    el.className = 'toast toast--' + (type === 'error' ? 'error' : 'success');
    el.innerHTML = `<span class="toast__dot"></span><span class="toast__text">${esc(message)}</span>`;
    toastWrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = '0.3s';
      setTimeout(() => el.remove(), 320);
    }, 3200);
  }

  /* ----------------------------- 弹窗 ---------------------------------- */

  const modals = Array.from(document.querySelectorAll('.modal'));

  function openModal(el) {
    modals.forEach((modal) => {
      if (modal !== el) modal.hidden = true;
    });
    el.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeModal(el) {
    if (!el) return;
    el.hidden = true;
    if (!modals.some((modal) => !modal.hidden)) document.body.style.overflow = '';
  }

  modals.forEach((modal) => {
    modal.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(modal));
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') modals.forEach((modal) => closeModal(modal));
  });

  /* ----------------------------- 记一笔 -------------------------------- */

  const txModal = document.getElementById('txModal');
  const txForm = document.getElementById('txForm');
  const txTypeSeg = document.getElementById('txType');
  const catPicker = document.getElementById('catPicker');
  const txError = document.getElementById('txError');

  function showError(message) {
    if (!txError) return;
    txError.textContent = message;
    txError.hidden = false;
  }

  function clearError() {
    if (txError) txError.hidden = true;
  }

  function renderCatPicker(type, selected) {
    if (!catPicker) return;
    const list = (state.categories || []).filter((item) => item.type === type);
    const exists = list.some((item) => item.name === selected);
    selectedCat = exists ? selected : list.length ? list[0].name : '';
    catPicker.innerHTML = list
      .map(
        (item) =>
          `<button type="button" class="cat-chip ${
            item.name === selectedCat ? 'is-active' : ''
          }" style="--c:${item.color}" data-cat="${esc(item.name)}">${esc(item.name)}</button>`
      )
      .join('');
  }

  function setTxType(type) {
    txType = type === 'income' ? 'income' : 'expense';
    if (txTypeSeg) {
      txTypeSeg.querySelectorAll('button').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.type === txType);
      });
    }
    renderCatPicker(txType, '');
  }

  function openTx(tx) {
    if (!txModal) return;
    clearError();
    editingId = tx ? tx.id : '';
    $('#txId').value = editingId;
    $('#txModalTitle').textContent = tx ? '编辑账单' : '记一笔';
    $('#txAmount').value = tx ? (Number(tx.amount) / 100).toFixed(2) : '';
    $('#txDate').value = tx ? tx.date : defaultDate();
    $('#txNote').value = tx ? tx.note || '' : '';
    setTxType(tx ? tx.type : 'expense');
    renderCatPicker(tx ? tx.type : 'expense', tx ? tx.category : '');
    openModal(txModal);
    setTimeout(() => $('#txAmount').focus(), 80);
  }

  if (txTypeSeg) {
    txTypeSeg.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-type]');
      if (btn) setTxType(btn.dataset.type);
    });
  }

  if (catPicker) {
    catPicker.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-cat]');
      if (!chip) return;
      selectedCat = chip.dataset.cat;
      catPicker.querySelectorAll('.cat-chip').forEach((item) => item.classList.toggle('is-active', item === chip));
    });
  }

  if (txForm) {
    txForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();
      const amount = $('#txAmount').value.trim();
      if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
        return showError('金额需要是大于 0 的数字，最多两位小数');
      }
      if (!selectedCat) return showError('先选一个分类吧');
      const date = $('#txDate').value;
      if (!date) return showError('选一个日期');

      const payload = {
        type: txType,
        amount,
        category: selectedCat,
        date,
        note: $('#txNote').value,
      };
      const submitBtn = $('#txSubmit');
      if (submitBtn) submitBtn.disabled = true;
      const res = await api(
        editingId ? '/api/ledger/transactions/' + editingId : '/api/ledger/transactions',
        { method: editingId ? 'PUT' : 'POST', body: JSON.stringify(payload) }
      );
      if (submitBtn) submitBtn.disabled = false;

      if (!res.ok) return showError(res.message || '保存失败');
      closeModal(txModal);
      render(res);
      toast(editingId ? '账单已更新' : '记下了一笔');
      editingId = '';
    });
  }

  const addBtn = document.getElementById('addTxBtn');
  if (addBtn) addBtn.addEventListener('click', () => openTx(null));

  const txList = document.getElementById('txList');
  if (txList) {
    txList.addEventListener('click', (e) => {
      const editBtn = e.target.closest('[data-edit]');
      if (editBtn) {
        const tx = (state.transactions || []).find((item) => item.id === editBtn.dataset.edit);
        if (tx) openTx(tx);
        return;
      }
      const delBtn = e.target.closest('[data-delete]');
      if (delBtn) {
        const tx = (state.transactions || []).find((item) => item.id === delBtn.dataset.delete);
        if (!tx) return;
        if (!window.confirm(`删除这笔「${tx.note || tx.category}」¥${fmt(tx.amount)}？`)) return;
        api('/api/ledger/transactions/' + tx.id, { method: 'DELETE' }).then((res) => {
          if (!res.ok) return toast(res.message || '删除失败', 'error');
          render(res);
          toast('已删除');
        });
      }
    });
  }

  /* ----------------------------- 筛选 / 月份 --------------------------- */

  const typeFilter = document.getElementById('typeFilter');
  if (typeFilter) {
    typeFilter.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-type]');
      if (!btn) return;
      filter = btn.dataset.type;
      typeFilter.querySelectorAll('button').forEach((item) => item.classList.toggle('is-active', item === btn));
      renderTx();
    });
  }

  const monthPicker = document.getElementById('monthPicker');
  if (monthPicker) {
    monthPicker.addEventListener('change', async () => {
      const month = monthPicker.value;
      if (!month) return;
      const res = await api('/api/ledger?month=' + encodeURIComponent(month));
      if (!res.ok) return toast(res.message || '加载失败', 'error');
      render(res);
    });
  }

  /* ----------------------------- 预算 ---------------------------------- */

  const budgetModal = document.getElementById('budgetModal');
  const budgetBtn = document.getElementById('budgetBtn');

  if (budgetBtn && budgetModal) {
    budgetBtn.addEventListener('click', () => {
      const input = document.getElementById('budgetAmount');
      if (input) input.value = state.summary.budget ? (state.summary.budget / 100).toFixed(2) : '';
      openModal(budgetModal);
      setTimeout(() => input && input.select(), 80);
    });
  }

  const budgetForm = document.getElementById('budgetForm');
  if (budgetForm) {
    budgetForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const amount = document.getElementById('budgetAmount').value.trim();
      if (amount && !/^\d+(\.\d{1,2})?$/.test(amount)) {
        return toast('请输入正确的预算金额', 'error');
      }
      const res = await api('/api/ledger/budget', {
        method: 'POST',
        body: JSON.stringify({ month: state.month, amount }),
      });
      if (!res.ok) return toast(res.message || '保存失败', 'error');
      closeModal(budgetModal);
      render(res);
      toast(amount && amount !== '0' ? '预算已设置' : '预算已取消');
    });
  }

  /* ----------------------------- 分类管理 ------------------------------- */

  const catModal = document.getElementById('catModal');
  const catManageBtn = document.getElementById('catManageBtn');
  const catError = document.getElementById('catError');

  function renderCatManage() {
    ['expense', 'income'].forEach((type) => {
      const host = document.getElementById(type === 'expense' ? 'catManageExpense' : 'catManageIncome');
      if (!host) return;
      host.innerHTML = (state.categories || [])
        .filter((item) => item.type === type)
        .map(
          (item) => `<li><span>${esc(item.name)}</span><button type="button" data-delcat="${esc(
            item.id
          )}" title="删除">×</button></li>`
        )
        .join('');
    });
  }

  if (catManageBtn && catModal) {
    catManageBtn.addEventListener('click', () => {
      renderCatManage();
      if (catError) catError.hidden = true;
      openModal(catModal);
    });
  }

  if (catModal) {
    catModal.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-delcat]');
      if (!btn) return;
      const id = btn.dataset.delcat;
      const cat = (state.categories || []).find((item) => item.id === id);
      if (!cat) return;
      if (!window.confirm(`删除分类「${cat.name}」？`)) return;
      const res = await api('/api/ledger/categories/' + id, { method: 'DELETE' });
      if (!res.ok) {
        if (catError) {
          catError.textContent = res.message || '删除失败';
          catError.hidden = false;
        }
        return;
      }
      state.categories = res.categories;
      renderCatManage();
      renderCatPicker(txType, selectedCat);
      toast('分类已删除');
    });
  }

  const catForm = document.getElementById('catForm');
  if (catForm) {
    catForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (catError) catError.hidden = true;
      const name = document.getElementById('catNewName').value.trim();
      const type = document.getElementById('catNewType').value;
      if (!name) {
        if (catError) {
          catError.textContent = '分类名称不能为空';
          catError.hidden = false;
        }
        return;
      }
      const res = await api('/api/ledger/categories', {
        method: 'POST',
        body: JSON.stringify({ name, type }),
      });
      if (!res.ok) {
        if (catError) {
          catError.textContent = res.message || '添加失败';
          catError.hidden = false;
        }
        return;
      }
      document.getElementById('catNewName').value = '';
      state.categories = res.categories;
      renderCatManage();
      renderCatPicker(txType, selectedCat);
      toast('分类已添加');
    });
  }

  /* ----------------------------- 启动 ---------------------------------- */

  render(state);
})();
