'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, '_tmp', 'build', 'yuhexuan-site');

const INCLUDE = [
  'server.js', 'package.json', '.npmrc', '.gitignore', 'README.md',
  'src', 'views', 'public', 'deploy', 'docs',
  'data/legal-articles.json', 'data/travel-route-data.json', 'data/settings.json',
];
const SKIP_FILES = new Set(['.DS_Store']);

function copy(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const name of fs.readdirSync(src)) {
      if (SKIP_FILES.has(name)) continue;
      if (src.endsWith(path.join('public', 'uploads'))) {
        if (name === '.gitkeep') fs.writeFileSync(path.join(dest, name), '');
        continue;
      }
      copy(path.join(src, name), path.join(dest, name));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

for (const item of INCLUDE) {
  const src = path.join(ROOT, item);
  if (!fs.existsSync(src)) {
    if (item.startsWith('data/')) throw new Error(`缺少必需数据文件：${item}`);
    continue;
  }
  copy(src, path.join(OUT, item));
}

// 保证上传目录存在
fs.mkdirSync(path.join(OUT, 'public', 'uploads'), { recursive: true });
fs.writeFileSync(path.join(OUT, 'public', 'uploads', '.gitkeep'), '');

console.log('打包目录已生成：', OUT);

let files = 0;
let bytes = 0;
(function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) walk(full);
    else {
      files += 1;
      bytes += stat.size;
    }
  }
})(OUT);
console.log(`共 ${files} 个文件，${(bytes / 1024).toFixed(0)} KB`);
