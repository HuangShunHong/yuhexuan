'use strict';

/**
 * 软考成绩公告监控
 * - 定时抓取 www.ruankao.org.cn
 * - 识别「2026 年下半年 … 成绩 …」公告
 * - 命中后写入站点状态、在页面/首页提示，并通过 QQ 邮箱发信
 * - 数据保存在 data/monitor.json
 */

const db = require('./db');
const nodemailer = require('nodemailer');

const DB_NAME = 'monitor';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const DEFAULT_STATE = {
  enabled: true,
  url: 'https://www.ruankao.org.cn/',
  intervalMinutes: 5,
  lastCheckAt: null,
  lastCheckOk: null,
  lastMessage: '还没有开始检测',
  lastError: '',
  detected: false,
  detectedAt: null,
  detectedTitle: '',
  notifiedAt: null,
  lastEmailAttemptAt: null,
  lastEmailError: '',
  email: {
    host: 'smtp.qq.com',
    port: 465,
    secure: true,
    user: '3579542699@qq.com',
    to: '3080562453@qq.com',
    pass: '',
    verified: false,
  },
  history: [],
};

let timer = null;
let running = false;

const clone = (value) => JSON.parse(JSON.stringify(value));

function get() {
  let state = db.object(DB_NAME, null);
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    state = clone(DEFAULT_STATE);
    db.put(DB_NAME, state);
    return state;
  }
  for (const key of Object.keys(DEFAULT_STATE)) {
    if (state[key] === undefined) state[key] = clone(DEFAULT_STATE[key]);
  }
  state.email = { ...DEFAULT_STATE.email, ...(state.email || {}) };
  if (!Array.isArray(state.history)) state.history = [];
  return state;
}

function save() {
  db.touch(DB_NAME);
}

function summary() {
  const state = get();
  return {
    enabled: Boolean(state.enabled),
    detected: Boolean(state.detected),
    detectedAt: state.detectedAt,
    detectedTitle: state.detectedTitle,
    lastCheckAt: state.lastCheckAt,
    lastCheckOk: state.lastCheckOk,
    lastMessage: state.lastMessage,
    intervalMinutes: state.intervalMinutes,
  };
}

function publicState() {
  const state = get();
  return {
    ...summary(),
    url: state.url,
    lastError: state.lastError,
    notifiedAt: state.notifiedAt,
    lastEmailError: state.lastEmailError,
    checking: Boolean(state.checking),
    email: {
      host: state.email.host,
      port: state.email.port,
      secure: state.email.secure,
      user: state.email.user,
      to: state.email.to,
      configured: Boolean(state.email.pass),
      verified: Boolean(state.email.verified),
    },
    history: (state.history || []).slice(0, 20),
  };
}

/* ------------------------------------------------------------------ */
/* 采集与识别                                                          */
/* ------------------------------------------------------------------ */

const clean = (html) =>
  String(html)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();

const PERIOD_RE = /2026\s*年?\s*下半年/;

function detect(html) {
  const anchors = [...html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)]
    .map((match) => clean(match[1]))
    .filter((text) => text.length > 3 && text.length < 160);

  const hitAnchor = anchors.find((text) => PERIOD_RE.test(text) && /(成绩|查分|查询)/.test(text));
  const periodCount = anchors.filter((text) => PERIOD_RE.test(text)).length;

  const body = clean(
    html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
  );
  // 只认「2026 年下半年 + 计算机… + 成绩…通知」这种紧邻的公告句，
  // 避免把「2026 年上半年成绩查询通知」或批次安排通告误判成命中。
  const bodyHit = /2026\s*年?\s*下半年\s*计算机[^。；;]{0,26}?成绩(?:查询)?(?:通知|公告)/.test(body);

  return {
    detected: Boolean(hitAnchor || bodyHit),
    title: hitAnchor || (bodyHit ? '2026 年下半年软考成绩公告' : ''),
    periodCount,
  };
}

function pushHistory(entry) {
  const state = get();
  state.history.unshift(entry);
  if (state.history.length > 50) state.history.length = 50;
}

/* ------------------------------------------------------------------ */
/* 邮件                                                                */
/* ------------------------------------------------------------------ */

function buildTransport() {
  const email = get().email;
  if (!email.user || !email.pass) throw new Error('还没有配置 QQ 邮箱授权码');
  return nodemailer.createTransport({
    host: email.host || 'smtp.qq.com',
    port: Number(email.port) || 465,
    secure: email.secure !== false,
    auth: { user: email.user, pass: email.pass },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 25000,
  });
}

async function sendMail(subject, text) {
  const email = get().email;
  if (!email.pass) throw new Error('还没有配置 QQ 邮箱授权码（QQ邮箱 → 设置 → 账户 → 开启 SMTP → 生成授权码）');
  const info = await buildTransport().sendMail({
    from: `"雨弦轻站" <${email.user}>`,
    to: email.to,
    subject,
    text,
    textEncoding: 'base64',
  });
  return info;
}

