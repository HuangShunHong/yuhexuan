'use strict';

/**
 * 站内知识库与检索层（小雨 RAG 的知识来源）
 *
 * 只索引本站公开资料：文章、站点介绍与功能说明、公开留言与标签、
 * 旅行路线知识库；法条库通过 legal.js 专用通道融合。
 * 私人数据（账本、用户行程、会话、通知、账号）一律不入库。
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const models = require('./models');
const travel = require('./travel');
const legal = require('./legal');

const CJK_RUN_RE = /[\u3400-\u9fff]{1,}/g;
const ALNUM_RE = /[a-z0-9]+/gi;
const STOP = new Set([
  '的', '了', '是', '在', '有', '和', '与', '或', '把', '被', '给', '让', '从', '到', '对', '为', '以', '及',
  '我', '你', '他', '她', '它', '们', '这', '那', '哪', '个', '些', '么', '什么', '怎么', '如何', '为什么',
  '请问', '帮我', '麻烦', '一下', '可以', '能不能', '是否', '有没有', '多少', '几个', '吗', '呢', '吧', '啊',
  '的', '地', '得', '着', '过', '就', '都', '也', '还', '很', '最', '更', '会', '要', '想', '能', '做',
  'the', 'and', 'for', 'with', 'what', 'how', 'why', 'are', 'you',
]);

// 高频但不具备辨识度的词，不能单独作为命中依据
const GENERIC = new Set([
  '今天', '明天', '昨天', '现在', '目前', '多少', '什么', '怎么', '如何', '哪些', '哪个', '哪里',
  '等于', '结果', '一下', '这个', '那个', '这些', '那些', '可以', '是否', '有没有', '几个',
  '样的', '样', '吗', '呢', '吧', '啊', '请问', '帮我', '告诉', '知道', '给我', '一下',
  '世界', '最高', '最低', '最大', '最小', '多高', '多长', '多少', '什么样', '为什么',
  '有什', '么提', '的景', '哪些', '哪儿',
]);

const SYNONYMS = {
  文章: ['博文', '笔记', '随笔', '内容'],
  留言: ['评论', '消息', '留言板'],
  关于: ['介绍', '作者', '站长', '雨弦'],
  站长: ['关于', '作者', '站主', '维护', '雨弦'],
  作者: ['关于', '站长', '站主', '雨弦'],
  站主: ['站长', '作者', '雨弦'],
  景点: ['景区', '好玩', '去处', '打卡', '逛'],
  推荐: ['去哪', '值得', '攻略'],
  旅行: ['旅游', '出行', '路线', '行程', '规划'],
  法条: ['法律', '法规', '规定', '条例'],
  小工具: ['工具', '计算器', '计时器', '记事本', '水印'],
  备案: ['ICP', '公安', '工信部'],
};

const SOURCE_LABELS = {
  post: '文章',
  site: '站点资料',
  page: '功能说明',
  spot: '路线知识库',
  corridor: '路线知识库',
  message: '留言板',
  tag: '标签',
  law: '法规库',
};

const PAGE_DOCS = [
  {
    title: '法律咨询板块说明',
    url: '/legal',
    keywords: '法律咨询 法规库 法条 检索 提问 建议 依据 原文',
    text: '法律咨询板块收录法规与法条，游客免登录可用。提问后会先给出结论和建议，再列出法条依据与原文，并附相关法律法规检索入口；回答仅为一般性参考，具体案件需结合实际或咨询专业律师。',
  },
  {
    title: '旅行与行程规划板块说明',
    url: '/travel',
    keywords: '旅行 旅游 行程规划 路线 景点 地图 PDF 二维码 密码',
    text: '旅行板块提供路线知识库、景点地图和行程规划：可按出发地、目的地、天数、人数、预算与偏好生成本地行程，支持途经停留、景点图片、PDF 导出与带访问密码的二维码分享；需要登录使用个人行程功能。',
  },
  {
    title: '小工具合集说明',
    url: '/tools',
    keywords: '小工具 计算器 计时器 记事本 记账本 水印 工具',
    text: '小工具合集提供计算器、计时器、记事本、生活账本和图片水印等工具。计算器支持四则运算，计时器可倒计时，记事本保存在本地，账本记录收支，水印工具可给图片添加文字水印。',
  },
  {
    title: '文章、归档与标签板块说明',
    url: '/posts',
    keywords: '文章 列表 归档 标签 搜索 阅读 博客',
    text: '文章板块展示已发布的文章，支持关键词搜索、标签筛选、按时间归档与相关文章推荐；游客可自由浏览阅读，登录后可以参与留言。',
  },
  {
    title: '留言板说明',
    url: '/guestbook',
    keywords: '留言 留言板 回复 评论 互动',
    text: '留言板公开显示访客留言和站主回复，游客可以浏览，登录后可以发表留言；站主可在后台回复留言。',
  },
  {
    title: '智能小雨说明',
    url: '/xiaoyu',
    keywords: '小雨 智能助手 RAG 站内检索 资料 出处',
    text: '智能小雨是本站的站内资料检索助手，只依据本站已收录的文章、站点说明、公开留言、旅行路线知识库和法规库回答问题，并附上出处链接；站内没有的资料会直接说明未找到，不引用站外内容。游客可浏览页面，登录后可与小雨对话并保存会话、导出 Markdown。',
  },
  {
    title: '关于这个站',
    url: '/about',
    keywords: '关于 雨弦 站长 作者 站主 谁 维护 建站 备案 隐私 广告 追踪',
    text: '雨弦轻站的站长是雨弦，由雨弦个人维护。我是雨弦，这个站是我自己写的，2026 年 11 月开始写，2026 年 12 月备案通过。没有广告，没有推荐算法，也不追踪访客；数据放在自己的服务器上。站点包含文章、账本、旅行、法律检索、小工具和智能小雨等板块。',
  },
];

function readJson(name) {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8'));
  } catch (err) {
    return null;
  }
}

function mtime(name) {
  try {
    return fs.statSync(path.join(DATA, name)).mtimeMs;
  } catch (err) {
    return 0;
  }
}

function plain(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripMarkdownPreserveParagraphs(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/[>*`~|]/g, '')
    .replace(/\n{2,}/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** 把长文本切成检索片段，保留段落语义 */
