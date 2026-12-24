(function () {
  'use strict';

  /* ==========================================================================
     1. 图片处理区 getImageSrc
     规则：本地 assets → Kaggle 数据集图片链接 → 占位图，任一步成功即停止
     ========================================================================== */

  var LOCAL_ASSET_BASE = './assets/travel/';
  var PLACEHOLDER_FILE = 'placeholder.jpg';

  function resolveAsset(file) {
    try {
      if (!file) return '';
      var value = String(file).trim();
      if (!value) return '';
      if (/^(https?:)?\/\//i.test(value) || value.charAt(0) === '/') return value;
      var root = new URL('/', window.location.origin);
      return new URL(LOCAL_ASSET_BASE + value.replace(/^\.?\//, ''), root).href;
    } catch (err) {
      return '';
    }
  }

  function probeImage(src, callback) {
    try {
      if (!src) {
        callback(false);
        return;
      }
      var probe = new Image();
      var settled = false;
      function finish(ok) {
        if (settled) return;
        settled = true;
        try {
          probe.onload = null;
          probe.onerror = null;
        } catch (ignored) { /* 清理监听失败不影响主流程 */ }
        callback(ok);
      }
      probe.onload = function () { finish(true); };
      probe.onerror = function () { finish(false); };
      probe.src = src;
      if (probe.complete && probe.naturalWidth > 0) finish(true);
    } catch (err) {
      callback(false);
    }
  }

  function getImageSrc(spot, imgEl) {
    var placeholder = resolveAsset(PLACEHOLDER_FILE) || '';
    var localImg = spot && spot.localImg ? resolveAsset(spot.localImg) : '';
    var datasetImg = spot && spot.datasetImg ? String(spot.datasetImg).trim() : '';
    var preferred = localImg || datasetImg || placeholder;

    try {
      if (!imgEl) return preferred;

      imgEl.loading = 'lazy';
      imgEl.decoding = 'async';
      imgEl.alt = (spot && spot.name) ? spot.name : '景点图片';
      imgEl.setAttribute('data-src-stage', 'placeholder');
      try { imgEl.src = placeholder; } catch (err) { /* 占位图也失败时保留空 src，不抛错 */ }

      function goPlaceholder() {
        try {
          imgEl.onerror = null;
          imgEl.setAttribute('data-src-stage', 'placeholder');
          if (placeholder) imgEl.src = placeholder;
        } catch (err) { /* 全链路异常吞掉，页面不报错 */ }
      }

      function goDataset() {
        if (!datasetImg) {
          goPlaceholder();
          return;
        }
        try {
          imgEl.onerror = function () { goPlaceholder(); };
          imgEl.setAttribute('data-src-stage', 'dataset');
          imgEl.src = datasetImg;
        } catch (err) {
          goPlaceholder();
        }
      }

      if (localImg) {
        probeImage(localImg, function (ok) {
          if (ok) {
            try {
              imgEl.onerror = function () { goDataset(); };
              imgEl.setAttribute('data-src-stage', 'local');
              imgEl.src = localImg;
            } catch (err) {
              goDataset();
            }
          } else {
            goDataset();
          }
        });
      } else {
        goDataset();
      }
    } catch (err) {
      try {
        imgEl.onerror = null;
        if (placeholder) imgEl.src = placeholder;
      } catch (ignored) { /* 图片问题绝不中断页面 */ }
    }
    return preferred;
  }

  /* ==========================================================================
     2. 数据常量区
     ========================================================================== */

  var KAGGLE_DATA_URL = '/data/kaggle-travel-spots.json';

  var BUILTIN_SPOTS = [
    { id: 'dianchi', name: '滇池海埂大坝', city: '昆明', desc: '高原湖泊与西山对望，冬季红嘴鸥成群，适合散步与观鸟。', category: '自然', ticket: 0, duration: 2.5, lat: 25.041, lng: 102.719, score: 88, localImg: 'dianchi.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/20260222%20Kunming%20Dianchi%20Lake%2C%20looking%20at%20the%20West%20Mountain%20from%20the%20East%20Bank.jpg' },
    { id: 'shilin', name: '石林风景区', city: '昆明', desc: '喀斯特石柱群如刀锋林立，是昆明最具代表性的自然奇观。', category: '自然', ticket: 130, duration: 4, lat: 24.811, lng: 103.325, score: 95, localImg: 'shilin.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Shilin%20Stone%20Forest%2001.JPG' },
    { id: 'cuihu', name: '翠湖公园', city: '昆明', desc: '市中心的古典园林，湖堤垂柳与老街相邻，适合轻松半日游。', category: '休闲', ticket: 0, duration: 1.5, lat: 25.048, lng: 102.708, score: 78, localImg: 'cuihu.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Southwest%20part%20of%20Cuihu%20Park%2C%20Kunming%20%2820240214121712%29.jpg' },
    { id: 'erhai', name: '洱海生态廊道', city: '大理', desc: '沿湖骑行或步行，苍山倒映水面，是大理最温柔的打开方式。', category: '自然', ticket: 0, duration: 3, lat: 25.702, lng: 100.168, score: 96, localImg: 'erhai.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Erhai%20Lake%20town%2C%20view%20from%20above.jpg' },
    { id: 'dali-old-town', name: '大理古城', city: '大理', desc: '白族民居与青石板街交错，人民路的小店值得慢慢逛。', category: '人文', ticket: 0, duration: 2.5, lat: 25.606, lng: 100.267, score: 90, localImg: 'dali-old-town.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Dali%20Yunnan%20China%20Shop-in-old-town-01.jpg' },
    { id: 'xizhou', name: '喜洲古镇', city: '大理', desc: '保存完好的白族村落，老宅、稻田与喜洲粑粑构成慢生活样本。', category: '人文', ticket: 0, duration: 2, lat: 25.687, lng: 100.132, score: 86, localImg: 'xizhou.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Xizhou%20Old%20Town.jpg' },
    { id: 'cangshengsi', name: '崇圣寺三塔', city: '大理', desc: '南诏古国的标志性建筑，三塔倒影入池，适合拍摄与历史参观。', category: '人文', ticket: 75, duration: 2.5, lat: 25.711, lng: 100.148, score: 92, localImg: 'cangshengsi.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Dali%20Yunnan%20China%20Chongsheng-Temple-03.jpg' },
    { id: 'lijiang-old-town', name: '丽江古城', city: '丽江', desc: '纳西族水乡古城，四方街、木府与小桥流水适合夜间漫游。', category: '人文', ticket: 0, duration: 3, lat: 26.874, lng: 100.234, score: 94, localImg: '', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Lijiang%20Old%20Town.jpg' },
    { id: 'yulong-snow-mountain', name: '玉龙雪山', city: '丽江', desc: '终年积雪的高山，冰川公园与蓝月谷是经典组合，注意高反。', category: '自然', ticket: 200, duration: 6, lat: 27.104, lng: 100.176, score: 97, localImg: '', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Yulong%20Snow%20Mountain.jpg' },
    { id: 'shuhe', name: '束河古镇', city: '丽江', desc: '比丽江古城更安静的茶马古道驿站，适合发呆与喝茶。', category: '休闲', ticket: 0, duration: 2, lat: 26.918, lng: 100.201, score: 82, localImg: '', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Shuhe%20Old%20Town.jpg' },
    { id: 'lijiang-river', name: '漓江精华段', city: '桂林', desc: '杨堤至兴坪的水路，二十元人民币背景就在这一带。', category: '自然', ticket: 118, duration: 4, lat: 25.02, lng: 110.49, score: 98, localImg: 'lijiang-river.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/LijiangRiver7.jpg' },
    { id: 'xiangbishan', name: '象鼻山', city: '桂林', desc: '桂林城徽，山体如巨象饮水，适合作为市区第一站。', category: '自然', ticket: 0, duration: 1.5, lat: 25.258, lng: 110.289, score: 84, localImg: 'xiangbishan.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Elephant%20Trunk%20Hill%2C%20Guilin.jpg' },
    { id: 'yangshuo-xijie', name: '阳朔西街', city: '桂林', desc: '国际化老街，夜晚热闹，是阳朔住宿与觅食的集中地。', category: '夜生活', ticket: 0, duration: 2, lat: 24.779, lng: 110.496, score: 80, localImg: 'yangshuo-xijie.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/West%20Street%20Yangshuo.jpg' },
    { id: 'yulong-river', name: '遇龙河竹筏', city: '桂林', desc: '人工竹筏漂过田园与峰林，比漓江更安静，适合慢节奏。', category: '自然', ticket: 160, duration: 3, lat: 24.802, lng: 110.452, score: 93, localImg: 'yulong-river.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/1%20aerial%20yangshuo%20panorama%202017.jpg' },
    { id: 'west-lake', name: '西湖', city: '杭州', desc: '苏堤、断桥与三潭印月构成经典环湖线，步行与游船都合适。', category: '自然', ticket: 0, duration: 4, lat: 30.243, lng: 120.149, score: 98, localImg: 'west-lake.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/West%20Lake%20%28Hangzhou%29%20sunset%202016%20January.jpg' },
    { id: 'lingyin', name: '灵隐寺', city: '杭州', desc: '千年古刹与飞来峰石刻，山林清幽，适合半日静游。', category: '人文', ticket: 45, duration: 3, lat: 30.241, lng: 120.098, score: 92, localImg: 'lingyin.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Lingyin%20Temple%2C%20Hangzhou%2020161003.jpg' },
    { id: 'xixi', name: '西溪湿地', city: '杭州', desc: '城市中的水乡湿地，摇橹船穿过芦苇荡，适合亲子与摄影。', category: '自然', ticket: 80, duration: 3.5, lat: 30.268, lng: 120.061, score: 87, localImg: 'xixi.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Exit%20A%20of%20North%20Xixi%20Wetland%20Station%2C%20202512.jpg' },
    { id: 'terracotta', name: '秦始皇帝陵博物院', city: '西安', desc: '兵马俑军阵震撼，建议请讲解，全程约半天。', category: '人文', ticket: 120, duration: 4, lat: 34.385, lng: 109.278, score: 99, localImg: 'terracotta.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/51714-Terracota-Army.jpg' },
    { id: 'city-wall', name: '西安城墙', city: '西安', desc: '完整明代城垣，可骑行一圈，傍晚登城看日落最好。', category: '人文', ticket: 54, duration: 2.5, lat: 34.261, lng: 108.953, score: 91, localImg: 'city-wall.jpg', datasetImg: "https://commons.wikimedia.org/wiki/Special:FilePath/Yongningmen%2C%20Xi%27an%20City%20Wall%2C%20Xi%27an.jpg" },
    { id: 'big-wild-goose-pagoda', name: '大雁塔 · 大唐不夜城', city: '西安', desc: '白天看唐代佛塔，晚上逛灯光街区，适合安排在最后一天。', category: '夜生活', ticket: 0, duration: 2.5, lat: 34.218, lng: 108.964, score: 89, localImg: 'big-wild-goose-pagoda.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/20230924%20Giant%20Wild%20Goose%20Pagoda%20at%20night%2002.jpg' },
    { id: 'panda-base', name: '成都大熊猫繁育研究基地', city: '成都', desc: '清晨看熊猫最活跃，园区大，建议预留整个上午。', category: '亲子', ticket: 55, duration: 4, lat: 30.734, lng: 104.146, score: 96, localImg: 'panda-base.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Chengdu-pandas-d10.jpg' },
    { id: 'wuhou-shrine', name: '武侯祠', city: '成都', desc: '三国文化主题祠堂，红墙竹影是热门拍照点。', category: '人文', ticket: 50, duration: 2, lat: 30.646, lng: 104.048, score: 88, localImg: 'wuhou-shrine.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Liu%20Bei%20statue%20-%20Wuhou%20Shrine%20-%20Chengdu%2C%20China%20-%20DSC05416.jpg' },
    { id: 'kuanzhai', name: '宽窄巷子', city: '成都', desc: '清代街巷改造的休闲街区，喝茶、吃小吃都很方便。', category: '休闲', ticket: 0, duration: 2, lat: 30.669, lng: 104.055, score: 83, localImg: 'kuanzhai.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Chengdu%20Kuanzhai%20Alley%20Touristic%20Spot%20Relics%20%E6%88%90%E9%83%BD%E5%AE%BD%E7%AA%84%E5%B7%B7%E5%AD%90%E6%96%87%E7%89%A9%E5%8F%91%E6%8E%98%E9%81%97%E4%BA%A7.jpg' },
    { id: 'gulangyu', name: '鼓浪屿', city: '厦门', desc: '无车小岛，万国建筑与海边琴声，需坐船前往。', category: '人文', ticket: 35, duration: 5, lat: 24.447, lng: 118.065, score: 95, localImg: 'gulangyu.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Gulangyu%20Island%20from%20Zhongshan%20Road%2C%20Xiamen.jpg' },
    { id: 'nanputuo', name: '南普陀寺', city: '厦门', desc: '依山而建的闽南古刹，旁边就是厦门大学，可顺路爬五老峰。', category: '人文', ticket: 0, duration: 2, lat: 24.436, lng: 118.099, score: 85, localImg: 'nanputuo.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Nanputuo%20Temple%2C%20Xiamen%202.jpg' },
    { id: 'huandao-road', name: '环岛路', city: '厦门', desc: '沿海骑行道与沙滩，日落时分颜色最柔和。', category: '自然', ticket: 0, duration: 2.5, lat: 24.438, lng: 118.121, score: 86, localImg: 'huandao-road.jpg', datasetImg: 'https://commons.wikimedia.org/wiki/Special:FilePath/Huandao%20Rd.JPG' }
  ];

  var CITY_COORDS = {
    '北京': [39.904, 116.407], '上海': [31.230, 121.474], '广州': [23.129, 113.264],
    '深圳': [22.543, 114.058], '成都': [30.573, 104.066], '重庆': [29.563, 106.551],
    '西安': [34.341, 108.940], '杭州': [30.274, 120.155], '南京': [32.060, 118.797],
    '苏州': [31.299, 120.585], '武汉': [30.593, 114.305], '长沙': [28.228, 112.939],
    '昆明': [25.038, 102.718], '大理': [25.606, 100.268], '丽江': [26.872, 100.233],
    '桂林': [25.274, 110.290], '厦门': [24.480, 118.089], '贵阳': [26.647, 106.630],
    '青岛': [36.067, 120.383], '三亚': [27.336, 109.512], '郑州': [34.746, 113.626],
    '济南': [36.651, 117.121], '天津': [39.343, 117.361], '沈阳': [41.805, 123.431],
    '兰州': [36.061, 103.834], '福州': [26.074, 119.296], '南昌': [28.683, 115.858],
    '合肥': [31.820, 117.227], '太原': [37.870, 112.549], '石家庄': [38.043, 114.515]
  };

  var CITY_DISTANCE = {
    '昆明|大理': 340, '大理|丽江': 170, '昆明|丽江': 510, '昆明|桂林': 980,
    '桂林|阳朔': 70, '昆明|贵阳': 520, '贵阳|长沙': 700, '长沙|武汉': 350,
    '武汉|郑州': 520, '郑州|北京': 690, '北京|上海': 1210, '上海|杭州': 175,
    '杭州|南京': 280, '南京|苏州': 215, '上海|厦门': 980, '厦门|广州': 640,
    '广州|桂林': 480, '成都|西安': 660, '西安|郑州': 480, '成都|重庆': 310,
    '重庆|长沙': 900, '成都|昆明': 850, '北京|西安': 1100, '上海|青岛': 700,
    '广州|深圳': 100, '北京|天津': 120, '杭州|黄山': 240, '西安|兰州': 630
  };

  var CORRIDORS = [
    ['昆明', '大理', '丽江'],
    ['昆明', '贵阳', '长沙', '武汉', '郑州', '北京'],
    ['昆明', '贵阳', '桂林', '广州', '深圳'],
    ['成都', '重庆', '长沙', '广州'],
    ['成都', '西安', '郑州', '北京'],
    ['西安', '郑州', '武汉', '长沙', '广州'],
    ['北京', '天津', '济南', '南京', '上海'],
    ['上海', '杭州', '南昌', '长沙', '广州'],
    ['上海', '杭州', '福州', '厦门'],
    ['桂林', '广州', '深圳', '厦门'],
    ['丽江', '大理', '昆明', '贵阳', '桂林'],
    ['兰州', '西安', '郑州', '武汉']
  ];

  var CITY_ALIASES = {
    '魔都': '上海', '帝都': '北京', '春城': '昆明', '羊城': '广州',
    '鹭岛': '厦门', '蓉城': '成都', '长安': '西安', '桂林市': '桂林'
  };

  var MIN_SPOTS_PER_DAY = 2;
  var MAX_SPOTS_PER_DAY = 3;
  var MAX_HOURS_PER_DAY = 8;
  var FOOD_LODGING_PER_DAY = 180;
  var LOCAL_DISTANCE_KM = 150;
  var STORAGE_KEYS = {
    favorites: 'travel-planner:favorites:',
    plans: 'travel-planner:plans:'
  };

  /* ==========================================================================
     3. 算法区
     ========================================================================== */

  function normalizeCity(raw) {
    try {
      var name = String(raw || '').trim().replace(/\s+/g, '');
      if (!name) return '';
      if (CITY_ALIASES[name]) return CITY_ALIASES[name];
      name = name.replace(/(市|地区|自治州|特别行政区)$/, '');
      if (CITY_ALIASES[name]) return CITY_ALIASES[name];
      return name;
    } catch (err) {
      return '';
    }
  }

  function haversine(a, b) {
    try {
      var pa = CITY_COORDS[a];
      var pb = CITY_COORDS[b];
      if (!pa || !pb) return 0;
      var rad = Math.PI / 180;
      var dLat = (pb[0] - pa[0]) * rad;
      var dLng = (pb[1] - pa[1]) * rad;
      var lat1 = pa[0] * rad;
      var lat2 = pb[0] * rad;
      var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
      return Math.round(6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)));
    } catch (err) {
      return 0;
    }
  }

  function estimateDistance(origin, destination) {
    try {
      var direct = CITY_DISTANCE[origin + '|' + destination] || CITY_DISTANCE[destination + '|' + origin];
      if (direct) return direct;
      var geo = haversine(origin, destination);
      if (geo > 0) return geo;
      return 260;
    } catch (err) {
      return 260;
    }
  }

  function corridorBetween(origin, destination) {
    try {
      var best = [];
      for (var i = 0; i < CORRIDORS.length; i += 1) {
        var line = CORRIDORS[i];
        var a = line.indexOf(origin);
        var b = line.indexOf(destination);
        if (a >= 0 && b >= 0 && a !== b) {
          var start = Math.min(a, b);
          var end = Math.max(a, b);
          var slice = line.slice(start, end + 1);
          if (!best.length || slice.length < best.length) best = slice;
        }
      }
      return best;
    } catch (err) {
      return [];
    }
  }

  function nearbyCities(city) {
    try {
      var result = [city];
      Object.keys(CITY_COORDS).forEach(function (name) {
        if (name === city) return;
        var distance = haversine(city, name);
        if (distance > 0 && distance <= LOCAL_DISTANCE_KM) result.push(name);
      });
      return result;
    } catch (err) {
      return [city];
    }
  }

  function minimumBudget(input, allSpots) {
    var origin = normalizeCity(input.origin);
    var destination = normalizeCity(input.destination);
    var days = Math.max(1, Math.min(15, Number(input.days) || 3));
    var mode = origin === destination ? 'local' : 'intercity';
    var distance = mode === 'local' ? 0 : estimateDistance(origin, destination);
    return estimateTransport(distance, days, mode) + FOOD_LODGING_PER_DAY * days;
  }

  function estimateTransport(distance, days, mode) {
    try {
      if (mode === 'local') return 30 * days;
      var rate = distance >= 800 ? 0.62 : 0.46;
      var oneWay = Math.max(20, Math.round(distance * rate));
      return oneWay * 2;
    } catch (err) {
      return 100;
    }
  }

  function buildDayPlans(spots, days) {
    try {
      var plans = [];
      for (var d = 0; d < days; d += 1) plans.push({ day: d + 1, spots: [], hours: 0 });
      var pointer = 0;
      for (var i = 0; i < plans.length; i += 1) {
        var plan = plans[i];
        var limit = Math.min(MAX_SPOTS_PER_DAY, spots.length - pointer);
        for (var j = 0; j < limit; j += 1) {
          var spot = spots[pointer];
          var hours = Number(spot.duration) || 2;
          if (plan.spots.length >= MIN_SPOTS_PER_DAY && plan.hours + hours > MAX_HOURS_PER_DAY) break;
          if (plan.hours + hours > MAX_HOURS_PER_DAY && plan.spots.length === 0 && hours > MAX_HOURS_PER_DAY) {
            pointer += 1;
            continue;
          }
          plan.spots.push(spot);
          plan.hours += hours;
          pointer += 1;
        }
      }
      while (pointer < spots.length) {
        var target = plans.slice().sort(function (a, b) { return a.spots.length - b.spots.length; })[0];
        if (!target || target.spots.length >= MAX_SPOTS_PER_DAY) break;
        var extra = spots[pointer];
        if (target.hours + (Number(extra.duration) || 2) > MAX_HOURS_PER_DAY) break;
        target.spots.push(extra);
        target.hours += Number(extra.duration) || 2;
        pointer += 1;
      }
      return { plans: plans.filter(function (p) { return p.spots.length > 0; }), rest: spots.slice(pointer) };
    } catch (err) {
      return { plans: [], rest: spots.slice() };
    }
  }

  function buildItinerary(input, allSpots) {
    try {
      var origin = normalizeCity(input.origin);
      var destination = normalizeCity(input.destination);
      var days = Math.max(1, Math.min(15, Number(input.days) || 3));
      var budget = Math.max(0, Number(input.budget) || 0);
      var mode = origin === destination ? 'local' : 'intercity';

      if (mode !== 'local' && !allSpots.some(function (spot) {
        return spot && normalizeCity(spot.city) === destination;
      })) return null;

      var cityPool;
      if (mode === 'local') {
        cityPool = nearbyCities(origin);
      } else {
        var corridor = corridorBetween(origin, destination);
        cityPool = corridor.length ? corridor.slice() : [origin, destination];
        if (cityPool.indexOf(destination) < 0) cityPool.push(destination);
      }

      var candidates = allSpots.filter(function (spot) {
        return spot && cityPool.indexOf(normalizeCity(spot.city)) >= 0;
      });
      if (!candidates.length) return null;

      candidates.sort(function (a, b) {
        return (Number(b.score) || 0) - (Number(a.score) || 0);
      });

      var distance = mode === 'local' ? 0 : estimateDistance(origin, destination);
      var transport = estimateTransport(distance, days, mode);
      var foodLodging = FOOD_LODGING_PER_DAY * days;
      var capacity = days * MAX_SPOTS_PER_DAY;

      var chosen = candidates.slice(0, capacity).slice();
      var alternatives = candidates.slice(capacity).slice();

      function totalOf(list) {
        var tickets = 0;
        list.forEach(function (spot) { tickets += Math.max(0, Number(spot.ticket) || 0); });
        return tickets + transport + foodLodging;
      }

      // 超预算时从完整候选池重新选取，避免替换时重复放回或丢失备选。
      if (totalOf(chosen) > budget) {
      var pool = candidates.slice();
      chosen = [];
      alternatives = [];
      var spending = transport + foodLodging;
      while (pool.length) {
        var bestIndex = -1;
        var bestValue = -Infinity;
        for (var k = 0; k < pool.length; k += 1) {
          var ticket = Math.max(0, Number(pool[k].ticket) || 0);
          if (spending + ticket > budget) continue;
          var value = ticket === 0 ? Infinity : (Number(pool[k].score) || 0) / ticket;
          if (value > bestValue) { bestValue = value; bestIndex = k; }
        }
        if (bestIndex < 0) break;
        var picked = pool.splice(bestIndex, 1)[0];
        chosen.push(picked);
        spending += Math.max(0, Number(picked.ticket) || 0);
      }
      alternatives = pool;
      if (spending > budget) return null;
      }

      chosen.sort(function (a, b) {
        return (Number(b.score) || 0) - (Number(a.score) || 0);
      });
      alternatives = alternatives.filter(Boolean);

      var arranged = buildDayPlans(chosen, days);
      var tickets = 0;
      chosen.forEach(function (spot) { tickets += Math.max(0, Number(spot.ticket) || 0); });
      var total = tickets + transport + foodLodging;

      return {
        origin: origin,
        destination: destination,
        mode: mode,
        date: input.date || '',
        days: days,
        budget: budget,
        route: cityPool,
        dayPlans: arranged.plans,
        alternatives: alternatives.concat(arranged.rest),
        cost: {
          tickets: tickets,
          transport: transport,
          foodLodging: foodLodging,
          total: total,
          remaining: budget - total
        }
      };
    } catch (err) {
      return null;
    }
  }

  /* ==========================================================================
     4. 渲染区
     ========================================================================== */

  var currentResult = null;
  var allSpots = BUILTIN_SPOTS.slice();
  var currentUser = 'guest';

  function $(id) {
    try { return document.getElementById(id); } catch (err) { return null; }
  }

  function escapeHtml(value) {
    try {
      return String(value === null || value === undefined ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    } catch (err) {
      return '';
    }
  }

  function money(value) {
    try {
      return '¥' + Number(value || 0).toLocaleString('zh-CN');
    } catch (err) {
      return '¥' + String(value || 0);
    }
  }

  function hours(value) {
    var number = Number(value) || 0;
    return Number.isInteger(number) ? String(number) : number.toFixed(1);
  }

  function favoritesKey() { return STORAGE_KEYS.favorites + currentUser; }
  function plansKey() { return STORAGE_KEYS.plans + currentUser; }

  function readStore(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : fallback;
    } catch (err) {
      return fallback;
    }
  }

  function writeStore(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (err) {
      return false;
    }
  }

  function isFavorite(id) {
    return readStore(favoritesKey(), []).indexOf(id) >= 0;
  }

  function toggleFavorite(id) {
    try {
      var list = readStore(favoritesKey(), []);
      var index = list.indexOf(id);
      if (index >= 0) list.splice(index, 1);
      else list.push(id);
      writeStore(favoritesKey(), list);
      renderLibrary();
      document.querySelectorAll('[data-fav-id="' + id + '"]').forEach(function (button) {
        button.textContent = index >= 0 ? '♡' : '♥';
        button.classList.toggle('is-fav', index < 0);
        button.setAttribute('aria-pressed', index < 0 ? 'true' : 'false');
      });
    } catch (err) { /* 收藏失败不改变页面 */ }
  }

  function spotCard(spot, showFavorite) {
    try {
      var imageId = 'planner-img-' + String(spot.id || 'spot').replace(/[^a-zA-Z0-9_-]/g, '');
      var favButton = showFavorite
        ? '<button class="planner-fav-btn' + (isFavorite(spot.id) ? ' is-fav' : '') + '" type="button" data-fav-id="' + escapeHtml(spot.id) + '" aria-pressed="' + (isFavorite(spot.id) ? 'true' : 'false') + '" aria-label="收藏 ' + escapeHtml(spot.name) + '">' + (isFavorite(spot.id) ? '♥' : '♡') + '</button>'
        : '';
      var ticketText = Number(spot.ticket) > 0 ? money(spot.ticket) : '免费';
      return '<article class="planner-spot">' +
        '<div class="planner-spot__media">' +
          '<img id="' + imageId + '" class="planner-spot__img" alt="" loading="lazy" decoding="async">' +
          favButton +
        '</div>' +
        '<div class="planner-spot__body">' +
          '<div class="planner-spot__title">' + escapeHtml(spot.name) + '</div>' +
          '<p class="planner-spot__desc">' + escapeHtml(spot.desc || '暂无简介') + '</p>' +
          '<div class="planner-spot__meta">' +
            '<span class="planner-chip">' + escapeHtml(spot.city) + '</span>' +
            '<span class="planner-chip planner-chip--soft">' + escapeHtml(spot.category || '其他') + '</span>' +
            '<span class="planner-spot__ticket">' + escapeHtml(ticketText) + '</span>' +
            '<span class="planner-spot__duration">' + escapeHtml(hours(spot.duration)) + ' 小时</span>' +
          '</div>' +
        '</div>' +
      '</article>';
    } catch (err) {
      return '<article class="planner-spot"><div class="planner-spot__body"><div class="planner-spot__title">' + escapeHtml(spot && spot.name) + '</div></div></article>';
    }
  }

  function bindSpotImages(root, spots) {
    try {
      if (!root) return;
      var nodes = root.querySelectorAll('.planner-spot__img');
      for (var i = 0; i < nodes.length; i += 1) {
        (function (node, index) {
          var spot = spots && spots[index];
          node.__spot = spot;
          if (!spot) return;
          getImageSrc(spot, node);
        })(nodes[i], i);
      }
    } catch (err) { /* 图片绑定异常不影响渲染 */ }
  }

  function renderOverview(result) {
    var node = $('plannerOverview');
    if (!node) return;
    var sub = result.mode === 'local'
      ? '本地周边游 · ' + escapeHtml(result.cityText || result.origin)
      : escapeHtml(result.origin) + ' → ' + escapeHtml(result.destination);
    var remain = result.cost.remaining;
    var badgeClass = remain >= 0 ? 'planner-pill--ok' : 'planner-pill--warn';
    var badgeText = remain >= 0 ? '预算剩余 ' + money(remain) : '超出预算 ' + money(Math.abs(remain));
    node.innerHTML =
      '<div class="panel__head"><h2>行程总览</h2><span class="planner-pill ' + badgeClass + '">' + badgeText + '</span></div>' +
      '<div class="planner-overview__route">' + sub + '</div>' +
      '<div class="planner-overview__stats">' +
        '<div><strong>' + result.days + '</strong><span>天</span></div>' +
        '<div><strong>' + result.dayPlans.reduce(function (sum, day) { return sum + day.spots.length; }, 0) + '</strong><span>个景点</span></div>' +
        '<div><strong>' + escapeHtml(money(result.cost.total)) + '</strong><span>预估总花费</span></div>' +
        '<div><strong>' + escapeHtml(money(result.budget)) + '</strong><span>预算</span></div>' +
      '</div>' +
      (result.date ? '<p class="hint">出发日期：' + escapeHtml(result.date) + '</p>' : '') +
      (result.route && result.route.length ? '<p class="hint">参考线路：' + result.route.map(escapeHtml).join(' → ') + '</p>' : '');
  }

  function renderBudget(result) {
    var node = $('plannerBudgetCard');
    if (!node) return;
    var cost = result.cost;
    node.innerHTML =
      '<div class="panel__head"><h2>预算明细</h2><span class="hint">按 1 人估算</span></div>' +
      '<ul class="planner-budget__list">' +
        '<li><span>门票</span><strong>' + money(cost.tickets) + '</strong></li>' +
        '<li><span>交通（往返估算）</span><strong>' + money(cost.transport) + '</strong></li>' +
        '<li><span>餐饮住宿</span><strong>' + money(cost.foodLodging) + '</strong></li>' +
        '<li class="planner-budget__total"><span>合计</span><strong>' + money(cost.total) + '</strong></li>' +
      '</ul>' +
      '<div class="planner-budget__bar"><span style="width:' + Math.min(100, Math.round(cost.total / Math.max(1, result.budget) * 100)) + '%"></span></div>' +
      '<p class="hint">交通按距离与天数估算，实际以购票平台为准。</p>';
  }

  function renderDays(result) {
    var node = $('plannerDays');
    if (!node) return;
    var html = '';
    result.dayPlans.forEach(function (plan) {
      html += '<section class="planner-day">' +
        '<div class="planner-day__head"><h3>Day ' + plan.day + '</h3><span>' + plan.spots.length + ' 个景点 · 约 ' + escapeHtml(hours(plan.hours)) + ' 小时</span></div>' +
        '<div class="planner-day__timeline">';
      plan.spots.forEach(function (spot, index) {
        html += '<div class="planner-timeline-row"><span class="planner-timeline-dot">' + (index + 1) + '</span>' + spotCard(spot, true) + '</div>';
      });
      html += '</div></section>';
    });
    node.innerHTML = html;
    bindSpotImages(node, result.dayPlans.reduce(function (list, day) { return list.concat(day.spots); }, []));
  }

  function renderAlternatives(result) {
    var box = $('plannerAlternatives');
    var list = $('plannerAltList');
    var count = $('plannerAltCount');
    if (!box || !list) return;
    if (!result.alternatives.length) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    if (count) count.textContent = '(' + result.alternatives.length + ')';
    list.innerHTML = result.alternatives.map(function (spot) { return spotCard(spot, true); }).join('');
    bindSpotImages(list, result.alternatives);
  }

  function renderLibrary() {
    try {
      var favIds = readStore(favoritesKey(), []);
      var favs = allSpots.filter(function (spot) { return favIds.indexOf(spot.id) >= 0; });
      var favNode = $('plannerFavs');
      var favCount = $('plannerFavCount');
      if (favCount) favCount.textContent = String(favs.length);
      if (favNode) {
        favNode.innerHTML = favs.length
          ? favs.map(function (spot) { return spotCard(spot, false); }).join('')
          : '<p class="hint">还没有收藏景点，点景点卡片左上角的 ♡ 即可收藏。</p>';
        bindSpotImages(favNode, favs);
      }

      var plans = readStore(plansKey(), []);
      var planNode = $('plannerSaved');
      var planCount = $('plannerPlanCount');
      if (planCount) planCount.textContent = String(plans.length);
      if (planNode) {
        planNode.innerHTML = plans.length
          ? plans.map(function (plan, index) {
              return '<div class="planner-saved__item">' +
                '<button type="button" class="planner-saved__load" data-load-plan="' + index + '">' +
                  '<strong>' + escapeHtml(plan.origin) + (plan.mode === 'local' ? ' 周边游' : ' → ' + escapeHtml(plan.destination)) + '</strong>' +
                  '<small>' + escapeHtml(plan.days) + ' 天 · ' + escapeHtml(money(plan.cost && plan.cost.total)) + ' · ' + escapeHtml(plan.savedAt || '') + '</small>' +
                '</button>' +
                '<button type="button" class="planner-saved__del" data-del-plan="' + index + '" aria-label="删除行程">×</button>' +
              '</div>';
            }).join('')
          : '<p class="hint">还没有保存行程。</p>';
      }
    } catch (err) { /* 本地存储不可用时保持空态 */ }
  }

  function showErrors(messages) {
    var box = $('plannerErrors');
    if (!box) return;
    if (!messages || !messages.length) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    box.innerHTML = '<ul>' + messages.map(function (msg) { return '<li>' + escapeHtml(msg) + '</li>'; }).join('') + '</ul>';
  }

  function setLoading(on) {
    var skeleton = $('plannerSkeleton');
    var empty = $('plannerEmpty');
    var result = $('plannerResult');
    var submit = $('plannerSubmit');
    if (skeleton) skeleton.hidden = !on;
    if (empty) empty.hidden = true;
    if (result) result.hidden = true;
    if (submit) {
      submit.disabled = Boolean(on);
      submit.textContent = on ? '规划中…' : '开始规划';
    }
  }

  function showEmpty() {
    var empty = $('plannerEmpty');
    var result = $('plannerResult');
    var skeleton = $('plannerSkeleton');
    if (skeleton) skeleton.hidden = true;
    if (result) result.hidden = true;
    if (empty) empty.hidden = false;
    var save = $('plannerSave');
    if (save) save.disabled = true;
  }

  function showResult(result) {
    var node = $('plannerResult');
    var empty = $('plannerEmpty');
    var skeleton = $('plannerSkeleton');
    if (skeleton) skeleton.hidden = true;
    if (empty) empty.hidden = true;
    if (node) node.hidden = false;
    currentResult = result;
    renderOverview(result);
    renderBudget(result);
    renderDays(result);
    renderAlternatives(result);
    var save = $('plannerSave');
    if (save) save.disabled = false;
  }

  /* ==========================================================================
     5. 事件区
     ========================================================================== */

  function validate(form) {
    var errors = [];
    var origin = normalizeCity(form.origin);
    var destination = normalizeCity(form.destination);
    var date = String(form.date || '').trim();
    var days = Number(form.days);
    var budget = Number(form.budget);

    if (!origin) errors.push('请填写出发地。');
    if (!destination) errors.push('请填写目的地。');
    if (!date) errors.push('请选择出发日期。');
    if (date) {
      var now = new Date();
      var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      var picked = new Date(date + 'T00:00:00');
      if (isNaN(picked.getTime())) errors.push('出发日期格式不正确。');
      else if (picked < today) errors.push('出发日期不能早于今天。');
    }
    if (!form.days || !Number.isFinite(days) || days < 1 || days > 15) errors.push('游玩天数需为 1–15 的整数。');
    if (form.budget === '' || !Number.isFinite(budget) || budget <= 0) errors.push('预算需填写大于 0 的数字。');

    showErrors(errors);
    return errors.length === 0 ? { origin: origin, destination: destination, date: date, days: days, budget: budget } : null;
  }

  function readForm() {
    var originNode = $('plannerOrigin');
    var destNode = $('plannerDestination');
    var dateNode = $('plannerDate');
    var daysNode = $('plannerDays');
    var budgetNode = $('plannerBudget');
    return {
      origin: originNode ? originNode.value : '',
      destination: destNode ? destNode.value : '',
      date: dateNode ? dateNode.value : '',
      days: daysNode ? daysNode.value : '',
      budget: budgetNode ? budgetNode.value : ''
    };
  }

  function loadSpots() {
    return new Promise(function (resolve) {
      try {
        var controller = typeof AbortController === 'function' ? new AbortController() : null;
        var timer = setTimeout(function () {
          if (controller) controller.abort();
          resolve(BUILTIN_SPOTS);
        }, 4000);
        var options = controller ? { signal: controller.signal, credentials: 'same-origin' } : { credentials: 'same-origin' };
        window.fetch(KAGGLE_DATA_URL, options).then(function (response) {
          if (!response || !response.ok) throw new Error('bad response');
          return response.json();
        }).then(function (data) {
          clearTimeout(timer);
          var list = data && Array.isArray(data.spots) ? data.spots : (Array.isArray(data) ? data : []);
          if (!list.length) throw new Error('empty dataset');
          allSpots = list;
          resolve(list);
        }).catch(function () {
          clearTimeout(timer);
          allSpots = BUILTIN_SPOTS.slice();
          resolve(allSpots);
        });
      } catch (err) {
        allSpots = BUILTIN_SPOTS.slice();
        resolve(allSpots);
      }
    });
  }

  function runPlanner() {
    var values = readForm();
    var valid = validate(values);
    if (!valid) return;
    setLoading(true);
    loadSpots().then(function (spots) {
      setTimeout(function () {
        try {
          var destinationKnown = spots.some(function (spot) {
            return spot && normalizeCity(spot.city) === valid.destination;
          });
          if (!destinationKnown) {
            showErrors(['暂未收录「' + valid.destination + '」的景点，请更换目的地；不会改为出发地行程。']);
            showEmpty();
            return;
          }
          var floor = minimumBudget(valid, spots);
          if (valid.budget < floor) {
            showErrors(['预算过低：仅往返交通与餐饮住宿至少约 ' + money(floor) + '（' + valid.days + ' 天），请提高预算或缩短天数。']);
            showEmpty();
            return;
          }
          var result = buildItinerary(valid, spots);
          if (!result) {
            showErrors(['预算过低，无法安排行程，请提高预算或缩短天数。']);
            showEmpty();
            return;
          }
          showErrors([]);
          result.cityText = valid.origin;
          showResult(result);
        } catch (err) {
          showErrors(['规划失败，请检查输入后重试。']);
          showEmpty();
        }
      }, 320);
    });
  }

  function resetPlanner() {
    var form = $('plannerForm');
    if (form) form.reset();
    showErrors([]);
    currentResult = null;
    setLoading(false);
    var empty = $('plannerEmpty');
    if (empty) empty.hidden = true;
    var save = $('plannerSave');
    if (save) save.disabled = true;
  }

  function saveCurrentPlan() {
    try {
      if (!currentResult) return;
      var plans = readStore(plansKey(), []);
      var record = JSON.parse(JSON.stringify(currentResult));
      record.savedAt = new Date().toLocaleString('zh-CN', { hour12: false });
      plans.unshift(record);
      if (plans.length > 20) plans = plans.slice(0, 20);
      writeStore(plansKey(), plans);
      renderLibrary();
      var button = $('plannerSave');
      if (button) {
        button.textContent = '已保存 ✓';
        setTimeout(function () { button.textContent = '保存行程'; }, 1800);
      }
    } catch (err) { /* 保存失败时静默，不改变结果 */ }
  }

  function init() {
    try {
      var root = document.getElementById('main');
      currentUser = root && root.getAttribute('data-user') ? root.getAttribute('data-user') : 'guest';
    } catch (err) {
      currentUser = 'guest';
    }

    var dateNode = $('plannerDate');
    if (dateNode && !dateNode.value) {
      try {
        var now = new Date();
        var month = String(now.getMonth() + 1).padStart(2, '0');
        var day = String(now.getDate()).padStart(2, '0');
        dateNode.value = now.getFullYear() + '-' + month + '-' + day;
      } catch (err) { /* 日期默认值失败可手动填写 */ }
    }

    var form = $('plannerForm');
    if (form) form.addEventListener('submit', function (event) {
      event.preventDefault();
      runPlanner();
    });

    var reset = $('plannerReset');
    if (reset) reset.addEventListener('click', resetPlanner);

    var save = $('plannerSave');
    if (save) save.addEventListener('click', saveCurrentPlan);

    document.addEventListener('click', function (event) {
      try {
        var target = event.target;
        if (!target || !target.getAttribute) return;
        var favId = target.getAttribute('data-fav-id');
        if (favId) {
          toggleFavorite(favId);
          return;
        }
        var loadIndex = target.getAttribute('data-load-plan');
        if (loadIndex !== null && loadIndex !== undefined) {
          var plans = readStore(plansKey(), []);
          var plan = plans[Number(loadIndex)];
          if (!plan) return;
          var originNode = $('plannerOrigin');
          var destNode = $('plannerDestination');
          var dateNode2 = $('plannerDate');
          var daysNode = $('plannerDays');
          var budgetNode = $('plannerBudget');
          if (originNode) originNode.value = plan.origin || '';
          if (destNode) destNode.value = plan.destination || '';
          if (dateNode2) dateNode2.value = plan.date || '';
          if (daysNode) daysNode.value = plan.days || 3;
          if (budgetNode) budgetNode.value = plan.budget || '';
          showResult(plan);
        }
        var delIndex = target.getAttribute('data-del-plan');
        if (delIndex !== null && delIndex !== undefined) {
          var list = readStore(plansKey(), []);
          list.splice(Number(delIndex), 1);
          writeStore(plansKey(), list);
          renderLibrary();
        }
      } catch (err) { /* 点击代理异常不影响页面 */ }
    });

    renderLibrary();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
