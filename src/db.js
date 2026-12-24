'use strict';

/**
 * 极简 JSON 数据库。
 * - 每个集合一个 JSON 文件，读入后常驻内存；
 * - 写入采用「临时文件 + rename」保证原子性；
 * - 几十毫秒内合并多次写入，避免频繁 IO。
 * 数据量在个人站点规模下完全够用，之后可以平滑替换成 SQLite / MySQL。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', 'data');

fs.mkdirSync(DATA_DIR, { recursive: true });

const cache = new Map();
const dirty = new Map();
let timer = null;

const fileOf = (name) => path.join(DATA_DIR, name + '.json');

function readRaw(name, fallback) {
  if (cache.has(name)) return cache.get(name);
  let value = fallback;
  try {
    let raw = fs.readFileSync(fileOf(name), 'utf8');
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
    if (raw.trim()) value = JSON.parse(raw);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      // 损坏或不可读的数据必须失败关闭，不能用空数据覆盖原文件。
      throw new Error(`[db] 读取 ${name}.json 失败：${err.message}`);
    }
  }
  cache.set(name, value);
  return value;
}

/** 读取集合（数组） */
function collection(name) {
  return readRaw(name, []);
}

/** 读取单对象 */
function object(name, fallback = {}) {
  return readRaw(name, fallback);
}

/** 标记集合/对象已修改，稍后落盘 */
function touch(name) {
  const value = cache.get(name);
  if (value === undefined) return;
  dirty.set(name, value);
  if (!timer) timer = setTimeout(flush, 80);
}

/** 直接设置整个值 */
function put(name, value) {
  cache.set(name, value);
  dirty.set(name, value);
  if (!timer) timer = setTimeout(flush, 80);
}

function flush() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  for (const [name, value] of dirty) {
    const target = fileOf(name);
    const tmp = target + '.tmp';
    try {
      fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, target);
      dirty.delete(name); // 只移除已成功落盘的集合，失败项保留待重试
    } catch (err) {
      console.error(`[db] 写入 ${name}.json 失败：${err.message}`);
    }
  }
  if (dirty.size && !timer) {
    timer = setTimeout(() => {
      timer = null;
      try {
        flush();
      } catch (err) {
        console.error('[db] 重试落盘失败：', err.message);
      }
    }, 1000);
    if (timer.unref) timer.unref();
  }
}

function flushSync() {
  try {
    flush();
  } catch (err) {
    console.error('[db] 落盘失败：', err.message);
  }
}

process.on('exit', flushSync);
process.on('SIGINT', () => {
  flushSync();
  process.exit(0);
});
process.on('SIGTERM', () => {
  flushSync();
  process.exit(0);
});

const shortId = () => Date.now().toString(36) + crypto.randomBytes(3).toString('hex');

function insert(name, doc) {
  const list = collection(name);
  const row = { id: shortId(), createdAt: new Date().toISOString(), ...doc };
  list.unshift(row);
  touch(name);
  return row;
}

function update(name, id, patch) {
  const list = collection(name);
  const row = list.find((item) => item.id === id);
  if (!row) return null;
  Object.assign(row, patch, { updatedAt: new Date().toISOString() });
  touch(name);
  return row;
}

function remove(name, id) {
  const list = collection(name);
  const index = list.findIndex((item) => item.id === id);
  if (index === -1) return false;
  list.splice(index, 1);
  touch(name);
  return true;
}

module.exports = {
  DATA_DIR,
  collection,
  object,
  touch,
  put,
  insert,
  update,
  remove,
  flush,
  flushSync,
  shortId,
};


