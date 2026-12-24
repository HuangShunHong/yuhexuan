'use strict';

const express = require('express');
const net = require('net');
const auth = require('../auth');
const travel = require('../travel');
const pdf = require('../pdf');
const { renderMarkdown } = require('../markdown');

const router = express.Router();

const PREFERENCES = ['美食', '自然', '人文', '亲子', '购物', '摄影', '休闲', '夜生活'];

function notFound(res) {
  return res.status(404).render('error', {
    title: '行程不存在',
    code: 404,
    message: '这份行程可能被删除了，回旅行页重新生成一份吧。',
  });
}

function baseUrl(req) {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  return `${proto}://${req.get('host')}`;
}

function clientIp(req) {
  // req.ip 由 Express 的 trust proxy 配置计算，不再直接信任客户端提供的 XFF。
  const raw = String(req.ip || '').replace(/^::ffff:/, '');
  if (!net.isIP(raw) || raw === '::' || raw === '0.0.0.0' || raw.startsWith('127.')) return '';
  return raw;
}

function matchCity(info) {
  const cities = travel.routeData().cities;
  const region = String(info.regionName || info.region || '').replace(/(省|市|自治区|特别行政区|壮族|回族|维吾尔|自治)/g, '');
  const city = String(info.city || '').replace(/(市|地区|自治州)/g, '');
  for (const name of [city, region]) {
    if (!name) continue;
    const direct = Object.keys(cities).find((key) => key === name || name.includes(key) || key.includes(name));
    if (direct) return direct;
  }
  const lat = Number(info.lat || info.latitude);
  const lng = Number(info.lon || info.longitude);
  if (!lat || !lng) return '';
  let best = '';
  let bestDistance = Infinity;
  for (const [name, item] of Object.entries(cities)) {
    const dx = (item.lat - lat) * 111;
    const dy = (item.lng - lng) * 111 * Math.cos((lat * Math.PI) / 180);
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = name;
    }
  }
  return best && Math.sqrt(bestDistance) < 400 ? best : '';
}

let lastFetchError = '';

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'YuhexuanTravel/1.0 (+location-helper)' },
    });
    if (!response.ok) {
      lastFetchError = `HTTP ${response.status}`;
      return null;
    }
    return await response.json();
  } catch (err) {
    lastFetchError = `${err.name || 'Error'}: ${err.message || String(err)}`;
    return null;
  } finally {
    clearTimeout(timer);
  }
}

router.get('/travel', auth.requireLogin, (req, res) => {
  res.render('travel', {
    title: 'AI 旅行规划',
    config: travel.publicConfig(),
    plans: travel.plansOf(req.user.id).slice(0, 12),
    preferences: PREFERENCES,
    cities: Object.entries(travel.routeData().cities)
      .map(([name, info]) => ({ name, lat: info.lat, lng: info.lng }))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')),
  });
});

/* 路线实时预览：返回城市解析、交通方式与途经停留，不生成完整行程 */
router.get('/travel/route-preview', auth.requireLogin, (req, res) => {
  const rawPrefs = Array.isArray(req.query.preferences)
    ? req.query.preferences
    : req.query.preferences
      ? [req.query.preferences]
      : [];
  const route = travel.planRoute({
    origin: String(req.query.origin || '').trim().slice(0, 60),
    destination: String(req.query.destination || '').trim().slice(0, 60),
    days: Number(req.query.days) || 3,
    travelers: Number(req.query.travelers) || 1,
    budget: String(req.query.budget || '').trim().slice(0, 40),
    transport: String(req.query.transport || '智能'),
    stopover: String(req.query.stopover || 'true') !== 'false',
    preferences: rawPrefs.map((item) => String(item).slice(0, 20)).slice(0, 8),
  });
  res.json({ ok: true, route });
});

/**
 * HTTP 站点无法使用浏览器定位时的回退：由服务端按 IP 推测城市。
 * 优先 ip-api.com，失败后改用 ipwho.is；结果只作为出发地建议，用户可手动改。
 */
router.get('/travel/locate', auth.requireLogin, async (req, res) => {
  const ip = clientIp(req);
  const query = ip || '';
  const firstUrl = `https://ipwho.is/${query}?lang=zh-CN`;
  let info = await fetchJson(firstUrl);
  let source = 'ipwho.is';
  if (!info || info.success === false) {
    const fallback = await fetchJson(
      `http://ip-api.com/json/${query}?lang=zh-CN&fields=status,regionName,city,lat,lon`
    );
    if (fallback && fallback.status === 'success') info = fallback;
    source = 'ip-api.com';
  }
  const city = info && info.success !== false && info.status !== 'fail' ? matchCity(info) : '';
  if (!city) {
    return res.json({
      ok: false,
      message: '没识别出城市，请手动选择或输入出发地。',
      source,
    });
  }
  return res.json({
    ok: true,
    city,
    region: String((info && (info.regionName || info.region)) || ''),
    source,
    ipBased: true,
    message: `按网络 IP 推测你在 ${city} 附近，可手动修改。`,
  });
});

