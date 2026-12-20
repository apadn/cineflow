/**
 * 文件名解析 / TMM 命名 自测脚本
 * 运行：node scripts/test-parse.mjs
 */
import { parseReleaseName } from '../server/src/lib/parser.js';
import { checkFile } from '../server/src/lib/filters.js';
import { buildTarget, renderTemplate, templatesFor } from '../server/src/lib/naming.js';
import { NAMING_PRESETS } from '../server/src/lib/settings.js';

const cases = [
  'Blue.Orbit.1999.1080p.BluRay.x264-GROUP.mkv',
  'North.Harbor.S03E05.2160p.WEB-DL.DDP5.1.H.265-GRP.mkv',
  '[Sample-Raws] 归途的星使 - 01 [SampleSub][WEB-DL][1080p][AVC AAC][CHT][MP4].mp4',
  'Blue Orbit 2.2023.2160p.WEB-DL.H265.mkv',
  'Sample Film (2023) [2160p] [HDR] [BluRay] [x265] [10bit] [5.1].mkv',
  'Show Name - 1x02 - The Title.mkv',
  '旧巷.第01集.1080p.mkv',
  'Star.Drift.2014.REMUX.2160p.mkv',
  'Red Desert.Part.Two.2024.2160p.UHD.BluRay.HEVC.TrueHD.7.1.Atmos-GRP.mkv',
  '北岸.North.Shore.S04E01.Chapter.One.1080p.NF.WEB-DL.mkv',
];

const naming = { ...NAMING_PRESETS.tmm, preset: 'tmm' };
const tpl = templatesFor(naming);

let failed = 0;
for (const name of cases) {
  const g = parseReleaseName(name);
  const media = {
    ...g,
    tmdbId: 12345,
    tvdbId: 6789,
  };
  const target = buildTarget({ media, libraryPath: '/media', namingConfig: naming, ext: '.mkv' });
  const check = (label, cond, got) => {
    if (!cond) {
      failed++;
      console.log(`  ✗ ${label} => ${got}`);
    }
  };
  console.log(`\n${name}`);
  console.log(`  → title="${g.title}" year=${g.year} type=${g.mediaType} S${g.season ?? '-'}E${g.episode ?? '-'}`);
  console.log(`  → ${target.relative.replace(/\\/g, '/')}`);
  check('标题非空', g.title && g.title.length > 0, g.title);
  if (g.mediaType === 'movie') check('路径含年份', target.relative.includes(String(g.year)), target.relative);
  else check('剧集路径含 Season', /Season \d{2}/.test(target.relative), target.relative);
}

/* 季集拆分：剧名 / 第几季 / 第几集 */
const seCases = [
  ['长风录.第二季.第05集.2160p.WEB-DL.mkv', '长风录', 2, 5],
  ['旧巷.第一季.第01集.1080p.mkv', '旧巷', 1, 1],
  ['北岸.North.Shore.S04.1080p.mkv', '北岸 North Shore', 4, null],
  ['静海.EP03.1080p.WEB-DL.mkv', '静海', 1, 3],
  ['North.Harbor.S03E05.2160p.WEB-DL.mkv', 'North Harbor', 3, 5],
];
for (const [name, title, season, episode] of seCases) {
  const g = parseReleaseName(name);
  console.log(`季集拆分: ${name}\n  → title="${g.title}" S${g.season ?? '-'}E${g.episode ?? '-'} type=${g.mediaType}`);
  if (g.title !== title || g.season !== season || g.episode !== episode || g.mediaType !== 'tv') {
    failed++;
    console.log(`  ✗ 期望 "${title}" S${season ?? '-'}E${episode ?? '-'}`);
  }
}

/* 中文片名写在方括号里：不能被当作组名标签清掉 */
const bracketCases = [
  ['[kkapik.com].[杀破狼]SPL.2005.BluRay.1080p.2Audio.DTS-HD.MA.5.1.x265.10bit-ALT.mkv', '杀破狼', 'SPL', 2005],
  ['[人人影视][杀破狼]SPL.2005.1080p.mkv', '杀破狼', 'SPL', 2005],
  ['【杀破狼】SPL.2005.1080p.mkv', '杀破狼', 'SPL', 2005],
  ['[阳光电影www.ygdy8.com]杀破狼.2005.BluRay.1080p.mkv', '杀破狼', null, 2005],
  ['[天堂电影院].1988.1080p.BluRay.mkv', '天堂电影院', null, 1988],
];
for (const [name, title, titleAlt, year] of bracketCases) {
  const g = parseReleaseName(name);
  console.log(`括号片名: ${name}\n  → title="${g.title}" titleAlt=${g.titleAlt} year=${g.year} conf=${g.confidence.toFixed(2)}`);
  if (g.title !== title || (g.titleAlt || null) !== titleAlt || g.year !== year) {
    failed++;
    console.log(`  ✗ 期望 title="${title}" titleAlt=${titleAlt} year=${year}`);
  }
}

/* 纯缩写片名降低置信度，交给 AI 复核 */
const acronym = parseReleaseName('SPL.2005.BluRay.1080p.x264-ALT.mkv');
if (!(acronym.confidence < 0.7)) {
  failed++;
  console.log(`  ✗ 缩写片名置信度过高: ${acronym.confidence}`);
}

/* 模板变量渲染 */
const ctx = { title: 'Test', year: 2024, season: 2, episode: 7, episodeTitle: 'The End', resolution: '2160p' };
const r1 = renderTemplate('${title} - S${season:02}E${episode:02} - ${episodeTitle}', ctx);
console.log(`\n模板渲染: ${r1}`);
if (r1 !== 'Test - S02E07 - The End') {
  failed++;
  console.log('  ✗ 模板渲染结果不符合预期');
}
const r2 = renderTemplate('${title} (${year}) - ${resolution} ${videoFormat}', { ...ctx, videoFormat: '' });
console.log(`空 token 清理: ${r2}`);
if (r2.includes('  ') || r2.endsWith('-')) {
  failed++;
  console.log('  ✗ 空 token 未正确清理');
}

/* 基础过滤：样本 / 体积 / 忽略目录 */
const sampleHit = checkFile('/media/movies/Some.Movie.2020.1080p.sample.mkv', 200 * 1024 * 1024);
console.log(`样本过滤: ${sampleHit.pass ? '未命中' : sampleHit.reason}`);
if (sampleHit.pass) { failed++; console.log('  ✗ 样本文件未被过滤'); }

const tinyHit = checkFile('/media/movies/Tiny.2020.mkv', 10 * 1024 * 1024);
console.log(`体积过滤: ${tinyHit.pass ? '未命中' : tinyHit.reason}`);
if (tinyHit.pass) { failed++; console.log('  ✗ 小体积文件未被过滤'); }

const ignoredDir = checkFile('/media/movies/@eaDir/Whatever.2020.mkv', 200 * 1024 * 1024);
console.log(`忽略目录: ${ignoredDir.pass ? '未命中' : ignoredDir.reason}`);
if (ignoredDir.pass) { failed++; console.log('  ✗ 忽略目录未生效'); }

console.log(`\n${failed === 0 ? '✅ 全部通过' : `❌ ${failed} 项未通过`}`);
process.exit(failed === 0 ? 0 : 1);
