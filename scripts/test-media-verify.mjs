/**
 * 元数据落盘校验测试
 * 图片需为有效图片文件（防 404 页 / 半截文件），失败重试补下；NFO 需非空
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isValidImage, saveImageVerified } from '../server/src/services/tmdb.js';
import { buildVerifyResult } from '../server/src/services/scraper.js';

let pass = 0;
let fail = 0;

function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    pass += 1;
    console.log(`  ok   ${name}`);
  } else {
    fail += 1;
    console.log(`  FAIL ${name}\n    期望: ${JSON.stringify(expected)}\n    实际: ${JSON.stringify(actual)}`);
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-media-'));
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2048, 1)]);
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(2048, 2),
]);
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4, 0), Buffer.from('WEBP'), Buffer.alloc(2048, 3)]);

function writeTmp(name, buf) {
  const p = path.join(tmp, name);
  fs.writeFileSync(p, buf);
  return p;
}

console.log('— 图片有效性校验 —');
check('JPEG 通过', isValidImage(writeTmp('a.jpg', jpeg)), true);
check('PNG 通过', isValidImage(writeTmp('a.png', png)), true);
check('WEBP 通过', isValidImage(writeTmp('a.webp', webp)), true);
check('空文件不通过', isValidImage(writeTmp('empty.jpg', Buffer.alloc(0))), false);
check('过小文件不通过', isValidImage(writeTmp('tiny.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0]))), false);
check('文本内容不通过', isValidImage(writeTmp('text.jpg', Buffer.from('404 Not Found'.repeat(100)))), false);
check('不存在的文件不通过', isValidImage(path.join(tmp, 'nope.jpg')), false);

console.log('— 下载重试 —');
{
  const dest = path.join(tmp, 'ok.jpg');
  let calls = 0;
  const r = await saveImageVerified('/x.jpg', dest, {
    downloader: async (src, out) => {
      calls += 1;
      fs.writeFileSync(out, jpeg);
    },
    delayMs: 1,
  });
  check('首次成功', [r.ok, r.attempts, calls], [true, 1, 1]);
  check('字节数正确', r.bytes, jpeg.length);
}

{
  const dest = path.join(tmp, 'retry.jpg');
  let calls = 0;
  const r = await saveImageVerified('/x.jpg', dest, {
    downloader: async (src, out) => {
      calls += 1;
      if (calls < 3) throw new Error('ECONNRESET');
      fs.writeFileSync(out, jpeg);
    },
    delayMs: 1,
  });
  check('失败两次后成功', [r.ok, r.attempts], [true, 3]);
}

{
  const dest = path.join(tmp, 'always.jpg');
  const r = await saveImageVerified('/x.jpg', dest, {
    downloader: async () => {
      throw new Error('connect ETIMEDOUT');
    },
    delayMs: 1,
  });
  check('三次都失败', [r.ok, r.attempts, r.error], [false, 3, 'connect ETIMEDOUT']);
  check('不留半截文件', fs.existsSync(dest), false);
}

{
  const dest = path.join(tmp, 'html.jpg');
  let calls = 0;
  const r = await saveImageVerified('/x.jpg', dest, {
    downloader: async (src, out) => {
      calls += 1;
      fs.writeFileSync(out, Buffer.from('<html>404</html>'.repeat(100)));
    },
    delayMs: 1,
  });
  check('非图片内容被拦下', [r.ok, r.attempts], [false, 3]);
  check('坏文件已清理', fs.existsSync(dest), false);
}

{
  const dest = path.join(tmp, 'fallback.jpg');
  const sizes = [];
  let calls = 0;
  await saveImageVerified('/x.jpg', dest, {
    size: 'w780',
    downloader: async (src, out, opts) => {
      calls += 1;
      sizes.push(opts.size);
      if (calls < 3) throw new Error('boom');
      fs.writeFileSync(out, jpeg);
    },
    delayMs: 1,
  });
  check('最后一次回退 original', sizes, ['w780', 'w780', 'original']);
}

console.log('— 整体校验汇总 —');
{
  const nfo = writeTmp('movie.nfo', Buffer.from('<movie><title>x</title></movie>'));
  const okReport = buildVerifyResult({
    nfoFiles: [nfo],
    imageReports: [{ total: 5, failed: [] }],
  });
  check('全部正常', okReport.ok, true);
  check('通过文案', okReport.message, '元数据校验通过：NFO 1 个、图片 5 张');
}

{
  const nfo = writeTmp('movie2.nfo', Buffer.from('<movie><title>x</title></movie>'));
  const bad = buildVerifyResult({
    nfoFiles: [nfo],
    imageReports: [{ total: 5, failed: [{ name: 'poster.jpg', error: 'CDN 404' }] }],
  });
  check('图片缺失判失败', bad.ok, false);
  check('点出缺失文件', bad.message.includes('图片缺失 poster.jpg'), true);
}

{
  const empty = writeTmp('empty.nfo', Buffer.alloc(0));
  const bad = buildVerifyResult({ nfoFiles: [empty], imageReports: [{ total: 1, failed: [] }] });
  check('空 NFO 判失败', bad.ok, false);
  check('点出 NFO', bad.message.includes('NFO 缺失 empty.nfo'), true);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail ? 1 : 0);