const GENERATE_LIMIT = 5;
const GENERATE_WINDOW = 10 * 60 * 1000;
const generateAttempts = new Map();
const generateCleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, record] of generateAttempts) {
    if (now > record.reset && record.active === 0) generateAttempts.delete(key);
  }
}, 5 * 60 * 1000);
if (generateCleanup.unref) generateCleanup.unref();

router.post('/travel/generate', auth.requireLogin, async (req, res) => {
  const destination = String(req.body.destination || '').trim().slice(0, 60);
  if (!destination) {
    req.flash('error', '先填写目的地吧。');
    return res.redirect('/travel');
  }

  const userId = req.user.id;
  const now = Date.now();
  const record = generateAttempts.get(userId) || { count: 0, reset: now + GENERATE_WINDOW, active: 0 };
  if (now > record.reset) {
    record.count = 0;
    record.reset = now + GENERATE_WINDOW;
  }
  if (record.active >= 1) {
    return res.status(429).render('error', {
      title: '正在生成', code: 429, message: '你已有一份行程正在生成，请等待完成后再试。',
    });
  }
  if (record.count >= GENERATE_LIMIT) {
    return res.status(429).render('error', {
      title: '操作太频繁', code: 429, message: '每 10 分钟最多生成 5 份行程，请稍后再试。',
    });
  }
  record.count += 1;
  record.active += 1;
  generateAttempts.set(userId, record);

  const origin = String(req.body.origin || '').trim().slice(0, 60);
  const transport = ['智能', '高铁', '飞机', '自驾'].includes(req.body.transport) ? req.body.transport : '智能';
  const stopover = String(req.body.stopover || 'true') !== 'false';
  const days = Math.min(30, Math.max(1, parseInt(req.body.days, 10) || 3));
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body.startDate || ''))
    ? String(req.body.startDate)
    : '';
  const travelers = Math.min(20, Math.max(1, parseInt(req.body.travelers, 10) || 1));
  const budget = String(req.body.budget || '').trim().slice(0, 40);
  const pace = ['轻松', '适中', '紧凑'].includes(req.body.pace) ? req.body.pace : '适中';
  const rawPrefs = Array.isArray(req.body.preferences)
    ? req.body.preferences
    : req.body.preferences
      ? [req.body.preferences]
      : [];
  const preferences = rawPrefs.map((item) => String(item).slice(0, 20)).slice(0, 8);
  const notes = String(req.body.notes || '').trim().slice(0, 200);

  try {
    const result = await travel.generate({
      origin,
      transport,
      stopover,
      destination,
      days,
      startDate,
      travelers,
      budget,
      preferences,
      pace,
      notes,
    });

    const plan = travel.savePlan({
      userId: req.user.id,
      userName: req.user.displayName || req.user.username,
      origin,
      transport,
      stopover,
      route: result.route,
      destination,
      days,
      startDate,
      travelers,
      budget,
      preferences,
      pace,
      notes,
      plan: result.plan,
      provider: result.provider,
      model: result.model,
      usedSearch: result.usedSearch,
    });

    if (result.warning) req.flash('error', result.warning);
    return res.redirect('/travel/' + plan.id);
  } catch (err) {
    req.flash('error', '生成失败：' + (err.message || String(err)));
    return res.redirect('/travel');
  } finally {
    record.active = Math.max(0, record.active - 1);
  }
});

/* 景点行程规划：读取 Kaggle 导入数据集，纯前端本地规划 */
router.get('/travel/planner', auth.requireLogin, (req, res) => {
  res.render('travel-planner', { title: '行程规划 · 景点数据版' });
});

router.get('/travel/map', auth.requireLogin, (req, res) => {
  res.render('travel-map', { title: '旅行地图' });
});

router.get('/travel/areas', auth.requireLogin, (req, res) => {
  res.render('travel-areas', { title: '行政区划' });
});

