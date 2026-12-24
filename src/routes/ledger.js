'use strict';

const express = require('express');
const models = require('../models');
const utils = require('../utils');
const auth = require('../auth');
const pdf = require('../pdf');

const router = express.Router();

router.get('/pdf', auth.requireLogin, (req, res) => {
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(req.query.month || ''))
    ? String(req.query.month)
    : utils.fmtMonth();
  const buffer = pdf.generateLedgerPdf({
    user: req.user,
    month,
    summary: models.ledgerSummary(req.user.id, month),
    transactions: models.transactionsOf(req.user.id, month),
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="ledger-${month}.pdf"`);
  res.send(buffer);
});

router.get('/', auth.requireLogin, (req, res) => {
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(req.query.month || ''))
    ? String(req.query.month)
    : utils.fmtMonth();

  const summary = models.ledgerSummary(req.user.id, month);
  const transactions = models.transactionsOf(req.user.id, month);
  const trend = models.trend(req.user.id, 6);
  const categories = models.categoriesOf(req.user.id).map(({ id, name, type, color }) => ({
    id,
    name,
    type,
    color,
  }));

  res.render('ledger', {
    title: '生活账本',
    month,
    summary,
    transactions,
    trend,
    categories,
    initialData: JSON.stringify({ month, summary, transactions, trend, categories }).replace(
      /</g,
      '\\u003c'
    ),
  });
});

module.exports = router;
