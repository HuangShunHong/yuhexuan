'use strict';

/**
 * 智能小雨 —— 站内 RAG 检索助手
 *
 * 设计原则：
 * 1. 所有问题一律先到站内知识库（src/rag.js）+ 站内法规库（src/legal.js）检索；
 * 2. 回复只使用检索到的站内资料，并附出处链接；站内没有就明确说没找到，
 *    不引用站外知识、不凭常识发挥；
 * 3. 法律类保持「先结论/建议，再法条依据」；
 * 4. 会话按登录用户隔离，落在 db 的 xiaoyuSessions 集合；私人数据不入库；
 * 5. 配置 XIAOYU_API_KEY 后用模型润色，但 system 依然只提供站内片段作为唯一依据。
 */

const db = require('./db');
const rag = require('./rag');
const legal = require('./legal');

const COLLECTION = 'xiaoyuSessions';
const MAX_SESSIONS = 40;
const MAX_MESSAGES = 80;
const MAX_TEXT = 2000;

const PERSONA = [
  '你是「小雨」，雨弦轻站的站内资料检索助手。',
  '你唯一的信息来源是本轮检索到的站内资料片段，绝不使用模型自身知识、常识或站外资料。',
  '回答一律先给结论或资料要点，再附站内原文摘录与出处链接；不要编造文中没有的内容。',
  '如果检索片段与问题无关或没有片段，只回复「站内没有找到与这个问题相关的资料」，不要猜测、不要自行补充。',
  '法律类问题必须先给结论和建议，再列法条依据与原文。',
  '称呼对方为「你」，用简洁中文 Markdown，不提及任何旧名字。',
].join('\n');

const LLM_KEY = process.env.XIAOYU_API_KEY || process.env.DEEPSEEK_API_KEY || '';
const LLM_BASE = String(process.env.XIAOYU_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/$/, '');
const LLM_MODEL = process.env.XIAOYU_MODEL || 'deepseek-chat';

function hasLLM() {
  return Boolean(LLM_KEY);
}

/* ------------------------------ 会话存储 ------------------------------ */

function allOf(userId) {
  return db
    .collection(COLLECTION)
    .filter((row) => row.userId === userId)
    .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
}

function listSessions(userId) {
  return allOf(userId).map((row) => ({
    id: row.id,
    title: row.title || '新对话',
    updated_at: row.updatedAt || row.createdAt || '',
    count: Array.isArray(row.messages) ? row.messages.length : 0,
  }));
}

function getSession(userId, id) {
  return db.collection(COLLECTION).find((row) => row.id === id && row.userId === userId) || null;
}

function createSession(userId) {
  const mine = allOf(userId);
  for (const old of mine.slice(MAX_SESSIONS - 1)) db.remove(COLLECTION, old.id);
  const row = db.insert(COLLECTION, {
    userId,
    title: '新对话',
    messages: [],
    updatedAt: new Date().toISOString(),
  });
  return row;
}

function messagesOf(session) {
  return Array.isArray(session.messages) ? session.messages : [];
}

function appendMessages(session, incoming) {
  const list = messagesOf(session).concat(incoming).slice(-MAX_MESSAGES);
  const firstUser = incoming.find((m) => m.role === 'user') || list.find((m) => m.role === 'user');
  const patch = { messages: list, updatedAt: new Date().toISOString() };
  if (session.title === '新对话' && firstUser) {
    patch.title = String(firstUser.content || '').replace(/\s+/g, ' ').slice(0, 24) || '新对话';
  }
  db.update(COLLECTION, session.id, patch);
  return list;
}

function deleteSession(userId, id) {
  const row = getSession(userId, id);
  if (!row) return false;
  return db.remove(COLLECTION, row.id);
}

function searchSessions(userId, q) {
  const keyword = String(q || '').trim().toLowerCase().slice(0, 60);
  if (!keyword) return [];
  const out = [];
  for (const row of allOf(userId)) {
    const hit = messagesOf(row).find((m) => String(m.content || '').toLowerCase().includes(keyword));
    if (hit) out.push({ id: row.id, title: row.title, snippet: String(hit.content || '').slice(0, 80) });
    if (out.length >= 20) break;
  }
  return out;
}

function exportMarkdown(userId, id) {
  const row = getSession(userId, id);
  if (!row) return null;
  const lines = [`# 小雨 · ${row.title || '对话'}`, '', `> 导出时间：${new Date().toLocaleString('zh-CN')}`, ''];
  for (const m of messagesOf(row)) {
    if (m.role === 'user') lines.push(`**你**：${m.content}`, '');
    else if (m.role === 'assistant') lines.push(`**小雨**：${m.content}`, '');
  }
  return lines.join('\n');
}

