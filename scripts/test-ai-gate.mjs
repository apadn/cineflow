/**
 * AI 清洗触发条件测试：本地解析够可信时不调模型，低置信度 / 取不出片名才走 AI。
 * 运行：node scripts/test-ai-gate.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cineflow-gate-'));
process.env.DATA_DIR = TMP;

const { parseReleaseName } = await import('../server/src/lib/parser.js');
const { localParseEnough } = await import('../server/src/services/scraper.js');
const { DEFAULTS } = await import('../server/src/lib/settings.js');
const { db } = await import('../server/src/lib/db.js');

let pass = 0;
let fail = 0;

function check(name, fn) {
  try {
    fn();
    pass += 1;
  } catch (err) {
    fail += 1;
    console.error(`✗ ${name}\n  ${err.message}`);
  }
}

check('默认阈值 0.7', () => assert.equal(DEFAULTS.ai.minParseConfidence, 0.7));

const CASES = [
  { name: '[GRP] North.Harbor.S03E05.2160p.WEB-DL.DDP5.1.H.265-GRP.mkv', enough: true },
  { name: 'Mist.City.1997.1080p.BluRay.x264-GRP.mkv', enough: true },
  { name: '长风录 第二季 第05集 2160p.mkv', enough: true },
  { name: '静海.mkv', enough: false },
  { name: '....mkv', enough: false },
];

for (const c of CASES) {
  const guess = parseReleaseName(c.name);
  check(
    `阈值 0.7 · ${c.name} → ${c.enough ? '跳过 AI' : '调用 AI'}（置信度 ${guess.confidence}）`,
    () => assert.equal(localParseEnough(guess, 0.7), c.enough)
  );
}

const show = parseReleaseName('[GRP] North.Harbor.S03E05.2160p.WEB-DL-GRP.mkv');
check('阈值 0 时只要有片名就不调 AI', () => assert.equal(localParseEnough(show, 0), true));
check('阈值 1 时 0.8 也会调 AI', () => assert.equal(localParseEnough(show, 1), false));
check('非法阈值回退 0.7', () => assert.equal(localParseEnough(show, 'abc'), true));
check('空串阈值回退 0.7', () => assert.equal(localParseEnough({ title: '静海', confidence: 0.6 }, ''), false));
check('空片名始终调 AI', () => assert.equal(localParseEnough({ title: '', confidence: 1 }, 0), false));

console.log(`${pass} 通过，${fail} 失败`);
db.close();
try {
  fs.rmSync(TMP, { recursive: true, force: true });
} catch {
  // Windows 上偶发句柄未释放，临时目录留给系统清理
}
process.exit(fail ? 1 : 0);
