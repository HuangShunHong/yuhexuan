'use strict';

/**
 * 法律咨询 · 离线检索引擎
 * 移植自 PharmaQuery 法律 RAG 项目：字符 n-gram + BM25 检索。
 * 不依赖任何 API Key 或第三方服务，游客也可使用。
 * 数据：data/legal-articles.json（135 部法规 / 12,272 条法条）。
 */

const fs = require('fs');
const path = require('path');

const DATA_PATH = path.join(__dirname, '..', 'data', 'legal-articles.json');

const CJK_RUN_RE = /[\u3400-\u4dbf\u4e00-\u9fff]+/g;
const ALNUM_RE = /[A-Za-z0-9]+/g;
const QUESTION_NOISE_RE =
  /(怎么办|怎么|如何|怎样|请问|麻烦|是否|可以|能不能|有没有|应该|需要|吗|呢|啊|呀|吧)/g;

/** 高频虚词：不参与检索，避免“问题”“存在”这类词把噪声法条排到前面 */
const STOP_TERMS = new Set([
  '问题', '存在', '什么', '我们', '你们', '他们', '这个', '那个', '真的', '请问',
  '一个', '一些', '这样', '那样', '自己', '其他', '有关', '相关', '进行', '如果',
]);

/** 低于此相关度的结果视为噪声，不展示 */
const MIN_SCORE = 5;

/** 口语 -> 法条用语。扩展词权重低于原问题词，避免检索被带偏。 */
const LEGAL_SYNONYMS = {
  不签劳动合同: ['未订立书面劳动合同', '未签订劳动合同'],
  没签劳动合同: ['未订立书面劳动合同'],
  不签合同: ['未订立书面劳动合同'],
  辞退: ['解除劳动合同', '单方解除'],
  开除: ['解除劳动合同'],
  裁员: ['经济性裁员', '解除劳动合同'],
  加班: ['延长工作时间'],
  加班费: ['延长工作时间', '劳动报酬'],
  拖欠工资: ['未及时足额支付劳动报酬'],
  不发工资: ['未及时足额支付劳动报酬', '拖欠劳动报酬', '按月支付'],
  不给工资: ['未及时足额支付劳动报酬', '拖欠劳动报酬'],
  没发工资: ['未及时足额支付劳动报酬', '拖欠劳动报酬'],
  欠工资: ['未及时足额支付劳动报酬'],
  扣工资: ['克扣工资'],
  欠薪: ['未及时足额支付劳动报酬'],
  工资支付: ['按月支付', '不得克扣', '无故拖欠'],
  试用期工资: ['最低工资', '按月支付', '不得克扣'],
  试岗期: ['试用期', '用工'],
  书面劳动合同: ['订立书面劳动合同'],
  签合同: ['订立书面劳动合同'],
  签劳动合同: ['订立书面劳动合同'],
  二倍工资: ['二倍的工资'],
  工伤: ['工伤保险', '工伤认定'],
  工伤认定: ['工伤认定申请', '事故伤害'],
  产假: ['生育津贴', '女职工'],
  年假: ['带薪年休假'],
  赔偿: ['经济补偿', '赔偿金'],
  社保: ['社会保险'],
  五险: ['社会保险'],
  退休: ['基本养老保险', '养老保险'],
  离职: ['解除劳动合同', '终止劳动合同'],
  货款: ['买卖合同的价款', '支付价款', '逾期付款'],
  医疗事故: ['医疗损害', '诊疗活动', '医疗机构'],
  交通事故: ['道路交通事故', '机动车', '赔偿责任'],
  离婚: ['夫妻共同财产', '婚姻家庭'],
  继承: ['遗产', '继承'],
};

const LABOR_LAWS = new Set([
  '劳动法', '劳动合同法', '劳动争议调解仲裁法', '社会保险法', '就业促进法', '工会法',
  '安全生产法', '职业病防治法', '教师法', '教师资格条例', '事业单位人事管理条例',
  '劳动合同法实施条例', '工伤保险条例', '职工带薪年休假条例', '劳动保障监察条例',
  '失业保险条例', '女职工劳动保护特别规定', '社会保险费征缴暂行条例',
  '全国年节及纪念日放假办法', '企业职工带薪年休假实施办法', '工资支付暂行规定',
  '最低工资规定', '保障农民工工资支付条例', '高等教育法', '民办教育促进法',
  '民办教育促进法实施条例', '工伤认定办法', '劳动人事争议仲裁办案规则',
  '事业单位公开招聘人员暂行规定',
  '最高人民法院关于审理劳动争议案件适用法律问题的解释（一）',
  '最高人民法院关于审理工伤保险行政案件若干问题的规定',
]);

const CORE_RULES = [
  { patterns: ['工资', '欠薪', '发工资', '劳动报酬'], ids: ['劳动合同法#30', '劳动合同法#85', '劳动法#50', '劳动法#91'] },
  { patterns: ['劳动合同', '签合同', '书面合同', '双倍工资'], ids: ['劳动合同法#10', '劳动合同法#82'] },
  { patterns: ['试用期', '试岗期', '转正'], ids: ['劳动合同法#19', '劳动合同法#20'] },
  { patterns: ['经济补偿', '辞退', '解除劳动合同'], ids: ['劳动合同法#46', '劳动合同法#47'] },
  { patterns: ['教师', '教师资格', '资格证', '持证上岗'], ids: ['教师法#13', '事业单位人事管理条例#13', '教师资格条例#2'] },
  { patterns: ['工伤'], ids: ['工伤保险条例#14', '工伤保险条例#17', '工伤保险条例#18'] },
  { patterns: ['年假', '年休假'], ids: ['职工带薪年休假条例#3', '职工带薪年休假条例#5'] },
  { patterns: ['仲裁', '时效'], ids: ['劳动争议调解仲裁法#27'] },
];

