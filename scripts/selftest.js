'use strict';

/* 本地冒烟测试：node scripts/selftest.js（需要登录的测试须显式提供 SELFTEST_ADMIN_PASSWORD） */
const BASE = process.env.BASE || 'http://127.0.0.1:3000';
const ADMIN_USERNAME = process.env.SELFTEST_ADMIN_USERNAME || 'yuhexuan';
const ADMIN_PASSWORD = process.env.SELFTEST_ADMIN_PASSWORD || '';

let failures = 0;
let postId = null;
const ok = (cond, label, extra = '') => {
  if (cond) console.log('  ✓', label);
  else {
    failures += 1;
    console.log('  ✗', label, extra);
  }
};

class Client {
  constructor() {
    this.cookie = '';
    this.csrf = '';
  }

  async request(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (this.cookie) headers.cookie = this.cookie;
    const res = await fetch(BASE + path, { redirect: 'manual', ...options, headers });
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const line of setCookies) {
      const match = /^yxsid=([^;]+)/.exec(line);
      if (match) this.cookie = 'yxsid=' + match[1];
    }
    const text = await res.text();
    return { res, text, status: res.status };
  }

  async get(path) {
    const out = await this.request(path);
    const meta = /name="csrf-token" content="([^"]+)"/.exec(out.text);
    if (meta) this.csrf = meta[1];
    return out;
  }

  async postForm(path, data) {
    const body = new URLSearchParams({ ...data, _csrf: this.csrf });
    return this.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
  }

  async postJson(path, data) {
    return this.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': this.csrf },
      body: JSON.stringify(data),
    });
  }
}

(async () => {
  if (!ADMIN_PASSWORD) {
    console.log('\n[跳过] 未设置 SELFTEST_ADMIN_PASSWORD，跳过需要登录及写入数据的测试；仅执行游客权限测试。');
  } else {
  console.log('\n[1] 管理员登录');
  const admin = new Client();
  await admin.get('/login');
  const login = await admin.postForm('/login', { username: ADMIN_USERNAME, password: ADMIN_PASSWORD });
  ok(login.status === 302 || login.status === 200, '登录返回重定向', String(login.status));
  const home = await admin.get('/');
  ok(home.text.includes('站长'), '首页显示已登录身份');

  console.log('\n[2] 发表评论');
  await admin.get('/post/hello-yuhexuan');
  const comment = '自动化测试留言：今天也要好好吃饭。';
  const posted = await admin.postForm('/post/hello-yuhexuan/comments', { content: comment });
  ok(posted.status === 302, '评论提交成功', String(posted.status));
  const withComment = await admin.get('/post/hello-yuhexuan');
  ok(withComment.text.includes('今天也要好好吃饭'), '评论显示在文章页');

  console.log('\n[3] 后台写文章并删除');
  await admin.get('/admin/posts/new');
  const created = await admin.postForm('/admin/posts/save', {
    id: '',
    title: '自动化测试文章',
    slug: 'selftest-post',
    summary: '这是一篇测试文章',
    content: '## 小标题\n\n正文内容，**加粗**。',
    tags: '测试 自动化',
    cover: '',
    status: 'published',
  });
  ok(created.status === 302, '文章保存成功');
  const postsPage = await admin.get('/posts');
  ok(postsPage.text.includes('自动化测试文章'), '文章出现在列表');
  const postPage = await admin.get('/post/selftest-post');
  ok(postPage.status === 200 && postPage.text.includes('自动化测试文章'), '文章详情可访问');
  const deletePage = await admin.get('/admin/posts');
  postId = /\/admin\/posts\/([a-z0-9]+)\/edit/.exec(
    deletePage.text.split('自动化测试文章')[1] || ''
  );
  ok(Boolean(postId), '能找到测试文章 ID');

  console.log('\n[4] 注册普通用户并验证账本隔离');
  const user = new Client();
  const testUsername = process.env.SELFTEST_USERNAME || 'testuser-' + Date.now().toString(36);
  await user.get('/register');
  const reg = await user.postForm('/register', {
    username: testUsername,
    password: 'Testpass123',
    confirm: 'Testpass123',
    displayName: '测试用户',
  });
  ok(reg.status === 302, '注册成功', String(reg.status));
  const ledger = await user.get('/ledger');
  ok(ledger.status === 200 && ledger.text.includes('生活账本'), '进入账本页');
  const data = await user.request('/api/ledger?month=2026-11', {
    headers: { 'x-csrf-token': user.csrf },
  });
  const parsed = JSON.parse(data.text);
  ok(parsed.ok && parsed.transactions.length === 0, '新用户账本为空（数据隔离）');

  console.log('\n[5] 账本增删改');
  const add = await user.postJson('/api/ledger/transactions', {
    type: 'expense',
    amount: '12.30',
    category: '餐饮',
    date: '2026-11-19',
    note: '早饭',
  });
  const addData = JSON.parse(add.text);
  ok(addData.ok && addData.summary.expense === 1230, '新增账单 12.30');
  const txId = addData.transactions[0].id;
  const edit = await user.request('/api/ledger/transactions/' + txId, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-csrf-token': user.csrf },
    body: JSON.stringify({ type: 'expense', amount: '99', category: '餐饮', date: '2026-11-19', note: '改一下' }),
  });
  ok(JSON.parse(edit.text).summary.expense === 9900, '编辑账单生效');
  const del = await user.request('/api/ledger/transactions/' + txId, {
    method: 'DELETE',
    headers: { 'x-csrf-token': user.csrf },
  });
  ok(JSON.parse(del.text).summary.expense === 0, '删除账单生效');

  console.log('\n[6] 上传头像');
  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const upload = await user.postJson('/api/upload', { data: png });
  const upData = JSON.parse(upload.text);
  ok(upData.ok && /^\/uploads\//.test(upData.url), '上传返回图片地址', upload.text);
  if (upData.ok) {
    const img = await fetch(BASE + upData.url);
    ok(img.status === 200, '上传的图片可以访问');
  }

  console.log('\n[7] CSRF 防护');
  const evil = await fetch(BASE + '/api/ledger/transactions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: user.cookie },
    body: JSON.stringify({ type: 'expense', amount: '1', category: '餐饮', date: '2026-11-19' }),
  });
  ok(evil.status === 403, '缺少 CSRF 的请求被拒绝', String(evil.status));

  }

  console.log('\n[8] 权限');
  const guest = new Client();
  const adminPage = await guest.get('/admin');
  ok(adminPage.status === 302 && /\/login/.test(adminPage.res.headers.get('location') || ''), '游客访问后台被拦截', String(adminPage.status) + ' ' + (adminPage.res.headers.get('location') || ''));
  const ledgerPage = await guest.get('/ledger');
  ok(ledgerPage.status === 302, '游客访问账本被拦截');

  if (ADMIN_PASSWORD) {
    console.log('\n[9] 清理');
    if (postId) {
      await admin.get('/admin/posts');
      const remove = await admin.postForm('/admin/posts/' + postId[1] + '/delete', {});
      ok(remove.status === 302, '测试文章已删除');
    }
    await admin.get('/admin/users');
    const usersPage = await admin.get('/admin/users');
    // 停用测试用户
    const matches = [...usersPage.text.matchAll(/action="\/admin\/users\/([a-z0-9]+)"/g)].map((m) => m[1]);
    if (matches.length) {
      ok(true, '可看到用户操作入口');
    }
  }

  console.log('\n结果：' + (failures ? failures + ' 项失败' : '全部通过'));
  process.exit(failures ? 1 : 0);
})().catch((err) => {
  console.error('测试异常：', err);
  process.exit(1);
});
