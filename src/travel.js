'use strict';

/**
 * AI 旅行规划
 * - 管理后台配置 OpenAI 兼容接口（DeepSeek / 通义 / OpenAI）
 * - 可选 SerpAPI 搜索，把真实网页结果作为参考
 * - 生成 Markdown 行程，支持导出 .ics 日历
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');

const CONFIG_NAME = 'travelConfig';
const PLANS = 'travelPlans';

const PRESETS = {
  deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  qwen: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  custom: { baseUrl: '', model: '' },
};

const DEFAULT_CONFIG = {
  provider: 'deepseek',
  baseUrl: PRESETS.deepseek.baseUrl,
  model: PRESETS.deepseek.model,
  apiKey: '',
  serpApiKey: '',
  enabled: true,
  lastTestAt: null,
  lastTestOk: null,
  lastTestMessage: '',
};

/* ------------------------------------------------------------------ */
/* 本地知识库：未配置 AI Key 时也能排出有具体地点的行程                  */
/* 只放常识性地点与区域，不写易变的票价和营业时间                        */
/* ------------------------------------------------------------------ */

const CITY_KB = {
  成都: {
    area: '春熙路 / 宽窄巷子一带，地铁通达性好',
    move: '地铁为主，市区景点多在 30 分钟内',
    spots: [
      { n: '宽窄巷子', a: '青羊区', t: '人文', d: '2 小时', tip: '清晨人少，拍照更舒服' },
      { n: '成都大熊猫繁育研究基地', a: '成华区', t: '自然', d: '3 小时', tip: '尽量 8 点前到，熊猫更活跃' },
      { n: '武侯祠', a: '武侯区', t: '人文', d: '2 小时', tip: '出门就是锦里，可以顺路逛' },
      { n: '杜甫草堂', a: '青羊区', t: '人文', d: '2 小时', tip: '园林安静，适合慢慢走' },
      { n: '人民公园', a: '青羊区', t: '休闲', d: '1.5 小时', tip: '点一碗盖碗茶，看本地生活' },
      { n: '东郊记忆', a: '成华区', t: '摄影', d: '2 小时', tip: '工业风街区，傍晚光线好' },
      { n: '文殊院', a: '青羊区', t: '人文', d: '1.5 小时', tip: '周边小吃街值得留肚子' },
      { n: '锦里古街', a: '武侯区', t: '美食', d: '1.5 小时', tip: '小吃多，别一次买太多' },
    ],
    food: ['火锅', '串串香', '担担面', '钟水饺', '甜水面', '钵钵鸡'],
  },
  重庆: {
    area: '解放碑 / 观音桥，轨道交通方便',
    move: '轨道交通 + 步行，山城台阶多，穿舒适鞋',
    spots: [
      { n: '洪崖洞', a: '渝中区', t: '摄影', d: '1.5 小时', tip: '亮灯后从嘉陵江对岸拍全景' },
      { n: '磁器口古镇', a: '沙坪坝区', t: '人文', d: '2 小时', tip: '早上逛人少' },
      { n: '李子坝轻轨穿楼', a: '渝中区', t: '摄影', d: '40 分钟', tip: '观景平台拍照，注意安全' },
      { n: '山城步道', a: '渝中区', t: '自然', d: '2 小时', tip: '下坡多，量力而行' },
      { n: '鹅岭二厂', a: '渝中区', t: '摄影', d: '1.5 小时', tip: '文创园区，适合慢慢拍' },
      { n: '长江索道', a: '渝中区', t: '休闲', d: '1 小时', tip: '排队较长，避开周末高峰' },
    ],
    food: ['火锅', '小面', '酸辣粉', '烤鱼', '豆花饭'],
  },
  北京: {
    area: '东直门 / 王府井一带，地铁二环内最省心',
    move: '地铁为主，热门景点建议提前预约',
    spots: [
      { n: '故宫博物院', a: '东城区', t: '人文', d: '半天', tip: '提前预约，周一通常闭馆' },
      { n: '景山公园', a: '西城区', t: '摄影', d: '1 小时', tip: '登顶可俯瞰故宫中轴线' },
      { n: '什刹海 / 后海', a: '西城区', t: '休闲', d: '2 小时', tip: '傍晚散步最舒服' },
      { n: '天坛公园', a: '东城区', t: '人文', d: '2 小时', tip: '祈年殿是精华' },
      { n: '颐和园', a: '海淀区', t: '自然', d: '半天', tip: '面积大，留足体力' },
      { n: '南锣鼓巷', a: '东城区', t: '美食', d: '1.5 小时', tip: '人多，可往旁边胡同绕' },
      { n: '798 艺术区', a: '朝阳区', t: '摄影', d: '2 小时', tip: '展览多，留意开放时间' },
    ],
    food: ['烤鸭', '炸酱面', '涮羊肉', '豆汁焦圈', '老北京酸奶'],
  },
  上海: {
    area: '人民广场 / 静安寺，地铁换乘方便',
    move: '地铁 + 步行，街区之间距离短',
    spots: [
      { n: '外滩', a: '黄浦区', t: '摄影', d: '1.5 小时', tip: '亮灯后从浦东看万国建筑' },
      { n: '豫园 / 城隍庙', a: '黄浦区', t: '人文', d: '2 小时', tip: '小吃街人多，注意随身物品' },
      { n: '田子坊', a: '黄浦区', t: '休闲', d: '1.5 小时', tip: '弄堂小店，适合慢逛' },
      { n: '上海博物馆', a: '黄浦区', t: '人文', d: '2 小时', tip: '免费馆，建议提前预约' },
      { n: '武康路', a: '徐汇区', t: '摄影', d: '1.5 小时', tip: '梧桐树影，适合散步拍照' },
      { n: '陆家嘴滨江', a: '浦东新区', t: '夜生活', d: '1.5 小时', tip: '夜跑和看江景都合适' },
    ],
    food: ['小笼包', '生煎', '葱油拌面', '本帮红烧肉', '鲜肉月饼'],
  },
  杭州: {
    area: '湖滨 / 武林广场，环湖公交与地铁都方便',
    move: '环湖步行 + 公交，西湖景区周末容易堵',
    spots: [
      { n: '西湖', a: '西湖区', t: '自然', d: '半天', tip: '沿苏堤走一段，风景最集中' },
      { n: '灵隐寺', a: '西湖区', t: '人文', d: '2.5 小时', tip: '香火旺，早上更清静' },
      { n: '河坊街', a: '上城区', t: '美食', d: '1.5 小时', tip: '小吃和伴手礼集中' },
      { n: '中国茶叶博物馆', a: '西湖区', t: '人文', d: '1.5 小时', tip: '可以了解龙井茶' },
      { n: '西溪湿地', a: '西湖区', t: '自然', d: '半天', tip: '坐船慢游，注意蚊虫' },
      { n: '南宋御街', a: '上城区', t: '休闲', d: '1.5 小时', tip: '夜里灯笼很好看' },
    ],
    food: ['西湖醋鱼', '龙井虾仁', '片儿川', '葱包桧', '定胜糕'],
  },
  西安: {
    area: '钟楼 / 南门，古城内步行友好',
    move: '地铁 + 步行，兵马俑建议报正规一日游',
    spots: [
      { n: '兵马俑', a: '临潼区', t: '人文', d: '半天', tip: '请讲解才看得懂，预留往返时间' },
      { n: '西安城墙', a: '碑林区', t: '人文', d: '2 小时', tip: '南门上城墙，可骑行一圈' },
      { n: '大雁塔 / 大唐不夜城', a: '雁塔区', t: '夜生活', d: '2 小时', tip: '晚上灯光和演出最热闹' },
      { n: '陕西历史博物馆', a: '雁塔区', t: '人文', d: '2.5 小时', tip: '免费但需提前预约' },
      { n: '回民街', a: '莲湖区', t: '美食', d: '1.5 小时', tip: '往大皮院方向走更本地' },
      { n: '小雁塔', a: '碑林区', t: '休闲', d: '1.5 小时', tip: '比大雁塔清静' },
    ],
    food: ['肉夹馍', '羊肉泡馍', 'biangbiang 面', '凉皮', '甑糕'],
  },
  大理: {
    area: '大理古城 / 才村，方便看洱海',
    move: '环洱海建议包车或租电动车，注意防晒',
    spots: [
      { n: '洱海生态廊道', a: '洱海西岸', t: '自然', d: '半天', tip: '骑行或步行，日落最漂亮' },
      { n: '大理古城', a: '大理市', t: '人文', d: '2 小时', tip: '人民路小店值得逛' },
      { n: '喜洲古镇', a: '喜洲', t: '人文', d: '2 小时', tip: '麦田和老宅院，拍照好看' },
      { n: '崇圣寺三塔', a: '大理市', t: '人文', d: '2 小时', tip: '倒影池是经典机位' },
      { n: '双廊', a: '洱海东岸', t: '休闲', d: '半天', tip: '适合发呆看海' },
    ],
    food: ['乳扇', '饵丝', '酸辣鱼', '野生菌火锅', '喜洲粑粑'],
  },
  厦门: {
    area: '中山路 / 思明区，公交和地铁覆盖好',
    move: '公交 + 步行，鼓浪屿需提前买船票',
    spots: [
      { n: '鼓浪屿', a: '鼓浪屿', t: '人文', d: '半天', tip: '船票提前买，岛上全程步行' },
      { n: '南普陀寺', a: '思明区', t: '人文', d: '1.5 小时', tip: '旁边就是厦大，可顺路' },
      { n: '环岛路', a: '思明区', t: '自然', d: '2 小时', tip: '傍晚骑行最舒服' },
      { n: '沙坡尾', a: '思明区', t: '摄影', d: '1.5 小时', tip: '老渔港改造，小店很多' },
      { n: '曾厝垵', a: '思明区', t: '美食', d: '1.5 小时', tip: '小吃街，人多注意随身物品' },
    ],
    food: ['沙茶面', '海蛎煎', '土笋冻', '姜母鸭', '花生汤'],
  },
  长沙: {
    area: '五一广场 / 黄兴路，地铁直达',
    move: '地铁 + 步行，景点集中',
    spots: [
      { n: '橘子洲', a: '岳麓区', t: '自然', d: '2 小时', tip: '园区大，可坐小火车' },
      { n: '岳麓山 / 岳麓书院', a: '岳麓区', t: '人文', d: '半天', tip: '爱晚亭是经典打卡点' },
      { n: '湖南省博物院', a: '开福区', t: '人文', d: '2.5 小时', tip: '免费需预约，马王堆展必看' },
      { n: '太平老街', a: '天心区', t: '美食', d: '1.5 小时', tip: '小吃排队长，错峰去' },
      { n: '谢子龙影像艺术馆', a: '岳麓区', t: '摄影', d: '1.5 小时', tip: '建筑本身很好拍' },
    ],
    food: ['臭豆腐', '糖油粑粑', '口味虾', '米粉', '茶颜悦色'],
  },
  三亚: {
    area: '大东海 / 亚龙湾，按海滩选住宿',
    move: '打车或公交，景点之间距离较远',
    spots: [
      { n: '亚龙湾', a: '吉阳区', t: '自然', d: '半天', tip: '沙细水清，适合游泳' },
      { n: '蜈支洲岛', a: '海棠区', t: '自然', d: '半天', tip: '船票提前订，注意防晒' },
      { n: '大东海', a: '吉阳区', t: '休闲', d: '2 小时', tip: '傍晚人少，适合散步' },
      { n: '天涯海角', a: '崖州区', t: '摄影', d: '2 小时', tip: '离市区远，留足路程时间' },
      { n: '第一市场', a: '吉阳区', t: '美食', d: '1.5 小时', tip: '买海鲜记得先问价' },
    ],
    food: ['清补凉', '椰子鸡', '海鲜', '抱罗粉', '文昌鸡'],
  },
};

