import assert from 'node:assert';
import { restoreSequel, mergeAiMedia, findMatchWithRetry } from '../server/src/services/scraper.js';
import { scoreCandidate, zhTitles } from '../server/src/services/tmdb.js';
import { similarity } from '../server/src/lib/util.js';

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
check('英文续集', () => restoreSequel('Mist City', 'Mist City 2'), 'Mist City 2');
check('中文续集', () => restoreSequel('雾城', '雾城2'), '雾城2');
check('中文续集带空格', () => restoreSequel('雾城', '雾城 2'), '雾城 2');
check('本来就一致', () => restoreSequel('Blue Orbit', 'Blue Orbit'), 'Blue Orbit');
check('年份不是续集', () => restoreSequel('Blade Runner', 'Blade Runner 2049'), 'Blade Runner');
check('片名不同不硬套', () => restoreSequel('Red Desert', 'Blue Orbit 2'), 'Red Desert');
check('AI 结果为空时用本地', () => restoreSequel('', '雾城2'), '雾城2');

console.log('— 同名片靠年份区分 —');
const candidate = (over) => ({
  tmdbId: 1,
  mediaType: 'movie',
  title: 'Mist City',
  originalTitle: 'Mist City',
  year: null,
  voteCount: 10,
  popularity: 1,
  ...over,
});

check('年份相同高分', () => scoreCandidate(candidate({ year: 2001 }), { title: 'Mist City', year: 2001 }), (s) => s >= 0.9);
check(
  '差 17 年压到阈值下',
  () => scoreCandidate(candidate({ year: 2018 }), { title: 'Mist City', year: 2001 }),
  (s) => s < 0.62
);
check(
  '差 4 年也压到阈值下',
  () => scoreCandidate(candidate({ year: 2005 }), { title: 'Mist City', year: 2001 }),
  (s) => s < 0.62
);
check(
  '候选没有年份不给满分',
  () => scoreCandidate(candidate({ year: null }), { title: 'Mist City', year: 2001 }),
  (s) => s < 0.7
);
check(
  '无年份时按片名给分',
  () => scoreCandidate(candidate({ year: null }), { title: 'Mist City', year: null }),
  (s) => s > 0.7
);

console.log('— 短缩写不靠子串包含碰瓷长片名 —');
check('SPL 与 Splash! 2004 相似度低', () => similarity('SPL', 'Splash! 2004'), (s) => s < 0.5);
check(
  'SPL 不会被判成 Splash! 2004',
  () =>
    scoreCandidate(candidate({ title: 'Splash! 2004', originalTitle: 'Splash! 2004', year: 2005, voteCount: 200, popularity: 40 }), {
      title: 'SPL',
      year: 2005,
    }),
  (s) => s < 0.62
);
check('续集仍高相似', () => similarity('Mist City', 'Mist City 2'), (s) => s >= 0.9);
check('中文续集仍高相似', () => similarity('杀破狼', '杀破狼2'), (s) => s >= 0.85);

console.log('— 中文别名参与打分 —');
check(
  '中文别名命中',
  () =>
    scoreCandidate(candidate({ title: 'Mist City 2', year: 2001, aliases: ['雾城2'], titleZh: '雾城2' }), {
      title: '雾城2',
      year: 2001,
    }),
  (s) => s >= 0.9
);
check('zhTitles 繁转简', () => zhTitles({ alternative_titles: { titles: [{ iso_3166_1: 'HK', iso_639_1: 'zh', title: '霧城 2' }] } }, 'movie')[0], '雾城2');

console.log('— AI 与本地解析合并 —');
const guess = { title: 'Mist City 2', year: 2001, mediaType: 'movie', specs: { resolution: '1080p' } };
check('AI 有年份时用 AI 的', () => mergeAiMedia(guess, { title: 'Mist City 2', year: 2001 }).year, 2001);
check('AI 漏年份时用文件名的', () => mergeAiMedia(guess, { title: 'Mist City', year: null }), (m) => m.year === 2001 && m.title === 'Mist City 2');
check('AI 年份越界时用文件名的', () => mergeAiMedia(guess, { title: 'Mist City 2', year: 1800 }).year, 2001);
check('都没有年份就是 null', () => mergeAiMedia({ title: 'X', year: null, specs: {} }, { title: 'X', year: null }).year, null);
check('规格取自本地解析', () => mergeAiMedia(guess, { title: 'X', year: 2001 }).specs.resolution, '1080p');
check('AI 年份为字符串也能用', () => mergeAiMedia(guess, { title: 'X', year: '2001' }).year, 2001);
check('剧集没写季数按第一季', () => mergeAiMedia({ ...guess, mediaType: 'tv', season: 1, episode: 5 }, { title: 'X', mediaType: 'tv', episode: 5 }).season, 1);
check('AI 漏集数时用文件名的', () => mergeAiMedia({ ...guess, mediaType: 'tv', season: 3, episode: 8 }, { title: 'X', mediaType: 'tv' }), (m) => m.season === 3 && m.episode === 8);
check('AI 漏判电影时纠正为剧集', () => mergeAiMedia({ ...guess, mediaType: 'tv', season: 2, episode: 7 }, { title: 'X', mediaType: 'movie' }), (m) => m.mediaType === 'tv' && m.season === 2 && m.episode === 7);
check('电影不带季集', () => mergeAiMedia(guess, { title: 'X', mediaType: 'movie' }), (m) => m.season === null && m.episode === null);

