import fs from 'node:fs';
import path from 'node:path';
import { settings } from '../lib/settings.js';
import { request, requestJson, requestBuffer, testUrl, HttpError } from '../lib/http.js';
import { similarity, pick, sleep } from '../lib/util.js';
import { Converter } from 'opencc-js/t2cn';

const isBearer = (key) => /^ey[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\./.test(key || '');

export function tmdbConfigured() {
  return Boolean(settings().tmdb.apiKey);
}

function cfg() {
  const c = settings().tmdb;
  if (!c.apiKey) throw new HttpError('未配置 TMDB API Key', 412, null);
  return c;
}

async function api(endpoint, params = {}, { language } = {}) {
  const c = cfg();
  const url = new URL(c.baseUrl.replace(/\/+$/, '') + endpoint);
  const headers = { Accept: 'application/json' };
  if (isBearer(c.apiKey)) {
    headers.Authorization = `Bearer ${c.apiKey}`;
  } else {
    url.searchParams.set('api_key', c.apiKey);
  }
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    url.searchParams.set(k, String(v));
  }
  if (!url.searchParams.has('language')) {
    url.searchParams.set('language', language || c.language || 'zh-CN');
  }
  return requestJson(url.toString(), { headers, scope: 'tmdb', timeoutMs: 20000 });
}

/* ------------------------------- 搜索 ------------------------------- */

function normalizeResult(item, mediaType) {
  const date = pick(item, ['release_date', 'first_air_date'], '');
  const year = date ? Number(String(date).slice(0, 4)) : null;
  return {
    tmdbId: item.id,
    mediaType,
    title: pick(item, ['title', 'name'], ''),
    originalTitle: pick(item, ['original_title', 'original_name'], ''),
    year: Number.isFinite(year) ? year : null,
    overview: item.overview || '',
    posterPath: item.poster_path || null,
    backdropPath: item.backdrop_path || null,
    popularity: item.popularity || 0,
    voteAverage: item.vote_average || 0,
    voteCount: item.vote_count || 0,
    genres: item.genre_ids || [],
  };
}

export async function search(mediaType, query, { year } = {}) {
  const c = cfg();
  const languages = [...new Set([c.language, c.fallbackLanguage].filter(Boolean))];
  const seen = new Map();
  for (const lang of languages) {
    const endpoint = mediaType === 'tv' ? '/search/tv' : '/search/movie';
    const params = { query, include_adult: c.includeAdult ? 'true' : 'false' };
    if (year) {
      if (mediaType === 'tv') params.first_air_date_year = year;
      else params.year = year;
    }
    try {
      const data = await api(endpoint, params, { language: lang });
      for (const item of data.results || []) {
        const norm = normalizeResult(item, mediaType);
        const hit = seen.get(norm.tmdbId);
        if (!hit) {
          seen.set(norm.tmdbId, norm);
        } else {
          // 另一语言的标题并入别名：zh-CN 结果常常只有中文名，英文查询就靠它打分
          const extra = [norm.title, norm.originalTitle].filter(
            (t) => t && t !== hit.title && t !== hit.originalTitle
          );
          if (extra.length) hit.aliases = [...new Set([...(hit.aliases || []), ...extra])];
        }
      }
    } catch (err) {
      if (lang === languages[languages.length - 1]) throw err;
    }
    // 语言无关时只查一次
    if (mediaType === 'tv' && year) break;
  }
  return [...seen.values()];
}

/** 打分并选出最佳匹配 */
export function scoreCandidate(candidate, { title, year, originalTitle }) {
  const names = [candidate.title, candidate.originalTitle, candidate.titleZh, ...(candidate.aliases || [])];
  const tSim = Math.max(
    ...names.filter(Boolean).map((n) => similarity(title, n)),
    originalTitle ? similarity(originalTitle, candidate.title) : 0
  );
  let score = tSim * 0.72;
  if (year && candidate.year) {
    const diff = Math.abs(year - candidate.year);
    if (diff === 0) score += 0.24;
    else if (diff === 1) score += 0.14;
    else if (diff === 2) score += 0.04;
    else if (diff <= 5) score -= 0.16;
    // 年份差得远基本是另一部片，同名片太多，必须压到阈值以下
    else score -= 0.3;
  } else if (!year) {
    score += 0.04;
  } else {
    // 已知年份但候选没有上映日期，不能当成「年份对上了」给满分
    score -= 0.06;
  }
  if (candidate.voteCount > 50) score += 0.02;
  if (candidate.popularity > 20) score += 0.01;
  return Math.max(0, Math.min(1, score));
}