const GENERIC_KB = {
  area: '建议住在市中心或交通枢纽附近，方便往返',
  move: '以公共交通为主，每天控制在 2–3 个点',
  spots: [
    { n: '城市地标 / 老城区', a: '市中心', t: '人文', d: '2 小时', tip: '从最有代表性的街区开始认识这座城' },
    { n: '当地博物馆', a: '市区', t: '人文', d: '2 小时', tip: '先了解历史，后面逛得更明白；提前查预约' },
    { n: '城市公园或滨水步道', a: '市区', t: '自然', d: '1.5 小时', tip: '适合午后慢走，注意防晒' },
    { n: '特色街区与市场', a: '老城', t: '美食', d: '2 小时', tip: '看本地人生活，尝当季小吃' },
    { n: '观景台或制高点', a: '市区', t: '摄影', d: '1.5 小时', tip: '傍晚光线最好，先查是否需要预约' },
    { n: '文创园区 / 书店', a: '市区', t: '休闲', d: '1.5 小时', tip: '雨天备选，节奏轻松' },
  ],
  food: ['当地特色小吃', '本地家常菜馆', '夜市排档'],
};

function getConfig() {
  let config = db.object(CONFIG_NAME, null);
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    config = { ...DEFAULT_CONFIG };
    db.put(CONFIG_NAME, config);
    return config;
  }
  for (const key of Object.keys(DEFAULT_CONFIG)) {
    if (config[key] === undefined) config[key] = DEFAULT_CONFIG[key];
  }
  return config;
}

function saveConfig(patch) {
  const config = getConfig();
  Object.assign(config, patch);
  db.touch(CONFIG_NAME);
  return config;
}

function publicConfig() {
  const config = getConfig();
  return {
    provider: config.provider,
    baseUrl: config.baseUrl,
    model: config.model,
    enabled: Boolean(config.enabled),
    hasKey: Boolean(config.apiKey),
    hasSerpKey: Boolean(config.serpApiKey),
    lastTestAt: config.lastTestAt,
    lastTestOk: config.lastTestOk,
    lastTestMessage: config.lastTestMessage,
  };
}

const presetOf = (provider) => PRESETS[provider] || PRESETS.custom;

/* ------------------------------------------------------------------ */
/* 模型调用                                                            */
/* ------------------------------------------------------------------ */

