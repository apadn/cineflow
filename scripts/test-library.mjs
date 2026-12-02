/**
 * 媒体库归类与选库 自测脚本
 * 运行：node scripts/test-library.mjs
 */
import { classifyMedia, pickLibraryFrom } from '../server/src/services/scraper.js';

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

/* ---------------- 归类 ---------------- */
console.log('[1] 归类');

eq(
  '好莱坞片 → 外语',
  classifyMedia({ mediaType: 'movie', genreIds: [18, 80], originalLanguage: 'en', countryCodes: ['US'] }),
  'foreign'
);
eq(
  '守法公民(2009) → 外语',
  classifyMedia({ mediaType: 'movie', genreIds: [18, 53, 80], originalLanguage: 'en', countryCodes: ['US'] }),
  'foreign'
);
eq(
  '普通话片 → 华语',
  classifyMedia({ mediaType: 'movie', genreIds: [18], originalLanguage: 'zh', countryCodes: ['CN'] }),
  'chinese'
);
eq(
  '粤语港片 → 华语',
  classifyMedia({ mediaType: 'movie', genreIds: [18], originalLanguage: 'cn', countryCodes: ['HK'] }),
  'chinese'
);
eq(
  '语言缺失但地区为 TW → 华语',
  classifyMedia({ mediaType: 'movie', genreIds: [18], originalLanguage: '', countryCodes: ['TW'] }),
  'chinese'
);
eq(
  '日语片 → 日韩',
  classifyMedia({ mediaType: 'movie', genreIds: [18], originalLanguage: 'ja', countryCodes: ['JP'] }),
  'jpkr'
);
eq(
  '韩剧 → 日韩',
  classifyMedia({ mediaType: 'tv', genreIds: [18], originalLanguage: 'ko', countryCodes: ['KR'] }),
  'jpkr'
);
eq(
  '动画优先于地区',
  classifyMedia({ mediaType: 'movie', genreIds: [16, 12], originalLanguage: 'en', countryCodes: ['US'] }),
  'anime'
);
eq(
  '国产动画也进动画库',
  classifyMedia({ mediaType: 'movie', genreIds: [16], originalLanguage: 'zh', countryCodes: ['CN'] }),
  'anime'
);
eq(
  '动画剧集 → 动漫',
  classifyMedia({ mediaType: 'tv', genreIds: [16, 10759], originalLanguage: 'ja', countryCodes: ['JP'] }),
  'anime_tv'
);
eq(
  '纪录片',
  classifyMedia({ mediaType: 'tv', genreIds: [99], originalLanguage: 'en', countryCodes: ['US'] }),
  'documentary'
);
eq(
  '综艺',
  classifyMedia({ mediaType: 'tv', genreIds: [10764], originalLanguage: 'zh', countryCodes: ['CN'] }),
  'variety'
);
eq(
  '美剧 → 外语',
  classifyMedia({ mediaType: 'tv', genreIds: [18], originalLanguage: 'en', countryCodes: ['US'] }),
  'foreign'
);
eq('空详情不报错', classifyMedia(), 'foreign');

/* ---------------- 选库 ---------------- */
console.log('\n[2] 选库');
const libs = [
  { id: '1', name: '华语电影', path: '/media/华语电影', mediaType: 'movie', isDefault: true, category: 'chinese' },
  { id: '2', name: '外语电影', path: '/media/外语电影', mediaType: 'movie', category: 'foreign' },
  { id: '3', name: '动画电影', path: '/media/动画电影', mediaType: 'movie', category: 'anime' },
  { id: '4', name: '动漫', path: '/media/动漫', mediaType: 'tv', isDefault: true, category: 'anime_tv' },
  { id: '5', name: '国产剧', path: '/media/国产剧', mediaType: 'tv', category: 'chinese' },
  { id: '6', name: '日韩剧', path: '/media/日韩剧', mediaType: 'tv', category: 'jpkr' },
  { id: '7', name: '欧美剧', path: '/media/欧美剧', mediaType: 'tv', category: 'foreign' },
];

eq(
  '外语片落外语电影',
  pickLibraryFrom(libs, 'movie', { mediaType: 'movie', genreIds: [18], originalLanguage: 'en', countryCodes: ['US'] })?.name,
  '外语电影'
);
eq(
  '华语片落华语电影',
  pickLibraryFrom(libs, 'movie', { mediaType: 'movie', genreIds: [18], originalLanguage: 'zh', countryCodes: ['CN'] })?.name,
  '华语电影'
);
eq(
  '动画落动画电影',
  pickLibraryFrom(libs, 'movie', { mediaType: 'movie', genreIds: [16], originalLanguage: 'ja', countryCodes: ['JP'] })?.name,
  '动画电影'
);
eq(
  '动画电影只进动画电影库',
  pickLibraryFrom(libs, 'movie', { mediaType: 'movie', genreIds: [16], originalLanguage: 'en', countryCodes: ['US'] })?.name,
  '动画电影'
);
eq(
  '动画剧集进动漫库',
  pickLibraryFrom(libs, 'tv', { mediaType: 'tv', genreIds: [16], originalLanguage: 'ja', countryCodes: ['JP'] })?.name,
  '动漫'
);
eq(
  '旧配置 anime 的剧集库仍可用',
  pickLibraryFrom(
    [
      { id: 'm', name: '电影库', path: '/m', mediaType: 'movie', isDefault: true },
      { id: 't', name: '老动漫库', path: '/t', mediaType: 'tv', isDefault: true, category: 'anime' },
    ],
    'tv',
    { mediaType: 'tv', genreIds: [16], originalLanguage: 'ja' }
  )?.name,
  '老动漫库'
);
eq(
  '韩剧落日韩剧',
  pickLibraryFrom(libs, 'tv', { mediaType: 'tv', genreIds: [18], originalLanguage: 'ko', countryCodes: ['KR'] })?.name,
  '日韩剧'
);
eq(
  '美剧落欧美剧',
  pickLibraryFrom(libs, 'tv', { mediaType: 'tv', genreIds: [18], originalLanguage: 'en', countryCodes: ['US'] })?.name,
  '欧美剧'
);

const noCategory = [
  { id: 'a', name: '主库', path: '/media/主库', mediaType: 'movie', isDefault: true },
];
eq('未设归类时回退默认库', pickLibraryFrom(noCategory, 'movie', { mediaType: 'movie', genreIds: [18], originalLanguage: 'en' })?.name, '主库');
eq(
  '无匹配归类时回退默认库',
  pickLibraryFrom(
    [
      { id: 'p', name: '华语电影', path: '/p', mediaType: 'movie', isDefault: true, category: 'chinese' },
      { id: 'q', name: '动画电影', path: '/q', mediaType: 'movie', category: 'anime' },
    ],
    'movie',
    { mediaType: 'movie', genreIds: [18], originalLanguage: 'fr', countryCodes: ['FR'] }
  )?.name,
  '华语电影'
);
eq('法语片按外语归类', classifyMedia({ mediaType: 'movie', genreIds: [18], originalLanguage: 'fr', countryCodes: ['FR'] }), 'foreign');
eq('没有可用库返回 null', pickLibraryFrom([], 'movie', {}), null);
eq(
  '禁用的库不参与',
  pickLibraryFrom(
    [
      { id: 'x', name: '关掉的', path: '/x', mediaType: 'movie', category: 'foreign', enabled: false },
      { id: 'y', name: '默认', path: '/y', mediaType: 'movie', isDefault: true },
    ],
    'movie',
    { mediaType: 'movie', genreIds: [18], originalLanguage: 'en' }
  )?.name,
  '默认'
);

console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail === 0 ? 0 : 1);