const TOPIC_RULES = [
  {
    name: '工资支付',
    patterns: ['工资', '薪资', '欠薪', '拖欠工资', '克扣', '劳动报酬', '发工资'],
    ids: ['劳动合同法#7', '劳动法#50', '劳动法#91', '劳动法#48', '劳动合同法#30', '劳动合同法#85',
      '劳动合同法#38', '劳动争议调解仲裁法#9', '劳动合同法实施条例#15', '工资支付暂行规定#7',
      '工资支付暂行规定#15', '工资支付暂行规定#18', '最低工资规定#5', '最低工资规定#12',
      '保障农民工工资支付条例#16'],
  },
  {
    name: '书面劳动合同',
    patterns: ['签合同', '签劳动合同', '书面劳动合同', '二倍工资', '不签合同', '没签合同'],
    ids: ['劳动合同法#7', '劳动合同法#10', '劳动合同法#11', '劳动合同法#14', '劳动合同法#82',
      '劳动合同法#97', '劳动合同法实施条例#6', '劳动合同法实施条例#7'],
  },
  {
    name: '试用期',
    patterns: ['试用期', '试岗期', '转正'],
    ids: ['劳动法#21', '劳动合同法#19', '劳动合同法#20', '劳动合同法#21', '劳动合同法#83',
      '劳动合同法实施条例#15', '事业单位人事管理条例#13', '教师法#13'],
  },
  {
    name: '解除与补偿',
    patterns: ['辞退', '开除', '解除劳动合同', '裁员', '离职', '经济补偿', '赔偿金'],
    ids: ['劳动法#24', '劳动法#25', '劳动法#28', '劳动合同法#36', '劳动合同法#38', '劳动合同法#39',
      '劳动合同法#40', '劳动合同法#46', '劳动合同法#47', '劳动合同法#48', '劳动合同法#87'],
  },
  {
    name: '工时与加班',
    patterns: ['加班', '工时', '工作时间', '休息', '休假', '年假'],
    ids: ['劳动法#36', '劳动法#38', '劳动法#41', '劳动法#44', '劳动法#45', '劳动合同法#31',
      '职工带薪年休假条例#3', '职工带薪年休假条例#5', '企业职工带薪年休假实施办法#3',
      '企业职工带薪年休假实施办法#4'],
  },
  {
    name: '工伤与社保',
    patterns: ['工伤', '社保', '社会保险', '养老保险', '医疗保险', '医保', '医疗费', '失业保险', '生育保险'],
    ids: ['社会保险法#33', '社会保险法#36', '社会保险法#38', '社会保险法#39', '社会保险法#41',
      '社会保险法#58', '社会保险法#60', '社会保险法#63', '社会保险法#86', '工伤保险条例#14',
      '工伤保险条例#15', '工伤保险条例#17', '工伤保险条例#18', '工伤保险条例#30', '工伤保险条例#33',
      '工伤认定办法#4', '工伤认定办法#6', '工伤认定办法#8', '工伤认定办法#18', '失业保险条例#14',
      '失业保险条例#17'],
  },
  {
    name: '教师与资格',
    patterns: ['教师', '教师资格', '资格证', '持证上岗', '高校教师', '聘任'],
    ids: ['教师法#7', '教师法#10', '教师法#11', '教师法#13', '教师法#17', '教师法#25', '教师法#38',
      '教师资格条例#2', '教师资格条例#4', '事业单位人事管理条例#13', '事业单位公开招聘人员暂行规定#26'],
  },
  {
    name: '劳动争议程序',
    patterns: ['仲裁', '时效', '起诉', '诉讼', '维权', '投诉', '支付令'],
    ids: ['劳动争议调解仲裁法#2', '劳动争议调解仲裁法#5', '劳动争议调解仲裁法#9',
      '劳动争议调解仲裁法#16', '劳动争议调解仲裁法#27', '劳动合同法#30', '劳动合同法#85',
      '劳动保障监察条例#9', '劳动保障监察条例#11', '劳动人事争议仲裁办案规则#26',
      '劳动人事争议仲裁办案规则#29', '劳动人事争议仲裁办案规则#30', '劳动人事争议仲裁办案规则#45'],
  },
];

/** 地方标准参考材料：命中地区 + 主题时注入 */
const REFERENCE_DOCS = [
  {
    id: '云南省最低工资标准#2026',
    kind: 'reference',
    law: '云南省最低工资标准（2026-09-01 起）',
    no: 0,
    noCn: '',
    patterns: ['云南', '昆明'],
    topic: '最低工资',
    text: '云南省自2026年9月1日起执行的最低工资标准：一类地区月最低工资2270元、小时最低工资22元；二类地区月最低工资2120元、小时最低工资21元；三类地区月最低工资1970元、小时最低工资20元。一类地区包括昆明市五华区、盘龙区、西山区、官渡区、呈贡区、晋宁区和安宁市、嵩明县；二类地区包括昆明市所辖其他各县及东川区、其他州（市）所辖县级市及市辖区、玉龙县和德钦县；三类地区为其他各县。月标准适用于全日制劳动者，小时标准适用于非全日制劳动者。',
    source: '云南省人力资源和社会保障厅《关于调整最低工资标准的通知》（2026-08-29）',
  },
];

