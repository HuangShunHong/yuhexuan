'use strict';

const express = require('express');
const { requireLogin } = require('../auth');
const { isChristmasDay } = require('../christmas');

const router = express.Router();

// 非 12 月 25 日直接落到 404；开放日仅登录用户可进入
router.get('/christmas', (req, res, next) => {
  if (!isChristmasDay()) return next('route');
  return requireLogin(req, res, next);
}, (req, res) => {
  res.render('christmas', {
    title: 'Merry Christmas · 手势交互圣诞树',
    popup: req.query.popup === '1',
  });
});

module.exports = router;
