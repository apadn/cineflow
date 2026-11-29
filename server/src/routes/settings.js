import { Router } from 'express';
import {
  settings,
  invalidateSettings,
  publicSettings,
  saveSettings,
  deepMerge,
  NAMING_PRESETS,
  PRESET_FILTERS,
  DEFAULT_FILTERS,
} from '../lib/settings.js';
import {
  createSession,
  setSessionCookie,
  clearSessionCookie,
  verifyPassword,
  hashPassword,
  currentUser,
  checkPasswordStrength,
  rotateSecret,
  MIN_PASSWORD_LENGTH,
} from '../lib/auth.js';
import { lockState, registerFailure, clearFailures } from '../lib/authGuard.js';
import { testTmdb } from '../services/tmdb.js';
import { testAi } from '../services/ai.js';
import { testChannel, CHANNEL_TYPES } from '../services/notify.js';
import { testMediaServer } from '../services/mediaServer.js';
import { runNetworkTest } from '../services/nettest.js';
import { previewNaming, TOKEN_HELP } from '../lib/naming.js';
import { DEFAULT_PROMPT as DEFAULT_AI_PROMPT } from '../lib/aiPrompt.js';
import { log } from '../lib/logger.js';

export const authRouter = Router();

function clientIp(req) {
  if (process.env.TRUST_PROXY === '1') {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (fwd) return fwd;
  }
  return req.socket?.remoteAddress || req.ip || 'unknown';
}

authRouter.get('/me', (req, res) => {
  res.json(currentUser(req));
});

/** 首次初始化管理员账号：仅在尚无密码时可用 */
let setupInFlight = false;
authRouter.post('/setup', (req, res) => {
  const sec = settings().security;
  if (sec.passwordHash) {
    return res.status(409).json({ error: '管理员账号已初始化，请直接登录', code: 'ALREADY_SETUP' });
  }
  if (setupInFlight) {
    return res.status(429).json({ error: '初始化进行中，请稍后重试' });
  }
  const username = String(req.body?.username || '').trim() || 'admin';
  const password = req.body?.password;
  if (!/^[A-Za-z0-9_.@-]{3,32}$/.test(username)) {
    return res.status(400).json({ error: '用户名需 3-32 位，仅限字母、数字、_ . @ -' });
  }
  const weak = checkPasswordStrength(password, username);
  if (weak) return res.status(400).json({ error: weak });

  setupInFlight = true;
  try {
    // 二次确认，防止并发请求抢占
    if (settings().security.passwordHash) {
      return res.status(409).json({ error: '管理员账号已初始化，请直接登录', code: 'ALREADY_SETUP' });
    }
    saveSettings({ security: { username, passwordHash: hashPassword(password), authEnabled: true } });
    invalidateSettings();
    rotateSecret();
    const token = createSession(username);
    setSessionCookie(req, res, token);
    log.info(`已初始化管理员账号：${username}`);
    return res.json({ ok: true, username });
  } finally {
    setupInFlight = false;
  }
});

authRouter.post('/login', (req, res) => {
  const ip = clientIp(req);
  const username = String(req.body?.username || '').trim();
  const password = req.body?.password;
  const sec = settings().security;

  if (!sec.passwordHash) {
    return res.status(409).json({ error: '尚未初始化管理员账号', code: 'SETUP_REQUIRED' });
  }

  const pre = lockState(ip, username);
  if (pre.locked) {
    return res.status(429).json({
      error: `尝试过于频繁，请 ${Math.ceil(pre.retryAfter / 60)} 分钟后再试`,
      code: 'LOCKED',
      retryAfter: pre.retryAfter,
    });
  }

  if (!sec.authEnabled) {
    return res.json({ ok: true, authEnabled: false });
  }

  const userOk = username === sec.username;
  const passOk = verifyPassword(password, sec.passwordHash);
  if (!userOk || !passOk) {
    const state = registerFailure(ip, username);
    log.warn(`登录失败：${username || '(空)'} @ ${ip}${state.locked ? '（已锁定）' : ''}`);
    return res.status(401).json({
      error: '用户名或密码错误',
      code: 'BAD_CREDENTIALS',
      remaining: state.locked ? 0 : state.remaining,
      retryAfter: state.retryAfter || undefined,
    });
  }

  clearFailures(ip, username);
  setSessionCookie(req, res, createSession(sec.username));
  log.info(`登录成功：${sec.username} @ ${ip}`);
  return res.json({ ok: true });
});