console.log('— 剧集不被同名电影顶掉 —');
const tvLock = await (async () => {
  const types = [];
  const fakeSearch = async (type) => {
    types.push(type);
    if (type === 'movie') {
      return [
        {
          tmdbId: 1001,
          mediaType: 'movie',
          title: '雾港疑云',
          originalTitle: 'Harbor Mystery',
          year: 2014,
          voteCount: 900,
          popularity: 5,
        },
      ];
    }
    return [
      {
        tmdbId: 1002,
        mediaType: 'tv',
        title: '雾港',
        originalTitle: 'Fog Harbor',
        year: 2010,
        voteCount: 9000,
        popularity: 30,
      },
    ];
  };
  const r = await findMatchWithRetry(
    { mediaType: 'tv', title: '雾港', year: null, season: 1, episode: 1 },
    0.62,
    { searchFn: fakeSearch, retries: 0 }
  );
  return { types, best: r.best };
})();
check('带集数时只按剧集搜', () => tvLock.types.every((t) => t === 'tv'), true);
check('匹配结果是剧集', () => tvLock.best?.mediaType, 'tv');

console.log('— 中文片名不丢、同名开头不算续集 —');
check('激战与激战奇轮只是同名开头', () => similarity('激战', '激战奇轮'), (s) => s < 0.5);
check(
  '激战不会被判成激战奇轮',
  () =>
    scoreCandidate(candidate({ title: '激战奇轮', originalTitle: '激战奇轮', year: 2013, voteCount: 20, popularity: 5 }), {
      title: '激战',
      year: 2013,
    }),
  (s) => s < 0.62
);
const fireLocal = {
  title: '火龙对决',
  titleAlt: 'Fire of Conscience',
  year: 2010,
  mediaType: 'movie',
  season: null,
  episode: null,
  specs: {},
};
const fireAi = { title: 'Fire of Conscience', titleAlt: null, year: 2010, mediaType: 'movie', season: null, episode: null };
check('AI 只给英文名时保留本地中文主标题', () => mergeAiMedia(fireLocal, fireAi).title, '火龙对决');
check('英文名留作备选查询', () => mergeAiMedia(fireLocal, fireAi).titleAlt, 'Fire of Conscience');
check('英文查询靠别名也能打分', () =>
  scoreCandidate(
    candidate({ title: '火龙对决', originalTitle: '火龙对决', year: 2010, aliases: ['Fire of Conscience'] }),
    { title: 'Fire of Conscience', year: 2010 }
  ),
  (s) => s > 0.9
);
const battleLocal = { title: '激战', titleAlt: 'Unbeatable', year: 2013, mediaType: 'movie', season: null, episode: null, specs: {} };
const battleAi = { title: '激战', titleAlt: 'Unbeatable', year: 2013, mediaType: 'tv', season: 1, episode: null };
check('无季集标记被 AI 判成剧集时按电影搜', () => mergeAiMedia(battleLocal, battleAi).mediaType, 'movie');
const battleMatch = await (async () => {
  const calls = [];
  const fakeSearch = async (type, q) => {
    calls.push(`${type}:${q}`);
    if (type === 'movie' && q === '激战') {
      return [{ ...candidate({ tmdbId: 213015, title: '激战', originalTitle: '激战', year: 2013, voteCount: 200, popularity: 20 }) }];
    }
    if (type === 'tv' && q === '激战') {
      return [{ ...candidate({ tmdbId: 211230, title: '激战奇轮', originalTitle: 'Battle Disc', year: 2013, voteCount: 20, popularity: 5 }) }];
    }
    return [];
  };
  const r = await findMatchWithRetry(mergeAiMedia(battleLocal, battleAi), 0.62, { searchFn: fakeSearch, retries: 0 });
  return { calls, best: r.best };
})();
check('激战先按电影搜且命中电影', () => battleMatch.calls[0], 'movie:激战');
check('激战匹配到《激战》而非《激战奇轮》', () => battleMatch.best?.title, '激战');

console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail ? 1 : 0);