export function pickBest(candidates, query, limit = 5) {
  const scored = candidates
    .map((c) => ({ ...c, score: scoreCandidate(c, query) }))
    .sort((a, b) => b.score - a.score || b.voteCount - a.voteCount);
  return { best: scored[0] || null, all: scored.slice(0, limit) };
}

/* ------------------------------- 详情 ------------------------------- */

const CJK = /[\u3400-\u9fff\uf900-\ufaff]/;
export const hasCJK = (text) => CJK.test(String(text || ''));

let t2sConverter = null;
/** 繁体转简体；TMDB 的港台片中文名多为繁体（霧城 2），入库统一成简体 */
export function toSimplified(text) {
  if (!text || !hasCJK(text)) return text;
  let out = text;
  try {
    if (!t2sConverter) t2sConverter = Converter({ from: 'hk', to: 'cn' });
    out = t2sConverter(text);
  } catch {
    /* 转换不可用时保持原文 */
  }
  // 中文与数字之间的空格去掉：雾城 2 → 雾城2
  return out.replace(/([\u4e00-\u9fff])\s+(\d)/g, '$1$2').replace(/\s+/g, ' ').trim();
}

/** 收集条目所有中文名（别名 + 翻译），按 CN > HK > TW > SG 排序 */
export function zhTitles(data, mediaType) {
  const altList =
    (mediaType === 'tv' ? data.alternative_titles?.results : data.alternative_titles?.titles) || [];
  const regionRank = (r) => (r === 'CN' ? 0 : r === 'HK' ? 1 : r === 'TW' ? 2 : r === 'SG' ? 3 : 4);
  const isZh = (code) => {
    const v = String(code || '').toLowerCase();
    return v.startsWith('zh') || v === 'cn'; // TMDB 里有大量条目把中文记成 cn
  };
  const zhAlts = altList
    .filter((a) => a?.title && (/^(CN|HK|TW|SG)$/i.test(a.iso_3166_1 || '') || isZh(a.iso_639_1)))
    .sort((a, b) => regionRank(a.iso_3166_1) - regionRank(b.iso_3166_1))
    .map((a) => a.title);

  // translations 往往比 alternative_titles 更全，作为第二顺位来源
  const zhTrans = (data.translations?.translations || [])
    .filter((t) => t?.data?.title && isZh(t.iso_639_1))
    .sort((a, b) => regionRank(a.iso_3166_1) - regionRank(b.iso_3166_1))
    .map((t) => t.data.title);

  return [...new Set([...zhAlts, ...zhTrans].map(toSimplified).filter(hasCJK))];
}

/**
 * 标题本地化。TMDB 的 zh-CN 数据常常缺失：主查询返回英文 title，
 * 中文名只存在 alternative_titles 里（例如 Mist City 2 → 雾城2）。
 * 优先级：主标题含中文 → 别名里的中文（CN > HK > TW）→ 主标题 → 原名。
 */
export function pickTitle(data, mediaType, originalTitle) {
  const primary = pick(data, ['title', 'name'], '');
  if (primary && hasCJK(primary)) return toSimplified(primary);
  const zh = zhTitles(data, mediaType);
  if (zh.length) return zh[0];
  return primary || originalTitle || '';
}

/**
 * 给检索结果补中文名：TMDB 的搜索接口只返回主语言标题，
 * 港片在 zh-CN 下往往全是英文，列表里看不出哪一部是《雾城2》。
 * 只处理前 limit 个候选，避免手动匹配时打一堆请求。
 */
export async function localizeCandidates(list, limit = 6) {
  const head = list.slice(0, limit);
  await Promise.all(
    head.map(async (c) => {
      try {
        const endpoint = c.mediaType === 'tv' ? `/tv/${c.tmdbId}` : `/movie/${c.tmdbId}`;
        const data = await api(endpoint, { append_to_response: 'alternative_titles,translations' });
        const zh = zhTitles(data, c.mediaType);
        if (zh.length) {
          c.aliases = [...new Set([...(c.aliases || []), ...zh])];
          c.titleZh = zh[0];
          if (!hasCJK(c.title)) c.displayTitle = zh[0];
        }
      } catch {
        /* 补不到就保持原样 */
      }
    })
  );
  return list;
}

