import fs from 'node:fs';
import path from 'node:path';
import { settings } from '../lib/settings.js';
import { parseReleaseName } from '../lib/parser.js';
import { buildTarget } from '../lib/naming.js';
import { checkFile } from '../lib/filters.js';
import { probeResolution } from '../lib/videoInfo.js';
import { getTask, updateTask, addStepOnly, summary } from '../lib/tasks.js';
import { sleep } from '../lib/util.js';
import { broadcast } from '../lib/events.js';
import { log } from '../lib/logger.js';
import { aiConfigured, preParse } from './ai.js';
import {
  search,
  pickBest,
  getDetails,
  getEpisode,
  chooseArtwork,
  saveImageVerified,
  isValidImage,
  localizeCandidates,
  tmdbConfigured,
} from './tmdb.js';
import {
  transfer,
  findSidecars,
  transferSidecars,
  cleanupEmptyDirs,
  pathExists,
} from './transfer.js';
import { buildMovieNfo, buildEpisodeNfo, buildTvShowNfo, writeNfo } from './nfo.js';
import { notify, buildDoneNotify } from './notify.js';

const IMAGE_SIZES = { poster: 'w780', fanart: 'w1280', thumb: 'w1280', logo: 'w500', still: 'w500' };

/** TMDB 检索失败时的重试次数与间隔（网络抖动会表现为「没有找到结果」） */
export const MATCH_RETRY = 3;
export const MATCH_RETRY_DELAY_MS = 15000;

/**
 * 小模型常把续集编号当噪声删掉（Mist City 2 → Mist City），
 * 删掉后 TMDB 只能搜到一堆同名片。本地解析保留了这个数字，这里补回来。
 */
export function restoreSequel(aiTitle, guessTitle) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^0-9a-z\u4e00-\u9fff]+/g, '');
  const ai = norm(aiTitle);
  const guess = norm(guessTitle);
  if (!guess) return aiTitle;
  if (!ai || ai === guess) return ai ? aiTitle : guessTitle;
  if (!guess.startsWith(ai)) return aiTitle;
  const rest = guess.slice(ai.length);
  return /^\d{1,2}$/.test(rest) ? guessTitle : aiTitle;
}

/**
 * 合并 AI 清洗结果与本地解析：AI 负责片名，本地解析补它常漏的东西。
 * - 续集编号（Mist City 2）被模型删掉时补回
 * - 模型没填 year（或填了非 4 位）时用文件名里的年份，年份缺失会让同名片匹配失控
 * - 模型漏判剧集、漏填季集时用文件名里的 SxxExx 补，没写第几季按第一季
 */
const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/;

export function mergeAiMedia(guess, aiMedia) {
  const year = Number(aiMedia.year) >= 1900 && Number(aiMedia.year) <= 2035 ? Number(aiMedia.year) : null;
  const guessIsTv = guess.mediaType === 'tv' && (guess.episode != null || guess.season != null);
  // 文件名没有任何季集标记、模型却判成剧集：多半是把同名电影认成剧了，先按电影搜，电影找不到还会回退剧集
  const aiTvNoEpisode =
    aiMedia.mediaType === 'tv' &&
    aiMedia.episode == null &&
    guess.mediaType === 'movie' &&
    guess.episode == null &&
    guess.season == null;
  const mediaType =
    aiMedia.mediaType === 'movie' && guessIsTv ? 'tv' : aiTvNoEpisode ? 'movie' : aiMedia.mediaType;
  const isTv = mediaType === 'tv';

  let title = restoreSequel(aiMedia.title, guess.title);
  let titleAlt = aiMedia.titleAlt || guess.titleAlt || null;
  if (!CJK_RE.test(title) && guess.title && CJK_RE.test(guess.title)) {
    // AI 只给英文名、本地解析取到中文名时，中文作主标题，英文留作备选查询
    if (title && title !== guess.title) titleAlt = title;
    title = guess.title;
  } else if (!CJK_RE.test(title) && titleAlt && CJK_RE.test(titleAlt)) {
    [title, titleAlt] = [titleAlt, title];
  }

  return {
    ...aiMedia,
    mediaType,
    specs: guess.specs,
    title,
    titleAlt: titleAlt || null,
    year: year || guess.year || null,
    season: isTv ? Number(aiMedia.season) || Number(guess.season) || 1 : null,
    episode: isTv ? Number(aiMedia.episode) || Number(guess.episode) || null : null,
  };
}

