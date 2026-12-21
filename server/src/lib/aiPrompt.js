/**
 * AI 文件名清洗：提示词与输出解析
 *
 * 设计取向是「小模型优先」：本地跑的 3B~8B 模型对长规则和格式约束的遵循度差，
 * 所以提示词只留 8 条核心规则 + 6 个短示例，并把格式要求写死在示例里；
 * 解析侧不依赖模型守规矩，JSON / 残缺 JSON / key: value / 纯文本四层兜底。
 */

import { toCount, CJK_NUM } from './cnNumber.js';

export const DEFAULT_PROMPT = `任务：从影视文件名中提取信息，只输出一行 JSON。

规则：
1. title 是作品名称。删掉网址、站点名、发布组、画质(1080p/2160p)、编码(x264/HEVC)、音轨(DDP5.1)、字幕和语言标记。英文单词之间用空格，不要用点号连接。
2. 片名末尾的续集编号是片名的一部分，必须保留：Mist City 2 不能写成 Mist City，雾城 2 的 2 不能删。紧挨着数字后面的 4 位数字是年份，属于 year 而不是片名。
3. 中英文名都出现时，title 填中文名，titleAlt 填英文名；只有一种语言时 titleAlt 填 null。
4. year 是 4 位年份，没有就填 null。
5. 剧集拆成三段：title 只写剧名，season 写第几季，episode 写第几集，季号和集号都不能留在 title 里。
   季集标记的形式：S01E02、S03、Season 2、第2季、EP05、E05、第05集、剧名 - 05。
6. 没写第几季的剧集就是第一季，season 填 1。整季合集只有季数没有集数时，episode 填 null。
7. 剧集 mediaType 填 "tv"；电影填 "movie"，season 和 episode 都填 null。
8. confidence 是 0 到 1 的小数。

输出格式（严格照抄键名）：
{"title":"","titleAlt":null,"year":null,"mediaType":"movie","season":null,"episode":null,"confidence":0.9}

示例1：
文件名：Blue.Orbit.1999.1080p.BluRay.x264-GRP.mkv
{"title":"Blue Orbit","titleAlt":null,"year":1999,"mediaType":"movie","season":null,"episode":null,"confidence":0.98}

示例2：
文件名：(www.example.com)雾城 Mist City 1997
{"title":"雾城","titleAlt":"Mist City","year":1997,"mediaType":"movie","season":null,"episode":null,"confidence":0.95}

示例3：
文件名：North.Harbor.S03E05.2160p.WEB-DL.DDP5.1.H.265-GRP.mkv
{"title":"North Harbor","titleAlt":null,"year":null,"mediaType":"tv","season":3,"episode":5,"confidence":0.97}

示例4：
文件名：长风录.第二季.第05集.2160p.WEB-DL.mkv
{"title":"长风录","titleAlt":null,"year":null,"mediaType":"tv","season":2,"episode":5,"confidence":0.95}

示例5：
文件名：静海.EP03.1080p.WEB-DL.mkv
{"title":"静海","titleAlt":null,"year":null,"mediaType":"tv","season":1,"episode":3,"confidence":0.94}

示例6：
文件名：Mist.City.2.2001.BluRay.1080p.x265-ALT.mkv
{"title":"Mist City 2","titleAlt":null,"year":2001,"mediaType":"movie","season":null,"episode":null,"confidence":0.96}`;

const SYSTEM_PROMPT = '你是文件名解析器，只输出一行 JSON，不要任何解释。';

function stripExt(name) {
  return String(name || '').replace(/\.[a-z0-9]{2,5}$/i, '');
}

/**
 * 组装对话消息。自定义提示词作为「补充要求」追加在默认提示词之后，
 * 而不是整体替换 —— 默认提示词里的输出格式约束一旦丢掉，小模型基本必然跑偏。
 */
export function buildMessages(fileName, guess, customPrompt) {
  const parts = [DEFAULT_PROMPT];
  const extra = (customPrompt || '').trim();
  if (extra) parts.push(`\n补充要求（与上面规则冲突时以补充要求为准）：\n${extra}`);
  parts.push(`\n文件名：${stripExt(fileName)}`);
  if (guess?.title) {
    parts.push(`本地解析参考（可能不准，可忽略）：${guess.title}${guess.year ? ` / ${guess.year}` : ''}`);
  }
  parts.push('输出：');
  return { system: SYSTEM_PROMPT, user: parts.join('\n') };
}

/* ------------------------------ 解析 ------------------------------ */

function tryJson(text) {
  try {
    const obj = JSON.parse(text);
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : null;
  } catch {
    return null;
  }
}