async function chat(messages, options = {}) {
  const config = getConfig();
  if (!config.apiKey) throw new Error('还没有配置大模型 API Key，请到「后台 → 旅行设置」填写。');
  const base = String(config.baseUrl || presetOf(config.provider).baseUrl || '').replace(/\/+$/, '');
  if (!base) throw new Error('还没有配置模型接口地址。');

  const res = await fetch(base + '/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer ' + config.apiKey,
    },
    body: JSON.stringify({
      model: config.model || presetOf(config.provider).model,
      messages,
      temperature: options.temperature != null ? options.temperature : 0.7,
      max_tokens: options.maxTokens || 2800,
      stream: false,
    }),
    signal: AbortSignal.timeout(options.timeout || 75000),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`模型接口返回 ${res.status}：${text.slice(0, 240)}`);
  }
  const data = await res.json();
  const content = data && data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content
    : '';
  if (!content || !String(content).trim()) throw new Error('模型没有返回内容，请稍后再试。');
  return String(content).trim();
}

/* ------------------------------------------------------------------ */
/* 网页搜索（可选）                                                     */
/* ------------------------------------------------------------------ */

async function searchWeb(destination, days) {
  const config = getConfig();
  if (!config.serpApiKey) return { results: [], used: false, error: '' };

  try {
    const url = new URL('https://serpapi.com/search.json');
    url.searchParams.set('engine', 'google');
    url.searchParams.set('q', `${destination} 旅游 景点 美食 住宿 ${days}天`);
    url.searchParams.set('hl', 'zh-cn');
    url.searchParams.set('gl', 'cn');
    url.searchParams.set('num', '8');
    url.searchParams.set('api_key', config.serpApiKey);

    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    const data = await res.json();
    const results = (data.organic_results || []).slice(0, 6).map((item) => ({
      title: item.title || '',
      snippet: item.snippet || '',
      link: item.link || '',
    }));
    return { results, used: results.length > 0, error: '' };
  } catch (err) {
    return { results: [], used: false, error: err.message || String(err) };
  }
}

/* ------------------------------------------------------------------ */
/* 生成行程                                                            */
/* ------------------------------------------------------------------ */

const SYSTEM_PROMPT = `你是一位资深中文旅行规划师，擅长把目的地信息整理成可以直接执行的行程。

请严格遵守：
1. 使用简体中文和 Markdown 输出。
2. 先在「## Day 1」前写「## 交通与路线」一节，列出出发地→途经停留城市→目的地的交通方式、参考时长和单人费用；参考用户提供的本地路线信息，不要凭空改动。
3. 从「## Day 1 · 小标题」开始，一直到「## Day N · 小标题」，N 必须等于用户给出的天数；Day 1 要写从出发地启程，最后一天要写返程。
4. 每天分「上午 / 下午 / 晚上」三段，写清楚具体区域、活动、交通方式和用餐建议；不确定的信息标注“以现场为准”，不要编造精确票价。
5. 若有途经停留城市，增加「## 途经停留建议」一节，写明停留时长与可逛景点。
6. 最后补充「## 实用贴士」和「## 预算参考」两节；预算须包含往返大交通。
5. 不要输出寒暄、免责声明或与行程无关的内容。`;

function buildMessages(input, research) {
  const lines = [
    `出发地：${input.origin || '未填写'}`,
    `目的地：${input.destination}`,
    `天数：${input.days} 天`,
    `出发日期：${input.startDate || '未指定'}`,
    `同行人数：${input.travelers} 人`,
    `预算：${input.budget || '未指定'}`,
    `偏好：${input.preferences.length ? input.preferences.join('、') : '无特别偏好'}`,
    `节奏：${input.pace}`,
    `其他要求：${input.notes || '无'}`,
    `交通偏好：${input.transport || '智能'}`,
    `途经停留：${input.stopover === false || input.stopover === 'false' ? '不需要' : '可以安排'}`,
  ];
  if (input.route && input.route.mode !== 'none') {
    lines.push(
      '',
      `本地路线参考：${input.route.origin} → ${input.route.stopovers.map((s) => s.city).join(' → ')}${input.route.stopovers.length ? ' → ' : ''}${input.route.destination}`,
      `建议交通：${input.route.label}，单程约 ${minutesText(input.route.totalMin)}，费用 ${money(input.route.low)}–${money(input.route.high)}/人。`,
      ...input.route.tips
    );
  }

  if (research.used) {
    lines.push('', '以下是从网页搜索到的参考信息（可能不完整，请自行判断）：');
    research.results.forEach((item, index) => {
      lines.push(`${index + 1}. ${item.title}｜${item.snippet}｜${item.link}`);
    });
  }

  lines.push('', `请为我生成这份 ${input.destination} 的 ${input.days} 天行程。`);
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: lines.join('\n') },
  ];
}

/* ------------------------------------------------------------------ */
/* 路径规划：出发地 → 途经停留 → 目的地（纯本地，不用 API Key）           */
/* ------------------------------------------------------------------ */

const ROUTE_FILE = path.join(__dirname, '..', 'data', 'travel-route-data.json');
let routeCache;

function routeData() {
  if (routeCache !== undefined) return routeCache;
  try {
    routeCache = JSON.parse(fs.readFileSync(ROUTE_FILE, 'utf8'));
  } catch (err) {
    routeCache = {
      cities: {},
      corridors: [],
      model: {
        rail: { speedKmhDefault: 250, detourFactor: 1.22, farePerKm: 0.38, baseFare: 45, stationMinutes: 2, bufferMinutes: 25, lowFactor: 0.82, highFactor: 1.24 },
        flight: { cruiseKmh: 750, baseMinutes: 75, farePerKm: 0.52, baseFare: 180, lowFactor: 0.58, highFactor: 1.32, airportMinutes: 150 },
        drive: { speedKmh: 85, detourFactor: 1.3, costPerKm: 1.15 },
        railPreferredKm: 1100,
        flightMinimumKm: 500,
      },
      generic: GENERIC_KB,
    };
  }
  return routeCache;
}

const normalizePlace = (text) =>
  String(text || '')
    .replace(/[\s，,。！？!?、（）()]/g, '')
    .replace(/(特别行政区|自治区|省|市|区|县|站)$/g, '');

function resolveCity(text) {
  const raw = normalizePlace(text);
  if (!raw) return null;
  const cities = routeData().cities;
  const names = Object.keys(cities).sort((a, b) => b.length - a.length);
  for (const name of names) {
    const aliases = [name, ...(cities[name].alias || [])].map(normalizePlace);
    if (aliases.some((a) => a && (raw === a || raw.includes(a)))) {
      return { name, info: cities[name] };
    }
  }
  const fallback = Object.keys(CITY_KB).find((city) => raw.includes(city));
  if (fallback) return { name: fallback, info: CITY_KB[fallback] };
  return null;
}

function cityInfo(name) {
  const found = resolveCity(name);
  if (found) return found.info;
  return routeData().generic || GENERIC_KB;
}

