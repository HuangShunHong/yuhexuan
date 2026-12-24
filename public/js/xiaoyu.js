/* 智能小雨 · 前端交互（迁移自 agent/web，已接入站点登录态与 CSRF） */
(function () {
  'use strict';

  var app = document.getElementById('xyApp');
  if (!app) return;

  var CAN_USE = app.dataset.canUse === '1';
  var ME = app.dataset.name || '你';
  var API = '/xiaoyu/api';
  var $ = function (s) { return document.querySelector(s); };
  var messagesEl = $('#xyMessages');
  var state = { sid: null, sessions: [], streaming: false };
  var sessionSeq = 0;
  var sessionsSeq = 0;
  var searchSeq = 0;
  var activeChat = null;

  function csrf() {
    var m = document.querySelector('meta[name="csrf-token"]');
    return m ? m.getAttribute('content') || '' : '';
  }

  function setStatus(text) {
    $('#xyStatus').textContent = text;
    $('#xyFoot').textContent = text;
  }

  async function api(path, opt) {
    opt = opt || {};
    opt.headers = Object.assign({ 'X-CSRF-Token': csrf() }, opt.headers || {});
    var res = await fetch(API + path, opt);
    var text = await res.text();
    var data = null;
    try { data = JSON.parse(text); } catch (e) { throw new Error(text || '请求失败'); }
    if (!res.ok) throw new Error((data && (data.error || data.message)) || text || '请求失败');
    return data;
  }

  /* ---------------- Markdown（先转义再渲染，防 XSS） ---------------- */
  var escMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return escMap[c]; }); }

  function md(src) {
    var s = esc(src || '');
    var codes = [];
    s = s.replace(/```([\w+-]*)\n?([\s\S]*?)```/g, function (_, lang, body) {
      var i = codes.length;
      codes.push('<pre><code>' + body.replace(/\n$/, '') + '</code></pre>');
      return '\u0000C' + i + '\u0000';
    });
    var spans = [];
    s = s.replace(/`([^`\n]+)`/g, function (_, body) {
      var i = spans.length;
      spans.push('<code>' + body + '</code>');
      return '\u0000S' + i + '\u0000';
    });
    s = s.replace(/^#{1,6} (.*)$/gm, '<h3>$1</h3>');
    s = s.replace(/^&gt;\s?(.*)$/gm, '<blockquote>$1</blockquote>');
    s = s.replace(/^---+$/gm, '<hr>');
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,，。]|$)/g, '$1<em>$2</em>');
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    s = s.replace(/(?:^|\n)((?:[-*+]\s.*\n?)+)/g, function (m, block) {
      var items = block.trim().split(/\n/).map(function (l) { return '<li>' + l.replace(/^[-*+]\s+/, '') + '</li>'; }).join('');
      return '\n<ul>' + items + '</ul>\n';
    });
    s = s.replace(/(?:^|\n)((?:\d+\.\s.*\n?)+)/g, function (m, block) {
      var items = block.trim().split(/\n/).map(function (l) { return '<li>' + l.replace(/^\d+\.\s+/, '') + '</li>'; }).join('');
      return '\n<ol>' + items + '</ol>\n';
    });
    s = s.replace(/(?:^|\n)(\|.*\|\n\|[\s:|-]+\|\n(?:\|.*\|\n?)*)/g, function (m, block) {
      var rows = block.trim().split(/\n/).filter(Boolean);
      if (rows.length < 2) return m;
      var cells = function (r) { return r.replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); }); };
      var head = cells(rows[0]).map(function (c) { return '<th>' + c + '</th>'; }).join('');
      var body = rows.slice(2).map(function (r) { return '<tr>' + cells(r).map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('');
      return '\n<table><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table>\n';
    });
    s = s.split(/\n{2,}/).map(function (p) {
      return p.startsWith('<') ? p : '<p>' + p.replace(/\n/g, '<br>') + '</p>';
    }).join('');
    s = s.replace(/\u0000C(\d+)\u0000/g, function (_, i) { return codes[+i]; });
    s = s.replace(/\u0000S(\d+)\u0000/g, function (_, i) { return spans[+i]; });
    return s;
  }

  /* ---------------- 渲染 ---------------- */
  function scrollDown(force) {
    var el = $('#xyThread');
    var near = el.scrollHeight - el.scrollTop - el.clientHeight < 180;
    if (force || near) el.scrollTop = el.scrollHeight;
  }

  function blockUser(text) {
    var box = document.createElement('div');
    box.className = 'xy-msg xy-msg--user';
    var who = document.createElement('div');
    who.className = 'xy-who';
    var av = document.createElement('span');
    av.className = 'xy-av';
    av.textContent = String(ME || '你').slice(0, 1);
    who.appendChild(av);
    who.appendChild(document.createTextNode(ME || '你'));
    var t = document.createElement('span');
    t.className = 'xy-time';
    t.textContent = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    who.appendChild(t);
    var body = document.createElement('div');
    body.className = 'xy-body';
    body.textContent = text;
    box.appendChild(who);
    box.appendChild(body);
    messagesEl.appendChild(box);
    return box;
  }

  function blockAssistant() {
    var box = document.createElement('div');
    box.className = 'xy-msg xy-msg--assistant';
    var who = document.createElement('div');
    who.className = 'xy-who';
    var av = document.createElement('span');
    av.className = 'xy-av xy-av--ai';
    av.textContent = '雨';
    who.appendChild(av);
    who.appendChild(document.createTextNode('小雨'));
    box.appendChild(who);
    var body = document.createElement('div');
    body.className = 'xy-body';
    box.appendChild(body);
    messagesEl.appendChild(box);
    return box;
  }

  function addThink(container) {
    var d = document.createElement('details');
    d.className = 'xy-think';
    d.innerHTML = '<summary>思考过程</summary><div class="xy-think__body"></div>';
    container.appendChild(d);
    return d.querySelector('.xy-think__body');
  }

  function addToolCall(container, name, args) {
    var el = document.createElement('div');
    el.className = 'xy-tool';
    el.innerHTML = '<div class="xy-tool__bar">🔧 <b>' + esc(name) + '</b><span class="xy-tool__st">running…</span></div><pre></pre>';
    el.querySelector('pre').textContent = JSON.stringify(args || {});
    container.appendChild(el);
    return el;
  }

  function addToolResult(container, text) {
    var el = document.createElement('div');
    el.className = 'xy-tool xy-tool--ok';
    el.innerHTML = '<div class="xy-tool__bar">✓ <b>output</b><span class="xy-tool__st">done</span></div><pre></pre>';
    el.querySelector('pre').textContent = text || '';
    container.appendChild(el);
    return el;
  }

  function addErr(container, text) {
    var el = document.createElement('div');
    el.className = 'xy-err';
    el.textContent = '⚠️ ' + text;
    container.appendChild(el);
    return el;
  }

  function welcome() {
    var d = document.createElement('div');
    d.className = 'xy-empty';
    d.innerHTML =
      '<b>你好，我是小雨 🌧️</b><br>' +
      '雨弦轻站的站内资料检索助手，只在站内找答案，并附上出处。<br><br>' +
      '试试这样问：<br>' +
      '· 「深秋清单里写了什么」 → 检索文章正文<br>' +
      '· 「北京有哪些值得去的景点」 → 路线知识库<br>' +
      '· 「试用期最长多久」 → 法规库，先建议后法条<br>' +
      '· 「小工具都有哪些」 → 站点功能说明<br>' +
      '· 「量子力学是什么」 → 站内未收录时如实说明' +
      (CAN_USE ? '' : '<br><br><span class="xy-empty__lock">🔒 登录后即可开始对话</span>');
    messagesEl.appendChild(d);
  }

  function renderHistory(list) {
    messagesEl.innerHTML = '';
    var real = (list || []).filter(function (m) { return m.role !== 'system'; });
    if (!real.length) { welcome(); return; }
    for (var i = 0; i < real.length; i++) {
      var m = real[i];
      if (m.role === 'user') {
        blockUser(m.content);
      } else if (m.role === 'assistant') {
        var box = blockAssistant();
        var body = box.querySelector('.xy-body');
        if (m.content) body.innerHTML += md(m.content);
      }
    }
    scrollDown(true);
  }

  /* ---------------- 会话列表 ---------------- */
  function fmtTime(s) {
    if (!s) return '';
    var d = new Date(s);
    if (isNaN(d)) return String(s).slice(0, 16);
    var now = new Date();
    var pad = function (n) { return String(n).padStart(2, '0'); };
    if (d.toDateString() === now.toDateString()) return pad(d.getHours()) + ':' + pad(d.getMinutes());
    return (d.getMonth() + 1) + '/' + d.getDate();
  }

  var searchHits = new Set();

  function renderSessions() {
    var box = $('#xyThreads');
    var q = ($('#xySearch').value || '').trim().toLowerCase();
    box.innerHTML = '';
    var list = state.sessions.filter(function (s) {
      return !q || String(s.title || '').toLowerCase().indexOf(q) >= 0 || searchHits.has(s.id);
    });
    if (!list.length) {
      var empty = document.createElement('div');
      empty.className = 'xy-threads-empty';
      empty.textContent = q ? '没有匹配的对话' : (CAN_USE ? '还没有对话，点上面新建一个' : '登录后可以查看历史对话');
      box.appendChild(empty);
      return;
    }
    list.forEach(function (s) {
      var el = document.createElement('div');
      el.className = 'xy-ti' + (s.id === state.sid ? ' is-active' : '');
      var title = document.createElement('div');
      title.className = 'xy-ti__t';
      title.textContent = s.title || '未命名对话';
      var meta = document.createElement('div');
      meta.className = 'xy-ti__m';
      meta.textContent = fmtTime(s.updated_at) + ' · ' + (s.count || 0) + ' 条';
      var del = document.createElement('button');
      del.className = 'xy-ti__del';
      del.type = 'button';
      del.textContent = '✕';
      del.title = '删除';
      del.onclick = async function (e) {
        e.stopPropagation();
        if (!confirm('删除这个对话？')) return;
        try { await api('/sessions/' + encodeURIComponent(s.id), { method: 'DELETE' }); } catch (err) { /* 已提示 */ }
        await loadSessions();
        if (s.id === state.sid) await newSession();
      };
      el.appendChild(title);
      el.appendChild(meta);
      el.appendChild(del);
      el.onclick = function () { openSession(s.id); closeDrawer(); };
      box.appendChild(el);
    });
  }

  async function loadSessions() {
    if (!CAN_USE) { renderSessions(); return; }
    var seq = ++sessionsSeq;
    try {
      var data = await api('/sessions');
      if (seq !== sessionsSeq) return;
      state.sessions = data.sessions || [];
      renderSessions();
    } catch (e) { if (seq === sessionsSeq) setStatus('会话列表加载失败'); }
  }

  async function openSession(id) {
    if (state.streaming) return;
    var seq = ++sessionSeq;
    state.sid = id;
    renderSessions();
    setStatus('loading…');
    try {
      var data = await api('/sessions/' + encodeURIComponent(id));
      if (seq !== sessionSeq) return;
      renderHistory(data.messages || []);
      var first = (data.messages || []).find(function (m) { return m.role === 'user'; });
      $('#xyTitle').textContent = first ? String(first.content).slice(0, 60) : (data.title || '对话');
      setStatus('ready');
    } catch (e) { if (seq === sessionSeq) setStatus('对话加载失败'); }
  }

  async function newSession(force) {
    if (state.streaming && !force) return;
    if (!CAN_USE) { renderHistory([]); return; }
    var seq = ++sessionSeq;
    try {
      var data = await api('/new', { method: 'POST' });
      if (seq !== sessionSeq) return;
      state.sid = data.id;
      $('#xyTitle').textContent = '新对话';
      renderHistory([]);
      await loadSessions();
      $('#xyInput').focus();
    } catch (e) { if (seq === sessionSeq) setStatus('新建对话失败'); }
  }

  /* ---------------- 发送 + SSE ---------------- */
  function cancelChat() {
    if (!activeChat) state.cancelPending = true;
    if (activeChat) activeChat.cancelled = true;
    if (activeChat && activeChat.controller) activeChat.controller.abort();
  }

  async function send(text) {
    text = (text || '').trim();
    if (state.streaming) { cancelChat(); return; }
    if (!text) return;
    if (!CAN_USE) { setStatus('请先登录'); return; }
    state.streaming = true; // 新建会话前也上锁，避免连点产生多个会话
    state.cancelPending = false;
    if (!state.sid) await newSession(true);
    if (state.cancelPending || !state.sid) {
      state.streaming = false;
      state.cancelPending = false;
      $('#xySend').disabled = false;
      $('#xySend').textContent = '发送';
      return;
    }

    var empty = messagesEl.querySelector('.xy-empty');
    if (empty) empty.remove();
    blockUser(text);
    scrollDown(true);

    var input = $('#xyInput');
    input.value = '';
    autoGrow();
    $('#xySend').disabled = false;
    $('#xySend').textContent = '停止';
    setStatus('thinking…');

    var box = blockAssistant();
    var body = box.querySelector('.xy-body');
    var thinkBody = null;
    var contentEl = null;
    var contentBuf = '';
    var reasoningBuf = '';
    var lastPaint = 0;

    var paint = function (force) {
      var now = performance.now();
      if (!force && now - lastPaint < 60) return;
      lastPaint = now;
      if (!contentEl) {
        contentEl = document.createElement('div');
        contentEl.className = 'xy-cursor';
        body.appendChild(contentEl);
      }
      contentEl.innerHTML = md(contentBuf);
      scrollDown(false);
    };

    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var chat = { controller: controller, cancelled: false, timer: null };
    activeChat = chat;
    var armTimeout = function () {
      if (chat.timer) clearTimeout(chat.timer);
      chat.timer = setTimeout(function () {
        if (!chat.cancelled) addErr(body, '响应超时（90 秒无数据），请重试。');
        cancelChat();
      }, 90000);
    };
    try {
      armTimeout();
      var res = await fetch(API + '/chat', {
        method: 'POST',
        signal: controller ? controller.signal : undefined,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf() },
        body: JSON.stringify({ session_id: state.sid, text: text })
      });
      if (!res.ok || !res.body) throw new Error((await res.text()) || '请求失败');

      var reader = res.body.getReader();
      var dec = new TextDecoder('utf-8');
      var buf = '';
      function consume(raw) {
        raw = raw.trim();
        if (raw.indexOf('data:') !== 0) return;
        var ev;
        try { ev = JSON.parse(raw.slice(5).trim()); } catch (e) { return; }
        if (ev.kind === 'reasoning') {
          if (!thinkBody) thinkBody = addThink(body);
          reasoningBuf += ev.text || '';
          thinkBody.textContent = reasoningBuf;
        } else if (ev.kind === 'text') {
          contentBuf += ev.text || '';
          paint(false);
        } else if (ev.kind === 'tool_call') {
          addToolCall(body, ev.name || 'tool', ev.args);
          scrollDown(false);
        } else if (ev.kind === 'tool_result') {
          addToolResult(body, ev.text || '');
          scrollDown(false);
        } else if (ev.kind === 'error') {
          addErr(body, ev.text || '未知错误');
        } else if (ev.kind === 'done') {
          if (ev.session_id) state.sid = ev.session_id;
          if (ev.title) $('#xyTitle').textContent = ev.title;
        }
      }
      while (true) {
        armTimeout();
        var part = await reader.read();
        if (part.done) break;
        buf += dec.decode(part.value, { stream: true });
        var idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          consume(buf.slice(0, idx));
          buf = buf.slice(idx + 2);
        }
      }
      buf += dec.decode();
      if (buf.trim()) consume(buf); // 最后一个事件可能没有空行结尾
      if (chat.cancelled) throw new Error('已停止生成');
      paint(true);
      if (contentEl) contentEl.classList.remove('xy-cursor');
      if (contentEl && !contentBuf.trim()) contentEl.remove();
      setStatus('ready');
    } catch (e) {
      paint(true);
      if (contentEl) contentEl.classList.remove('xy-cursor');
      if (e.name !== 'AbortError' || !chat.cancelled) addErr(body, '连接失败：' + e.message);
      setStatus(chat.cancelled ? '已停止' : 'error');
    } finally {
      if (chat.timer) clearTimeout(chat.timer);
      if (activeChat === chat) activeChat = null;
      state.streaming = false;
      $('#xySend').disabled = false;
      $('#xySend').textContent = '发送';
      input.focus();
      loadSessions();
    }
  }

  /* ---------------- 输入框 / 菜单 / 外观 ---------------- */
  var input = $('#xyInput');
  function autoGrow() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 180) + 'px';
  }
  input.addEventListener('input', autoGrow);
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(input.value); }
  });
  $('#xyComposer').addEventListener('submit', function (e) { e.preventDefault(); send(input.value); });
  $('#xyNew').onclick = function () { newSession(); closeDrawer(); };

  var searchTimer = null;
  $('#xySearch').addEventListener('input', function () {
    clearTimeout(searchTimer);
    var q = ($('#xySearch').value || '').trim();
    var seq = ++searchSeq;
    if (!q) { searchHits = new Set(); renderSessions(); return; }
    renderSessions();
    searchTimer = setTimeout(async function () {
      if (!CAN_USE) return;
      try {
        var d = await api('/search?q=' + encodeURIComponent(q));
        if (seq !== searchSeq) return;
        searchHits = new Set((d.results || []).map(function (r) { return r.id; }));
        renderSessions();
      } catch (e) { /* 忽略，保留当前列表 */ }
    }, 260);
  });

  function closeMenu() {
    $('#xyMenuPanel').classList.remove('is-on');
    $('#xyThemePanel').classList.remove('is-on');
  }
  $('#xyMore').onclick = function (e) {
    e.stopPropagation();
    $('#xyMenuPanel').classList.toggle('is-on');
    $('#xyThemePanel').classList.remove('is-on');
  };
  $('#xyMiNew').onclick = function () { newSession(); closeMenu(); };
  $('#xyMiExport').onclick = function () {
    if (state.sid) window.open(API + '/export/' + encodeURIComponent(state.sid), '_blank');
    else setStatus('先新建一个对话');
    closeMenu();
  };
  $('#xyMiTheme').onclick = function () {
    $('#xyMenuPanel').classList.remove('is-on');
    $('#xyThemePanel').classList.toggle('is-on');
  };

  var THEMES = [
    { id: 'night', name: '素白', bg: '#ffffff' },
    { id: 'ink', name: '浅灰', bg: '#f6f7f9' },
    { id: 'navy', name: '晴蓝', bg: '#eef4fd' },
    { id: 'green', name: '竹青', bg: '#edf6f3' },
    { id: 'plum', name: '藕紫', bg: '#f4f1f8' },
    { id: 'paper', name: '宣纸', bg: '#fbf9f4' }
  ];
  function getTheme() {
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem('xy_theme') || '{}') || {}; } catch (e) { saved = {}; }
    if (!saved.id) saved.id = 'night';
    return saved;
  }
  function applyTheme() {
    var id = getTheme().id || 'night';
    var th = THEMES.find(function (t) { return t.id === id; }) || THEMES[0];
    app.style.setProperty('--xy-bg', th.bg);
    app.classList.toggle('xy-app--light', th.id === 'paper');
    document.querySelectorAll('#xyThemeGrid .xy-sw').forEach(function (el) {
      el.classList.toggle('is-on', el.dataset.id === id);
    });
  }
  (function buildThemes() {
    var grid = $('#xyThemeGrid');
    THEMES.forEach(function (t) {
      var d = document.createElement('div');
      d.className = 'xy-sw';
      d.dataset.id = t.id;
      d.style.background = t.bg;
      d.title = t.name;
      d.onclick = function () {
        try { localStorage.setItem('xy_theme', JSON.stringify({ id: t.id })); } catch (e) { /* 忽略 */ }
        applyTheme();
      };
      grid.appendChild(d);
    });
  })();

  document.addEventListener('click', function (e) {
    if (e.target.closest('#xyMenuPanel') || e.target.closest('#xyThemePanel') || e.target.closest('#xyMore')) return;
    closeMenu();
  });

  function closeDrawer() { document.body.classList.remove('xy-side-open'); }
  $('#xyMenuBtn').onclick = function (e) { e.stopPropagation(); document.body.classList.toggle('xy-side-open'); };
  $('#xyScrim').onclick = closeDrawer;
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closeDrawer(); closeMenu(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && CAN_USE) { e.preventDefault(); newSession(); }
  });

  /* ---------------- 启动 ---------------- */
  (async function boot() {
    applyTheme();
    try {
      var meta = await api('/meta');
      $('#xyChipModel').textContent = meta.model || '小雨';
      $('#xyVer').textContent = String(meta.version || 'agent').replace('xiaoyu-', 'v');
    } catch (e) { /* 无妨 */ }

    if (!CAN_USE) {
      renderHistory([]);
      renderSessions();
      setStatus('需要登录');
      return;
    }
    await loadSessions();
    if (state.sessions.length) await openSession(state.sessions[0].id);
    else await newSession();
    input.focus();
  })();
})();
