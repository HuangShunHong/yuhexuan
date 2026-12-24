'use strict';

const express = require('express');
const db = require('../db');
const models = require('../models');
const auth = require('../auth');
const utils = require('../utils');
const pdf = require('../pdf');

const router = express.Router();

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

router.use(auth.requireAdmin);

/* ------------------------------- 概览 ------------------------------- */

router.get('/', (req, res) => {
  const posts = models.allPosts();
  const comments = models.latestComments(6).map((item) => {
    const post = models.postById(item.postId);
    return { ...item, postTitle: post ? post.title : '（文章已删除）', postSlug: post ? post.slug : '' };
  });
  const stats = {
    posts: posts.filter((post) => post.status === 'published').length,
    drafts: posts.filter((post) => post.status !== 'published').length,
    views: posts.reduce((sum, post) => sum + Number(post.views || 0), 0),
    users: db.collection('users').length,
    comments: db.collection('comments').length,
    messages: db.collection('messages').length,
    transactions: db.collection('transactions').length,
    visits: models.getSettings().stats.visits || 0,
  };
  res.render('admin/dashboard', {
    title: '后台',
    stats,
    recentPosts: posts.slice(0, 5),
    recentComments: comments,
    topPosts: models.popularPosts(5),
    users: db.collection('users').slice(0, 5),
    nav: 'dashboard',
  });
});

/* ------------------------------- 文章管理 ------------------------------- */

router.get('/posts', (req, res) => {
  res.render('admin/posts', {
    title: '文章管理',
    posts: models.allPosts(),
    nav: 'posts',
  });
});

router.get('/posts/new', (req, res) => {
  res.render('admin/post-edit', {
    title: '写新文章',
    post: {
      id: '',
      title: '',
      slug: '',
      summary: '',
      content: '',
      tags: [],
      cover: '',
      status: 'published',
      pinned: false,
    },
    nav: 'posts',
    isNew: true,
  });
});

router.get('/posts/:id/edit', (req, res) => {
  const post = models.postById(req.params.id);
  if (!post) {
    req.flash('error', '文章不存在。');
    return res.redirect('/admin/posts');
  }
  res.render('admin/post-edit', { title: '编辑文章', post, nav: 'posts', isNew: false });
});

router.post('/posts/save', (req, res) => {
  const id = String(req.body.id || '');
  const title = String(req.body.title || '').trim();
  const content = String(req.body.content || '');
  const status = req.body.status === 'draft' ? 'draft' : 'published';
  const pinned = Boolean(req.body.pinned);
  const cover = String(req.body.cover || '').trim();
  const summaryInput = String(req.body.summary || '').trim();
  const tags = String(req.body.tags || '')
    .split(/[,，\s]+/)
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 8)
    .map((tag) => tag.slice(0, 16));

  if (!title || title.length > 80) {
    req.flash('error', '标题不能为空，且不超过 80 个字。');
    return res.redirect(id ? `/admin/posts/${id}/edit` : '/admin/posts/new');
  }
  if (!content.trim()) {
    req.flash('error', '正文不能为空。');
    return res.redirect(id ? `/admin/posts/${id}/edit` : '/admin/posts/new');
  }

  let slug = utils.slugify(String(req.body.slug || '').trim() || title);
  const exists = models.allPosts().some((post) => post.slug === slug && post.id !== id);
  if (exists) slug = `${slug}-${db.shortId().slice(-4)}`;

  const payload = {
    title,
    slug,
    summary: summaryInput || utils.excerpt(content, 130),
    content,
    tags,
    cover,
    status,
    pinned,
    authorId: req.user.id,
    authorName: req.user.displayName || req.user.username,
  };

  if (id) {
    db.update('posts', id, payload);
    req.flash('success', '文章已更新。');
  } else {
    db.insert('posts', { ...payload, views: 0 });
    req.flash('success', '文章已发布。');
  }
  res.redirect('/admin/posts');
});

