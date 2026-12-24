'use strict';

/** 时光信箱的全部阈值集中在此，路由与模型只从这里读取，不在多处硬编码。 */
const CAPSULE_RULES = {
  MIN_PRIVATE_DAYS: 1,       // 私密胶囊最短封存 1 天
  MIN_PUBLIC_DAYS: 7,        // 公开信需留审核时间，最短封存 7 天
  MAX_YEARS: 10,             // 两种信最长均可封存 10 年
  MAX_SEALED_PRIVATE: 5,     // 每个用户同时最多 5 封未拆封的私密胶囊
  MAX_TITLE: 40,             // 标题最多 40 字
  MIN_CONTENT: 2,            // 正文至少 2 字
  MAX_PRIVATE_CONTENT: 5000, // 私密正文最多 5000 字
  MAX_PUBLIC_CONTENT: 3000,  // 公开正文最多 3000 字
  PUBLIC_IP_DAY_LIMIT: 3,    // 同一 IP 24 小时最多投 3 封公开信
  PUBLIC_IP_DAY_MS: 24 * 60 * 60 * 1000,
  IP_HOUR_LIMIT: 10,         // 同一 IP 1 小时最多提交 10 封（私密+公开合计）
  IP_HOUR_MS: 60 * 60 * 1000,
};

const DAY_MS = 24 * 60 * 60 * 1000;
const YEAR_MS = 365 * DAY_MS;

// 时间窗口计数（内存 Map，参考 src/auth.js 的 loginLimiter）
const publicWindows = new Map();
const totalWindows = new Map();

function bumpWindow(map, key, windowMs, now) {
  const record = map.get(key) || { count: 0, reset: now + windowMs };
  if (now > record.reset) {
    record.count = 0;
    record.reset = now + windowMs;
  }
  return record;
}

/** 提交成功后登记一次限流计数（由路由在落库后调用，避免校验失败也占额度） */
function recordSubmission({ ip, scope, now = Date.now() }) {
  const ipKey = String(ip || 'unknown');
  const total = bumpWindow(totalWindows, ipKey, CAPSULE_RULES.IP_HOUR_MS, now);
  total.count += 1;
  totalWindows.set(ipKey, total);
  if (scope === 'public') {
    const pub = bumpWindow(publicWindows, ipKey, CAPSULE_RULES.PUBLIC_IP_DAY_MS, now);
    pub.count += 1;
    publicWindows.set(ipKey, pub);
  }
}

const cleanup = setInterval(() => {
  const now = Date.now();
  for (const map of [publicWindows, totalWindows]) {
    for (const [key, record] of map) {
      if (now > record.reset) map.delete(key);
    }
  }
}, 10 * 60 * 1000);
if (cleanup.unref) cleanup.unref();

/** 把日期输入（YYYY-MM-DD 或 ISO 字符串）解析为毫秒时间戳，非法返回 NaN */
function parseOpenAt(raw) {
  const s = String(raw || '').trim();
  if (!s) return NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return NaN;
    return dt.getTime();
  }
  return new Date(s).getTime();
}

/**
 * 统一校验写信输入。
 * @returns {{ ok: true, value: object } | { ok: false, message: string }}
 */
function validateCapsuleInput({ scope, title, content, openAt, userId = null, ip = '', now = Date.now() }) {
  if (scope !== 'private' && scope !== 'public') {
    return { ok: false, message: '请选择写信方式。' };
  }
  if (scope === 'private' && !userId) {
    return { ok: false, message: '请先登录再写给未来的自己。' };
  }

  const cleanTitle = String(title || '').trim();
  const cleanContent = String(content || '').trim();
  if (cleanTitle.length > CAPSULE_RULES.MAX_TITLE) {
    return { ok: false, message: `标题最多 ${CAPSULE_RULES.MAX_TITLE} 字。` };
  }
  const maxContent = scope === 'private'
    ? CAPSULE_RULES.MAX_PRIVATE_CONTENT
    : CAPSULE_RULES.MAX_PUBLIC_CONTENT;
  if (cleanContent.length < CAPSULE_RULES.MIN_CONTENT) {
    return { ok: false, message: `正文至少 ${CAPSULE_RULES.MIN_CONTENT} 字。` };
  }
  if (cleanContent.length > maxContent) {
    return { ok: false, message: `正文最多 ${maxContent} 字。` };
  }

  const ts = parseOpenAt(openAt);
  if (!Number.isFinite(ts)) {
    return { ok: false, message: '请填写有效的解封日期。' };
  }
  const minDays = scope === 'private' ? CAPSULE_RULES.MIN_PRIVATE_DAYS : CAPSULE_RULES.MIN_PUBLIC_DAYS;
  const minTs = now + minDays * DAY_MS;
  const maxTs = now + CAPSULE_RULES.MAX_YEARS * YEAR_MS;
  if (ts < minTs) {
    return {
      ok: false,
      message: scope === 'private' ? '至少封存一天' : `公开信至少封存 ${minDays} 天`,
    };
  }
  if (ts > maxTs) {
    return { ok: false, message: '最多封十年' };
  }

  const ipKey = String(ip || 'unknown');
  const totalRecord = totalWindows.get(ipKey);
  if (totalRecord && now <= totalRecord.reset && totalRecord.count >= CAPSULE_RULES.IP_HOUR_LIMIT) {
    return { ok: false, message: '这个网络提交太频繁了，请一小时后再试。' };
  }
  if (scope === 'public') {
    const pubRecord = publicWindows.get(ipKey);
    if (pubRecord && now <= pubRecord.reset && pubRecord.count >= CAPSULE_RULES.PUBLIC_IP_DAY_LIMIT) {
      return { ok: false, message: '同一个网络 24 小时内最多投 3 封公开信，明天再来吧。' };
    }
  }

  if (scope === 'private') {
    const db = require('./db');
    const sealed = db.collection('capsules').filter((item) =>
      item.scope === 'private' &&
      item.ownerId === userId &&
      (item.status === 'sealed' || item.status === 'pending')
    ).length;
    if (sealed >= CAPSULE_RULES.MAX_SEALED_PRIVATE) {
      return { ok: false, message: '先拆一封再写新的' };
    }
  }

  return {
    ok: true,
    value: {
      scope,
      title: cleanTitle,
      content: cleanContent,
      openAt: new Date(ts).toISOString(),
      minDays,
    },
  };
}

module.exports = {
  CAPSULE_RULES,
  validateCapsuleInput,
  recordSubmission,
  parseOpenAt,
};