function chunks(text, size = 260) {
  const paras = String(text || '').split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const merged = [];
  let buf = '';
  for (const p of paras) {
    // 过短的小标题并入下一段，避免孤立片段被检索出来
    if (p.length < 24 && buf.length + p.length < size) {
      buf += (buf ? ' ' : '') + p;
      continue;
    }
    const cur = buf ? `${buf} ${p}` : p;
    buf = '';
    if (cur.length <= size) merged.push(cur);
    else for (let i = 0; i < cur.length; i += size) merged.push(cur.slice(i, i + size));
  }
  if (buf) merged.push(buf);
  return merged;
}

function tokenize(text) {
  const out = [];
  let m;
  CJK_RUN_RE.lastIndex = 0;
  while ((m = CJK_RUN_RE.exec(text)) !== null) {
    const run = m[0];
    if (run.length === 1) out.push(run);
    else for (const n of [2, 3]) for (let i = 0; i <= run.length - n; i += 1) out.push(run.slice(i, i + n));
  }
  ALNUM_RE.lastIndex = 0;
  while ((m = ALNUM_RE.exec(text)) !== null) {
    const w = m[0].toLowerCase();
    if (w.length >= 2) out.push(w);
  }
  return out.filter((t) => !STOP.has(t));
}

function addDoc(docs, doc) {
  const title = plain(doc.title || '');
  const keywords = plain(doc.keywords || '');
  const text = plain(doc.text || '');
  if (!title && !text) return;
  const titleTerms = [...new Set(tokenize(title))];
  const terms = [...tokenize(title), ...tokenize(title), ...tokenize(keywords), ...tokenize(keywords), ...tokenize(text)];
  const counts = new Map();
  for (const t of terms) counts.set(t, (counts.get(t) || 0) + 1);
  docs.push({
    id: doc.id || `d${docs.length + 1}`,
    source: doc.source,
    title: title || SOURCE_LABELS[doc.source] || '站内资料',
    url: doc.url || '/',
    text,
    length: text.length + title.length,
    counts,
    titleTerms: new Set(titleTerms),
  });
}

let cache = { key: '', docs: [], avgLen: 1, df: new Map(), leadIds: new Set() };