router.post('/posts/:id/delete', (req, res) => {
  const post = models.postById(req.params.id);
  if (!post) {
    req.flash('error', '文章不存在。');
    return res.redirect('/admin/posts');
  }
  db.remove('posts', post.id);
  db.collection('comments')
    .filter((item) => item.postId === post.id)
    .forEach((item) => db.remove('comments', item.id));
  req.flash('success', '文章已删除。');
  res.redirect('/admin/posts');
});

/* ------------------------------- 评论 / 留言 ------------------------------- */

router.get('/comments', (req, res) => {
  const comments = db
    .collection('comments')
    .slice()
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 200)
    .map((item) => {
      const post = models.postById(item.postId);
      return { ...item, postTitle: post ? post.title : '（文章已删除）', postSlug: post ? post.slug : '' };
    });
  res.render('admin/comments', { title: '评论管理', comments, nav: 'comments' });
});

router.post('/comments/:id/delete', (req, res) => {
  db.remove('comments', req.params.id);
  req.flash('success', '评论已删除。');
  res.redirect('/admin/comments');
});

router.get('/messages', (req, res) => {
  res.render('admin/messages', {
    title: '留言管理',
    messages: models.latestMessages(200),
    nav: 'messages',
  });
});

router.post('/messages/:id/delete', (req, res) => {
  db.remove('messages', req.params.id);
  req.flash('success', '留言已删除。');
  res.redirect('/admin/messages');
});

/* ------------------------------- 用户管理 ------------------------------- */

router.get('/users', (req, res) => {
  res.render('admin/users', {
    title: '用户管理',
    users: db.collection('users'),
    nav: 'users',
  });
});

router.post('/users/:id', (req, res) => {
  const target = models.findUserById(req.params.id);
  if (!target) {
    req.flash('error', '用户不存在。');
    return res.redirect('/admin/users');
  }
  const action = String(req.body.action || '');

  if (action === 'role') {
    if (target.id === req.user.id) {
      req.flash('error', '不能修改自己的角色。');
      return res.redirect('/admin/users');
    }
    const role = req.body.role === 'admin' ? 'admin' : 'user';
    db.update('users', target.id, { role });
    req.flash('success', `已把 ${target.username} 设为${role === 'admin' ? '管理员' : '普通用户'}。`);
    return res.redirect('/admin/users');
  }

  if (action === 'toggle') {
    if (target.id === req.user.id) {
      req.flash('error', '不能停用自己的账号。');
      return res.redirect('/admin/users');
    }
    db.update('users', target.id, { disabled: !target.disabled });
    req.flash('success', target.disabled ? '账号已启用。' : '账号已停用。');
    return res.redirect('/admin/users');
  }

  if (action === 'note') {
    const note = String(req.body.note || '').trim().slice(0, 300);
    db.update('users', target.id, {
      adminNote: note,
      adminNoteUpdatedAt: new Date().toISOString(),
      adminNoteUpdatedBy: req.user.id,
    });
    req.flash('success', note ? `已保存 ${target.username} 的备注。` : `已清空 ${target.username} 的备注。`);
    return res.redirect('/admin/users');
  }

  if (action === 'delete') {
    if (target.id === req.user.id) {
      req.flash('error', '不能删除自己的账号。');
      return res.redirect('/admin/users');
    }
    db.remove('users', target.id);
    req.flash('success', '用户已删除。');
    return res.redirect('/admin/users');
  }

  req.flash('error', '未知操作。');
  res.redirect('/admin/users');
});

/* ------------------------------- 通知管理 ------------------------------- */

