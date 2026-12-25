'use strict';

const express = require('express');
const db = require('../db');
const models = require('../models');
const utils = require('../utils');
const { renderMarkdown } = require('../markdown');
const { requireLogin } = require('../auth');
const { isChristmasDay, christmasPopupKey } = require('../christmas');

const router = express.Router();

const SITE_URL = (process.env.SITE_URL || 'https://yuhexuan.cn').replace(/\/$/, '');

const actionLimits = new Map();
function tooSoon(key, ms) {
  const now = Date.now();
  const last = actionLimits.get(key) || 0;
  if (now - last < ms) return true;
  actionLimits.set(key, now);
  return false;
}
const limitCleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, last] of actionLimits) {
    if (now - last > 60 * 60 * 1000) actionLimits.delete(key);
  }
}, 10 * 60 * 1000);
if (limitCleanup.unref) limitCleanup.unref();

function render404(res) {
  return res.status(404).render('error', {
    title: '页面走丢了',
    code: 404,
    message: '这条小路上没有灯，要不回首页看看？',
  });
}

/* ------------------------------- 首页 ------------------------------- */

router.get('/', (req, res) => {
  // 开放日：已登录用户「自动登录进站」（Cookie 恢复会话，不经过 /login）当天首次弹出圣诞树弹窗。
  // 会话里的日期标记保证一天只弹一次，叉掉后刷新或再进站都不再打扰，也不影响浏览首页。
  const showChristmas = isChristmasDay() && Boolean(req.user) && req.session.xmasDay !== christmasPopupKey();
  if (showChristmas) req.session.xmasDay = christmasPopupKey();
  const { posts } = models.queryPosts({ pageSize: 6 });
  const stats = models.statsSummary();
  const tags = models.allTags().slice(0, 10);
  const ledger = req.user ? models.ledgerSummary(req.user.id, utils.fmtMonth()) : null;
  const messages = models.publicMessages(3);

  res.render('home', {
    title: null,
    posts,
    stats,
    tags,
    ledger,
    messages,
    showChristmas,
  });
});

/* ------------------------------- 文章 ------------------------------- */

router.get('/posts', (req, res) => {
  const { tag = '', q = '', page = 1, sort = 'new' } = req.query;
  const safeSort = ['hot', 'old'].includes(String(sort)) ? String(sort) : 'new';
  const result = models.queryPosts({
    tag: String(tag),
    q: String(q),
    page: Number(page),
    pageSize: 9,
    sort: safeSort,
  });
  res.render('posts', {
    title: q ? `搜索「${q}」` : tag ? `标签「${tag}」` : '全部文章',
    result,
    tag: String(tag),
    q: String(q),
    sort: safeSort,
    tags: models.allTags(),
  });
});

router.get('/random', (req, res) => {
  const post = models.randomPost();
  if (!post) return render404(res);
  res.redirect(`/post/${encodeURIComponent(post.slug)}`);
});

router.get('/post/:slug', (req, res) => {
  const post = models.postBySlug(req.params.slug);
  if (!post) return render404(res);
  const isAdmin = req.user && req.user.role === 'admin';
  if (post.status !== 'published' && !isAdmin) return render404(res);

  if (post.status === 'published' && !req.session.seen.includes(post.id)) {
    req.session.seen.push(post.id);
    db.update('posts', post.id, { views: Number(post.views || 0) + 1 });
  }

  const { html, toc } = renderMarkdown(post.content || '');
  const comments = models.commentsOfPost(post.id).map((item) => {
    const author = models.findUserById(item.userId);
    return {
      ...item,
      authorName: item.authorName || (author ? author.displayName || author.username : '访客'),
      authorAvatar: author ? author.avatar : '',
    };
  });

  const published = models.publishedPosts();
  const index = published.findIndex((item) => item.id === post.id);
  const prev = index > 0 ? published[index + 1] : null;
  const next = index >= 0 && index < published.length - 1 ? published[index - 1] : null;

  res.render('post', {
    title: post.title,
    post,
    html,
    toc,
    comments,
    prev,
    next,
    related: models.relatedPosts(post, 3),
  });
});

