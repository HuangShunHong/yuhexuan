'use strict';

const db = require('./db');
const { fmtMonth, monthRange, lastMonths } = require('./utils');

const coll = (name) => db.collection(name);

/* ------------------------------------------------------------------ */
/* 站点设置                                                             */
/* ------------------------------------------------------------------ */

const DEFAULT_SETTINGS = {
  siteName: '雨弦轻站',
  tagline: '把日子写成诗，把心事记成账',
  description: '雨弦的个人小站：写字、记账、收藏生活里细碎的光。',
  heroKicker: 'YUXUAN · LIGHT STATION',
  heroTitle: '雨弦轻站',
  heroLead:
    '这里是我的小小角落。写下想说的话，记下每一笔收支，把日复一日的琐碎，慢慢过成喜欢的样子。',
  about:
    '## 关于我\n\n你好，我是**雨弦**，一个喜欢在傍晚散步、在雨天写字的人。\n\n雨弦轻站是我的个人博客，也是我的生活账本：把想说的话写下来，把每一笔收支记清楚，留住生活里细碎的光。\n\n- 喜欢：傍晚、雨天、手冲咖啡、慢慢走路\n- 正在做：把日子过轻一点\n\n想聊聊天的话，去[留言板](/guestbook)坐坐吧。',
  icp: '',
  footerNote: '愿你我都在自己的节奏里，慢慢生长。',
  email: '',
  github: '',
  since: '2026',
  location: '',
  occupation: '',
  statusText: '',
  skills: '',
  links: '',
  allowRegister: true,
  commentsOpen: true,
  stats: { visits: 0, startedAt: new Date().toISOString() },
};

let settingsCache = null;

function getSettings() {
  if (settingsCache) return settingsCache;
  const saved = db.object('settings', {});
  settingsCache = {
    ...DEFAULT_SETTINGS,
    ...saved,
    stats: { ...DEFAULT_SETTINGS.stats, ...(saved.stats || {}) },
  };
  // 保证内存缓存与落盘对象是同一个引用，后续 touch 才能生效
  db.put('settings', settingsCache);
  return settingsCache;
}

function saveSettings(patch) {
  const next = { ...getSettings(), ...patch };
  db.put('settings', next);
  settingsCache = next;
  return next;
}

/* ------------------------------------------------------------------ */
/* 用户                                                                */
/* ------------------------------------------------------------------ */

function findUserByUsername(username) {
  const name = String(username || '').trim().toLowerCase();
  return coll('users').find((user) => String(user.username).toLowerCase() === name) || null;
}

function findUserById(id) {
  return coll('users').find((user) => user.id === id) || null;
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    role: user.role,
    avatar: user.avatar || '',
    bio: user.bio || '',
    createdAt: user.createdAt,
  };
}

/* ------------------------------------------------------------------ */
/* 文章                                                                */
/* ------------------------------------------------------------------ */

const postSort = (a, b) => {
  if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
  return new Date(b.createdAt) - new Date(a.createdAt);
};

function allPosts() {
  return coll('posts').slice().sort(postSort);
}

function publishedPosts() {
  return allPosts().filter((post) => post.status === 'published');
}

function postBySlug(slug) {
  return coll('posts').find((post) => post.slug === slug) || null;
}

function postById(id) {
  return coll('posts').find((post) => post.id === id) || null;
}

function queryPosts({ tag, q, page = 1, pageSize = 9, sort = 'new' } = {}) {
  let list = publishedPosts();
  if (tag) list = list.filter((post) => (post.tags || []).includes(tag));
  if (q) {
    const keyword = String(q).trim().toLowerCase();
    list = list.filter((post) =>
      [post.title, post.summary, post.content, (post.tags || []).join(' ')]
        .join(' ')
        .toLowerCase()
        .includes(keyword)
    );
  }
  if (sort === 'hot') list = list.slice().sort((a, b) => (b.views || 0) - (a.views || 0));
  else if (sort === 'old') list = list.slice().reverse();
  const total = list.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, Number(page) || 1), pages);
  const start = (current - 1) * pageSize;
  return {
    posts: list.slice(start, start + pageSize),
    total,
    page: current,
    pages,
    pageSize,
  };
}

function relatedPosts(post, limit = 3) {
  const tags = new Set(post.tags || []);
  return publishedPosts()
    .filter((item) => item.id !== post.id)
    .map((item) => ({
      post: item,
      score: (item.tags || []).filter((tag) => tags.has(tag)).length,
    }))
    .sort((a, b) => b.score - a.score || new Date(b.post.createdAt) - new Date(a.post.createdAt))
    .slice(0, limit)
    .map((item) => item.post);
}

