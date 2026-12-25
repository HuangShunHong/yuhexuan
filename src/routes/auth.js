'use strict';

const express = require('express');
const db = require('../db');
const models = require('../models');
const auth = require('../auth');
const seed = require('../seed');
const { isChristmasDay } = require('../christmas');

const router = express.Router();

const loginHome = () => (isChristmasDay() ? '/christmas' : '/');

const USERNAME_RE = /^[a-zA-Z0-9_\u4e00-\u9fa5]{2,20}$/;

function safeNext(value) {
  const next = String(value || '');
  let decoded = next;
  try {
    decoded = decodeURIComponent(next);
  } catch (err) {
    return '/';
  }
  // 禁止协议相对地址、反斜杠、控制字符，以及编码后的斜杠/反斜杠绕过
  if (!decoded.startsWith('/') || decoded.startsWith('//')) return '/';
  if (/[\\\x00-\x1f\x7f]/.test(decoded)) return '/';
  if (/%5c|%2f|%00|%0d|%0a/i.test(next)) return '/';
  return next;
}

/* ------------------------------- 登录 ------------------------------- */

router.get('/login', (req, res) => {
  if (req.user) return res.redirect(loginHome());
  res.render('login', { title: '登录', next: safeNext(req.query.next) });
});

router.post('/login', auth.loginLimiter, (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const next = safeNext(req.body.next || req.query.next);

  const user = models.findUserByUsername(username);
  if (!user || !auth.verifyPassword(password, user.passwordHash)) {
    req.flash('error', '用户名或密码不对，再试一次？');
    return res.redirect(`/login?next=${encodeURIComponent(next)}`);
  }
  if (user.disabled) {
    req.flash('error', '这个账号已被停用，请联系站长。');
    return res.redirect('/login');
  }

  auth.clearLoginAttempts(req);
  req.login(user);
  req.flash('success', `欢迎回来，${user.displayName || user.username}。`);
  res.redirect(decodeURIComponent(next) === '/' ? loginHome() : next);
});

/* ------------------------------- 注册 ------------------------------- */

router.get('/register', (req, res) => {
  if (req.user) return res.redirect('/');
  res.render('register', { title: '注册', next: safeNext(req.query.next) });
});

router.post('/register', auth.loginLimiter, auth.registerLimiter, (req, res) => {
  const site = models.getSettings();
  if (!site.allowRegister) {
    req.flash('error', '站长暂时关闭了注册。');
    return res.redirect('/login');
  }

  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const confirm = String(req.body.confirm || '');
  const displayName = String(req.body.displayName || '').trim().slice(0, 24) || username;
  const email = String(req.body.email || '').trim().slice(0, 120);

  if (!USERNAME_RE.test(username)) {
    req.flash('error', '用户名需要 2-20 位，只能包含中英文、数字和下划线。');
    return res.redirect('/register');
  }
  if (models.findUserByUsername(username)) {
    req.flash('error', '这个用户名已经被注册啦。');
    return res.redirect('/register');
  }
  if (password.length < 8 || password.length > 64) {
    req.flash('error', '密码长度需要 8-64 位。');
    return res.redirect('/register');
  }
  if (password !== confirm) {
    req.flash('error', '两次输入的密码不一致。');
    return res.redirect('/register');
  }

  const user = db.insert('users', {
    username,
    displayName,
    email,
    passwordHash: auth.hashPassword(password),
    role: 'user',
    avatar: '',
    bio: '',
    disabled: false,
  });
  models.ensureCategories(user.id);
  db.insert('notifications', {
    title: '欢迎来到雨弦轻站',
    content:
      '你好，欢迎来到雨弦轻站 🌙\n\n- 在「旅行」里可以让 AI 帮你排一份行程\n- 在「留言板」给站长留言，支持匿名和仅站长可见\n- 在「生活账本」记下每一笔收支\n\n有想说的随时留言。',
    targetUserId: user.id,
    createdBy: null,
    readBy: [],
  });
  req.login(user);
  req.flash('success', '注册成功，欢迎来到雨弦轻站。');
  res.redirect('/ledger');
});

