import path from 'node:path';
import { safeName, pad2 } from './util.js';
import { NAMING_PRESETS } from './settings.js';

/**
 * 渲染 TMM 风格模板
 * 支持 ${token} 与 ${token:02} 填充格式
 */
export function renderTemplate(tpl, ctx = {}) {
  if (!tpl) return '';
  let out = String(tpl).replace(/\$\{(\w+)(?::(\d+))?\}/g, (_, key, pad) => {
    const raw = ctx[key];
    if (raw === undefined || raw === null || raw === '') return '';
    if (pad && /^\d+$/.test(String(raw))) return String(raw).padStart(Number(pad), '0');
    return String(raw);
  });
  // 清理因空 token 留下的悬挂分隔符
  out = out
    .replace(/\[\s*\]/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\{\s*\}/g, '')
    .replace(/\s*-\s*-\s*/g, ' - ')
    .replace(/\s*-\s*$/g, '')
    .replace(/^\s*-\s*/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([)\]])/g, '$1')
    .trim();
  return out;
}

export function templatesFor(config) {
  const preset = NAMING_PRESETS[config.preset];
  const pickVal = (k) => (config[k] && String(config[k]).trim()) || preset?.[k] || NAMING_PRESETS.tmm[k];
  return {
    movieFolder: pickVal('movieFolder'),
    movieFile: pickVal('movieFile'),
    tvFolder: pickVal('tvFolder'),
    seasonFolder: pickVal('seasonFolder'),
    episodeFile: pickVal('episodeFile'),
  };
}

export function buildContext(media, namingCfg) {
  const specs = media.specs || {};
  return {
    title: media.title || '',
    originalTitle: media.originalTitle || '',
    year: media.year || '',
    season: media.season ?? '',
    episode: media.episode ?? '',
    episodeTitle: media.episodeTitle || '',
    resolution: specs.resolution || '',
    videoFormat: specs.videoFormat || '',
    videoCodec: specs.videoCodec || '',
    audioCodec: specs.audioCodec || '',
    audioChannels: specs.audioChannels || '',
    hdr: specs.hdr || '',
    group: specs.group || '',
    edition: media.edition || '',
    tmdbId: media.tmdbId || '',
    tvdbId: media.tvdbId || '',
    imdbId: media.imdbId || '',
    collection: media.collection || '',
    ...(namingCfg.extraTokens || {}),
  };
}

/**
 * 计算目标目录与文件名
 * @returns {{dir:string, fileName:string, baseName:string, relative:string}}
 */
export function buildTarget({ media, libraryPath, namingConfig, ext = '.mkv' }) {
  const tpl = templatesFor(namingConfig || {});
  const ctx = buildContext(media, namingConfig || {});

  if (media.mediaType === 'tv') {
    const showFolder = safeName(renderTemplate(tpl.tvFolder, ctx) || media.title || 'Unknown');
    const seasonFolder = safeName(renderTemplate(tpl.seasonFolder, ctx) || `Season ${pad2(media.season || 1)}`);
    const fileName = safeName(renderTemplate(tpl.episodeFile, ctx) || media.title || 'Unknown');
    const dir = path.join(libraryPath, showFolder, seasonFolder);
    return {
      dir,
      fileName: fileName + ext,
      baseName: fileName,
      relative: path.join(showFolder, seasonFolder, fileName + ext),
    };
  }

  const folderName = safeName(renderTemplate(tpl.movieFolder, ctx) || `${media.title} (${media.year || ''})`);
  const fileName = safeName(renderTemplate(tpl.movieFile, ctx) || `${media.title} (${media.year || ''})`);
  // 如果模板里已带文件夹且等于文件所在目录名，仍是 lib/folder/file
  const dir = path.join(libraryPath, folderName);
  return {
    dir,
    fileName: fileName + ext,
    baseName: fileName,
    relative: path.join(folderName, fileName + ext),
  };
}

/** 用于 UI 预览 */
export function previewNaming(namingConfig, media = {}) {
  const sample = {
    mediaType: media.mediaType || 'movie',
    title: media.title || 'Blue Orbit 2',
    year: media.year || 2023,
    season: media.season ?? 1,
    episode: media.episode ?? 12,
    episodeTitle: media.episodeTitle || '出发',
    tmdbId: media.tmdbId || 842675,
    tvdbId: media.tvdbId || 9101,
    specs: media.specs || {
      resolution: '2160p',
      videoFormat: 'WEB-DL',
      videoCodec: 'H265',
      audioCodec: 'DDP',
      audioChannels: '5.1',
    },
  };
  const movie = buildTarget({
    media: { ...sample, mediaType: 'movie' },
    libraryPath: '/media/movies',
    namingConfig,
    ext: '.mkv',
  });
  const tv = buildTarget({
    media: { ...sample, mediaType: 'tv' },
    libraryPath: '/media/tv',
    namingConfig,
    ext: '.mkv',
  });
  return {
    movie: movie.relative.replace(/\\/g, '/'),
    tv: tv.relative.replace(/\\/g, '/'),
    nfo: {
      movie: `${movie.baseName}.nfo`,
      episode: `${tv.baseName}.nfo`,
    },
  };
}

export const TOKEN_HELP = [
  ['${title}', '媒体标题（优先中文）'],
  ['${originalTitle}', '原始标题'],
  ['${year}', '年份'],
  ['${season:02}', '季（补零）'],
  ['${episode:02}', '集（补零）'],
  ['${episodeTitle}', '单集标题'],
  ['${resolution}', '分辨率 2160p/1080p'],
  ['${videoFormat}', '来源 BluRay/WEB-DL'],
  ['${videoCodec}', '视频编码 H265/H264'],
  ['${audioCodec}', '音频编码 DDP/DTS'],
  ['${audioChannels}', '声道 5.1'],
  ['${hdr}', 'HDR 标识'],
  ['${group}', '压制组'],
  ['${tmdbId}', 'TMDB ID'],
  ['${tvdbId}', 'TVDB ID'],
  ['${imdbId}', 'IMDB ID'],
];
