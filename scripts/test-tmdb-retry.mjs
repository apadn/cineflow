/**
 * TMDB 检索重试测试
 * 网络抖动会让搜索返回空结果，重试 3 次（间隔 15 秒）仍无结果才判定失败
 */
import { findMatchWithRetry, MATCH_RETRY, MATCH_RETRY_DELAY_MS } from '../server/src/services/scraper.js';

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

const MEDIA = { mediaType: 'movie', title: 'A计划续集', year: 1987 };
const CAND = {
  tmdbId: 2493,
  mediaType: 'movie',
  title: 'A计划续集',
  originalTitle: 'Project A Part II',
  year: 1987,
  voteCount: 320,
  popularity: 25,
};

console.log('— 默认参数 —');
check('重试次数', MATCH_RETRY, 3);
check('重试间隔', MATCH_RETRY_DELAY_MS, 15000);

console.log('— 首次即命中 —');
{
  let calls = 0;
  const retries = [];
  const r = await findMatchWithRetry(MEDIA, 0.62, {
    searchFn: async () => {
      calls += 1;
      return [CAND];
    },
    delayMs: 1,
    onRetry: (x) => retries.push(x.attempt),
  });
  check('命中片名', r.best?.title, 'A计划续集');
  check('未触发重试', retries, []);
  check('只发一次请求', calls, 1);
}

console.log('— 前两次空、第三次命中 —');
{
  let calls = 0;
  const retries = [];
  const r = await findMatchWithRetry(MEDIA, 0.62, {
    searchFn: async () => {
      calls += 1;
      return calls <= 8 ? [] : [CAND];
    },
    delayMs: 1,
    onRetry: (x) => retries.push({ attempt: x.attempt, network: x.network }),
  });
  check('重试两次', retries.map((x) => x.attempt), [1, 2]);
  check('第三次拿到结果', r.best?.tmdbId, 2493);
  check('空结果不算网络异常', retries.map((x) => x.network), [false, false]);
}

console.log('— 始终无结果 —');
{
  const retries = [];
  const r = await findMatchWithRetry(MEDIA, 0.62, {
    searchFn: async () => [],
    delayMs: 1,
    onRetry: (x) => retries.push(x.attempt),
  });
  check('重试满 3 次', retries, [1, 2, 3]);
  check('最终无候选', r.best, null);
  check('记录尝试过查询', r.tried.length > 0, true);
}

console.log('— 始终请求失败 —');
{
  const retries = [];
  const r = await findMatchWithRetry(MEDIA, 0.62, {
    searchFn: async () => {
      throw new Error('connect ETIMEDOUT');
    },
    delayMs: 1,
    onRetry: (x) => retries.push({ attempt: x.attempt, network: x.network }),
  });
  check('重试满 3 次', retries.map((x) => x.attempt), [1, 2, 3]);
  check('标记为网络异常', retries.every((x) => x.network), true);
  check('错误被记录', r.tried.some((t) => t.error === 'connect ETIMEDOUT'), true);
  check('最终无候选', r.best, null);
}

console.log('— 有候选但置信度低 —');
{
  const retries = [];
  const r = await findMatchWithRetry(MEDIA, 0.99, {
    searchFn: async () => [{ ...CAND, title: '完全无关的片子', originalTitle: 'Something Else', year: 2001 }],
    delayMs: 1,
    onRetry: (x) => retries.push(x.attempt),
  });
  check('有候选即返回', r.best?.title, '完全无关的片子');
  check('低分不触发重试', retries, []);
}

console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail ? 1 : 0);
