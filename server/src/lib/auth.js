import crypto from 'node:crypto';
import { settings } from './settings.js';

const COOKIE = 'cf_session';
const TTL_MS = 1000 * 60 * 60 * 24 * 30;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const candidate = crypto.scryptSync(String(password), salt, 64).toString('hex');
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function sign(secret, data) {
  return crypto.createHmac('sha256', secret).update(data).digest('base64url');
}

export function createSession(username) {
  const secret = settings().security.secret;
  const payload = Buffer.from(JSON.stringify({ u: username, exp: Date.now() + TTL_MS })).toString('base64url');
  return `${payload}.${sign(secret, payload)}`;
}

export function readSession(token) {
  if (!token || !token.includes('.')) return null;
  const [payload, mac] = token.split('.');
  const secret = settings().security.secret;
  const expected = sign(secret, payload);
  if (mac.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.exp || data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

export function setSessionCookie(res, token) {
  const parts = [
    `${COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(TTL_MS / 1000)}`,
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

/** 未开启鉴权时直接放行 */
export function authMiddleware(req, res, next) {
  const sec = settings().security;
  if (!sec.authEnabled || !sec.passwordHash) {
    req.user = { name: sec.username || 'admin', anonymous: true };
    return next();
  }
  const cookies = parseCookies(req.headers.cookie);
  const session = readSession(cookies[COOKIE]);
  if (session) {
    req.user = { name: session.u };
    return next();
  }
  return res.status(401).json({ error: '未登录', code: 'UNAUTHORIZED' });
}

export function currentUser(req) {
  const cookies = parseCookies(req.headers.cookie || '');
  const session = readSession(cookies[COOKIE]);
  const sec = settings().security;
  return {
    name: session?.u || sec.username || 'admin',
    authenticated: Boolean(session) || !sec.authEnabled,
    authEnabled: Boolean(sec.authEnabled && sec.passwordHash),
  };
}
