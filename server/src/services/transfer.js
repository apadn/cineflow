import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { log } from '../lib/logger.js';

export async function pathExists(p) {
  try {
    await fsp.access(p);
    return true;
  } catch {
    return false;
  }
}

export async function statSize(p) {
  try {
    const st = await fsp.stat(p);
    return st.size;
  } catch {
    return 0;
  }
}

async function copyWithProgress(src, dst) {
  await fsp.mkdir(path.dirname(dst), { recursive: true });
  await fsp.copyFile(src, dst);
  // 保留时间戳，便于 Emby/Jellyfin 识别
  try {
    const st = await fsp.stat(src);
    await fsp.utimes(dst, st.atime, st.mtime);
  } catch {
    /* ignore */
  }
}

/** 跨设备安全的移动 */
export async function moveFile(src, dst) {
  await fsp.mkdir(path.dirname(dst), { recursive: true });
  try {
    await fsp.rename(src, dst);
  } catch (err) {
    if (err.code === 'EXDEV') {
      await copyWithProgress(src, dst);
      await fsp.unlink(src);
    } else {
      throw err;
    }
  }
}

export async function hardlinkFile(src, dst) {
  await fsp.mkdir(path.dirname(dst), { recursive: true });
  try {
    await fsp.link(src, dst);
    return { mode: 'hardlink' };
  } catch (err) {
    if (['EXDEV', 'EPERM', 'EACCES', 'EMLINK', 'ENOTSUP'].includes(err.code)) {
      log.warn(`硬链接不可用（${err.code}），回退为复制`, { src, dst });
      await copyWithProgress(src, dst);
      return { mode: 'copy-fallback' };
    }
    throw err;
  }
}

export async function symlinkFile(src, dst) {
  await fsp.mkdir(path.dirname(dst), { recursive: true });
  try {
    await fsp.symlink(path.resolve(src), dst);
    return { mode: 'symlink' };
  } catch (err) {
    if (['EPERM', 'EACCES', 'ENOTSUP', 'EEXIST'].includes(err.code)) {
      log.warn(`符号链接不可用（${err.code}），回退为移动`, { src, dst });
      await moveFile(src, dst);
      return { mode: 'move-fallback' };
    }
    throw err;
  }
}

/** 生成不冲突的目标路径 */
export async function resolveConflict(dst, conflict = 'rename') {
  if (!(await pathExists(dst))) return { path: dst, action: 'new' };
  if (conflict === 'overwrite') return { path: dst, action: 'overwrite' };
  if (conflict === 'skip') return { path: dst, action: 'skip' };
  const dir = path.dirname(dst);
  const ext = path.extname(dst);
  const base = path.basename(dst, ext);
  for (let i = 2; i < 100; i++) {
    const candidate = path.join(dir, `${base} - ${i}${ext}`);
    // eslint-disable-next-line no-await-in-loop
    if (!(await pathExists(candidate))) return { path: candidate, action: 'renamed' };
  }
  return { path: path.join(dir, `${base} - ${Date.now()}${ext}`), action: 'renamed' };
}

/**
 * 执行转移
 * @returns {{destPath:string, action:string, mode:string, overwritten?:boolean}}
 */
export async function transfer(src, dst, { mode = 'move', conflict = 'rename' } = {}) {
  const resolved = await resolveConflict(dst, conflict);
  if (resolved.action === 'skip') {
    return { destPath: resolved.path, action: 'skipped-exists', mode };
  }
  let overwritten = false;
  if (resolved.action === 'overwrite' && (await pathExists(resolved.path))) {
    await fsp.rm(resolved.path, { force: true });
    overwritten = true;
  }
  switch (mode) {
    case 'hardlink': {
      const r = await hardlinkFile(src, resolved.path);
      return { destPath: resolved.path, action: resolved.action, mode: r.mode, overwritten };
    }
    case 'copy':
      await copyWithProgress(src, resolved.path);
      return { destPath: resolved.path, action: resolved.action, mode: 'copy', overwritten };
    case 'symlink': {
      const r = await symlinkFile(src, resolved.path);
      return { destPath: resolved.path, action: resolved.action, mode: r.mode, overwritten };
    }
    case 'move':
    default:
      await moveFile(src, resolved.path);
      return { destPath: resolved.path, action: resolved.action, mode: 'move', overwritten };
  }
}

/** 找出与视频同名的外挂字幕 */
export function findSidecars(videoPath, extraExts = []) {
  const dir = path.dirname(videoPath);
  const base = path.basename(videoPath, path.extname(videoPath));
  const exts = ['.srt', '.ass', '.ssa', '.sub', '.idx', '.vtt', '.sup', '.smi', ...extraExts];
  let entries = [];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const out = [];
  for (const name of entries) {
    const ext = path.extname(name).toLowerCase();
    if (!exts.includes(ext)) continue;
    const stem = path.basename(name, ext);
    if (stem === base || stem.startsWith(base + '.') || stem.startsWith(base + '-')) {
      out.push({ name, path: path.join(dir, name), suffix: stem.slice(base.length) });
    }
  }
  return out;
}

export async function transferSidecars(sidecars, destVideoPath) {
  const dir = path.dirname(destVideoPath);
  const base = path.basename(destVideoPath, path.extname(destVideoPath));
  const moved = [];
  for (const sc of sidecars) {
    const target = path.join(dir, `${base}${sc.suffix}${path.extname(sc.name)}`);
    try {
      await moveFile(sc.path, target);
      moved.push(target);
    } catch (err) {
      log.warn(`字幕转移失败: ${sc.name}`, err.message);
    }
  }
  return moved;
}

/**
 * 清理空目录，最多向上追溯到 stopAt（不含 stopAt 本身）
 * stopAt 一般是监控根目录，绝不能被删除
 */
export async function cleanupEmptyDirs(startDir, stopAt) {
  if (!stopAt) return;
  let current = path.resolve(startDir);
  const stop = path.resolve(stopAt);
  if (current === stop) return;
  for (let i = 0; i < 6; i++) {
    if (current === stop || current.length <= stop.length) break;
    try {
      const entries = await fsp.readdir(current);
      if (entries.length > 0) break;
      await fsp.rmdir(current);
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    } catch {
      break;
    }
  }
}

/** 磁盘容量（用于媒体库卡片） */
export async function diskUsage(p) {
  try {
    const st = await fsp.statfs(p);
    const total = st.blocks * st.bsize;
    const free = st.bavail * st.bsize;
    return { total, free, used: total - free, path: p };
  } catch (err) {
    return { error: err.message, path: p };
  }
}
