/* 雨弦轻站 · 全站脚本 */
(function () {
  'use strict';

  const csrfMeta = document.querySelector('meta[name="csrf-token"]');
  const CSRF = csrfMeta ? csrfMeta.content : '';

  /** 统一请求封装：自动带 CSRF，返回 JSON */
  async function api(url, options = {}) {
    const opts = { method: 'GET', ...options };
    opts.headers = { 'X-CSRF-Token': CSRF, ...(options.headers || {}) };
    if (opts.body && !(opts.body instanceof FormData)) {
      opts.headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(url, opts);
    let data = null;
    try {
      data = await res.json();
    } catch (e) {
      data = { ok: false, message: '网络开小差了，请稍后再试' };
    }
    if (!res.ok && data && !data.message) data.message = '请求失败（' + res.status + '）';
    return data;
  }
  window.yxApi = api;

  /* ----------------------------- 主题 ---------------------------------- */
  const root = document.documentElement;
  const themeBtn = document.getElementById('themeToggle');
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
      root.dataset.theme = next;
      try {
        localStorage.setItem('yx-theme', next);
      } catch (e) {}
    });
  }

  /* ----------------------------- 移动菜单 ------------------------------- */
  const menuBtn = document.getElementById('menuToggle');
  const header = document.getElementById('siteHeader');
  if (menuBtn && header) {
    const setMenu = (open) => {
      header.classList.toggle('is-open', open);
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      menuBtn.setAttribute('aria-label', open ? '收起菜单' : '展开菜单');
    };
    menuBtn.addEventListener('click', () => setMenu(!header.classList.contains('is-open')));
    header.querySelectorAll('.nav a').forEach((link) => {
      link.addEventListener('click', () => setMenu(false));
    });
    document.addEventListener('click', (e) => {
      if (header.classList.contains('is-open') && !header.contains(e.target)) setMenu(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && header.classList.contains('is-open')) { setMenu(false); menuBtn.focus(); }
    });
  }

  /* ----------------------------- 搜索浮层 ------------------------------- */
  const overlay = document.getElementById('searchOverlay');
  const searchToggle = document.getElementById('searchToggle');
  if (overlay && searchToggle) {
    const input = overlay.querySelector('input[name="q"]');
    const open = () => {
      overlay.hidden = false;
      document.body.style.overflow = 'hidden';
      setTimeout(() => input && input.focus(), 40);
    };
    const close = () => {
      overlay.hidden = true;
      document.body.style.overflow = '';
    };
    searchToggle.addEventListener('click', open);
    overlay.querySelectorAll('[data-close-search]').forEach((el) => el.addEventListener('click', close));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !overlay.hidden) close();
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        open();
      }
    });
  }

  /* ----------------------------- 提示 ---------------------------------- */
  const toasts = document.querySelectorAll('.toast');
  toasts.forEach((toast) => {
    const remove = () => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(12px)';
      toast.style.transition = '0.3s';
      setTimeout(() => toast.remove(), 320);
    };
    const closeBtn = toast.querySelector('[data-toast-close]');
    if (closeBtn) closeBtn.addEventListener('click', remove);
    setTimeout(remove, 4200);
  });

  /* ----------------------------- 回到顶部 / 进度 ------------------------- */
  const toTop = document.getElementById('toTop');
  const progress = document.getElementById('progressBar');
  let ticking = false;

  function onScroll() {
    const top = window.scrollY || document.documentElement.scrollTop;
    const height = document.documentElement.scrollHeight - window.innerHeight;
    if (progress) {
      progress.style.width = height > 0 ? Math.min(100, (top / height) * 100) + '%' : '0';
    }
    if (toTop) toTop.classList.toggle('is-visible', top > 480);
    ticking = false;
  }

  window.addEventListener(
    'scroll',
    () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(onScroll);
      }
    },
    { passive: true }
  );
  onScroll();

  if (toTop) {
    toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  }

  /* ----------------------------- 复制代码 / 链接 ------------------------ */
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise((resolve) => {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      let copied = false;
      try { copied = document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(area);
      if (!copied) { reject(new Error('复制失败')); return; }
      resolve();
    });
  }

  async function copyFeedback(btn, text, success) {
    const old = btn.textContent;
    try {
      await copyText(text);
      btn.textContent = success;
    } catch (e) {
      btn.textContent = '复制失败，请手动复制';
    }
    setTimeout(() => (btn.textContent = old), 2000);
  }

  document.querySelectorAll('.code-copy').forEach((btn) => {
    btn.addEventListener('click', () => {
      const block = btn.closest('.code-block');
      const code = block ? block.querySelector('code') : null;
      if (code) copyFeedback(btn, code.innerText, '已复制');
    });
  });

  document.querySelectorAll('[data-copy-link]').forEach((btn) => {
    btn.addEventListener('click', () => copyFeedback(btn, window.location.href, '已复制链接'));
  });

  /* ----------------------------- 表单确认 ------------------------------- */
  document.addEventListener('submit', (e) => {
    const form = e.target.closest('form[data-confirm]');
    if (form && !window.confirm(form.dataset.confirm)) e.preventDefault();
  });

  /* ----------------------------- 文章目录跟随 --------------------------- */
  const article = document.getElementById('articleBody');
  const tocLinks = Array.from(document.querySelectorAll('.toc__link'));
  if (article && tocLinks.length && 'IntersectionObserver' in window) {
    const map = new Map();
    tocLinks.forEach((link) => {
      const id = decodeURIComponent(link.getAttribute('href').slice(1));
      const target = document.getElementById(id);
      if (target) map.set(target, link);
    });
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            tocLinks.forEach((link) => link.classList.remove('is-active'));
            const link = map.get(entry.target);
            if (link) link.classList.add('is-active');
          }
        });
      },
      { rootMargin: '-96px 0px -68% 0px', threshold: 0 }
    );
    map.forEach((link, target) => observer.observe(target));
  }

  /* ----------------------------- 用户菜单外点关闭 ----------------------- */
  document.addEventListener('click', (e) => {
    document.querySelectorAll('details.user-menu[open]').forEach((menu) => {
      if (!menu.contains(e.target)) menu.removeAttribute('open');
    });
  });

  /* ----------------------------- 头像上传 ------------------------------- */
  const avatarFile = document.getElementById('avatarFile');
  if (avatarFile) {
    const hint = document.getElementById('avatarHint');
    avatarFile.addEventListener('change', async () => {
      const file = avatarFile.files && avatarFile.files[0];
      if (!file) return;
      if (file.size > 3 * 1024 * 1024) {
        if (hint) hint.textContent = '图片太大了，请控制在 3MB 以内';
        return;
      }
      if (hint) hint.textContent = '上传中…';
      const reader = new FileReader();
      reader.onload = async () => {
        const data = await api('/api/upload', {
          method: 'POST',
          body: JSON.stringify({ data: reader.result }),
        });
        if (!data.ok) {
          if (hint) hint.textContent = data.message || '上传失败';
          return;
        }
        const input = document.getElementById('avatarInput');
        if (input) input.value = data.url;
        const current = document.getElementById('avatarPreview');
        if (current && current.tagName === 'IMG') {
          current.src = data.url;
        } else if (current) {
          const img = document.createElement('img');
          img.className = 'avatar avatar-xl';
          img.id = 'avatarPreview';
          img.src = data.url;
          img.alt = '';
          current.replaceWith(img);
        }
        if (hint) hint.textContent = '已上传，记得点击「保存资料」';
      };
      reader.readAsDataURL(file);
    });
  }
  /* ----------------------------- 归档展开 / 收起 ------------------------ */
  const archiveToggle = document.getElementById('archiveToggle');
  const archiveList = document.getElementById('archiveList');
  if (archiveToggle && archiveList) {
    const allYears = () => Array.from(archiveList.querySelectorAll('details'));
    const syncLabel = () => {
      const years = allYears();
      archiveToggle.textContent = years.length && years.every((d) => d.open) ? '收起全部' : '展开全部';
    };
    archiveToggle.addEventListener('click', () => {
      const years = allYears();
      const shouldOpen = !years.every((d) => d.open);
      years.forEach((d) => { d.open = shouldOpen; });
      syncLabel();
    });
    archiveList.addEventListener('toggle', syncLabel, true);
    syncLabel();
  }

  /* ----------------------------- 标签筛选 ------------------------------ */
  const tagFilter = document.getElementById('tagFilter');
  const tagCloud = document.getElementById('tagCloud');
  const tagEmpty = document.getElementById('tagEmpty');
  if (tagFilter && tagCloud) {
    tagFilter.addEventListener('input', () => {
      const kw = tagFilter.value.trim().toLowerCase();
      let visible = 0;
      tagCloud.querySelectorAll('[data-tag]').forEach((el) => {
        const show = !kw || String(el.dataset.tag).includes(kw);
        el.hidden = !show;
        if (show) visible += 1;
      });
      if (tagEmpty) tagEmpty.hidden = visible > 0;
    });
  }

  /* ----------------------------- 旅行：路线预览与加载态 ----------------- */
  const travelForm = document.getElementById('travelForm');
  const escapeHtml = (text) =>
    String(text == null ? '' : text).replace(/[&<>"']/g, (ch) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])
    );

  if (travelForm) {
    const originInput = document.getElementById('travelOrigin');
    const destinationInput = document.getElementById('travelDestination');
    const preview = document.getElementById('routePreview');
    const remember = document.getElementById('rememberOrigin');
    let timer = null;
    let seq = 0;

    try {
      const saved = localStorage.getItem('yx-travel-origin');
      if (saved && originInput && !originInput.value) originInput.value = saved;
      if (saved && remember) remember.checked = true;
    } catch (e) {}

    document.querySelectorAll('.city-shortcut[data-city]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (originInput) originInput.value = btn.dataset.city || '';
        if (originInput) originInput.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });

    const locateBtn = document.getElementById('locateMe');
    if (locateBtn) {
      const resetLocate = (label, delay) => {
        locateBtn.textContent = label;
        setTimeout(() => { locateBtn.textContent = '定位当前城市'; locateBtn.disabled = false; }, delay || 2200);
      };
      const applyCity = (city, label) => {
        if (city && originInput) {
          originInput.value = city;
          originInput.dispatchEvent(new Event('change', { bubbles: true }));
          resetLocate(label || ('已定位：' + city), 2400);
        } else {
          resetLocate('未匹配到城市，请手动选择', 2600);
        }
      };
      const nearestCity = (lat, lng) => {
        let best = '';
        let bestDistance = Infinity;
        document.querySelectorAll('#travelCityList option').forEach((option) => {
          const oLat = Number(option.dataset.lat);
          const oLng = Number(option.dataset.lng);
          if (!oLat || !oLng) return;
          const dx = (oLat - lat) * 111;
          const dy = (oLng - lng) * 111 * Math.cos((lat * Math.PI) / 180);
          const distance = dx * dx + dy * dy;
          if (distance < bestDistance) { bestDistance = distance; best = option.value; }
        });
        return best;
      };
      const locateByIp = async (hint) => {
        locateBtn.textContent = hint || '按 IP 定位中…';
        try {
          const res = await fetch('/travel/locate', { credentials: 'same-origin' });
          const data = await res.json();
          if (data.ok && data.city) applyCity(data.city, '已定位：' + data.city + '（IP）');
          else resetLocate((data.message || 'IP 定位失败') + '，请手动选择', 3200);
        } catch (e) {
          resetLocate('定位失败，请手动选择', 2800);
        }
      };
      locateBtn.addEventListener('click', () => {
        locateBtn.disabled = true;
        // HTTP 站点下浏览器定位 API 不可用，直接走服务端 IP 定位
        if (!navigator.geolocation || !window.isSecureContext) {
          locateByIp('按 IP 定位中…');
          return;
        }
        locateBtn.textContent = '定位中…';
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const city = nearestCity(pos.coords.latitude, pos.coords.longitude);
            if (city) applyCity(city);
            else locateByIp('按 IP 定位中…');
          },
          () => locateByIp('按 IP 定位中…'),
          { timeout: 6000, maximumAge: 60000 }
        );
      });
    }

    const imgTag = (src, alt) =>
      '<img src="' + escapeHtml(src) + '" alt="' + escapeHtml(alt) + '" loading="lazy">';

    const renderPreview = (route) => {
      if (!preview) return;
      preview.hidden = false;
      if (!route || route.mode === 'none') {
        const cover = route && route.images && route.images.destination;
        preview.innerHTML =
          '<div class="route-preview__head"><strong>路线预览</strong></div>' +
          (cover
            ? '<figure class="route-preview__stop route-preview__stop--hero">' +
              imgTag(cover, '目的地风光') +
              '<figcaption>目的地风光预览</figcaption></figure>'
            : '') +
          '<p class="route-preview__hint">' +
          escapeHtml(route && route.summary ? route.summary : '填入出发地和目的地，这里会显示推荐路线。') +
          '</p>';
        return;
      }
      const nodes = [route.origin, ...route.stopovers.map((s) => s.city), route.destination];
      const destCover = route.images && route.images.destination;
      const stopCards = route.stopovers
        .map((s) => {
          const img = (s.spots || []).map((p) => p.img).find(Boolean) || s.cover || '';
          if (!img) return '';
          return (
            '<figure class="route-preview__stop">' +
            imgTag(img, s.city + '风光') +
            '<figcaption><strong>' + escapeHtml(s.city) + '</strong>' +
            (s.spots && s.spots.length ? ' · 可逛 ' + escapeHtml(s.spots.map((p) => p.n).join('、')) : '') +
            '</figcaption></figure>'
          );
        })
        .join('');
      preview.innerHTML =
        '<div class="route-preview__head"><strong>路线预览</strong><span class="badge">' +
        escapeHtml(route.label) +
        '</span></div>' +
        (destCover
          ? '<figure class="route-preview__stop route-preview__stop--hero">' +
            imgTag(destCover, route.destination + '风光') +
            '<figcaption><strong>' + escapeHtml(route.destination) + '</strong> · 目的地风光</figcaption></figure>'
          : '') +
        (stopCards ? '<div class="route-preview__gallery">' + stopCards + '</div>' : '') +
        '<div class="route-preview__path">' +
        nodes.map((n, i) => '<span class="route-preview__node">' + escapeHtml(n) + '</span>' + (i < nodes.length - 1 ? '<span class="route-preview__arrow">→</span>' : '')).join('') +
        '</div>' +
        '<div class="route-preview__facts"><span>单程约 ' + escapeHtml(route.totalMin >= 60 ? Math.floor(route.totalMin / 60) + ' 小时 ' + (route.totalMin % 60) + ' 分' : route.totalMin + ' 分钟') +
        '</span><span>参考 ¥' + Number(route.low).toLocaleString('zh-CN') + '–' + Number(route.high).toLocaleString('zh-CN') + '/人</span>' +
        (route.stopovers.length ? '<span>可停留 ' + route.stopovers.length + ' 站</span>' : '') + '</div>' +
        (route.stopovers.length
          ? '<p class="route-preview__hint">途经：' + route.stopovers.map((s) => escapeHtml(s.city + '（' + s.spots.map((p) => p.n).join('、') + '）')).join('；') + '</p>'
          : '') +
        (route.reason ? '<p class="route-preview__hint">' + escapeHtml(route.reason) + '</p>' : '') +
        '<p class="route-preview__hint">' + escapeHtml(route.summary) + '</p>' +
        '<p class="route-preview__disclaimer">时长与费用为本地估算，实际以 12306 / 航司为准。</p>';
    };

    const updatePreview = () => {
      if (!destinationInput || !destinationInput.value.trim() || !preview) {
        if (preview) preview.hidden = true;
        return;
      }
      const current = ++seq;
      preview.hidden = false;
      preview.innerHTML = '<p class="route-preview__hint">正在分析路线…</p>';
      const params = new URLSearchParams();
      ['origin', 'destination', 'days', 'travelers', 'budget', 'transport'].forEach((name) => {
        const el = travelForm.elements[name];
        if (el && el.value) params.set(name, el.value);
      });
      travelForm.querySelectorAll('input[name="preferences"]:checked').forEach((el) => params.append('preferences', el.value));
      const stopEl = document.getElementById('stopover');
      params.set('stopover', stopEl && !stopEl.checked ? 'false' : 'true');
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          const res = await fetch('/travel/route-preview?' + params.toString(), { credentials: 'same-origin' });
          const data = await res.json();
          if (current !== seq) return;
          if (!res.ok || !data.ok) throw new Error((data && data.message) || '路线预览失败');
          renderPreview(data.route);
        } catch (e) {
          if (current === seq && preview) {
            preview.hidden = false;
            preview.innerHTML = '';
            const head = document.createElement('div');
            head.className = 'route-preview__head';
            const title = document.createElement('strong');
            title.textContent = '路线预览';
            head.appendChild(title);
            const hint = document.createElement('p');
            hint.className = 'route-preview__hint';
            hint.textContent = (e.message || '路线预览失败') + '，请检查网络或调整条件后重试。';
            preview.appendChild(head);
            preview.appendChild(hint);
          }
        }
      }, 320);
    };

    ['change', 'input'].forEach((eventName) => {
      travelForm.addEventListener(eventName, (event) => {
        if (event.target && /^(origin|destination|days|travelers|budget|transport|preferences|stopover)$/.test(event.target.name)) {
          updatePreview();
        }
      });
    });

    travelForm.addEventListener('submit', () => {
      const btn = document.getElementById('travelSubmit');
      const hint = document.getElementById('travelLoading');
      if (btn) {
        btn.disabled = true;
        btn.textContent = '正在规划…';
      }
      if (hint) hint.hidden = false;
      try {
        if (remember && remember.checked && originInput) localStorage.setItem('yx-travel-origin', originInput.value.trim());
        else if (remember && !remember.checked) localStorage.removeItem('yx-travel-origin');
      } catch (e) {}
    });

    updatePreview();
  }

  /* ----------------------------- 行程页：复制与打印 --------------------- */
  const copyBtn = document.getElementById('copyPlan');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const content = document.getElementById('planContent');
      if (!content) return;
      const text = content.innerText || content.textContent || '';
      try {
        await navigator.clipboard.writeText(text);
        copyBtn.textContent = '已复制 ✓';
      } catch (e) {
        const box = document.createElement('textarea');
        box.value = text;
        box.style.position = 'fixed';
        box.style.opacity = '0';
        document.body.appendChild(box);
        box.select();
        let copied = false;
        try { copied = document.execCommand('copy'); } catch (err) {}
        if (copied) copyBtn.textContent = '已复制 ✓';
        else {
          copyBtn.textContent = '复制失败';
        }
        document.body.removeChild(box);
      }
      setTimeout(() => { copyBtn.textContent = '复制行程'; }, 2000);
    });
  }
  const printBtn = document.getElementById('printPlan');
  if (printBtn) printBtn.addEventListener('click', () => window.print());

  /* ------------------------- 行程页：带密码的分享二维码 ------------------------- */
  const shareBtn = document.getElementById('sharePlan');
  const qrModal = document.getElementById('qrModal');
  if (shareBtn && qrModal) {
    const form = document.getElementById('shareForm');
    const resultBox = document.getElementById('shareResult');
    const pwdInput = document.getElementById('sharePassword');
    const hintInput = document.getElementById('shareHint');
    const pwdText = document.getElementById('sharePasswordText');
    const errorBox = document.getElementById('shareError');
    const statusBox = document.getElementById('shareStatus');
    const codeBox = document.getElementById('qrCodeBox');
    const urlInput = document.getElementById('qrUrl');
    const downloadLink = document.getElementById('downloadQr');
    const submitBtn = document.getElementById('shareSubmit');
    const togglePwd = document.getElementById('toggleSharePwd');

    const csrf = () => {
      const meta = document.querySelector('meta[name="csrf-token"]');
      return meta ? meta.content : '';
    };
    const planId = () => {
      const m = window.location.pathname.match(/^\/travel\/([^/]+)$/);
      return m ? m[1] : '';
    };
    const showError = (msg) => {
      if (errorBox) { errorBox.textContent = msg || ''; errorBox.hidden = !msg; }
      if (msg && resultBox) resultBox.hidden = true;
    };
    const showForm = () => {
      if (form) form.hidden = false;
      if (resultBox) resultBox.hidden = true;
      showError('');
    };
    const closeQr = () => { qrModal.hidden = true; };
    qrModal.querySelectorAll('[data-close-qr]').forEach((el) => el.addEventListener('click', closeQr));
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeQr(); });

    const post = async (url, body) => {
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRF-Token': csrf(),
        },
        body: new URLSearchParams(Object.assign({ _csrf: csrf() }, body)).toString(),
      });
      const data = await res.json().catch(() => ({ ok: false, message: '服务响应异常，请稍后重试。' }));
      if (!res.ok || !data.ok) throw new Error(data.message || '操作失败');
      return data;
    };

    shareBtn.addEventListener('click', () => {
      qrModal.hidden = false;
      showForm();
      setTimeout(() => { if (pwdInput) pwdInput.focus(); }, 30);
    });

    const genPwd = document.getElementById('genSharePwd');
    if (genPwd && pwdInput) {
      genPwd.addEventListener('click', () => {
        const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
        const bytes = new Uint8Array(6);
        if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
        else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
        pwdInput.value = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
        pwdInput.type = 'text';
        if (togglePwd) togglePwd.textContent = '隐藏';
        showError('');
      });
    }
    if (togglePwd && pwdInput) {
      togglePwd.addEventListener('click', () => {
        const toText = pwdInput.type === 'password';
        pwdInput.type = toText ? 'text' : 'password';
        togglePwd.textContent = toText ? '隐藏' : '显示';
      });
    }

    if (form) {
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const id = planId();
        const password = pwdInput ? pwdInput.value.trim() : '';
        if (!id) { showError('无法识别这份行程，请刷新页面后重试。'); return; }
        if (password.length < 4 || password.length > 32) { showError('访问密码需 4–32 个字符。'); return; }
        showError('');
        if (submitBtn) submitBtn.disabled = true;
        try {
          const data = await post('/travel/' + encodeURIComponent(id) + '/share', {
            password,
            hint: hintInput ? hintInput.value.trim() : '',
          });
          if (typeof window.qrcode !== 'function') throw new Error('二维码组件未加载');
          const qr = window.qrcode(0, 'M');
          qr.addData(data.url);
          qr.make();
          codeBox.innerHTML = qr.createImgTag(5, 2);
          const img = codeBox.querySelector('img');
          if (img) img.alt = '行程分享二维码';
          if (downloadLink) downloadLink.href = qr.createDataURL(8, 3);
          if (urlInput) urlInput.value = data.url;
          if (pwdText) pwdText.textContent = password;
          if (statusBox) statusBox.textContent = data.hint
            ? '密码提示：' + data.hint + '。记得把密码单独发给对方。'
            : '记得把密码单独发给对方。';
          form.hidden = true;
          if (resultBox) resultBox.hidden = false;
        } catch (err) {
          showError(err.message || String(err));
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    const regen = document.getElementById('shareRegen');
    if (regen) regen.addEventListener('click', () => {
      showForm();
      if (pwdInput) pwdInput.focus();
    });

    const revoke = document.getElementById('shareRevoke');
    if (revoke) revoke.addEventListener('click', async () => {
      const id = planId();
      if (!id || !window.confirm('停用后旧链接会立即失效，确定吗？')) return;
      revoke.disabled = true;
      try {
        await post('/travel/' + encodeURIComponent(id) + '/share/revoke', {});
        showForm();
        if (pwdInput) pwdInput.value = '';
        window.alert('分享已停用，之前的二维码和链接都不再可访问。');
      } catch (err) {
        showForm();
        showError(err.message || String(err));
      } finally {
        revoke.disabled = false;
      }
    });

    const copyText = async (text, btn, label) => {
      let copied = false;
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          copied = true;
        }
      } catch (e) {}
      if (!copied) {
        const tmp = document.createElement('textarea');
        tmp.value = text;
        tmp.style.position = 'fixed';
        tmp.style.opacity = '0';
        document.body.appendChild(tmp);
        tmp.select();
        try { copied = document.execCommand('copy'); } catch (e) {}
        document.body.removeChild(tmp);
      }
      if (btn) {
        btn.textContent = copied ? '已复制 ✓' : '复制失败';
        setTimeout(() => { btn.textContent = label; }, 2000);
      }
    };

    const copyQrUrl = document.getElementById('copyQrUrl');
    if (copyQrUrl && urlInput) {
      copyQrUrl.addEventListener('click', () => copyText(urlInput.value, copyQrUrl, '复制链接'));
    }
    const copySharePwd = document.getElementById('copySharePwd');
    if (copySharePwd && pwdText) {
      copySharePwd.addEventListener('click', () => copyText(pwdText.textContent, copySharePwd, '复制密码'));
    }
  }
})();
