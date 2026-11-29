/**
 * 入库通知文案测试
 * 主题：片名-已入库  /  正文：类别、评分、大小、质量
 */
import { buildDoneNotify, formatSize } from '../server/src/services/notify.js';

let pass = 0;
let fail = 0;

function check(name, actual, expected) {
  if (actual === expected) {
    pass += 1;
    console.log(`  ok   ${name}`);
  } else {
    fail += 1;
    console.log(`  FAIL ${name}\n    期望: ${JSON.stringify(expected)}\n    实际: ${JSON.stringify(actual)}`);
  }
}

console.log('— 电影 —');
{
  const r = buildDoneNotify({
    details: { mediaType: 'movie', title: '沙丘 2', year: 2024, genres: ['科幻', '冒险'], rating: 8.12 },
    media: { specs: { resolution: '2160p', videoFormat: 'BluRay', videoCodec: 'HEVC', hdr: 'HDR' } },
    size: 13310894080,
  });
  check('主题含年份', r.title, '沙丘 2（2024）已入库');
  check('正文', r.body, ['类别：科幻 / 冒险', '评分：8.1', '大小：12.4 GB', '质量：2160p BluRay HEVC HDR'].join('\n'));
}

console.log('— 剧集 —');
{
  const r = buildDoneNotify({
    details: { mediaType: 'tv', title: '黑岛', year: 2023, genres: ['剧情'], rating: 7.456 },
    media: { season: 1, episode: 3, specs: { resolution: '1080p', videoFormat: 'WEB-DL' } },
    size: 1610612736,
  });
  check('剧集主题', r.title, '黑岛（2023）S01E03 已入库');
  check('正文', r.body, ['类别：剧情', '评分：7.5', '大小：1.5 GB', '质量：1080p WEB-DL'].join('\n'));
}

console.log('— 字段缺失 —');
{
  const r = buildDoneNotify({
    details: { mediaType: 'movie', title: '无名', genres: [], rating: 0 },
    media: { specs: {} },
    size: 0,
  });
  check('无年份时不加括号', r.title, '无名已入库');
  check('正文', r.body, ['类别：未知', '评分：暂无', '大小：未知', '质量：未知'].join('\n'));
}

console.log('— 分辨率为容器探测值 —');
{
  const r = buildDoneNotify({
    details: { mediaType: 'movie', title: '黑岛', year: 2023, genres: ['剧情'], rating: 7 },
    media: { specs: { videoCodec: 'HEVC' } },
    size: 2147483648,
    resolution: '2160p',
  });
  check('质量含探测分辨率', r.body.split('\n')[3], '质量：2160p HEVC');
}

console.log('— 体积换算 —');
{
  check('GB', formatSize(8 * 1024 ** 3), '8 GB');
  check('MB', formatSize(700 * 1024 ** 2), '700 MB');
  check('KB', formatSize(2048), '2 KB');
  check('TB', formatSize(3.5 * 1024 ** 4), '3.5 TB');
}

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail ? 1 : 0);
