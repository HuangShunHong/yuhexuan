/* 省 / 市 / 县 / 镇 四级行政区划浏览 + 景区联动 */
(function () {
  'use strict';

  var selects = {
    province: document.getElementById('areaProvince'),
    city: document.getElementById('areaCity'),
    county: document.getElementById('areaCounty'),
    town: document.getElementById('areaTown'),
  };
  if (!selects.province) return;

  var summaryEl = document.getElementById('areaSummary');
  var actionsEl = document.getElementById('areaActions');
  var spotsEl = document.getElementById('areaSpots');
  var statsEl = document.getElementById('areaStats');

  var tree = [];
  var spots = [];
  var byCode = {};

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function index(nodes, level) {
    nodes.forEach(function (node) {
      node.level = level;
      byCode[node.code] = node;
      if (node.children) index(node.children, level === 'province' ? 'city' : level === 'city' ? 'county' : 'town');
    });
  }

  function fill(select, nodes, placeholder) {
    select.innerHTML = '<option value="">' + placeholder + '</option>';
    (nodes || [])
      .slice()
      .sort(function (a, b) { return a.name.localeCompare(b.name, 'zh-CN'); })
      .forEach(function (node) {
        var option = document.createElement('option');
        option.value = node.code;
        option.textContent = node.name;
        select.appendChild(option);
      });
  }

  function selected() {
    var province = byCode[selects.province.value] || null;
    var city = byCode[selects.city.value] || null;
    var county = byCode[selects.county.value] || null;
    var town = byCode[selects.town.value] || null;
    return { province: province, city: city, county: county, town: town };
  }

  function levelBadge(level) {
    return '<span class="level-badge level-' + esc(level) + '">' + esc(level) + '</span>';
  }

  function update() {
    var current = selected();
    var provinceName = current.province ? current.province.name : '';
    var cityName = current.city ? current.city.name : '';
    var countyName = current.county ? current.county.name : '';
    var townName = current.town ? current.town.name : '';

    var list = spots.filter(function (item) {
      if (provinceName && item.province !== provinceName) return false;
      if (cityName && item.city !== cityName) return false;
      if (countyName && item.county !== countyName) return false;
      return true;
    });

    var counts = { '5A': 0, '4A': 0, '3A': 0 };
    list.forEach(function (item) { if (counts[item.level] != null) counts[item.level] += 1; });

    var path = [provinceName, cityName, countyName, townName].filter(Boolean).join(' / ') || '全国';
    var townHint = townName ? '（乡镇暂不单独收录景区，以下为所属区县）' : '';
    summaryEl.innerHTML =
      '<strong>' + esc(path) + '</strong>' + townHint +
      '<span class="area-summary__count">共 ' + list.length + ' 个景区 · 5A ' + counts['5A'] + ' · 4A ' + counts['4A'] + ' · 3A ' + counts['3A'] + '</span>';

    if (provinceName) {
      var query = '?province=' + encodeURIComponent(provinceName);
      if (cityName) query += '&city=' + encodeURIComponent(cityName);
      actionsEl.innerHTML =
        '<a class="btn btn-primary btn-sm" href="/travel/map' + query + '">在地图上查看 ' + esc(path) + ' 的景区</a>';
    } else {
      actionsEl.innerHTML = '';
    }

    if (!list.length) {
      spotsEl.innerHTML = '<li class="area-empty">这个区域暂时没有收录景区，换一个区县试试。</li>';
      return;
    }

    spotsEl.innerHTML = list
      .slice(0, 300)
      .map(function (item) {
        return (
          '<li class="area-spot">' +
          '<div class="area-spot__head">' + levelBadge(item.level) +
          '<strong>' + esc(item.name) + '</strong></div>' +
          '<small>' + esc([item.city, item.county].filter(Boolean).join(' · ')) +
          (item.category ? ' · ' + esc(item.category) : '') + '</small>' +
          '</li>'
        );
      })
      .join('') +
      (list.length > 300 ? '<li class="area-empty">还有 ' + (list.length - 300) + ' 个景区，请继续选择区县缩小范围。</li>' : '');
  }

  selects.province.addEventListener('change', function () {
    var province = byCode[selects.province.value];
    fill(selects.city, province ? province.children : [], '请选择城市');
    fill(selects.county, [], '请选择区县');
    fill(selects.town, [], '请选择乡镇');
    update();
  });

  selects.city.addEventListener('change', function () {
    var city = byCode[selects.city.value];
    fill(selects.county, city ? city.children : [], '请选择区县');
    fill(selects.town, [], '请选择乡镇');
    update();
  });

  selects.county.addEventListener('change', function () {
    var county = byCode[selects.county.value];
    fill(selects.town, county ? county.children : [], '请选择乡镇');
    update();
  });

  selects.town.addEventListener('change', update);

  Promise.all([
    fetch('/map/admin-divisions.json?v=3').then(function (res) { return res.json(); }),
    fetch('/map/attractions.json?v=3').then(function (res) { return res.json(); }),
  ])
    .then(function (result) {
      tree = result[0].filter(function (node) { return node.name !== '国外'; });
      spots = result[1];
      index(tree, 'province');

      var provinces = tree.length;
      var cities = 0;
      var counties = 0;
      var towns = 0;
      tree.forEach(function (p) {
        (p.children || []).forEach(function (c) {
          cities += 1;
          (c.children || []).forEach(function (d) {
            counties += 1;
            towns += (d.children || []).length;
          });
        });
      });
      if (statsEl) statsEl.textContent = provinces + ' 省 / ' + cities + ' 市 / ' + counties + ' 县 / ' + towns + ' 镇';

      fill(selects.province, tree, '请选择省份');
      update();
    })
    .catch(function (err) {
      summaryEl.textContent = '数据加载失败：' + (err.message || err);
    });
})();