/* ------------------------------------------------------------------ */
/* 行程配图：把涉及城市的景点照片补进行程正文                            */
/* 只取本地知识库里已有的 img 字段，不改动已保存的原始 Markdown          */
/* ------------------------------------------------------------------ */

const escapeRegExp = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function spotImageMap(plan) {
  const map = new Map();
  const addSpot = (spot) => {
    const name = String((spot && spot.n) || '').trim();
    const valid = (img) => /^\/(?:images|assets)\//.test(String(img || '').trim());
    const imgs = Array.isArray(spot && spot.imgs) ? spot.imgs.filter(valid) : [];
    const cover = String((spot && spot.img) || '').trim();
    if (!name || (!imgs.length && !valid(cover))) return;
    if (!map.has(name)) map.set(name, imgs.length ? imgs : [cover]);
  };
  const addCity = (name) => {
    if (!name) return;
    const found = resolveCity(name);
    const info = found ? found.info : cityInfo(name);
    (info.spots || []).forEach(addSpot);
  };

  addCity(plan.origin);
  addCity(plan.destination);
  (plan.route && plan.route.stopovers || []).forEach((stop) => {
    addCity(stop.city);
    (stop.spots || []).forEach(addSpot);
  });
  return map;
}

/** 给行程 Markdown 里的景点补实景图（每处提到的景点都配图，保持幂等） */
function decoratePlanWithImages(plan) {
  const source = String((plan && plan.plan) || '');
  if (!source) return source;
  const imageMap = spotImageMap(plan);
  if (!imageMap.size) return source;

  const existing = new Set();
  const imageRe = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let match;
  while ((match = imageRe.exec(source))) existing.add(match[2]);

  const lines = source.split('\n');
  const insertions = new Map();
  const usedCount = new Map();
  const eligible = (line) => {
    const trimmed = line.trim();
    return Boolean(trimmed) && !/^[#>|`\s]/.test(trimmed) && !trimmed.startsWith('![');
  };

  // 每一行独立处理：先匹配加粗景点，再兜底匹配正文提到的名字；同一行最多 2 张
  // 不跨行去重 —— 行程里多次提到同一景点时，每处都配图，并依次轮换该景点的不同角度
  lines.forEach((line, index) => {
    if (!eligible(line)) return;
    const added = new Set();
    const hits = [];
    const collect = (boldOnly) => {
      for (const [name, imgs] of imageMap) {
        if (hits.length >= 2) break;
        if (added.has(name) || imgs.some((img) => existing.has(img))) continue;
        const escaped = escapeRegExp(name);
        const boldHit = new RegExp(`\\*\\*${escaped}\\*\\*`).test(line);
        if (boldOnly) {
          if (!boldHit) continue;
        } else {
          if (boldHit || escaped.length < 3 || !new RegExp(escaped).test(line)) continue;
        }
        const n = usedCount.get(name) || 0;
        hits.push([name, imgs[n % imgs.length]]);
        usedCount.set(name, n + 1);
        added.add(name);
      }
    };
    collect(true);
    collect(false);
    if (hits.length) insertions.set(index, hits);
  });

  const out = [];
  lines.forEach((line, index) => {
    out.push(line);
    const indent = /^\s*[-*+]\s+/.test(line) ? '  ' : '';
    (insertions.get(index) || []).forEach(([name, img]) => {
      out.push(`${indent}![${name}风光](${img})`);
    });
  });
  return out.join('\n');
}

function haversine(a, b) {
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const money = (value) => `¥${Math.round(value).toLocaleString('zh-CN')}`;
const minutesText = (min) => {
  const hours = Math.floor(min / 60);
  const mins = Math.round(min % 60);
  return hours ? `${hours} 小时${mins ? ` ${mins} 分` : ''}` : `${mins} 分钟`;
};
const tagsOf = (spot) => String(spot.t || '').split(/[,，/、]/).map((s) => s.trim()).filter(Boolean);

/** 城市封面图（由图片脚本写入 route_data.json），无图返回空串 */
const coverOf = (name) => {
  const info = routeData().cities[name];
  return (info && info.cover) || '';
};

function parseBudget(text) {
  const raw = String(text || '');
  const match = raw.match(/(\d+(?:\.\d+)?)\s*(万|千|k)?/i);
  if (!match) return 0;
  let value = Number(match[1]);
  const unit = (match[2] || '').toLowerCase();
  if (unit === '万') value *= 10000;
  else if (unit === '千' || unit === 'k') value *= 1000;
  return value;
}

function corridorBetween(fromName, toName) {
  const options = [];
  for (const corridor of routeData().corridors) {
    const i = corridor.stations.indexOf(fromName);
    const j = corridor.stations.indexOf(toName);
    if (i < 0 || j < 0 || i === j) continue;
    const stations = corridor.stations.slice(Math.min(i, j), Math.max(i, j) + 1);
    options.push({ corridor, stations, hops: Math.abs(i - j) });
  }
  options.sort((a, b) => a.hops - b.hops);
  return options[0] || null;
}

function estimateRail(fromName, toName, corridor) {
  const model = routeData().model.rail;
  const from = cityInfo(fromName);
  const to = cityInfo(toName);
  const straight = from.lat && to.lat ? haversine(from, to) : 300;
  const stations = corridor ? corridor.stations : [fromName, toName];
  let km = 0;
  for (let i = 1; i < stations.length; i += 1) {
    const a = cityInfo(stations[i - 1]);
    const b = cityInfo(stations[i]);
    km += a.lat && b.lat ? haversine(a, b) : straight / Math.max(1, stations.length - 1);
  }
  const actualKm = km * (model.detourFactor || 1.22);
  const speed = (corridor && corridor.speedKmh) || model.speedKmhDefault || 250;
  const minutes = Math.round(
    (actualKm / speed) * 60 +
      Math.max(0, stations.length - 2) * (model.stationMinutes || 2) +
      (model.bufferMinutes || 25)
  );
  const fare = (model.baseFare || 45) + straight * (model.farePerKm || 0.38);
  return {
    mode: 'rail',
    label: corridor ? corridor.name : '动车 / 城际铁路',
    minutes,
    km: Math.round(actualKm),
    low: Math.round(fare * (model.lowFactor || 0.82)),
    high: Math.round(fare * (model.highFactor || 1.24)),
    stations,
    note: corridor ? corridor.note || '' : '未在内置线路库中，按同类车次估算，请以 12306 查询为准。',
  };
}

function estimateFlight(fromName, toName) {
  const model = routeData().model.flight;
  const from = cityInfo(fromName);
  const to = cityInfo(toName);
  const straight = from.lat && to.lat ? haversine(from, to) : 1200;
  const minutes = Math.round((model.baseMinutes || 75) + (straight / (model.cruiseKmh || 750)) * 60);
  const fare = (model.baseFare || 180) + straight * (model.farePerKm || 0.52);
  return {
    mode: 'flight',
    label: '飞机',
    minutes,
    km: Math.round(straight),
    low: Math.round(fare * (model.lowFactor || 0.58)),
    high: Math.round(fare * (model.highFactor || 1.32)),
    note: '提前 2 小时到机场，托运行李与安检另留时间；票价随日期浮动较大。',
  };
}

function estimateDrive(fromName, toName) {
  const model = routeData().model.drive;
  const from = cityInfo(fromName);
  const to = cityInfo(toName);
  const straight = from.lat && to.lat ? haversine(from, to) : 600;
  const km = Math.round(straight * (model.detourFactor || 1.3));
  return {
    mode: 'drive',
    label: '自驾 / 包车',
    minutes: Math.round((km / (model.speedKmh || 85)) * 60),
    km,
    low: Math.round(km * (model.costPerKm || 1.15) * 0.85),
    high: Math.round(km * (model.costPerKm || 1.15) * 1.25),
    note: '费用含油费与高速通行费的粗略估算，不含停车费和租车费。',
  };
}

function pickStopovers(stations, fromName, toName, prefs, days, allowStop) {
  if (!allowStop || stations.length <= 2) return [];
  const maxStops = days >= 6 ? 2 : days >= 4 || (days >= 3 && stations.length >= 5) ? 1 : 0;
  if (!maxStops) return [];
  const candidates = stations
    .slice(1, -1)
    .map((name) => ({ name, info: cityInfo(name) }))
    .filter((item) => (item.info.spots || []).length > 0)
    .map((item) => {
      const score = (item.info.spots || []).reduce(
        (sum, spot) => sum + tagsOf(spot).filter((tag) => prefs.some((p) => tag.includes(p) || p.includes(tag))).length,
        0
      );
      return { ...item, score };
    })
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'zh-CN'));
  return candidates.slice(0, maxStops).map((item) => {
    const tagScore = (spot) => tagsOf(spot).filter((tag) => prefs.some((p) => tag.includes(p) || p.includes(tag))).length;
    const allSpots = (item.info.spots || []).slice();
    const shortSpots = allSpots.filter((spot) => !/半天|以上|全天/.test(String(spot.d || '')));
    const spots = (shortSpots.length ? shortSpots : allSpots).sort((a, b) => tagScore(b) - tagScore(a));
    return {
      city: item.name,
      cover: coverOf(item.name),
      spots: spots.slice(0, 2),
      station: item.info.hub || `${item.name}站`,
      minutes: 90 + Math.min(90, spots.length * 30),
    };
  });
}

