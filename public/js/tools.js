/* 小工具合集 · 纯前端本地工具（计算器 / 计时器 / 记事本 / 记账本） */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const main = document.querySelector('#main');
  const USER_ID = String((main && main.dataset.toolsUserId) || 'guest');
  const PREFIX = 'yx-tools-' + USER_ID + '-';
  function storageError(k) {
    const text = '保存失败：浏览器存储不可用或空间不足，请先备份内容并检查浏览器设置。';
    if (k === 'notes') { const el = $('#noteMeta'); if (el) el.textContent = text; }
    else if (k === 'ledger') { const el = $('#lgTip'); if (el) el.textContent = text; }
    else window.alert(text);
  }
  function validStored(k, v) {
    if (k === 'notes') return Array.isArray(v) && v.every((n) => n && typeof n.id === 'string' && typeof n.title === 'string' && typeof n.content === 'string' && Number.isFinite(Number(n.updatedAt)));
    if (k === 'ledger') return Array.isArray(v) && v.every((x) => x && typeof x.id === 'string' && ['income', 'expense'].includes(x.type) && Number.isFinite(Number(x.amount)) && Number(x.amount) > 0 && typeof x.category === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(String(x.date)) && typeof x.note === 'string');
    if (k === 'rates') return v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every((code) => RATE_ORDER.includes(code) && Number.isFinite(Number(v[code])) && Number(v[code]) > 0);
    return false;
  }
  const store = {
    get(k, d) {
      try {
        const raw = localStorage.getItem(PREFIX + k);
        if (!raw) return d;
        const v = JSON.parse(raw);
        return validStored(k, v) ? v : d;
      } catch (e) { return d; }
    },
    set(k, v) {
      if (!validStored(k, v)) { storageError(k); return false; }
      try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); return true; }
      catch (e) { storageError(k); return false; }
    },
  };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const fmtNum = (v) => String(Number(v.toPrecision(12)));
  const money = (n) => '¥' + Number(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  const workspace = $('#toolWorkspace');
  if (!workspace) return; // 游客页只展示卡片，不初始化任何工具

  /* ------------------------- 面板切换 ------------------------- */
  const grid = $('#toolsGrid');
  const NAMES = { calc: '计算器', timer: '计时器', notes: '记事本', ledger: '记账本' };
  function openTool(key) {
    if (!NAMES[key]) return;
    grid.hidden = true;
    workspace.hidden = false;
    $('#toolTitle').textContent = NAMES[key];
    $$('.tool-panel').forEach((p) => { p.hidden = p.id !== 'panel-' + key; });
    if (key === 'notes') renderNotes();
    if (key === 'ledger') renderLedger();
    window.scrollTo({ top: Math.max(0, workspace.getBoundingClientRect().top + window.scrollY - 88), behavior: 'smooth' });
  }
  $$('.tool-card').forEach((card) => {
    card.addEventListener('click', () => openTool(card.dataset.tool));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTool(card.dataset.tool); }
    });
  });
  $('#toolBack').addEventListener('click', () => {
    workspace.hidden = true;
    grid.hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  /* ------------------------- 分段切换 ------------------------- */
  function switchView(prefix, val) {
    $$('[data-' + prefix + '-view]').forEach((v) => { v.hidden = v.dataset[prefix + 'View'] !== val; });
  }
  $$('[data-seg]').forEach((seg) => {
    const name = seg.dataset.seg;
    seg.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn || !seg.contains(btn)) return;
      $$('button', seg).forEach((b) => b.classList.toggle('is-active', b === btn));
      if (name === 'calc') switchView('calc', btn.dataset.segVal);
      else if (name === 'timer') switchView('timer', btn.dataset.segVal);
      else if (name === 'ledgerType') { ledgerType = btn.dataset.type; fillCategories(); }
    });
  });

  /* ------------------------- 计算器 · 基础 ------------------------- */
  let expr = '';
  let justEval = false;
  const calcExpr = $('#calcExpr');
  const calcResult = $('#calcResult');

  function parseExpression(input) {
    let s = String(input).replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\s+/g, '');
    if (!s) throw new Error('先输入算式');
    if (!/^[0-9+\-*/().%]+$/.test(s)) throw new Error('只支持数字与 + - * / ( ) %');
    s = s.replace(/(\d+(?:\.\d+)?)%/g, '($1/100)');
    let i = 0;
    function expression() {
      let v = term();
      while (s[i] === '+' || s[i] === '-') { const op = s[i++]; const r = term(); v = op === '+' ? v + r : v - r; }
      return v;
    }
    function term() {
      let v = unary();
      while (s[i] === '*' || s[i] === '/') {
        const op = s[i++]; const r = unary();
        if (op === '/' && r === 0) throw new Error('不能除以 0');
        v = op === '*' ? v * r : v / r;
      }
      return v;
    }
    function unary() {
      if (s[i] === '-') { i++; return -unary(); }
      if (s[i] === '+') { i++; return unary(); }
      return primary();
    }
    function primary() {
      if (s[i] === '(') { i++; const v = expression(); if (s[i] !== ')') throw new Error('括号不匹配'); i++; return v; }
      const m = /^\d+(?:\.\d+)?/.exec(s.slice(i));
      if (!m) throw new Error('算式不完整');
      i += m[0].length;
      return Number(m[0]);
    }
    const val = expression();
    if (i !== s.length) throw new Error('算式不完整');
    if (!isFinite(val)) throw new Error('结果无效');
    return val;
  }

  function renderCalc() { calcExpr.textContent = expr || '0'; }
  function pushKey(k) {
    if (k === 'C') { expr = ''; justEval = false; calcResult.textContent = ''; renderCalc(); return; }
    if (k === 'back') { expr = expr.slice(0, -1); justEval = false; calcResult.textContent = ''; renderCalc(); return; }
    if (k === '=') {
      if (!expr) return;
      try {
        const v = parseExpression(expr);
        calcResult.textContent = '= ' + fmtNum(v);
        expr = fmtNum(v);
        justEval = true;
        renderCalc();
      } catch (err) { calcResult.textContent = err.message; }
      return;
    }
    if (justEval && /^[0-9.(]$/.test(k)) { expr = ''; calcResult.textContent = ''; }
    justEval = false;
    expr += k;
    renderCalc();
  }
  $('#calcKeys').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-key]');
    if (b) pushKey(b.dataset.key);
  });
  document.addEventListener('keydown', (e) => {
    if (workspace.hidden || $('#panel-calc').hidden) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const allowed = { '*': 1, '/': 1, '+': 1, '-': 1, '(': 1, ')': 1, '.': 1, '%': 1 };
    if (/^[0-9]$/.test(e.key)) { pushKey(e.key); e.preventDefault(); }
    else if (allowed[e.key]) { pushKey(e.key); e.preventDefault(); }
    else if (e.key === 'Enter' || e.key === '=') { pushKey('='); e.preventDefault(); }
    else if (e.key === 'Backspace') { pushKey('back'); e.preventDefault(); }
    else if (e.key === 'Escape') { pushKey('C'); e.preventDefault(); }
  });

  /* ------------------------- 计算器 · 汇率 ------------------------- */
  const RATE_ORDER = ['CNY', 'USD', 'EUR', 'HKD', 'JPY', 'GBP', 'AUD', 'CAD', 'SGD', 'CHF', 'KRW', 'TWD', 'MOP', 'THB', 'MYR', 'RUB', 'INR', 'VND'];
  const RATE_NAMES = {
    CNY: '人民币 CNY', USD: '美元 USD', EUR: '欧元 EUR', HKD: '港币 HKD', JPY: '日元 JPY',
    GBP: '英镑 GBP', AUD: '澳元 AUD', CAD: '加元 CAD', SGD: '新加坡元 SGD', CHF: '瑞士法郎 CHF',
    KRW: '韩元 KRW', TWD: '新台币 TWD', MOP: '澳门元 MOP', THB: '泰铢 THB', MYR: '马来西亚林吉特 MYR',
    RUB: '俄罗斯卢布 RUB', INR: '印度卢比 INR', VND: '越南盾 VND',
  };
  const RATE_DEFAULT = {
    CNY: 1, USD: 7.15, EUR: 7.78, HKD: 0.92, JPY: 0.048, GBP: 9.2, AUD: 4.72, CAD: 5.16,
    SGD: 5.36, CHF: 8.25, KRW: 0.0053, TWD: 0.223, MOP: 0.89, THB: 0.21, MYR: 1.63,
    RUB: 0.078, INR: 0.085, VND: 0.00028,
  };
  let rates = Object.assign({}, RATE_DEFAULT, store.get('rates', {}));

  function fillFxSelects() {
    ['#fxFrom', '#fxTo'].forEach((sel) => {
      $(sel).innerHTML = RATE_ORDER.map((c) => '<option value="' + c + '">' + esc(RATE_NAMES[c]) + '</option>').join('');
    });
    $('#fxFrom').value = 'USD';
    $('#fxTo').value = 'CNY';
  }
  function computeFx() {
    const amt = Number($('#fxAmount').value);
    const from = $('#fxFrom').value;
    const to = $('#fxTo').value;
    const rf = Number(rates[from]);
    const rt = Number(rates[to]);
    if ($('#fxAmount').value === '' || !isFinite(amt) || !rf || !rt) {
      $('#fxResult').textContent = '—';
      $('#fxRateLine').textContent = '';
      return;
    }
    $('#fxResult').textContent = (amt * rf / rt).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + to;
    $('#fxRateLine').textContent = '1 ' + from + ' ≈ ' + (rf / rt).toFixed(4) + ' ' + to + ' · 内置参考汇率，非实时行情';
  }
  function renderRates() {
    $('#fxRateList').innerHTML = RATE_ORDER.filter((c) => c !== 'CNY').map((c) =>
      '<label class="fx-rate-item"><span>' + esc(RATE_NAMES[c]) + '</span><input type="number" step="any" min="0" data-rate="' + c + '" value="' + Number(rates[c]) + '"></label>'
    ).join('');
  }
  fillFxSelects();
  renderRates();
  computeFx();
  $('#fxAmount').addEventListener('input', computeFx);
  $('#fxFrom').addEventListener('change', computeFx);
  $('#fxTo').addEventListener('change', computeFx);
  $('#fxSwap').addEventListener('click', () => {
    const a = $('#fxFrom').value;
    $('#fxFrom').value = $('#fxTo').value;
    $('#fxTo').value = a;
    computeFx();
  });
  $('#fxSaveRates').addEventListener('click', () => {
    const next = {};
    $$('#fxRateList [data-rate]').forEach((input) => {
      const v = Number(input.value);
      if (isFinite(v) && v > 0) next[input.dataset.rate] = v;
    });
    rates = Object.assign({ CNY: 1 }, next);
    store.set('rates', rates);
    renderRates();
    computeFx();
    const summary = $('#fxRateLine');
    summary.textContent = '汇率已保存在本机 · ' + summary.textContent;
  });
  $('#fxResetRates').addEventListener('click', () => {
    rates = Object.assign({}, RATE_DEFAULT);
    store.set('rates', rates);
    renderRates();
    computeFx();
  });

  /* ------------------------- 计算器 · 百分比 ------------------------- */
  function num(id) { const el = $(id); const v = Number(el.value); return el.value === '' || !isFinite(v) ? null : v; }
  function out(id, text) { $(id).textContent = text; }
  function computePct() {
    const a1 = num('#p1a'), b1 = num('#p1b');
    out('#p1out', a1 === null || b1 === null ? '—' : fmtNum(a1 * b1 / 100));
    const a2 = num('#p2a'), b2 = num('#p2b');
    out('#p2out', a2 === null || b2 === null || b2 === 0 ? '—' : fmtNum(a2 / b2 * 100) + ' %');
    const a3 = num('#p3a'), b3 = num('#p3b');
    out('#p3out', a3 === null || b3 === null ? '—' : fmtNum($('#p3op').value === 'up' ? a3 * (1 + b3 / 100) : a3 * (1 - b3 / 100)));
    const a4 = num('#p4a'), b4 = num('#p4b');
    out('#p4out', a4 === null || b4 === null || a4 === 0 ? '—' : (b4 >= a4 ? '+' : '') + fmtNum((b4 - a4) / a4 * 100) + ' %');
  }
  $$('.pct-list input, .pct-list select').forEach((el) => {
    el.addEventListener('input', computePct);
    el.addEventListener('change', computePct);
  });
  computePct();

  /* ------------------------- 计时器 · 秒表 ------------------------- */
  let swRunning = false, swBase = 0, swElapsed = 0, swTick = null;
  let swLaps = [];
  const swNow = () => swElapsed + (swRunning ? performance.now() - swBase : 0);
  function fmtMs(ms) {
    const t = Math.max(0, ms);
    return pad(Math.floor(t / 3600000)) + ':' + pad(Math.floor(t / 60000) % 60) + ':' + pad(Math.floor(t / 1000) % 60) + '.' + pad(Math.floor(t / 10) % 100);
  }
  function swRender() { $('#swDisplay').textContent = fmtMs(swNow()); }
  function renderLaps() {
    $('#lapBox').hidden = swLaps.length === 0;
    $('#lapList').innerHTML = swLaps.map((l, i) =>
      '<li><span>#' + (i + 1) + '</span><span>' + fmtMs(l.lap) + '</span><span>' + fmtMs(l.total) + '</span></li>'
    ).reverse().join('');
  }
  $('#swStart').addEventListener('click', () => {
    if (swRunning) {
      swElapsed = swNow();
      swRunning = false;
      clearInterval(swTick);
      $('#swStart').textContent = '继续';
      $('#swLap').disabled = true;
    } else {
      swBase = performance.now();
      swRunning = true;
      $('#swStart').textContent = '暂停';
      $('#swLap').disabled = false;
      clearInterval(swTick);
      swTick = setInterval(swRender, 33);
    }
    swRender();
  });
  $('#swLap').addEventListener('click', () => {
    const total = swNow();
    const prev = swLaps.length ? swLaps[swLaps.length - 1].total : 0;
    swLaps.push({ total, lap: total - prev });
    renderLaps();
  });
  $('#swReset').addEventListener('click', () => {
    swRunning = false; swElapsed = 0; swLaps = [];
    clearInterval(swTick);
    $('#swStart').textContent = '开始';
    $('#swLap').disabled = true;
    swRender(); renderLaps();
  });

  /* ------------------------- 计时器 · 倒计时 ------------------------- */
  let cdRunning = false, cdEndAt = 0, cdRemain = 0, cdTick = null;
  function cdInputMs() {
    const h = Math.max(0, Number($('#cdH').value) || 0);
    const m = Math.max(0, Number($('#cdM').value) || 0);
    const s = Math.max(0, Number($('#cdS').value) || 0);
    return (h * 3600 + m * 60 + s) * 1000;
  }
  function fmtCd(ms) {
    const t = Math.max(0, Math.ceil(ms / 1000));
    return pad(Math.floor(t / 3600)) + ':' + pad(Math.floor(t % 3600 / 60)) + ':' + pad(t % 60);
  }
  const cdNow = () => (cdRunning ? Math.max(0, cdEndAt - Date.now()) : cdRemain);
  function cdRender() { $('#cdDisplay').textContent = fmtCd(cdNow()); }
  function cdStop() { clearInterval(cdTick); cdTick = null; }
  function beep() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      [0, 0.28, 0.56].forEach((t) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.connect(g); g.connect(ctx.destination);
        o.type = 'sine'; o.frequency.value = 880;
        g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.2);
        o.start(ctx.currentTime + t);
        o.stop(ctx.currentTime + t + 0.22);
      });
      setTimeout(() => { try { ctx.close(); } catch (e) {} }, 1400);
    } catch (e) {}
  }
  function cdWatch() {
    cdStop();
    cdTick = setInterval(() => { if (cdNow() <= 0) cdFinish(); else cdRender(); }, 100);
  }
  function cdFinish() {
    cdRunning = false; cdRemain = 0; cdStop();
    $('#cdStart').textContent = '开始';
    $('#cdPause').textContent = '暂停';
    $('#cdPause').disabled = true;
    $('#cdStatus').textContent = '⏰ 时间到！';
    $('#cdStatus').classList.add('is-done');
    cdRender();
    beep();
  }
  $('#cdStart').addEventListener('click', () => {
    const ms = cdInputMs();
    if (ms <= 0) { $('#cdStatus').textContent = '请先设置一个大于 0 的时长'; return; }
    cdRemain = ms; cdEndAt = Date.now() + ms; cdRunning = true;
    $('#cdStart').textContent = '重新计时';
    $('#cdPause').textContent = '暂停';
    $('#cdPause').disabled = false;
    $('#cdStatus').textContent = '';
    $('#cdStatus').classList.remove('is-done');
    cdRender(); cdWatch();
  });
  $('#cdPause').addEventListener('click', () => {
    if (cdRunning) {
      cdRemain = cdNow(); cdRunning = false; cdStop();
      $('#cdPause').textContent = '继续';
      $('#cdStatus').textContent = '已暂停';
      cdRender();
    } else {
      if (cdRemain <= 0) return;
      cdEndAt = Date.now() + cdRemain; cdRunning = true;
      $('#cdPause').textContent = '暂停';
      $('#cdStatus').textContent = '';
      cdWatch();
    }
  });
  $('#cdReset').addEventListener('click', () => {
    cdRunning = false; cdStop();
    cdRemain = cdInputMs();
    $('#cdStart').textContent = '开始';
    $('#cdPause').textContent = '暂停';
    $('#cdPause').disabled = true;
    $('#cdStatus').textContent = '';
    $('#cdStatus').classList.remove('is-done');
    cdRender();
  });
  $$('.cd-inputs input').forEach((el) => el.addEventListener('input', () => {
    if (!cdRunning) { cdRemain = cdInputMs(); cdRender(); }
  }));
  $('#cdPresets').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-min]');
    if (!b) return;
    const min = Number(b.dataset.min);
    $('#cdH').value = Math.floor(min / 60);
    $('#cdM').value = min % 60;
    $('#cdS').value = 0;
    $$('#cdPresets button').forEach((x) => x.classList.toggle('is-active', x === b));
    if (!cdRunning) { cdRemain = cdInputMs(); cdRender(); }
  });

  /* ------------------------- 记事本 ------------------------- */
  let notes = store.get('notes', []);
  let activeNote = null;
  let noteTimer = null;
  function stamp(ts) {
    const d = new Date(ts);
    return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function renderNotes() {
    const q = ($('#noteSearch').value || '').trim().toLowerCase();
    const list = notes.filter((n) => !q || (String(n.title || '') + ' ' + String(n.content || '')).toLowerCase().indexOf(q) >= 0)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    $('#notesEmpty').hidden = list.length > 0;
    $('#notesList').innerHTML = list.map((n) =>
      '<li class="notes-item' + (n.id === activeNote ? ' is-active' : '') + '" data-note="' + esc(n.id) + '">' +
        '<strong>' + esc(n.title || '无标题') + '</strong>' +
        '<span>' + esc(String(n.content || '').replace(/\s+/g, ' ').slice(0, 42)) + '</span>' +
        '<small>' + stamp(n.updatedAt || Date.now()) + '</small>' +
      '</li>'
    ).join('');
  }
  function saveCurrent() {
    if (!activeNote) return;
    const n = notes.find((x) => x.id === activeNote);
    if (!n) return;
    n.title = $('#noteTitle').value;
    n.content = $('#noteBody').value;
    n.updatedAt = Date.now();
    return store.set('notes', notes);
  }
  function setEditor(n) {
    $('#noteTitle').value = n ? (n.title || '') : '';
    $('#noteBody').value = n ? (n.content || '') : '';
    $('#noteTitle').disabled = !n;
    $('#noteBody').disabled = !n;
    $('#noteSave').disabled = !n;
    $('#noteDelete').disabled = !n;
    $('#noteMeta').textContent = n ? '更新于 ' + stamp(n.updatedAt || Date.now()) + ' · ' + $('#noteBody').value.length + ' 字' : '未选择笔记';
  }
  function selectNote(id) {
    saveCurrent();
    activeNote = id;
    setEditor(notes.find((x) => x.id === id) || null);
    renderNotes();
  }
  function scheduleSave() {
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => {
      if (saveCurrent()) $('#noteMeta').textContent = '已自动保存 · ' + stamp(Date.now());
      renderNotes();
    }, 500);
  }
  $('#noteNew').addEventListener('click', () => {
    const n = { id: uid(), title: '', content: '', updatedAt: Date.now() };
    notes.push(n);
    if (!store.set('notes', notes)) { notes.pop(); return; }
    selectNote(n.id);
    $('#noteTitle').focus();
  });
  $('#noteSave').addEventListener('click', () => {
    if (saveCurrent()) $('#noteMeta').textContent = '已保存 · ' + stamp(Date.now());
    renderNotes();
  });
  $('#noteDelete').addEventListener('click', () => {
    if (!activeNote || !window.confirm('确定删除这条笔记吗？删除后无法恢复。')) return;
    const next = notes.filter((n) => n.id !== activeNote);
    if (!store.set('notes', next)) return;
    notes = next;
    activeNote = null;
    setEditor(null);
    renderNotes();
  });
  $('#noteTitle').addEventListener('input', scheduleSave);
  $('#noteBody').addEventListener('input', () => {
    $('#noteMeta').textContent = $('#noteBody').value.length + ' 字';
    scheduleSave();
  });
  $('#noteSearch').addEventListener('input', renderNotes);
  $('#notesList').addEventListener('click', (e) => {
    const li = e.target.closest('[data-note]');
    if (li) selectNote(li.dataset.note);
  });

  /* ------------------------- 记账本 ------------------------- */
  let entries = store.get('ledger', []);
  let ledgerType = 'expense';
  let tipTimer = null;
  const CATS = {
    expense: ['餐饮', '交通', '购物', '居住', '娱乐', '医疗', '学习', '人情', '其他'],
    income: ['工资', '奖金', '兼职', '理财', '报销', '红包', '其他'],
  };
  function fillCategories() {
    $('#lgCategory').innerHTML = CATS[ledgerType].map((c) => '<option value="' + esc(c) + '">' + esc(c) + '</option>').join('');
  }
  function fillMonths() {
    const sel = $('#lgMonth');
    const keep = sel.value || 'all';
    const months = Array.from(new Set(entries.map((e) => String(e.date || '').slice(0, 7)))).filter(Boolean).sort().reverse();
    sel.innerHTML = '<option value="all">全部</option>' + months.map((m) => '<option value="' + m + '">' + m + '</option>').join('');
    sel.value = keep === 'all' || months.indexOf(keep) >= 0 ? keep : 'all';
  }
  function filtered() {
    const m = $('#lgMonth').value;
    return entries.filter((e) => m === 'all' || String(e.date || '').slice(0, 7) === m)
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || (b.createdAt || 0) - (a.createdAt || 0));
  }
  function tip(text) {
    $('#lgTip').textContent = text;
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => { $('#lgTip').textContent = ''; }, 3200);
  }
  function renderLedger() {
    fillMonths();
    const list = filtered();
    const income = list.filter((x) => x.type === 'income').reduce((s, x) => s + Number(x.amount || 0), 0);
    const expense = list.filter((x) => x.type === 'expense').reduce((s, x) => s + Number(x.amount || 0), 0);
    $('#lgIncome').textContent = money(income);
    $('#lgExpense').textContent = money(expense);
    $('#lgBalance').textContent = money(income - expense);
    $('#lgIncomeMeta').textContent = list.filter((x) => x.type === 'income').length + ' 笔';
    $('#lgExpenseMeta').textContent = list.filter((x) => x.type === 'expense').length + ' 笔';
    $('#lgBalanceMeta').textContent = $('#lgMonth').value === 'all' ? '全部记录 · 收入 − 支出' : $('#lgMonth').value + ' · 收入 − 支出';

    const byCat = {};
    list.filter((x) => x.type === 'expense').forEach((x) => {
      const c = x.category || '其他';
      byCat[c] = (byCat[c] || 0) + Number(x.amount || 0);
    });
    const cats = Object.keys(byCat).map((c) => [c, byCat[c]]).sort((a, b) => b[1] - a[1]);
    const max = cats.length ? cats[0][1] : 0;
    $('#lgCatStats').innerHTML = cats.length
      ? cats.map((c) =>
          '<div class="lg-cat"><div class="lg-cat__top"><span>' + esc(c[0]) + '</span><strong>' + money(c[1]) + '</strong></div>' +
          '<div class="lg-cat__bar"><i style="width:' + Math.max(3, (c[1] / max) * 100).toFixed(1) + '%"></i></div></div>'
        ).join('')
      : '<p class="notes-empty">暂无支出记录</p>';

    $('#lgEmpty').hidden = list.length > 0;
    $('#lgList').innerHTML = list.map((x) =>
      '<li class="lg-item">' +
        '<span class="lg-item__date">' + esc(x.date || '') + '</span>' +
        '<span class="lg-item__cat">' + esc(x.category || '其他') + '</span>' +
        '<span class="lg-item__note">' + esc(x.note || '') + '</span>' +
        '<strong class="lg-item__amt ' + (x.type === 'income' ? 'is-income' : 'is-expense') + '">' +
          (x.type === 'income' ? '+' : '−') + money(x.amount) + '</strong>' +
        '<button type="button" class="lg-item__del" data-del="' + esc(x.id) + '" aria-label="删除这笔">×</button>' +
      '</li>'
    ).join('');
  }
  $('#lgAdd').addEventListener('click', () => {
    const amt = Number($('#lgAmount').value);
    if ($('#lgAmount').value === '' || !isFinite(amt) || amt <= 0) { tip('请输入大于 0 的金额'); return; }
    const item = {
      id: uid(), type: ledgerType, amount: Math.round(amt * 100) / 100,
      category: $('#lgCategory').value, date: $('#lgDate').value || today(),
      note: $('#lgNote').value.trim().slice(0, 60), createdAt: Date.now(),
    };
    entries.push(item);
    if (!store.set('ledger', entries)) { entries.pop(); return; }
    $('#lgAmount').value = '';
    $('#lgNote').value = '';
    tip('已记下' + (item.type === 'income' ? '收入' : '支出') + ' ' + money(item.amount));
    renderLedger();
  });
  $('#lgList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    const next = entries.filter((x) => x.id !== b.dataset.del);
    if (!store.set('ledger', next)) return;
    entries = next;
    renderLedger();
  });
  $('#lgMonth').addEventListener('change', renderLedger);
  $('#lgExport').addEventListener('click', () => {
    const list = filtered();
    if (!list.length) { tip('当前范围没有记录可导出'); return; }
    const rows = [['日期', '类型', '分类', '金额', '备注']].concat(list.map((x) => [
      x.date, x.type === 'income' ? '收入' : '支出', x.category, Number(x.amount).toFixed(2), x.note || '',
    ]));
    const csv = '\ufeff' + rows.map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = '记账本-' + today() + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  });

  /* ------------------------- 初始化 ------------------------- */
  $('#lgDate').value = today();
  fillCategories();
  renderLedger();
  renderNotes();
  if (notes.length) selectNote(notes.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0].id);
  swRender();
  renderLaps();
  cdRemain = cdInputMs();
  cdRender();
})();
