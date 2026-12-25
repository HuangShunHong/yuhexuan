'use strict';

const path = require('path');
const fs = require('fs');
const express = require('express');

const db = require('./db');
const auth = require('./auth');
const models = require('./models');
const utils = require('./utils');
const monitor = require('./monitor');
const { isChristmasDay } = require('./christmas');

const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const UPLOAD_DIR = path.join(PUBLIC_DIR, 'uploads');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(db.DATA_DIR, { recursive: true });

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(ROOT, 'views'));
// 默认不信任代理头；确认前面恰好有一层可信反向代理时才显式开启。
app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : false);
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  const cameraPolicy = req.path === '/christmas' && isChristmasDay() ? 'camera=(self)' : 'camera=()';
  res.setHeader(
    'Permissions-Policy',
    `${cameraPolicy}, microphone=(), geolocation=(self), interest-cohort=()`
  );
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline'; " +
      "script-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; " +
      "frame-ancestors 'self'; frame-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'"
  );
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  if (req.secure || proto === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  // 登录态相关页面与接口不进入浏览器/中间缓存
  if (/^\/(admin|ledger|notifications|profile|travel|xiaoyu|christmas|capsule|api|login|register|setup)(\/|$)/.test(req.path)) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
});

app.use(
  express.static(PUBLIC_DIR, {
    maxAge: '7d',
    index: false,
    setHeaders(res, filePath) {
      if (filePath.includes('uploads')) res.setHeader('Cache-Control', 'public, max-age=86400');
      // 浏览器对 XSL 样式表的内容类型要求严格，显式指定最稳
      if (filePath.endsWith('.xsl')) res.setHeader('Content-Type', 'text/xsl; charset=utf-8');
    },
  })
);

app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(express.json({ limit: '16mb' }));

// 解析错误统一返回 JSON，避免 API 客户端收到 HTML。
app.use((err, req, res, next) => {
  if (!auth.isApiRequest(req)) return next(err);
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ ok: false, message: 'JSON 格式不正确' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ ok: false, message: '请求体过大' });
  }
  return next(err);
});

app.use(auth.sessionMiddleware);

app.use((req, res, next) => {
  req.user = auth.currentUser(req);

  // 按会话计一次访问
  if (!req.session.counted) {
    req.session.counted = true;
    const settings = models.getSettings();
    settings.stats.visits = Number(settings.stats.visits || 0) + 1;
    db.touch('settings');
  }
  next();
});

// 第一次使用：引导创建管理员
app.use((req, res, next) => {
  const hasUser = db.collection('users').length > 0;
  if (hasUser) return next();
  if (req.path.startsWith('/setup')) return next();
  if (/^\/(css|js|img|uploads|favicon)/.test(req.path)) return next();
  return res.redirect('/setup');
});

app.use((req, res, next) => {
  const site = models.getSettings();
  const flash = req.session.flash.splice(0, req.session.flash.length);

  res.locals.site = site;
  res.locals.siteUrl = (process.env.SITE_URL || 'https://yuhexuan.cn').replace(/\/+$/, '');
  res.locals.user = req.user;
  res.locals.monitor = monitor.summary();
  res.locals.christmasOpen = isChristmasDay();
  res.locals.unread = req.user ? models.unreadNotifications(req.user.id) : 0;
  res.locals.csrf = req.session.csrf;
  res.locals.flash = flash;
  res.locals.path = req.path;
  res.locals.query = req.query;
  res.locals.year = new Date().getFullYear();
  res.locals.currentUrl = req.originalUrl;
  res.locals.h = {
    fmtDate: utils.fmtDate,
    fmtDateTime: utils.fmtDateTime,
    fmtMonth: utils.fmtMonth,
    timeAgo: utils.timeAgo,
    money: utils.money,
    num: utils.num,
    readingTime: utils.readingTime,
    excerpt: utils.excerpt,
    plainText: utils.plainText,
  };
  next();
});

// 智能小雨的 API 先判登录再判 CSRF，保证游客收到的是 401 JSON 而不是 403 页面
app.use('/xiaoyu/api', (req, res, next) => {
  if (req.path === '/meta') return next();
  if (!req.user) return res.status(401).json({ ok: false, error: '登录后才能使用智能小雨' });
  return next();
});

app.use(auth.csrfProtection);

app.use('/', require('./routes/public'));
app.use('/', require('./routes/capsule'));
app.use('/', require('./routes/legal'));
app.use('/', require('./routes/auth'));
app.use('/', require('./routes/monitor'));
app.use('/', require('./routes/notifications'));
app.use('/', require('./routes/travel'));
app.use('/', require('./routes/xiaoyu'));
app.use('/', require('./routes/christmas'));
app.use('/', require('./routes/watermark'));
app.use('/admin', require('./routes/admin'));
app.use('/ledger', require('./routes/ledger'));
app.use('/api', require('./routes/api'));

app.use((req, res) => {
  if (auth.isApiRequest(req)) {
    return res.status(404).json({ ok: false, message: '接口不存在' });
  }
  return res.status(404).render('error', {
    title: '页面走丢了',
    code: 404,
    message: '这条小路上没有灯，要不回首页看看？',
  });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[error]', err && err.stack ? err.stack : err);
  if (auth.isApiRequest(req)) {
    return res.status(500).json({ ok: false, message: '服务器开小差了' });
  }
  return res.status(500).render('error', {
    title: '服务器开小差了',
    code: 500,
    message: '稍等一会儿再刷新试试。',
  });
});

module.exports = app;

