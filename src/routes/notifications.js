'use strict';

const express = require('express');
const models = require('../models');
const auth = require('../auth');
const { renderMarkdown } = require('../markdown');

const router = express.Router();

router.get('/notifications', auth.requireLogin, (req, res) => {
  const items = models.notificationsFor(req.user.id).map((item) => ({
    id: item.id,
    title: item.title,
    createdAt: item.createdAt,
    html: renderMarkdown(item.content || '').html,
    unread: !Array.isArray(item.readBy) || !item.readBy.includes(req.user.id),
    from: item.createdBy && req.user.role === 'admin' ? '站长' : '系统',
  }));

  res.render('notifications', { title: '通知', items });
});

router.post('/notifications/read', auth.requireLogin, (req, res) => {
  models.markNotificationsRead(req.user.id);
  req.flash('success', '都看完啦，已全部标为已读。');
  res.redirect('/notifications');
});

module.exports = router;
