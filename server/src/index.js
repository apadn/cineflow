import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { settings, normalizePaths } from './lib/settings.js';
import { log } from './lib/logger.js';
import { addClient, broadcast } from './lib/events.js';
import { authMiddleware } from './lib/auth.js';
import { pruneSeen, summary } from './lib/tasks.js';
import { authRouter, settingsRouter } from './routes/settings.js';
import { tasksRouter } from './routes/tasks.js';
import { mediaRouter, fsRouter, systemRouter } from './routes/media.js';
import { startWatchers, stopWatchers, restartWatchers, scanNow, watcherStatus } from './services/watcher.js';
import { recoverOnBoot, queueState, pause, resume } from './services/queue.js';

const PORT = Number(process.env.PORT) || 8266;
const WEB_DIR = process.env.WEB_DIR || path.resolve(process.cwd(), 'web-dist');
const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '4mb' }));
app.locals.logger = { log };
app.locals.restartWatchers = restartWatchers;

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

/* ---------------- 公开接口 ---------------- */
app.get('/api/health', (req, res) => {
  res.json({ ok: true, uptime: Math.round(process.uptime()), version: '1.0.0' });
});
app.use('/api/auth', authRouter);

/* ---------------- 需要鉴权 ---------------- */
app.use('/api', authMiddleware);

app.get('/api/events', (req, res) => {
  const remove = addClient(res);
  req.on('close', remove);
});

app.get('/api/stream/state', (req, res) => {
  res.json({ queue: queueState(), watcher: watcherStatus(), stats: summary() });
});

app.post('/api/queue/pause', (req, res) => {
  pause();
  res.json({ ok: true, queue: queueState() });
});
app.post('/api/queue/resume', (req, res) => {
  resume();
  res.json({ ok: true, queue: queueState() });
});

app.post('/api/watcher/start', async (req, res) => {
  res.json({ ok: true, watcher: await startWatchers() });
});
app.post('/api/watcher/stop', async (req, res) => {
  await stopWatchers();
  res.json({ ok: true });
});
app.post('/api/watcher/restart', async (req, res) => {
  res.json({ ok: true, watcher: await restartWatchers() });
});
app.post('/api/watcher/scan', async (req, res) => {
  const result = await scanNow({ dirId: req.body?.dirId || null });
  broadcast('watcher', watcherStatus());
  res.json({ ok: true, ...result });
});
app.get('/api/watcher', (req, res) => {
  res.json(watcherStatus());
});

app.use('/api/settings', settingsRouter);
app.use('/api/tasks', tasksRouter);
app.use('/api/media', mediaRouter);
app.use('/api/fs', fsRouter);
app.use('/api/system', systemRouter);

app.use('/api', (req, res) => {
  res.status(404).json({ error: `接口不存在：${req.method} ${req.originalUrl}` });
});

/* ---------------- 前端静态资源 ---------------- */
if (fs.existsSync(WEB_DIR)) {
  app.use(
    express.static(WEB_DIR, {
      index: false,
      maxAge: '7d',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
      },
    })
  );
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(WEB_DIR, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.type('text/plain').send('CineFlow 服务已启动，但未找到前端构建产物（web-dist）。请先执行 npm run build。');
  });
}

/* ---------------- 错误处理 ---------------- */
app.use((err, req, res, next) => {
  log.error(`请求异常 ${req.method} ${req.originalUrl}`, err.message);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ error: err.message || '服务器内部错误' });
});

/* ---------------- 启动 ---------------- */
async function boot() {
  normalizePaths();
  pruneSeen();
  app.listen(PORT, '0.0.0.0', () => {
    log.info(`CineFlow 已启动：http://0.0.0.0:${PORT}`);
    log.info(`数据目录：${process.env.DATA_DIR || path.resolve(process.cwd(), 'data')}`);
  });

  recoverOnBoot();
  const s = settings();
  if (s.general.autoStartWatch !== false && (s.paths.watch || []).length) {
    await startWatchers().catch((e) => log.error('监控启动失败', e.message));
  }
  if (!s.tmdb.apiKey) log.warn('尚未配置 TMDB API Key，刮削功能不可用');
}

boot();

process.on('unhandledRejection', (err) => {
  log.error('未处理的 Promise 异常', err?.message || String(err));
});
process.on('uncaughtException', (err) => {
  log.error('未捕获异常', err?.stack || err?.message || String(err));
});
