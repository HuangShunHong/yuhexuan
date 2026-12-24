'use strict';

const express = require('express');
const auth = require('../auth');
const monitor = require('../monitor');

const router = express.Router();

router.get('/ruankao', (req, res) => {
  res.render('ruankao', {
    title: '软考成绩监控',
    monitor: monitor.publicState(),
  });
});

router.post('/ruankao/check', auth.requireAdmin, async (req, res) => {
  const result = await monitor.checkNow('manual');
  if (result.skipped) req.flash('error', result.message);
  else if (monitor.summary().detected) req.flash('success', '检查完成：发现成绩公告！');
  else req.flash('success', '检查完成：' + result.message);
  res.redirect('/ruankao');
});

router.post('/ruankao/toggle', auth.requireAdmin, (req, res) => {
  const enabled = monitor.setEnabled(!monitor.summary().enabled);
  req.flash('success', enabled ? '监控已开启，每 5 分钟检查一次。' : '监控已暂停。');
  res.redirect('/ruankao');
});

router.post('/ruankao/rearm', auth.requireAdmin, (req, res) => {
  monitor.rearm();
  req.flash('success', '已重新布防，下次检测到公告时会再次通知。');
  res.redirect('/ruankao');
});

router.post('/ruankao/interval', auth.requireAdmin, (req, res) => {
  monitor.updateInterval(req.body.minutes);
  req.flash('success', '检测间隔已更新。');
  res.redirect('/ruankao');
});

router.post('/ruankao/email', auth.requireAdmin, async (req, res) => {
  const user = String(req.body.user || '').trim();
  const to = String(req.body.to || '').trim();
  if (user && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(user)) {
    req.flash('error', '发件邮箱格式不对。');
    return res.redirect('/ruankao');
  }
  if (to && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
    req.flash('error', '收件邮箱格式不对。');
    return res.redirect('/ruankao');
  }

  monitor.updateEmail({
    host: req.body.host,
    port: req.body.port,
    secure: true,
    user,
    to,
    pass: req.body.pass,
  });

  if (req.body.test === '1') {
    try {
      await monitor.sendMail('雨弦轻站 · 邮件配置测试', '这是一封测试邮件，说明 QQ 邮箱通知已经配置成功。');
      monitor.markEmail(true);
      req.flash('success', '邮件配置已保存，测试邮件发送成功。');
    } catch (err) {
      monitor.markEmail(false, err.message);
      req.flash('error', '配置已保存，但测试邮件发送失败：' + err.message);
    }
  } else {
    req.flash('success', '邮件配置已保存。建议勾选「保存时发送一封测试邮件」验证一下。');
  }
  res.redirect('/ruankao');
});

module.exports = router;
