'use strict';
(function () {
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* -------------------------- 倒计时 -------------------------- */
  var timers = Array.prototype.slice.call(document.querySelectorAll('[data-countdown]'));
  timers.forEach(function (el) {
    var openAt = new Date(el.getAttribute('data-open-at') || '').getTime();
    var serverNow = Number(el.getAttribute('data-server-now')) || Date.now();
    if (!Number.isFinite(openAt)) return;
    var offset = serverNow - Date.now();
    var lastDays = null;
    var finished = false;

    var numNodes = {
      d: el.querySelector('[data-unit="d"]'),
      h: el.querySelector('[data-unit="h"]'),
      m: el.querySelector('[data-unit="m"]'),
      s: el.querySelector('[data-unit="s"]'),
    };
    var live = el.querySelector('[data-cd-live]');

    function pad(n) { return String(n).padStart(2, '0'); }

    function tick() {
      var remaining = Math.max(0, openAt - (Date.now() + offset));
      if (remaining <= 0) {
        if (finished) return;
        finished = true;
        el.textContent = '已到期 · 去拆封';
        el.classList.add('is-due');
        var btn = document.querySelector('[data-open-btn]');
        if (btn && !reduceMotion) btn.classList.add('is-pulse');
        return;
      }
      var totalSec = Math.floor(remaining / 1000);
      var days = Math.floor(totalSec / 86400);
      var hours = Math.floor((totalSec % 86400) / 3600);
      var mins = Math.floor((totalSec % 3600) / 60);
      var secs = totalSec % 60;
      if (numNodes.d) numNodes.d.textContent = pad(days);
      if (numNodes.h) numNodes.h.textContent = pad(hours);
      if (numNodes.m) numNodes.m.textContent = pad(mins);
      if (numNodes.s) numNodes.s.textContent = pad(secs);
      if (lastDays !== null && days !== lastDays && live) {
        live.textContent = '还剩 ' + days + ' 天';
      }
      lastDays = days;
    }
    tick();
    window.setInterval(tick, 1000);
  });

  /* -------------------------- 拆封 -------------------------- */
  var openForm = document.querySelector('[data-open-form]');
  if (openForm) {
    var openBtn = openForm.querySelector('[data-open-btn]');
    var errBox = document.querySelector('[data-cap-error]');
    var seal = document.querySelector('[data-cap-seal]');
    var body = document.querySelector('[data-cap-body]');
    var statusText = document.querySelector('[data-open-status]');

    function showError(msg) {
      if (!errBox) return;
      errBox.textContent = msg || '拆封失败，请稍后再试。';
      errBox.hidden = false;
    }

    openForm.addEventListener('submit', function (event) {
      event.preventDefault();
      if (openBtn) {
        openBtn.disabled = true;
        openBtn.classList.add('is-loading');
        openBtn.classList.remove('is-pulse');
        openBtn.textContent = '拆封中…';
      }
      if (errBox) errBox.hidden = true;
      var token = openForm.querySelector('[name="_csrf"]');
      var bodyData = new URLSearchParams();
      if (token) bodyData.set('_csrf', token.value);

      fetch(openForm.action, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'X-Requested-With': 'fetch',
          'Accept': 'application/json',
        },
        body: bodyData.toString(),
      }).then(function (res) {
        return res.json().catch(function () { return null; }).then(function (data) {
          if (!res.ok || !data || !data.ok) {
            throw new Error(data && data.message ? data.message : '还没到时间');
          }
          return data;
        });
      }).then(function (data) {
        var view = data.capsule || {};
        if (seal) seal.classList.add('is-broken');
        if (body) {
          body.textContent = view.content || '';
          body.classList.add('is-visible');
          body.hidden = false;
        }
        if (statusText) statusText.textContent = '时间到了。这封信现在属于你了。';
        if (openBtn) {
          openBtn.textContent = '已拆封';
          openBtn.disabled = true;
          openBtn.classList.remove('is-loading');
        }
      }).catch(function (err) {
        showError(err && err.message ? err.message : '拆封失败，请稍后再试。');
        if (openBtn) {
          openBtn.disabled = false;
          openBtn.classList.remove('is-loading');
          openBtn.textContent = '拆开看看';
        }
      });
    });
  }

  /* -------------------------- 写信页 -------------------------- */
  var composeForm = document.querySelector('[data-compose-form]');
  if (composeForm) {
    var textarea = composeForm.querySelector('[name="content"]');
    var titleInput = composeForm.querySelector('[name="title"]');
    var counter = composeForm.querySelector('[data-count]');
    var scopeHidden = composeForm.querySelector('[name="scope"]');
    var scopeRadios = Array.prototype.slice.call(composeForm.querySelectorAll('[name="scope-radio"]'));
    var guides = Array.prototype.slice.call(document.querySelectorAll('[data-guide]'));
    var clearBtn = document.querySelector('[data-clear-guides]');
    var anonWrap = document.querySelector('[data-anon-wrap]');
    var dateInput = composeForm.querySelector('[name="openAt"]');
    var maxContent = Number(composeForm.getAttribute('data-max') || 5000);
    var guideSentences = guides.map(function (btn) { return btn.getAttribute('data-guide').trim(); });
    var scopeConfig = {
      private: { max: Number(composeForm.getAttribute('data-private-max') || 5000), minDate: composeForm.getAttribute('data-private-min') || '' },
      public: { max: Number(composeForm.getAttribute('data-public-max') || 3000), minDate: composeForm.getAttribute('data-public-min') || '' },
    };

    function currentScope() {
      var checked = scopeRadios.find(function (r) { return r.checked; });
      return checked ? checked.value : 'private';
    }

    function stripGuideLines(text) {
      return text.split('\n').filter(function (line) {
        var trimmed = line.trim();
        return guideSentences.indexOf(trimmed) === -1;
      }).join('\n');
    }

    function updateGuides() {
      if (!textarea) return;
      var rest = stripGuideLines(textarea.value);
      var chosen = guides.filter(function (btn) { return btn.getAttribute('aria-pressed') === 'true'; })
        .map(function (btn) { return btn.getAttribute('data-guide').trim(); });
      var prefix = chosen.length ? chosen.join('\n') + '\n' : '';
      // 去掉 rest 开头多余空行，避免出现大片空白
      textarea.value = prefix + rest.replace(/^\n+/, '');
      updateCount();
    }

    function updateCount() {
      if (!textarea || !counter) return;
      var len = textarea.value.trim().length;
      counter.textContent = len + ' / ' + maxContent + ' 字';
      counter.classList.toggle('is-over', len > maxContent);
    }

    function syncScope() {
      var scope = currentScope();
      var cfg = scopeConfig[scope] || scopeConfig.private;
      maxContent = cfg.max;
      if (scopeHidden) scopeHidden.value = scope;
      if (dateInput && cfg.minDate) dateInput.min = cfg.minDate;
      if (anonWrap) anonWrap.hidden = scope !== 'public';
      updateCount();
    }

    guides.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var pressed = btn.getAttribute('aria-pressed') === 'true';
        btn.setAttribute('aria-pressed', pressed ? 'false' : 'true');
        updateGuides();
      });
    });

    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        guides.forEach(function (btn) { btn.setAttribute('aria-pressed', 'false'); });
        if (textarea) textarea.value = stripGuideLines(textarea.value).replace(/^\n+/, '');
        updateCount();
      });
    }

    if (textarea) textarea.addEventListener('input', updateCount);
    if (titleInput) {
      titleInput.addEventListener('input', function () {
        var limit = Number(composeForm.getAttribute('data-title-max') || 40);
        if (titleInput.value.length > limit) titleInput.value = titleInput.value.slice(0, limit);
      });
    }
    scopeRadios.forEach(function (radio) { radio.addEventListener('change', syncScope); });

    composeForm.addEventListener('submit', function (event) {
      var titleLen = titleInput ? titleInput.value.trim().length : 0;
      var contentLen = textarea ? textarea.value.trim().length : 0;
      if (contentLen > maxContent || contentLen < 2 || !titleLen || !dateInput || !dateInput.value) {
        event.preventDefault();
        var errBox = document.querySelector('[data-cap-error]');
        if (errBox) {
          errBox.textContent = contentLen > maxContent
            ? '正文超出字数上限，请删减后再封存。'
            : '请填好标题、正文（至少 2 字）与解封日期。';
          errBox.hidden = false;
        }
      }
    });

    syncScope();
    updateCount();
  }
})();
