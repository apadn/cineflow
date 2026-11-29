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
} from '../lib/auth.js';
import { testTmdb } from '../services/tmdb.js';
import { testAi } from '../services/ai.js';
import { testChannel, CHANNEL_TYPES } from '../services/notify.js';
import { testMediaServer } from '../services/mediaServer.js';
import { runNetworkTest } from '../services/nettest.js';
import { previewNaming, TOKEN_HELP } from '../lib/naming.js';

export const authRouter = Router();

authRouter.get('/me', (req, res) => {
  res.json(currentUser(req));
});

authRouter.post('/login', (req, res) => {
  const sec = settings().security;
  const { username, password } = req.body || {};
  if (!sec.authEnabled || !sec.passwordHash) {
    return res.json({ ok: true, authEnabled: false });
  }
  if (username !== sec.username || !verifyPassword(password, sec.passwordHash)) {
    return res.status(401).json({ error: '用户名或密码错误' });
  }
  setSessionCookie(res, createSession(sec.username));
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

settingsRouter.post('/password', (req, res) => {
  const sec = settings().security;
  const authEnabled = req.body?.authEnabled === undefined ? sec.authEnabled : Boolean(req.body.authEnabled);
  const update = { authEnabled, username: req.body?.username || sec.username };
  if (req.body?.password) update.passwordHash = hashPassword(req.body.password);
  if (!authEnabled) update.passwordHash = '';
  saveSettings({ security: update });
  invalidateSettings();
  res.json({ ok: true, authEnabled, hasPassword: Boolean(update.passwordHash) });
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
  });
});

settingsRouter.post('/naming/preview', (req, res) => {
  const naming = req.body?.naming || settings().naming;
  res.json(previewNaming(naming, req.body?.media || {}));
});