function planRoute(input) {
  const originText = String(input.origin || '').trim();
  const destText = String(input.destination || '').trim();
  const prefs = Array.isArray(input.preferences) ? input.preferences : [];
  const days = Math.min(30, Math.max(1, Number(input.days) || 3));
  const transport = ['智能', '高铁', '飞机', '自驾'].includes(input.transport) ? input.transport : '智能';
  const allowStop = input.stopover !== false && input.stopover !== 'false';
  const from = resolveCity(originText);
  const to = resolveCity(destText);

  if (!from || !to || from.name === to.name) {
    return {
      origin: originText || '出发地',
      destination: destText,
      sameCity: Boolean(from && to && from.name === to.name),
      mode: 'none',
      label: '市内行程',
      distanceKm: 0,
      segments: [],
      stopovers: [],
      totalMin: 0,
      low: 0,
      high: 0,
      images: { origin: '', destination: to ? coverOf(to.name) : '' },
      summary: !to
        ? '未识别目的地城市，按通用城市行程生成；可以换个更具体的城市名。'
        : from && from.name === to.name
          ? '出发地与目的地同城，按市内行程规划。'
          : '未识别出发地城市，行程只覆盖目的地市内游览。',
      tips: [],
    };
  }

  const corridorHit = corridorBetween(from.name, to.name);
  const distance = haversine(from.info, to.info);
  const model = routeData().model;
  const budget = parseBudget(input.budget);
  const perPersonBudget = budget > 0 && /总|全部|全家/.test(String(input.budget || ''))
    ? budget / Math.max(1, Number(input.travelers) || 1)
    : budget;
  const tightBudget = perPersonBudget > 0 && perPersonBudget < 1500;

  let leg;
  let corridor = corridorHit;
  if (transport === '自驾') leg = estimateDrive(from.name, to.name);
  else if (transport === '飞机') leg = distance >= 300 ? estimateFlight(from.name, to.name) : estimateRail(from.name, to.name, corridor && corridor.corridor);
  else if (transport === '高铁') leg = estimateRail(from.name, to.name, corridor && corridor.corridor);
  else if (corridor && (distance <= (model.railPreferredKm || 1100) || days >= 5 || tightBudget)) leg = estimateRail(from.name, to.name, corridor.corridor);
  else if (distance <= 500) leg = estimateRail(from.name, to.name, corridor && corridor.corridor);
  else if (tightBudget && distance <= 1800) leg = estimateRail(from.name, to.name, corridor && corridor.corridor);
  else leg = estimateFlight(from.name, to.name);

  if (leg.mode === 'flight') corridor = null;
  const stations = leg.mode === 'rail' && corridor ? corridor.stations : [from.name, to.name];
  let stopovers = pickStopovers(stations, from.name, to.name, prefs, days, allowStop && leg.mode !== 'flight');
  if (!stopovers.length && (leg.mode === 'drive' || (leg.mode === 'rail' && !corridor)) && allowStop && days >= 4) {
    const cities = routeData().cities;
    const midpoint = { lat: (from.info.lat + to.info.lat) / 2, lng: (from.info.lng + to.info.lng) / 2 };
    const nearby = Object.keys(cities)
      .filter((name) => (cities[name].spots || []).length && name !== from.name && name !== to.name)
      .map((name) => ({ name, info: cities[name], km: haversine(midpoint, cities[name]) }))
      .sort((a, b) => a.km - b.km)[0];
    if (nearby && nearby.km <= 220 && haversine(from.info, nearby.info) > 120 && haversine(nearby.info, to.info) > 120) {
      stopovers = pickStopovers([from.name, nearby.name, to.name], from.name, to.name, prefs, days, true);
    }
  }
  const stopExtra = stopovers.reduce((sum, stop) => sum + 60 + Math.min(120, stop.minutes), 0);

  const path = [from.name, ...stopovers.map((s) => s.city), to.name];
  const weights = [];
  for (let i = 1; i < path.length; i += 1) {
    const a = cityInfo(path[i - 1]);
    const b = cityInfo(path[i]);
    weights.push(a.lat && b.lat ? haversine(a, b) : 1);
  }
  const totalWeight = weights.reduce((sum, value) => sum + value, 0) || 1;
  const segments = path.slice(0, -1).map((name, index) => ({
    from: name,
    to: path[index + 1],
    mode: leg.mode,
    label: leg.label,
    minutes: Math.max(15, Math.round((leg.minutes * weights[index]) / totalWeight)),
    fareLow: Math.round((leg.low * weights[index]) / totalWeight),
    fareHigh: Math.round((leg.high * weights[index]) / totalWeight),
  }));

  const tips = [];
  if (leg.mode === 'rail') tips.push('高铁建议提前 30–60 分钟到站，二等座 A/F 靠窗；同站换乘至少留 30 分钟。');
  if (leg.mode === 'flight') tips.push('航班建议提前 2 小时到机场；行李托运和安检时间不计入飞行时长。');
  if (leg.mode === 'drive') tips.push('自驾每 2 小时休息一次，长途避免夜间疲劳驾驶；费用为油费与高速费粗估。');
  if (stopovers.length) tips.push(`途经 ${stopovers.map((s) => s.city).join('、')} 可下车游玩，若想深度停留建议在当地住一晚，把后续行程顺延。`);
  if (leg.mode === 'flight' && days >= 5) tips.push('天数较充裕时，也可把其中一段改成高铁，增加沿途停留城市。');

  let reason;
  if (leg.mode === 'drive') reason = '按你选择的自驾方式规划；费用含油费与高速费粗估。';
  else if (leg.mode === 'flight') reason = '距离较远或希望节省路上时间，优先飞机；想沿途停留可改选「高铁优先」。';
  else if (corridor && days >= 5) reason = '天数充裕且有直达高铁线路，优先高铁，便于安排沿途下车停留。';
  else if (tightBudget) reason = '预算偏紧，高铁性价比更高。';
  else reason = '短途高铁更省心，免去往返机场和安检时间。';

  return {
    origin: from.name,
    originRaw: originText,
    destination: to.name,
    sameCity: false,
    mode: leg.mode,
    label: leg.label,
    corridor: corridor ? corridor.corridor.name : '',
    distanceKm: Math.round(distance),
    routeKm: leg.km,
    totalMin: leg.minutes,
    low: leg.low,
    high: leg.high,
    stopExtra,
    stopovers,
    segments,
    images: { origin: coverOf(from.name), destination: coverOf(to.name) },
    note: leg.note,
    summary: `${leg.label}约 ${minutesText(leg.minutes)}，单程参考 ${money(leg.low)}–${money(leg.high)}/人${stopovers.length ? `，途经 ${stopovers.map((s) => s.city).join(' → ')} 可停留` : ''}。`,
    reason,
    tips,
    hub: from.info.hub || '',
    destinationHub: to.info.hub || '',
    airport: from.info.air || '',
  };
}