router.post('/post/:slug/comments', requireLogin, (req, res) => {
  const post = models.postBySlug(req.params.slug);
  if (!post) return render404(res);
  const site = models.getSettings();
  if (!site.commentsOpen) {
    req.flash('error', '评论暂时关闭啦。');
    return res.redirect(`/post/${post.slug}#comments`);
  }
  const content = String(req.body.content || '').trim();
  if (content.length < 2 || content.length > 1000) {
    req.flash('error', '评论要写 2 到 1000 个字哦。');
    return res.redirect(`/post/${post.slug}#comments`);
  }
  if (tooSoon(`comment:${req.user.id}`, 12000)) {
    req.flash('error', '评论得太快啦，歇十几秒再发。');
    return res.redirect(`/post/${post.slug}#comments`);
  }
  db.insert('comments', {
    postId: post.id,
    userId: req.user.id,
    authorName: req.user.displayName || req.user.username,
    content,
  });
  req.flash('success', '留言成功，谢谢你路过。');
  res.redirect(`/post/${post.slug}#comments`);
});

/* ------------------------------- 归档 / 标签 ------------------------------- */

router.get('/archive', (req, res) => {
  res.render('archive', {
    title: '归档',
    groups: models.archive(),
    total: models.publishedPosts().length,
  });
});

router.get('/tags', (req, res) => {
  res.render('tags', { title: '标签', tags: models.allTags() });
});

router.get('/tags/:tag', (req, res) => {
  res.redirect(`/posts?tag=${encodeURIComponent(req.params.tag)}`);
});

/* ------------------------------- 关于 / 留言板 ------------------------------- */

/* ---------------------------- 小工具合集 ---------------------------- */

router.get('/tools', (req, res) => {
  res.render('tools', {
    title: '小工具合集',
    description: '计算器、计时器、记事本、记账本，四个顺手的本地小工具。',
    pageScript: '/js/tools.js',
    canUse: Boolean(req.user),
  });
});

/* ------------------------------- 关于 ------------------------------- */