/* ------------------------------ RAG 工具标签 ------------------------------ */

const TOOL_META = [
  { name: 'rag_retrieve', desc: '全站资料检索（文章 / 站点说明 / 留言）' },
  { name: 'post_lookup', desc: '文章正文摘录与出处' },
  { name: 'spot_lookup', desc: '旅行路线知识库与景点资料' },
  { name: 'law_lookup', desc: '站内法规库检索（先建议后法条）' },
  { name: 'no_external', desc: '只答站内资料，未收录直接说明' },
];

const GREET_RE = /^(你好|hi|hello|嗨|哈喽|在吗|在么|你是谁|介绍一下|你能做什么|小雨)/i;
const IDENTITY_RE = /站长|作者|站主|谁(是|建|写|维护)|是谁|关于谁|老板/;
const LAW_HINT_RE = /法|法律|合同|劳动|工伤|赔偿|补偿|试用期|工资|辞退|社保|租赁|婚姻|继承|消费者|条例|规定|权利|义务|违约|仲裁|交通事故|车祸|撞车|被车撞|撞了|肇事|逃逸|交通肇事|交强险|责任认定|人身损害|侵权|医疗费|误工费|护理费|伤害|报警|起诉|法院|维权|讨薪|欠薪|离婚|遗产|拆迁|征收|退款|退货|欺诈|假货|注册资本|认缴|公积金|跑路|判刑|犯罪|处罚|漏水|物业|装修|噪音|狗咬|宠物|借款|欠钱|借钱|房东|押金|中介|被骗|诈骗|网购|快递|外卖/;

/* ------------------------------ 检索编排 ------------------------------ */

function prepare(text, history) {
  const raw = String(text || '').trim().slice(0, MAX_TEXT);
  const runs = [];
  const ctx = { raw, history: history || [], hits: [], lawHits: [], lawAnswer: null };
  const push = (name, args, result) => runs.push({ name, args, result: String(result) });

  if (GREET_RE.test(raw)) {
    ctx.intent = 'greet';
    return { toolRuns: runs, ctx };
  }

  // 1) 站内统一检索：所有问题都先查全站公开知识库
  let hits = [];
  try {
    hits = rag.search(raw, { k: 6 });
  } catch (err) { /* 索引异常按未命中处理 */ }
  ctx.hits = hits;

  const nPost = hits.filter((h) => h.source === 'post').length;
  const nSpot = hits.filter((h) => h.source === 'spot' || h.source === 'corridor').length;
  if (hits.length) {
    push('rag_retrieve', { q: raw.slice(0, 60) }, `站内命中 ${hits.length} 条资料：${hits.slice(0, 4).map((h) => `【${rag.sourceLabel(h.source)}】${h.title}`).join('；')}`);
    if (nPost) push('post_lookup', { q: raw.slice(0, 60) }, `命中文章 ${nPost} 篇`);
    if (nSpot) push('spot_lookup', { q: raw.slice(0, 60) }, `命中路线知识库资料 ${nSpot} 条`);
  } else {
    push('rag_retrieve', { q: raw.slice(0, 60) }, '站内知识库未命中');
  }

  // 2) 法规库专用通道：保持与 /legal 一致，且遵守「先建议后法条」
  let lawHits = [];
  let lawAnswer = null;
  const lawHint = LAW_HINT_RE.test(raw);
  try {
    lawHits = legal.search(raw, { k: 4 });
  } catch (err) { /* 法库未就绪 */ }
  const lawScore = lawHits && lawHits.length ? Number(lawHits[0].score) || 0 : 0;
  const lawRelevant = lawHits && lawHits.length && (lawHint || lawScore >= 45);

  if (lawRelevant) {
    try {
      lawAnswer = legal.answerQuestion(raw, lawHits);
      ctx.lawHits = lawHits;
      ctx.lawAnswer = lawAnswer;
      if (lawAnswer.citations && lawAnswer.citations.length) {
        push('law_lookup', { q: raw.slice(0, 60) }, `法规库命中：${lawAnswer.citations.slice(0, 4).join('；')}`);
      }
      // 法条原文并入来源列表，统一走 RAG 引用格式
      if (!lawAnswer.generic) {
        ctx.lawDocs = rag.lawHitsToDocs(lawHits).filter((d) => d.text);
      }
    } catch (err) { /* 法库异常退回普通检索 */ }
  }

  const hasLaw = Boolean(ctx.lawDocs && ctx.lawDocs.length);
  if (hasLaw || hits.length) ctx.intent = hasLaw && lawHint ? 'law' : 'rag';
  else ctx.intent = 'miss';

  // 法律类问题且法条明确时，法条作为首要依据
  if (ctx.intent === 'law') {
    ctx.hits = [...(ctx.lawDocs || []), ...hits.filter((h) => h.source !== 'law')].slice(0, 6);
  }

  return { toolRuns: runs, ctx };
}

