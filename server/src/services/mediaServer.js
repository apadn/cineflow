import { settings } from '../lib/settings.js';
import { requestJson } from '../lib/http.js';
import { diskUsage, pathExists } from './transfer.js';
import path from 'node:path';

function cfg() {
  const c = settings().mediaServer;
  if (!c.enabled || !c.url || !c.apiKey) return null;
  return { ...c, base: c.url.replace(/\/+$/, '') };
}

function headers(c) {
  return { 'X-Emby-Token': c.apiKey, Accept: 'application/json' };
}

async function get(c, endpoint, params = {}) {
  const url = new URL(c.base + endpoint);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  url.searchParams.set('api_key', c.apiKey);
  return requestJson(url.toString(), { headers: headers(c), scope: 'mediaServer', timeoutMs: 15000 });
}

export function imageUrl(itemId) {
  const c = cfg();
  if (!c || !itemId) return null;
  return `${c.base}/Items/${itemId}/Images/Primary?maxHeight=360&quality=85&api_key=${c.apiKey}`;
}

/** 通过媒体服务器代理海报（避免前端直连内网地址的跨域/认证问题） */
export async function proxyImage(itemId) {
  const c = cfg();
  if (!c) throw new Error('媒体服务器未配置');
  const { requestBuffer } = await import('../lib/http.js');
  const url = `${c.base}/Items/${itemId}/Images/Primary?maxHeight=480&quality=90`;
  return requestBuffer(url, { scope: 'mediaServer', timeoutMs: 20000, headers: headers(c) });
}

export async function getStats() {
  const c = cfg();
  const libs = settings().paths.libraries.filter((l) => l.path);

  const storage = [];
  const targets = new Map();
  for (const lib of libs) targets.set(lib.path, lib.name);
  for (const [p, name] of targets) {
    // eslint-disable-next-line no-await-in-loop
    const usage = await diskUsage(p);
    if (!usage.error) storage.push({ ...usage, label: name, reachable: true });
    else storage.push({ ...usage, label: name, reachable: false });
  }

  if (!c) {
    return { configured: false, storage, ok: false, message: '未启用媒体服务器' };
  }

  const result = {
    configured: true,
    ok: true,
    type: c.type,
    server: null,
    counts: null,
    sessions: [],
    resume: [],
    recent: [],
    users: [],
    storage,
    message: '',
  };

  try {
    const info = await get(c, '/System/Info');
    result.server = {
      name: info.ServerName || info.Name || '媒体服务器',
      version: info.Version || '',
      os: info.OperatingSystem || '',
      id: info.Id || '',
    };
  } catch (err) {
    result.ok = false;
    result.message = `无法连接媒体服务器：${err.message}`;
    return result;
  }

  const safe = async (fn) => {
    try {
      return await fn();
    } catch {
      return null;
    }
  };

  const counts = await safe(() => get(c, '/Items/Counts'));
  if (counts) {
    result.counts = {
      movies: counts.MovieCount ?? 0,
      series: counts.SeriesCount ?? 0,
      episodes: counts.EpisodeCount ?? 0,
      boxsets: counts.BoxSetCount ?? 0,
      songs: counts.SongCount ?? 0,
      artists: counts.ArtistCount ?? 0,
      total: Object.entries(counts)
        .filter(([k]) => k.endsWith('Count'))
        .reduce((s, [, v]) => s + (Number(v) || 0), 0),
    };
  }

  const users = await safe(() => get(c, '/Users'));
  if (Array.isArray(users)) {
    result.users = users.map((u) => ({ id: u.Id, name: u.Name, admin: Boolean(u.Policy?.IsAdministrator) }));
  }

  const sessions = await safe(() => get(c, '/Sessions'));
  if (Array.isArray(sessions)) {
    result.sessions = sessions
      .filter((s) => s.NowPlayingItem)
      .map((s) => ({
        user: s.UserName || '未知用户',
        device: s.DeviceName || s.Client || '',
        client: s.Client || '',
        title: s.NowPlayingItem.Name || '',
        series: s.NowPlayingItem.SeriesName || '',
        type: s.NowPlayingItem.Type || '',
        season: s.NowPlayingItem.ParentIndexNumber ?? null,
        episode: s.NowPlayingItem.IndexNumber ?? null,
        position: s.PlayState?.PositionTicks ? Math.round(s.PlayState.PositionTicks / 600000000) : 0,
        duration: s.NowPlayingItem.RunTimeTicks ? Math.round(s.NowPlayingItem.RunTimeTicks / 600000000) : 0,
        paused: Boolean(s.PlayState?.IsPaused),
        itemId: s.NowPlayingItem.Id,
      }));
  }

  if (result.users.length) {
    const first = result.users[0];
    const resume = await safe(() =>
      get(c, `/Users/${first.id}/Items/Resume`, {
        Limit: 12,
        MediaTypes: 'Video',
        Fields: 'ProductionYear,SeriesName,ParentIndexNumber,IndexNumber',
        ImageTypeLimit: 1,
        EnableImageTypes: 'Primary',
      })
    );
    if (resume?.Items) {
      result.resume = resume.Items.map((i) => ({
        id: i.Id,
        title: i.Name,
        series: i.SeriesName || '',
        type: i.Type,
        year: i.ProductionYear || null,
        season: i.ParentIndexNumber ?? null,
        episode: i.IndexNumber ?? null,
        user: first.name,
        progress: i.UserData?.PlayedPercentage || 0,
        image: imageUrl(i.Id),
      }));
    }
  }

  const recent = await safe(() =>
    get(c, '/Items', {
      Recursive: 'true',
      IncludeItemTypes: 'Movie,Episode',
      SortBy: 'DateCreated',
      SortOrder: 'Descending',
      Limit: 12,
      Fields: 'ProductionYear,SeriesName,ParentIndexNumber,IndexNumber,DateCreated',
      ImageTypeLimit: 1,
      EnableImageTypes: 'Primary',
    })
  );
  if (recent?.Items) {
    result.recent = recent.Items.map((i) => ({
      id: i.Id,
      title: i.Name,
      series: i.SeriesName || '',
      type: i.Type,
      year: i.ProductionYear || null,
      season: i.ParentIndexNumber ?? null,
      episode: i.IndexNumber ?? null,
      added: i.DateCreated || '',
      image: imageUrl(i.Id),
    }));
  }

  return result;
}

export async function testMediaServer() {
  const c = cfg();
  if (!c) return { ok: false, message: '未启用或未填写地址/API Key' };
  const started = Date.now();
  try {
    const info = await get(c, '/System/Info');
    return {
      ok: true,
      latency: Date.now() - started,
      message: `${info.ServerName || '服务器'} · ${info.Version || '未知版本'}`,
      server: { name: info.ServerName, version: info.Version },
    };
  } catch (err) {
    return { ok: false, latency: Date.now() - started, message: err.message };
  }
}

export async function triggerLibraryScan() {
  const c = cfg();
  if (!c) throw new Error('媒体服务器未配置');
  await get(c, '/Library/Refresh', {});
  return { ok: true };
}

export function libraryPathStatus(p) {
  return pathExists(path.resolve(p));
}