router.get('/notifications', (req, res) => {
  const users = db.collection('users');
  const notifications = db
    .collection('notifications')
    .slice()
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map((item) => {
      const targetIds = Array.isArray(item.targetUserIds) && item.targetUserIds.length
        ? item.targetUserIds
        : item.targetUserId
          ? [item.targetUserId]
          : [];
      const targets = targetIds
        .map((id) => users.find((user) => user.id === id))
        .filter(Boolean);
      const names = targets.map((user) => user.displayName || user.username);
      const targetName = !targetIds.length
        ? '全部用户'
        : names.length
          ? `${names.slice(0, 3).join('、')}${names.length > 3 ? ' 等' : ''}${targetIds.length > 1 ? `（${targetIds.length} 人）` : ''}`
          : '用户已删除';
      return {
        ...item,
        targeted: targetIds.length > 0,
        targetName,
        removed: targetIds.some((id) => !users.find((user) => user.id === id)),
        readCount: Array.isArray(item.readBy) ? item.readBy.length : 0,
        total: targetIds.length || users.length,
      };
    });
  res.render('admin/notifications', {
    title: '通知管理',
    notifications,
    users,
    nav: 'notifications',
  });
});

router.post('/notifications/send', (req, res) => {
  const title = String(req.body.title || '').trim().slice(0, 80);
  const content = String(req.body.content || '').trim().slice(0, 5000);
  const targetUserId = String(req.body.targetUserId || '').trim();
  const rawIds = Array.isArray(req.body.targetUserIds)
    ? req.body.targetUserIds
    : [req.body.targetUserIds];
  const targetUserIds = Array.from(
    new Set(
      rawIds
        .flatMap((value) => String(value || '').split(','))
        .map((value) => value.trim())
        .filter(Boolean)
    )
  ).slice(0, 500);

  if (!title || !content) {
    req.flash('error', '标题和内容都不能为空。');
    return res.redirect('/admin/notifications');
  }
  if (targetUserIds.length) {
    const missing = targetUserIds.filter((id) => !models.findUserById(id));
    if (missing.length) {
      req.flash('error', '有用户不存在或已被删除，请重新选择。');
      return res.redirect('/admin/notifications');
    }
  } else if (targetUserId && !models.findUserById(targetUserId)) {
    req.flash('error', '没有找到这个用户。');
    return res.redirect('/admin/notifications');
  }

  if (targetUserIds.length) {
    db.insert('notifications', {
      title,
      content,
      targetUserId: null,
      targetUserIds,
      createdBy: req.user.id,
      readBy: [],
    });
    req.flash('success', `通知已发送给 ${targetUserIds.length} 位用户。`);
  } else {
    db.insert('notifications', {
      title,
      content,
      targetUserId: targetUserId || null,
      createdBy: req.user.id,
      readBy: [],
    });
    req.flash(
      'success',
      targetUserId
        ? '通知已发送给指定用户。'
        : `通知已发送给全部用户（${db.collection('users').length} 人）。`
    );
  }
  res.redirect('/admin/notifications');
});

router.post('/notifications/:id/delete', (req, res) => {
  db.remove('notifications', req.params.id);
  req.flash('success', '通知已删除。');
  res.redirect('/admin/notifications');
});

/* ------------------------------- 用户账本 ------------------------------- */

function ledgerTarget(req, res) {
  const target = models.findUserById(req.params.userId);
  if (!target) {
    req.flash('error', '用户不存在。');
    res.redirect('/admin/ledger');
    return null;
  }
  return target;
}

router.get('/ledger', (req, res) => {
  const users = db.collection('users').slice().sort((a, b) => a.username.localeCompare(b.username, 'zh-CN'));
  const selected = users.find((user) => user.id === String(req.query.user || '')) || users[0] || null;
  const month = MONTH_RE.test(String(req.query.month || '')) ? String(req.query.month) : utils.fmtMonth();
  if (!selected) {
    return res.render('admin/ledger', {
      title: '用户账本',
      users,
      selectedUser: null,
      month,
      summary: null,
      transactions: [],
      categories: [],
      nav: 'ledger',
    });
  }
  res.render('admin/ledger', {
    title: '用户账本',
    users,
    selectedUser: selected,
    month,
    summary: models.ledgerSummary(selected.id, month),
    transactions: models.transactionsOf(selected.id, month),
    categories: models.categoriesOf(selected.id),
    nav: 'ledger',
  });
});

