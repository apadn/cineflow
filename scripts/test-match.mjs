import assert from 'node:assert';
import { restoreSequel, mergeAiMedia } from '../server/src/services/scraper.js';
import { scoreCandidate, zhTitles } from '../server/src/services/tmdb.js';

let pass = 0;
let fail = 0;

function check(label, fn, expected) {
  let actual;
  try {
    actual = fn();
  } catch (err) {
    actual = `抛错: ${err.message}`;
  }
  const ok = typeof expected === 'function' ? expected(actual) : actual === expected;
  if (ok) pass += 1;
  else {
    fail += 1;
    console.log(`❌ ${label}\n   实际: ${JSON.stringify(actual)}\n   期望: ${String(expected)}`);
  }
}

console.log('— AI 丢掉的续集编号要补回来 —');
check('英文续集', () => restoreSequel('Running Out of Time', 'Running Out Of Time 2'), 'Running Out Of Time 2');
check('中文续集', () => restoreSequel('暗战', '暗战2'), '暗战2');
check('中文续集带空格', () => restoreSequel('暗战', '暗战 2'), '暗战 2');
check('本来就一致', () => restoreSequel('The Matrix', 'The Matrix'), 'The Matrix');
check('年份不是续集', () => restoreSequel('Blade Runner', 'Blade Runner 2049'), 'Blade Runner');
check('片名不同不硬套', () => restoreSequel('Dune', 'The Matrix 2'), 'Dune');
check('AI 结果为空时用本地', () => restoreSequel('', '暗战2'), '暗战2');

console.log('— 同名片靠年份区分 —');
const candidate = (over) => ({
  tmdbId: 1,
  mediaType: 'movie',
  title: 'Running Out of Time',
  originalTitle: 'Running Out of Time',
  year: null,
  voteCount: 10,
  popularity: 1,
  ...over,
});

check('年份相同高分', () => scoreCandidate(candidate({ year: 2001 }), { title: 'Running Out of Time', year: 2001 }), (s) => s >= 0.9);
check(
  '差 17 年压到阈值下',
  () => scoreCandidate(candidate({ year: 2018 }), { title: 'Running Out of Time', year: 2001 }),
  (s) => s < 0.62
);
check(
  '差 4 年也压到阈值下',
  () => scoreCandidate(candidate({ year: 2005 }), { title: 'Running Out of Time', year: 2001 }),
  (s) => s < 0.62
);
check(
  '候选没有年份不给满分',
  () => scoreCandidate(candidate({ year: null }), { title: 'Running Out of Time', year: 2001 }),
  (s) => s < 0.7
);
check(
  '无年份时按片名给分',
  () => scoreCandidate(candidate({ year: null }), { title: 'Running Out of Time', year: null }),
  (s) => s > 0.7
);

console.log('— 中文别名参与打分 —');
check(
  '中文别名命中',
  () =>
    scoreCandidate(candidate({ title: 'Running Out of Time 2', year: 2001, aliases: ['暗战2'], titleZh: '暗战2' }), {
      title: '暗战2',
      year: 2001,
    }),
  (s) => s >= 0.9
);
check('zhTitles 繁转简', () => zhTitles({ alternative_titles: { titles: [{ iso_3166_1: 'HK', iso_639_1: 'zh', title: '暗戰 2' }] } }, 'movie')[0], '暗战2');

console.log('— AI 与本地解析合并 —');
const guess = { title: 'Running Out Of Time 2', year: 2001, mediaType: 'movie', specs: { resolution: '1080p' } };
check('AI 有年份时用 AI 的', () => mergeAiMedia(guess, { title: 'Running Out of Time 2', year: 2001 }).year, 2001);
check('AI 漏年份时用文件名的', () => mergeAiMedia(guess, { title: 'Running Out of Time', year: null }), (m) => m.year === 2001 && m.title === 'Running Out Of Time 2');
check('AI 年份越界时用文件名的', () => mergeAiMedia(guess, { title: 'Running Out of Time 2', year: 1800 }).year, 2001);
check('都没有年份就是 null', () => mergeAiMedia({ title: 'X', year: null, specs: {} }, { title: 'X', year: null }).year, null);
check('规格取自本地解析', () => mergeAiMedia(guess, { title: 'X', year: 2001 }).specs.resolution, '1080p');
check('AI 年份为字符串也能用', () => mergeAiMedia(guess, { title: 'X', year: '2001' }).year, 2001);

console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail ? 1 : 0);
