import assert from 'node:assert';
import { pickTitle, hasCJK, toSimplified } from '../server/src/services/tmdb.js';

let pass = 0;
let fail = 0;

function check(label, actual, expected) {
  const ok = actual === expected;
  if (ok) pass += 1;
  else {
    fail += 1;
    console.log(`❌ ${label}\n   实际: ${JSON.stringify(actual)}\n   期望: ${JSON.stringify(expected)}`);
  }
}

console.log('— 中文判定 —');
check('中文', hasCJK('雾城2'), true);
check('英文', hasCJK('Mist City 2'), false);
check('中英混排', hasCJK('Running 雾城'), true);
check('空值', hasCJK(''), false);

console.log('— 电影：主标题英文，别名有中文 —');
{
  const data = {
    title: 'Mist City 2',
    original_title: 'Mist City 2',
    alternative_titles: {
      titles: [
        { iso_3166_1: 'US', iso_639_1: 'en', title: 'Mist City 2' },
        { iso_3166_1: 'HK', iso_639_1: 'zh', title: '雾城2' },
        { iso_3166_1: 'CN', iso_639_1: 'zh', title: '雾城2' },
      ],
    },
  };
  check('取 CN 简体', pickTitle(data, 'movie', 'Mist City 2'), '雾城2');
}

console.log('— 主标题已是中文 —');
{
  const data = {
    title: '雾城2',
    original_title: 'Mist City 2',
    alternative_titles: { titles: [{ iso_3166_1: 'HK', title: '雾城2' }] },
  };
  check('保留主标题', pickTitle(data, 'movie', 'Mist City 2'), '雾城2');
}

console.log('— 只有 HK 繁体 —');
{
  const data = {
    title: 'Mist City 2',
    alternative_titles: { titles: [{ iso_3166_1: 'HK', iso_639_1: 'zh', title: '雾城2' }] },
  };
  check('繁体转简体', pickTitle(data, 'movie', 'Mist City 2'), '雾城2');
}

console.log('— 别名语言码写成 cn —');
{
  const data = {
    title: 'Mist City 2',
    alternative_titles: { titles: [{ iso_3166_1: 'HK', iso_639_1: 'cn', title: '雾城2' }] },
  };
  check('认 cn 语言码', pickTitle(data, 'movie', 'Mist City 2'), '雾城2');
}

console.log('— 无任何中文 —');
{
  const data = {
    title: 'Blue Orbit',
    original_title: 'Blue Orbit',
    alternative_titles: { titles: [{ iso_3166_1: 'US', title: 'Blue Orbit' }] },
  };
  check('保持英文', pickTitle(data, 'movie', 'Blue Orbit'), 'Blue Orbit');
}

console.log('— 别名里的英文条目不算中文 —');
{
  const data = {
    title: 'Red Desert',
    alternative_titles: { titles: [{ iso_3166_1: 'CN', iso_639_1: 'zh', title: 'Red Desert' }] },
  };
  check('跳过英文别名', pickTitle(data, 'movie', 'Red Desert'), 'Red Desert');
}

console.log('— 剧集结构 —');
{
  const data = {
    name: 'North Harbor',
    original_name: 'North Harbor',
    alternative_titles: { results: [{ iso_3166_1: 'CN', iso_639_1: 'zh', title: '北港' }] },
  };
  check('剧集取中文', pickTitle(data, 'tv', 'North Harbor'), '北港');
}

console.log('— 中文只存在 translations 里 —');
{
  const data = {
    title: 'Mist City 2',
    alternative_titles: { titles: [] },
    translations: {
      translations: [
        { iso_3166_1: 'US', iso_639_1: 'en', data: { title: 'Mist City 2' } },
        { iso_3166_1: 'TW', iso_639_1: 'zh', data: { title: '雾城2' } },
        { iso_3166_1: 'CN', iso_639_1: 'zh', data: { title: '雾城2' } },
      ],
    },
  };
  check('从 translations 取中文', pickTitle(data, 'movie', 'Mist City 2'), '雾城2');
}

console.log('— 繁简转换 —');
check('繁体转简体', toSimplified('雾城 2'), '雾城2');
check('中文与数字间空格', toSimplified('雾城 2'), '雾城2');
check('已是简体不变', toSimplified('雾城2'), '雾城2');
check('英文原样', toSimplified('Mist City 2'), 'Mist City 2');
check('空值', toSimplified(''), '');

console.log('— TMDB 真实数据形状（只有繁体） —');
{
  const data = {
    title: 'Mist City 2',
    original_title: 'Mist City 2',
    translations: {
      translations: [{ iso_3166_1: 'HK', iso_639_1: 'zh', data: { title: '雾城 2' } }],
    },
    alternative_titles: { titles: [{ iso_3166_1: 'HK', iso_639_1: 'cn', title: '雾城 2' }] },
  };
  check('最终结果为简体无空格', pickTitle(data, 'movie', 'Mist City 2'), '雾城2');
}

console.log('— 缺字段 —');
check('全空', pickTitle({}, 'movie', ''), '');
check('只有原名', pickTitle({}, 'movie', 'Some Title'), 'Some Title');
check('无 alternative_titles', pickTitle({ title: 'Abc' }, 'movie', 'Abc'), 'Abc');

console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail ? 1 : 0);