router.get('/travel/:id', auth.requireLogin, (req, res) => {
  const plan = travel.getPlan(req.params.id);
  if (!plan) return notFound(res);
  if (plan.userId !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).render('error', {
      title: '没有权限',
      code: 403,
      message: '这份行程属于别人。',
    });
  }

  const { html } = renderMarkdown(travel.decoratePlanWithImages(plan));
  res.render('travel-plan', { title: `${plan.destination} · ${plan.days} 天行程`, plan, html });
});

router.get('/travel/:id/ics', auth.requireLogin, (req, res) => {
  const plan = travel.getPlan(req.params.id);
  if (!plan) return notFound(res);
  if (plan.userId !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).send('forbidden');
  }
  const ics = travel.generateIcs(plan.plan, plan.startDate, plan.destination);
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="travel-${plan.id}.ics"`);
  res.send(ics);
});

function sendPdf(res, plan) {
  const buffer = pdf.generateTravelPdf({ ...plan, plan: travel.decoratePlanWithImages(plan) });
  const safeName = String(plan.destination || '行程').replace(/[\\/:*?"<>|]/g, '').slice(0, 20);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Length', buffer.length);
  res.setHeader('Content-Disposition',
    `attachment; filename="travel.pdf"; filename*=UTF-8''${encodeURIComponent(`${safeName}-${plan.days}天行程.pdf`)}`);
  res.send(buffer);
}

router.get('/travel/:id/pdf', auth.requireLogin, (req, res) => {
  const plan = travel.getPlan(req.params.id);
  if (!plan) return notFound(res);
  if (plan.userId !== req.user.id && req.user.role !== 'admin') return res.status(403).send('forbidden');
  try {
    return sendPdf(res, plan);
  } catch (err) {
    return res.status(500).send('PDF 生成失败：' + (err.message || String(err)));
  }
});

/* ------------------------- 分享二维码（访问密码保护） ------------------------- */

const SHARE_TTL = 12 * 60 * 60 * 1000; // 解锁后 12 小时内本设备免重复输入
const unlockAttempts = new Map();

function unlockRateLimited(req, token) {
  const key = `${token}|${req.ip || 'unknown'}`;
  const now = Date.now();
  for (const [k, v] of unlockAttempts) if (now > v.reset) unlockAttempts.delete(k);
  const record = unlockAttempts.get(key) || { count: 0, reset: now + 10 * 60 * 1000 };
  if (now > record.reset) {
    record.count = 0;
    record.reset = now + 10 * 60 * 1000;
  }
  record.count += 1;
  unlockAttempts.set(key, record);
  return record.count > 8;
}

function shareUnlocked(req, token) {
  const map = req.session.unlocked || {};
  return Number(map[token]) > Date.now();
}

/** 所有分享路由统一经过：解析令牌、判断是否已解锁 */
function shareGuard(req, res, next) {
  const token = String(req.params.token || '');
  const plan = travel.getPlanByShareToken(token);
  if (!plan) return notFound(res);
  req.sharePlan = plan;
  req.shareToken = token;
  req.shareAllowed = Boolean(plan.sharePassword) && shareUnlocked(req, token);
  return next();
}

/** 未解锁时只渲染密码门，行程内容、目的地、路线一律不下发 */
function renderShareGate(req, res, error, status) {
  const plan = req.sharePlan;
  return res.status(status || 200).render('travel-share', {
    title: '行程已加密',
    locked: true,
    needsSetup: !plan.sharePassword,
    hint: plan.shareHint || '',
    sharer: plan.userName || '站长',
    token: req.shareToken,
    error: error || '',
    plan: { shareToken: req.shareToken },
    html: '',
  });
}

router.post('/travel/:id/share', auth.requireLogin, (req, res) => {
  const plan = travel.getPlan(req.params.id);
  if (!plan) return res.status(404).json({ ok: false, message: '行程不存在' });
  if (plan.userId !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ ok: false, message: '没有权限' });
  }
  const password = String(req.body.password || '').trim();
  if (password.length < 4 || password.length > 32) {
    return res.status(400).json({ ok: false, message: '访问密码需 4–32 个字符' });
  }
  const hint = String(req.body.hint || '').trim().slice(0, 40);
  const token = travel.createShare(plan.id, password, hint);
  if (!token) return res.status(500).json({ ok: false, message: '生成分享链接失败' });
  const path = `/travel/share/${token}`;
  return res.json({ ok: true, token, path, url: baseUrl(req) + path, hint });
});

router.post('/travel/:id/share/revoke', auth.requireLogin, (req, res) => {
  const plan = travel.getPlan(req.params.id);
  if (!plan) return res.status(404).json({ ok: false, message: '行程不存在' });
  if (plan.userId !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ ok: false, message: '没有权限' });
  }
  if (!travel.revokeShare(plan.id)) {
    return res.status(500).json({ ok: false, message: '停用失败' });
  }
  return res.json({ ok: true });
});

router.post('/travel/share/:token/unlock', shareGuard, (req, res) => {
  if (unlockRateLimited(req, req.shareToken)) {
    return renderShareGate(req, res, '尝试次数过多，请 10 分钟后再试。', 429);
  }
  if (!req.sharePlan.sharePassword) {
    return renderShareGate(req, res, '这条链接尚未设置访问密码，请让分享者重新生成二维码。', 403);
  }
  const password = String(req.body.password || '');
  if (!travel.verifySharePassword(password, req.sharePlan.sharePassword)) {
    return renderShareGate(req, res, '密码不对，请再试一次。', 401);
  }
  req.session.unlocked = req.session.unlocked || {};
  req.session.unlocked[req.shareToken] = Date.now() + SHARE_TTL;
  unlockAttempts.delete(`${req.shareToken}|${req.ip || 'unknown'}`);
  return res.redirect(`/travel/share/${encodeURIComponent(req.shareToken)}`);
});

router.post('/travel/share/:token/lock', shareGuard, (req, res) => {
  if (req.session.unlocked) delete req.session.unlocked[req.shareToken];
  return res.redirect(`/travel/share/${encodeURIComponent(req.shareToken)}`);
});

router.get('/travel/share/:token', shareGuard, (req, res) => {
  if (!req.shareAllowed) return renderShareGate(req, res, '', 200);
  const plan = req.sharePlan;
  const { html } = renderMarkdown(travel.decoratePlanWithImages(plan));
  return res.render('travel-share', {
    title: `${plan.origin || '出发'} → ${plan.destination} · ${plan.days} 天行程`,
    locked: false,
    token: req.shareToken,
    plan,
    html,
  });
});

router.get('/travel/share/:token/pdf', shareGuard, (req, res) => {
  if (!req.shareAllowed) return res.redirect(`/travel/share/${encodeURIComponent(req.shareToken)}`);
  try {
    return sendPdf(res, req.sharePlan);
  } catch (err) {
    return res.status(500).send('PDF 生成失败：' + (err.message || String(err)));
  }
});

router.get('/travel/share/:token/ics', shareGuard, (req, res) => {
  if (!req.shareAllowed) return res.redirect(`/travel/share/${encodeURIComponent(req.shareToken)}`);
  const plan = req.sharePlan;
  const ics = travel.generateIcs(plan.plan, plan.startDate, plan.destination);
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="travel-share.ics"');
  return res.send(ics);
});

router.post('/travel/:id/delete', auth.requireLogin, (req, res) => {
  const plan = travel.getPlan(req.params.id);
  if (!plan) return notFound(res);
  if (plan.userId !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).send('forbidden');
  }
  travel.deletePlan(plan.id);
  req.flash('success', '行程已删除。');
  res.redirect('/travel');
});

/* ------------------------------- 管理员设置 ------------------------------- */

router.get('/admin/travel', auth.requireAdmin, (req, res) => {
  res.render('admin/travel', {
    title: '旅行设置',
    config: travel.publicConfig(),
    presets: travel.PRESETS,
    nav: 'travel',
  });
});

router.post('/admin/travel', auth.requireAdmin, (req, res) => {
  const provider = travel.PRESETS[req.body.provider] ? req.body.provider : 'custom';
  const preset = travel.PRESETS[provider];

  const patch = {
    provider,
    baseUrl: String(req.body.baseUrl || '').trim() || preset.baseUrl,
    model: String(req.body.model || '').trim() || preset.model,
    enabled: Boolean(req.body.enabled),
  };
  if (req.body.apiKey) patch.apiKey = String(req.body.apiKey).trim().slice(0, 240);
  if (req.body.serpApiKey) patch.serpApiKey = String(req.body.serpApiKey).trim().slice(0, 240);
  if (req.body.clearKey === '1') patch.apiKey = '';

  travel.saveConfig(patch);
  req.flash('success', '旅行设置已保存。');
  res.redirect('/admin/travel');
});

router.post('/admin/travel/test', auth.requireAdmin, async (req, res) => {
  try {
    const message = await travel.testConnection();
    req.flash('success', '模型连接成功：' + message);
  } catch (err) {
    travel.saveConfig({
      lastTestAt: new Date().toISOString(),
      lastTestOk: false,
      lastTestMessage: err.message || String(err),
    });
    req.flash('error', '连接失败：' + (err.message || String(err)));
  }
  res.redirect('/admin/travel');
});

module.exports = router;
