/**
 * 媒体库大类 / 分类子目录 / 选库 自测脚本
 * 运行：node scripts/test-library.mjs
 */
import path from 'node:path';
import {
  classifyMedia,
  classifySubfolder,
  libraryRoot,
  pickLibraryFrom,
} from '../server/src/services/scraper.js';

let pass = 0;
let fail = 0;
const eq = (name, actual, expected) => {
  if (actual === expected) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    console.log(`  ✗ ${name} — 期望 ${expected}，实际 ${actual}`);
  }
};

const movie = (genreIds, lang, codes) => ({
  mediaType: 'movie',
  genreIds,
  originalLanguage: lang,
  countryCodes: codes,
});
const tv = (genreIds, lang, codes) => ({
  mediaType: 'tv',
  genreIds,
  originalLanguage: lang,
  countryCodes: codes,
});

/* ---------------- 大类 ---------------- */
console.log('[1] 大类');
eq('电影 → movie', classifyMedia(movie([18], 'en', ['US'])), 'movie');
eq('剧集 → tv', classifyMedia(tv([18], 'en', ['US'])), 'tv');
eq('动画电影仍归电影库', classifyMedia(movie([16], 'ja', ['JP'])), 'movie');
eq('动画剧集 → 动漫', classifyMedia(tv([16, 10759], 'ja', ['JP'])), 'anime');
eq('空详情默认电影', classifyMedia(), 'movie');

/* ---------------- 分类子目录 ---------------- */
console.log('\n[2] 分类子目录');
eq('好莱坞片 → 外语电影', classifySubfolder(movie([18, 80], 'en', ['US'])), '外语电影');
eq('法语片 → 外语电影', classifySubfolder(movie([18], 'fr', ['FR'])), '外语电影');
eq('普通话片 → 华语电影', classifySubfolder(movie([18], 'zh', ['CN'])), '华语电影');
eq('粤语港片 → 华语电影', classifySubfolder(movie([18], 'cn', ['HK'])), '华语电影');
eq('语言缺失但地区 TW → 华语电影', classifySubfolder(movie([18], '', ['TW'])), '华语电影');
eq('日语片 → 日韩电影', classifySubfolder(movie([18], 'ja', ['JP'])), '日韩电影');
eq('动画电影 → 动画电影', classifySubfolder(movie([16], 'en', ['US'])), '动画电影');
eq('国产动画电影 → 动画电影', classifySubfolder(movie([16], 'zh', ['CN'])), '动画电影');
eq('动画剧集不分子目录', classifySubfolder(tv([16], 'ja', ['JP'])), '');
eq('美剧 → 欧美剧', classifySubfolder(tv([18], 'en', ['US'])), '欧美剧');
eq('国产剧 → 国产剧', classifySubfolder(tv([18], 'zh', ['CN'])), '国产剧');
eq('韩剧 → 日韩剧', classifySubfolder(tv([18], 'ko', ['KR'])), '日韩剧');
eq('综艺 → 综艺', classifySubfolder(tv([10764], 'zh', ['CN'])), '综艺');
eq('电影纪录片 → 纪录片', classifySubfolder(movie([99], 'en', ['US'])), '纪录片');
eq('剧集纪录片 → 纪录片', classifySubfolder(tv([99], 'en', ['US'])), '纪录片');

/* ---------------- 选库 ---------------- */
console.log('\n[3] 选库');
const libs = [
  { id: '1', name: '电影', path: '/media/电影', mediaType: 'movie', isDefault: true },
  { id: '2', name: '剧集', path: '/media/剧集', mediaType: 'tv', isDefault: true },
  { id: '3', name: '动漫', path: '/media/动漫', mediaType: 'anime', isDefault: true },
];

eq('外语片进电影库', pickLibraryFrom(libs, movie([18], 'en', ['US']))?.name, '电影');
eq('华语片进电影库', pickLibraryFrom(libs, movie([18], 'zh', ['CN']))?.name, '电影');
eq('动画电影进电影库', pickLibraryFrom(libs, movie([16], 'ja', ['JP']))?.name, '电影');
eq('美剧进剧集库', pickLibraryFrom(libs, tv([18], 'en', ['US']))?.name, '剧集');
eq('动画剧集进动漫库', pickLibraryFrom(libs, tv([16], 'ja', ['JP']))?.name, '动漫');
eq('没配动漫库返回 null', pickLibraryFrom([libs[0], libs[1]], tv([16], 'ja', ['JP'])), null);
eq(
  '多个同类库取默认',
  pickLibraryFrom(
    [
      { id: 'a', name: '旧电影库', path: '/a', mediaType: 'movie' },
      { id: 'b', name: '主电影库', path: '/b', mediaType: 'movie', isDefault: true },
    ],
    movie([18], 'en', ['US'])
  )?.name,
  '主电影库'
);
eq(
  '禁用的库不参与',
  pickLibraryFrom(
    [
      { id: 'x', name: '关掉的', path: '/x', mediaType: 'movie', enabled: false },
      { id: 'y', name: '默认', path: '/y', mediaType: 'movie', isDefault: true },
    ],
    movie([18], 'en', ['US'])
  )?.name,
  '默认'
);

/* ---------------- 落盘根目录 ---------------- */
console.log('\n[4] 落盘根目录');
const [movieLib, tvLib, animeLib] = libs;

eq(
  '电影库 + 外语片',
  libraryRoot(movieLib, movie([18], 'en', ['US'])),
  path.join('/media/电影', '外语电影')
);
eq(
  '电影库 + 动画片',
  libraryRoot(movieLib, movie([16], 'zh', ['CN'])),
  path.join('/media/电影', '动画电影')
);
eq(
  '剧集库 + 国产剧',
  libraryRoot(tvLib, tv([18], 'zh', ['CN'])),
  path.join('/media/剧集', '国产剧')
);
eq('动漫库不加子目录', libraryRoot(animeLib, tv([16], 'ja', ['JP'])), '/media/动漫');
eq(
  '关闭子目录时直接用库根',
  libraryRoot({ ...movieLib, subfolders: false }, movie([18], 'en', ['US'])),
  '/media/电影'
);

console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail === 0 ? 0 : 1);