function allTags() {
  const map = new Map();
  publishedPosts().forEach((post) => {
    (post.tags || []).forEach((tag) => {
      map.set(tag, (map.get(tag) || 0) + 1);
    });
  });
  return [...map.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function archive() {
  const months = new Map();
  publishedPosts().forEach((post) => {
    const date = new Date(post.createdAt);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(post);
  });
  const years = new Map();
  [...months.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .forEach(([key, posts]) => {
      const [year, month] = key.split('-');
      if (!years.has(year)) years.set(year, []);
      years.get(year).push({ key, month: Number(month), posts });
    });
  return [...years.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, groups]) => ({
      year,
      count: groups.reduce((sum, group) => sum + group.posts.length, 0),
      months: groups,
    }));
}

function randomPost() {
  const list = publishedPosts();
  return list.length ? list[Math.floor(Math.random() * list.length)] : null;
}

function popularPosts(limit = 5) {
  return publishedPosts()
    .slice()
    .sort((a, b) => (b.views || 0) - (a.views || 0))
    .slice(0, limit);
}

function statsSummary() {
  const posts = publishedPosts();
  const words = posts.reduce((sum, post) => sum + String(post.content || '').length, 0);
  const tags = allTags();
  return {
    posts: posts.length,
    words,
    tags: tags.length,
    comments: coll('comments').length,
  };
}

/* ------------------------------------------------------------------ */
/* 评论 / 留言                                                          */
/* ------------------------------------------------------------------ */

function commentsOfPost(postId) {
  return coll('comments')
    .filter((item) => item.postId === postId)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
}

function latestComments(limit = 6) {
  return coll('comments')
    .slice()
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, limit);
}

function latestMessages(limit = 20) {
  return coll('messages')
    .slice()
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, limit);
}

/** 公开留言：排除「仅管理员可见」 */
function publicMessages(limit = 50) {
  return latestMessages(200)
    .filter((item) => item.visibility !== 'admin')
    .slice(0, limit);
}

/** 某个用户自己的留言（包括仅管理员可见的） */
function messagesOfUser(userId, limit = 30) {
  return coll('messages')
    .filter((item) => item.userId === userId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, limit);
}

/* ------------------------------------------------------------------ */
/* 站内通知                                                            */
/* ------------------------------------------------------------------ */

