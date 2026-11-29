import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import chokidar from 'chokidar';
import { settings } from '../lib/settings.js';
import { log } from '../lib/logger.js';
import { broadcast } from '../lib/events.js';
import { checkFile } from '../lib/filters.js';
import { VIDEO_EXT_RE } from '../lib/parser.js';
import { enqueueFile } from './queue.js';
import { wasSeen, markSeen } from '../lib/tasks.js';

const active = new Map(); // dirId -> {watcher, path, name, mediaType}
let scanTimer = null;
let lastScanAt = 0;

const IGNORE_PATTERNS = [
  /(^|[\\/])(@eaDir|#recycle|\.@__thumb|\.DS_Store|\.Trash|System Volume Information)([\\/]|$)/i,
  /\.(part|tmp|!qB|aria2|downloading|!ut|bc!|crdownload|partial)$/i,
  /(^|[\\/])sample([\\/]|$)/i,
];

function watcherOptions(recursive, settleSeconds) {
  return {
    ignoreInitial: true,
    persistent: true,
    followSymlinks: false,
    depth: recursive ? undefined : 0,
    awaitWriteFinish: {
      stabilityThreshold: Math.max(3, Number(settleSeconds) || 10) * 1000,
      pollInterval: 1200,
    },
    ignored: (p) => IGNORE_PATTERNS.some((re) => re.test(p)),
  };
}

async function handleNewFile(entry, filePath) {
  let st;
  try {
    st = await fsp.stat(filePath);
  } catch {
    return;
  }
  if (!st.isFile()) return;
  const check = checkFile(filePath, st.size);
  if (!check.pass) {
    if (!check.silent) {
      log.info(`忽略 ${path.basename(filePath)}：${check.reason}`);
      // 记录到队列历史里，方便用户在任务页看到"跳过"记录
      const task = enqueueFile(filePath, { watchDir: entry.path, mediaType: entry.mediaType, force: true });
      if (task) {
        const { updateTask } = await import('../lib/tasks.js');
        updateTask(task.id, { status: 'skipped', stage: 'filter', progress: 100, message: check.reason });
      }
    }
    markSeen(filePath, st.size, st.mtimeMs);
    return;
  }
  markSeen(filePath, st.size, st.mtimeMs);
  const task = enqueueFile(filePath, { watchDir: entry.path, mediaType: entry.mediaType });
  if (task) log.info(`发现新文件：${path.basename(filePath)}，已入队 #${task.id}`);
}

export function watcherStatus() {
  return {
    running: active.size > 0,
    dirs: [...active.values()].map((w) => ({
      id: w.id,
      path: w.path,
      mediaType: w.mediaType,
      recursive: w.recursive,
      watching: Boolean(w.watcher),
    })),
    lastScanAt,
    scanIntervalMin: settings().general.scanIntervalMin,
  };
}

export async function startWatchers() {
  await stopWatchers();
  const s = settings();
  const dirs = (s.paths.watch || []).filter((d) => d.enabled !== false && d.path);

  for (const dir of dirs) {
    const abs = path.resolve(dir.path);
    if (!fs.existsSync(abs)) {
      log.warn(`监控目录不存在，已跳过：${abs}`);
      continue;
    }
    const opts = watcherOptions(dir.recursive !== false, s.general.settleSeconds);
    const watcher = chokidar.watch(abs, opts);
    const entry = {
      id: dir.id,
      path: abs,
      mediaType: dir.mediaType || 'auto',
      recursive: dir.recursive !== false,
      watcher,
    };
    watcher.on('add', (p) => handleNewFile(entry, p).catch((e) => log.warn(`处理新文件失败 ${p}`, e.message)));
    watcher.on('error', (err) => log.error(`监控错误 ${abs}`, err.message));
    watcher.on('ready', () => log.info(`监控已启动：${abs}`));
    active.set(dir.id, entry);
  }

  broadcast('watcher', watcherStatus());
  setupPeriodicScan();
  log.info(`共启动 ${active.size} 个监控目录`);
  return watcherStatus();
}

export async function stopWatchers() {
  for (const [, w] of active) {
    try {
      await w.watcher.close();
    } catch {
      /* ignore */
    }
  }
  active.clear();
  if (scanTimer) {
    clearInterval(scanTimer);
    scanTimer = null;
  }
  broadcast('watcher', watcherStatus());
}

export async function restartWatchers() {
  await startWatchers();
  return watcherStatus();
}

/** 递归枚举目录内的视频文件 */
async function walk(dir, { recursive = true, maxDepth = 8 } = {}) {
  const out = [];
  async function inner(current, depth) {
    let entries = [];
    try {
      entries = await fsp.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const full = path.join(current, ent.name);
      if (IGNORE_PATTERNS.some((re) => re.test(full))) continue;
      if (ent.isDirectory()) {
        if (recursive && depth < maxDepth) await inner(full, depth + 1);
      } else if (VIDEO_EXT_RE.test(ent.name)) {
        out.push(full);
      }
    }
  }
  await inner(dir, 0);
  return out;
}

/**
 * 立即扫描（补漏），不会重复入队已处理过的文件
 */
export async function scanNow({ dirId = null, silent = false } = {}) {
  const s = settings();
  const dirs = (s.paths.watch || []).filter(
    (d) => d.enabled !== false && d.path && (!dirId || d.id === dirId)
  );
  let found = 0;
  let queued = 0;
  for (const dir of dirs) {
    const abs = path.resolve(dir.path);
    if (!fs.existsSync(abs)) continue;
    // eslint-disable-next-line no-await-in-loop
    const files = await walk(abs, { recursive: dir.recursive !== false });
    found += files.length;
    for (const f of files) {
      if (wasSeen(f)) continue;
      // eslint-disable-next-line no-await-in-loop
      let st;
      try {
        st = await fsp.stat(f);
      } catch {
        continue;
      }
      const check = checkFile(f, st.size);
      if (!check.pass) {
        markSeen(f, st.size, st.mtimeMs);
        continue;
      }
      markSeen(f, st.size, st.mtimeMs);
      const task = enqueueFile(f, { watchDir: abs, mediaType: dir.mediaType || 'auto' });
      if (task) queued++;
    }
  }
  lastScanAt = Date.now();
  if (!silent) log.info(`扫描完成：发现 ${found} 个视频文件，新入队 ${queued} 个`);
  broadcast('watcher', watcherStatus());
  return { found, queued, dirs: dirs.length };
}

function setupPeriodicScan() {
  if (scanTimer) clearInterval(scanTimer);
  const min = Number(settings().general.scanIntervalMin) || 0;
  if (min <= 0) return;
  scanTimer = setInterval(
    () => {
      scanNow({ silent: true }).catch((e) => log.warn('定时扫描失败', e.message));
    },
    Math.max(5, min) * 60 * 1000
  );
  scanTimer.unref?.();
}
