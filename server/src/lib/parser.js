/**
 * 发布名解析：把 scene / 字幕组 / 中文命名 等各种风格的资源名
 * 解析成 { title, year, season, episode, ... } 便于后续 TMDB 检索。
 */

import { toCount, CJK_NUM } from './cnNumber.js';

export const VIDEO_EXT_RE =
  /\.(mkv|mp4|ts|m2ts|avi|mov|wmv|flv|m4v|webm|rmvb|mpg|mpeg|iso|vob|divx|asf|3gp|ogm)$/i;

/** 一旦出现这些标记，后面的内容基本都不是片名 */
const BOUNDARY_TOKENS = [
  /\b(2160p|1080p|1080i|720p|576p|480p|4k|uhd)\b/i,
  /\b\d{3,4}x\d{3,4}\b/i,
  /\b(blu-?ray|bluray|bdrip|brrip|bdremux|remux|web-?dl|web-?rip|hdtv|hdrip|dvdrip|dvd|hdcam|camrip|hdcamrip|hdtc|telesync|webdl|uhdbd|bd25|bd50)\b/i,
  /\b(x264|x265|h\.?264|h\.?265|hevc|avc|vc-?1|av1|mpeg-?2|xvid|divx)\b/i,
  /\b(S\d{1,2}E\d{1,3}|S\d{1,2}[ .]?EP?\d{1,3})\b/i,
  /\b(season[ .]?\d{1,2})\b/i,
  /第\s*\d{1,3}\s*[集话話期]/,
  /\[\s*(简|繁|中|日|英|双|国|粤)[^\]]*\]/,
];

const NOISE_WORDS =
  /(完整版|未删减|导演剪辑|加长版|高清|中字|中文字幕|简繁|简日|繁日|双语|国语|粤语|日语|内封|内嵌|外挂|收藏版|修复版|重制版|蓝光|高清版|无水印|去水印)/g;

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/;

/** 括号里出现这些词说明是站点 / 字幕组 / 规格标签，不是片名 */
const BRACKET_TAG_RE =
  /(字幕组?|字幕社|影视|电影天堂|电影网|飘花|飘零|阳光电影|人人影视|翻译|翻譯|压制|壓制|制作|发布|發布|资源|資源|论坛|論壇|官网|官網|下载|下載|网站|網站|频道|頻道|迅雷|磁力|高清|蓝光|藍光|中字|双字|雙字|双语|雙語|国语|國語|粤语|粵語|简体|繁体|簡體|繁體|简繁|繁简|内嵌|內嵌|外挂|外掛|修复版|修復版|重制版|重製版|加长版|加長版|未删减|未刪減|完整版|收藏版|典藏版|导演剪辑|導演剪輯|预告|預告|花絮|特辑|特輯|www\.|https?:|\.(?:com|net|org|cn|tv|cc|me|info|xyz|top|vip)\b|\b(?:1080p?|2160p?|720p?|4k|uhd|hdr|x264|x265|hevc|bluray|web-?dl)\b)/i;

/** 提取方括号 / 书名号里的中文片名：「[kkapik.com].[杀破狼]SPL」里的「杀破狼」 */
function extractBracketTitles(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/[[【〔]([^\]】〕]{1,60})[\]】〕]/g)) {
    const inner = m[1].trim();
    if (!inner || !CJK_RE.test(inner) || BRACKET_TAG_RE.test(inner)) continue;
    if (!out.includes(inner)) out.push(inner);
  }
  return out;
}

