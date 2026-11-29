import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import {
  listTasks,
  getTask,
  deleteTask,
  clearFinished,
  summary,
  recentTasks,
  updateTask,
} from '../lib/tasks.js';
import { retryTask, cancelTask, enqueueFile, queueState } from '../services/queue.js';
import { processTask, identify } from '../services/scraper.js';
import { checkFile } from '../lib/filters.js';

export const tasksRouter = Router();

tasksRouter.get('/', (req, res) => {
  const { status, mediaType, query, page, pageSize } = req.query;
  res.json(listTasks({ status, mediaType, query, page: page || 1, pageSize: pageSize || 20 }));
});

tasksRouter.get('/stats', (req, res) => {
  res.json({ ...summary(), queue: queueState(), recent: recentTasks(6) });
});

tasksRouter.post('/clear', (req, res) => {
  res.json({ ok: true, removed: clearFinished() });
});

tasksRouter.get('/:id', (req, res) => {
  const task = getTask(Number(req.params.id));
  if (!task) return res.status(404).json({ error: '任务不存在' });
  res.json(task);
});

tasksRouter.post('/:id/retry', (req, res) => {
  const id = Number(req.params.id);
  if (!getTask(id)) return res.status(404).json({ error: '任务不存在' });
  res.json({ ok: true, task: retryTask(id) });
});

tasksRouter.post('/:id/cancel', (req, res) => {
  const id = Number(req.params.id);
  if (!getTask(id)) return res.status(404).json({ error: '任务不存在' });
  cancelTask(id);
  res.json({ ok: true, task: getTask(id) });
});

/** 手动指定 TMDB 结果，重新处理 */
tasksRouter.post('/:id/resolve', (req, res) => {
  const id = Number(req.params.id);
  const task = getTask(id);
  if (!task) return res.status(404).json({ error: '任务不存在' });
  const { tmdbId, mediaType, season, episode, episodeTitle } = req.body || {};
  if (!tmdbId) return res.status(400).json({ error: '缺少 tmdbId' });
  updateTask(id, { status: 'pending', stage: 'queued', progress: 0, message: '手动匹配，准备重试' });
  res.json({ ok: true });
  setTimeout(() => {
    processTask(id, {
      override: {
        tmdbId: Number(tmdbId),
        mediaType: mediaType === 'tv' ? 'tv' : 'movie',
        season: season === undefined || season === '' ? undefined : Number(season),
        episode: episode === undefined || episode === '' ? undefined : Number(episode),
        episodeTitle,
      },
    }).catch(() => {});
  }, 50);
});

tasksRouter.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  deleteTask(id);
  res.json({ ok: true });
});

/** 通过文件名试识别（不产生任何文件操作） */
tasksRouter.post('/identify', async (req, res) => {
  const { fileName, mediaType = 'auto', useAi = true } = req.body || {};
  if (!fileName) return res.status(400).json({ error: '缺少 fileName' });
  try {
    res.json(await identify(fileName, { useAi, mediaTypeHint: mediaType }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** 手动把一个路径加入队列 */
tasksRouter.post('/enqueue', (req, res) => {
  const { path: p, mediaType = 'auto' } = req.body || {};
  if (!p) return res.status(400).json({ error: '缺少 path' });
  const abs = path.resolve(p);
  if (!fs.existsSync(abs)) return res.status(400).json({ error: '路径不存在' });
  const check = checkFile(abs, fs.statSync(abs).size);
  if (!check.pass && !check.silent) return res.status(400).json({ error: check.reason });
  const task = enqueueFile(abs, { mediaType, force: true });
  res.json({ ok: true, task });
});