/* ------------------------------- 初始化 ------------------------------- */

router.get('/setup', (req, res) => {
  if (db.collection('users').length > 0) return res.redirect('/login');
  res.render('setup', { title: '初始化站点', siteName: models.getSettings().siteName });
});

router.post('/setup', (req, res) => {
  if (db.collection('users').length > 0) return res.redirect('/login');

  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const confirm = String(req.body.confirm || '');
  const displayName = String(req.body.displayName || '').trim().slice(0, 24) || '雨弦';
  const siteName = String(req.body.siteName || '').trim().slice(0, 20);

  if (!USERNAME_RE.test(username)) {
    req.flash('error', '用户名需要 2-20 位，只能包含中英文、数字和下划线。');
    return res.redirect('/setup');
  }
  if (password.length < 8 || password.length > 64) {
    req.flash('error', '密码长度至少 8 位，为了安全请认真设置。');
    return res.redirect('/setup');
  }
  if (password !== confirm) {
    req.flash('error', '两次输入的密码不一致。');
    return res.redirect('/setup');
  }

  const user = db.insert('users', {
    username,
    displayName,
    email: '',
    passwordHash: auth.hashPassword(password),
    role: 'admin',
    avatar: '/img/avatar.png',
    bio: '在雨天写字，在傍晚散步。',
    disabled: false,
  });

  if (siteName) models.saveSettings({ siteName });
  seed.seedForUser(user);

  req.login(user);
  req.flash('success', '站点初始化完成，先去看看你的后台吧。');
  res.redirect('/admin');
});

/* ------------------------------- 退出 ------------------------------- */

router.post('/logout', (req, res) => {
  req.logout();
  req.flash('success', '已退出登录，路上小心。');
  res.redirect('/');
});

/* ------------------------------- 个人资料 ------------------------------- */

router.get('/profile', auth.requireLogin, (req, res) => {
  const stats = {
    comments: db.collection('comments').filter((item) => item.userId === req.user.id).length,
    messages: db.collection('messages').filter((item) => item.userId === req.user.id).length,
    transactions: db.collection('transactions').filter((item) => item.userId === req.user.id).length,
  };
  res.render('profile', { title: '个人资料', stats });
});

router.post('/profile', auth.requireLogin, (req, res) => {
  const displayName = String(req.body.displayName || '').trim().slice(0, 24);
  const bio = String(req.body.bio || '').trim().slice(0, 160);
  const email = String(req.body.email || '').trim().slice(0, 120);
  let avatar = String(req.body.avatar || '').trim();

  if (!displayName) {
    req.flash('error', '昵称不能为空。');
    return res.redirect('/profile');
  }
  if (avatar && (avatar.includes('..') || !/^(\/uploads\/[A-Za-z0-9._-]+|\/img\/[A-Za-z0-9._-]+|https?:\/\/\S+)$/i.test(avatar))) {
    avatar = '';
  }

  db.update('users', req.user.id, { displayName, bio, email, avatar });
  req.flash('success', '资料已更新。');
  res.redirect('/profile');
});

router.post('/profile/password', auth.requireLogin, (req, res) => {
  const current = String(req.body.current || '');
  const next = String(req.body.next || '');
  const confirm = String(req.body.confirm || '');

  if (!auth.verifyPassword(current, req.user.passwordHash)) {
    req.flash('error', '当前密码不正确。');
    return res.redirect('/profile');
  }
  if (next.length < 8 || next.length > 64) {
    req.flash('error', '新密码长度需要 8-64 位。');
    return res.redirect('/profile');
  }
  if (next !== confirm) {
    req.flash('error', '两次输入的新密码不一致。');
    return res.redirect('/profile');
  }

  const version = (Number(req.user.sessionVersion) || 1) + 1;
  db.update('users', req.user.id, { passwordHash: auth.hashPassword(next), sessionVersion: version });
  req.session.ver = version; // 当前会话保留，其他设备上的旧会话失效
  req.flash('success', '密码已更新，下次记得用新密码登录。');
  res.redirect('/profile');
});

module.exports = router;
