'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { promisify } = require('util');
const writeFile = promisify(fs.writeFile);

const db = require('../db');
const models = require('../models');
const utils = require('../utils');
const auth = require('../auth');
const { renderMarkdown } = require('../markdown');

const router = express.Router();

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const fail = (res, message, status = 400) => res.status(status).json({ ok: false, message });

function monthOf(req) {
  const value = String(req.query.month || '');
  return MONTH_RE.test(value) ? value : utils.fmtMonth();
}

function payload(userId, month) {
  return {
    ok: true,
    month,
    summary: models.ledgerSummary(userId, month),
    transactions: models.transactionsOf(userId, month),
    trend: models.trend(userId, 6),
    categories: models.categoriesOf(userId).map(({ id, name, type, color }) => ({
      id,
      name,
      type,
      color,
    })),
  };
}

/* ------------------------------- 账本读取 ------------------------------- */

router.get('/ledger', auth.requireLogin, (req, res) => {
  res.json(payload(req.user.id, monthOf(req)));
});

/* ------------------------------- 账单增删改 ------------------------------- */

router.post('/ledger/transactions', auth.requireLogin, (req, res) => {
  const type = req.body.type === 'income' ? 'income' : 'expense';
  const amount = utils.parseAmount(req.body.amount);
  const category = String(req.body.category || '').trim();
  const date = String(req.body.date || '').trim();
  const note = String(req.body.note || '').trim().slice(0, 100);

  if (amount === null || amount <= 0 || amount > 100000000) return fail(res, '请输入正确的金额');
  if (!DATE_RE.test(date)) return fail(res, '日期格式不对');
  const categoryRow = models
    .categoriesOf(req.user.id)
    .find((item) => item.name === category && item.type === type);
  if (!categoryRow) return fail(res, '请选择一个分类');

  db.insert('transactions', {
    userId: req.user.id,
    type,
    amount,
    category,
    note,
    date,
  });

  const month = date.slice(0, 7);
  res.json(payload(req.user.id, month));
});

router.put('/ledger/transactions/:id', auth.requireLogin, (req, res) => {
  const tx = db
    .collection('transactions')
    .find((item) => item.id === req.params.id && item.userId === req.user.id);
  if (!tx) return fail(res, '账单不存在', 404);

  const type = req.body.type === 'income' ? 'income' : 'expense';
  const amount = utils.parseAmount(req.body.amount);
  const category = String(req.body.category || '').trim();
  const date = String(req.body.date || '').trim();
  const note = String(req.body.note || '').trim().slice(0, 100);

  if (amount === null || amount <= 0 || amount > 100000000) return fail(res, '请输入正确的金额');
  if (!DATE_RE.test(date)) return fail(res, '日期格式不对');
  const categoryRow = models
    .categoriesOf(req.user.id)
    .find((item) => item.name === category && item.type === type);
  if (!categoryRow) return fail(res, '请选择一个分类');

  db.update('transactions', tx.id, { type, amount, category, note, date });
  res.json(payload(req.user.id, date.slice(0, 7)));
});

router.delete('/ledger/transactions/:id', auth.requireLogin, (req, res) => {
  const tx = db
    .collection('transactions')
    .find((item) => item.id === req.params.id && item.userId === req.user.id);
  if (!tx) return fail(res, '账单不存在', 404);
  db.remove('transactions', tx.id);
  res.json(payload(req.user.id, String(tx.date).slice(0, 7)));
});

/* ------------------------------- 分类 ------------------------------- */

router.post('/ledger/categories', auth.requireLogin, (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 10);
  const type = req.body.type === 'income' ? 'income' : 'expense';
  if (!name) return fail(res, '分类名称不能为空');

  const exists = models
    .categoriesOf(req.user.id)
    .some((item) => item.type === type && item.name === name);
  if (exists) return fail(res, '这个分类已经存在了');

  const palette = ['#f2789f', '#7aa6e8', '#b98cf0', '#f0b866', '#63c6b0', '#e88787', '#8ec46a'];
  db.insert('categories', {
    userId: req.user.id,
    name,
    type,
    color: palette[Math.floor(Math.random() * palette.length)],
  });

  res.json({ ok: true, categories: models.categoriesOf(req.user.id), month: monthOf(req) });
});

router.delete('/ledger/categories/:id', auth.requireLogin, (req, res) => {
  const category = models
    .categoriesOf(req.user.id)
    .find((item) => item.id === req.params.id);
  if (!category) return fail(res, '分类不存在', 404);
  if (models.categoryUsage(req.user.id, category.name) > 0) {
    return fail(res, '这个分类下还有账单，先改完再删吧');
  }
  db.remove('categories', category.id);
  res.json({ ok: true, categories: models.categoriesOf(req.user.id), month: monthOf(req) });
});

/* ------------------------------- 预算 ------------------------------- */