async function notify(state, title) {
  const email = state.email;
  const now = Date.now();
  const last = state.lastEmailAttemptAt ? new Date(state.lastEmailAttemptAt).getTime() : 0;
  if (state.notifiedAt) return;
  if (last && now - last < 10 * 60 * 1000) return;

  state.lastEmailAttemptAt = new Date().toISOString();

  if (!email.pass) {
    state.lastEmailError = '还没有配置 QQ 邮箱授权码';
    save();
    return;
  }

  try {
    await sendMail(
      '2026 年下半年软考成绩公告已发布，速查！',
      [
        '【雨弦轻站 · 软考监控】',
        '',
        '监控检测到 2026 年下半年软考成绩公告已发布。',
        `公告标题：${title || '2026 年下半年成绩公告'}`,
        '官网地址：https://www.ruankao.org.cn/',
        '',
        `检测时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`,
      ].join('\n')
    );
    state.notifiedAt = new Date().toISOString();
    state.lastEmailError = '';
    state.email.verified = true;
  } catch (err) {
    state.lastEmailError = err.message || String(err);
    state.email.verified = false;
  }
  save();
}

/* ------------------------------------------------------------------ */
/* 检测                                                                */
/* ------------------------------------------------------------------ */

async function checkNow(reason = 'auto') {
  if (running) return { skipped: true, message: '正在检测中，请稍候' };
  running = true;
  const state = get();
  state.checking = true;
  save();
  const started = Date.now();

  try {
    const res = await fetch(state.url, {
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml' },
      redirect: 'follow',
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`官网返回 HTTP ${res.status}`);
    const html = await res.text();
    const hit = detect(html);

    state.lastCheckAt = new Date().toISOString();
    state.lastCheckOk = true;
    state.lastError = '';

    if (hit.detected) {
      state.lastMessage = `已发现公告：${hit.title || '2026 年下半年成绩公告'}`;
      if (!state.detected) {
        state.detected = true;
        state.detectedAt = state.lastCheckAt;
        state.detectedTitle = hit.title || '2026 年下半年软考成绩公告';
      }
      await notify(state, hit.title);
    } else {
      state.lastMessage = `暂未发现 2026 年下半年成绩公告（官网现有 2026 年下半年通告 ${hit.periodCount} 条）`;
    }

    pushHistory({
      at: state.lastCheckAt,
      ok: true,
      detected: hit.detected,
      message: state.lastMessage,
      ms: Date.now() - started,
      reason,
    });
  } catch (err) {
    state.lastCheckAt = new Date().toISOString();
    state.lastCheckOk = false;
    state.lastError = err.message || String(err);
    state.lastMessage = `访问官网失败：${state.lastError}`;
    pushHistory({
      at: state.lastCheckAt,
      ok: false,
      detected: false,
      message: state.lastMessage,
      ms: Date.now() - started,
      reason,
    });
  } finally {
    state.checking = false;
    running = false;
    save();
  }

  return { skipped: false, message: get().lastMessage };
}

/* ------------------------------------------------------------------ */
/* 定时器                                                              */
/* ------------------------------------------------------------------ */

function stop() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

function start() {
  stop();
  const state = get();
  if (!state.enabled) return;
  const minutes = Math.max(1, Number(state.intervalMinutes) || 5);
  timer = setInterval(() => {
    checkNow('auto').catch((err) => console.error('[monitor]', err.message));
  }, minutes * 60 * 1000);
  if (timer.unref) timer.unref();

  setTimeout(() => {
    checkNow('boot').catch((err) => console.error('[monitor]', err.message));
  }, 5000).unref?.();
}

function restart() {
  start();
}

function setEnabled(enabled) {
  const state = get();
  state.enabled = Boolean(enabled);
  save();
  restart();
  return state.enabled;
}

function rearm() {
  const state = get();
  state.detected = false;
  state.detectedAt = null;
  state.detectedTitle = '';
  state.notifiedAt = null;
  state.lastEmailAttemptAt = null;
  state.lastEmailError = '';
  save();
}

function updateEmail(patch) {
  const state = get();
  const email = state.email;
  if (patch.host) email.host = String(patch.host).trim().slice(0, 80);
  if (patch.port) email.port = Number(patch.port) || 465;
  email.secure = patch.secure !== false;
  if (patch.user) email.user = String(patch.user).trim().slice(0, 120);
  if (patch.to) email.to = String(patch.to).trim().slice(0, 120);
  if (patch.pass) {
    email.pass = String(patch.pass).trim().slice(0, 120);
    email.verified = false;
  }
  save();
  return email;
}

function markEmail(ok, error) {
  const state = get();
  state.email.verified = Boolean(ok);
  state.lastEmailError = ok ? '' : error || '邮件发送失败';
  save();
}

function updateInterval(minutes) {
  const state = get();
  state.intervalMinutes = Math.min(120, Math.max(1, Number(minutes) || 5));
  save();
  restart();
}

module.exports = {
  summary,
  publicState,
  checkNow,
  start,
  stop,
  restart,
  setEnabled,
  rearm,
  updateEmail,
  updateInterval,
  markEmail,
  sendMail,
  __detect: detect,
};
