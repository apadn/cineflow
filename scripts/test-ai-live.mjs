/**
 * AI 初级清洗的集成测试：起一个 OpenAI 兼容的 mock 服务，故意返回小模型常见的脏输出，
 * 验证 preParse 全链路（提示词组装 → HTTP → 解析 → 归一）能否兜住。
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-ai-'));
process.env.DATA_DIR = dataDir;

let pass = 0;
let fail = 0;
function check(name, cond, extra = '') {
  if (cond) {
    pass++;
    console.log(`  ok   ${name}`);
  } else {
    fail++;
    console.log(`  FAIL ${name}${extra ? ` → ${extra}` : ''}`);
  }
}

// 难度递增：非 JSON 行格式 → 代码块包单引号 JSON → 完全废话
const REPLIES = [
  'title: 黑岛.Island.of.Greed\ntitleAlt: Island of Greed\nyear: 1997\nmediaType: movie\nconfidence: 0.9',
  "好的：\n```json\n{'title':'The Bear','mediaType':'tv','season':'3','episode':'5',}\n```",
  '抱歉，我无法处理这个请求。',
];

let cursor = 0;
let lastPayload = null;
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => {
    body += c;
  });
  req.on('end', () => {
    try {
      lastPayload = JSON.parse(body);
    } catch {
      lastPayload = null;
    }
    const content = REPLIES[Math.min(cursor++, REPLIES.length - 1)];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
});
await new Promise((r) => server.listen(18200, '127.0.0.1', r));

const { saveSettings, invalidateSettings } = await import('../server/src/lib/settings.js');
saveSettings({ ai: { enabled: true, baseUrl: 'http://127.0.0.1:18200/v1', model: 'mock-model', prompt: '' } });
invalidateSettings();

const { preParse } = await import('../server/src/services/ai.js');

console.log('\n[1] 非 JSON 的 key: value 输出（截图里的失败场景）');
const r1 = await preParse(
  '(www.haimianxz.com)黑岛 Island of Greed 1997.1080p.WEB-DL.H264.mkv',
  { title: '黑岛 Island of Greed', year: 1997, mediaType: 'movie' }
);
check('解析成功', r1?.ok === true, r1?.reason);
check('水印已剔除', r1?.media?.title === '黑岛 Island of Greed', r1?.media?.title);
check('年份正确', r1?.media?.year === 1997, String(r1?.media?.year));
check('类型为电影', r1?.media?.mediaType === 'movie', r1?.media?.mediaType);
check('originalTitle 供二次检索', r1?.media?.originalTitle === 'Island of Greed', r1?.media?.originalTitle);

console.log('\n[2] 代码块 + 单引号 + 字符串数字');
const r2 = await preParse('The.Bear.S03E05.2160p.WEB-DL.mkv', { mediaType: 'tv' });
check('解析成功', r2?.ok === true, r2?.reason);
check('标题干净', r2?.media?.title === 'The Bear', r2?.media?.title);
check('季集取到数字', r2?.media?.season === 3 && r2?.media?.episode === 5, `${r2?.media?.season}/${r2?.media?.episode}`);
check('类型为剧集', r2?.media?.mediaType === 'tv', r2?.media?.mediaType);

console.log('\n[3] 模型完全跑偏时应安全回退');
const r3 = await preParse('Some.Movie.2020.1080p.mkv', { title: 'Some Movie', year: 2020, mediaType: 'movie' });
check('返回 ok=false', r3?.ok === false, String(r3?.ok));
check('给出明确原因', r3?.reason === 'AI 输出无法解析', r3?.reason);
check('保留原始输出片段便于排查', Boolean(r3?.raw), r3?.raw);

console.log('\n[4] 请求体符合 OpenAI 兼容格式');
check('使用 /v1/chat/completions', Boolean(lastPayload?.messages), JSON.stringify(lastPayload)?.slice(0, 80));
check('带 model', lastPayload?.model === 'mock-model', lastPayload?.model);
check('system 强约束', String(lastPayload?.messages?.[0]?.content || '').includes('只输出一行 JSON'));
check('user 含内置示例', String(lastPayload?.messages?.[1]?.content || '').includes('titleAlt'));

server.close();
// better-sqlite3 持有文件句柄，不关闭的话 Windows 上删不掉临时目录
const { db } = await import('../server/src/lib/db.js');
try {
  db.close();
} catch {
  /* ignore */
}
try {
  fs.rmSync(dataDir, { recursive: true, force: true });
} catch {
  /* 临时目录清理失败不影响测试结论 */
}

console.log(`\n结果：${pass} 通过，${fail} 失败\n`);
process.exit(fail ? 1 : 0);
