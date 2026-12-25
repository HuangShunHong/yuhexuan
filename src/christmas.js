'use strict';

/** 每年 12 月 25 日（Asia/Shanghai，圣诞节）解锁手势交互圣诞树；
 *  CHRISTMAS_DEBUG=1 仅供临时验收；CHRISTMAS_NOW 仅供测试注入时钟，线上不设置 */
function isChristmasDay(date) {
  if (process.env.CHRISTMAS_DEBUG === '1') return true;
  const at = date || (process.env.CHRISTMAS_NOW ? new Date(process.env.CHRISTMAS_NOW) : new Date());
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);
  const get = (type) => Number((parts.find((p) => p.type === type) || {}).value || 0);
  return get('month') === 12 && get('day') === 25;
}

module.exports = { isChristmasDay };