/* ------------------------------------------------------------------ */
/* 分词与索引                                                          */
/* ------------------------------------------------------------------ */

function tokenize(text) {
  const tokens = [];
  let match;
  CJK_RUN_RE.lastIndex = 0;
  while ((match = CJK_RUN_RE.exec(text)) !== null) {
    const run = match[0];
    if (run.length === 1) {
      tokens.push(run);
      continue;
    }
    for (const n of [2, 3]) {
      for (let i = 0; i <= run.length - n; i += 1) tokens.push(run.slice(i, i + n));
    }
  }
  ALNUM_RE.lastIndex = 0;
  while ((match = ALNUM_RE.exec(text)) !== null) tokens.push(match[0].toLowerCase());
  return tokens.filter((term) => !STOP_TERMS.has(term));
}

function cleanQuestion(question) {
  const raw = String(question || '').trim();
  const cleaned = raw.replace(QUESTION_NOISE_RE, ' ').replace(/\s+/g, ' ').trim();
  return cleaned.length >= 2 ? cleaned : raw;
}

let state = null;

function buildState() {
  const articles = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
  REFERENCE_DOCS.forEach((doc) => articles.push(doc));

  const postings = new Map();
  const df = new Map();
  const docLengths = new Array(articles.length);

  for (let index = 0; index < articles.length; index += 1) {
    const article = articles[index];
    const counts = new Map();
    for (const term of tokenize(`${article.law} ${article.text}`)) {
      counts.set(term, (counts.get(term) || 0) + 1);
    }
    let length = 0;
    for (const [term, freq] of counts) {
      length += freq;
      df.set(term, (df.get(term) || 0) + 1);
      let list = postings.get(term);
      if (!list) {
        list = [];
        postings.set(term, list);
      }
      list.push([index, freq]);
    }
    docLengths[index] = length;
  }

  const total = articles.length;
  const idf = new Map();
  for (const [term, freq] of df) {
    idf.set(term, Math.log((total - freq + 0.5) / (freq + 0.5) + 1));
  }

  const byId = new Map();
  articles.forEach((article, index) => byId.set(article.id, index));

  return {
    articles,
    postings,
    idf,
    docLengths,
    avgDocLength: docLengths.reduce((sum, n) => sum + n, 0) / total,
    byId,
    laws: [...new Set(articles.map((a) => a.law))].sort((a, b) => a.localeCompare(b, 'zh-CN')),
  };
}

function getState() {
  if (!state) state = buildState();
  return state;
}

function citationOf(article) {
  if (article.kind === 'reference') return article.law;
  return article.noCn ? `《${article.law}》第${article.noCn}条` : `《${article.law}》第${article.no}条`;
}

/* ------------------------------------------------------------------ */
/* 检索                                                                */
/* ------------------------------------------------------------------ */

function search(question, options = {}) {
  const raw = String(question || '').trim();
  if (!raw) return [];
  const cleaned = cleanQuestion(raw);
  const stateNow = getState();
  const k = Math.min(20, Math.max(1, Number(options.k) || 8));
  const law = options.law ? String(options.law) : '';

  const queryCounts = new Map();
  for (const term of tokenize(cleaned)) {
    queryCounts.set(term, (queryCounts.get(term) || 0) + 1);
  }
  if (!queryCounts.size) return [];

  const weights = new Map([...queryCounts.keys()].map((term) => [term, 1]));
  for (const [phrase, expansions] of Object.entries(LEGAL_SYNONYMS)) {
    if (!cleaned.includes(phrase)) continue;
    for (const expansion of expansions) {
      for (const term of new Set(tokenize(expansion))) {
        if (!weights.has(term)) weights.set(term, 0.65);
      }
    }
  }

  const scores = new Array(stateNow.articles.length).fill(0);
  const k1 = 1.2;
  const b = 0.75;

  for (const [term, weight] of weights) {
    const idf = stateNow.idf.get(term);
    if (!idf) continue;
    const list = stateNow.postings.get(term) || [];
    for (const [index, freq] of list) {
      const norm = 1 - b + (b * stateNow.docLengths[index]) / stateNow.avgDocLength;
      scores[index] += (weight * idf * freq * (k1 + 1)) / (freq + k1 * norm);
    }
  }

  let maxScore = scores.reduce((max, n) => (n > max ? n : max), 0);

  const topics = TOPIC_RULES.filter((rule) => rule.patterns.some((p) => raw.includes(p)));
  if (topics.length) {
    for (let index = 0; index < scores.length; index += 1) {
      if (!LABOR_LAWS.has(stateNow.articles[index].law)) scores[index] *= 0.65;
    }
    maxScore = scores.reduce((max, n) => (n > max ? n : max), 0);
    const boost = Math.max(maxScore * 0.35, 1);
    for (const rule of topics) {
      for (const id of rule.ids) {
        const index = stateNow.byId.get(id);
        if (index !== undefined) scores[index] += boost;
      }
    }
  }

  const coreIds = [];
  for (const rule of CORE_RULES) {
    if (rule.patterns.some((p) => raw.includes(p))) coreIds.push(...rule.ids);
  }
  if (coreIds.length) {
    maxScore = scores.reduce((max, n) => (n > max ? n : max), 0);
    const floor = Math.max(maxScore * 0.92, 1);
    for (const id of new Set(coreIds)) {
      const index = stateNow.byId.get(id);
      if (index !== undefined) scores[index] = Math.max(scores[index], floor);
    }
  }

  // 地方标准：命中地区 + 主题时强制进入候选
  for (const doc of REFERENCE_DOCS) {
    if (doc.patterns.some((p) => raw.includes(p)) && raw.includes(doc.topic)) {
      const index = stateNow.byId.get(doc.id);
      if (index !== undefined) {
        const floor = Math.max(maxScore * 1.1, 2);
        scores[index] = Math.max(scores[index], floor);
      }
    }
  }

  const ranked = scores.map((score, index) => ({ score, index })).sort((a, b) => b.score - a.score);
  const hits = [];
  for (const item of ranked) {
    if (item.score < MIN_SCORE) break;
    const article = stateNow.articles[item.index];
    if (law && article.law !== law) continue;
    hits.push({
      score: Math.round(item.score * 100) / 100,
      citation: citationOf(article),
      article,
    });
    if (hits.length >= k) break;
  }
  return hits;
}