router.post('/ledger/:userId/add', (req, res) => {
  const target = ledgerTarget(req, res);
  if (!target) return;
  const type = req.body.type === 'income' ? 'income' : 'expense';
  const amount = utils.parseAmount(req.body.amount);
  const category = String(req.body.category || '').trim();
  const date = String(req.body.date || '').trim();
  const note = String(req.body.note || '').trim().slice(0, 100);
  const back = `/admin/ledger?user=${encodeURIComponent(target.id)}&month=${encodeURIComponent(date.slice(0, 7) || utils.fmtMonth())}`;

  if (amount === null || amount <= 0 || amount > 100000000) {
    req.flash('error', '请输入正确的金额。');
    return res.redirect(back);
  }
  if (!DATE_RE.test(date)) {
    req.flash('error', '日期格式不对。');
    return res.redirect(back);
  }
  const categoryRow = models.categoriesOf(target.id).find((item) => item.name === category && item.type === type);
  if (!categoryRow) {
    req.flash('error', '请选择一个和收支类型匹配的分类。');
    return res.redirect(back);
  }

  db.insert('transactions', {
    userId: target.id,
    type,
    amount,
    category,
    note,
    date,
  });
  req.flash('success', `已给 ${target.displayName || target.username} 记一笔${type === 'income' ? '收入' : '支出'}。`);
  res.redirect(back);
});

router.post('/ledger/:userId/:txId/delete', (req, res) => {
  const target = ledgerTarget(req, res);
  if (!target) return;
  const tx = db
    .collection('transactions')
    .find((item) => item.id === req.params.txId && item.userId === target.id);
  if (!tx) {
    req.flash('error', '这笔账单不存在。');
    return res.redirect(`/admin/ledger?user=${encodeURIComponent(target.id)}`);
  }
  db.remove('transactions', tx.id);
  req.flash('success', '账单已删除。');
  res.redirect(`/admin/ledger?user=${encodeURIComponent(target.id)}&month=${encodeURIComponent(String(tx.date).slice(0, 7))}`);
});

router.post('/ledger/:userId/push', (req, res) => {
  const target = ledgerTarget(req, res);
  if (!target) return;
  const month = MONTH_RE.test(String(req.body.month || '')) ? String(req.body.month) : utils.fmtMonth();
  const summary = models.ledgerSummary(target.id, month);
  const content = [
    `**${month} 账本已更新**`,
    '',
    `- 收入：¥ ${(summary.income / 100).toFixed(2)}（${summary.incomeCount} 笔）`,
    `- 支出：¥ ${(summary.expense / 100).toFixed(2)}（${summary.expenseCount} 笔）`,
    `- 结余：¥ ${(summary.balance / 100).toFixed(2)}`,
    '',
    '[打开我的生活账本](/ledger)',
    '',
    `[下载本月 PDF](/ledger/pdf?month=${month})`,
  ].join('\n');
  db.insert('notifications', {
    title: '你的账本已更新',
    content,
    targetUserId: target.id,
    createdBy: req.user.id,
    readBy: [],
  });
  req.flash('success', `已把 ${month} 的账单推送给 ${target.displayName || target.username}。`);
  res.redirect(`/admin/ledger?user=${encodeURIComponent(target.id)}&month=${month}`);
});