authRouter.post('/logout', (req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

export const settingsRouter = Router();

settingsRouter.get('/', (req, res) => {
  res.json(publicSettings());
});

settingsRouter.put('/', (req, res) => {
  const patch = req.body || {};
  const before = settings();
  const next = { ...before };

  for (const [key, value] of Object.entries(patch)) {
    if (key === 'security') continue; // 安全配置走独立接口
    if (value && typeof value === 'object' && !Array.isArray(value) && before[key]) {
      next[key] = deepMerge(before[key], value);
    } else {
      next[key] = value;
    }
  }

  saveSettings(next);

  const pathsChanged = JSON.stringify(before.paths) !== JSON.stringify(next.paths);
  const generalChanged = JSON.stringify(before.general) !== JSON.stringify(next.general);
  const proxyChanged = JSON.stringify(before.proxy) !== JSON.stringify(next.proxy);
  if (pathsChanged || generalChanged) {
    req.app.locals.restartWatchers?.().catch(() => {});
  }
  res.json({ ok: true, settings: publicSettings(), proxyChanged, pathsChanged });
});

/**
 * 安全设置：改用户名 / 改密码 / 开关鉴权
 * 已设置密码时，任何变更都必须带 currentPassword 校验，
 * 避免会话被劫持后直接改密码或关掉鉴权。
 */
settingsRouter.post('/security', (req, res) => {
  const before = settings().security;
  const body = req.body || {};

  if (before.passwordHash && !verifyPassword(body.currentPassword, before.passwordHash)) {
    return res.status(403).json({ error: '当前密码不正确', code: 'BAD_CURRENT_PASSWORD' });
  }

  const username = body.username === undefined ? before.username : String(body.username).trim();
  if (!/^[A-Za-z0-9_.@-]{3,32}$/.test(username)) {
    return res.status(400).json({ error: '用户名需 3-32 位，仅限字母、数字、_ . @ -' });
  }

  const update = { username };
  let passwordChanged = false;
  if (body.newPassword) {
    const weak = checkPasswordStrength(body.newPassword, username);
    if (weak) return res.status(400).json({ error: weak });
    update.passwordHash = hashPassword(body.newPassword);
    passwordChanged = true;
  }

  if (body.authEnabled !== undefined) {
    const target = Boolean(body.authEnabled);
    if (!target && !before.passwordHash && !passwordChanged) {
      return res.status(400).json({ error: '请先设置密码，再关闭鉴权' });
    }
    update.authEnabled = target;
  }

  saveSettings({ security: update });
  invalidateSettings();

  if (passwordChanged) {
    // 轮换签名密钥：其他设备上的旧会话立即失效
    rotateSecret();
    setSessionCookie(req, res, createSession(username));
    log.info(`管理员密码已更新：${username}`);
  } else {
    log.info(`安全设置已更新：${username}`);
  }

  res.json({
    ok: true,
    username,
    authEnabled: settings().security.authEnabled,
    hasPassword: Boolean(settings().security.passwordHash),
    passwordChanged,
  });
});

settingsRouter.post('/test/tmdb', async (req, res) => {
  try {
    res.json(await testTmdb());
  } catch (err) {
    res.json({ ok: false, message: err.message });
  }
});

settingsRouter.post('/test/ai', async (req, res) => {
  try {
    res.json(await testAi());
  } catch (err) {
    res.json({ ok: false, message: err.message });
  }
});

settingsRouter.post('/test/media', async (req, res) => {
  res.json(await testMediaServer());
});

settingsRouter.post('/test/notify', async (req, res) => {
  const channel = req.body?.channel;
  if (!channel) return res.status(400).json({ error: '缺少渠道配置' });
  res.json(await testChannel(channel));
});

settingsRouter.post('/nettest', async (req, res) => {
  try {
    res.json(await runNetworkTest({ customUrl: req.body?.customUrl }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

settingsRouter.get('/presets', (req, res) => {
  res.json({
    naming: NAMING_PRESETS,
    filterPresets: PRESET_FILTERS,
    defaultFilters: DEFAULT_FILTERS,
    tokens: TOKEN_HELP,
    channels: CHANNEL_TYPES,
    aiPrompt: DEFAULT_AI_PROMPT,
  });
});

settingsRouter.post('/naming/preview', (req, res) => {
  const naming = req.body?.naming || settings().naming;
  res.json(previewNaming(naming, req.body?.media || {}));
});