export async function getDetails(mediaType, tmdbId, { language } = {}) {
  const c = cfg();
  const append = 'external_ids,images,alternative_titles,translations,credits,release_dates,content_ratings';
  const params = { append_to_response: append, include_image_language: `${(c.language || 'zh').slice(0, 2)},en,null` };
  const endpoint = mediaType === 'tv' ? `/tv/${tmdbId}` : `/movie/${tmdbId}`;
  const data = await api(endpoint, params, { language });

  const date = pick(data, ['release_date', 'first_air_date'], '');
  const year = date ? Number(String(date).slice(0, 4)) : null;

  let certification = '';
  if (mediaType === 'tv') {
    const ratings = data.content_ratings?.results || [];
    certification = (ratings.find((r) => r.iso_3166_1 === 'US') || ratings[0])?.rating || '';
  } else {
    const rel = (data.release_dates?.results || []).find((r) => r.iso_3166_1 === 'US');
    certification = rel?.release_dates?.[0]?.certification || '';
  }

  const originalTitle = pick(data, ['original_title', 'original_name'], '');

  return {
    tmdbId: data.id,
    mediaType,
    title: pickTitle(data, mediaType, originalTitle),
    originalTitle,
    year: Number.isFinite(year) ? year : null,
    overview: data.overview || '',
    tagline: data.tagline || '',
    runtime: data.runtime || (data.episode_run_time && data.episode_run_time[0]) || null,
    genres: (data.genres || []).map((g) => g.name),
    genreIds: (data.genres || []).map((g) => g.id),
    rating: data.vote_average || 0,
    votes: data.vote_count || 0,
    releaseDate: date || '',
    certification,
    status: data.status || '',
    studios: (data.production_companies || []).map((s) => s.name).slice(0, 5),
    countries: (data.production_countries || []).map((s) => s.name),
    countryCodes: (data.production_countries || []).map((c) => c.iso_3166_1).filter(Boolean),
    originalLanguage: data.original_language || '',
    networks: (data.networks || []).map((s) => s.name),
    collection: data.belongs_to_collection?.name || '',
    collectionId: data.belongs_to_collection?.id || null,
    imdbId: data.external_ids?.imdb_id || data.imdb_id || '',
    tvdbId: data.external_ids?.tvdb_id || '',
    homepage: data.homepage || '',
    seasons: (data.seasons || []).map((s) => ({
      season: s.season_number,
      name: s.name,
      episodes: s.episode_count,
      airDate: s.air_date,
      posterPath: s.poster_path,
    })),
    cast: (data.credits?.cast || []).slice(0, 10).map((a) => ({
      name: a.name,
      role: a.character,
      thumb: a.profile_path,
    })),
    directors: (data.credits?.crew || [])
      .filter((c) => c.job === 'Director')
      .map((c) => c.name)
      .slice(0, 3),
    images: {
      posters: data.images?.posters || [],
      backdrops: data.images?.backdrops || [],
      logos: data.images?.logos || [],
    },
    posterPath: data.poster_path || null,
    backdropPath: data.backdrop_path || null,
    raw: data,
  };
}

export async function getEpisode(tmdbId, season, episode, { language } = {}) {
  try {
    const data = await api(`/tv/${tmdbId}/season/${season}/episode/${episode}`, {}, { language });
    return {
      title: data.name || '',
      overview: data.overview || '',
      airDate: data.air_date || '',
      stillPath: data.still_path || null,
      runtime: data.runtime || null,
      rating: data.vote_average || 0,
    };
  } catch {
    return { title: '', overview: '', airDate: '', stillPath: null, runtime: null, rating: 0 };
  }
}

/* ------------------------------- 图片 ------------------------------- */

/** 图片根地址：兼容用户填 `.../t/p`、`.../t/p/original`、`.../t/p/w500` */
export function imageRoot() {
  const raw = (settings().tmdb.imageBase || 'https://image.tmdb.org/t/p').trim().replace(/\/+$/, '');
  return raw.replace(/\/(?:original|w\d+|h\d+)$/i, '');
}

export function imageUrl(filePath, size = 'original') {
  if (!filePath) return null;
  return `${imageRoot()}/${size || 'original'}${filePath.startsWith('/') ? '' : '/'}${filePath}`;
}

/** 取一个真实存在的图片路径作探针（CDN 的目录地址恒 404，不能用来判断可达性） */
export async function probeImagePath() {
  const c = settings().tmdb;
  const base = (c.baseUrl || 'https://api.themoviedb.org/3').replace(/\/+$/, '');
  const url = isBearer(c.apiKey)
    ? `${base}/movie/550`
    : `${base}/movie/550?api_key=${encodeURIComponent(c.apiKey || '')}`;
  try {
    const data = await requestJson(url, { scope: 'tmdb', timeoutMs: 12000 });
    if (data?.poster_path) return data.poster_path;
  } catch {
    /* 取不到就用内置样例，仅用于连通性探测 */
  }
  return '/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg';
}