const SPEC = {
  // 覆盖 2160p / 4K / UHD / 1920x1080 这类宽高写法（国配、动漫组常用）
  resolution:
    /(?:^|[^0-9a-z])((?:8|4)k|2160p?|1080[pi]|720p|576[pi]|480[pi]|uhd|\d{3,4}x\d{3,4})(?![0-9a-z])/i,
  videoFormat:
    /\b(blu-?ray|bdremux|remux|bdrip|brrip|web-?dl|web-?rip|hdtv|hdrip|dvdrip|dvd|bd|hdvd|hdcam|cam|ts)\b/i,
  videoCodec: /\b(x265|x264|h\.?265|h\.?264|hevc|avc|vc-?1|av1|mpeg-?2|xvid|divx)\b/i,
  audioCodec:
    /\b(dts-?hd(?:\s?ma)?|dts-?x|truehd|atmos|dd\+|ddp|e-?ac-?3|eac3|ac-?3|dts|aac|flac|lpcm|opus|mp3)\b/i,
  audioChannels: /\b([1-7]\.[0-9])\b/,
  hdr: /\b(dolby[ .]?vision|dovi|dv|hdr10\+|hdr10|hdr|sdr)\b/i,
};

const FORMAT_MAP = [
  [/blu-?ray|bdremux|remux|bdrip|brrip|bd/i, 'BluRay'],
  [/web-?dl|webdl/i, 'WEB-DL'],
  [/web-?rip/i, 'WEBRip'],
  [/hdtv/i, 'HDTV'],
  [/hdrip/i, 'HDRip'],
  [/dvdrip|dvd/i, 'DVDRip'],
  [/hdcam|cam/i, 'CAM'],
];

export function stripExt(fileName) {
  return String(fileName || '').replace(VIDEO_EXT_RE, '');
}

/** 把宽高 / 别名统一成 2160p / 1080p 这类标准写法 */
export function normalizeResolution(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (!v) return '';
  if (/^(8k|4320p?)$/.test(v)) return '4320p';
  if (/^(4k|uhd|2160p?)$/.test(v)) return '2160p';
  const wh = v.match(/^(\d{3,4})x(\d{3,4})$/);
  if (wh) {
    const h = Number(wh[2]);
    if (h >= 2000) return '2160p';
    if (h >= 1000) return '1080p';
    if (h >= 700) return '720p';
    if (h >= 560) return '576p';
    if (h >= 460) return '480p';
    return `${h}p`;
  }
  return v;
}

export function extractSpecs(raw) {
  const text = String(raw || '');
  const specs = {};
  const res = text.match(SPEC.resolution);
  if (res) {
    specs.resolution = normalizeResolution(res[1]);
  }
  const fmt = text.match(SPEC.videoFormat);
  if (fmt) {
    const hit = FORMAT_MAP.find(([re]) => re.test(fmt[1]));
    specs.videoFormat = hit ? hit[1] : fmt[1].toUpperCase();
  }
  const vc = text.match(SPEC.videoCodec);
  if (vc) specs.videoCodec = vc[1].toUpperCase().replace('H.264', 'H264').replace('H.265', 'H265');
  const ac = text.match(SPEC.audioCodec);
  if (ac) specs.audioCodec = ac[1].toUpperCase().replace('-', '');
  const ch = text.match(SPEC.audioChannels);
  if (ch) specs.audioChannels = ch[1];
  const hdr = text.match(SPEC.hdr);
  if (hdr) {
    const v = hdr[1].toLowerCase().replace(/[ .]/g, '');
    specs.hdr = v.includes('dolby') || v === 'dovi' || v === 'dv' ? 'DV' : v.toUpperCase();
  }
  const group = text.match(/-([A-Za-z0-9@._]{2,20})$/);
  if (group) specs.group = group[1].replace(/\.$/, '');
  return specs;
}

/** 去掉 [] / 【】 包裹的标签（组名、字幕、规格等），用于提取片名 */
function stripBrackets(text) {
  return text
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/【[^】]*】/g, ' ')
    .replace(/\([^)]*(?:1080p|2160p|720p|字幕|中字|国语|粤语)[^)]*\)/gi, ' ')
    .replace(/（[^）]*(?:1080p|2160p|720p|字幕|中字|国语|粤语)[^）]*）/g, ' ');
}

