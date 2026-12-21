/**
 * AI 提示词与解析单测
 * 重点覆盖本地小模型的常见跑偏：代码块包裹、单引号、尾逗号、中文引号、
 * key: value 行格式、标题带点号/水印/年份、集数留在标题里。
 */
import {
  parseAiOutput,
  normalizeAiResult,
  normalizeTitle,
  buildMessages,
  DEFAULT_PROMPT,
} from '../server/src/lib/aiPrompt.js';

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

function eq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  check(name, a === e, `实际 ${a} 期望 ${e}`);
}

console.log('\n[1] 标准与残缺 JSON 解析');
eq(
  '标准 JSON',
  parseAiOutput('{"title":"雾城","year":1997}'),
  { title: '雾城', year: 1997 }
);
eq(
  '代码块包裹',
  parseAiOutput('```json\n{"title":"Blue Orbit","year":1999}\n```'),
  { title: 'Blue Orbit', year: 1999 }
);
eq(
  '前后带解释文字',
  parseAiOutput('好的，结果如下：\n{"title":"雾城","year":1997}\n希望有帮助'),
  { title: '雾城', year: 1997 }
);
eq(
  '单引号 + 尾逗号',
  parseAiOutput("{'title':'雾城','year':1997,}"),
  { title: '雾城', year: 1997 }
);
eq(
  '中文引号',
  parseAiOutput('{“title”:“雾城”,“year”:1997}'),
  { title: '雾城', year: 1997 }
);
eq(
  '键名无引号',
  parseAiOutput('{title:"雾城",year:1997,mediaType:"movie"}'),
  { title: '雾城', year: 1997, mediaType: 'movie' }
);
eq(
  '逐行 key: value（完全不是 JSON）',
  parseAiOutput('title: 雾城\ntitleAlt: Mist City\nyear: 1997\nmediaType: movie'),
  { title: '雾城', titleAlt: 'Mist City', year: '1997', mediaType: 'movie' }
);
eq('空输出', parseAiOutput(''), null);
eq('无关文本', parseAiOutput('I cannot help with that.'), null);

console.log('\n[2] 标题规范化（截图里的真实失败案例）');
eq(
  'AI 用点号连接中英混排',
  normalizeTitle('雾城.Mist.City'),
  '雾城 Mist City'
);
eq(
  '站点水印',
  normalizeTitle('(www.example.com)雾城 Mist City 1997'),
  '雾城 Mist City 1997'
);
eq('裸域名水印', normalizeTitle('example.com 雾城'), '雾城');
eq('书名号', normalizeTitle('《雾城》'), '雾城');
eq('下划线分隔', normalizeTitle('North_Harbor_S03E05'), 'North Harbor S03E05');
eq('保留词内连字符', normalizeTitle('Spider-Man'), 'Spider-Man');
eq('不误伤小数', normalizeTitle('Blade Runner 2049 3.5'), 'Blade Runner 2049 3.5');

console.log('\n[3] 结果归一');
eq(
  '中英混排拆出 titleAlt',
  (() => {
    const r = normalizeAiResult({
      title: '雾城.Mist.City',
      titleAlt: 'Mist City',
      year: 1997,
      mediaType: 'movie',
    });
    return [r.title, r.titleAlt, r.year, r.mediaType];
  })(),
  ['雾城 Mist City', 'Mist City', 1997, 'movie']
);
eq(
  '年份留在标题末尾时剥离',
  (() => {
    const r = normalizeAiResult({ title: '雾城 1997', mediaType: 'movie' });
    return [r.title, r.year];
  })(),
  ['雾城', 1997]
);
eq(
  '集数留在标题里时剥离',
  (() => {
    const r = normalizeAiResult({ title: 'North Harbor S03E05', mediaType: 'tv' });
    return [r.title, r.season, r.episode];
  })(),
  ['North Harbor', 3, 5]
);
eq(
  '中文「第X季第X集」留在标题里',
  (() => {
    const r = normalizeAiResult({ title: '长风录 第二季 第05集', mediaType: 'movie' });
    return [r.title, r.mediaType, r.season, r.episode];
  })(),
  ['长风录', 'tv', 2, 5]
);
eq(
  '只有集数时默认第一季',
  (() => {
    const r = normalizeAiResult({ title: '静海 EP03', mediaType: 'tv' });
    return [r.title, r.season, r.episode];
  })(),
  ['静海', 1, 3]
);
eq(
  '只有季数时集为空',
  (() => {
    const r = normalizeAiResult({ title: '北岸 第2季', mediaType: 'tv' });
    return [r.title, r.season, r.episode];
  })(),
  ['北岸', 2, null]
);
eq(
  '英文 Season X Episode Y',
  (() => {
    const r = normalizeAiResult({ title: 'North Harbor Season 2 Episode 8', mediaType: 'tv' });
    return [r.title, r.season, r.episode];
  })(),
  ['North Harbor', 2, 8]
);
eq(
  '模型漏填 season 时按第一季',
  (() => {
    const r = normalizeAiResult({ title: '静海', mediaType: 'tv', episode: 7 });
    return [r.season, r.episode];
  })(),
  [1, 7]
);
eq(
  '中文媒体类型',
  (() => {
    const r = normalizeAiResult({ title: '静海', 类型: '电视剧' });
    return [r.mediaType, r.season];
  })(),
  ['tv', 1]
);
eq(
  '电影不带季集',
  (() => {
    const r = normalizeAiResult({ title: '雾城', mediaType: 'movie', season: 2, episode: 3 });
    return [r.season, r.episode];
  })(),
  [null, null]
);
eq('标题为空返回 null', normalizeAiResult({ title: '' }), null);
eq('只有符号返回 null', normalizeAiResult({ title: '---' }), null);

console.log('\n[4] 提示词组装');
const built = buildMessages('Blue.Orbit.1999.1080p.BluRay.x264-GRP.mkv', { title: 'Blue Orbit', year: 1999 }, '');
check('包含内置规则', built.user.includes('只输出一行 JSON'));
check('提示词要求拆出季集', built.user.includes('season 写第几季') && built.user.includes('没写第几季的剧集就是第一季'));
check('包含多个示例', (built.user.match(/^文件名：/gm) || []).length >= 5);
check('文件名去掉扩展名', /文件名：Blue\.Orbit\.1999\.1080p\.BluRay\.x264-GRP$/m.test(built.user));
check('附带本地解析参考', built.user.includes('Blue Orbit'));
check('system 强约束', built.system.includes('只输出一行 JSON'));

const withCustom = buildMessages('a.mkv', null, '日文标题转罗马字');
check('自定义要求被追加', withCustom.user.includes('补充要求') && withCustom.user.includes('日文标题转罗马字'));
check('追加不破坏内置格式', withCustom.user.includes('"title":"","titleAlt":null'));
check('默认提示词含 titleAlt 字段', DEFAULT_PROMPT.includes('titleAlt'));

eq(
  '模型把中英文放反时纠正为中文主标题',
  (() => {
    const r = normalizeAiResult({ title: 'Fire of Conscience', titleAlt: '火龙对决', year: 2010, mediaType: 'movie' });
    return [r.title, r.titleAlt];
  })(),
  ['火龙对决', 'Fire of Conscience']
);

console.log(`\n结果：${pass} 通过，${fail} 失败\n`);
process.exit(fail ? 1 : 0);
