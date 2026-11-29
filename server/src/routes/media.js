import { Router } from 'express';
import { VERSION } from '../lib/version.js';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { getStats, proxyImage, triggerLibraryScan } from '../services/mediaServer.js';
import { settings } from '../lib/settings.js';

export const mediaRouter = Router();

mediaRouter.get('/stats', async (req, res) => {
  try {
    const data = await getStats();
    const counts = data.counts || {};
    res.json({
      ...data,
      librarySummary: {
        movies: counts.movies || 0,
        series: counts.series || 0,
        episodes: counts.episodes || 0,
      },
    });
  } catch (err) {
    res.json({ configured: false, ok: false, message: err.message, storage: [] });
  }
});

mediaRouter.get('/image/:id', async (req, res) => {
  try {
    const { buffer, contentType } = await proxyImage(req.params.id);
    res.setHeader('Content-Type', contentType || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buffer);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

/** 按 TMDB ID 取海报（本地缓存，避免前端跨域） */
mediaRouter.get('/poster/:id', async (req, res) => {
  const id = Number(req.params.id);
  const type = req.query.type === 'tv' ? 'tv' : 'movie';
  if (!id) return res.status(400).end();
  const { paths } = await import('../lib/db.js');
  const cacheDir = path.join(paths.cache, 'posters');
  const file = path.join(cacheDir, `${type}-${id}.jpg`);
  try {
    if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < 1000 * 60 * 60 * 24 * 30) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.sendFile(file);
    }
    const { getDetails, saveImage } = await import('../services/tmdb.js');
    const details = await getDetails(type, id, { language: settings().tmdb.language });
    if (!details.posterPath) return res.status(404).end();
    await fsp.mkdir(cacheDir, { recursive: true });
    await saveImage(details.posterPath, file, { size: 'w342' });
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.sendFile(file);
  } catch {
    return res.status(404).end();
  }
});

mediaRouter.post('/refresh', async (req, res) => {
  try {
    await triggerLibraryScan();
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/** 文件系统目录浏览（用于路径选择器） */
export const fsRouter = Router();

fsRouter.get('/list', async (req, res) => {
  const target = req.query.path ? path.resolve(String(req.query.path)) : path.resolve('/');
  try {
    const entries = await fsp.readdir(target, { withFileTypes: true });
    const dirs = entries
      .filter((e) => e.isDirectory() && !e.name.startsWith('$') && e.name !== 'System Volume Information')
      .map((e) => ({ name: e.name, path: path.join(target, e.name) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const videos = entries.filter((e) => e.isFile() && /\.(mkv|mp4|ts|avi|mov|m4v|rmvb|wmv)$/i.test(e.name));
    let free = null;
    let total = null;
    try {
      const st = await fsp.statfs(target);
      total = st.blocks * st.bsize;
      free = st.bavail * st.bsize;
    } catch {
      /* ignore */
    }
    res.json({
      path: target,
      parent: path.dirname(target) === target ? null : path.dirname(target),
      dirs,
      videos: videos.slice(0, 50).map((v) => v.name),
      total,
      free,
      roots: await listRoots(),
    });
  } catch (err) {
    res.status(400).json({ error: `无法读取目录：${err.message}`, path: target, roots: await listRoots() });
  }
});

async function listRoots() {
  const roots = [];
  const candidates =
    process.platform === 'win32'
      ? ['C:\\', 'D:\\', 'E:\\', 'F:\\']
      : ['/', '/mnt', '/media', '/volume1', '/data', '/downloads'];
  for (const c of candidates) {
    // eslint-disable-next-line no-await-in-loop
    const ok = await fsp
      .access(c)
      .then(() => true)
      .catch(() => false);
    if (ok) roots.push(c);
  }
  return roots;
}

fsRouter.get('/check', (req, res) => {
  const p = String(req.query.path || '');
  if (!p) return res.json({ exists: false });
  try {
    const st = fs.statSync(path.resolve(p));
    res.json({ exists: true, isDirectory: st.isDirectory(), path: path.resolve(p) });
  } catch {
    res.json({ exists: false, path: p });
  }
});

export const systemRouter = Router();

systemRouter.get('/status', (req, res) => {
  const mem = process.memoryUsage();
  const s = settings();
  res.json({
    version: VERSION,
    node: process.version,
    platform: `${process.platform} ${process.arch}`,
    uptime: Math.round(process.uptime()),
    memory: { rss: mem.rss, heapUsed: mem.heapUsed },
    tmdbConfigured: Boolean(s.tmdb.apiKey),
    aiEnabled: Boolean(s.ai.enabled),
    proxyEnabled: Boolean(s.proxy.enabled),
    mediaServerEnabled: Boolean(s.mediaServer.enabled),
    notifyChannels: (s.notify.channels || []).length,
    watchDirs: (s.paths.watch || []).length,
    libraries: (s.paths.libraries || []).length,
  });
});

systemRouter.get('/logs', (req, res) => {
  const limit = Number(req.query.limit) || 200;
  const { log } = req.app.locals.logger;
  res.json({ items: log.recent(limit) });
});