function buildIndex() {
  const key = ['posts.json', 'messages.json', 'settings.json', 'travel-route-data.json']
    .map((f) => `${f}:${mtime(f)}`).join('|');
  if (cache.key === key && cache.docs.length) return cache;

  const docs = [];
  const leadIds = new Set();
  const settings = models.getSettings() || {};

  // 1. 站点基础资料
  addDoc(docs, {
    id: 'site-about',
    source: 'site',
    title: `${settings.siteName || '雨弦轻站'} · 站点介绍`,
    url: '/about',
    keywords: '站点 名称 标语 简介 关于 站长 作者 站主 谁 维护 备案',
    text: [settings.tagline, settings.heroLead, settings.description, settings.footerNote, plain(settings.about || '')]
      .filter(Boolean).join('\n'),
  });

  // 2. 站点功能说明（与真实页面一一对应）
  for (let i = 0; i < PAGE_DOCS.length; i += 1) {
    const p = PAGE_DOCS[i];
    addDoc(docs, { id: `page-${i}`, source: 'page', ...p });
  }

  // 3. 已发布文章（正文按段切片）
  let posts = [];
  try { posts = models.publishedPosts() || []; } catch (err) { /* 忽略 */ }
  for (const post of posts) {
    const body = stripMarkdownPreserveParagraphs(post.content || '');
    const parts = chunks(body, 260);
    const head = [post.summary || '', ...parts.slice(0, 4)].join('\n');
    const leadId = `post-${post.slug}`;
    leadIds.add(leadId);
    addDoc(docs, {
      id: leadId,
      source: 'post',
      title: post.title,
      url: `/post/${post.slug}`,
      keywords: (post.tags || []).join(' '),
      text: head,
    });
    for (let i = 4; i < parts.length; i += 1) {
      addDoc(docs, {
        id: `post-${post.slug}-${i}`,
        source: 'post',
        title: post.title,
        url: `/post/${post.slug}`,
        keywords: (post.tags || []).join(' '),
        text: parts[i],
      });
    }
  }

  // 4. 标签与公开留言
  try {
    const tags = models.allTags() || [];
    if (tags.length) {
      addDoc(docs, {
        id: 'site-tags',
        source: 'tag',
        title: '站内标签',
        url: '/tags',
        keywords: '标签 分类 主题',
        text: tags.map((t) => (typeof t === 'string' ? t : t.name || t.tag || '')).filter(Boolean).join('、'),
      });
    }
  } catch (err) { /* 忽略 */ }
  try {
    const msgs = models.publicMessages() || [];
    for (const m of msgs.slice(0, 60)) {
      addDoc(docs, {
        id: `msg-${m.id}`,
        source: 'message',
        title: `留言 · ${m.name || '访客'}`,
        url: '/guestbook',
        text: plain(m.content || ''),
      });
    }
  } catch (err) { /* 忽略 */ }

  // 5. 旅行路线知识库
  try {
    const data = travel.routeData() || {};
    const cities = data.cities || {};
    for (const [city, info] of Object.entries(cities)) {
      addDoc(docs, {
        id: `city-${city}`,
        source: 'spot',
        title: `${city} · 出行概览`,
        url: '/travel/map',
        keywords: `${city} ${(info.alias || []).join(' ')} 枢纽 住宿 交通 高铁 机场`,
        text: [
          `枢纽：${info.hub || ''}`,
          `机场：${info.air || ''}`,
          `住宿建议：${info.area || ''}`,
          `市内交通：${info.move || ''}`,
        ].filter((s) => !s.endsWith('：')).join('；'),
      });
      for (const spot of info.spots || []) {
        addDoc(docs, {
          id: `spot-${city}-${spot.n}`,
          source: 'spot',
          title: `${city} · ${spot.n}`,
          url: '/travel/map',
          keywords: `${city} ${spot.n} ${spot.a || ''} ${spot.t || ''} 景点 好玩`,
          text: [
            spot.a ? `位置：${spot.a}` : '',
            spot.t ? `类型：${spot.t}` : '',
            spot.d ? `建议时长：${spot.d}` : '',
            spot.tip ? `提示：${spot.tip}` : '',
          ].filter(Boolean).join('；'),
        });
      }
    }
    for (const c of (Array.isArray(data.corridors) ? data.corridors : Object.values(data.corridors || {}))) {
      addDoc(docs, {
        id: `corridor-${c.id || c.name}`,
        source: 'corridor',
        title: c.name || '高铁走廊',
        url: '/travel',
        keywords: `${(c.stations || []).join(' ')} 高铁 铁路 走廊 途经`,
        text: [c.note || '', (c.stations || []).join(' — ')].filter(Boolean).join('；'),
      });
    }
  } catch (err) { /* 忽略 */ }

  const avgLen = docs.length
    ? docs.reduce((s, d) => s + d.length, 0) / docs.length
    : 1;
  const df = new Map();
  for (const d of docs) for (const t of d.counts.keys()) df.set(t, (df.get(t) || 0) + 1);
  cache = { key, docs, avgLen: Math.max(1, avgLen), df, leadIds };
  return cache;
}

