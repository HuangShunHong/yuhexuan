'use strict';

(function () {
  var csrfMeta = document.querySelector('meta[name="csrf-token"]');
  var csrf = csrfMeta ? csrfMeta.content : '';

  function make(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function timeAgo(iso) {
    var t = Date.parse(iso);
    if (!isFinite(t)) return '';
    var min = Math.floor(Math.max(0, Date.now() - t) / 60000);
    if (min < 1) return '刚刚';
    if (min < 60) return min + ' 分钟前';
    var h = Math.floor(min / 60);
    if (h < 24) return h + ' 小时前';
    var d = Math.floor(h / 24);
    if (d < 30) return d + ' 天前';
    return new Date(t).toLocaleDateString('zh-CN');
  }

  function replyNode(reply) {
    var li = make('li', 'gb-reply');
    var head = make('div', 'gb-reply__head');
    head.appendChild(make('strong', '', reply.name || '访客'));
    if (reply.role === 'admin') head.appendChild(make('span', 'badge badge--ok', '站长'));
    if (reply.anonymous) head.appendChild(make('span', 'badge', '匿名'));
    var time = make('time', '', timeAgo(reply.createdAt));
    if (reply.createdAt) time.setAttribute('datetime', reply.createdAt);
    head.appendChild(time);
    li.appendChild(head);
    li.appendChild(make('p', '', reply.content));
    return li;
  }

  document.querySelectorAll('[data-reply-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var block = btn.closest('[data-reply-for]');
      var form = block && block.querySelector('[data-reply-form]');
      if (!form) return;
      var open = form.hidden;
      form.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) {
        var ta = form.querySelector('textarea');
        if (ta) ta.focus();
      }
    });
  });

  document.querySelectorAll('[data-reply-form]').forEach(function (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var block = form.closest('[data-reply-for]');
      if (!block) return;
      var id = block.getAttribute('data-reply-for');
      var ta = form.querySelector('textarea[name="content"]');
      var err = form.querySelector('[data-reply-error]');
      var submit = form.querySelector('button[type="submit"]');
      var content = ta ? ta.value.trim() : '';

      if (content.length < 2 || content.length > 500) {
        if (err) {
          err.textContent = '回复要写 2 到 500 个字哦。';
          err.hidden = false;
        }
        return;
      }
      if (form.dataset.submitting === '1') return;
      form.dataset.submitting = '1';
      if (ta) ta.disabled = true;
      if (submit) submit.disabled = true;
      form.querySelectorAll('input[name="anonymous"]').forEach(function (input) { input.disabled = true; });
      if (err) {
        err.hidden = true;
        err.textContent = '';
      }

      var body = new URLSearchParams();
      body.set('content', content);
      var anon = form.querySelector('input[name="anonymous"]');
      if (anon && anon.checked) body.set('anonymous', '1');

      fetch('/guestbook/' + encodeURIComponent(id) + '/reply', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRF-Token': csrf,
        },
        body: body.toString(),
      })
        .then(function (res) {
          return res.json().catch(function () {
            return {
              ok: false,
              message: res.status === 403 ? '页面已失效，请刷新后重试。' : '服务暂时不可用，请刷新后重试。'
            };
          });
        })
        .then(function (data) {
          if (!data.ok) throw new Error(data.message || '回复失败');
          var list = block.querySelector('[data-reply-list]');
          if (!list) {
            list = make('ul', 'gb-reply-list');
            list.setAttribute('data-reply-list', '');
            var toggle = block.querySelector('[data-reply-toggle]');
            block.insertBefore(list, toggle || form);
          }
          if (list.querySelector('[data-reply-id="' + String(data.reply.id || '').replace(/"/g, '') + '"]')) return;
          var renderedReply = replyNode(data.reply);
          if (data.reply.id) renderedReply.setAttribute('data-reply-id', data.reply.id);
          list.appendChild(renderedReply);
          var mine = document.getElementById('my-message-' + id);
          if (mine) {
            var mineList = mine.querySelector('.my-message__replies');
            if (!mineList) {
              mineList = make('div', 'my-message__replies');
              mine.appendChild(mineList);
            }
            mineList.appendChild(make('p', 'my-message__reply', (data.reply.name || '访客') + '：' + data.reply.content));
            var count = mine.querySelector('[data-reply-count]');
            if (count) count.textContent = data.count + ' 条回复';
          }
          if (ta) ta.value = '';
          if (anon) anon.checked = false;
          form.hidden = true;
          var toggleBtn = block.querySelector('[data-reply-toggle]');
          if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false');
          var label = block.querySelector('[data-reply-toggle] span');
          if (label) label.textContent = '回复 · ' + data.count;
        })
        .catch(function (e) {
          if (err) {
            err.textContent = e.message || '回复失败，请稍后再试。';
            err.hidden = false;
          }
        })
        .then(function () {
          form.dataset.submitting = '0';
          if (ta) ta.disabled = false;
          if (submit) submit.disabled = false;
          form.querySelectorAll('input[name="anonymous"]').forEach(function (input) { input.disabled = false; });
        });
    });
  });
})();