/* ------------------------------------------------------------------ */
/* 法条解读层：先回答用户，法条原文退为“依据补充”                        */
/* 全部由本地规则生成，不调用大模型、不需要 API Key                      */
/* ------------------------------------------------------------------ */

/** 把法条 id 转成可展示的引用名 */
function toCitations(ids) {
  const stateNow = getState();
  const list = ids
    .map((id) => stateNow.byId.get(id))
    .filter((index) => index !== undefined)
    .map((index) => citationOf(stateNow.articles[index]));
  return [...new Set(list)];
}

/** 云南最低工资参考材料：从原文提取具体数字，避免硬编码偏差 */
function referenceHeadline(hit) {
  const matches = [...hit.article.text.matchAll(/(一类|二类|三类)地区月最低工资(\d+)元/g)];
  if (matches.length) {
    return `云南现行最低工资按地区分三档：${matches
      .map((m) => `${m[1]}地区 ${m[2]} 元/月`)
      .join('、')}。具体适用地区要看所在县（市、区）。`;
  }
  return hit.article.text.slice(0, 100);
}

function referencePoint(hit) {
  const text = hit.article.text;
  const matches = [...text.matchAll(/(一类|二类|三类)地区月最低工资(\d+)元、小时最低工资(\d+)元/g)];
  if (matches.length) {
    return `云南现行标准按地区分三档：${matches
      .map((m) => `${m[1]}地区 ${m[2]} 元/月（${m[3]} 元/小时）`)
      .join('，')}。月标准适用于全日制劳动者，小时标准适用于非全日制劳动者。`;
  }
  return text.slice(0, 160);
}

