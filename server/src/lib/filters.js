import path from 'node:path';
import { settings } from './settings.js';
import { VIDEO_EXT_RE, looksLikeJunk } from './parser.js';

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

  return { pass: true };
}
