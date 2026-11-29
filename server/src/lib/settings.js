import crypto from 'node:crypto';
import { db, getSettingRow, setSettingRow } from './db.js';

/* ------------------------------------------------------------------ *
 *  默认过滤规则（用户可在 UI 中增删）
 * ------------------------------------------------------------------ */
export const DEFAULT_FILTERS = [
  // ---- 用户指定：排除高码率蓝光 / 3D / DIY / 迷你蓝光等版本 ----
  'Blu-?Ray.+VC-?1',
  'Blu-?Ray.+AVC',
  'UHD.+blu-?ray.+HEVC',
  '\\Wsdr\\W',
  'minibd',
  '[\\W_]diy[\\W_]',
  '[\\W_]3d[\\W_]',
  'REMUX',
  // ---- 常见垃圾文件 ----
  '(^|[\\W_])(sample|trailer|preview)([\\W_]|$)',
  '(^|[\\W_])(rarbg|yts|yify)([\\W_]|$)',
];

export const PRESET_FILTERS = {
  '枪版/偷拍': ['(^|[\\W_])(cam|camrip|hdcam|ts|hdts|telesync|tc|hdtc)([\\W_]|$)'],
  '低画质': ['(^|[\\W_])(480p|360p|240p|240i)([\\W_]|$)'],
  '广告/推广': ['(^|[\\W_])(\u5e7f\u544a|\u63a8\u5e7f|\u5fae\u4fe1|\u516c\u4f17\u53f7|\u52a0\u7fa4|www\\.[a-z0-9\\-]+\\.(com|net|cc|tv))([\\W_]|$)'],
  '重复副本': ['- ?\u526f\u672c', '\\(1\\)$', '\\(2\\)$'],
  '预告/花絮': ['(^|[\\W_])(featurette|behind[\\W_]the[\\W_]scenes|interview)([\\W_]|$)'],
  '蓝光原盘结构': ['(^|[\\W_])(bdmv|certificate)([\\W_]|$)'],
};

/* ------------------------------------------------------------------ *
 *  TMM (tinyMediaManager) 标准命名模板
 * ------------------------------------------------------------------ */
export const NAMING_PRESETS = {
  tmm: {
    label: 'TMM 默认',
    movieFolder: '${title} (${year})',
    movieFile: '${title} (${year})',
    tvFolder: '${title} (${year})',
    seasonFolder: 'Season ${season:02}',
    episodeFile: '${title} - S${season:02}E${episode:02} - ${episodeTitle}',
  },
  'tmm-id': {
    label: 'TMM + TMDB/TVDB ID',
    movieFolder: '${title} (${year})',
    movieFile: '${title} (${year}) {tmdb-${tmdbId}}',
    tvFolder: '${title} (${year}) {tvdb-${tvdbId}}',
    seasonFolder: 'Season ${season:02}',
    episodeFile: '${title} - S${season:02}E${episode:02} - ${episodeTitle}',
  },
  'tmm-spec': {
    label: 'TMM + 规格信息',
    movieFolder: '${title} (${year})',
    movieFile: '${title} (${year}) - ${resolution} ${videoFormat} ${audioCodec}${audioChannels}',
    tvFolder: '${title} (${year})',
    seasonFolder: 'Season ${season:02}',
    episodeFile:
      '${title} - S${season:02}E${episode:02} - ${episodeTitle} [${resolution} ${videoFormat}]',
  },
};

export const DEFAULTS = {
  general: {
    concurrency: 2,
    scanIntervalMin: 30,
    logRetentionDays: 14,
    autoStartWatch: true,
    settleSeconds: 10,
    language: 'zh-CN',
  },
  tmdb: {
    apiKey: '',
    baseUrl: 'https://api.themoviedb.org/3',
    imageBase: 'https://image.tmdb.org/t/p',
    language: 'zh-CN',
    fallbackLanguage: 'en-US',
    minConfidence: 0.62,
    includeAdult: false,
  },
  proxy: {
    enabled: false,
    url: '',
    scope: { tmdb: true, ai: false, notify: false, mediaServer: false },
    noProxy: 'localhost,127.0.0.1',
  },
  ai: {
    enabled: false,
    baseUrl: 'http://127.0.0.1:8080/v1',
    apiKey: '',
    model: '',
    timeoutMs: 60000,
    temperature: 0.1,
    maxTokens: 512,
    prompt: '',
    useForParsing: true,
  },
  paths: {
    watch: [],
    libraries: [],
  },
  transfer: {
    mode: 'move', // move | hardlink | copy | symlink
    conflict: 'rename', // rename | skip | overwrite
    writeNfo: true,
    downloadImages: true,
    imageTypes: ['poster', 'fanart', 'thumb', 'logo'],
    keepSidecarSubs: true,
    removeEmptyDirs: true,
    overwriteNfo: true,
  },
  naming: {
    preset: 'tmm',
    movieFolder: NAMING_PRESETS.tmm.movieFolder,
    movieFile: NAMING_PRESETS.tmm.movieFile,
    tvFolder: NAMING_PRESETS.tmm.tvFolder,
    seasonFolder: NAMING_PRESETS.tmm.seasonFolder,
    episodeFile: NAMING_PRESETS.tmm.episodeFile,
  },
  filters: {
    enabled: true,
    minSizeMB: 80,
    videoExts: ['.mkv', '.mp4', '.ts', '.m2ts', '.avi', '.mov', '.wmv', '.flv', '.m4v', '.webm', '.rmvb', '.iso'],
    excludeRegex: DEFAULT_FILTERS,
    ignorePaths: ['@eaDir', '#recycle', '.@__thumb', 'extras', 'featurettes'],
    skipSamples: true,
  },
  notify: {
    channels: [],
    on: { done: true, failed: true, skipped: false },
  },
  mediaServer: {
    enabled: false,
    type: 'jellyfin',
    url: '',
    apiKey: '',
  },
  security: {
    authEnabled: true,
    username: 'admin',
    passwordHash: '',
    secret: '',
    sessionDays: 7,
  },
};