router.get('/about', (req, res) => {
  const site = models.getSettings();
  const { html } = renderMarkdown(site.about || '');
  const skills = String(site.skills || '')
    .split(/[,，、\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 20);
  const links = String(site.links || '')
    .split(/\r?\n/)
    .map((line) => line.split('|').map((item) => item.trim()))
    .filter((parts) => parts.length >= 2 && parts[0] && /^https?:\/\//i.test(parts[1]))
    .slice(0, 12)
    .map(([name, url]) => ({ name: name.slice(0, 30), url: url.slice(0, 200) }));
  res.render('about', {
    title: '关于',
    html,
    skills,
    links,
    stats: models.statsSummary(),
  });
});

/** 回复频率限制：同一用户 8 秒内最多一条，避免刷屏 */
const replyLimiter = new Map();

router.get('/guestbook', (req, res) => {
  res.render('guestbook', {
    title: '留言板',
    messages: models.publicMessages(50),
    mine: req.user ? models.messagesOfUser(req.user.id, 20) : [],
    pageScript: '/js/guestbook.js',
  });
});

/** 给公开留言回复；登录用户可用，站长回复带专属标识 */
router.post('/guestbook/:id/reply', requireLogin, (req, res) => {
  const id = String(req.params.id || '');
  if (!/^[a-z0-9]+$/i.test(id)) {
    return res.status(400).json({ ok: false, message: '留言编号不合法。' });
  }

  const message = db.collection('messages').find((item) => item.id === id);
  if (!message || message.visibility === 'admin') {
    return res.status(404).json({ ok: false, message: '这条留言不存在或不公开。' });
  }

  const content = String(req.body.content || '').trim();
  if (content.length < 2 || content.length > 500) {
    return res.status(400).json({ ok: false, message: '回复要写 2 到 500 个字哦。' });
  }

  const now = Date.now();
  if (now - (replyLimiter.get(req.user.id) || 0) < 8000) {
    return res.status(429).json({ ok: false, message: '回复太频繁了，歇一会儿再发。' });
  }

  const isAdmin = req.user.role === 'admin';
  const anonymous = !isAdmin && Boolean(req.body.anonymous);
  const name = req.user.displayName || req.user.username;
  const reply = {
    id: db.shortId(),
    createdAt: new Date().toISOString(),
    userId: req.user.id,
    name: isAdmin || !anonymous ? name : '匿名',
    role: isAdmin ? 'admin' : 'member',
    anonymous,
    content,
  };

  const replies = Array.isArray(message.replies) ? message.replies.slice() : [];
  replies.push(reply);
  db.update('messages', id, { replies });
  replyLimiter.set(req.user.id, now);

  // 站内通知不回显用户输入，避免注入
  if (message.userId && message.userId !== req.user.id) {
    db.insert('notifications', {
      title: '留言有新回复',
      content: `你在留言板的留言收到了${isAdmin ? '站长' : '一位访客'}的回复，[去留言板看看](/guestbook#message-${id})。`,
      targetUserId: message.userId,
      createdBy: req.user.id,
      readBy: [],
    });
  }

  return res.json({ ok: true, reply, count: replies.length });
});

router.post('/guestbook', requireLogin, (req, res) => {
  const content = String(req.body.content || '').trim();
  const visibility = req.body.visibility === 'admin' ? 'admin' : 'public';
  const anonymous = Boolean(req.body.anonymous);

  if (content.length < 2 || content.length > 500) {
    req.flash('error', '留言要写 2 到 500 个字哦。');
    return res.redirect('/guestbook');
  }
  if (tooSoon(`message:${req.user.id}`, 15000)) {
    req.flash('error', '留言得太快啦，歇十几秒再发。');
    return res.redirect('/guestbook');
  }
  db.insert('messages', {
    userId: req.user.id,
    name: req.user.displayName || req.user.username,
    content,
    anonymous,
    visibility,
  });
  req.flash(
    'success',
    visibility === 'admin' ? '留言已送达站长，只有管理员能看到。' : '留言收到啦，谢谢你来。'
  );
  res.redirect('/guestbook');
});

/* ------------------------------- 搜索 ------------------------------- */

router.get('/search', (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.redirect('/posts');
  res.redirect(`/posts?q=${encodeURIComponent(q)}`);
});

/* ------------------------------- RSS / SEO ------------------------------- */

router.get('/rss.xml', (req, res) => {
  const site = models.getSettings();
  const posts = models.publishedPosts().slice(0, 20);
  // 浏览器直接打开时引导到可读的订阅页；RSS 阅读器拿到真正的 XML。
  const accept = String(req.headers.accept || '');
  if (accept.includes('text/html') && !accept.includes('application/rss+xml')) {
    return res.redirect('/subscribe');
  }
  const items = posts
    .map((post) => {
      const url = `${SITE_URL}/post/${encodeURIComponent(post.slug)}`;
      return `    <item>
      <title>${utils.escapeHtml(post.title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <pubDate>${new Date(post.createdAt).toUTCString()}</pubDate>
      <description>${utils.escapeHtml(post.summary || utils.excerpt(post.content, 100))}</description>
    </item>`;
    })
    .join('\n');
  res.type('application/rss+xml; charset=utf-8').send(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${utils.escapeHtml(site.siteName)}</title>
    <link>${SITE_URL}</link>
    <description>${utils.escapeHtml(site.description)}</description>
    <language>zh-CN</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${items}
  </channel>
</rss>`);
});

router.get('/subscribe', (req, res) => {
  res.render('subscribe', {
    title: '订阅',
    description: '通过 RSS 订阅雨弦轻站的最新文章。',
    posts: models.publishedPosts().slice(0, 8),
    feedUrl: `${SITE_URL}/rss.xml`,
  });
});

router.get('/sitemap', (req, res) => {
  res.render('sitemap-page', {
    title: '站点地图',
    description: '雨弦轻站的全部页面与文章索引。',
    posts: models.publishedPosts(),
  });
});

router.get('/sitemap.xml', (req, res) => {
  const urls = ['/', '/posts', '/archive', '/tags', '/legal', '/tools', '/about', '/guestbook', '/capsule', '/subscribe', '/sitemap'].map(
    (path) => `  <url><loc>${SITE_URL}${path}</loc></url>`
  );
  models.publishedPosts().forEach((post) => {
    urls.push(
      `  <url><loc>${SITE_URL}/post/${encodeURIComponent(post.slug)}</loc><lastmod>${utils.fmtDate(
        post.updatedAt || post.createdAt
      )}</lastmod></url>`
    );
  });
  res.type('application/xml; charset=utf-8').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>`);
});

router.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(`User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n`);
});

module.exports = router;
