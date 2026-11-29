import path from 'node:path';
import { settings } from './settings.js';
import { VIDEO_EXT_RE, looksLikeJunk } from './parser.js';
import { log } from './logger.js';

let compiled = { key: '', regexes: [] };

function compile(patterns) {
  const key = JSON.stringify(patterns);
  if (compiled.key === key) return compiled.regexes;
  const regexes = [];
  for (const raw of patterns || []) {
    if (!raw || !String(raw).trim()) continue;
    try {
      regexes.push({ raw, re: new RegExp(raw, 'i') });
    } catch (err) {
      log.warn(`过滤规则语法错误已跳过: ${raw}`, err.message);
    }
  }
  compiled = { key, regexes };
  return regexes;
}

export function compileFilters() {
  const f = settings().filters;
  return { regexes: compile(f.excludeRegex) };
}

/**
 * 判断一个文件是否应该进入刮削队列
 * @returns {{pass:boolean, reason?:string}}
 */
export function checkFile(filePath, size = 0) {
  const f = settings().filters;
  const name = path.basename(filePath);

  if (!VIDEO_EXT_RE.test(name)) {
    return { pass: false, reason: '非视频文件', silent: true };
  }
  if (f.enabled === false) return { pass: true };

  const normalized = filePath.replace(/\\/g, '/');
  for (const ignore of f.ignorePaths || []) {
    if (!ignore) continue;
    const segs = normalized.split('/');
    if (segs.some((s) => s.toLowerCase() === String(ignore).toLowerCase())) {
      return { pass: false, reason: `位于忽略目录 ${ignore}`, silent: true };
    }
  }

  if (f.skipSamples && looksLikeJunk(name)) {
    return { pass: false, reason: '样本/预告片' };
  }

  const minBytes = (Number(f.minSizeMB) || 0) * 1024 * 1024;
  if (minBytes > 0 && size > 0 && size < minBytes) {
    return { pass: false, reason: `文件小于 ${f.minSizeMB} MB` };
  }

  const { regexes } = compileFilters();
  for (const { raw, re } of regexes) {
    if (re.test(name) || re.test(normalized)) {
      return { pass: false, reason: `命中过滤规则：${raw}` };
    }
  }

  return { pass: true };
}

export function validateRegex(pattern) {
  try {
    // eslint-disable-next-line no-new
    new RegExp(pattern, 'i');
    return { ok: true };
  } catch (err) {
    return { ok: false, message: err.message };
  }
}
