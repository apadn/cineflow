/**
 * 登录失败计数与锁定（内存态，重启即清零）
 *
 * 双维度限流：
 *   - 身份维度 (ip + 用户名)：连续失败 5 次锁定，后续失败惩罚翻倍（5/10/20/60 分钟封顶）
 *   - 来源维度 (ip)：15 分钟内失败 20 次锁定 15 分钟，挡住换用户名撞库
 */
const IDENTITY_MAX = 5;
const IP_MAX = 20;
const IP_WINDOW_MS = 15 * 60 * 1000;
const BASE_LOCK_MS = 5 * 60 * 1000;
const MAX_LOCK_MS = 60 * 60 * 1000;

const buckets = new Map();

function keyOf(ip, username) {
  return `u:${ip}|${String(username ?? '').toLowerCase().slice(0, 64)}`;
}
function ipKey(ip) {
  return `i:${ip}`;
}

function bucket(key) {
  let b = buckets.get(key);
  if (!b) {
    b = { fails: 0, until: 0, strikes: 0, firstAt: 0, lastAt: 0 };
    buckets.set(key, b);
  }
  // 锁定期满，清空本轮失败计数（保留 strikes 用于递进惩罚）
  if (b.until && b.until <= Date.now()) {
    b.fails = 0;
    b.until = 0;
  }
  // 超过 24h 无动作，重置历史惩罚
  if (b.lastAt && Date.now() - b.lastAt > 24 * 60 * 60 * 1000) {
    b.fails = 0;
    b.strikes = 0;
    b.until = 0;
    b.firstAt = 0;
  }
  return b;
}

/** 当前是否处于锁定状态 */
export function lockState(ip, username) {
  let retryAfter = 0;
  for (const key of [keyOf(ip, username), ipKey(ip)]) {
    const b = bucket(key);
    if (b.until > Date.now()) {
      retryAfter = Math.max(retryAfter, Math.ceil((b.until - Date.now()) / 1000));
    }
  }
  const idb = bucket(keyOf(ip, username));
  return {
    locked: retryAfter > 0,
    retryAfter,
    remaining: Math.max(0, IDENTITY_MAX - idb.fails),
  };
}

/** 记录一次失败，返回最新状态 */
export function registerFailure(ip, username) {
  const now = Date.now();
  let retryAfter = 0;

  const idb = bucket(keyOf(ip, username));
  idb.fails += 1;
  idb.lastAt = now;
  if (!idb.firstAt) idb.firstAt = now;
  if (idb.fails >= IDENTITY_MAX) {
    idb.strikes += 1;
    const lock = Math.min(BASE_LOCK_MS * 2 ** (idb.strikes - 1), MAX_LOCK_MS);
    idb.until = now + lock;
    retryAfter = Math.ceil(lock / 1000);
  }

  const ipb = bucket(ipKey(ip));
  if (!ipb.firstAt || now - ipb.firstAt > IP_WINDOW_MS) {
    ipb.firstAt = now;
    ipb.fails = 0;
  }
  ipb.fails += 1;
  ipb.lastAt = now;
  if (ipb.fails >= IP_MAX) {
    ipb.until = now + IP_WINDOW_MS;
    retryAfter = Math.max(retryAfter, Math.ceil(IP_WINDOW_MS / 1000));
  }

  return {
    locked: retryAfter > 0,
    retryAfter,
    remaining: Math.max(0, IDENTITY_MAX - idb.fails),
  };
}

/** 登录成功：清空该身份的失败记录 */
export function clearFailures(ip, username) {
  buckets.delete(keyOf(ip, username));
}

/** 定期清理过期桶，避免内存增长 */
export function pruneBuckets() {
  const now = Date.now();
  for (const [key, b] of buckets) {
    if (!b.until && now - b.lastAt > 60 * 60 * 1000) buckets.delete(key);
    else if (b.until && b.until < now - 60 * 60 * 1000) buckets.delete(key);
  }
}

setInterval(pruneBuckets, 10 * 60 * 1000).unref?.();
