import crypto from 'node:crypto';
import { settings, saveSettings } from './settings.js';

const COOKIE = 'cf_session';
export const MIN_PASSWORD_LENGTH = 8;

/* ------------------------------------------------------------------ *
 *  口令
 * ------------------------------------------------------------------ */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const candidate = crypto.scryptSync(String(password ?? ''), salt, 64).toString('hex');
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** 恒定时间字符串比较，避免用长度/前缀差异探测用户名 */
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/** 校验口令强度，返回错误文案或 null */
export function checkPasswordStrength(password, username) {
  const pw = String(password ?? '');
  if (pw.length < MIN_PASSWORD_LENGTH) return `密码至少 ${MIN_PASSWORD_LENGTH} 位`;
  if (pw.length > 128) return '密码不能超过 128 位';
  if (username && pw.toLowerCase() === String(username).toLowerCase()) return '密码不能与用户名相同';
  if (/^\d+$/.test(pw)) return '密码不能是纯数字';
  return null;
}

/* ------------------------------------------------------------------ *
 *  会话
 * ------------------------------------------------------------------ */
/** 密码指纹：改密后旧会话立即失效（即便 secret 未变） */
function pwFingerprint() {
  return crypto
    .createHash('sha256')
    .update(String(settings().security.passwordHash || 'none'))
    .digest('hex')
    .slice(0, 12);
}

function ttlMs() {
  const days = Number(settings().security.sessionDays) || 7;
  return Math.max(1, Math.min(90, days)) * 24 * 60 * 60 * 1000;
}

function sign(secret, data) {
  return crypto.createHmac('sha256', secret).update(data).digest('base64url');
}

export function createSession(username) {
  const secret = settings().security.secret;
  const payload = Buffer.from(
    JSON.stringify({
      u: username,
      v: pwFingerprint(),
      iat: Date.now(),
      exp: Date.now() + ttlMs(),
    })
  ).toString('base64url');
  return `${payload}.${sign(secret, payload)}`;
}

export function readSession(token) {
  if (!token || !token.includes('.')) return null;
  const idx = token.lastIndexOf('.');
  const payload = token.slice(0, idx);
  const mac = token.slice(idx + 1);
  const expected = sign(settings().security.secret, payload);
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.exp || data.exp < Date.now()) return null;
    // 改密后指纹变化 → 旧会话全部作废
    if (data.v !== pwFingerprint()) return null;
    return data;
  } catch {
    return null;
  }
}

/** 轮换签名密钥：所有已签发会话立即失效 */
export function rotateSecret() {
  saveSettings({ security: { secret: crypto.randomBytes(32).toString('hex') } });
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      /* 忽略非法转义 */
    }
  }
  return out;
}

function cookieFlags(req) {
  const https = req?.secure || req?.headers?.['x-forwarded-proto'] === 'https';
  return `Path=/; HttpOnly; SameSite=Lax${https ? '; Secure' : ''}`;
}

export function setSessionCookie(req, res, token) {
  const maxAge = Math.floor(ttlMs() / 1000);
  res.setHeader(
    'Set-Cookie',
    `${COOKIE}=${encodeURIComponent(token)}; ${cookieFlags(req)}; Max-Age=${maxAge}`
  );
}

export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

/* ------------------------------------------------------------------ *
 *  状态
 * ------------------------------------------------------------------ */
/** 是否还需要初始化管理员账号（没有密码 = 从未配置过） */
export function needsSetup() {
  return !settings().security.passwordHash;
}

/** 鉴权是否实际生效 */
export function authActive() {
  const sec = settings().security;
  return Boolean(sec.authEnabled && sec.passwordHash);
}

export function currentUser(req) {
  const sec = settings().security;
  const session = readSession(parseCookies(req.headers?.cookie || '')[COOKIE]);
  return {
    name: session?.u || sec.username || 'admin',
    authenticated: Boolean(session),
    authEnabled: Boolean(sec.authEnabled),
    hasPassword: Boolean(sec.passwordHash),
    needsSetup: !sec.passwordHash,
  };
}

/* ------------------------------------------------------------------ *
 *  中间件
 * ------------------------------------------------------------------ */
export function authMiddleware(req, res, next) {
  const sec = settings().security;

  // 从未设置密码 → 只能走初始化，其余接口一律拒绝（避免裸奔窗口）
  if (!sec.passwordHash) {
    return res.status(401).json({
      error: '尚未初始化管理员账号',
      code: 'SETUP_REQUIRED',
    });
  }

  // 用户主动关闭鉴权
  if (!sec.authEnabled) {
    req.user = { name: sec.username || 'admin', anonymous: true };
    return next();
  }

  const session = readSession(parseCookies(req.headers.cookie)[COOKIE]);
  if (!session) {
    return res.status(401).json({ error: '未登录', code: 'UNAUTHORIZED' });
  }
  req.user = { name: session.u, anonymous: false };

  // 滑动续期：剩余不足 1/3 时重新签发
  const ttl = ttlMs();
  if (session.exp - Date.now() < ttl / 3) {
    setSessionCookie(req, res, createSession(session.u));
  }
  return next();
}
