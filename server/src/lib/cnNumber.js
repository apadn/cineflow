/**
 * 中文数字转整数：季集标记里「第二季」「第十集」与阿拉伯数字混用，两处解析都要用。
 */

const DIGITS = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

/** 季数、集数的数字片段，覆盖「二」「十二」「5」这类写法 */
export const CJK_NUM = '[零一二三四五六七八九十百\\d]{1,4}';

export function toCount(value) {
  const t = String(value ?? '').trim();
  if (!t) return null;
  if (/^\d{1,4}$/.test(t)) return Number(t);
  if (t === '十') return 10;
  const ten = t.match(/^([一二三四五六七八九])?十([一二三四五六七八九])?$/);
  if (ten) return (ten[1] ? DIGITS[ten[1]] : 1) * 10 + (ten[2] ? DIGITS[ten[2]] : 0);
  if (/^[零一二三四五六七八九]$/.test(t)) return DIGITS[t];
  return null;
}
