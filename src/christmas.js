'use strict';

/** 每年 12 月 25 日（Asia/Shanghai，圣诞节）解锁手势交互圣诞树；
 *  CHRISTMAS_DEBUG=1 仅供临时验收；CHRISTMAS_NOW 仅供测试注入时钟，线上不设置 */
function gateNow() {
  return process.env.CHRISTMAS_NOW ? new Date(process.env.CHRISTMAS_NOW) : new Date();
}

function shanghaiParts(at) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);
}

function isChristmasDay(date) {
  if (process.env.CHRISTMAS_DEBUG === '1') return true;
  const parts = shanghaiParts(date || gateNow());
  const get = (type) => Number((parts.find((p) => p.type === type) || {}).value || 0);
  return get('month') === 12 && get('day') === 25;
}

/** 当前北京时间日期 YYYY-MM-DD，用作「开放日进站当天首访」标记 */
function christmasDayKey() {
  const parts = shanghaiParts(gateNow());
  const get = (type) => String((parts.find((p) => p.type === type) || {}).value || '');
  return `${get('year')}-${get('month').padStart(2, '0')}-${get('day').padStart(2, '0')}`;
}

/** 弹窗形态的当天标记；与旧版「整页跳转」标记区分，保证形态升级后进站能重新弹一次 */
function christmasPopupKey() {
  return christmasDayKey() + '-popup';
}

module.exports = { isChristmasDay, christmasDayKey, christmasPopupKey };
