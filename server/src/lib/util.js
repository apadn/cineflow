import crypto from 'node:crypto';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const uid = (len = 8) =>
  crypto.randomBytes(16).toString('hex').slice(0, len);

export function formatBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), units.length - 1);
  const v = n / Math.pow(1024, i);
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/** 清理 Windows / SMB / Linux 都不接受的文件名字符 */
export function safeName(input, { maxLength = 180 } = {}) {
  let out = String(input ?? '')
    .replace(/[\/\\:*?"<>|]/g, ' ')
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    // Windows 不允许文件名以点或空格结尾
    .replace(/[. ]+$/g, '');
  if (!out) out = 'Untitled';
  if (out.length > maxLength) out = out.slice(0, maxLength).trim();
  return out;
}

export function normalizeForMatch(str) {
  return String(str ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g, '')
    .trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[b.length];
}

/** 续集 / 分部后缀：2、II、Part 2、Season 2 这类才是同一片的续作，普通词缀不算 */
const SEQUEL_SUFFIX = /^(?:\d{1,2}|[ivx]{1,4}|part(?:[ivx]{1,4}|\d{1,2})|pt\d{1,2}|season\d{1,2})$/;

/** 0 ~ 1 的相似度，兼顾子串包含与编辑距离 */
export function similarity(a, b) {
  const x = normalizeForMatch(a);
  const y = normalizeForMatch(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const dist = levenshtein(x, y);
  const base = Math.max(0, 1 - dist / Math.max(x.length, y.length));
  if (x.includes(y) || y.includes(x)) {
    const [short, long] = x.length <= y.length ? [x, y] : [y, x];
    const ratio = short.length / long.length;
    const extra = long.startsWith(short) ? long.slice(short.length) : '';
    // 只有带续集编号/分部后缀的包含关系才算同一片（Mist City ⊂ Mist City 2）；
    // 「激战」⊂「激战奇轮」这类只是碰巧同名开头，不能给包含加分
    if (ratio >= 0.6 && SEQUEL_SUFFIX.test(extra)) {
      return Math.min(1, Math.max(base, 0.7 + 0.28 * ratio));
    }
    return base * 0.9;
  }
  return base;
}

export function xmlEscape(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function pick(obj, keys, fallback = undefined) {
  for (const k of keys) {
    if (obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
  }
  return fallback;
}

export function pad2(n) {
  return String(Number(n) || 0).padStart(2, '0');
}

export function isTruthy(v) {
  return v === true || v === 'true' || v === 1 || v === '1';
}

/** 判断 child 是否位于 parent 之内（跨平台、基于 path.relative 语义） */
export function isInside(parent, child) {
  const p = parent.replace(/\\/g, '/').replace(/\/+$/, '');
  const c = child.replace(/\\/g, '/');
  return c === p || c.startsWith(p + '/');
}