router.post('/ledger/budget', auth.requireLogin, (req, res) => {
  const month = MONTH_RE.test(String(req.body.month || '')) ? String(req.body.month) : utils.fmtMonth();
  const raw = String(req.body.amount == null ? '' : req.body.amount).trim();
  let amount = 0;
  if (raw !== '' && raw !== '0') {
    const parsed = utils.parseAmount(raw);
    if (parsed === null || parsed < 0) return fail(res, '请输入正确的预算金额');
    amount = parsed;
  }

  const existing = db
    .collection('budgets')
    .find((item) => item.userId === req.user.id && item.month === month);

  if (amount === 0) {
    if (existing) db.remove('budgets', existing.id);
  } else if (existing) {
    db.update('budgets', existing.id, { amount });
  } else {
    db.insert('budgets', { userId: req.user.id, month, amount });
  }

  res.json(payload(req.user.id, month));
});

/* ------------------------------- 导出 CSV ------------------------------- */

router.get('/ledger/export', auth.requireLogin, (req, res) => {
  const month = String(req.query.month || '');
  const rows = [['日期', '类型', '分类', '金额(元)', '备注']];
  models.transactionsOf(req.user.id, MONTH_RE.test(month) ? month : '').forEach((tx) => {
    rows.push([
      tx.date,
      tx.type === 'income' ? '收入' : '支出',
      tx.category,
      (Number(tx.amount) / 100).toFixed(2),
      tx.note || '',
    ]);
  });
  const csv = utils.toCsv(rows);
  const filename = `yuxuan-ledger-${month || 'all'}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
});

/* ------------------------------- 图片上传 ------------------------------- */

const UPLOAD_WINDOW = 60 * 60 * 1000;
const UPLOAD_MAX_FILES = 20;
const UPLOAD_MAX_BYTES = 100 * 1024 * 1024;
const uploadUsage = new Map();
const uploadCleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, record] of uploadUsage) {
    if (now > record.reset && record.pending === 0) uploadUsage.delete(key);
  }
}, 10 * 60 * 1000);
if (uploadCleanup.unref) uploadCleanup.unref();

function imageMatches(buffer, type) {
  if (type === 'png') {
    return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (type === 'gif') {
    return buffer.length >= 6 && ['GIF87a', 'GIF89a'].includes(buffer.toString('ascii', 0, 6));
  }
  if (type === 'webp') {
    return buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF'
      && buffer.toString('ascii', 8, 12) === 'WEBP';
  }
  return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
}

router.post('/upload', auth.requireLogin, async (req, res) => {
  const raw = String(req.body.data || '');
  const match = /^data:image\/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(raw);
  if (!match) return fail(res, '只支持 png / jpg / webp / gif 图片');

  const type = match[1] === 'jpeg' ? 'jpg' : match[1];
  const ext = type;
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 3.2 * 1024 * 1024) return fail(res, '图片不要超过 3MB');
  if (!imageMatches(buffer, type)) return fail(res, '图片内容与声明格式不符');

  const now = Date.now();
  const record = uploadUsage.get(req.user.id) || { count: 0, bytes: 0, pending: 0, reset: now + UPLOAD_WINDOW };
  if (now > record.reset) {
    record.count = 0;
    record.bytes = 0;
    record.reset = now + UPLOAD_WINDOW;
  }
  if (record.pending >= 4) return fail(res, '上传过于频繁，请稍后再试', 429);
  if (record.count >= UPLOAD_MAX_FILES) return fail(res, '每小时最多上传 20 张图片', 429);
  if (record.bytes + buffer.length > UPLOAD_MAX_BYTES) return fail(res, '上传总量已达每小时 100MB 上限', 429);
  // 先占额度再异步写入，避免并发请求绕过总量限制；失败时回滚。
  record.count += 1;
  record.bytes += buffer.length;
  record.pending += 1;
  uploadUsage.set(req.user.id, record);

  try {
    const dir = path.join(__dirname, '..', '..', 'public', 'uploads');
    await fs.promises.mkdir(dir, { recursive: true });
    const name = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}.${ext}`;
    await writeFile(path.join(dir, name), buffer, { flag: 'wx' });
    res.json({ ok: true, url: `/uploads/${name}` });
  } catch (err) {
    record.count = Math.max(0, record.count - 1);
    record.bytes = Math.max(0, record.bytes - buffer.length);
    console.error('[upload] 写入失败：', err.message);
    return fail(res, '图片保存失败，请稍后重试', 500);
  } finally {
    record.pending = Math.max(0, record.pending - 1);
  }
});

/* ------------------------------- 用户搜索（管理员） ------------------------------- */

router.get('/admin/users/search', auth.requireAdmin, (req, res) => {
  const keyword = String(req.query.q || '').trim().toLowerCase();
  if (!keyword) return res.json({ ok: true, users: [] });
  const users = db
    .collection('users')
    .filter((user) => {
      const text = `${user.username} ${user.displayName || ''} ${user.email || ''}`.toLowerCase();
      return text.includes(keyword);
    })
    .slice(0, 10)
    .map((user) => ({
      id: user.id,
      username: user.username,
      displayName: user.displayName || user.username,
      avatar: user.avatar || '',
      role: user.role,
      disabled: Boolean(user.disabled),
    }));
  res.json({ ok: true, users });
});

/* ------------------------------- Markdown 预览 ------------------------------- */

router.post('/preview', auth.requireAdmin, (req, res) => {
  const { html } = renderMarkdown(String(req.body.content || '').slice(0, 50000));
  res.json({ ok: true, html });
});

module.exports = router;
