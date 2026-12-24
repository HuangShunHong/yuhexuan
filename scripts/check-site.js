'use strict';

// 只读站点检查：不启动服务、不加载 src/db、不写入 data。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const failures = [];

function check(condition, label) {
  console.log((condition ? '  ✓ ' : '  ✗ ') + label);
  if (!condition) failures.push(label);
}

function hash(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function isJpeg(file) {
  const b = fs.readFileSync(file);
  return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9;
}

const dataDir = path.join(ROOT, 'data');
const jsonFiles = fs.readdirSync(dataDir).filter((name) => name.endsWith('.json'));
const before = new Map(jsonFiles.map((name) => [name, hash(path.join(dataDir, name))]));

console.log('\n[1] JSON 语法');
for (const name of jsonFiles) {
  try {
    JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
    check(true, name);
  } catch (err) {
    check(false, name + '：' + err.message);
  }
}
const kaggleFile = path.join(ROOT, 'public/data/kaggle-travel-spots.json');
let spots;
try {
  spots = JSON.parse(fs.readFileSync(kaggleFile, 'utf8')).spots;
  check(Array.isArray(spots), 'public/data/kaggle-travel-spots.json');
} catch (err) {
  check(false, 'public/data/kaggle-travel-spots.json：' + err.message);
}

console.log('\n[2] 景点本地图片');
for (const id of ['yulong-snow-mountain', 'shuhe']) {
  const spot = (spots || []).find((item) => item.id === id);
  check(Boolean(spot && spot.localImg), id + ' 已配置 localImg');
  if (!spot || !spot.localImg) continue;
  const file = path.join(ROOT, 'public', spot.localImg.replace(/^\//, ''));
  check(fs.existsSync(file) && fs.statSync(file).size > 3, id + ' 本地图片存在且非空');
  if (fs.existsSync(file)) {
    const b = fs.readFileSync(file);
    check(b[0] === 0xff && b[1] === 0xd8, id + ' 图片为 JPEG');
  }
}
check(isJpeg(path.join(ROOT, 'public/images/spots/covers/guiyang.jpg')), 'guiyang.jpg 为真正 JPEG');

console.log('\n[3] 打包必需文件');
const packageSource = fs.readFileSync(path.join(ROOT, 'scripts/package.js'), 'utf8');
for (const item of ['data/legal-articles.json', 'data/travel-route-data.json', 'data/settings.json']) {
  check(fs.existsSync(path.join(ROOT, item)) && packageSource.includes("'" + item + "'"), item + ' 存在且显式列入 INCLUDE');
}

console.log('\n[4] 生产数据只读确认');
let changed = false;
for (const [name, digest] of before) {
  if (hash(path.join(dataDir, name)) !== digest) {
    changed = true;
    console.log('  已变化：' + name);
  }
}
check(!changed, '检查前后 data/*.json 哈希一致');

console.log('\n结果：' + (failures.length ? failures.length + ' 项失败' : '全部通过'));
process.exitCode = failures.length ? 1 : 0;
