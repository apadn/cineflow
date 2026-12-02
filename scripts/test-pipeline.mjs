/**
 * 端到端流水线测试：使用本地 mock TMDB，验证 监控 → 解析 → 匹配 → 命名 → 转移 → NFO/图片 全链路
 * 运行：node scripts/test-pipeline.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cineflow-e2e-'));
const DATA = path.join(TMP, 'data');
const DL = path.join(TMP, 'downloads');
const MOVIES = path.join(TMP, 'movies');
const TV = path.join(TMP, 'tv');
for (const d of [DATA, DL, MOVIES, TV]) fs.mkdirSync(d, { recursive: true });

const PORT = 8267;
const MOCK = 8899;
const PNG = Buffer.concat([
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/AL+2wUJAAAAAElFTkSuQmCC',
    'base64'
  ),
  // 补足体积，模拟真实海报（真实 CDN 返回几十 KB，校验要求 ≥ 1KB）
  Buffer.alloc(4096, 0),
]);

const MOVIE = {
  id: 603,
  title: '黑客帝国',
  original_title: 'The Matrix',
  release_date: '1999-03-30',
  overview: '一个程序员发现自己所处的世界是虚拟的。',
  tagline: 'Free your mind',
  runtime: 136,
  vote_average: 8.2,
  vote_count: 24000,
  genres: [{ id: 28, name: '动作' }, { id: 878, name: '科幻' }],
  production_companies: [{ name: 'Warner Bros.' }],
  production_countries: [{ name: 'United States of America' }],
  belongs_to_collection: { id: 2344, name: '黑客帝国系列' },
  external_ids: { imdb_id: 'tt0133093' },
  credits: {
    cast: [{ name: 'Keanu Reeves', character: 'Neo', profile_path: null }],
    crew: [{ job: 'Director', name: 'Lana Wachowski' }],
  },
  release_dates: { results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'R' }] }] },
  content_ratings: { results: [] },
  images: {
    posters: [{ file_path: '/poster.jpg', iso_639_1: 'zh', vote_average: 7, vote_count: 4, width: 1000, height: 1500 }],
    backdrops: [{ file_path: '/fanart.jpg', iso_639_1: null, vote_average: 6, vote_count: 3, width: 1920, height: 1080 }],
    logos: [],
  },
  poster_path: '/poster.jpg',
  backdrop_path: '/fanart.jpg',
};

const SHOW = {
  id: 136315,
  name: '熊家餐馆',
  original_name: 'The Bear',
  first_air_date: '2022-06-23',
  overview: '一家三明治店的厨房故事。',
  vote_average: 8.4,
  vote_count: 800,
  genres: [{ id: 18, name: '剧情' }],
  networks: [{ name: 'FX' }],
  production_companies: [],
  production_countries: [{ name: 'United States of America' }],
  external_ids: { imdb_id: 'tt14452776', tvdb_id: 421385 },
  credits: { cast: [{ name: 'Jeremy Allen White', character: 'Carmy', profile_path: null }], crew: [] },
  content_ratings: { results: [{ iso_3166_1: 'US', rating: 'TV-MA' }] },
  seasons: [{ season_number: 3, name: 'Season 3', episode_count: 10, air_date: '2024-06-27', poster_path: null }],
  episode_run_time: [30],
  images: {
    posters: [{ file_path: '/poster.jpg', iso_639_1: 'zh', vote_average: 7, vote_count: 2, width: 1000, height: 1500 }],
    backdrops: [{ file_path: '/fanart.jpg', iso_639_1: null, vote_average: 5, vote_count: 2, width: 1920, height: 1080 }],
    logos: [],
  },
  poster_path: '/poster.jpg',
  backdrop_path: '/fanart.jpg',
};

const EPISODE = {
  name: '明天',
  overview: '厨房迎来忙碌的一天。',
  air_date: '2024-06-27',
  still_path: '/still.jpg',
  runtime: 30,
  vote_average: 8.1,
};

function json(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

const mockServer = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${MOCK}`);
  const p = url.pathname;

  if (p.startsWith('/t/p/')) {
    res.writeHead(200, { 'Content-Type': 'image/png' });
    return res.end(PNG);
  }
  if (p === '/3/configuration') return json(res, { images: {} });

  if (p === '/3/search/movie') {
    const q = (url.searchParams.get('query') || '').toLowerCase();
    if (q.includes('matrix') || q.includes('黑客')) {
      return json(res, { results: [{ ...MOVIE, popularity: 50 }] });
    }
    return json(res, { results: [] });
  }
  if (p === '/3/search/tv') {
    const q = (url.searchParams.get('query') || '').toLowerCase();
    if (q.includes('bear') || q.includes('熊')) {
      return json(res, { results: [{ ...SHOW, popularity: 40 }] });
    }
    return json(res, { results: [] });
  }
  if (p === '/3/movie/603') return json(res, MOVIE);
  if (p === '/3/tv/136315') return json(res, SHOW);
  if (/^\/3\/tv\/136315\/season\/\d+\/episode\/\d+$/.test(p)) return json(res, EPISODE);

  return json(res, { status_message: 'not found', status_code: 34 }, 404);
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 服务默认要求初始化管理员账号，测试里先建一个再带上会话
let SESSION = '';

async function loginForTest() {
  const res = await fetch(`http://127.0.0.1:${PORT}/api/auth/setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'TestOnly#2026' }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`测试账号初始化失败 ${res.status} ${body}`);
  }
  const raw = res.headers.getSetCookie?.() || [];
  const c = raw.find((x) => x.startsWith('cf_session='));
  if (!c) throw new Error('初始化后未拿到会话 Cookie');
  SESSION = c.split(';')[0];
}

async function req(method, urlPath, body) {
  const res = await fetch(`http://127.0.0.1:${PORT}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(SESSION ? { Cookie: SESSION } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  try {
    return { ok: res.ok, status: res.status, data: JSON.parse(text) };
  } catch {
    return { ok: res.ok, status: res.status, data: text };
  }
}

async function waitHealth(timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const r = await req('GET', '/api/health');
      if (r.ok) return true;
    } catch {
      /* retry */
    }
    await sleep(300);
  }
  throw new Error('服务启动超时');
}


