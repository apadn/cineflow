/**
 * TMDB 图片地址测试
 * 关键回归：`imageBase` 末尾若带 /original 或 /wNNN，拼尺寸后必须仍得到 /t/p/wNNN/xxx.jpg
 * 曾经的 bug：`/t/p/original` + `/w780` → `/t/p/original/w780/xxx.jpg` → CDN 404 → 无海报
 */
import fs from 'node:fs';
import path from 'node:path';
import { imageUrl, imageRoot, saveImage } from '../server/src/services/tmdb.js';
import { saveSettings, loadSettings } from '../server/src/lib/settings.js';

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

const ROOT = 'https://image.tmdb.org/t/p';
const poster = '/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg';

function withBase(base, fn) {
  saveSettings({ tmdb: { imageBase: base } });
  try {
    return fn();
  } finally {
    saveSettings({ tmdb: { imageBase: ROOT } });
  }
}

console.log('— 地址拼接 —');
{
  const url = withBase(ROOT, () => imageUrl(poster, 'w780'));
  check('标准 /t/p + w780', url, `${ROOT}/w780${poster}`);
  check('不带前导斜杠', withBase(ROOT, () => imageUrl('abc.jpg', 'w92')), `${ROOT}/w92/abc.jpg`);
  check('默认尺寸 original', withBase(ROOT, () => imageUrl('abc.jpg')), `${ROOT}/original/abc.jpg`);
  check('空路径返回 null', withBase(ROOT, () => imageUrl('', 'w500')), null);
}

console.log('— 旧值兼容（/t/p/original）—');
{
  const url = withBase(`${ROOT}/original`, () => imageUrl(poster, 'w780'));
  check('拼接结果', url, `${ROOT}/w780${poster}`);
  check('不含 original 段', url.includes('/original/'), false);
  check('迁移后已矫正存储值', loadSettings().tmdb.imageBase, ROOT);
}

console.log('— 旧值兼容（/t/p/w500）—');
{
  check('去掉尺寸段', withBase(`${ROOT}/w500`, () => imageRoot()), ROOT);
}

console.log('— 真实下载 —');
{
  const dir = path.join(process.cwd(), 'data', '.imgtest');
  const dest = path.join(dir, 'poster.jpg');
  fs.rmSync(dir, { recursive: true, force: true });
  try {
    await saveImage(poster, dest, { size: 'w92' });
    const stat = fs.statSync(dest);
    const head = fs.readFileSync(dest).subarray(0, 2).toString('hex');
    check('文件已落盘', stat.size > 1000, true);
    check('是 JPEG', head, 'ffd8');
  } catch (err) {
    fail += 2;
    console.log(`  FAIL 下载失败: ${err.message}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail ? 1 : 0);