const ADVISER_RULES = [
  {
    id: 'trial',
    patterns: ['试用期', '试岗期', '转正'],
    build(raw, hits) {
      const ref = hits.find((hit) => hit.article.kind === 'reference');
      const points = [
        '试用期长短要看劳动合同期限：合同期 3 个月以上不满 1 年，试用期最多 1 个月；1 年以上不满 3 年，最多 2 个月；3 年以上或无固定期限，最多 6 个月。同一单位与同一劳动者只能约定一次试用期。',
        '试用期工资不得低于本单位同岗位最低档工资或劳动合同约定工资的 80%，同时不能低于当地最低工资标准。',
        '试用期包含在劳动合同期限内；只约定试用期或合同期不满 3 个月的，不能另行约定试用期。',
      ];
      if (ref) points.push(referencePoint(ref));
      return {
        headline: '试用期不是单位想定多久就多久：期限有上限，工资也有底线。',
        points,
        actions: [
          '先对照上面的标准核一遍自己的合同期限与试用期长度，超出部分可以依法主张。',
          '保留劳动合同、工资流水和转正通知；协商不成，可在知道权利被侵害之日起一年内申请劳动仲裁。',
        ],
        ids: ['劳动合同法#19', '劳动合同法#20', '劳动合同法#83', '劳动法#21'],
      };
    },
  },
  {
    id: 'written-contract',
    patterns: ['不签劳动合同', '没签劳动合同', '不签合同', '没签合同', '未签合同', '二倍工资', '双倍工资', '补签合同'],
    build() {
      return {
        headline: '建立劳动关系就应当签书面劳动合同，单位拖着不签要承担二倍工资责任。',
        points: [
          '用人单位应当自用工之日起一个月内订立书面劳动合同。',
          '超过一个月不满一年仍未签的，单位应向劳动者每月支付二倍工资；满一年仍未签的，视为已订立无固定期限劳动合同。',
          '劳动关系自用工之日起建立，不因没有书面合同而消失。',
        ],
        actions: [
          '先收集工资流水、考勤记录、工作群聊天、工牌等能证明入职时间的证据。',
          '书面要求单位补签合同并保留送达记录；主张二倍工资受仲裁时效限制，建议尽早申请劳动仲裁。',
        ],
        ids: ['劳动合同法#7', '劳动合同法#10', '劳动合同法#14', '劳动合同法#82', '劳动合同法实施条例#6'],
      };
    },
  },
  {
    id: 'wages',
    patterns: ['工资', '薪资', '欠薪', '拖欠', '克扣', '劳动报酬', '最低工资', '扣钱'],
    build(raw, hits) {
      const ref = hits.find((hit) => hit.article.kind === 'reference');
      const points = [
        '用人单位应当按照合同约定和国家规定及时、足额支付劳动报酬，不能克扣或无故拖欠。',
        '工资低于当地最低工资标准的，单位应当补足差额；经劳动行政部门责令限期支付仍不支付的，还要按应付金额的 50%—100% 加付赔偿金。',
        '劳动者被拖欠或未足额支付工资的，可以依法向当地人民法院申请支付令。',
      ];
      if (ref) points.push(referencePoint(ref));
      return {
        headline: ref
          ? referenceHeadline(ref)
          : '工资应当按月足额发放，克扣、拖欠或低于最低工资标准都可以依法追讨。',
        points,
        actions: [
          '整理劳动合同、工资条、银行流水以及催要工资的聊天或录音记录。',
          '可以向劳动监察部门投诉，也可以申请劳动仲裁；数额明确且有欠条等凭证的，可向法院申请支付令。',
        ],
        ids: ['劳动合同法#30', '劳动合同法#85', '劳动法#50', '劳动法#91', '最低工资规定#5'],
      };
    },
  },
  {
    id: 'dismissal',
    patterns: ['辞退', '开除', '解除劳动合同', '裁员', '离职', '经济补偿', '赔偿金', '补偿金'],
    build() {
      return {
        headline: '单位依法解除劳动关系要给经济补偿；违法解除的，要按补偿标准的二倍赔偿。',
        points: [
          '经济补偿按在本单位工作的年限计算：每满一年支付一个月工资；六个月以上不满一年按一年算；不满六个月支付半个月工资。',
          '计算基数一般是解除或终止前十二个月的平均工资；高于当地上年度职工月平均工资三倍的按三倍封顶，且补偿年限最多十二年。',
          '单位违法解除或终止的，劳动者可以要求继续履行；不要求履行或已无法履行的，单位应按经济补偿标准的二倍支付赔偿金。',
        ],
        actions: [
          '要求单位出具书面解除通知并写明理由，这是判断解除是否合法的关键证据。',
          '对解除理由或补偿数额有异议，可在知道权利被侵害之日起一年内申请劳动仲裁。',
        ],
        ids: ['劳动合同法#46', '劳动合同法#47', '劳动合同法#48', '劳动合同法#87', '劳动法#28'],
      };
    },
  },
  {
    id: 'hours',
    patterns: ['加班', '加班费', '工时', '工作时间', '年假', '年休假', '休息日', '法定节假日'],
    build() {
      return {
        headline: '工作时间有法定上限，加班要付加班费，连续工作满一年还有带薪年休假。',
        points: [
          '国家实行每日工作不超过 8 小时、平均每周不超过 44 小时的工时制度。',
          '工作日延长工作时间支付不低于 150% 的工资；休息日加班又不安排补休的支付 200%；法定休假日加班支付 300%。',
          '职工累计工作满 1 年不满 10 年年休假 5 天，满 10 年不满 20 年 10 天，满 20 年 15 天，法定休假日和休息日不计入年休假。',
        ],
        actions: [
          '保存排班表、打卡记录、加班审批和工资条，先核对加班费的计算基数。',
          '单位不安排年休假也不支付报酬的，可以在一年内申请劳动仲裁。',
        ],
        ids: ['劳动法#36', '劳动法#41', '劳动法#44', '劳动法#45', '职工带薪年休假条例#3', '职工带薪年休假条例#5'],
      };
    },
  },
  {
    id: 'injury',
    patterns: ['工伤', '职业病'],
    build() {
      return {
        headline: '工作中受伤符合条件就算工伤，认定申请有时限，别错过关键时间点。',
        points: [
          '在工作时间和工作场所内因工作原因受到事故伤害、患职业病，或上下班途中受到非本人主要责任的交通事故伤害等，应当认定为工伤。',
          '单位应在事故伤害发生之日或被诊断为职业病之日起 30 日内提出工伤认定申请。',
          '单位未按规定申请的，工伤职工、近亲属或工会组织可在 1 年内直接向社保行政部门提出申请。',
        ],
        actions: [
          '第一时间就医，保存诊断证明、病历、检查报告和事故现场证据。',
          '催促单位申报；单位不报的，自己准备劳动关系证明和医疗材料，在 1 年内申请工伤认定。',
        ],
        ids: ['工伤保险条例#14', '工伤保险条例#17', '工伤保险条例#18', '工伤认定办法#6'],
      };
    },
  },
  {
    id: 'social-insurance',
    patterns: ['社保', '社会保险', '养老保险', '医疗保险', '医保', '失业保险', '生育保险'],
    build() {
      return {
        headline: '给员工缴社保是单位的法定义务，用工之日起 30 日内就应办理登记。',
        points: [
          '用人单位应当自用工之日起三十日内为职工向社会保险经办机构申请办理社会保险登记。',
          '单位未按时足额缴纳社会保险费的，由社会保险征收机构责令限期缴纳或补足，并可加收滞纳金。',
          '单位未依法为劳动者缴纳社会保险费的，劳动者可以解除劳动合同。',
        ],
        actions: [
          '先打印个人社保缴费记录，和入职时间、工资基数对照。',
          '可向社保征收机构或劳动监察部门反映；因未缴社保解除合同的，还可主张经济补偿。',
        ],
        ids: ['社会保险法#58', '社会保险法#60', '社会保险法#63', '社会保险法#86', '劳动合同法#38'],
      };
    },
  },
  {
    id: 'arbitration',
    patterns: ['仲裁', '时效', '起诉', '诉讼', '维权', '投诉', '支付令'],
    build() {
      return {
        headline: '劳动争议一般要在知道权利被侵害起一年内申请仲裁，拖欠工资有例外。',
        points: [
          '申请劳动仲裁的时效期间为一年，从知道或应当知道权利被侵害之日起计算。',
          '向对方主张权利、向有关部门请求救济或对方同意履行的，时效中断并从中断时起重新计算。',
          '劳动关系存续期间因拖欠劳动报酬发生争议，申请仲裁不受一年时效限制；劳动关系终止的，应自终止之日起一年内提出。',
        ],
        actions: [
          '先整理证据清单和时间线，明确想主张的金额与请求。',
          '可以向调解组织申请调解，也可以直接向劳动合同履行地或单位所在地的劳动仲裁委员会申请仲裁。',
        ],
        ids: ['劳动争议调解仲裁法#27', '劳动争议调解仲裁法#5', '劳动法#77', '劳动合同法#30'],
      };
    },
  },
  {
    id: 'teacher',
    patterns: ['教师资格', '教师', '资格证', '持证上岗', '高校教师'],
    build() {
      return {
        headline: '教师岗位通常需要具备相应教师资格，资格认定和首次任教试用期都有明确规定。',
        points: [
          '中小学教师资格由县级以上地方人民政府教育行政部门认定，普通高等学校教师资格由国务院或省级教育行政部门或其委托的学校认定。',
          '具备规定学历或经国家教师资格考试合格的公民申请认定教师资格的，有关部门应当依法予以认定。',
          '取得教师资格的人员首次任教时，应当有试用期；事业单位聘用人员也应按照岗位条件和聘用合同执行。',
        ],
        actions: [
          '核对岗位公告要求的教师资格种类、学科和学段是否与实际证书一致。',
          '对资格认定结论有异议的，可查看认定机关的答复并按规定申请复核或提起申诉。',
        ],
        ids: ['教师法#13', '教师资格条例#2', '事业单位人事管理条例#13'],
      };
    },
  },
  {
    id: 'company-capital',
    patterns: ['注册资本', '认缴', '出资期限', '缴清', '股东出资'],
    build() {
      return {
        headline: '有限责任公司股东的认缴出资，原则上要自公司成立之日起五年内缴足。',
        points: [
          '有限责任公司的注册资本为登记机关登记的全体股东认缴的出资额，由股东按公司章程规定自公司成立之日起五年内缴足。',
          '法律、行政法规以及国务院决定对实缴、最低限额或出资期限另有规定的，从其规定。',
        ],
        actions: [
          '先查看公司章程约定的出资期限，确认是否在五年上限内。',
          '涉及存量公司出资期限调整，应核对市场监管部门的过渡安排，必要时咨询专业律师。',
        ],
        ids: ['公司法#47'],
      };
    },
  },
  {
    id: 'prepaid',
    patterns: ['预付式', '预付卡', '商家跑路', '充值卡', '办卡', '预付消费'],
    build() {
      return {
        headline: '预付式消费中商家关门跑路或擅自变更服务，消费者可以依法解除合同并退款。',
        points: [
          '经营者变更经营场所造成明显不便、未经同意把合同义务转给第三人、承诺不限次数服务却不能正常提供的，消费者请求解除合同，法院应予支持。',
          '同一品牌特许经营体系内，被特许人事先同意、事后追认或其行为足以让消费者相信其受合同约束的，消费者可请求被特许人承担责任。',
        ],
        actions: [
          '保留付款凭证、充值协议、门店公告和沟通记录，先向平台或商家主张退款。',
          '协商不成可向消费者协会投诉或起诉；涉及众多消费者的，可关注检察机关或消协的公益诉讼。',
        ],
        ids: [
          '最高人民法院关于审理预付式消费民事纠纷案件适用法律若干问题的解释#5',
          '最高人民法院关于审理预付式消费民事纠纷案件适用法律若干问题的解释#13',
        ],
      };
    },
  },
  {
    id: 'expropriation',
    patterns: ['房屋征收', '拆迁', '征收补偿', '征收标准', '被征收房屋'],
    build() {
      return {
        headline: '房屋征收补偿不能低于公告之日类似房地产的市场价格，评估有异议可申请复核。',
        points: [
          '对被征收房屋价值的补偿，不得低于征收决定公告之日被征收房屋类似房地产的市场价格，由有资质的评估机构评估确定。',
          '对评估结果有异议的，可以向房地产价格评估机构申请复核；对复核结果仍有异议的，可以向房地产价格评估专家委员会申请鉴定。',
          '征收补偿方案应公布并征求公众意见，征求意见期限不得少于 30 日。',
        ],
        actions: [
          '保存房屋权属证明、评估报告和征收公告，核对评估时点与周边同类房屋成交价。',
          '对补偿决定不服，可依法申请行政复议或提起行政诉讼。',
        ],
        ids: ['国有土地上房屋征收与补偿条例#19', '国有土地上房屋征收与补偿条例#10'],
      };
    },
  },
  {
    id: 'network-data',
    patterns: ['数据泄露', '网络数据', '数据安全事件', '个人信息泄露'],
    build() {
      return {
        headline: '网络数据处理者是数据安全第一责任人，应采取加密、备份、访问控制等措施。',
        points: [
          '网络数据处理者应在网络安全等级保护基础上，建立健全数据安全管理制度，采取加密、备份、访问控制、安全认证等技术措施，防止数据被篡改、破坏、泄露或非法获取。',
          '重要数据的处理者提供、委托处理、共同处理重要数据前，应当进行风险评估。',
        ],
        actions: [
          '发现泄露线索先保存截图、日志和通知记录，及时联系平台或处理者要求采取补救措施。',
          '涉及大规模个人信息泄露，可向网信、公安等部门投诉举报。',
        ],
        ids: ['网络数据安全管理条例#9', '网络数据安全管理条例#31'],
      };
    },
  },
  {
    id: 'public-servant',
    patterns: ['政务处分', '公职人员处分', '公务员处分', '撤职', '开除公职'],
    build() {
      return {
        headline: '政务处分有六种：警告、记过、记大过、降级、撤职、开除。',
        points: [
          '给予公职人员政务处分，应当事实清楚、证据确凿、定性准确、处理恰当、程序合法、手续完备。',
          '处分种类按轻重依次为警告、记过、记大过、降级、撤职、开除。',
        ],
        actions: [
          '对处分决定有异议的，可按规定申请复核、申诉。',
          '注意区分政务处分与党纪处分、行政处罚，三者依据和程序不同。',
        ],
        ids: ['公职人员政务处分法#5', '公职人员政务处分法#7'],
      };
    },
  },
  {
    id: 'traffic',
    patterns: ['交通事故', '车祸', '撞车', '被车撞', '车撞', '撞了', '肇事', '逃逸', '交通肇事', '交强险', '责任认定', '责任认定书', '人身损害'],
    build() {
      return {
        headline: '发生交通事故后逃逸的，一般由逃逸方承担全部责任；赔偿先看责任划分，交强险在限额内先赔。',
        points: [
          '发生交通事故后当事人逃逸的，逃逸的当事人承担全部责任；有证据证明对方当事人也有过错的，可以减轻责任。故意破坏、伪造现场、毁灭证据的，承担全部责任。',
          '机动车发生事故造成人身伤亡、财产损失的，由保险公司在第三者责任强制保险责任限额范围内赔偿；不足部分，机动车之间按过错比例分担。',
          '机动车与非机动车驾驶人、行人之间发生事故，对方没有过错的由机动车一方赔偿；有证据证明对方有过错的，可适当减轻机动车一方责任；机动车一方无过错的，承担不超过百分之十的责任。',
          '人身损害赔偿包括医疗费、护理费、交通费、营养费、住院伙食补助费和误工减少的收入；造成残疾的还赔辅助器具费和残疾赔偿金，造成死亡的还赔丧葬费和死亡赔偿金。',
        ],
        actions: [
          '事故发生后立即停车、报警并救助伤者，不要逃逸；逃逸会直接影响责任认定，严重的还可能涉及刑事责任。',
          '取得交警出具的事故认定书，它直接决定责任比例；同时保存现场照片、医疗票据、误工证明和维修清单。',
          '与保险公司协商不成，可向交通事故发生地或被告住所地法院起诉。',
        ],
        ids: ['道路交通安全法实施条例#92', '道路交通安全法#76', '民法典#1179', '机动车交通事故责任强制保险条例#21'],
      };
    },
  },
  {
    id: 'consumer',
    patterns: ['消费', '欺诈', '假货', '退货', '三包', '违约金', '合同违约', '不履行合同'],
    build() {
      return {
        headline: '商家欺诈消费者要退一赔三；合同一方违约的，要继续履行或赔偿损失。',
        points: [
          '经营者提供商品或服务有欺诈行为的，应按消费者要求增加赔偿，金额为商品价款或服务费用的三倍；不足五百元的按五百元计算。',
          '当事人一方不履行合同义务或履行不符合约定的，应当承担继续履行、采取补救措施或者赔偿损失等违约责任。',
          '法律另有规定的依其规定，具体赔偿还要结合损失证据和合同约定。',
        ],
        actions: [
          '保留订单、付款记录、聊天记录、商品照片和鉴定意见，先向平台或商家主张。',
          '协商不成可向消费者协会投诉或向法院起诉；金额较小的可考虑小额诉讼程序。',
        ],
        ids: ['消费者权益保护法#55', '民法典#577'],
      };
    },
  },
];