/** 已启用 AI 且配置了服务地址时，解析阶段始终先走 AI 清洗 */
export function aiParseEnabled() {
  const ai = settings().ai;
  return aiConfigured() && ai.useForParsing !== false;
}

const ZH_LANGS = new Set(['zh', 'cn', 'yue', 'bo']);
const ZH_COUNTRIES = new Set(['CN', 'HK', 'TW', 'SG']);
const JPKR_LANGS = new Set(['ja', 'ko']);
const JPKR_COUNTRIES = new Set(['JP', 'KR']);

/** 叙事类类型：TMDB 常把 99(Documentary) 混标在剧情、电视电影旁边，不能见 99 就归纪录片 */
const NARRATIVE_GENRES = new Set([
  28, 12, 16, 35, 80, 18, 10751, 14, 36, 27, 9648, 10749, 878, 53, 10752, 37,
  10759, 10762, 10763, 10765, 10766, 10768,
]);

/** 纪录片判据：99 是主类型，或类型里除 99 之外没有任何叙事类型 */
export function isDocumentary(genreIds = []) {
  const g = genreIds || [];
  if (!g.includes(99)) return false;
  if (g[0] === 99) return true;
  return !g.some((id) => NARRATIVE_GENRES.has(id));
}

export const MAJOR_LABEL = {
  movie: '电影',
  tv: '剧集',
  anime: '动漫',
  music: '音乐',
  other: '其他',
};

/** 大类：决定进哪个媒体库。动画剧集进动漫库，动画电影仍归电影库 */
export function classifyMedia(details = {}) {
  if (details.mediaType === 'tv') {
    const g = details.genreIds || [];
    return g.includes(16) ? 'anime' : 'tv';
  }
  return 'movie';
}

/** 库内子目录：在电影库 / 剧集库里再按分类落一层 */
export function classifySubfolder(details = {}) {
  const g = details.genreIds || [];
  const isTv = details.mediaType === 'tv';
  if (g.includes(16)) return isTv ? '' : '动画电影';
  if (isDocumentary(g)) return '纪录片';
  if (isTv && (g.includes(10764) || g.includes(10767))) return '综艺';

  const lang = String(details.originalLanguage || '').toLowerCase();
  const codes = details.countryCodes || [];
  const zh = ZH_LANGS.has(lang) || codes.some((c) => ZH_COUNTRIES.has(c));
  const jpkr = JPKR_LANGS.has(lang) || codes.some((c) => JPKR_COUNTRIES.has(c));
  if (isTv) return zh ? '国产剧' : jpkr ? '日韩剧' : '欧美剧';
  return zh ? '华语电影' : '外语电影';
}

/** 路径最后一段（忽略末尾分隔符），用于判断库路径是否本身就是分类目录 */
const trimSep = (p) => {
  const s = String(p || '');
  return s.replace(/[\\/]+$/, '') || s;
};
const tailName = (p) => path.basename(trimSep(p));

/** 库根目录（含分类子目录）。库关闭子目录、或库路径本身就是该分类目录时直接用根路径 */
export function libraryRoot(lib, details = {}) {
  if (!lib) return '';
  const sub = lib.subfolders === false ? '' : classifySubfolder(details);
  if (!sub) return trimSep(lib.path);
  if (tailName(lib.path) === sub) return trimSep(lib.path);
  return path.join(trimSep(lib.path), sub);
}

/** 纯函数版本，便于测试 */
export function pickLibraryFrom(libs, details = {}) {
  const major = classifyMedia(details);
  const usable = (libs || []).filter(
    (l) => l.enabled !== false && l.path && l.mediaType === major
  );
  if (!usable.length) return null;
  // 按分类单独建库时（如 /media/外语电影 与 /media/华语电影 并列），按目录名直接命中，
  // 否则会选中默认库再套一层子目录，落成 /media/华语电影/外语电影
  const sub = classifySubfolder(details);
  if (sub) {
    const hit = usable.find((l) => tailName(l.path) === sub);
    if (hit) return hit;
  }
  return usable.find((l) => l.isDefault) || usable[0];
}

function pickLibrary(details) {
  return pickLibraryFrom(settings().paths.libraries, details);
}



function step(id, msg, level = 'info', extra = {}) {
  updateTask(id, extra, { msg, level });
}

