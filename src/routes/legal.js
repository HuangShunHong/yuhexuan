'use strict';

const express = require('express');
const legal = require('../legal');
const auth = require('../auth');

const router = express.Router();

const EXAMPLES = [
  '试用期最长可以多久？',
  '公司不签劳动合同怎么办？',
  '辞退员工需要支付经济补偿吗？',
  '公司注册资本多久要缴清？',
  '预付式消费商家跑路怎么办？',
  '房屋征收补偿标准怎么确定？',
  '云南最低工资标准是多少？',
  '发生工伤后怎么申请认定？',
];

function parseQuery(query) {
  const q = String(query.q || '').trim().slice(0, 200);
  const law = String(query.law || '').trim().slice(0, 80);
  const k = Math.min(20, Math.max(3, parseInt(query.k, 10) || 8));
  return { q, law, k };
}

router.get('/legal', (req, res) => {
  const { q, law, k } = parseQuery(req.query);
  let hits = [];
  let error = '';
  // 游客只能浏览知识库页面，提问与检索统一要求登录
  const guestLocked = Boolean(q) && !req.user;

  if (q && req.user) {
    try {
      hits = legal.search(q, { law, k });
    } catch (err) {
      error = '检索服务暂时不可用：' + (err && err.message ? err.message : String(err));
    }
  }

  const meta = legal.stats();
  res.render('legal', {
    title: '法律咨询',
    q,
    law,
    k,
    hits,
    error,
    guestLocked,
    answer: q && req.user ? legal.answerQuestion(q, hits, { law }) : null,
    examples: EXAMPLES,
    laws: meta.lawsList,
    meta: { articles: meta.articles, laws: meta.laws, terms: meta.terms },
  });
});

/** 轻量 JSON 接口：同样只对登录用户开放 */
router.get('/legal/search', (req, res) => {
  if (!req.user) {
    return res.status(401).json({ ok: false, message: '请先登录后再使用法律咨询。' });
  }
  const { q, law, k } = parseQuery(req.query);
  if (!q) return res.json({ ok: false, message: '请先输入问题。' });
  try {
    const hits = legal.search(q, { law, k });
    return res.json({
      ok: true,
      q,
      count: hits.length,
      answer: legal.answerQuestion(q, hits, { law }),
      hits: hits.map((hit) => ({
        citation: hit.citation,
        score: hit.score,
        law: hit.article.law,
        text: hit.article.text,
      })),
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      message: '检索失败：' + (err && err.message ? err.message : String(err)),
    });
  }
});

module.exports = router;