/* ------------------------------------------------------------------ *
 *  读写
 * ------------------------------------------------------------------ */
function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function deepMerge(base, patch) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  if (!isPlainObject(patch)) return patch === undefined ? base : patch;
  for (const [k, v] of Object.entries(patch)) {
    if (isPlainObject(v) && isPlainObject(base?.[k])) out[k] = deepMerge(base[k], v);
    else out[k] = v;
  }
  return out;
}

export function loadSettings() {
  let merged = structuredClone(DEFAULTS);
  for (const key of Object.keys(DEFAULTS)) {
    const stored = getSettingRow(key);
    if (stored !== undefined) merged[key] = deepMerge(DEFAULTS[key], stored);
  }
  if (!merged.security.secret) {
    merged.security.secret = crypto.randomBytes(32).toString('hex');
    setSettingRow('security', merged.security);
  }
  // 迁移：从未设置过密码的旧配置一律强制开启鉴权并进入初始化流程，
  // 避免升级后仍以「无密码 + 免登录」状态暴露在局域网上。
  if (!merged.security.passwordHash && merged.security.authEnabled === false) {
    merged.security.authEnabled = true;
    setSettingRow('security', merged.security);
  }
  // 迁移：旧版默认把图片 Base URL 写成 `.../t/p/original`，再拼尺寸段会得到
  // `.../t/p/original/w780/xxx.jpg` → CDN 返回 404，海报/背景图全部下载失败。
  const imgBase = String(merged.tmdb?.imageBase || '');
  if (/\/(?:original|w\d+|h\d+)\/?$/i.test(imgBase)) {
    merged.tmdb.imageBase = imgBase.replace(/\/+$/, '').replace(/\/(?:original|w\d+|h\d+)$/i, '');
    setSettingRow('tmdb', merged.tmdb);
  }
  return merged;
}

let cache = null;
let cacheAt = 0;

export function settings() {
  const now = Date.now();
  if (!cache || now - cacheAt > 1500) {
    cache = loadSettings();
    cacheAt = now;
  }
  return cache;
}

export function invalidateSettings() {
  cache = null;
  cacheAt = 0;
}

export function saveSettings(patch) {
  const current = loadSettings();
  const next = {};
  for (const key of Object.keys(DEFAULTS)) {
    if (patch[key] !== undefined) {
      next[key] = deepMerge(current[key], patch[key]);
      setSettingRow(key, next[key]);
    }
  }
  invalidateSettings();
  return loadSettings();
}

export function settingValue(key) {
  return settings()[key];
}

/* ------------------------------------------------------------------ *
 *  脱敏（给前端）
 * ------------------------------------------------------------------ */
export function publicSettings() {
  const s = structuredClone(settings());
  s.security = {
    authEnabled: s.security.authEnabled,
    username: s.security.username,
    hasPassword: Boolean(s.security.passwordHash),
    sessionDays: s.security.sessionDays,
  };
  return s;
}

/* ------------------------------------------------------------------ *
 *  初始化：目录 id / 默认标记
 * ------------------------------------------------------------------ */
export function normalizePaths() {
  const s = settings();
  let changed = false;
  const ensureId = (arr) => {
    for (const item of arr) {
      if (!item.id) {
        item.id = crypto.randomUUID().slice(0, 8);
        changed = true;
      }
    }
    return arr;
  };
  ensureId(s.paths.watch);
  ensureId(s.paths.libraries);
  // 每种类型首个作为默认
  for (const type of ['movie', 'tv']) {
    const libs = s.paths.libraries.filter((l) => l.mediaType === type && l.enabled !== false);
    if (libs.length && !libs.some((l) => l.isDefault)) {
      libs[0].isDefault = true;
      changed = true;
    }
  }
  if (changed) {
    setSettingRow('paths', s.paths);
    invalidateSettings();
  }
  return s.paths;
}

export function bumpStat(key, delta = 1) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(`stat:${key}`);
  const cur = row ? Number(JSON.parse(row.value)) || 0 : 0;
  setSettingRow(`stat:${key}`, cur + delta);
}
