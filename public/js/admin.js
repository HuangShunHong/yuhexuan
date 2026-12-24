/* 后台脚本：Markdown 工具栏、预览、封面、移动侧栏 */
(function () {
  'use strict';

  const api = window.yxApi;

  /* ----------------------------- 移动侧栏 ------------------------------- */
  const side = document.getElementById('adminSide');
  const menuBtn = document.getElementById('adminMenuBtn');
  if (side && menuBtn) {
    menuBtn.addEventListener('click', () => side.classList.toggle('is-open'));
    document.addEventListener('click', (e) => {
      if (!side.classList.contains('is-open')) return;
      if (!side.contains(e.target) && !menuBtn.contains(e.target)) side.classList.remove('is-open');
    });
  }

  /* ----------------------------- 通知：选择发送对象 ----------------------- */
  const targetSeg = document.getElementById('notifyTargetSeg');
  const searchBox = document.getElementById('userSearchBox');
  if (targetSeg && searchBox) {
    const esc = (value) =>
      String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      }[c]));

    const input = document.getElementById('userSearchInput');
    const results = document.getElementById('userSearchResults');
    const selected = document.getElementById('selectedUsers');
    const hidden = document.getElementById('targetUserIds');
    const notifyForm = document.getElementById('notifyForm');
    const selectAllBtn = document.getElementById('selectAllNotifyUsers');
    const clearAllBtn = document.getElementById('clearAllNotifyUsers');
    const countEl = document.getElementById('notifySelectedCount');
    const users = Array.isArray(window.__notifyUsers) ? window.__notifyUsers : [];
    const chosen = new Map();
    let mode = 'all';

    function renderSelected() {
      hidden.value = Array.from(chosen.keys()).join(',');
      if (countEl) {
        countEl.textContent = chosen.size
          ? '已选 ' + chosen.size + ' 人'
          : '共 ' + filteredUsers().length + ' 人';
      }
      if (!chosen.size) {
        selected.hidden = true;
        selected.innerHTML = '';
        updateBulk();
        return;
      }
      selected.hidden = false;
      selected.innerHTML =
        '<div class="user-chips">' +
        Array.from(chosen.values())
          .map(
            (user) =>
              '<span class="user-chip">' + esc(user.displayName) +
              '<button type="button" data-remove="' + esc(user.id) + '" aria-label="移除">×</button></span>'
          )
          .join('') +
        '</div><button type="button" class="text-link" id="clearNotifyUsers">清空</button>';
      updateBulk();
    }

    function filteredUsers() {
      const keyword = input.value.trim().toLowerCase();
      if (!keyword) return users;
      return users.filter((user) =>
        (user.username + ' ' + user.displayName).toLowerCase().includes(keyword)
      );
    }

    function updateBulk() {
      if (!selectAllBtn) return;
      const list = filteredUsers();
      const all = list.length > 0 && list.every((user) => chosen.has(user.id));
      selectAllBtn.textContent = all ? '取消全选' : '全选';
      selectAllBtn.disabled = !list.length;
    }

    function renderResults() {
      const list = filteredUsers().slice(0, 50);
      results.innerHTML = list.length
        ? list
            .map(
              (user) =>
                '<button type="button" class="user-result' + (chosen.has(user.id) ? ' is-selected' : '') +
                '" data-id="' + esc(user.id) + '">' +
                '<span class="user-result__check">' + (chosen.has(user.id) ? '✓' : '') + '</span>' +
                '<span class="user-result__text"><strong>' + esc(user.displayName) + '</strong>' +
                '<small>@' + esc(user.username) + (user.role === 'admin' ? ' · 管理员' : '') + '</small></span>' +
                '</button>'
            )
            .join('')
        : '<p class="hint">没有找到用户</p>';
      if (countEl) {
        countEl.textContent = chosen.size
          ? '已选 ' + chosen.size + ' 人'
          : '共 ' + filteredUsers().length + ' 人';
      }
      updateBulk();
    }

    targetSeg.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-target]');
      if (!btn) return;
      mode = btn.dataset.target;
      targetSeg.querySelectorAll('button').forEach((item) => item.classList.toggle('is-active', item === btn));
      searchBox.hidden = mode !== 'pick';
      if (mode === 'pick') {
        renderResults();
        renderSelected();
        setTimeout(() => input.focus(), 50);
      } else {
        chosen.clear();
        input.value = '';
        results.innerHTML = '';
        renderSelected();
      }
    });

    input.addEventListener('input', renderResults);

    if (selectAllBtn) {
      selectAllBtn.addEventListener('click', () => {
        const list = filteredUsers();
        const all = list.length > 0 && list.every((user) => chosen.has(user.id));
        list.forEach((user) => {
          if (all) chosen.delete(user.id);
          else chosen.set(user.id, user);
        });
        renderSelected();
        renderResults();
      });
    }

    if (clearAllBtn) {
      clearAllBtn.addEventListener('click', () => {
        chosen.clear();
        renderSelected();
        renderResults();
      });
    }

    results.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-id]');
      if (!btn) return;
      const id = btn.dataset.id;
      const user = users.find((item) => item.id === id);
      if (!user) return;
      if (chosen.has(id)) chosen.delete(id);
      else chosen.set(id, user);
      renderSelected();
      renderResults();
    });

    selected.addEventListener('click', (e) => {
      if (e.target.id === 'clearNotifyUsers') {
        chosen.clear();
        renderSelected();
        renderResults();
        return;
      }
      const remove = e.target.closest('[data-remove]');
      if (!remove) return;
      chosen.delete(remove.dataset.remove);
      renderSelected();
      renderResults();
    });

    if (notifyForm) {
      notifyForm.addEventListener('submit', (e) => {
        if (mode === 'pick' && !chosen.size) {
          e.preventDefault();
          window.alert('请先搜索并选择至少一个用户，或者切换到「全部用户」。');
        }
      });
    }
  }

  /* ----------------------------- 用户备注 ------------------------------- */
  const noteModal = document.getElementById('noteModal');
  if (noteModal) {
    const noteForm = document.getElementById('noteForm');
    const noteUserName = document.getElementById('noteUserName');
    const noteInput = document.getElementById('noteInput');

    const closeNote = () => {
      noteModal.hidden = true;
    };

    document.querySelectorAll('.js-user-note').forEach((btn) => {
      btn.addEventListener('click', () => {
        noteForm.action = '/admin/users/' + encodeURIComponent(btn.dataset.id);
        noteUserName.textContent = btn.dataset.name || '';
        noteInput.value = btn.dataset.note || '';
        noteModal.hidden = false;
        setTimeout(() => noteInput.focus(), 60);
      });
    });

    noteModal.querySelectorAll('[data-close-note]').forEach((el) => {
      el.addEventListener('click', closeNote);
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !noteModal.hidden) closeNote();
    });
  }

  /* ----------------------------- 编辑器 --------------------------------- */
  const textarea = document.getElementById('editorContent');
  if (!textarea) return;

  const preview = document.getElementById('editorPreview');
  const previewToggle = document.getElementById('previewToggle');
  let previewing = false;
  let previewSeq = 0;

  function insert(before, after, placeholder) {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = textarea.value.slice(start, end) || placeholder || '';
    const text = before + selected + (after || '');
    textarea.setRangeText(text, start, end, 'end');
    textarea.focus();
    if (!selected && placeholder) {
      textarea.setSelectionRange(start + before.length, start + before.length + placeholder.length);
    }
  }

  function prefixLines(prefix) {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const value = textarea.value;
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const lineEnd = end + (value.slice(end).indexOf('\n') === -1 ? value.length - end : value.slice(end).indexOf('\n'));
    const block = value.slice(lineStart, lineEnd);
    const replaced = block
      .split('\n')
      .map((line) => (line.startsWith(prefix) ? line.slice(prefix.length) : prefix + line))
      .join('\n');
    textarea.setRangeText(replaced, lineStart, lineEnd, 'end');
    textarea.focus();
  }

  const handlers = {
    h2: () => prefixLines('## '),
    bold: () => insert('**', '**', '加粗文字'),
    italic: () => insert('*', '*', '斜体文字'),
    quote: () => prefixLines('> '),
    list: () => prefixLines('- '),
    code: () => insert('```\n', '\n```', '代码'),
    link: () => {
      const url = window.prompt('链接地址', 'https://');
      if (!url) return;
      insert('[', '](' + url + ')', '链接文字');
    },
    image: () => {
      const url = window.prompt('图片地址', 'https://');
      if (!url) return;
      insert('![', '](' + url + ')', '图片描述');
    },
  };

  document.querySelectorAll('[data-md]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fn = handlers[btn.dataset.md];
      if (fn) fn();
    });
  });

  async function togglePreview() {
    if (!preview) return;
    previewing = !previewing;
    if (previewing) {
      preview.innerHTML = '<p class="muted">正在渲染…</p>';
      preview.hidden = false;
      textarea.hidden = true;
      if (previewToggle) previewToggle.textContent = '编辑';
      const seq = ++previewSeq;
      try {
        const data = await api('/api/preview', {
          method: 'POST',
          body: JSON.stringify({ content: textarea.value }),
        });
        if (seq !== previewSeq || !previewing) return;
        if (data.ok) preview.innerHTML = data.html;
        else { preview.innerHTML = ''; preview.textContent = data.message || '预览失败'; }
      } catch (e) {
        if (seq === previewSeq && previewing) preview.innerHTML = '<p class="muted">预览请求失败，请重试。</p>';
      }
    } else {
      previewSeq += 1;
      preview.hidden = true;
      textarea.hidden = false;
      if (previewToggle) previewToggle.textContent = '预览';
      textarea.focus();
    }
  }

  if (previewToggle) previewToggle.addEventListener('click', togglePreview);

  /* ----------------------------- 发布状态 ------------------------------- */
  const statusSeg = document.getElementById('statusSeg');
  const statusInput = document.getElementById('statusInput');
  if (statusSeg && statusInput) {
    statusSeg.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-status]');
      if (!btn) return;
      statusInput.value = btn.dataset.status;
      statusSeg.querySelectorAll('button').forEach((item) => item.classList.toggle('is-active', item === btn));
    });
  }

  /* ----------------------------- 封面图 --------------------------------- */
  const coverFile = document.getElementById('coverFile');
  const coverInput = document.getElementById('coverInput');
  const coverPreview = document.getElementById('coverPreview');
  const coverClear = document.getElementById('coverClear');

  function setCover(url) {
    if (coverInput) coverInput.value = url || '';
    if (!coverPreview) return;
    coverPreview.innerHTML = '';
    if (url) {
      coverPreview.classList.add('has-image');
      const img = document.createElement('img');
      img.src = url;
      img.alt = '';
      coverPreview.appendChild(img);
    } else {
      coverPreview.classList.remove('has-image');
      coverPreview.appendChild(document.createTextNode('留空会显示渐变封面'));
    }
  }

  if (coverFile) {
    let uploadSeq = 0;
    coverFile.addEventListener('change', () => {
      const seq = ++uploadSeq;
      const file = coverFile.files && coverFile.files[0];
      if (!file) return;
      if (file.size > 3 * 1024 * 1024) {
        window.alert('图片太大，请控制在 3MB 以内');
        return;
      }
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const data = await api('/api/upload', {
            method: 'POST',
            body: JSON.stringify({ data: reader.result }),
          });
          if (seq !== uploadSeq) return;
          if (!data.ok) { window.alert(data.message || '上传失败'); return; }
          setCover(data.url);
        } catch (e) {
          if (seq === uploadSeq) window.alert('上传失败，请检查网络后重试。');
        }
      };
      reader.readAsDataURL(file);
    });
  }

  if (coverClear) coverClear.addEventListener('click', () => { uploadSeq += 1; setCover(''); });

  /* ----------------------------- 快捷键 --------------------------------- */
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      const form = document.getElementById('postForm');
      if (form) form.requestSubmit();
    }
  });

})();