function localPlan(input) {
  const dest = String(input.destination || '目的地').trim();
  const kb = cityInfo(dest);
  const prefs = Array.isArray(input.preferences) ? input.preferences : [];
  const pace = ['轻松', '适中', '紧凑'].includes(input.pace) ? input.pace : '适中';
  const travelers = Math.max(1, Number(input.travelers) || 1);
  const days = Math.min(30, Math.max(1, Number(input.days) || 3));
  const perDay = { 轻松: 2, 适中: 3, 紧凑: 4 }[pace];
  const slotNames = ['上午', '下午', '晚上'];
  const route = input.route || planRoute(input);

  // 解析「其他要求」里的关键词，映射到景点标签；命中的景点优先排前面
  const notes = String(input.notes || '').trim().slice(0, 200);
  const KEYWORD_TAGS = [
    [/海| beach|日落|沙滩|海滨|海边/, ['海岸', '海滩', '海滨', '摄影']],
    [/古镇|古城|古街|老街|人文|历史/, ['人文', '历史', '人文古迹']],
    [/美食|吃|小吃|夜市/, ['美食', '夜市']],
    [/山|爬山|徒步|登高/, ['山岳', '自然', '徒步']],
    [/亲子|孩子|小孩|儿童|带娃/, ['亲子']],
    [/老人|父母|长辈|少走路|轻松/, ['休闲', '轻松']],
    [/拍照|摄影|出片/, ['摄影']],
    [/瀑布/, ['瀑布', '自然', '摄影']],
    [/溶洞|洞穴|地下河/, ['洞穴', '溶洞', '自然']],
    [/博物馆|展览|文化/, ['文化', '博物馆']],
    [/自然|风景|山水/, ['自然', '山水']],
  ];
  const wantedTags = [];
  KEYWORD_TAGS.forEach(([re, tags]) => {
    if (re.test(notes)) tags.forEach((tag) => { if (!wantedTags.includes(tag)) wantedTags.push(tag); });
  });
  const noteWords = notes.split(/[,，、。；;\s和跟以及还想看去逛逛走走]+/).filter((w) => w.length >= 2);
  const matchScore = (spot) => {
    const tags = tagsOf(spot);
    const name = String(spot.n || '');
    const prefHit = tags.some((tag) => prefs.some((p) => tag.includes(p) || p.includes(tag)));
    const noteHit =
      (wantedTags.length && tags.some((tag) => wantedTags.some((w) => tag.includes(w) || w.includes(tag)))) ||
      // 要求里的词直接命中景点名（如「瀑布」「溶洞」「古镇」）
      noteWords.some((word) => name.includes(word) || word.includes(name));
    return (prefHit ? 1 : 0) + (noteHit ? 2 : 0);
  };
  const score = (spot) => matchScore(spot);
  const sourceSpots = (kb.spots || []);
  const matchedNames = sourceSpots.filter((spot) => matchScore(spot) >= 2).map((spot) => spot.n);
  const spots = sourceSpots.slice().sort((a, b) => score(b) - score(a));
  if (!spots.length) spots.push(...(routeData().generic || GENERIC_KB).spots);
  const foods = (kb.food || []).length ? kb.food : (routeData().generic || GENERIC_KB).food;

  const dayName = (day) => {
    const d = new Date();
    if (input.startDate && /^\d{4}-\d{2}-\d{2}$/.test(input.startDate)) {
      d.setTime(new Date(input.startDate).getTime());
    }
    d.setDate(d.getDate() + day - 1);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  };

  const pick = (index) => spots[index % spots.length];
  const fmtSpot = (spot) => `**${spot.n}**（${spot.a} · 约 ${spot.d}）：${spot.tip}`;
  const origin = route.origin || '出发地';
  const hasRoute = route.mode !== 'none';

  const prefsText = prefs.length ? `偏好 ${prefs.join('、')}` : '未指定特别偏好';
  const header = [
    `# ${dest} · ${days} 天行程`,
    '',
    `> 本地规划版｜${days} 天 · ${travelers} 人 · ${pace}节奏 · ${prefsText}。`,
    ...(notes ? [
      `> 你的要求：${notes}。`,
      matchedNames.length
        ? `> 已据此优先安排「${matchedNames.slice(0, 4).join('、')}」等符合要求的景点。`
        : wantedTags.length
          ? `> 已据此优先安排与「${wantedTags.slice(0, 4).join('、')}」相关的景点。`
          : '> 已记录你的要求，行程整体按常规节奏安排。',
    ] : []),
    hasRoute
      ? `> 路线：${origin} → ${route.stopovers.map((s) => s.city).join(' → ')}${route.stopovers.length ? ' → ' : ''}${dest}。${route.summary}`
      : `> 从 ${origin} 出发。${route.summary}`,
    `> 住宿建议：${kb.area || '市中心或交通枢纽附近'}。市内交通：${kb.move || '公共交通为主'}。票价与开放时间以现场或官方渠道为准。`,
    '',
  ];

  const routeSection = [];
  if (hasRoute) {
    routeSection.push('## 交通与路线', '');
    routeSection.push(
      `出发：**${origin}${route.hub ? `（${route.hub}）` : ''}**　→　到达：**${dest}${route.destinationHub ? `（${route.destinationHub}）` : ''}**`,
      ''
    );
    routeSection.push('| 段落 | 方式 | 参考时长 | 单人费用 | 说明 |');
    routeSection.push('| --- | --- | --- | --- | --- |');
    route.segments.forEach((seg) => {
      const stop = route.stopovers.find((item) => item.city === seg.from);
      const note = seg.from === origin ? route.hub || '市区出发' : stop ? `从${stop.station}继续乘车` : '到站后市内交通';
      routeSection.push(
        `| ${seg.from} → ${seg.to} | ${seg.label} | ${minutesText(seg.minutes)} | ${money(seg.fareLow)}–${money(seg.fareHigh)} | ${note} |`
      );
    });
    routeSection.push('');
    routeSection.push(
      `- 单程约 ${minutesText(route.totalMin)}，费用 ${money(route.low)}–${money(route.high)}/人；往返按同样标准另算一段。`
    );
    if (route.reason) routeSection.push(`- 选择理由：${route.reason}`);
    if (route.corridor) routeSection.push(`- 线路：${route.corridor}。${route.note}`);
    else if (route.note) routeSection.push(`- ${route.note}`);
    route.tips.forEach((tip) => routeSection.push(`- ${tip}`));
    routeSection.push('');
  }

  const body = [];
  let cursor = 0;
  for (let day = 1; day <= days; day += 1) {
    const isFirst = day === 1;
    const isLast = day === days;
    let title = '城市探索';
    if (isFirst && days === 1) title = '一日限定';
    else if (isFirst) title = '抵达与初见';
    else if (isLast) title = '收尾与返程';
    else title = '城市漫游';

    body.push(`## Day ${day} · ${title}（${dayName(day)}）`);
    body.push('');

    if (isFirst && hasRoute) {
      const firstStop = route.stopovers[0];
      body.push(
        `- **上午**：从${origin}${route.hub ? `（${route.hub}）` : ''}出发，${route.label}前往${dest}${firstStop ? `，中途在${firstStop.city}下车` : ''}。`
      );
      if (firstStop) {
        const a = firstStop.spots[0];
        const b = firstStop.spots[1];
        body.push(
          `- **下午**：在${firstStop.city}停留约 ${minutesText(firstStop.minutes)}，逛${a ? `**${a.n}**（${a.a}）` : '老城区'}${b ? ` 和 **${b.n}**（${b.a}）` : ''}，傍晚继续乘车。`
        );
      } else {
        body.push(`- **下午**：抵达${dest}，前往住处放行李。${kb.area || '建议住交通枢纽附近'}。`);
      }
      body.push(
        `- **晚上**：${perDay >= 3 ? fmtSpot(pick(cursor++)) : `在住处附近散步，尝一份${foods[0]}，早点休息。`}`
      );
    } else if (isFirst && days > 1) {
      body.push(`- **上午**：抵达${dest}，前往住处放行李。${kb.area || '建议住交通枢纽附近'}。`);
      body.push(`- **下午**：${fmtSpot(pick(cursor++))}`);
      body.push(
        `- **晚上**：${perDay >= 3 ? fmtSpot(pick(cursor++)) : `在住处附近散步，尝一份${foods[0]}，早点休息。`}`
      );
    } else if (isLast && days > 1) {
      body.push(`- **上午**：${fmtSpot(pick(cursor++))}`);
      if (perDay >= 4) body.push(`- **下午**：${fmtSpot(pick(cursor++))}`);
      else body.push('- **下午**：退房寄存行李，在附近买点伴手礼，留足去车站/机场的时间。');
      body.push(
        hasRoute
          ? `- **晚上**：${route.label}返程，${dest} → ${origin} 约 ${minutesText(route.totalMin)}，到家后整理照片和账单。`
          : '- **晚上**：返程，到家后整理照片和账单。'
      );
    } else {
      for (let slot = 0; slot < Math.min(perDay, 3); slot += 1) {
        body.push(`- **${slotNames[slot]}**：${fmtSpot(pick(cursor++))}`);
      }
      if (perDay >= 4) {
        const extra = pick(cursor++);
        body.push(`- **加餐**：若体力充足，可顺路加一处「${extra.n}」（${extra.a}，约 ${extra.d}）。`);
      }
    }

    const foodA = foods[(day - 1) % foods.length];
    const foodB = foods[day % foods.length];
    body.push(`- **吃什么**：中午就近解决，晚上重点尝尝${foodA}或${foodB}。`);
    body.push('');
  }

  const stopSection = [];
  if (route.stopovers.length) {
    stopSection.push('## 途经停留建议', '');
    stopSection.push('| 停留城市 | 建议时长 | 可逛景点 | 到站 |');
    stopSection.push('| --- | --- | --- | --- |');
    route.stopovers.forEach((stop) => {
      stopSection.push(
        `| ${stop.city} | ${minutesText(stop.minutes)} | ${stop.spots.map((s) => `${s.n}（${s.a}）`).join('、')} | ${stop.station} |`
      );
    });
    stopSection.push('');
    stopSection.push('- 中途停留只安排半日，适合“顺路看看”；若想深度游，建议在当地住一晚，并把后续行程顺延一天。');
    stopSection.push('- 如当天车次衔接紧张，优先保留最想去的 1 处景点，其余留到下次。');
    stopSection.push('');
  }

  const nights = Math.max(0, days - 1);
  const low = travelers * nights * 150 + travelers * days * 80 + travelers * days * 30;
  const high = travelers * nights * 400 + travelers * days * 200 + travelers * days * 150;
  const transportLow = hasRoute ? route.low * 2 * travelers : 0;
  const transportHigh = hasRoute ? route.high * 2 * travelers : 0;
  const stopLow = hasRoute ? route.stopExtra * travelers : 0;
  const footer = [
    '## 实用贴士',
    '',
    '- 出发前查好天气，按季节带外套或防晒用品；热门景点尽量提前预约。',
    '- 每天的行程之间留 1 小时机动时间，不必赶场。',
    '- 把住处地址和每日行程发给家人或朋友。',
    '- 证件、充电宝、常用药随身带；夜市和景区注意随身物品。',
    '- 这是一份按常识与公开线路资料生成的参考行程，具体营业时间、票价和交通以现场或官方渠道为准。',
    '',
    '## 预算参考',
    '',
    '| 项目 | 参考区间 | 说明 |',
    '| --- | --- | --- |',
    `| 住宿 | ¥150–400 / 间夜 | 共 ${nights} 晚，按 1–2 间房估算 |`,
    '| 餐饮 | ¥80–200 / 人/天 | 含三餐与小吃 |',
    '| 市内交通 | ¥30–150 / 人/天 | 公交地铁为主，打车另算 |',
    '| 门票 | ¥0–150 / 人/天 | 免费馆与收费景点搭配 |',
  ];
  if (hasRoute) {
    footer.push(`| 往返大交通 | ${money(transportLow)}–${money(transportHigh)} | ${route.label}，${travelers} 人往返估算 |`);
    if (route.stopovers.length) footer.push(`| 途经停留额外支出 | ${money(stopLow)}–${money(stopLow * 2)} | 中途餐饮、寄存与短途接驳 |`);
  }
  footer.push(
    `| 合计${hasRoute ? '（含往返大交通）' : '（不含往返大交通）'} | ${money(low + transportLow + stopLow)}–${money(high + transportHigh + stopLow * 2)} | ${travelers} 人 ${days} 天估算 |`,
    '',
  );

  return [...header, ...routeSection, ...body, ...stopSection, ...footer].join('\n');
}