function cleanTitle(text) {
  let t = text
    .replace(/[@#][^\s]+/g, ' ')
    .replace(/[._]+/g, ' ')
    .replace(/[-–—]{2,}/g, ' ')
    .replace(/\s*[-–—]\s*$/, '')
    .replace(/^\s*[-–—]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  t = t.replace(NOISE_WORDS, ' ').replace(/\s+/g, ' ').trim();
  // 去掉首尾的括号与分隔符
  t = t.replace(/^[()[\]{}·:：,，、|/\\~\s-]+/, '').replace(/[()[\]{}·:：,，、|/\\~\s-]+$/, '');
  return t.trim();
}

const EPISODE_PATTERNS = [
  { re: /\bS(\d{1,2})[ ._-]?E(\d{1,3})\b/i, s: 1, e: 2 },
  { re: /\bS(\d{1,2})[ ._-]?EP[ ._-]?(\d{1,3})\b/i, s: 1, e: 2 },
  { re: /\b(\d{1,2})x(\d{2,3})\b/, s: 1, e: 2 },
  { re: /\bSeason[ ._-]?(\d{1,2})[ ._-]*(?:Episode|Ep)[ ._-]?(\d{1,3})\b/i, s: 1, e: 2 },
  { re: /第\s*(\d{1,3})\s*[集话話期]/, s: null, e: 1 },
  { re: /\b(?:EP|E)[ ._-]?(\d{1,3})\b/, s: null, e: 1, loose: true },
  { re: /(?:^|[\s._-])-\s*(\d{1,3})(?:v\d)?(?![\d.])/, s: null, e: 1, loose: true },
  { re: /(?:^|[\s._[(])\[?(\d{1,3})(?:v\d)?\]?(?=[\s._\]]|$)/, s: null, e: 1, loose: true },
];

/** 数字后面紧跟的年份说明它是续集编号（雾城2.2001），不是集数 */
function followedByYear(text, pos, year) {
  if (!year) return false;
  const rest = text.slice(pos, pos + 12);
  return new RegExp(`^[\\s._\\-\\[\\](){}·]*${year}(?!\\d)`).test(rest);
}

/** 独立的季标记：「第二季」「Season 2」「S03」（S03E05 由集数规则解析） */
const SEASON_PATTERNS = [
  { re: new RegExp(`第\\s*(${CJK_NUM})\\s*季`), idx: 1 },
  { re: /\bSeason[ ._-]?(\d{1,2})\b/i, idx: 1 },
  { re: /\bS(\d{1,2})\b(?![\s._-]?[Ee]\d{1,3})/i, idx: 1 },
];

/** 找季标记，限定在画质标记之前，避免把音轨 / 编码里的数字当成季 */
function findSeason(text, limit = Number.POSITIVE_INFINITY) {
  for (const p of SEASON_PATTERNS) {
    const flags = p.re.flags.includes('g') ? p.re.flags : `${p.re.flags}g`;
    for (const m of text.matchAll(new RegExp(p.re.source, flags))) {
      if (m.index !== undefined && m.index > limit) continue;
      const season = toCount(m[p.idx]);
      if (season && season <= 100) return { season, index: m.index, length: m[0].length };
    }
  }
  return null;
}

/**
 * @param {string} text  已去掉括号标签的文本
 * @param {number} limit 只在这个位置之前寻找集数（避免把音轨 5.1、HDR10 等误判成集数）
 * @param {object} opts  year：用于识别 "片名 2.2001" 这类续集编号
 */
function findEpisode(text, limit = Number.POSITIVE_INFINITY, { year = null } = {}) {
  // 把 5.1 / 7.1 这类小数用等长空格遮住，保持索引不变
  const masked = text.replace(/(?<!\d)\d{1,2}\.\d{1,2}(?!\d)/g, (m) => ' '.repeat(m.length));

  for (const p of EPISODE_PATTERNS) {
    const flags = p.re.flags.includes('g') ? p.re.flags : `${p.re.flags}g`;
    const global = new RegExp(p.re.source, flags);
    // 逐个候选校验：第一个命中未必是集数（可能是续集编号），要往后找
    for (const m of masked.matchAll(global)) {
      const ep = Number(m[p.e]);
      if (!Number.isFinite(ep) || ep > 2000) continue;
      if (p.s === null && ep >= 1900 && ep <= 2100) continue;
      // 宽松模式：必须出现在画质标签之前，且不能是超大数字
      if (p.loose) {
        if (m.index !== undefined && m.index > limit) continue;
        if (ep > 300) continue;
        // 片名里的续集数字：Title.2.2001 / Title 3 (2019)
        if (followedByYear(masked, m.index + m[0].length, year)) continue;
      }
      const season = p.s ? Number(m[p.s]) : 1;
      if (p.s !== null && (!Number.isFinite(season) || season > 100)) continue;
      return { season, episode: ep, index: m.index, length: m[0].length, raw: m[0] };
    }
  }
  return null;
}

const QUALITY_MARKERS = [
  /\b(2160p|1080p|1080i|720p|576p|480p|4k|uhd)\b/i,
  /\b\d{3,4}x\d{3,4}\b/i,
  /\b(blu-?ray|bluray|bdrip|brrip|bdremux|remux|web-?dl|web-?rip|hdtv|hdrip|dvdrip|hdcam|camrip|uhdbd)\b/i,
  /\b(x264|x265|h\.?264|h\.?265|hevc|avc|vc-?1|av1|mpeg-?2|xvid)\b/i,
  /\b(dts|truehd|atmos|ddp|eac3|ac-?3|aac|flac)\b/i,
];

function firstQualityIndex(text) {
  let idx = Number.POSITIVE_INFINITY;
  for (const re of QUALITY_MARKERS) {
    const m = text.match(re);
    if (m && m.index !== undefined) idx = Math.min(idx, m.index);
  }
  return idx;
}

export function parseReleaseName(rawName, { hintType = 'auto' } = {}) {
  const baseRaw = stripExt(rawName);
  const specs = extractSpecs(baseRaw);

  let work = stripBrackets(baseRaw);

  // 提取年份（1900-2035）。片名本身可能就是一个年份（1917、2001 太空漫游），
  // 优先取不在开头的那一个，否则 "1917.2019" 会被判成 1917 年。
  let year = null;
  let yearIndex = -1;
  const yearMatches = [...work.matchAll(/\b(19\d{2}|20\d{2})\b/g)].filter((m) => {
    const y = Number(m[1]);
    return y >= 1900 && y <= 2035;
  });
  if (yearMatches.length) {
    const pick = yearMatches.find((m) => m.index > 0) || yearMatches[0];
    year = Number(pick[1]);
    yearIndex = pick.index;
  }

  const ep = findEpisode(work, firstQualityIndex(work), { year });
  // 只有季、没有集时也要能拆出季数（「剧名.第二季」「剧名.S02」）；
  // 有集数时季标记仍优先，避免「第二季.第05集」被集数的默认第 1 季盖掉
  const seasonMark = findSeason(work, firstQualityIndex(work));

  // 片名 = 第一个边界标记之前的内容。
  // 年份边界只认「合法发行年」（1900-2035），否则 Blade Runner 2049 会被切成 Blade Runner
  let boundaryIdx = work.length;
  if (ep && ep.index >= 0) boundaryIdx = Math.min(boundaryIdx, ep.index);
  if (seasonMark && seasonMark.index >= 0) boundaryIdx = Math.min(boundaryIdx, seasonMark.index);
  if (yearIndex >= 0) boundaryIdx = Math.min(boundaryIdx, yearIndex);
  for (const re of BOUNDARY_TOKENS) {
    const m = work.match(re);
    if (m && m.index !== undefined) boundaryIdx = Math.min(boundaryIdx, m.index);
  }
  let titlePart = work.slice(0, boundaryIdx);
  // 如果片名区取出来过短（例如 "The.2023.1080p" 边界在年份），退回整段清洗
  if (cleanTitle(titlePart).length < 2) {
    titlePart = work;
  }

  let title = cleanTitle(titlePart);
  // 中文资源常用 "剧名 - 01" 形式，去掉末尾多余分隔
  title = title.replace(/[\s._-]*\b(?:E|EP)\d{1,3}$/i, '').trim();

  // 中文片名写在方括号里（[杀破狼]SPL、[kkapik.com].[杀破狼]SPL）：
  // 括号清洗后只剩英文缩写，这时以括号里的中文名为主片名，英文留作 titleAlt 检索
  const bracketTitles = extractBracketTitles(baseRaw);
  let titleAlt = null;
  if (bracketTitles.length && (!title || !CJK_RE.test(title))) {
    const zh = bracketTitles[0];
    // 清洗后的英文名只留真正的英文片名，落进规格 / 年份的残渣不算别名
    const altValid =
      title &&
      title !== zh &&
      /[A-Za-z]/.test(title) &&
      !/(1080[pi]?|2160p?|720p?|480p|4k|uhd|blu-?ray|web-?dl|web-?rip|hdtv|dvdrip|bdrip|remux|x264|x265|h\.?264|h\.?265|hevc|aac|dts|ddp|[0-9]{3,4}x[0-9]{3,4}|10bit|8bit)\b/i.test(
        title
      );
    if (altValid) titleAlt = title;
    title = zh;
  }

  // 判断剧集类型
  let mediaType = 'movie';
  if (hintType === 'movie' || hintType === 'tv') mediaType = hintType;
  else if (ep || seasonMark) mediaType = 'tv';
  else if (yearMatches.length === 0 && /\b(season|第.{1,3}季)\b/i.test(baseRaw)) mediaType = 'tv';

  // 集标题：S01E02 之后到下一个规格标记之间的内容
  let episodeTitle = null;
  if (ep && mediaType === 'tv') {
    const after = work.slice(ep.index + ep.length);
    const cut = after.split(
      /\b(?:2160p|1080p|720p|480p|blu-?ray|web-?dl|web-?rip|hdtv|x264|x265|h\.?264|h\.?265|hevc|aac|ac3|dts|ddp?)\b/i
    )[0];
    const candidate = cleanTitle(cut.replace(/^[\s._-]+/, ''));
    if (candidate && candidate.length > 1 && candidate.length < 60) episodeTitle = candidate;
  }

  // 片名只剩 1-4 位大写缩写（SPL / HD / DTS 这类）多半是标签残留，降置信度交给 AI 复核
  const acronymPenalty = /^[A-Z0-9]{1,4}$/.test(title) ? 0.2 : 0;
  const confidence =
    (title ? 0.5 : 0) + (year ? 0.2 : 0) + (ep || seasonMark ? 0.2 : 0) + (title.length > 2 ? 0.1 : 0) - acronymPenalty;

  return {
    title,
    titleAlt,
    year: year || null,
    mediaType,
    season: seasonMark?.season ?? (ep ? ep.season : null),
    episode: ep ? ep.episode : null,
    episodeTitle,
    confidence: Math.min(1, Math.max(0, confidence)),
    specs,
    origin: 'parser',
  };
}

/** 判断是否是样本 / 广告等垃圾文件（仅凭文件名） */
export function looksLikeJunk(name) {
  return /(^|[\W_])(sample|trailer|preview|featurette|interview|behind[ ._-]the[ ._-]scenes)([\W_]|$)/i.test(
    name
  );
}

/** 常见非视频但需要一并转移的外挂字幕 */
export const SIDECAR_EXT = ['.srt', '.ass', '.ssa', '.sub', '.idx', '.vtt', '.sup', '.smi'];
