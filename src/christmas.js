'use strict';

/** 每年 10 月 25 日（Asia/Shanghai）解锁手势交互圣诞树；CHRISTMAS_DEBUG=1 仅供临时验收 */
function isChristmasDay(date = new Date()) {
  if (process.env.CHRISTMAS_DEBUG === '1') return true;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type) => Number((parts.find((p) => p.type === type) || {}).value || 0);
  return get('month') === 10 && get('day') === 25;
}

module.exports = { isChristmasDay };