function buildLocalResult(input) {
  const route = planRoute(input);
  return {
    plan: localPlan({ ...input, route }),
    route,
  };
}

async function generate(input) {
  const config = getConfig();
  const route = planRoute(input);
  const enriched = { ...input, route };
  const research = await searchWeb(input.destination, input.days);

  if (!config.enabled || !config.apiKey) {
    const result = buildLocalResult(enriched);
    return {
      plan: result.plan,
      route,
      provider: 'local',
      model: '',
      usedSearch: false,
      warning: config.enabled
        ? '当前使用本地规划引擎，已按出发地、目的地、预算、交通方式和途经停留生成可执行行程；配置 AI 模型后会更个性化。'
        : 'AI 生成已暂停，当前使用本地规划引擎生成行程。',
    };
  }

  const plan = await chat(buildMessages(enriched, research), { maxTokens: 3200, timeout: 75000 });
  return {
    plan,
    route,
    provider: config.provider,
    model: config.model,
    usedSearch: research.used,
    warning: research.error ? '搜索接口暂时不可用，行程仅基于模型知识生成。' : '',
  };
}

async function testConnection() {
  const config = getConfig();
  const message = await chat(
    [
      { role: 'system', content: '你是连接测试助手。' },
      { role: 'user', content: '请只回复四个字：连接正常' },
    ],
    { maxTokens: 20, temperature: 0, timeout: 30000 }
  );

  config.lastTestAt = new Date().toISOString();
  config.lastTestOk = true;
  config.lastTestMessage = message.slice(0, 80);
  db.touch(CONFIG_NAME);
  return message;
}