function pickImage(list, { preferLanguage = 'zh', preferRatio } = {}) {
  if (!list || !list.length) return null;
  const scored = list
    .map((img) => {
      let score = (img.vote_average || 0) * 10 + Math.min(img.vote_count || 0, 20) / 2;
      if (img.iso_639_1 === preferLanguage) score += 40;
      else if (img.iso_639_1 === 'en') score += 15;
      else if (!img.iso_639_1) score += 10;
      if (preferRatio && img.width && img.height) {
        const ratio = img.width / img.height;
        score += Math.max(0, 30 - Math.abs(ratio - preferRatio) * 60);
      }
      if ((img.width || 0) >= 1000) score += 8;
      return { img, score };
    })
    .sort((a, b) => b.score - a.score);
  return scored[0].img;
}

export function chooseArtwork(details, lang = 'zh') {
  const prefer = String(lang || 'zh').slice(0, 2);
  const poster =
    pickImage(details.images?.posters, { preferLanguage: prefer, preferRatio: 2 / 3 }) ||
    (details.posterPath ? { file_path: details.posterPath } : null);
  const fanart =
    pickImage(details.images?.backdrops, { preferLanguage: prefer, preferRatio: 16 / 9 }) ||
    (details.backdropPath ? { file_path: details.backdropPath } : null);
  const logo = pickImage(details.images?.logos, { preferLanguage: prefer });
  return {
    poster: poster?.file_path || null,
    fanart: fanart?.file_path || null,
    thumb: fanart?.file_path || details.backdropPath || null,
    logo: logo?.file_path || null,
  };
}

export async function saveImage(filePath, destFile, { size = 'original' } = {}) {
  const url = imageUrl(filePath, size);
  if (!url) return null;
  const { buffer } = await requestBuffer(url, { scope: 'tmdb', timeoutMs: 45000 });
  fs.mkdirSync(path.dirname(destFile), { recursive: true });
  fs.writeFileSync(destFile, buffer);
  return destFile;
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** 校验图片文件：存在、体积正常、且头部是 JPEG / PNG / WEBP（防半截文件与 404 页面） */
export function isValidImage(file, { minBytes = 1024 } = {}) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size < minBytes) return false;
    const fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(12);
    const read = fs.readSync(fd, head, 0, 12, 0);
    fs.closeSync(fd);
    if (read < 4) return false;
    const jpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    const png = head.subarray(0, 8).equals(PNG_MAGIC);
    const webp =
      head.subarray(0, 4).toString('ascii') === 'RIFF' && head.subarray(8, 12).toString('ascii') === 'WEBP';
    return jpeg || png || webp;
  } catch {
    return false;
  }
}

/**
 * 下载图片并校验，失败自动重试；最后一次回退到 original 尺寸再试。
 * 返回 { ok, path, bytes, attempts, error }
 */
export async function saveImageVerified(
  filePath,
  destFile,
  { size = 'original', retries = 2, delayMs = 1500, downloader = saveImage } = {}
) {
  let lastError = null;
  let attempts = 0;

  for (let i = 0; i <= retries; i += 1) {
    attempts = i + 1;
    const useSize = i === retries && size !== 'original' ? 'original' : size;
    try {
      // eslint-disable-next-line no-await-in-loop
      await downloader(filePath, destFile, { size: useSize });
      if (isValidImage(destFile)) {
        return { ok: true, path: destFile, bytes: fs.statSync(destFile).size, attempts };
      }
      lastError = new Error('下载内容不是有效图片');
    } catch (err) {
      lastError = err;
    }
    try {
      fs.unlinkSync(destFile);
    } catch {
      /* 没有残留文件 */
    }
    if (i < retries) {
      // eslint-disable-next-line no-await-in-loop
      await sleep(delayMs);
    }
  }

  return { ok: false, path: destFile, attempts, error: lastError?.message || '未知错误' };
}

export async function testTmdb() {
  const c = settings().tmdb;
  const scope = 'tmdb';
  const base = c.baseUrl.replace(/\/+$/, '');
  const url = isBearer(c.apiKey)
    ? `${base}/configuration`
    : `${base}/configuration?api_key=${encodeURIComponent(c.apiKey || '')}`;
  const headers = isBearer(c.apiKey) ? { Authorization: `Bearer ${c.apiKey}` } : {};
  const r = await testUrl(url, { scope, timeoutMs: 12000, expectJson: true });
  const imgTest = await testUrl(imageUrl(await probeImagePath(), 'w92'), {
    scope,
    timeoutMs: 12000,
  });
  let detail = r.note;
  if (r.status === 401) detail = 'API Key 无效（401）';
  if (r.status === 404) detail = 'Base URL 不正确（404）';
  return {
    ok: r.ok && r.status === 200,
    latency: r.ms,
    status: r.status,
    message: detail,
    imageCdn: { ok: imgTest.ok, latency: imgTest.ms, message: imgTest.note },
  };
}
