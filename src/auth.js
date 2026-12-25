'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('./db');

const COOKIE = 'yxsid';
const MAX_AGE = 30 * 24 * 60 * 60; // 30 天
const SECRET_FILE = path.join(db.DATA_DIR, 'secret.key');

function loadSecret() {
  try {
    const saved = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (saved.length >= 32) return saved;
  } catch (err) {
    /* 首次运行 */
  }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_FILE, secret, { mode: 0o600 });
  return secret;
}

const SECRET = loadSecret();

/* ------------------------------------------------------------------ */
/* 密码：scrypt，无第三方依赖                                            */
/* ------------------------------------------------------------------ */

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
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

/* ------------------------------------------------------------------ */
/* 无状态 Session：HMAC 签名 Cookie                                     */
/* ------------------------------------------------------------------ */

function sign(payload) {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const mac = crypto.createHmac('sha256', SECRET).update(data).digest('base64url');
  return `${data}.${mac}`;
}

function unsign(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [data, mac] = token.split('.');
  const expected = crypto.createHmac('sha256', SECRET).update(data).digest('base64url');
  if (!mac || mac.length !== expected.length) return null;
  try {
    if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
    return JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
  } catch (err) {
    return null;
  }
}

function parseCookies(header = '') {
  const out = {};
  String(header)
    .split(';')
    .forEach((part) => {
      const index = part.indexOf('=');
      if (index === -1) return;
      const key = part.slice(0, index).trim();
      const value = part.slice(index + 1).trim();
      if (!key) return;
      try {
        out[key] = decodeURIComponent(value);
      } catch (err) {
        out[key] = value; // 非法编码不应导致整个 Cookie 解析失败
      }
    });
  return out;
}

function sessionMiddleware(req, res, next) {
  const cookies = parseCookies(req.headers.cookie || '');
  const payload = cookies[COOKIE] ? unsign(cookies[COOKIE]) : null;

  const data = payload && typeof payload === 'object' ? payload : {};
  if (!data.csrf) data.csrf = crypto.randomBytes(16).toString('hex');
  if (!Array.isArray(data.flash)) data.flash = [];
  if (!Array.isArray(data.seen)) data.seen = [];
  // 分享链接解锁标记：token -> 过期时间戳，随签名 Cookie 一起保存
  if (!data.unlocked || typeof data.unlocked !== 'object' || Array.isArray(data.unlocked)) data.unlocked = {};
  // 开放日「已登录进站直达圣诞树」的当天首访标记，随签名 Cookie 一起保存
  if (typeof data.xmasDay !== 'string') data.xmasDay = '';

  req.session = data;

  const serialize = () => {
    // 只保留未过期的解锁项，最多 20 条，避免 Cookie 无限膨胀
    const now = Date.now();
    const unlocked = Object.fromEntries(
      Object.entries(req.session.unlocked || {})
        .filter(([, exp]) => Number(exp) > now)
        .slice(-20)
    );
    const payloadOut = {
      uid: req.session.uid || null,
      ver: Number(req.session.ver) || 1,
      csrf: req.session.csrf,
      flash: req.session.flash.slice(0, 8),
      seen: req.session.seen.slice(-120),
      counted: Boolean(req.session.counted),
      unlocked,
      xmasDay: String(req.session.xmasDay || '').slice(0, 16),
      t: Date.now(),
    };
    const token = sign(payloadOut);
    const parts = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${MAX_AGE}`];
    if (req.secure) parts.push('Secure');
    return parts.join('; ');
  };

  const originalWriteHead = res.writeHead;
  let written = false;
  res.writeHead = function writeHeadPatched(...args) {
    if (!written) {
      written = true;
      try {
        res.setHeader('Set-Cookie', serialize());
      } catch (err) {
        /* headers already sent */
      }
    }
    return originalWriteHead.apply(res, args);
  };

  // 便捷方法
  req.flash = (type, message) => {
    req.session.flash.push({ type, message });
  };
  req.login = (user) => {
    req.session.uid = user.id;
    req.session.ver = Number(user.sessionVersion) || 1;
    req.session.csrf = crypto.randomBytes(16).toString('hex');
    req.session.seen = [];
  };
  req.logout = () => {
    req.session.uid = null;
    req.session.csrf = crypto.randomBytes(16).toString('hex');
  };

  next();
}

/* ------------------------------------------------------------------ */
/* 当前用户 / 权限                                                      */
/* ------------------------------------------------------------------ */

const users = () => db.collection('users');

function currentUser(req) {
  if (!req.session || !req.session.uid) return null;
  const user = users().find((item) => item.id === req.session.uid);
  if (!user || user.disabled) return null;
  // 旧 Cookie/旧账号没有版本号时按 1 处理，保持兼容。
  if ((Number(req.session.ver) || 1) !== (Number(user.sessionVersion) || 1)) return null;
  return user;
}

function requireLogin(req, res, next) {
  if (req.user) return next();
  if (isApiRequest(req)) return res.status(401).json({ ok: false, message: '请先登录' });
  const nextUrl = encodeURIComponent(req.originalUrl || '/');
  return res.redirect(`/login?next=${nextUrl}`);
}

function requireAdmin(req, res, next) {
  if (req.user && req.user.role === 'admin') return next();
  if (isApiRequest(req)) {
    return res.status(req.user ? 403 : 401).json({
      ok: false,
      message: req.user ? '没有权限' : '请先登录',
    });
  }
  if (!req.user) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl || '/')}`);
  return res.status(403).render('error', {
    title: '没有权限',
    code: 403,
    message: '这个页面只有站长可以进入。',
  });
}

