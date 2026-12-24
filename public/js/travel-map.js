/* 旅行地图：Leaflet + 高德瓦片（GCJ-02），1999 个 A 级景区 */
(function () {
  'use strict';

  var mapEl = document.getElementById('chinaMap');
  if (!mapEl) return;

  var loading = document.getElementById('mapLoading');
  var listEl = document.getElementById('mapList');
  var countEl = document.getElementById('mapCount');
  var provinceEl = document.getElementById('mapProvince');
  var cityEl = document.getElementById('mapCity');
  var searchEl = document.getElementById('mapSearch');
  var levelsEl = document.getElementById('mapLevels');

  if (!window.L) {
    if (loading) loading.textContent = '地图组件加载失败，请刷新页面重试。';
    return;
  }

  var map = L.map(mapEl, {
    zoomControl: true,
    minZoom: 3,
    maxZoom: 12,
    preferCanvas: true,
    zoomSnap: 0.25,
  }).setView([35.2, 104.5], 4);

  map.attributionControl.setPrefix(false);

  var tileLayer = L.tileLayer(
    'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
    {
      subdomains: '1234',
      maxZoom: 18,
      attribution: '&copy; 高德地图',
    }
  );
  tileLayer.on('tileerror', function () {
    if (loading) {
      loading.hidden = false;
      loading.textContent = '地图瓦片加载失败，请检查网络后刷新重试；景区列表仍可正常使用。';
    }
  });
  tileLayer.addTo(map);

  var markerLayer = L.layerGroup().addTo(map);
  var all = [];
  var markers = {};
  var level = 'all';
  var activeKey = '';

  var STYLE = {
    '5A': { color: '#d97706', radius: 6 },
    '4A': { color: '#2563eb', radius: 5 },
    '3A': { color: '#64748b', radius: 4 },
  };

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function keyOf(item) {
    return item.id;
  }

  function popupHtml(item) {
    var amapUrl =
      'https://uri.amap.com/marker?position=' +
      item.lng +
      ',' +
      item.lat +
      '&name=' +
      encodeURIComponent(item.name) +
      '&coordinate=gaode&callnative=0';
    return (
      '<div class="map-pop">' +
      '<strong>' + esc(item.name) + ' <span class="level-badge level-' + esc(item.level) + '">' + esc(item.level) + '</span></strong>' +
      '<div class="map-pop__meta">' +
      esc([item.province, item.city, item.county].filter(Boolean).join(' · ')) +
      (item.category ? ' · ' + esc(item.category) : '') +
      '</div>' +
      (item.intro ? '<p>' + esc(item.intro) + '</p>' : '') +
      '<a href="' + amapUrl + '" target="_blank" rel="noopener">在高德地图中打开 ↗</a>' +
      '</div>'
    );
  }

  function filtered() {
    var q = (searchEl.value || '').trim().toLowerCase();
    var province = provinceEl.value;
    var city = cityEl.value;
    return all.filter(function (item) {
      if (level !== 'all' && item.level !== level) return false;
      if (province !== 'all' && item.province !== province) return false;
      if (city !== 'all' && item.city !== city) return false;
      if (!q) return true;
      return [item.name, item.province, item.city, item.county, item.category]
        .join(' ')
        .toLowerCase()
        .indexOf(q) !== -1;
    });
  }

  function renderList(items) {
    if (!items.length) {
      listEl.innerHTML = '<li class="map-empty">没有找到匹配的景区，换个条件试试</li>';
      return;
    }
    var visible = items.slice(0, 300);
    var html = visible
      .map(function (item) {
        var key = keyOf(item);
        return (
          '<li><button type="button" class="map-item' + (key === activeKey ? ' is-active' : '') + '" data-key="' + esc(key) + '">' +
          '<span class="map-item__rank">' + esc(item.level) + '</span>' +
          '<span class="map-item__text"><strong>' + esc(item.name) + '</strong>' +
          '<small>' + esc(item.city) + (item.county ? ' · ' + esc(item.county) : '') + '</small></span>' +
          '</button></li>'
        );
      })
      .join('');
    if (items.length > visible.length) {
      html += '<li class="map-empty">还有 ' + (items.length - visible.length) + ' 个未显示，请按省份/城市或等级缩小范围。</li>';
    }
    listEl.innerHTML = html;
  }

  function render() {
    var items = filtered();
    markerLayer.clearLayers();
    markers = {};
    items.forEach(function (item) {
      var style = STYLE[item.level] || STYLE['3A'];
      var marker = L.circleMarker([item.lat, item.lng], {
        radius: style.radius,
        color: '#ffffff',
        weight: 1.5,
        fillColor: style.color,
        fillOpacity: 0.95,
      });
      marker.bindPopup(popupHtml(item), { maxWidth: 300, minWidth: 200 });
      marker.on('click', function () {
        activeKey = keyOf(item);
        renderList(filtered());
      });
      marker.addTo(markerLayer);
      markers[keyOf(item)] = marker;
    });

    countEl.textContent = '显示 ' + items.length + ' / ' + all.length + ' 个景区';
    renderList(items);
  }

  function focusItem(key) {
    var item = all.filter(function (x) {
      return keyOf(x) === key;
    })[0];
    if (!item) return;
    activeKey = key;
    map.flyTo([item.lat, item.lng], 11, { duration: 0.8 });
    renderList(filtered());
    var marker = markers[key];
    if (marker) setTimeout(function () { marker.openPopup(); }, 450);
  }

  listEl.addEventListener('click', function (event) {
    var btn = event.target.closest('[data-key]');
    if (btn) focusItem(btn.getAttribute('data-key'));
  });

  var timer = null;
  searchEl.addEventListener('input', function () {
    clearTimeout(timer);
    timer = setTimeout(render, 180);
  });

  function rebuildCities() {
    var province = provinceEl.value;
    var names = {};
    all.forEach(function (item) {
      if (province !== 'all' && item.province !== province) return;
      if (item.city) names[item.city] = true;
    });
    cityEl.innerHTML = '<option value="all">全部城市</option>' +
      Object.keys(names)
        .sort(function (a, b) { return a.localeCompare(b, 'zh-CN'); })
        .map(function (name) { return '<option value="' + esc(name) + '">' + esc(name) + '</option>'; })
        .join('');
  }

  provinceEl.addEventListener('change', function () {
    rebuildCities();
    activeKey = '';
    render();
  });

  cityEl.addEventListener('change', function () {
    activeKey = '';
    render();
  });

  levelsEl.addEventListener('click', function (event) {
    var btn = event.target.closest('button[data-level]');
    if (!btn) return;
    level = btn.getAttribute('data-level');
    levelsEl.querySelectorAll('button').forEach(function (item) {
      item.classList.toggle('is-active', item === btn);
    });
    activeKey = '';
    render();
  });

  Promise.all([
    fetch('/map/china-provinces.json?v=3').then(function (res) { return res.json(); }),
    fetch('/map/attractions.json?v=3').then(function (res) { return res.json(); }),
  ])
    .then(function (result) {
      var geo = result[0];
      all = result[1];

      var provinces = L.geoJSON(geo, {
        style: {
          color: 'rgba(28, 36, 48, .28)',
          weight: 1,
          fillColor: '#2563eb',
          fillOpacity: 0.05,
        },
        onEachFeature: function (feature, layer) {
          if (feature.properties && feature.properties.name) {
            layer.bindTooltip(feature.properties.name, { sticky: true, className: 'map-tip' });
          }
        },
      }).addTo(map);

      map.fitBounds([[17.5, 73.5], [53.6, 134.8]], { padding: [12, 12] });

      var provinceNames = {};
      all.forEach(function (item) {
        if (item.province) provinceNames[item.province] = true;
      });
      provinceEl.innerHTML = '<option value="all">全部省份</option>' +
        Object.keys(provinceNames)
          .sort(function (a, b) { return a.localeCompare(b, 'zh-CN'); })
          .map(function (name) { return '<option value="' + esc(name) + '">' + esc(name) + '</option>'; })
          .join('');
      rebuildCities();

      // 从「行政区划」页跳转过来时带筛选条件
      try {
        var params = new URLSearchParams(window.location.search);
        var p = params.get('province');
        var c = params.get('city');
        var lv = params.get('level');
        if (p) {
          provinceEl.value = p;
          rebuildCities();
          if (c) cityEl.value = c;
        }
        if (lv && ['5A', '4A', '3A'].indexOf(lv) !== -1) {
          level = lv;
          levelsEl.querySelectorAll('button').forEach(function (item) {
            item.classList.toggle('is-active', item.getAttribute('data-level') === lv);
          });
        }
      } catch (e) {}

      render();
      setTimeout(function () { map.invalidateSize(); }, 200);
      if (loading) loading.hidden = true;
    })
    .catch(function (err) {
      if (loading) loading.textContent = '地图数据加载失败：' + (err.message || err);
    });
})();


