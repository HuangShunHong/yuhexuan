'use strict';

const app = require('./src/app');
const db = require('./src/db');
const monitor = require('./src/monitor');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const server = app.listen(PORT, HOST, () => {
  console.log('');
  console.log('  🌙  雨弦轻站 已启动');
  console.log(`     本地地址：http://127.0.0.1:${PORT}`);
  console.log(`     数据目录：${db.DATA_DIR}`);
  console.log('');
  monitor.start();
});

function shutdown(signal) {
  console.log(`\n[${signal}] 正在保存数据并退出…`);
  db.flushSync();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports = server;