const ADVISER_TOPIC_NAMES = {
  trial: '试用期',
  'written-contract': '书面劳动合同',
  wages: '工资支付',
  dismissal: '解除与经济补偿',
  hours: '工时与休假',
  injury: '工伤认定',
  'social-insurance': '社会保险',
  arbitration: '劳动争议程序',
  teacher: '教师资格',
  traffic: '交通事故',
  consumer: '消费与合同',
  'company-capital': '公司出资',
  prepaid: '预付式消费',
  expropriation: '房屋征收',
  'network-data': '网络数据安全',
  'public-servant': '政务处分',
};

/** 没有命中具体主题时：从命中法条里提炼规则句，仍以“回答 + 建议”呈现 */
function genericAnswer(raw, hits) {
  const queryTerms = new Set(tokenize(cleanQuestion(raw)));
  const candidates = [];
  for (const hit of hits.slice(0, 6)) {
    const text = hit.article.text.replace(/^第[一二三四五六七八九十百零〇\d]+条\s*/, '');
    for (const part of text.split('。')) {
      const clean = part.replace(/^[（(][一二三四五六七八九十\d]+[）)]\s*/, '').trim();
      if (
        clean.length >= 12 &&
        clean.length <= 180 &&
        /(应当|不得|可以|必须|支付|赔偿|承担|之日起|日内|不超过|不少于|视为|禁止|属于)/.test(clean)
      ) {
        let relevance = 0;
        for (const term of new Set(tokenize(clean))) {
          if (queryTerms.has(term)) relevance += term.length >= 2 ? 2 : 0.5;
        }
        candidates.push({
          text: clean,
          citation: hit.citation,
          relevance: relevance - clean.length / 500,
        });
      }
    }
  }
  candidates.sort((a, b) => b.relevance - a.relevance);
  const sentences = candidates.slice(0, 2);

  if (!sentences.length) {
    return {
      headline: '现有法条库里没有找到与这个问题直接对应的明确规定。',
      points: ['检索到的条文关联度较弱，建议补充时间、地点、金额等关键信息，或换成法条用语后再问。'],
      actions: [
        '例如把“不签合同”换成“未订立书面劳动合同”，把“不给钱”换成“未及时足额支付劳动报酬”。',
        '涉及具体案件请携带材料咨询律师或当地法律援助机构。',
      ],
      citations: [],
      generic: true,
    };
  }

  const first = sentences[0].text;
  return {
    headline: `按现有法条，${first.length > 68 ? first.slice(0, 68) + '…' : first}。`,
    points: sentences.map((item) => `按规定，${item.text}。`),
    actions: [
      '对照自己的情况看是否符合上述条件，补充具体时间、金额、地点后再问会更准确。',
      '如果争议金额较大或已进入仲裁、诉讼程序，建议携带材料咨询专业律师。',
    ],
    citations: [...new Set(sentences.map((item) => item.citation))],
    generic: true,
  };
}

