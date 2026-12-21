/**
 * AI 清洗触发顺序测试：只要配置并启用了 AI，解析阶段就先调模型，失败再回退本地解析。
 * 运行：node scripts/test-ai-gate.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cineflow-gate-'));
process.env.DATA_DIR = TMP;

let reply = 'title: North Harbor\nmediaType: tv\nseason: 3\nepisode: 5\nconfidence: 0.99';
let calls = 0;
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => {
    body += c;
  });
  req.on('end', () => {
    calls += 1;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: reply } }] }));
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const aiUrl = `http://127.0.0.1:${server.address().port}/v1`;

const { aiParseEnabled, identify } = await import('../server/src/services/scraper.js');
const { DEFAULTS, saveSettings } = await import('../server/src/lib/settings.js');
const { db } = await import('../server/src/lib/db.js');

let pass = 0;
let fail = 0;

async function check(name, fn) {
  try {
    await fn();
    pass += 1;
  } catch (err) {
    fail += 1;
    console.error(`✗ ${name}\n  ${err.message}`);
  }
}

const confidentFile = '[GRP] North.Harbor.S03E05.2160p.WEB-DL.DDP5.1.H.265-GRP.mkv';

await check('不再有置信度阈值设置', () => assert.equal('minParseConfidence' in DEFAULTS.ai, false));
await check('未启用 AI 时走本地解析', () => assert.equal(aiParseEnabled(), false));

saveSettings({ ai: { enabled: true, baseUrl: aiUrl, model: 'mock' } });
await check('启用 AI 后优先清洗', () => assert.equal(aiParseEnabled(), true));

await check('本地置信度 100% 也先调 AI', async () => {
  calls = 0;
  reply = 'title: North Harbor\nmediaType: tv\nseason: 3\nepisode: 5\nconfidence: 0.99';
  const r = await identify(confidentFile);
  assert.equal(calls, 1);
  assert.equal(r.ai?.ok, true);
  assert.equal(r.media.title, 'North Harbor');
});

await check('AI 返回废话时回退本地解析', async () => {
  reply = '抱歉，我无法处理这个请求。';
  const r = await identify(confidentFile);
  assert.equal(r.ai?.ok, false);
  assert.equal(r.media.title, 'North Harbor');
  assert.equal(r.media.season, 3);
  assert.equal(r.media.episode, 5);
});

await check('关闭「用于解析」后不调 AI', async () => {
  saveSettings({ ai: { useForParsing: false } });
  calls = 0;
  const r = await identify(confidentFile);
  assert.equal(aiParseEnabled(), false);
  assert.equal(calls, 0);
  assert.equal(r.ai, null);
});

console.log(`${pass} 通过，${fail} 失败`);
server.close();
db.close();
try {
  fs.rmSync(TMP, { recursive: true, force: true });
} catch {
  // Windows 上偶发句柄未释放，临时目录留给系统清理
}
process.exit(fail ? 1 : 0);
