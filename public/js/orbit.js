/* ============================================================
   ORBIT · 平流层旅行 — 交互脚本
   1) 滚动高度计：地面 0 km → 35 km
   2) 席位预约模拟：选座 / 选人 / 确认
   ============================================================ */
(function () {
  'use strict';

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------------------------------------------------
     1) 滚动高度计
     --------------------------------------------------------- */
  function initAltimeter() {
    var alt = document.querySelector('[data-altimeter]');
    if (!alt) return;

    var valueEl = alt.querySelector('[data-alt-value]');
    var fillEl = alt.querySelector('[data-alt-fill]');
    var markerEl = alt.querySelector('[data-alt-marker]');
    var ticks = Array.prototype.slice.call(alt.querySelectorAll('[data-alt-tick]'));
    var track = alt.querySelector('[data-alt-track]');

    var MAX_KM = 35;
    var readout = null;

    // 高度刻度：0 / 11 / 20 / 35 km
    var TICKS = [
      { km: 0, label: '0' },
      { km: 11, label: '11' },
      { km: 20, label: '20' },
      { km: 35, label: '35' }
    ];

    // 生成刻度
    if (track) {
      TICKS.forEach(function (t) {
        var el = document.createElement('span');
        el.className = 'orbit-alt__tick';
        el.setAttribute('data-alt-tick', String(t.km));
        el.style.bottom = (t.km / MAX_KM) * 100 + '%';
        el.textContent = t.label;
        track.appendChild(el);
      });
      ticks = Array.prototype.slice.call(track.querySelectorAll('[data-alt-tick]'));
    }

    // 视窗中真正的“飞行段落”：从首屏到席位区结束
    var journey = document.querySelector('[data-journey]');
    if (!journey) return;

    var ticking = false;

    function compute() {
      ticking = false;

      var rect = journey.getBoundingClientRect();
      var vh = window.innerHeight || document.documentElement.clientHeight;

      // 进度：段落顶端进入视口时为 0，段落底部离开视口时为 1
      var start = rect.top - vh * 0.55;
      var end = rect.bottom - vh * 0.45;
      var span = Math.max(1, end - start);
      var p = (0 - start) / span;
      p = Math.max(0, Math.min(1, p));

      // 起飞前的缓动：让起步更明显
      var eased = p < 0.08 ? p * 0.6 : 0.048 + (p - 0.08) * (0.952 / 0.92);
      eased = Math.max(0, Math.min(1, eased));

      var km = eased * MAX_KM;

      if (valueEl) valueEl.textContent = km.toFixed(1);
      if (fillEl) fillEl.style.height = eased * 100 + '%';
      if (markerEl) markerEl.style.bottom = eased * 100 + '%';

      ticks.forEach(function (t) {
        var v = parseFloat(t.getAttribute('data-alt-tick'));
        t.classList.toggle('is-passed', km >= v - 0.05);
      });

      // 高度越高，天空越暗（大气层稀薄）
      var atmo = document.querySelector('[data-atmo]');
      if (atmo) atmo.style.opacity = String(1 - eased * 0.72);

      alt.classList.add('is-on');
    }

    function onScroll() {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(compute);
      }
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    compute();
  }

  /* ---------------------------------------------------------
     2) 进场动效
     --------------------------------------------------------- */
  function initReveal() {
    var items = document.querySelectorAll('.orbit-reveal');
    if (!items.length) return;

    if (reduceMotion || !('IntersectionObserver' in window)) {
      Array.prototype.forEach.call(items, function (el) { el.classList.add('is-in'); });
      return;
    }

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-in');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });

    Array.prototype.forEach.call(items, function (el, i) {
      el.style.transitionDelay = Math.min(i % 4, 3) * 70 + 'ms';
      io.observe(el);
    });
  }

  /* ---------------------------------------------------------
     3) 导航状态 + 移动端菜单
     --------------------------------------------------------- */
  function initNav() {
    var nav = document.querySelector('[data-nav]');
    if (!nav) return;

    var burger = nav.querySelector('[data-burger]');
    if (burger) {
      burger.addEventListener('click', function () {
        var open = nav.classList.toggle('is-open');
        burger.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    }

    function onScroll() {
      nav.classList.toggle('is-stuck', window.scrollY > 40);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    // 当前区块高亮
    var links = Array.prototype.slice.call(nav.querySelectorAll('[data-navlink]'));
    var targets = links
      .map(function (a) { return document.querySelector(a.getAttribute('href')); })
      .filter(Boolean);

    if (!targets.length || !('IntersectionObserver' in window)) return;

    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        links.forEach(function (a) {
          a.classList.toggle('is-active', a.getAttribute('href') === '#' + entry.target.id);
        });
      });
    }, { rootMargin: '-45% 0px -50% 0px' });

    targets.forEach(function (t) { spy.observe(t); });
  }

  /* ---------------------------------------------------------
     4) 席位预约模拟
     --------------------------------------------------------- */
  function initBooking() {
    var booking = document.querySelector('[data-booking]');
    if (!booking) return;

    var seats = Array.prototype.slice.call(booking.querySelectorAll('[data-seat]'));
    var rowsEl = booking.querySelector('[data-lines]');
    var totalEl = booking.querySelector('[data-total]');
    var seatsLabelEl = booking.querySelector('[data-seats-label]');
    var form = booking.querySelector('[data-book-form]');
    var confirmBox = booking.querySelector('[data-confirm]');
    var confirmCode = booking.querySelector('[data-confirm-code]');
    var confirmGrid = booking.querySelector('[data-confirm-grid]');
    var submitBtn = booking.querySelector('[data-submit]');
    var dateInput = booking.querySelector('[data-date]');
    var windowSelect = booking.querySelector('[data-window]');
    var paxInput = booking.querySelector('[data-pax]');
    var paxOut = booking.querySelector('[data-pax-out]');
    var paxMinus = booking.querySelector('[data-pax-minus]');
    var paxPlus = booking.querySelector('[data-pax-plus]');
    var nameInput = booking.querySelector('[data-name]');

    var BASE_PRICE = 28800;
    var WINDOW_SURCHARGE = 6800;
    var NIGHT_SURCHARGE = 4200;

    var selected = [];

    // 已被占用的席位（固定演示数据）
    var TAKEN = ['1A', '3C', '4F', '6B', '2D', '5E'];

    seats.forEach(function (btn) {
      var id = btn.getAttribute('data-seat');
      if (TAKEN.indexOf(id) !== -1) {
        btn.classList.add('is-taken');
        btn.disabled = true;
        btn.setAttribute('aria-disabled', 'true');
        btn.setAttribute('title', id + ' · 已被占用');
      }
    });

    function seatMeta(id) {
      var row = parseInt(id.charAt(0), 10);
      var col = id.charAt(1);
      var isWindow = col === 'A' || col === 'F';
      var tier = row <= 2 ? '舷窗观景席' : (row <= 4 ? '中层客舱' : '后排静观席');
      var price = BASE_PRICE + (isWindow ? WINDOW_SURCHARGE : 0) + (row <= 2 ? 5200 : 0);
      return { id: id, row: row, col: col, isWindow: isWindow, tier: tier, price: price };
    }

    function paxLimit() {
      return 4;
    }

    function currentPax() {
      return paxInput ? parseInt(paxInput.value, 10) || 1 : 1;
    }

    function syncPaxButtons() {
      var n = currentPax();
      if (paxMinus) paxMinus.disabled = n <= 1;
      if (paxPlus) paxPlus.disabled = n >= paxLimit();
      if (paxOut) paxOut.textContent = String(n);
      // 超出人数时裁掉多余选择
      while (selected.length > n) {
        var dropped = selected.pop();
        var el = booking.querySelector('[data-seat="' + dropped + '"]');
        if (el) el.classList.remove('is-selected');
      }
      render();
    }

    if (paxMinus) {
      paxMinus.addEventListener('click', function () {
        paxInput.value = String(Math.max(1, currentPax() - 1));
        syncPaxButtons();
      });
    }
    if (paxPlus) {
      paxPlus.addEventListener('click', function () {
        paxInput.value = String(Math.min(paxLimit(), currentPax() + 1));
        syncPaxButtons();
      });
    }
    if (paxInput) {
      paxInput.addEventListener('change', syncPaxButtons);
    }

    function nightSelected() {
      return windowSelect && windowSelect.value === 'night';
    }

    function flightLabel() {
      if (!windowSelect) return '晨光航段';
      var opt = windowSelect.options[windowSelect.selectedIndex];
      return opt ? opt.textContent : '晨光航段';
    }

    function dateLabel() {
      if (!dateInput || !dateInput.value) return '待定';
      var parts = dateInput.value.split('-');
      if (parts.length !== 3) return dateInput.value;
      return parts[0] + '年' + parts[1] + '月' + parts[2] + '日';
    }

    function render() {
      var metas = selected.map(seatMeta);
      var seatSum = 0;
      metas.forEach(function (m) { seatSum += m.price; });

      var nightAdd = nightSelected() && metas.length ? NIGHT_SURCHARGE * metas.length : 0;
      var total = seatSum + nightAdd;

      if (rowsEl) {
        if (!metas.length) {
          rowsEl.innerHTML = '<p class="orbit-lines__empty">尚未选择席位 —— 在左侧座舱图上点选你想要的座位。</p>';
        } else {
          var html = '';
          metas.forEach(function (m) {
            html += '<div class="orbit-lines__row"><span>' + m.id + ' · ' + m.tier +
                    (m.isWindow ? '（临窗）' : '') + '</span><b>¥' + m.price.toLocaleString('zh-CN') + '</b></div>';
          });
          if (nightAdd) {
            html += '<div class="orbit-lines__row"><span>夜航航段附加</span><b>¥' + nightAdd.toLocaleString('zh-CN') + '</b></div>';
          }
          rowsEl.innerHTML = html;
        }
      }

      if (totalEl) totalEl.textContent = '¥' + total.toLocaleString('zh-CN');
      if (seatsLabelEl) {
        seatsLabelEl.textContent = metas.length
          ? metas.length + ' / ' + currentPax() + ' 已选'
          : '0 / ' + currentPax() + ' 已选';
      }

      if (submitBtn) submitBtn.disabled = metas.length === 0;
    }

    seats.forEach(function (btn) {
      if (btn.disabled) return;
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-seat');
        var idx = selected.indexOf(id);

        if (idx !== -1) {
          selected.splice(idx, 1);
          btn.classList.remove('is-selected');
          btn.setAttribute('aria-pressed', 'false');
        } else {
          if (selected.length >= currentPax()) {
            // 已达人数上限：替换最后一个
            var last = selected.pop();
            var lastEl = booking.querySelector('[data-seat="' + last + '"]');
            if (lastEl) {
              lastEl.classList.remove('is-selected');
              lastEl.setAttribute('aria-pressed', 'false');
            }
          }
          selected.push(id);
          btn.classList.add('is-selected');
          btn.setAttribute('aria-pressed', 'true');
        }
        render();
      });
    });

    if (windowSelect) {
      windowSelect.addEventListener('change', render);
    }

    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!selected.length) return;

        var code = 'ORB-' + Date.now().toString(36).toUpperCase().slice(-6);
        var seatText = selected.join(' / ');
        var totalText = totalEl ? totalEl.textContent : '—';

        if (confirmCode) confirmCode.textContent = code;
        if (confirmGrid) {
          var rows = [
            ['航段', flightLabel()],
            ['出发日期', dateLabel()],
            ['席位', seatText],
            ['出行人数', currentPax() + ' 人'],
            ['合计', totalText]
          ];
          confirmGrid.innerHTML = rows.map(function (r) {
            return '<div><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>';
          }).join('');
        }
        if (confirmBox) {
          confirmBox.hidden = false;
          confirmBox.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
        }
      });
    }

    // 默认日期：今天 + 21 天
    if (dateInput) {
      var d = new Date();
      d.setDate(d.getDate() + 21);
      var mm = String(d.getMonth() + 1).padStart(2, '0');
      var dd = String(d.getDate()).padStart(2, '0');
      dateInput.value = d.getFullYear() + '-' + mm + '-' + dd;
      if (dateInput.min) {
        var today = new Date();
        dateInput.min = today.getFullYear() + '-' +
          String(today.getMonth() + 1).padStart(2, '0') + '-' +
          String(today.getDate()).padStart(2, '0');
      }
    }

    syncPaxButtons();
    render();
  }

  /* ---------------------------------------------------------
     启动
     --------------------------------------------------------- */
  function boot() {
    initNav();
    initReveal();
    initAltimeter();
    initBooking();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();