/* ------------------------------------------------------------------ */
/* 行程存储                                                            */
/* ------------------------------------------------------------------ */

function savePlan(plan) {
  const list = db.collection(PLANS);
  const row = db.insert(PLANS, plan);

  const mine = list.filter((item) => item.userId === plan.userId);
  if (mine.length > 50) {
    mine
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(50)
      .forEach((item) => db.remove(PLANS, item.id));
  }
  return row;
}

function plansOf(userId) {
  return db
    .collection(PLANS)
    .filter((item) => item.userId === userId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function getPlan(id) {
  return db.collection(PLANS).find((item) => item.id === id) || null;
}

function deletePlan(id) {
  return db.remove(PLANS, id);
}

/* ------------------------------------------------------------------ */
/* 分享链接：访问密码（scrypt 加盐，服务端只存哈希）                     */
/* ------------------------------------------------------------------ */

function hashSharePassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifySharePassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expected] = parts;
  try {
    const actual = crypto.scryptSync(String(password), salt, 64);
    const target = Buffer.from(expected, 'hex');
    return actual.length === target.length && crypto.timingSafeEqual(actual, target);
  } catch (err) {
    return false;
  }
}

/**
 * 生成带访问密码的分享链接。
 * 每次生成都会轮换 token，让此前发出去的旧链接立即失效。
 */
function createShare(id, password, hint) {
  const plan = getPlan(id);
  if (!plan) return null;
  const token = crypto.randomBytes(12).toString('hex');
  const patch = {
    shareToken: token,
    sharePassword: hashSharePassword(password),
    shareHint: String(hint || '').trim().slice(0, 40),
    shareSetAt: new Date().toISOString(),
  };
  return db.update(PLANS, id, patch) ? token : null;
}

/** 停用分享：清空令牌与密码，旧链接立即失效 */
function revokeShare(id) {
  return Boolean(db.update(PLANS, id, {
    shareToken: '',
    sharePassword: '',
    shareHint: '',
    shareSetAt: '',
  }));
}

function getPlanByShareToken(token) {
  if (!token || !/^[a-f0-9]{24}$/.test(String(token))) return null;
  return db.collection(PLANS).find((item) => item.shareToken === token) || null;
}

/* ------------------------------------------------------------------ */
/* 日历导出                                                            */
/* ------------------------------------------------------------------ */

const icsDate = (date) =>
  `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;

const icsText = (text) =>
  String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');

function generateIcs(planText, startDate, destination) {
  const start = startDate ? new Date(startDate) : new Date();
  const safeStart = Number.isNaN(start.getTime()) ? new Date() : start;

  const dayPattern = /^##\s*(?:Day|第)\s*(\d+)\s*[天日·:：-]?\s*(.*)$/gim;
  const days = [];
  let match;
  let lastIndex = 0;
  while ((match = dayPattern.exec(planText))) {
    days.push({ day: Number(match[1]), title: match[2].trim(), start: match.index });
    lastIndex = match.index;
  }

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Yuhexuan Light Station//Travel Planner//CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  days.forEach((item, index) => {
    const bodyStart = item.start;
    const bodyEnd = index + 1 < days.length ? days[index + 1].start : planText.length;
    const body = planText.slice(bodyStart, bodyEnd).replace(/^##.*$/m, '').trim();

    const date = new Date(safeStart);
    date.setDate(date.getDate() + item.day - 1);
    const next = new Date(date);
    next.setDate(next.getDate() + 1);

    lines.push(
      'BEGIN:VEVENT',
      `UID:travel-${icsDate(date)}-${item.day}@yuhexuan.cn`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`,
      `DTSTART;VALUE=DATE:${icsDate(date)}`,
      `DTEND;VALUE=DATE:${icsDate(next)}`,
      `SUMMARY:${icsText(`${destination || '旅行'} · Day ${item.day} ${item.title}`)}`,
      `DESCRIPTION:${icsText(body.slice(0, 1500))}`,
      'END:VEVENT'
    );
  });

  if (!days.length) {
    const next = new Date(safeStart);
    next.setDate(next.getDate() + 1);
    lines.push(
      'BEGIN:VEVENT',
      `UID:travel-${Date.now()}@yuhexuan.cn`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`,
      `DTSTART;VALUE=DATE:${icsDate(safeStart)}`,
      `DTEND;VALUE=DATE:${icsDate(next)}`,
      `SUMMARY:${icsText(`${destination || '旅行'}行程`)}`,
      `DESCRIPTION:${icsText(planText.slice(0, 1500))}`,
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

module.exports = {
  PRESETS,
  getConfig,
  publicConfig,
  saveConfig,
  presetOf,
  localPlan,
  buildLocalResult,
  planRoute,
  routeData,
  decoratePlanWithImages,
  generate,
  testConnection,
  savePlan,
  plansOf,
  getPlan,
  deletePlan,
  createShare,
  revokeShare,
  hashSharePassword,
  verifySharePassword,
  getPlanByShareToken,
  generateIcs,
};