/**
 * 仅识别（用于 UI 手动匹配 / 预览），不做任何文件操作
 */
export async function identify(fileName, { useAi = true, mediaTypeHint = 'auto' } = {}) {
  const guess = parseReleaseName(fileName, { hintType: mediaTypeHint });
  let aiResult = null;
  let media = guess;
  if (useAi && aiParseEnabled()) {
    try {
      const r = await preParse(fileName, guess);
      if (r?.ok) {
        aiResult = { ok: true, elapsed: r.elapsed, media: r.media };
        media = mergeAiMedia(guess, r.media);
      } else if (r) {
        aiResult = { ok: false, reason: r.reason };
      }
    } catch (err) {
      aiResult = { ok: false, reason: err.message };
    }
  }

  if (!tmdbConfigured()) {
    return { guess, media, ai: aiResult, candidates: [], best: null, error: '未配置 TMDB API Key' };
  }

  // AI 与本地解析的片名都试一遍，续集编号往往只在其中一个里
  const queries = [...new Set([...buildQueries(media), ...buildQueries(guess)])].slice(0, 4);
  let candidates = [];
  for (const q of queries) {
    // eslint-disable-next-line no-await-in-loop
    const list = await search(media.mediaType, q, { year: media.year }).catch(() => []);
    if (list.length) {
      candidates = list;
      break;
    }
  }
  if (!candidates.length && media.mediaType === 'movie') {
    candidates = await search('tv', media.title, { year: media.year }).catch(() => []);
  }
  await localizeCandidates(candidates);
  const { best, all } = pickBest(candidates, { title: media.title, year: media.year });
  return { guess, media, ai: aiResult, candidates: all, best };
}

/** 片名可能中英混排（"北岸 North Shore"），拆成多个查询变体提高命中率 */
function buildQueries(media) {
  const raw = [media.title, media.originalTitle, media.titleAlt].filter(Boolean);
  const out = new Set();
  for (const t of raw) {
    out.add(t);
    const tokens = t.split(/\s+/).filter(Boolean);
    if (tokens.length > 1) {
      const cjk = tokens.filter((x) => /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(x));
      const latin = tokens.filter((x) => !/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(x));
      if (cjk.length && latin.length) {
        out.add(cjk.join(' '));
        out.add(latin.join(' '));
      }
    }
  }
  return [...out].filter((s) => s && s.trim().length > 1);
}

/** 多策略匹配，返回 {best, tried} */
async function findMatch(media, minConfidence, searchFn = search) {
  // 文件名带明确集数时只按剧集搜，避免被同名的电影 / 剧场版条目顶掉
  const lockedTv = media.mediaType === 'tv' && media.episode != null;
  const order = lockedTv
    ? ['tv']
    : [...new Set([media.mediaType, media.mediaType === 'tv' ? 'movie' : 'tv'])];
  const queries = buildQueries(media).slice(0, 4);
  const tried = [];
  let best = null;

  for (const type of order) {
    for (const q of queries) {
      const attempts = [
        { type, query: q, year: media.year },
        { type, query: q, year: null },
      ];
      for (const att of attempts) {
        // eslint-disable-next-line no-await-in-loop
        const list = await searchFn(att.type, att.query, { year: att.year }).catch((err) => {
          tried.push({ ...att, error: err.message, count: 0 });
          return [];
        });
        if (!list.length) {
          tried.push({ ...att, count: 0 });
          continue;
        }
        const picked = pickBest(list, { title: att.query, year: media.year });
        tried.push({ ...att, count: list.length, best: picked.best?.title, score: picked.best?.score });
        if (picked.best && (!best || picked.best.score > best.score)) best = picked.best;
        if (best && best.score >= minConfidence) return { best, tried };
      }
    }
  }
  return { best, tried };
}

/**
 * 带重试的匹配：网络抖动时 TMDB 会返回空结果，重试可避免误判为「无此片」。
 * 拿到任何候选即返回，交给上层判断置信度；连续 retries 次无结果才真正失败。
 */