/* ------------------------------ 本地 RAG 回复引擎 ------------------------------ */

function greeting() {
  return [
    '你好呀，我是**小雨** 🌧️ —— 雨弦轻站的站内资料检索助手。',
    '',
    '你问的每一个问题，我都会先在站内找答案，只回复本站收录的资料并附上出处：',
    '',
    '- **文章正文**：已发布文章与标签',
    '- **站点说明**：关于、板块功能、公开留言',
    '- **旅行路线知识库**：城市枢纽、景点提示、高铁走廊',
    '- **站内法规库**：先给结论与建议，再列法条依据与原文',
    '',
    '站内没收录的内容我会直接告诉你「没找到」，不编造、不引用站外信息。可以试试「深秋清单写了什么」「北京有哪些景点」「试用期最长多久」。',
  ].join('\n');
}

function mdText(s) {
  return String(s || '').replace(/[[\]()]/g, '\\$&');
}

/** 同一出处只展示一次，合并多条摘录 */
function mergeBySource(hits) {
  const out = [];
  const byUrl = new Map();
  for (const h of hits || []) {
    const key = `${h.source}|${h.url}|${h.title}`;
    if (byUrl.has(key)) {
      const prev = byUrl.get(key);
      if (!prev.text.includes(h.text)) prev.text += `；${h.text}`;
    } else {
      const copy = { ...h, text: String(h.text || '') };
      byUrl.set(key, copy);
      out.push(copy);
    }
  }
  return out.slice(0, 5);
}

function formatHit(doc) {
  const label = rag.sourceLabel(doc.source);
  const lines = [
    `**【${label}】${mdText(doc.title)}**`,
    rag.excerpt(doc.text, 260),
  ];
  if (doc.url) lines.push(`出处：[${mdText(doc.title)}](${doc.url})`);
  return lines.join('\n');
}

/** 从站内命中片段中提取站长身份，只复述站内写明的事实 */
function ownerConclusion(hits) {
  for (const h of hits || []) {
    const s = String(h.text || '');
    const m = s.match(/站长(?:是|[:：])\s*([^\s，。！？、；]{1,12})/) || s.match(/我是\s*([^\s，。！？、；]{1,12})/);
    const name = m && m[1];
    if (name && !/^(一个|自己|什么|谁|雨弦轻站|这里|小雨)/.test(name)) {
      return { name, title: h.title, url: h.url };
    }
  }
  return null;
}

function composeAnswer(ctx, runs) {
  const raw = ctx.raw;
  if (GREET_RE.test(raw)) return greeting();

  if (ctx.intent === 'miss') {
    return [
      `**站内没有找到与「${raw.slice(0, 60)}」相关的资料。**`,
      '',
      '小雨只回答本站收录的内容，不引用站外信息，也不会自行推测。可以换个关键词，或到[文章](/posts)、[法律咨询](/legal)、[旅行](/travel)板块看看。',
    ].join('\n');
  }

  const lines = [];

  // 法律类保持「先建议后法条」
  if (ctx.intent === 'law' && ctx.lawAnswer) {
    const a = ctx.lawAnswer;
    lines.push(`**结论 / 建议：${a.headline}**`, '');
    if (a.points && a.points.length) {
      lines.push('**具体建议**', '');
      for (const p of a.points) lines.push(`- ${p}`);
      lines.push('');
    }
    if (a.actions && a.actions.length) {
      lines.push('**下一步可以这样做**', '');
      for (const p of a.actions) lines.push(`- ${p}`);
      lines.push('');
    }
    lines.push('**法条依据（站内法规库）**', '');
    if (a.citations && a.citations.length) {
      for (const c of a.citations) lines.push(`- ${c}`);
    } else {
      lines.push('- 本次未匹配到明确的条文引用，建议补充具体情形后再问。');
    }
    lines.push('');
    if (ctx.lawDocs && ctx.lawDocs.length) {
      lines.push('**法条原文摘录**', '');
      for (const d of ctx.lawDocs.slice(0, 3)) {
        lines.push(`> ${rag.excerpt(d.text, 180)} —— [${d.title}](${d.url})`, '');
      }
    }
    lines.push('> 以上均摘自本站法规库，为一般性参考；具体案件请结合实际或咨询专业律师，完整原文可在[法律咨询](/legal)检索。');
    return lines.join('\n');
  }

  const hits = mergeBySource(ctx.hits);
  if (IDENTITY_RE.test(raw) && !LAW_HINT_RE.test(raw)) {
    const owner = ownerConclusion(hits);
    if (owner) {
      lines.push(`**站内资料显示：站长是${owner.name}**（出处：[${mdText(owner.title)}](${owner.url})）。`, '');
    }
  }
  lines.push(`**在站内找到 ${hits.length} 条相关资料：**`, '');
  for (let i = 0; i < hits.length; i += 1) {
    lines.push(`${i + 1}. ${formatHit(hits[i])}`, '');
  }
  lines.push('> 以上内容均摘自本站已收录的资料，不含站外信息。');
  return lines.join('\n');
}