async function waitTaskAppear(sourceName, timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const r = await req('GET', `/api/tasks?query=${encodeURIComponent(sourceName)}&pageSize=5`);
    const hit = (r.data?.items || []).find((x) => x.source_name === sourceName);
    if (hit) {
      process.stdout.write(`\r  已发现任务 #${hit.id}          \n`);
      return hit.id;
    }
    await sleep(500);
  }
  return null;
}

async function waitTaskDone(id, timeoutMs = 40000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const r = await req('GET', `/api/tasks/${id}`);
    if (r.ok) {
      const t = r.data;
      if (['done', 'failed', 'skipped', 'review'].includes(t.status)) return t;
      process.stdout.write(`\r  任务 #${id} 状态: ${t.status} ${t.progress || 0}% ${t.message || ''}          `);
    }
    await sleep(600);
  }
  throw new Error(`任务 #${id} 超时`);
}

let child;
let failures = 0;
const assert = (label, cond, extra = '') => {
  if (cond) {
    console.log(`  ✓ ${label}`);
  } else {
    failures++;
    console.log(`  ✗ ${label} ${extra}`);
  }
};

try {
  await new Promise((r) => mockServer.listen(MOCK, '127.0.0.1', r));
  console.log(`mock TMDB 已启动 :${MOCK}`);
  console.log(`临时目录 ${TMP}`);

  child = spawn(process.execPath, ['server/src/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const serverLog = [];
  child.stdout.on('data', (d) => serverLog.push(d.toString()));
  child.stderr.on('data', (d) => serverLog.push(d.toString()));

  await waitHealth();
  await loginForTest();
  console.log('服务已启动，写入测试配置…');

  const put = await req('PUT', '/api/settings', {
    general: { concurrency: 1, settleSeconds: 3, scanIntervalMin: 0, autoStartWatch: true },
    tmdb: {
      apiKey: 'test-key',
      baseUrl: `http://127.0.0.1:${MOCK}/3`,
      imageBase: `http://127.0.0.1:${MOCK}/t/p/original`,
      language: 'zh-CN',
      minConfidence: 0.6,
    },
    paths: {
      watch: [{ id: 'w1', path: DL, mediaType: 'auto', recursive: true, enabled: true }],
      libraries: [
        { id: 'l1', name: '电影库', mediaType: 'movie', path: MOVIES, enabled: true, isDefault: true, subfolders: false },
        { id: 'l2', name: '剧集库', mediaType: 'tv', path: TV, enabled: true, isDefault: true, subfolders: false },
      ],
    },
    transfer: { mode: 'move', conflict: 'rename', writeNfo: true, downloadImages: true, keepSidecarSubs: true, removeEmptyDirs: true },
    filters: { minSizeMB: 0, skipSamples: true },
  });
  if (!put.ok) throw new Error(`配置写入失败：${JSON.stringify(put.data)}`);

  // 重新加载监控（配置变更后 watcher 会自动重启，这里显式确认）
  const scan0 = await req('POST', '/api/watcher/restart');
  assert('监控目录已启动', scan0.data?.watcher?.dirs?.length === 1, JSON.stringify(scan0.data));

  /* ---------- 用例 1：电影 ---------- */
  console.log('\n[1] 电影：The.Matrix.1999.1080p.BluRay.x264-GRP.mkv');
  const movieFile = path.join(DL, 'The.Matrix.1999.1080p.BluRay.x264-GRP.mkv');
  fs.writeFileSync(movieFile, Buffer.alloc(1024 * 1024 * 3));
  const enq1 = await req('POST', '/api/tasks/enqueue', { path: movieFile, mediaType: 'auto' });
  assert('任务已创建', Boolean(enq1.data?.task?.id), JSON.stringify(enq1.data));
  const t1 = await waitTaskDone(enq1.data.task.id);
  console.log('');
  assert(`电影任务完成（实际 ${t1.status}）`, t1.status === 'done', t1.message);
  const expectedMovie = path.join(MOVIES, '黑客帝国 (1999)', '黑客帝国 (1999).mkv');
  assert('视频已转移并重命名', fs.existsSync(expectedMovie), expectedMovie);
  assert('已写入 NFO', fs.existsSync(path.join(MOVIES, '黑客帝国 (1999)', '黑客帝国 (1999).nfo')));
  assert('已下载海报', fs.existsSync(path.join(MOVIES, '黑客帝国 (1999)', 'poster.jpg')));
  assert('源目录已清空（move 模式）', !fs.existsSync(movieFile));
  if (fs.existsSync(path.join(MOVIES, '黑客帝国 (1999)', '黑客帝国 (1999).nfo'))) {
    const nfo = fs.readFileSync(path.join(MOVIES, '黑客帝国 (1999)', '黑客帝国 (1999).nfo'), 'utf8');
    assert('NFO 含 tmdb uniqueid', nfo.includes('type="tmdb"') && nfo.includes('603'));
    assert('NFO 含标题', nfo.includes('黑客帝国'));
  }

  /* ---------- 用例 2：剧集 + 外挂字幕 ---------- */
  console.log('\n[2] 剧集：The.Bear.S03E05.2160p.WEB-DL.DDP5.1.H.265-GRP.mkv + 字幕');
  const tvFile = path.join(DL, 'The.Bear.S03E05.2160p.WEB-DL.DDP5.1.H.265-GRP.mkv');
  fs.writeFileSync(tvFile, Buffer.alloc(1024 * 1024 * 2));
  fs.writeFileSync(path.join(DL, 'The.Bear.S03E05.2160p.WEB-DL.DDP5.1.H.265-GRP.zh.srt'), '1\n00:00:01,000 --> 00:00:02,000\n你好\n');
  // 不手动入队：验证监控目录能否自动发现（含 awaitWriteFinish 稳定性检测）
  const tvTaskId = await waitTaskAppear(path.basename(tvFile), 30000);
  assert('监控自动发现新文件', Boolean(tvTaskId), '未创建任务');
  const t2 = await waitTaskDone(tvTaskId);
  console.log('');
  assert(`剧集任务完成（实际 ${t2.status}）`, t2.status === 'done', t2.message);
  const showDir = path.join(TV, '熊家餐馆 (2022)');
  const epDir = path.join(showDir, 'Season 03');
  assert('季目录结构正确', fs.existsSync(epDir), epDir);
  const epFile = path.join(epDir, '熊家餐馆 - S03E05 - 明天.mkv');
  assert('剧集命名符合 TMM', fs.existsSync(epFile), epFile);
  assert('外挂字幕同步', fs.existsSync(path.join(epDir, '熊家餐馆 - S03E05 - 明天.zh.srt')));
  assert('tvshow.nfo 存在', fs.existsSync(path.join(showDir, 'tvshow.nfo')));
  assert('单集 NFO 存在', fs.existsSync(path.join(epDir, '熊家餐馆 - S03E05 - 明天.nfo')));

  /* ---------- 用例 3：基础过滤 ---------- */
  console.log('\n[3] 过滤：样本文件应被跳过');
  const badFile = path.join(DL, 'Some.Movie.2020.1080p.sample.mkv');
  fs.writeFileSync(badFile, Buffer.alloc(1024 * 1024));
  let skipped = null;
  for (let i = 0; i < 30 && !skipped; i++) {
    await sleep(700);
    const list = await req('GET', `/api/tasks?query=${encodeURIComponent(path.basename(badFile))}&pageSize=5`);
    skipped = (list.data?.items || []).find((x) => x.source_name === path.basename(badFile));
  }
  assert('样本被标记跳过', skipped?.status === 'skipped', JSON.stringify(skipped?.message || null));
  assert('被过滤的文件仍留在原处', fs.existsSync(badFile));

  /* ---------- 用例 4：命名预览 API ---------- */
  console.log('\n[4] 命名预览');
  const prev = await req('POST', '/api/settings/naming/preview', {});
  assert('电影预览符合 TMM 结构', /^.+ \(\d{4}\)\/.+ \(\d{4}\)\.mkv$/.test(prev.data?.movie || ''), prev.data?.movie);
  assert('剧集预览含 Season 目录', /Season 01\//.test(prev.data?.tv || ''), prev.data?.tv);

  /* ---------- 用例 5：模拟 AI 未启用时跳过 ---------- */
  console.log('\n[5] 统计接口');
  const stats = await req('GET', '/api/tasks/stats');
  assert('完成计数 ≥ 2', stats.data?.done >= 2, JSON.stringify(stats.data));

  console.log(`\n${failures === 0 ? '✅ 端到端全部通过' : `❌ ${failures} 项失败`}`);
  if (failures) {
    console.log('\n--- 服务日志尾部 ---');
    console.log(serverLog.join('').split('\n').slice(-40).join('\n'));
  }
} catch (err) {
  failures++;
  console.log(`\n❌ 测试异常：${err.message}`);
} finally {
  try {
    child?.kill();
  } catch {
    /* ignore */
  }
  await new Promise((r) => mockServer.close(r));
  await sleep(300);
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(failures === 0 ? 0 : 1);
}