export async function findMatchWithRetry(media, minConfidence, opts = {}) {
  const {
    searchFn = search,
    retries = MATCH_RETRY,
    delayMs = MATCH_RETRY_DELAY_MS,
    onRetry = () => {},
  } = opts;

  let last = { best: null, tried: [] };
  for (let i = 0; i <= retries; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    last = await findMatch(media, minConfidence, searchFn);
    if (last.best) return last;
    if (i === retries) break;
    const network = last.tried.some((t) => t.error);
    onRetry({ attempt: i + 1, retries, delayMs, network });
    // eslint-disable-next-line no-await-in-loop
    await sleep(delayMs);
  }
  return last;
}

/**
 * 写入图片：已有有效文件才跳过，缺图 / 半截文件 / 下载失败都会重试补下。
 * 返回 { total, failed: [{ name, path, error }] }
 */
async function writeImages({ details, artwork, dir, baseName, isMovie, overwrite }) {
  const jobs = [];
  const put = (filePath, name, kind) => {
    if (!filePath) return;
    const dest = path.join(dir, name);
    if (!overwrite && isValidImage(dest)) return;
    if (fs.existsSync(dest)) fs.rmSync(dest, { force: true });
    jobs.push(
      saveImageVerified(filePath, dest, { size: IMAGE_SIZES[kind] || 'original' }).then((r) => {
        if (r.ok) return { name, ok: true, bytes: r.bytes };
        log.warn(`图片写入失败 ${name}`, r.error);
        return { name, ok: false, error: r.error };
      })
    );
  };

  if (isMovie) {
    put(artwork.poster, 'poster.jpg', 'poster');
    put(artwork.fanart, 'fanart.jpg', 'fanart');
    put(artwork.thumb, 'thumb.jpg', 'thumb');
    put(artwork.logo, 'logo.png', 'logo');
    put(artwork.fanart, 'landscape.jpg', 'thumb');
  } else {
    put(artwork.poster, 'poster.jpg', 'poster');
    put(artwork.fanart, 'fanart.jpg', 'fanart');
    put(artwork.logo, 'logo.png', 'logo');
    if (baseName) put(artwork.still || artwork.thumb, `${baseName}-thumb.jpg`, 'still');
  }

  const results = await Promise.all(jobs);
  return { total: results.length, failed: results.filter((r) => !r.ok) };
}