function expandedTerms(question) {
  const cleaned = String(question || '').trim();
  const weights = new Map();
  for (const t of tokenize(cleaned)) weights.set(t, (weights.get(t) || 0) + 1);
  for (const [phrase, expansions] of Object.entries(SYNONYMS)) {
    if (!cleaned.includes(phrase)) continue;
    for (const exp of expansions) {
      for (const t of new Set(tokenize(exp))) {
        if (!weights.has(t)) weights.set(t, 0.55);
      }
    }
  }
  return weights;
}

function salientTerms(question) {
  const weights = expandedTerms(question);
  const terms = [...weights.keys()].filter((t) => !GENERIC.has(t) && !(t.length === 1 && /[\u3400-\u9fff]/.test(t)));
  // 纯数字（如算式里的 12、8、3）不算主题词
  const hasTopic = terms.some((t) => !/^\d+$/.test(t));
  return hasTopic ? terms.filter((t) => !/^\d+$/.test(t)) : [];
}

let cityNames = null;
function knownCities() {
  if (!cityNames) {
    try {
      cityNames = Object.keys(travel.routeData().cities || {}).sort((a, b) => b.length - a.length);
    } catch (err) {
      cityNames = [];
    }
  }
  return cityNames;
}

/** BM25 检索站内公开文档；只返回真实索引片段 */
function search(question, options = {}) {
  const idx = buildIndex();
  const weights = expandedTerms(question);
  const salient = salientTerms(question);
  if (!weights.size || !salient.length || !idx.docs.length) return [];
  const cleaned = String(question || '').trim().toLowerCase();
  const city = knownCities().find((name) => cleaned.includes(name.toLowerCase()));
  const k = Math.min(20, Math.max(1, Number(options.k) || 6));
  const k1 = 1.2;
  const b = 0.72;
  const N = idx.docs.length;

  const scored = [];
  for (const doc of idx.docs) {
    const matched = salient.filter((t) => doc.counts.has(t));
    if (!matched.length) continue;
    const titleMatched = matched.filter((t) => doc.titleTerms.has(t));
    // 至少命中 2 个主题词，或命中标题中的主题词，避免只撞到零散虚词
    if (matched.length < 2 && !titleMatched.length) continue;
    let score = 0;
    for (const [term, qw] of weights) {
      const tf = doc.counts.get(term);
      if (!tf) continue;
      const df = idx.df.get(term) || 1;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      score += qw * idf * (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * doc.length / idx.avgLen));
    }
    if (score < 2.5) continue;
    // 主题词覆盖率与标题命中加权
    score *= 1 + 0.45 * (matched.length / salient.length) + 0.35 * Math.min(2, titleMatched.length);
    const titleLower = doc.title.toLowerCase();
    const textLower = doc.text.toLowerCase();
    if (cleaned.length >= 2 && titleLower.includes(cleaned)) score *= 2.2;
    else if (cleaned.length >= 3 && textLower.includes(cleaned)) score *= 1.35;
    if (city && (doc.title.startsWith(`${city} ·`) || doc.id.includes(`-${city}`))) {
      score *= doc.id === `city-${city}` ? 2.4 : 1.7;
    }
    // 文章首块含摘要与开头正文，优先于零散正文片段
    if (idx.leadIds.has(doc.id)) score *= 1.5;
    if (options.source && doc.source === options.source) score *= 1.6;
    scored.push({ ...doc, score: Math.round(score * 100) / 100 });
  }
  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));

  // 来源多样性：同一来源最多先取 4 条，保证文章/景点/说明都能露出来
  const out = [];
  const perSource = new Map();
  for (const item of scored) {
    const cap = out.length < 2 ? 6 : 3;
    const n = perSource.get(item.source) || 0;
    if (n >= cap) continue;
    perSource.set(item.source, n + 1);
    out.push(item);
    if (out.length >= k) break;
  }
  return out;
}

/** 把命中的法条转成与站内文档一致的出处结构 */
function lawHitsToDocs(hits) {
  return (hits || []).slice(0, 4).map((h) => ({
    id: h.article && h.article.id,
    source: 'law',
    title: h.citation || '法规条文',
    url: `/legal?q=${encodeURIComponent(h.article && h.article.law ? h.article.law : '')}`,
    text: h.article && h.article.text ? String(h.article.text).trim() : '',
    score: h.score,
  }));
}

function excerpt(text, max = 220) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function stats() {
  const idx = buildIndex();
  const bySource = {};
  for (const d of idx.docs) bySource[d.source] = (bySource[d.source] || 0) + 1;
  return { chunks: idx.docs.length, bySource, key: idx.key };
}

module.exports = {
  search,
  tokenize,
  excerpt,
  lawHitsToDocs,
  sourceLabel: (s) => SOURCE_LABELS[s] || '站内资料',
  stats,
};