router.get('/ledger/:userId/pdf', (req, res) => {
  const target = models.findUserById(req.params.userId);
  if (!target) return res.status(404).send('用户不存在');
  const month = MONTH_RE.test(String(req.query.month || '')) ? String(req.query.month) : utils.fmtMonth();
  const buffer = pdf.generateLedgerPdf({
    user: target,
    month,
    summary: models.ledgerSummary(target.id, month),
    transactions: models.transactionsOf(target.id, month),
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="ledger-${month}.pdf"`);
  res.send(buffer);
});

/* ------------------------------- 站点设置 ------------------------------- */

router.get('/settings', (req, res) => {
  res.render('admin/settings', {
    title: '站点设置',
    settings: models.getSettings(),
    nav: 'settings',
  });
});

router.post('/settings', (req, res) => {
  const patch = {
    siteName: String(req.body.siteName || '').trim().slice(0, 20) || '雨弦轻站',
    tagline: String(req.body.tagline || '').trim().slice(0, 40),
    description: String(req.body.description || '').trim().slice(0, 160),
    heroKicker: String(req.body.heroKicker || '').trim().slice(0, 40),
    heroTitle: String(req.body.heroTitle || '').trim().slice(0, 20),
    heroLead: String(req.body.heroLead || '').trim().slice(0, 300),
    about: String(req.body.about || '').slice(0, 20000),
    icp: String(req.body.icp || '').trim().slice(0, 80),
    footerNote: String(req.body.footerNote || '').trim().slice(0, 100),
    email: String(req.body.email || '').trim().slice(0, 120),
    github: String(req.body.github || '').trim().slice(0, 200),
    since: String(req.body.since || '').trim().slice(0, 10),
    location: String(req.body.location || '').trim().slice(0, 60),
    occupation: String(req.body.occupation || '').trim().slice(0, 60),
    statusText: String(req.body.statusText || '').trim().slice(0, 100),
    skills: String(req.body.skills || '').trim().slice(0, 500),
    links: String(req.body.links || '').trim().slice(0, 2000),
    allowRegister: Boolean(req.body.allowRegister),
    commentsOpen: Boolean(req.body.commentsOpen),
  };
  models.saveSettings(patch);
  req.flash('success', '设置已保存。');
  res.redirect('/admin/settings');
});

/* ------------------------------- 时光信箱审核 ------------------------------- */

router.get('/capsules', (req, res) => {
  const scope = ['private', 'public'].includes(req.query.scope) ? req.query.scope : 'all';
  const status = ['pending', 'sealed', 'opened', 'rejected', 'removed'].includes(req.query.status)
    ? req.query.status : 'all';
  const all = models.allCapsules();
  const list = all.filter((item) => (scope === 'all' || item.scope === scope) && (status === 'all' || item.status === status));
  res.render('admin/capsules', {
    title: '信箱管理',
    capsules: list,
    counts: {
      all: all.length,
      pending: all.filter((item) => item.status === 'pending').length,
      sealed: all.filter((item) => item.status === 'sealed').length,
      opened: all.filter((item) => item.status === 'opened').length,
    },
    scopeFilter: scope,
    status,
    nav: 'capsules',
  });
});

router.post('/capsules/:id/approve', (req, res) => {
  const doc = models.capsuleById(req.params.id);
  const updated = doc && models.reviewCapsule(doc, 'approve', req.user.id);
  req.flash(updated ? 'success' : 'error', updated ? '已放行，等待解封日期。' : '这封信当前不能放行。');
  res.redirect('/admin/capsules');
});

router.post('/capsules/:id/reject', (req, res) => {
  const doc = models.capsuleById(req.params.id);
  const updated = doc && models.reviewCapsule(doc, 'reject', req.user.id);
  req.flash(updated ? 'success' : 'error', updated ? '已驳回这封公开信。' : '这封信当前不能驳回。');
  res.redirect('/admin/capsules');
});

router.post('/capsules/:id/open', (req, res) => {
  const doc = models.capsuleById(req.params.id);
  models.effectiveStatus(doc);
  const updated = doc && doc.scope === 'private' && models.openCapsule(doc, req.user.id);
  req.flash(updated ? 'success' : 'error', updated ? '已提前解封。' : '这封信不能提前解封。');
  res.redirect('/admin/capsules');
});

router.post('/capsules/:id/delete', (req, res) => {
  const doc = models.capsuleById(req.params.id);
  const updated = doc && models.removeCapsule(doc);
  req.flash(updated ? 'success' : 'error', updated ? '已移除这封信。' : '这封信当前不能删除。');
  res.redirect('/admin/capsules');
});

module.exports = router;
