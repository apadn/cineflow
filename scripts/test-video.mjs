/**
 * 容器头分辨率探测测试（不依赖 ffprobe）
 * 场景：文件名不带 2160p/1080p 时，质量一栏仍要有分辨率
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { probeResolution, resolutionLabel } from '../server/src/lib/videoInfo.js';

let pass = 0;
let fail = 0;

function check(name, actual, expected) {
  if (actual === expected) {
    pass += 1;
    console.log(`  ok   ${name}`);
  } else {
    fail += 1;
    console.log(`  FAIL ${name}\n    期望: ${JSON.stringify(expected)}\n    实际: ${JSON.stringify(actual)}`);
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-video-'));
const write = (name, buf) => {
  const p = path.join(tmp, name);
  fs.writeFileSync(p, buf);
  return p;
};

/** Matroska：EBML 头 + PixelWidth(0xB0)/PixelHeight(0xBA)，值用 vint 长度声明 */
function mkv(width, height, pad = 0) {
  const el = Buffer.alloc(8);
  el[0] = 0xb0;
  el[1] = 0x82;
  el.writeUInt16BE(width, 2);
  el[4] = 0xba;
  el[5] = 0x82;
  el.writeUInt16BE(height, 6);
  return Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
    Buffer.alloc(pad),
    el,
    Buffer.alloc(256),
  ]);
}

/** MP4：ftyp + moov/trak/tkhd，尺寸写在 tkhd 末尾 16.16 定点 */
function mp4(width, height) {
  const tkhd = Buffer.alloc(92);
  tkhd.writeUInt32BE(92, 0);
  tkhd.write('tkhd', 4, 'latin1');
  tkhd.writeUInt32BE(width * 65536, 84);
  tkhd.writeUInt32BE(height * 65536, 88);

  const trak = Buffer.alloc(8);
  trak.writeUInt32BE(8 + tkhd.length, 0);
  trak.write('trak', 4, 'latin1');

  const moov = Buffer.alloc(8);
  moov.writeUInt32BE(8 + trak.length + tkhd.length, 0);
  moov.write('moov', 4, 'latin1');

  const ftyp = Buffer.alloc(16);
  ftyp.writeUInt32BE(16, 0);
  ftyp.write('ftyp', 4, 'latin1');
  ftyp.write('isom', 8, 'latin1');

  return Buffer.concat([ftyp, moov, trak, tkhd]);
}

console.log('— 标签换算 —');
check('3840×2160', resolutionLabel(3840, 2160), '2160p');
check('1920×1080', resolutionLabel(1920, 1080), '1080p');
check('1280×720', resolutionLabel(1280, 720), '720p');
check('720×576', resolutionLabel(720, 576), '576p');
check('854×480', resolutionLabel(854, 480), '480p');
check('过小返回 null', resolutionLabel(320, 200), null);

console.log('— MKV —');
check('4K', probeResolution(write('a.mkv', mkv(3840, 2160))), '2160p');
check('1080p', probeResolution(write('b.mkv', mkv(1920, 1080))), '1080p');
check('720p', probeResolution(write('c.mkv', mkv(1280, 720))), '720p');
check('头部偏移 1MB 仍可识别', probeResolution(write('d.mkv', mkv(3840, 2160, 1024 * 1024))), '2160p');

console.log('— MP4 —');
check('1080p', probeResolution(write('e.mp4', mp4(1920, 1080))), '1080p');
check('4K', probeResolution(write('f.mp4', mp4(3840, 2160))), '2160p');

console.log('— 异常输入 —');
check('不存在的文件', probeResolution(path.join(tmp, 'nope.mkv')), null);
check('非视频文件', probeResolution(write('g.mkv', Buffer.alloc(512, 7))), null);
check('空路径', probeResolution(''), null);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail ? 1 : 0);