function notificationsFor(userId) {
  return coll('notifications')
    .filter((item) => {
      if (Array.isArray(item.targetUserIds) && item.targetUserIds.length) {
        return item.targetUserIds.includes(userId);
      }
      return !item.targetUserId || item.targetUserId === userId;
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function unreadNotifications(userId) {
  return notificationsFor(userId).filter(
    (item) => !Array.isArray(item.readBy) || !item.readBy.includes(userId)
  ).length;
}

function markNotificationsRead(userId) {
  let changed = 0;
  notificationsFor(userId).forEach((item) => {
    if (!Array.isArray(item.readBy)) item.readBy = [];
    if (!item.readBy.includes(userId)) {
      item.readBy.push(userId);
      changed += 1;
    }
  });
  if (changed) db.touch('notifications');
  return changed;
}

/* ------------------------------------------------------------------ */
/* 账本                                                                */
/* ------------------------------------------------------------------ */

const DEFAULT_EXPENSE = [
  ['餐饮', '#f2789f'],
  ['交通', '#7aa6e8'],
  ['购物', '#b98cf0'],
  ['居住', '#f0b866'],
  ['娱乐', '#63c6b0'],
  ['医疗', '#e88787'],
  ['学习', '#8ec46a'],
  ['人情', '#e0a3c8'],
  ['其他', '#a7a1b5'],
];

const DEFAULT_INCOME = [
  ['工资', '#3f9d7a'],
  ['奖金', '#63c6b0'],
  ['兼职', '#7aa6e8'],
  ['理财', '#b98cf0'],
  ['红包', '#f2789f'],
  ['其他', '#a7a1b5'],
];

const PALETTE = ['#f2789f', '#7aa6e8', '#b98cf0', '#f0b866', '#63c6b0', '#e88787', '#8ec46a', '#e0a3c8'];

function ensureCategories(userId) {
  const list = coll('categories');
  const mine = list.filter((item) => item.userId === userId);
  if (mine.length) return mine;
  const created = [];
  DEFAULT_EXPENSE.forEach(([name, color]) => {
    created.push(
      db.insert('categories', { userId, name, type: 'expense', color })
    );
  });
  DEFAULT_INCOME.forEach(([name, color]) => {
    created.push(
      db.insert('categories', { userId, name, type: 'income', color })
    );
  });
  return created;
}

function categoriesOf(userId) {
  return ensureCategories(userId).filter((item) => item.userId === userId);
}

function categoryColor(userId, name) {
  const found = coll('categories').find((item) => item.userId === userId && item.name === name);
  if (found) return found.color;
  let hash = 0;
  for (let i = 0; i < String(name).length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) % 997;
  return PALETTE[hash % PALETTE.length];
}

function transactionsOf(userId, month) {
  return coll('transactions')
    .filter((item) => item.userId === userId)
    .filter((item) => !month || String(item.date).startsWith(month))
    .sort((a, b) => (a.date === b.date ? new Date(b.createdAt) - new Date(a.createdAt) : b.date.localeCompare(a.date)));
}

function ledgerSummary(userId, month) {
  const list = transactionsOf(userId, month);
  let income = 0;
  let expense = 0;
  let incomeCount = 0;
  let expenseCount = 0;
  const byCategory = new Map();
  list.forEach((tx) => {
    const amount = Number(tx.amount) || 0;
    if (tx.type === 'income') {
      income += amount;
      incomeCount += 1;
    } else {
      expense += amount;
      expenseCount += 1;
    }
    const key = `${tx.type}:${tx.category}`;
    const row = byCategory.get(key) || { type: tx.type, name: tx.category, amount: 0, count: 0 };
    row.amount += amount;
    row.count += 1;
    byCategory.set(key, row);
  });
  const budgetRow = coll('budgets').find((item) => item.userId === userId && item.month === month);
  const budget = budgetRow ? Number(budgetRow.amount) || 0 : 0;
  return {
    month,
    income,
    expense,
    incomeCount,
    expenseCount,
    balance: income - expense,
    budget,
    budgetLeft: budget ? Math.max(0, budget - expense) : 0,
    budgetPercent: budget ? Math.min(100, Math.round((expense / budget) * 100)) : 0,
    count: list.length,
    categories: [...byCategory.values()].map((row) => ({
      ...row,
      color: categoryColor(userId, row.name),
      percent: (row.type === 'expense' ? expense : income)
        ? Math.round((row.amount / (row.type === 'expense' ? expense : income)) * 100)
        : 0,
    })).sort((a, b) => b.amount - a.amount),
    recent: list.slice(0, 8),
  };
}

function trend(userId, months = 6) {
  const list = lastMonths(months);
  return list.map((month) => {
    const txs = transactionsOf(userId, month);
    const income = txs.filter((tx) => tx.type === 'income').reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
    const expense = txs.filter((tx) => tx.type === 'expense').reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
    return { month, income, expense };
  });
}

function categoryUsage(userId, name) {
  return coll('transactions').filter((item) => item.userId === userId && item.category === name).length;
}

/* ------------------------------------------------------------------ */
/* 时光信箱                                                            */
/* ------------------------------------------------------------------ */

const CAPSULE_COLL = 'capsules';

/**
 * 惰性解封：sealed 且已过 openAt 时落库为 opened，返回有效状态字符串。
 * 不写定时任务、不加 cron，服务器重启不会丢解封进度。
 */
function effectiveStatus(capsule) {
  if (!capsule) return null;
  if (capsule.status === 'sealed' && new Date(capsule.openAt).getTime() <= Date.now()) {
    db.update(CAPSULE_COLL, capsule.id, {
      status: 'opened',
      openedAt: capsule.openAt,
      readCount: Number(capsule.readCount || 0),
    });
    return 'opened';
  }
  return capsule.status;
}

/** 归属与可见性判定：未到期正文绝不进入返回值，非作者绝不获得 ownerId */
function visibleCapsuleTo(capsule, user) {
  if (!capsule) return null;
  const status = effectiveStatus(capsule);
  if (status === 'rejected' || status === 'removed') return null;

  const base = {
    id: capsule.id,
    scope: capsule.scope,
    title: capsule.title,
    ownerName: capsule.scope === 'public' && capsule.anonymous ? '匿名访客' : capsule.ownerName,
    anonymous: Boolean(capsule.anonymous),
    sealedAt: capsule.sealedAt,
    openAt: capsule.openAt,
    status,
    openedAt: capsule.openedAt || null,
    readCount: Number(capsule.readCount || 0),
    createdAt: capsule.createdAt,
    updatedAt: capsule.updatedAt,
    content: null,
  };

  if (capsule.scope === 'private') {
    if (!user) return null;
    const isOwner = capsule.ownerId === user.id;
    const isAdmin = user.role === 'admin';
    if (!isOwner && !isAdmin) return null;
    if (status === 'opened') base.content = capsule.content || '';
    if (isOwner) base.ownerId = capsule.ownerId;
    return base;
  }

  if (status === 'opened') base.content = capsule.content || '';
  return base;
}

function capsuleById(id) {
  return db.collection(CAPSULE_COLL).find((item) => item.id === id) || null;
}

function capsulesOfUser(userId) {
  return db.collection(CAPSULE_COLL)
    .filter((item) => item.scope === 'private' && item.ownerId === userId && item.status !== 'removed')
    .map((item) => {
      effectiveStatus(item);
      return item;
    })
    .sort((a, b) => new Date(a.openAt) - new Date(b.openAt));
}

function pendingPublicCapsules() {
  return db.collection(CAPSULE_COLL)
    .filter((item) => item.scope === 'public' && item.status === 'pending')
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
}

function publicCapsules({ limit = 50 } = {}) {
  return db.collection(CAPSULE_COLL)
    .filter((item) => item.scope === 'public')
    .map((item) => {
      effectiveStatus(item);
      return item;
    })
    .filter((item) => item.status === 'opened')
    .sort((a, b) => new Date(b.openAt) - new Date(a.openAt))
    .slice(0, limit);
}

function allCapsules() {
  return db.collection(CAPSULE_COLL).slice().map((item) => {
    effectiveStatus(item);
    return item;
  });
}

function createCapsule(doc) {
  return db.insert(CAPSULE_COLL, doc);
}

function sealCapsule(doc, adminUserId = null) {
  if (!doc || doc.scope !== 'public' || doc.status !== 'pending') return null;
  return db.update(CAPSULE_COLL, doc.id, {
    status: 'sealed',
    reviewedAt: new Date().toISOString(),
    reviewedBy: adminUserId,
  });
}

function openCapsule(doc, openedById = null) {
  if (!doc || doc.scope !== 'private') return null;
  if (doc.status === 'opened') return doc; // 重复拆封幂等
  if (doc.status !== 'sealed') return null;
  return db.update(CAPSULE_COLL, doc.id, {
    status: 'opened',
    openedAt: new Date().toISOString(),
    openedBy: openedById,
    readCount: Number(doc.readCount || 0) + 1,
  });
}

function reviewCapsule(doc, action, adminUserId) {
  if (!doc || doc.scope !== 'public') return null;
  if (action === 'approve') return sealCapsule(doc, adminUserId);
  if (action === 'reject') {
    if (doc.status !== 'pending') return null;
    return db.update(CAPSULE_COLL, doc.id, {
      status: 'rejected',
      reviewedAt: new Date().toISOString(),
      reviewedBy: adminUserId,
    });
  }
  return null;
}

function removeCapsule(doc) {
  if (!doc || !['pending', 'sealed'].includes(doc.status)) return null;
  return db.update(CAPSULE_COLL, doc.id, { status: 'removed' });
}

module.exports = {
  DEFAULT_SETTINGS,
  getSettings,
  saveSettings,
  findUserByUsername,
  findUserById,
  publicUser,
  allPosts,
  publishedPosts,
  postBySlug,
  postById,
  queryPosts,
  relatedPosts,
  allTags,
  archive,
  randomPost,
  popularPosts,
  statsSummary,
  commentsOfPost,
  latestComments,
  latestMessages,
  publicMessages,
  messagesOfUser,
  notificationsFor,
  unreadNotifications,
  markNotificationsRead,
  ensureCategories,
  categoriesOf,
  categoryColor,
  transactionsOf,
  ledgerSummary,
  trend,
  categoryUsage,
  monthRange,
  fmtMonth,
  effectiveStatus,
  visibleCapsuleTo,
  capsuleById,
  capsulesOfUser,
  pendingPublicCapsules,
  publicCapsules,
  allCapsules,
  createCapsule,
  sealCapsule,
  openCapsule,
  reviewCapsule,
  removeCapsule,
};
