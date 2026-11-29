import fs from 'node:fs';
import path from 'node:path';
import { db, TS } from './db.js';
import { broadcast } from './events.js';

const MAX_STEPS = 60;

export function getTask(id) {
  const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  return row ? decorate(row) : null;
}

function decorate(row) {
  let steps = [];
  try {
    steps = JSON.parse(row.steps || '[]');
  } catch {
    steps = [];
  }
  return { ...row, steps, ai_used: Boolean(row.ai_used) };
}

export function listTasks({ status, mediaType, query, page = 1, pageSize = 20 } = {}) {
  const where = [];
  const params = [];
  if (status && status !== 'all') {
    if (status === 'active') {
      where.push("status IN ('pending','running')");
    } else {
      where.push('status = ?');
      params.push(status);
    }
  }
  if (mediaType && mediaType !== 'all') {
    where.push('media_type = ?');
    params.push(mediaType);
  }
  if (query) {
    where.push('(source_name LIKE ? OR title LIKE ?)');
    params.push(`%${query}%`, `%${query}%`);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS c FROM tasks ${clause}`).get(...params).c;
  const rows = db
    .prepare(`SELECT * FROM tasks ${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
    .all(...params, Number(pageSize), (Number(page) - 1) * Number(pageSize));
  return { total, page: Number(page), pageSize: Number(pageSize), items: rows.map(decorate) };
}

export function createTask({ sourcePath, mediaType = 'auto', watchDir = null, manual = false }) {
  const now = TS();
  let size = 0;
  try {
    size = fs.statSync(sourcePath).size;
  } catch {
    size = 0;
  }
  const info = db
    .prepare(
      `INSERT INTO tasks (created_at, updated_at, status, stage, media_type, source_path, source_dir,
        source_name, file_size, message, steps)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`
    )
    .run(
      now,
      now,
      'pending',
      'queued',
      mediaType === 'auto' ? null : mediaType,
      sourcePath,
      watchDir || path.dirname(sourcePath),
      path.basename(sourcePath),
      size,
      manual ? '手动添加' : '等待处理',
      JSON.stringify([{ t: now, level: 'info', msg: manual ? '手动加入队列' : '发现新文件，已加入队列' }])
    );
  const id = Number(info.lastInsertRowid);
  const task = getTask(id);
  broadcast('task', task);
  broadcast('stats', summary());
  return task;
}

export function updateTask(id, patch = {}, step) {
  const current = getTask(id);
  if (!current) return null;
  const next = { ...patch, updated_at: TS() };
  let steps = current.steps;
  if (step) {
    steps = [...steps, { t: Date.now(), level: step.level || 'info', msg: step.msg }].slice(-MAX_STEPS);
    next.steps = JSON.stringify(steps);
  }
  const keys = Object.keys(next).filter((k) => k !== 'steps');
  const setSql = keys.map((k) => `${k} = @${k}`).join(', ');
  db.prepare(`UPDATE tasks SET ${setSql}${next.steps ? ', steps = @steps' : ''} WHERE id = @id`).run({
    ...Object.fromEntries(keys.map((k) => [k, next[k]])),
    ...(next.steps ? { steps: next.steps } : {}),
    id,
  });
  const task = getTask(id);
  broadcast('task', task);
  return task;
}

export function setStatus(id, status, message, stage) {
  return updateTask(id, { status, message, stage: stage || status });
}

export function addStepOnly(id, msg, level = 'info') {
  return updateTask(id, {}, { msg, level });
}

export function summary() {
  const rows = db.prepare('SELECT status, COUNT(*) AS c FROM tasks GROUP BY status').all();
  const counts = Object.fromEntries(rows.map((r) => [r.status, r.c]));
  const total = rows.reduce((s, r) => s + r.c, 0);
  const doneRow = db.prepare("SELECT COUNT(*) AS c, COALESCE(SUM(file_size),0) AS bytes FROM tasks WHERE status = 'done'").get();
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const today = db
    .prepare("SELECT COUNT(*) AS c FROM tasks WHERE status = 'done' AND updated_at >= ?")
    .get(dayStart.getTime()).c;
  return {
    total,
    pending: counts.pending || 0,
    running: counts.running || 0,
    done: counts.done || 0,
    todayDone: today,
    failed: counts.failed || 0,
    skipped: counts.skipped || 0,
    needsReview: counts.review || 0,
    doneBytes: doneRow.bytes,
  };
}

export function recentTasks(limit = 6) {
  return db
    .prepare('SELECT * FROM tasks ORDER BY created_at DESC LIMIT ?')
    .all(limit)
    .map(decorate);
}

export function tasksSince(ts) {
  return db.prepare('SELECT * FROM tasks WHERE created_at >= ? ORDER BY created_at ASC').all(ts).map(decorate);
}

export function deleteTask(id) {
  db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
  broadcast('task:deleted', { id });
  broadcast('stats', summary());
}

export function clearFinished() {
  const r = db.prepare("DELETE FROM tasks WHERE status IN ('done','failed','skipped','review')").run();
  broadcast('stats', summary());
  broadcast('tasks:cleared', { count: r.changes });
  return r.changes;
}

export function findByPath(p) {
  return db.prepare('SELECT * FROM tasks WHERE source_path = ? ORDER BY id DESC LIMIT 1').get(p);
}

export function markSeen(p, size, mtime) {
  db.prepare(
    `INSERT INTO seen_files (path, size, mtime, created_at) VALUES (?,?,?,?)
     ON CONFLICT(path) DO UPDATE SET size = excluded.size, mtime = excluded.mtime`
  ).run(p, size || 0, mtime || 0, TS());
}

export function wasSeen(p) {
  return Boolean(db.prepare('SELECT path FROM seen_files WHERE path = ?').get(p));
}

export function pruneSeen(olderThanMs = 1000 * 60 * 60 * 24 * 30) {
  db.prepare('DELETE FROM seen_files WHERE created_at < ?').run(TS() - olderThanMs);
}
