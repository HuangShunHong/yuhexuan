'use strict';

/**
 * 用无头 Edge / Chrome 的 CDP 接口给站点截图（本地视觉验收用）。
 * 用法：node scripts/shots.js
 * 环境变量：BASE / CDP_PORT / OUT / SESSION_COOKIE
 */

const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE || 'http://127.0.0.1:3000';
const CDP_PORT = process.env.CDP_PORT || '9333';
const OUT = process.env.OUT || path.join(__dirname, '..', '_tmp', 'shots');
const COOKIE = process.env.SESSION_COOKIE || '';

const PAGES = [
  { name: 'home', path: '/', width: 1440, height: 1100 },
  { name: 'home-dark', path: '/', dark: true },
  { name: 'posts', path: '/posts' },
  { name: 'post', path: '/post/hello-yuhexuan' },
  { name: 'archive', path: '/archive' },
  { name: 'about', path: '/about' },
  { name: 'guestbook', path: '/guestbook' },
  { name: 'ledger', path: '/ledger', auth: true },
  { name: 'admin', path: '/admin', auth: true },
  { name: 'admin-editor', path: '/admin/posts/new', auth: true },
  { name: 'admin-users', path: '/admin/users', auth: true },
  { name: 'profile', path: '/profile', auth: true },
  { name: 'ruankao', path: '/ruankao', auth: true },
  { name: 'travel', path: '/travel', auth: true },
  { name: 'subscribe', path: '/subscribe' },
  { name: 'sitemap', path: '/sitemap' },
  { name: 'travel-map', path: '/travel/map', auth: true },
  { name: 'travel-areas', path: '/travel/areas', auth: true },
  { name: 'travel-map-mobile', path: '/travel/map', width: 390, height: 844, mobile: true, auth: true },
  { name: 'notifications', path: '/notifications', auth: true },
  { name: 'admin-notifications', path: '/admin/notifications', auth: true },
  { name: 'admin-travel', path: '/admin/travel', auth: true },
  { name: 'home-mobile', path: '/', width: 390, height: 844, mobile: true },
  { name: 'ledger-mobile', path: '/ledger', width: 390, height: 844, mobile: true, auth: true },
  { name: 'admin-mobile', path: '/admin', width: 390, height: 844, mobile: true, auth: true },
  { name: 'post-mobile', path: '/post/hello-yuhexuan', width: 390, height: 844, mobile: true },
  { name: 'login-guest', path: '/login', noauth: true },
  { name: 'register-guest', path: '/register', noauth: true },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForDevtools() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      if (res.ok) return await res.json();
    } catch (err) {
      /* retry */
    }
    await sleep(400);
  }
  throw new Error('DevTools 端口没有就绪');
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch (err) {
        return;
      }
      if (msg.id) {
        const item = this.pending.get(msg.id);
        if (!item) return;
        this.pending.delete(msg.id);
        if (msg.error) item.reject(new Error(msg.error.message));
        else item.resolve(msg.result);
      } else if (msg.method) {
        (this.listeners.get(msg.method) || []).forEach((fn) => fn(msg.params));
      }
    });
  }

  send(method, params = {}) {
    this.id += 1;
    const id = this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error('CDP 超时: ' + method));
        }
      }, 30000);
    });
  }

  once(method, timeout = 20000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('等待事件超时: ' + method)), timeout);
      const fn = (params) => {
        clearTimeout(timer);
        const list = this.listeners.get(method) || [];
        this.listeners.set(
          method,
          list.filter((item) => item !== fn)
        );
        resolve(params);
      };
      this.listeners.set(method, [...(this.listeners.get(method) || []), fn]);
    });
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const info = await waitForDevtools();
  console.log('DevTools:', info.Browser);

  const createRes = await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`, { method: 'PUT' });
  const target = await createRes.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  const cdp = new CDP(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Emulation.setEmulatedMedia', { features: [] });

  if (COOKIE) {
    await cdp.send('Network.setCookie', {
      name: 'yxsid',
      value: COOKIE,
      url: BASE + '/',
      path: '/',
      httpOnly: true,
    });
  }

  const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
  const pages = only ? PAGES.filter((item) => only.has(item.name)) : PAGES;

  for (const page of pages) {
    const width = page.width || 1440;
    const height = page.height || 1000;
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: Boolean(page.mobile),
    });
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: Boolean(page.mobile) });
    if (page.noauth) {
      await cdp.send('Network.clearBrowserCookies');
    } else if (COOKIE) {
      await cdp.send('Network.setCookie', {
        name: 'yxsid',
        value: COOKIE,
        url: BASE + '/',
        path: '/',
        httpOnly: true,
      });
    }
    await cdp.send('Emulation.setEmulatedMedia', {
      media: 'screen',
      features: page.dark ? [{ name: 'prefers-color-scheme', value: 'dark' }] : [],
    });
    if (page.dark) {
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
        source: "try{localStorage.setItem('yx-theme','dark')}catch(e){}",
      });
    } else {
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
        source: "try{localStorage.removeItem('yx-theme')}catch(e){}",
      });
    }

    const loaded = cdp.once('Page.loadEventFired');
    await cdp.send('Page.navigate', { url: BASE + page.path });
    await loaded.catch(() => {});
    await sleep(1100);

    const metrics = await cdp.send('Page.getLayoutMetrics');
    const content = metrics.cssContentSize || metrics.contentSize;
    const fullHeight = Math.min(Math.ceil(content.height), 8000);
    const shot = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width, height: fullHeight, scale: 1 },
    });
    const file = path.join(OUT, page.name + '.png');
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    console.log(`${page.name.padEnd(14)} ${width}x${fullHeight}  ${path.basename(file)}`);
  }

  ws.close();
}

main().catch((err) => {
  console.error('截图失败：', err.message);
  process.exit(1);
});
