'use strict';

const express = require('express');
const db = require('../db');
const models = require('../models');
const auth = require('../auth');
const rules = require('../capsule-rules');

const router = express.Router();

const GUIDE_QUESTIONS = [
  '现在这一刻，你最想告诉以后自己的是什么？',
  '如果一年后的你读到这封信，你希望他做什么？',
  '最近让你觉得「还好没放弃」的一件小事是什么？',
  '你现在的生活，具体是什么样？（住的地方、作息、手边的东西）',
  '有哪件事你现在还不敢做，想交给未来的自己？',
  '如果三年后一切如常，你会不会后悔今天没试？',
  '写给某个人，但不必写名字——你想说什么？',
  '有什么话你一直没说出口，现在说给未来听。',
];

function render404(res) {
  return res.status(404).render('error', {
    title: '页面走丢了',
    code: 404,
    message: '这条小路上没有灯，要不回首页看看？',
  });
}

function isFetch(req) {
  return Boolean(req.get('x-requested-with') === 'fetch' || (req.get('accept') || '').includes('application/json'));
}

/* ------------------------------- API ------------------------------- */

router.use('/api/capsules', (req, res, next) => {
  if (!req.user) return res.status(401).json({ ok: false, message: '请先登录' });
  return next();
});

router.get('/api/capsules', (req, res) => {
  const list = models.capsulesOfUser(req.user.id).map((item) => models.visibleCapsuleTo(item, req.user));
  return res.json({ ok: true, capsules: list });
});

router.get('/api/capsules/:id', (req, res) => {
  const id = String(req.params.id || '').trim();
  if (!id || id.length > 64) return res.status(400).json({ ok: false, message: '信件编号不正确' });
  const raw = models.capsuleById(id);
  if (!raw) return res.status(404).json({ ok: false, message: '这封信不存在' });
  const view = models.visibleCapsuleTo(raw, req.user);
  if (!view) return res.status(404).json({ ok: false, message: '这封信不存在' });
  return res.json({ ok: true, capsule: view });
});

/* ------------------------------- 页面 ------------------------------- */

router.get('/capsule', (req, res) => {
  const publicList = models.publicCapsules({ limit: 50 })
    .map((item) => models.visibleCapsuleTo(item, req.user))
    .filter(Boolean);
  const mine = req.user
    ? models.capsulesOfUser(req.user.id).map((item) => models.visibleCapsuleTo(item, req.user)).filter(Boolean)
    : [];
  res.render('capsule', {
    title: '时光信箱',
    description: '写给还没到的日子，也写给愿意等的人。',
    publicList,
    mine,
    serverNow: Date.now(),
  });
});

router.get('/capsule/new', (req, res) => {
  const mode = req.query.scope === 'public' ? 'public' : 'private';
  const now = Date.now();
  res.render('capsule-new', {
    title: '写一封信',
    mode,
    guide: GUIDE_QUESTIONS,
    rules: rules.CAPSULE_RULES,
    minDatePrivate: new Date(now + rules.CAPSULE_RULES.MIN_PRIVATE_DAYS * 86400 * 1000).toISOString().slice(0, 10),
    minDatePublic: new Date(now + rules.CAPSULE_RULES.MIN_PUBLIC_DAYS * 86400 * 1000).toISOString().slice(0, 10),
    maxDate: new Date(now + rules.CAPSULE_RULES.MAX_YEARS * 365 * 86400 * 1000).toISOString().slice(0, 10),
  });
});

router.get('/capsule/:id', (req, res) => {
  const raw = models.capsuleById(String(req.params.id || ''));
  if (!raw) return render404(res);

  if (raw.scope === 'private') {
    if (!req.user) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl || '/capsule/' + raw.id)}`);
    const view = models.visibleCapsuleTo(raw, req.user);
    if (!view) return render404(res);
    return res.render('capsule-detail', {
      title: view.title || '时光信箱',
      capsule: view,
      serverNow: Date.now(),
    });
  }

  const view = models.visibleCapsuleTo(raw, req.user);
  if (!view) return render404(res);
  return res.render('capsule-detail', {
    title: view.title || '时光信箱',
    capsule: view,
    serverNow: Date.now(),
  });
});

/* ------------------------------- 提交 ------------------------------- */

router.post('/capsule', (req, res) => {
  const scope = req.body.scope === 'private' ? 'private' : req.body.scope === 'public' ? 'public' : '';
  if (scope === 'private' && !req.user) return auth.requireLogin(req, res, () => {});
  if (!scope) {
    req.flash('error', '请选择写信方式。');
    return res.redirect('/capsule/new');
  }

  const now = Date.now();
  const checked = rules.validateCapsuleInput({
    scope,
    title: req.body.title,
    content: req.body.content,
    openAt: req.body.openAt,
    userId: req.user ? req.user.id : null,
    ip: req.ip,
    now,
  });
  if (!checked.ok) {
    req.flash('error', checked.message);
    return res.redirect('/capsule/new?scope=' + scope);
  }

  const value = checked.value;
  const row = models.createCapsule({
    scope,
    ownerId: req.user ? req.user.id : null,
    ownerName: req.user ? (req.user.displayName || req.user.username) : '匿名访客',
    anonymous: scope === 'public' && req.body.anonymous === '1',
    title: value.title,
    content: value.content,
    sealedAt: new Date(now).toISOString(),
    openAt: value.openAt,
    status: scope === 'private' ? 'sealed' : 'pending',
    openedAt: null,
    reviewedAt: null,
    reviewedBy: null,
    readCount: 0,
  });
  rules.recordSubmission({ ip: req.ip, scope, now });
  req.flash('success', scope === 'private' ? '信已封存，到那天再拆。' : '信已投出，审核中，通过后按日期公开。');
  return res.redirect('/capsule/' + row.id);
});

/* ------------------------------- 拆封 ------------------------------- */

router.post('/capsule/:id/open', auth.requireLogin, (req, res) => {
  const raw = models.capsuleById(String(req.params.id || ''));
  if (!raw || raw.scope !== 'private') return render404(res);
  const isOwner = raw.ownerId === req.user.id;
  const isAdmin = req.user.role === 'admin';
  if (!isOwner && !isAdmin) return render404(res);

  models.effectiveStatus(raw);
  if (raw.status !== 'opened' && new Date(raw.openAt).getTime() > Date.now() && !isAdmin) {
    if (isFetch(req)) return res.status(400).json({ ok: false, message: '还没到时间' });
    req.flash('error', '还没到时间');
    return res.redirect('/capsule/' + raw.id);
  }

  const opened = models.openCapsule(raw, req.user.id) || raw;
  const view = models.visibleCapsuleTo(opened, req.user);
  if (isFetch(req)) return res.json({ ok: true, capsule: view });
  req.flash('success', '时间到了。这封信现在属于你了。');
  return res.redirect('/capsule/' + raw.id);
});

module.exports = router;
module.exports.GUIDE_QUESTIONS = GUIDE_QUESTIONS;