/** 主入口：先给结论与建议，法条引用只作为依据标注 */
function answerQuestion(question, hits, options = {}) {
  const raw = String(question || '').trim();
  if (!hits.length) {
    return {
      headline: '没有检索到相关法条，暂时无法给出有针对性的解答。',
      points: ['可以换个说法，或补充具体场景后再试。'],
      actions: [
        '尽量使用法条用语，例如“试用期最多多久”“公司不签劳动合同怎么办”。',
        '如涉及紧急或重大权益问题，建议直接咨询当地法律援助机构。',
      ],
      citations: [],
      generic: true,
    };
  }

  const rule = ADVISER_RULES.find((item) => item.patterns.some((p) => raw.includes(p)));

  // 相关度很低且未命中明确主题时，不硬凑结论，避免用无关法条误导用户
  if (!rule && hits[0].score < 45) {
    return {
      headline: '暂时没有找到与这个问题直接对应的明确规定。',
      points: ['检索到的条文与问题关联较弱，直接据此下结论容易误导。'],
      actions: [
        '补充具体时间、地点、金额和经过后再问，或换成法条用语，例如“未订立书面劳动合同”。',
        '涉及具体案件请携带材料咨询律师或当地法律援助机构。',
      ],
      citations: [],
      topic: '检索提示',
      generic: true,
    };
  }

  const answer = rule ? rule.build(raw, hits) : genericAnswer(raw, hits);
  const law = String(options.law || '').trim();
  const extraCitations = hits.filter((hit) => hit.article.kind === 'reference').map((hit) => hit.citation);
  const citations = [...toCitations(answer.ids || []), ...extraCitations]
    .filter((c) => !law || c.includes(law));
  return {
    headline: answer.headline,
    points: answer.points,
    actions: answer.actions,
    citations: citations.length ? citations : answer.citations || [],
    topic: rule ? ADVISER_TOPIC_NAMES[rule.id] || '法律问题' : '通用检索',
    generic: !rule,
  };
}

/** 兼容旧调用：检索摘录模式，仅作兜底。 */
function extractiveAnswer(question, hits) {
  if (!hits.length) {
    return '没有检索到相关法条。换个说法试试，例如问“试用期最长多久”“公司不签劳动合同怎么办”。';
  }
  return `围绕「${String(question || '').trim().slice(0, 60)}」，在现行语料中检索到 ${hits.length} 条相关法条。以下为原文摘录，请结合具体案情判断：`;
}

function stats() {
  const stateNow = getState();
  return {
    articles: stateNow.articles.length,
    laws: stateNow.laws.length,
    terms: stateNow.postings.size,
    lawsList: stateNow.laws,
  };
}

function isReady() {
  return Boolean(state);
}

module.exports = {
  search,
  answerQuestion,
  extractiveAnswer,
  stats,
  isReady,
  tokenize,
};
