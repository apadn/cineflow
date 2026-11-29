import { db } from '../lib/db.js';
import { settings } from '../lib/settings.js';
import { log } from '../lib/logger.js';
import { broadcast } from '../lib/events.js';
import { processTask } from './scraper.js';
import { createTask, getTask, findByPath, markSeen, summary } from '../lib/tasks.js';

const running = new Set();
const waiting = [];
let paused = false;
let statsCache = null;

export function queueState() {
  return {
    running: [...running],
    waiting: [...waiting],
    paused,
    concurrency: Number(settings().general.concurrency) || 1,
  };
}

export function isPaused() {
  return paused;
}

export function pause() {
  paused = true;
  broadcast('queue', queueState());
}

export function resume() {
  paused = false;
  pump();
  broadcast('queue', queueState());
}

/** 新文件入队（带去重） */
export function enqueueFile(filePath, { watchDir = null, mediaType = 'auto', force = false } = {}) {
  const existing = findByPath(filePath);
  if (existing && !force) {
    const active = ['pending', 'running', 'review'].includes(existing.status);
    if (active || existing.status === 'done') {
      log.debug(`已在队列/已完成，跳过：${filePath}`);
      return null;
    }
  }
  const task = createTask({ sourcePath: filePath, mediaType, watchDir });
  if (!waiting.includes(task.id) && !running.has(task.id)) waiting.push(task.id);
  markSeen(filePath, task.file_size, Date.now());
  pump();
  return task;
}

export function retryTask(id) {
  const task = getTask(id);
  if (!task) return null;
  if (running.has(id)) return task;
  db.prepare(
    "UPDATE tasks SET status = 'pending', stage = 'queued', progress = 0, message = '重新排队', updated_at = ? WHERE id = ?"
  ).run(Date.now(), id);
  if (!waiting.includes(id)) waiting.push(id);
  broadcast('task', getTask(id));
  pump();
  return getTask(id);
}

export function cancelTask(id) {
  const idx = waiting.indexOf(id);
  if (idx >= 0) waiting.splice(idx, 1);
  if (running.has(id)) {
    // 处理中的任务无法安全中断文件操作，仅标记
    db.prepare("UPDATE tasks SET message = '收到取消请求，将在当前步骤后停止', updated_at = ? WHERE id = ?").run(
      Date.now(),
      id
    );
    broadcast('task', getTask(id));
    return;
  }
  db.prepare("UPDATE tasks SET status = 'skipped', message = '已取消', updated_at = ? WHERE id = ?").run(Date.now(), id);
  broadcast('task', getTask(id));
  broadcast('stats', summary());
}

export function enqueueExisting(...args) {
  return enqueueFile(...args);
}

async function runOne(id) {
  running.add(id);
  broadcast('queue', queueState());
  try {
    const result = await processTask(id);
    if (result?.willRetry) {
      setTimeout(() => {
        if (!waiting.includes(id) && !running.has(id)) {
          waiting.push(id);
          pump();
        }
      }, 8000);
    }
  } catch (err) {
    log.error(`队列执行异常 #${id}`, err.message);
  } finally {
    running.delete(id);
    broadcast('queue', queueState());
    broadcast('stats', summary());
    pump();
  }
}

export function pump() {
  if (paused) return;
  const limit = Math.max(1, Number(settings().general.concurrency) || 1);
  while (running.size < limit && waiting.length) {
    const id = waiting.shift();
    if (running.has(id)) continue;
    const task = getTask(id);
    if (!task) continue;
    if (!['pending', 'running'].includes(task.status)) continue;
    runOne(id);
  }
}

/** 启动时恢复：把中断中的任务重置为 pending */
export function recoverOnBoot() {
  db.prepare(
    "UPDATE tasks SET status = 'pending', stage = 'queued', message = '服务重启，任务重新排队', updated_at = ? WHERE status = 'running'"
  ).run(Date.now());
  const rows = db.prepare("SELECT id FROM tasks WHERE status = 'pending' ORDER BY created_at ASC").all();
  for (const r of rows) if (!waiting.includes(r.id)) waiting.push(r.id);
  log.info(`队列恢复：${rows.length} 个待处理任务`);
  broadcast('queue', queueState());
  pump();
  return rows.length;
}

export function statsSnapshot() {
  statsCache = summary();
  return statsCache;
}
