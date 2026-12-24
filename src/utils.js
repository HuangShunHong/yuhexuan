'use strict';

const crypto = require('crypto');

const pad = (n) => String(n).padStart(2, '0');

function toDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function fmtDate(value) {
  const date = toDate(value);
  if (!date) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function fmtDateTime(value) {
  const date = toDate(value);
  if (!date) return '';
  return `${fmtDate(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fmtMonth(value) {
  const date = toDate(value) || new Date();
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

function timeAgo(value) {
  const date = toDate(value);
  if (!date) return '';
  const diff = Date.now() - date.getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour} 小时前`;
  const day = Math.floor(hour / 24);
  if (day < 30) return `${day} 天前`;
  return fmtDate(date);
}

/** 粗略估算中文阅读时长（分钟） */
function readingTime(text = '') {
  const zh = (String(text).match(/[\u4e00-\u9fa5]/g) || []).length;
  const en = String(text).replace(/[\u4e00-\u9fa5]/g, ' ').split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(zh / 400 + en / 220));
}

/** 去掉 Markdown 标记，生成摘要 */
function plainText(markdown = '') {
  return String(markdown)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~\-|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function excerpt(markdown = '', length = 120) {
  const text = plainText(markdown);
  if (text.length <= length) return text;
  return text.slice(0, length).trim() + '…';
}

/** 分转元，保留两位小数，带千分位 */
function money(cents = 0) {
  const value = Number(cents) / 100;
  return value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** 数字带千分位 */
function num(value = 0) {
  return Number(value || 0).toLocaleString('zh-CN');
}

/** 「12.30」-> 1230 分 */
function parseAmount(input) {
  const cleaned = String(input == null ? '' : input).replace(/[,，\s¥￥]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 100);
}

function slugify(input = '') {
  const base = String(input)
    .toLowerCase()
    .replace(/['"’]/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return base || 'p-' + crypto.randomBytes(2).toString('hex');
}

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 生成 CSV（带 BOM，Excel 中文不乱码） */
function toCsv(rows) {
  const escapeCell = (cell) => {
    let text = String(cell == null ? '' : cell);
    // 防止 Excel / WPS 把 = + - @ 开头的内容当成公式执行（CSV 注入）
    if (/^[\s]*[=+\-@\t\r]/.test(text)) text = "'" + text;
    return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  };
  return '\ufeff' + rows.map((row) => row.map(escapeCell).join(',')).join('\r\n');
}

function monthRange(month) {
  const [year, mon] = String(month || fmtMonth()).split('-').map(Number);
  const start = new Date(year, mon - 1, 1);
  const end = new Date(year, mon, 1);
  return { start, end, year, month: mon };
}

function lastMonths(count = 6, from = new Date()) {
  const list = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const date = new Date(from.getFullYear(), from.getMonth() - i, 1);
    list.push(`${date.getFullYear()}-${pad(date.getMonth() + 1)}`);
  }
  return list;
}

module.exports = {
  pad,
  fmtDate,
  fmtDateTime,
  fmtMonth,
  timeAgo,
  readingTime,
  plainText,
  excerpt,
  money,
  num,
  parseAmount,
  slugify,
  escapeHtml,
  toCsv,
  monthRange,
  lastMonths,
};
