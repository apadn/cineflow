import fs from 'node:fs';

/**
 * 从视频容器头里读真实分辨率（不依赖 ffprobe）
 * 文件名里常常不带 2160p/1080p，光靠命名解析会得到空的「质量」。
 */

const READ_BYTES = 8 * 1024 * 1024;

export function resolutionLabel(width, height) {
  const short = Math.min(width, height) || height || 0;
  if (short >= 2000) return '2160p';
  if (short >= 1000) return '1080p';
  if (short >= 700) return '720p';
  if (short >= 560) return '576p';
  if (short >= 400) return '480p';
  return null;
}

/** EBML 变长整数：返回 { len: 占字节数, value: 数值 } */
function readVint(buf, at) {
  if (at >= buf.length) return null;
  const first = buf[at];
  if (!first) return null;
  let len = 0;
  for (let i = 0; i < 8; i += 1) {
    if (first & (0x80 >> i)) {
      len = i + 1;
      break;
    }
  }
  if (!len || at + len > buf.length) return null;
  let value = first & (0xff >> len);
  for (let i = 1; i < len; i += 1) value = value * 256 + buf[at + i];
  return { len, value };
}

function readUInt(buf, at, len) {
  if (len < 1 || len > 4 || at + len > buf.length) return null;
  let value = 0;
  for (let i = 0; i < len; i += 1) value = value * 256 + buf[at + i];
  return value;
}

/** Matroska: 找相邻的 PixelWidth(0xB0) / PixelHeight(0xBA) */
function probeMatroska(buf) {
  for (let i = 0; i + 12 < buf.length; i += 1) {
    if (buf[i] !== 0xb0) continue;
    const wSize = readVint(buf, i + 1);
    if (!wSize || !wSize.value || wSize.value > 4) continue;
    const wAt = i + 1 + wSize.len;
    const w = readUInt(buf, wAt, wSize.value);
    if (!w || w < 320 || w > 8192) continue;
    const hId = wAt + wSize.value;
    if (buf[hId] !== 0xba) continue;
    const hSize = readVint(buf, hId + 1);
    if (!hSize || !hSize.value || hSize.value > 4) continue;
    const h = readUInt(buf, hId + 1 + hSize.len, hSize.value);
    if (!h || h < 200 || h > 8192) continue;
    const label = resolutionLabel(w, h);
    if (label) return label;
  }
  return null;
}

/** MP4/MOV: tkhd 末尾 8 字节是 16.16 定点宽高 */
function probeMp4(buf) {
  let off = 0;
  while (off + 8 <= buf.length) {
    let size = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    if (size === 1 && off + 16 <= buf.length) size = Number(buf.readBigUInt64BE(off + 8));
    if (type === 'moov' || type === 'trak' || type === 'mdia') {
      off += 8;
      continue;
    }
    if (type === 'tkhd' && size >= 84 && off + size <= buf.length) {
      const w = Math.round(buf.readUInt32BE(off + size - 8) / 65536);
      const h = Math.round(buf.readUInt32BE(off + size - 4) / 65536);
      if (w > 0 && h > 0) {
        const label = resolutionLabel(w, h);
        if (label) return label;
      }
    }
    if (size < 8) return null;
    off += size;
  }
  return null;
}

/** 读容器头拿分辨率标签，失败返回 null */
export function probeResolution(filePath) {
  if (!filePath) return null;
  let fd = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(READ_BYTES);
    const n = fs.readSync(fd, buf, 0, READ_BYTES, 0);
    if (n < 64) return null;
    const head = buf.subarray(0, n);
    if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
      return probeMatroska(head);
    }
    return probeMp4(head);
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        /* ignore */
      }
    }
  }
}