/** 从混杂文本里截取第一个括号平衡的 JSON 对象 */
function extractBalanced(text) {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let quote = '';
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (ch === '\\') i++;
      else if (ch === quote) inStr = false;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = true;
      quote = ch;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return tryJson(text.slice(start, i + 1));
    }
  }
  return null;
}

/** 修复小模型常见的 JSON 变形：中文引号、尾逗号、键名无引号、值用单引号 */
function repairJson(text) {
  let t = text.replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'");
  t = t.replace(/,\s*([}\]])/g, '$1');
  t = t.replace(/'([A-Za-z_][A-Za-z0-9_]*)'\s*:/g, '"$1":'); // 单引号键名
  t = t.replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":');
  t = t.replace(/:\s*'(-?\d+(?:\.\d+)?)'/g, ': $1'); // 纯数字保留类型，否则 1997 会变字符串
  t = t.replace(/:\s*'([^']*)'/g, ': "$1"');
  return t;
}

/** 完全不给 JSON、直接逐行 key: value 时兜底 */
function parseKeyValue(text) {
  const obj = {};
  const re = /["']?([A-Za-z_][A-Za-z0-9_]*)["']?\s*[:：=]\s*([^\n,}]+)/g;
  let m = re.exec(text);
  while (m) {
    const val = m[2].trim().replace(/^["']|["']$/g, '').trim();
    obj[m[1]] = /^(null|none|undefined|无|未知)$/i.test(val) ? null : val;
    m = re.exec(text);
  }
  return Object.keys(obj).length ? obj : null;
}

/** 四层兜底：标准 JSON → 截取对象 → 修复后重试 → key:value */
export function parseAiOutput(text) {
  if (!text) return null;
  const raw = String(text).trim();
  if (!raw) return null;
  const cleaned = raw.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();

  return (
    tryJson(cleaned) ||
    extractBalanced(cleaned) ||
    tryJson(repairJson(cleaned)) ||
    extractBalanced(repairJson(cleaned)) ||
    parseKeyValue(cleaned)
  );
}

/* ------------------------------ 清洗 ------------------------------ */

/**
 * 标题规范化：站点水印、书名号、点号/下划线分隔都在这里处理。
 * 「雾城.Mist.City」这种输出必须先还原成空格分隔，否则后续中英拆词检索完全失效。
 */
export function normalizeTitle(input) {
  if (input === undefined || input === null) return '';
  let t = String(input).trim();
  if (!t) return '';

  // 站点水印：(www.xxx.com)、(xxx.com)、https://xxx
  t = t.replace(/[(（\[【]?\s*(?:https?:\/\/)?(?:www\.)?[\w-]+\.(?:com|net|org|cc|cn|tv|me|xyz|top|vip|la|in|io)\b[^\s)）\]】]*\s*[)）\]】]?/gi, ' ');
  // 书名号/引号包裹
  t = t.replace(/^[《〈「『【\["'“”]+/, '').replace(/[》〉」』】\]"'“”]+$/, '');
  // 点号、下划线当分隔符（避免误伤 3.5 这类小数）
  t = t.replace(/(?<!\d)[._]+|[._]+(?!\d)/g, ' ');
  // 只吃两侧带空白的连字符，保留 Spider-Man 这类词内连接符
  t = t.replace(/\s+[-–—·]+\s+/g, ' ').replace(/^[-–—·\s]+/, '');
  t = t.replace(/\s+/g, ' ').trim();

  return t;
}

function toPositiveInt(value) {
  if (value === null || value === undefined) return null;
  const direct = Number(value);
  if (Number.isFinite(direct) && direct > 0 && direct < 10000) return Math.trunc(direct);
  const m = String(value).match(/\d+/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) && n > 0 && n < 10000 ? n : null;
}

function firstString(raw, keys) {
  for (const key of keys) {
    const v = raw?.[key];
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  return null;
}

/** 「第2季」「Season 2」「S03」 */const SEASON_TAIL = new RegExp(
  `^(.*?)[\\s.·_-]*(?:第\\s*(${CJK_NUM})\\s*季|season\\s*(\\d{1,2})|[Ss](\\d{1,2}))$`,
  'i'
);
/** 「第5集」「EP05」「E05」「Episode 5」 */
const EPISODE_TAIL = new RegExp(
  `^(.*?)[\\s.·_-]*(?:第\\s*(${CJK_NUM})\\s*[集话話]|episode\\s*(\\d{1,4})|ep\\.?\\s*(\\d{1,4})|[Ee](\\d{1,4}))$`,
  'i'
);
/** 季+集连写 */
const SEASON_EPISODE_TAILS = [
  new RegExp(`^(.*?)[\\s.·_-]*[Ss](\\d{1,2})[\\s.·_-]*[Ee](\\d{1,4})$`),
  new RegExp(
    `^(.*?)[\\s.·_-]*第\\s*(${CJK_NUM})\\s*季[\\s.·_-]*第\\s*(${CJK_NUM})\\s*[集话話]$`
  ),
  /^(.*?)[\s.·_-]*season\s*(\d{1,2})[\s.·_-]*(?:episode|ep)\s*(\d{1,4})$/i,
];

/**
 * 模型常把季集标记留在标题里，这里按「季+集 → 只有季 → 只有集」的顺序剥离。
 * 剥不出可用的标题时返回 null，避免把整段片名吃掉。
 */
function splitEpisodeTag(input) {
  const t = String(input || '').trim();
  for (const re of SEASON_EPISODE_TAILS) {
    const m = t.match(re);
    if (!m || !m[1].trim()) continue;
    const season = toCount(m[2]);
    const episode = toCount(m[3]);
    if (season && episode) return { title: m[1], season, episode };
  }
  const s = t.match(SEASON_TAIL);
  if (s && s[1].trim()) {
    const season = toCount(s[2] ?? s[3] ?? s[4]);
    if (season) return { title: s[1], season, episode: null };
  }
  const e = t.match(EPISODE_TAIL);
  if (e && e[1].trim()) {
    const episode = toCount(e[2] ?? e[3] ?? e[4] ?? e[5]);
    if (episode) return { title: e[1], season: null, episode };
  }
  return null;
}

/**
 * 把模型输出归一成内部结构；明显不可用时返回 null，由调用方回退本地解析。
 */
export function normalizeAiResult(raw, guess = {}) {
  let title = normalizeTitle(firstString(raw, ['title', 'name', 'movie_name', 'tv_name', '文件名', '标题']));
  let titleAlt = normalizeTitle(
    firstString(raw, ['titleAlt', 'title_alt', 'originalTitle', 'original_title', 'alt', 'english', 'en', '英文名'])
  );

  // 模型常把年份留在标题末尾，剥出来
  let year = toPositiveInt(firstString(raw, ['year', 'release_year', 'releaseYear', '上映年份']));
  if (year && year < 1900) year = null;
  const tail = title.match(/^(.*?)[\s.·(（-]*((?:18|19|20)\d{2})[\s)）]*$/);
  if (!year && tail && tail[1].trim().length > 1) {
    title = normalizeTitle(tail[1]);
    year = Number(tail[2]);
  }

  // 模型常把季集标记留在标题里：North Harbor S03E05 / 长风录 第二季 第05集
  const tagged = splitEpisodeTag(title);
  let taggedSeason = null;
  let taggedEpisode = null;
  if (tagged) {
    title = normalizeTitle(tagged.title);
    taggedSeason = tagged.season;
    taggedEpisode = tagged.episode;
  }
  const season =
    taggedSeason ?? toCount(firstString(raw, ['season', 'season_number', '季'])) ??
    toPositiveInt(firstString(raw, ['season', 'season_number', '季']));
  const episode =
    taggedEpisode ?? toCount(firstString(raw, ['episode', 'episode_number', 'ep', '集'])) ??
    toPositiveInt(firstString(raw, ['episode', 'episode_number', 'ep', '集']));

  const typeRaw = String(firstString(raw, ['mediaType', 'media_type', 'type', '类型']) || '').toLowerCase();
  let mediaType;
  if (/tv|剧|show|series|动画|番/.test(typeRaw)) mediaType = 'tv';
  else if (/movie|电影|film|映画/.test(typeRaw)) mediaType = 'movie';
  else if (tagged || episode != null) mediaType = 'tv';
  else mediaType = guess.mediaType || 'movie';
  // 标题里明确带了季集标记时按剧集处理，模型判成电影属于漏判
  if (tagged) mediaType = 'tv';

  const confRaw = Number(firstString(raw, ['confidence', 'score', '置信度']));
  const confidence = Number.isFinite(confRaw) ? Math.min(1, Math.max(0, confRaw)) : 0.8;

  if (!title) return null;
  if (title.length > 120) return null;
  if (!/[\p{L}\p{N}]/u.test(title)) return null;
  if (titleAlt && titleAlt.toLowerCase() === title.toLowerCase()) titleAlt = null;
  // 提示词要求中文作主标题；模型反向输出时纠正（title 英文、titleAlt 中文）
  if (titleAlt && !/[\u3400-\u9fff\uf900-\ufaff]/.test(title) && /[\u3400-\u9fff\uf900-\ufaff]/.test(titleAlt)) {
    [title, titleAlt] = [titleAlt, title];
  }

  return {
    title,
    titleAlt: titleAlt || null,
    year: year || null,
    mediaType,
    season: mediaType === 'tv' ? season ?? 1 : null,
    episode: mediaType === 'tv' ? episode : null,
    confidence,
  };
}