function chunkText(text, size = 14) {
  const out = [];
  const arr = [...String(text || '')];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size).join(''));
  return out;
}

/** 仅把检索到的站内片段交给模型，作为唯一可用依据 */
function systemWithTools(ctx, runs) {
  const hits = mergeBySource((ctx && ctx.hits) || []);
  const lawAnswer = ctx && ctx.lawAnswer;
  const block = hits
    .map((d, i) => `[${i + 1}] 【${rag.sourceLabel(d.source)}】${d.title}\n出处：${d.url}\n摘录：${rag.excerpt(d.text, 400)}`)
    .join('\n\n');
  const lawBlock = lawAnswer
    ? `\n\n【法规库结论与建议（必须保持先建议后法条）】\n结论：${lawAnswer.headline}\n建议：${(lawAnswer.points || []).join('；')}\n下一步：${(lawAnswer.actions || []).join('；')}\n法条依据：${(lawAnswer.citations || []).join('；')}`
    : '';
  return `${PERSONA}\n\n【本轮站内检索到的资料片段（唯一可用信息来源）】\n${block || '（无命中）'}${lawBlock}\n\n【硬性规则】\n1. 只能复述和整理上述片段中的站内信息，每条要点后标注对应出处链接。\n2. 片段没有覆盖的内容一律不答，只回复「站内没有找到与这个问题相关的资料」。\n3. 禁止使用模型自身知识、常识、外部网站或推算补充。\n4. 法律问题先给结论和建议，再列法条依据。`;
}

/* ------------------------------ 可选大模型 ------------------------------ */

async function* llmStream(system, history, text) {
  const messages = [
    { role: 'system', content: system },
    ...history.slice(-8).map((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: String(m.content || '').slice(0, 800),
    })),
    { role: 'user', content: text },
  ];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  try {
    const resp = await fetch(`${LLM_BASE}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${LLM_KEY}` },
      body: JSON.stringify({ model: LLM_MODEL, messages, stream: true, temperature: 0.2 }),
      signal: controller.signal,
    });
    if (!resp.ok || !resp.body) throw new Error(`模型服务返回 ${resp.status}`);
    const reader = resp.body.getReader();
    const dec = new TextDecoder('utf-8');
    let buf = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') return;
        try {
          const json = JSON.parse(payload);
          const delta = json.choices && json.choices[0] && json.choices[0].delta && json.choices[0].delta.content;
          if (delta) yield delta;
        } catch (err) { /* 跳过心跳行 */ }
      }
    }
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------ 轻量限流 ------------------------------ */

const rate = new Map();
function allow(userId) {
  const now = Date.now();
  const rec = rate.get(userId) || { count: 0, reset: now + 60000 };
  if (now > rec.reset) { rec.count = 0; rec.reset = now + 60000; }
  rec.count += 1;
  rate.set(userId, rec);
  return rec.count <= 30;
}

module.exports = {
  PERSONA,
  TOOL_META,
  MAX_TEXT,
  hasLLM,
  modelName: () => (hasLLM() ? LLM_MODEL : '小雨站内检索'),
  listSessions,
  getSession,
  createSession,
  messagesOf,
  appendMessages,
  deleteSession,
  searchSessions,
  exportMarkdown,
  prepare,
  composeAnswer,
  chunkText,
  systemWithTools,
  llmStream,
  allow,
};
