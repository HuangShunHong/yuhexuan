'use strict';

/**
 * 「智能小雨」板块路由
 * - 页面游客可浏览（只能看），所有会话与对话接口必须登录；
 * - POST/DELETE 走站点统一的 CSRF 校验（前端带 X-CSRF-Token）；
 * - /chat 用 SSE 逐块推送：reasoning / tool_call / tool_result / text / error / done。
 */

const express = require('express');
const xiaoyu = require('../xiaoyu');

const router = express.Router();
const VERSION = 'xiaoyu-rag-2.0.0';

function apiLogin(req, res, next) {
  if (!req.user) return res.status(401).json({ ok: false, error: '登录后才能和小雨对话' });
  return next();
}

/* ------------------------------ 页面 ------------------------------ */

router.get('/xiaoyu', (req, res) => {
  res.render('xiaoyu', {
    title: '智能小雨',
    description: '雨弦轻站的站内资料检索助手小雨：只依据本站文章、站点说明、路线知识库与法规库回答问题，并附出处链接。',
    bodyClass: 'xiaoyu-page',
    pageStyles: '/css/xiaoyu.css?v=1.3.0',
    canUse: Boolean(req.user),
    displayName: req.user ? (req.user.displayName || req.user.username) : '',
    tools: xiaoyu.TOOL_META,
    model: xiaoyu.modelName(),
  });
});

/* ------------------------------ 元信息（公开） ------------------------------ */

router.get('/xiaoyu/api/meta', (req, res) => {
  res.json({
    model: xiaoyu.modelName(),
    tools: xiaoyu.TOOL_META.map((t) => t.name),
    version: VERSION,
    persona: '小雨',
    logged_in: Boolean(req.user),
    llm: xiaoyu.hasLLM(),
  });
});

/* ------------------------------ 会话 ------------------------------ */

router.get('/xiaoyu/api/sessions', apiLogin, (req, res) => {
  res.json({ sessions: xiaoyu.listSessions(req.user.id) });
});

router.get('/xiaoyu/api/sessions/:id', apiLogin, (req, res) => {
  const session = xiaoyu.getSession(req.user.id, req.params.id);
  if (!session) return res.status(404).json({ ok: false, error: '会话不存在' });
  return res.json({ messages: xiaoyu.messagesOf(session), title: session.title });
});

router.post('/xiaoyu/api/new', apiLogin, (req, res) => {
  const session = xiaoyu.createSession(req.user.id);
  res.json({ id: session.id });
});

router.delete('/xiaoyu/api/sessions/:id', apiLogin, (req, res) => {
  const ok = xiaoyu.deleteSession(req.user.id, req.params.id);
  if (!ok) return res.status(404).json({ ok: false, error: '会话不存在' });
  return res.json({ ok: true });
});

router.get('/xiaoyu/api/search', apiLogin, (req, res) => {
  res.json({ results: xiaoyu.searchSessions(req.user.id, req.query.q) });
});

router.get('/xiaoyu/api/export/:id', apiLogin, (req, res) => {
  const md = xiaoyu.exportMarkdown(req.user.id, req.params.id);
  if (!md) return res.status(404).json({ ok: false, error: '会话不存在' });
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="xiaoyu-${req.params.id}.md"`);
  return res.send(md);
});

// 兼容前端轮询：站内版本是单人对话，不提供多人在线数据
router.get('/xiaoyu/api/events', apiLogin, (req, res) => {
  res.json({ messages: [], total: 0, online: [] });
});

/* ------------------------------ SSE 对话 ------------------------------ */

router.post('/xiaoyu/api/chat', apiLogin, (req, res) => {
  const text = String((req.body && req.body.text) || '').trim().slice(0, xiaoyu.MAX_TEXT);
  if (!text) return res.status(400).json({ ok: false, error: '消息不能为空' });
  if (!xiaoyu.allow(req.user.id)) {
    return res.status(429).json({ ok: false, error: '问得太快啦，稍等一分钟再继续' });
  }

  const sid = String((req.body && req.body.session_id) || '');
  let session = sid ? xiaoyu.getSession(req.user.id, sid) : null;
  if (!session) session = xiaoyu.createSession(req.user.id);

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  let closed = false;
  req.on('close', () => { closed = true; });
  const send = (payload) => {
    if (!closed && !res.writableEnded) res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  const history = xiaoyu.messagesOf(session);
  const prepared = xiaoyu.prepare(text, history);

  send({ kind: 'reasoning', text: '我先在站内资料里找一找…' });
  for (const run of prepared.toolRuns) {
    send({ kind: 'tool_call', name: run.name, args: run.args });
    send({ kind: 'tool_result', text: run.result });
  }

  (async () => {
    let answer = '';
    const hasSources = prepared.ctx.intent !== 'miss' && prepared.ctx.intent !== 'greet';

    if (xiaoyu.hasLLM() && hasSources) {
      try {
        const system = xiaoyu.systemWithTools(prepared.ctx, prepared.toolRuns);
        for await (const chunk of xiaoyu.llmStream(system, history, text)) {
          if (closed) break;
          answer += chunk;
          send({ kind: 'text', text: chunk });
        }
      } catch (err) {
        send({ kind: 'error', text: '模型服务暂时不可用，已改用站内本地引擎回答' });
      }
      if (!answer.trim()) {
        for (const chunk of xiaoyu.chunkText(xiaoyu.composeAnswer(prepared.ctx, prepared.toolRuns))) {
          if (closed) break;
          answer += chunk;
          send({ kind: 'text', text: chunk });
        }
      }
    } else {
      for (const chunk of xiaoyu.chunkText(xiaoyu.composeAnswer(prepared.ctx, prepared.toolRuns))) {
        if (closed) break;
        answer += chunk;
        send({ kind: 'text', text: chunk });
      }
    }

    if (!answer.trim()) answer = '（这次没生成回答，请再试一次）';
    xiaoyu.appendMessages(session, [
      { role: 'user', content: text, ts: Date.now() },
      { role: 'assistant', content: answer, ts: Date.now() },
    ]);

    const fresh = xiaoyu.getSession(req.user.id, session.id);
    send({
      kind: 'done',
      total: xiaoyu.messagesOf(fresh).length,
      title: fresh.title,
      session_id: session.id,
    });
    if (!res.writableEnded) res.end();
  })().catch((err) => {
    send({ kind: 'error', text: String((err && err.message) || err) });
    if (!res.writableEnded) res.end();
  });
});

module.exports = router;