function fileSize(file) {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

/** NFO 写入后回读校验，空文件或异常重写一次 */
function writeNfoChecked(file, content) {
  for (let i = 0; i < 2; i += 1) {
    try {
      writeNfo(file, content);
    } catch (err) {
      log.warn(`NFO 写入失败 ${path.basename(file)}`, err.message);
    }
    if (fileSize(file) > 0) return true;
  }
  return false;
}

/** 汇总校验结果，返回 { ok, message } */
export function buildVerifyResult({ nfoFiles = [], imageReports = [] }) {
  const missingNfo = nfoFiles.filter((f) => fileSize(f) <= 0).map((f) => path.basename(f));
  const failedImages = imageReports.flatMap((r) => r.failed || []).map((f) => f.name);
  const totalImages = imageReports.reduce((n, r) => n + (r.total || 0), 0);

  if (!missingNfo.length && !failedImages.length) {
    const parts = [];
    if (nfoFiles.length) parts.push(`NFO ${nfoFiles.length} 个`);
    if (totalImages) parts.push(`图片 ${totalImages} 张`);
    return { ok: true, message: `元数据校验通过：${parts.join('、') || '无需写入'}` };
  }

  const problems = [];
  if (failedImages.length) problems.push(`图片缺失 ${failedImages.join('、')}`);
  if (missingNfo.length) problems.push(`NFO 缺失 ${missingNfo.join('、')}`);
  return { ok: false, message: `元数据校验未通过：${problems.join('；')}（已自动重试，可重新刮削补齐）` };
}

export async function processTask(taskId, { override = null } = {}) {
  const task = getTask(taskId);
  if (!task) return { ok: false, error: '任务不存在' };
  if (task.status === 'running') return { ok: false, error: '任务正在处理中' };

  const s = settings();
  let attempts = (task.attempts || 0) + 1;
  updateTask(taskId, {
    status: 'running',
    stage: 'parse',
    progress: 3,
    attempts,
    message: '开始处理',
  });

  try {
    /* ---------------- 0. 基础校验 ---------------- */
    if (!(await pathExists(task.source_path))) {
      throw new Error('源文件不存在（可能已被移动或删除）');
    }

    const fcheck = checkFile(task.source_path, task.file_size);
    if (!fcheck.pass) {
      updateTask(taskId, { status: 'skipped', stage: 'filter', progress: 100, message: fcheck.reason });
      addStepOnly(taskId, `已跳过：${fcheck.reason}`, 'warn');
      if (s.notify.on.skipped) {
        notify({ title: '已跳过', body: fcheck.reason, level: 'info', task: getTask(taskId) });
      }
      return { ok: true, skipped: true };
    }

    /* ---------------- 1. 文件名解析 ---------------- */
    const guess = parseReleaseName(task.source_name, { hintType: task.media_type || 'auto' });
    let media = { ...guess, specs: guess.specs };
    let aiUsed = false;

    if (aiParseEnabled()) {
      step(taskId, 'AI 初级清洗中…', 'info', { stage: 'ai', progress: 10 });
      try {
        const r = await preParse(task.source_name, guess);
        if (r?.ok) {
          aiUsed = true;
          media = mergeAiMedia(guess, r.media);
          step(taskId, `AI 识别为《${media.title}》${media.year ? ` (${media.year})` : ''}`, 'info');
        } else if (r) {
          step(taskId, `AI 解析不可用：${r.reason}，改用本地解析`, 'warn');
        }
      } catch (err) {
        step(taskId, `AI 服务异常：${err.message}，改用本地解析`, 'warn');
      }
    }

    if (!aiUsed) {
      step(
        taskId,
        `本地解析：${guess.title ? `《${guess.title}》` : '未取出片名'}${
          guess.year ? ` (${guess.year})` : ''
        } · ${
          guess.mediaType === 'tv' ? `S${guess.season || 1}E${guess.episode ?? '?'}` : '电影'
        }`
      );
    }

    if (!media.title) throw new Error('无法从文件名解析出片名，请手动指定');

    /* ---------------- 2. TMDB 匹配 ---------------- */
    let details = null;
    let confidence = media.confidence || 0;

    if (override?.tmdbId) {
      step(taskId, `使用手动指定的 TMDB ID：${override.tmdbId}`);
      details = await getDetails(override.mediaType || media.mediaType, override.tmdbId, {
        language: s.tmdb.language,
      });
      confidence = 1;
      media = {
        ...media,
        mediaType: details.mediaType,
        title: details.title,
        year: details.year,
        season: override.season ?? media.season,
        episode: override.episode ?? media.episode,
        episodeTitle: override.episodeTitle ?? media.episodeTitle,
      };
    } else {
      updateTask(taskId, { stage: 'search', progress: 22, message: 'TMDB 检索中' });
      const { best, tried } = await findMatchWithRetry(media, s.tmdb.minConfidence, {
        onRetry: ({ attempt, retries, delayMs, network }) => {
          step(
            taskId,
            `${network ? 'TMDB 请求异常' : 'TMDB 未检索到结果'}，${Math.round(delayMs / 1000)} 秒后重试（${attempt}/${retries}）`,
            'warn',
            {
              stage: 'search',
              progress: 22,
              message: `TMDB 检索中（重试 ${attempt}/${retries}）`,
            }
          );
        },
      });
      if (!best) {
        const query = `${media.title}${media.year ? ` / ${media.year}` : ''}`;
        const network = tried.some((t) => t.error);
        throw new Error(
          network
            ? `TMDB 连接失败，已重试 ${MATCH_RETRY} 次（查询：${query}）`
            : `TMDB 没有找到匹配结果，已重试 ${MATCH_RETRY} 次（查询：${query}）`
        );
      }
      confidence = best.score;
      if (best.score < s.tmdb.minConfidence) {
        updateTask(taskId, {
          status: 'review',
          stage: 'search',
          progress: 30,
          message: `匹配度偏低（${Math.round(best.score * 100)}%）：${best.title}${
            best.year ? ` (${best.year})` : ''
          }，可手动指定`,
          media_type: media.mediaType,
          title: media.title,
          year: media.year,
        });
        addStepOnly(
          taskId,
          `候选里最接近的是《${best.title}》(${best.year || '年份未知'})，置信度 ${Math.round(best.score * 100)}%，低于阈值 ${Math.round(
            s.tmdb.minConfidence * 100
          )}%，已转入待确认`,
          'warn'
        );
        return { ok: false, needsReview: true, best };
      }
      step(
        taskId,
        `TMDB 匹配成功：《${best.title}》(${best.year || '?'}) · 置信度 ${Math.round(best.score * 100)}%`,
        'info',
        { stage: 'search', progress: 30 }
      );
      const lockedTv = media.mediaType === 'tv' && media.episode != null;
      media = {
        ...media,
        mediaType: lockedTv ? 'tv' : best.mediaType,
        title: best.title,
        originalTitle: best.originalTitle,
        year: best.year || media.year,
        tmdbId: best.tmdbId,
      };
      details = await getDetails(best.mediaType, best.tmdbId, { language: s.tmdb.language });
    }

    if (!details) throw new Error('获取 TMDB 详情失败');

    media.title = details.title || media.title;
    media.originalTitle = details.originalTitle || media.originalTitle;
    media.year = details.year || media.year;
    media.tmdbId = details.tmdbId;
    media.tvdbId = details.tvdbId;
    media.imdbId = details.imdbId;
    media.collection = details.collection;

    /* ---------------- 3. 目标路径 ---------------- */
    // 剧集需要先拿到单集标题，命名模板里会用到 ${episodeTitle}
    let episodeMeta = null;
    if (details.mediaType === 'tv' && media.episode && details.tmdbId) {
      episodeMeta = await getEpisode(details.tmdbId, media.season ?? 1, media.episode, {
        language: s.tmdb.language,
      }).catch(() => null);
      if (episodeMeta?.title && !media.episodeTitle) media.episodeTitle = episodeMeta.title;
    }

    const lib = pickLibrary(details);
    if (!lib) {
      throw new Error(
        `未配置${MAJOR_LABEL[classifyMedia(details)]}媒体库路径，请先在「媒体库」中添加`
      );
    }
    if (!(await pathExists(lib.path))) {
      throw new Error(`媒体库路径不可访问：${lib.path}`);
    }

    const ext = path.extname(task.source_name) || '.mkv';
    const target = buildTarget({
      media,
      libraryPath: libraryRoot(lib, details),
      namingConfig: s.naming,
      ext,
    });

    updateTask(taskId, {
      stage: 'transfer',
      progress: 42,
      media_type: details.mediaType,
      title: details.title,
      original_title: details.originalTitle,
      year: details.year,
      season: media.season ?? null,
      episode: media.episode ?? null,
      episode_title: media.episodeTitle ?? null,
      tmdb_id: details.tmdbId,
      confidence,
      ai_used: aiUsed ? 1 : 0,
      dest_dir: target.dir,
      message: '准备转移文件',
    });

    /* ---------------- 4. 转移 ---------------- */
    let destPath = path.join(target.dir, target.fileName);
    if (s.transfer.mode === 'move' || s.transfer.mode === 'hardlink') {
      // 源文件与目标相同时直接复用
      if (path.resolve(task.source_path) === path.resolve(destPath)) {
        step(taskId, '源文件已在目标位置，跳过转移', 'warn');
      }
    }

    if (path.resolve(task.source_path) !== path.resolve(destPath)) {
      const result = await transfer(task.source_path, destPath, {
        mode: s.transfer.mode,
        conflict: s.transfer.conflict,
      });
      destPath = result.destPath;
      const labels = {
        move: '移动',
        hardlink: '硬链接',
        copy: '复制',
        symlink: '软链接',
        'copy-fallback': '硬链接不可用已复制',
        'move-fallback': '软链接不可用已移动',
      };
      const actionNote =
        result.action === 'renamed' ? '（目标已存在，已自动改名）' : result.overwritten ? '（已覆盖）' : '';
      step(taskId, `文件已${labels[result.mode] || result.mode}到媒体库${actionNote}`, 'info', {
        progress: 62,
        stage: 'nfo',
      });

      if (s.transfer.keepSidecarSubs) {
        const sidecars = findSidecars(task.source_path);
        if (sidecars.length) {
          const moved = await transferSidecars(sidecars, destPath);
          if (moved.length) step(taskId, `已同步 ${moved.length} 个字幕文件`);
        }
      }
      if (s.transfer.removeEmptyDirs) {
        await cleanupEmptyDirs(path.dirname(task.source_path), task.source_dir).catch(() => {});
      }
    }

    updateTask(taskId, {
      dest_path: destPath,
      stage: 'nfo',
      progress: 72,
      message: '写入元数据',
    });

    /* ---------------- 5. NFO + 图片 ---------------- */
    const destDir = path.dirname(destPath);
    const destBase = path.basename(destPath, path.extname(destPath));
    const overwrite = s.transfer.overwriteNfo !== false;

    const nfoFiles = [];
    const imageReports = [];

    if (s.transfer.writeNfo !== false) {
      try {
        if (details.mediaType === 'tv') {
          const showDir = path.dirname(destDir);
          const showNfo = path.join(showDir, 'tvshow.nfo');
          if (overwrite || !fileSize(showNfo)) writeNfoChecked(showNfo, buildTvShowNfo(details));
          nfoFiles.push(showNfo);
          let episodeInfo = {
            season: media.season ?? 1,
            episode: media.episode ?? 1,
            title: media.episodeTitle || '',
            overview: '',
            airDate: '',
            stillPath: null,
            baseName: destBase,
          };
          if (episodeMeta) {
            episodeInfo = { ...episodeInfo, ...episodeMeta, title: episodeMeta.title || episodeInfo.title };
          }
          const episodeNfo = path.join(destDir, `${destBase}.nfo`);
          writeNfoChecked(episodeNfo, buildEpisodeNfo(details, episodeInfo, media.specs));
          nfoFiles.push(episodeNfo);
          step(taskId, '已写入剧集 NFO');
          if (s.transfer.downloadImages !== false) {
            const artwork = chooseArtwork(details, s.tmdb.language);
            imageReports.push(
              await writeImages({
                details,
                artwork: { ...artwork, still: episodeInfo.stillPath },
                dir: destDir,
                baseName: destBase,
                isMovie: false,
                overwrite: false,
              })
            );
            imageReports.push(
              await writeImages({
                details,
                artwork,
                dir: showDir,
                baseName: null,
                isMovie: false,
                overwrite: false,
              })
            );
          }
        } else {
          const movieNfo = path.join(destDir, `${destBase}.nfo`);
          writeNfoChecked(movieNfo, buildMovieNfo(details, media.specs));
          nfoFiles.push(movieNfo);
          step(taskId, '已写入电影 NFO');
          if (s.transfer.downloadImages !== false) {
            const artwork = chooseArtwork(details, s.tmdb.language);
            imageReports.push(
              await writeImages({ details, artwork, dir: destDir, baseName: destBase, isMovie: true, overwrite: false })
            );
          }
        }
      } catch (err) {
        step(taskId, `元数据写入部分失败：${err.message}`, 'warn');
      }
    }

    // 落盘后回读校验：NFO 是否非空、图片是否为有效图片
    if (s.transfer.writeNfo !== false) {
      const verify = buildVerifyResult({ nfoFiles, imageReports });
      step(taskId, verify.message, verify.ok ? 'success' : 'warn');
    }

    /* ---------------- 6. 完成 ---------------- */
    updateTask(taskId, {
      status: 'done',
      stage: 'done',
      progress: 100,
      dest_path: destPath,
      message: '刮削完成',
    });
    step(taskId, `完成：${destPath.replace(/\\/g, '/')}`, 'success');
    log.info(`刮削完成：${task.source_name} → ${destPath}`);

    if (s.notify.on.done) {
      let fileSize = 0;
      try {
        fileSize = fs.statSync(destPath).size;
      } catch {
        fileSize = 0;
      }
      const n = buildDoneNotify({
        details,
        media,
        size: fileSize,
        resolution: probeResolution(destPath) || '',
      });
      notify({ title: n.title, body: n.body, level: 'success' });
    }
    broadcast('stats', summary());
    return { ok: true, destPath };
  } catch (err) {
    const message = err.message || String(err);
    const networkish = /网络|timeout|超时|ECONN|ENOTFOUND|EAI_AGAIN|socket|aborted/i.test(message);
    log.error(`任务 #${taskId} 失败`, message);
    addStepOnly(taskId, `失败：${message}`, 'error');
    if (networkish && attempts < 3) {
      updateTask(taskId, {
        status: 'pending',
        stage: 'retry',
        message: `${message}（第 ${attempts} 次尝试，稍后自动重试）`,
      });
      return { ok: false, willRetry: true, error: message };
    }
    updateTask(taskId, { status: 'failed', stage: 'failed', message });
    if (settings().notify.on.failed) {
      notify({ title: '刮削失败', body: message, level: 'error', task: getTask(taskId) });
    }
    broadcast('stats', summary());
    return { ok: false, error: message };
  }
}