/* ------------------------------------------------------------------ */
/* CSRF                                                                */
/* ------------------------------------------------------------------ */

function isApiRequest(req) {
  const pathname = String(req.originalUrl || req.url || '').split('?')[0];
  return pathname.startsWith('/api/') || pathname.startsWith('/xiaoyu/api/');
}

function csrfProtection(req, res, next) {
  const method = req.method.toUpperCase();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return next();
  const token = String((req.body && req.body._csrf) || req.get('x-csrf-token') || '');
  const expected = String(req.session.csrf || '');
  let valid = false;
  if (token && expected && token.length === expected.length) {
    valid = crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));
  }
  if (!valid) {
    if (isApiRequest(req)) return res.status(403).json({ ok: false, message: '请求已失效，请刷新后重试' });
    return res.status(403).render('error', {
      title: '请求已失效',
      code: 403,
      message: '页面停留太久或来源不明，请刷新页面后重试。',
    });
  }
  return next();
}

/* ------------------------------------------------------------------ */
/* 登录限流                                                             */
/* ------------------------------------------------------------------ */

const attempts = new Map();
const ipAttempts = new Map();
const registerAttempts = new Map();
const loginKey = (req, username) => JSON.stringify([req.ip || 'unknown', String(username || '').trim()]);

function bumpWindow(map, key, windowMs) {
  const now = Date.now();
  const record = map.get(key) || { count: 0, reset: now + windowMs };
  if (now > record.reset) {
    record.count = 0;
    record.reset = now + windowMs;
  }
  record.count += 1;
  map.set(key, record);
  return record;
}

function loginLimiter(req, res, next) {
  req.loginAttemptKey = loginKey(req, req.body && req.body.username);
  const key = req.loginAttemptKey;
  const record = bumpWindow(attempts, key, 10 * 60 * 1000);
  if (record.count > 12) {
    return res.status(429).render('error', {
      title: '操作太频繁',
      code: 429,
      message: '尝试次数有点多，请 10 分钟后再来。',
    });
  }
  const ipRecord = bumpWindow(ipAttempts, String(req.ip || 'unknown'), 10 * 60 * 1000);
  if (ipRecord.count > 60) {
    return res.status(429).render('error', {
      title: '操作太频繁',
      code: 429,
      message: '这个网络尝试次数有点多，请 10 分钟后再来。',
    });
  }
  return next();
}

function registerLimiter(req, res, next) {
  const record = bumpWindow(registerAttempts, String(req.ip || 'unknown'), 60 * 60 * 1000);
  if (record.count > 5) {
    return res.status(429).render('error', {
      title: '注册太频繁',
      code: 429,
      message: '这个网络一小时内最多注册 5 个账号，请稍后再试。',
    });
  }
  return next();
}

function clearLoginAttempts(req) {
  attempts.delete(req.loginAttemptKey || loginKey(req, req.body && req.body.username));
}

const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, record] of attempts) {
    if (now > record.reset) attempts.delete(key);
  }
  for (const map of [ipAttempts, registerAttempts]) {
    for (const [key, record] of map) {
      if (now > record.reset) map.delete(key);
    }
  }
}, 5 * 60 * 1000);
if (cleanup.unref) cleanup.unref();

module.exports = {
  hashPassword,
  verifyPassword,
  sessionMiddleware,
  currentUser,
  requireLogin,
  requireAdmin,
  csrfProtection,
  loginLimiter,
  registerLimiter,
  clearLoginAttempts,
  isApiRequest,
};
