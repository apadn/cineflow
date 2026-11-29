import dns from 'node:dns/promises';
import { settings } from '../lib/settings.js';
import { testUrl } from '../lib/http.js';
import { imageUrl, probeImagePath } from './tmdb.js';

const isBearer = (key) => /^ey[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\./.test(key || '');

function proxyInfo(scope) {
  const p = settings().proxy;
  if (!p.enabled || !p.url) return null;
  if (p.scope && p.scope[scope] === false) return null;
  return p.url;
}

async function dnsCheck(host) {
  try {
    const started = Date.now();
    const res = await dns.lookup(host, { all: true });
    return { ok: true, ms: Date.now() - started, addresses: res.map((r) => r.address).slice(0, 3) };
  } catch (err) {
    return { ok: false, ms: 0, message: err.code || err.message };
  }
}

export async function runNetworkTest({ customUrl } = {}) {
  const s = settings();
  const base = s.tmdb.baseUrl.replace(/\/+$/, '');
  const headers = isBearer(s.tmdb.apiKey) ? { Authorization: `Bearer ${s.tmdb.apiKey}` } : {};
  const tmdbUrl = isBearer(s.tmdb.apiKey)
    ? `${base}/configuration`
    : `${base}/configuration?api_key=${encodeURIComponent(s.tmdb.apiKey || '')}`;

  const tasks = [
    {
      id: 'dns',
      label: 'DNS 解析 (api.themoviedb.org)',
      run: async () => {
        const r = await dnsCheck('api.themoviedb.org');
        return { ok: r.ok, latency: r.ms, message: r.ok ? r.addresses.join(', ') : `解析失败 ${r.message}` };
      },
    },
    {
      id: 'tmdb',
      label: 'TMDB API',
      run: async () => {
        const r = await testUrl(tmdbUrl, { scope: 'tmdb', timeoutMs: 12000, expectJson: true });
        let message = r.note;
        if (r.status === 401) message = 'API Key 无效 (401)';
        else if (r.status === 404) message = 'API 地址错误 (404)';
        else if (!r.ok) message = `失败：${r.note}`;
        else message = `正常 · HTTP ${r.status}`;
        return { ok: r.ok && r.status < 400, latency: r.ms, message, status: r.status, proxied: Boolean(proxyInfo('tmdb')) };
      },
    },
    {
      id: 'tmdbImage',
      label: 'TMDB 图片 CDN',
      run: async () => {
        const probe = await probeImagePath();
        const r = await testUrl(imageUrl(probe, 'w92'), { scope: 'tmdb', timeoutMs: 12000 });
        let message;
        if (r.ok) message = `正常 · HTTP ${r.status}`;
        else if (r.status === 0) message = `不可达：${r.note}`;
        else if (r.status === 403 || r.status === 404) message = `HTTP ${r.status}（CDN 可达，图片路径无效）`;
        else message = `HTTP ${r.status}（CDN 可达）`;
        return {
          ok: r.ok || r.status === 403 || r.status === 404,
          latency: r.ms,
          message,
          status: r.status,
          proxied: Boolean(proxyInfo('tmdb')),
        };
      },
    },
    {
      id: 'tmdbWeb',
      label: 'TMDB 官网 (themoviedb.org)',
      run: async () => {
        const r = await testUrl('https://www.themoviedb.org/', { scope: 'tmdb', timeoutMs: 12000 });
        return { ok: r.ok, latency: r.ms, message: r.ok ? '可访问' : `失败：${r.note}`, status: r.status, proxied: Boolean(proxyInfo('tmdb')) };
      },
    },
    {
      id: 'proxy',
      label: '代理服务器',
      run: async () => {
        const p = settings().proxy;
        if (!p.enabled || !p.url) return { ok: true, latency: 0, message: '未启用代理（直连）' };
        const r = await testUrl('https://api.themoviedb.org/3/configuration', { scope: 'tmdb', timeoutMs: 12000 });
        return { ok: r.status > 0, latency: r.ms, message: `${p.url} → ${r.status ? '可用' : '不可用：' + r.note}` };
      },
    },
    {
      id: 'ai',
      label: 'AI 服务 (llama.cpp / OpenAI 兼容)',
      run: async () => {
        const c = settings().ai;
        if (!c.enabled) return { ok: true, latency: 0, message: '未启用' };
        const url = `${c.baseUrl.replace(/\/+$/, '').replace(/\/chat\/completions$/, '')}/models`;
        const r = await testUrl(url, { scope: 'ai', timeoutMs: 12000 });
        return {
          ok: r.ok,
          latency: r.ms,
          message: r.ok ? '模型列表可读取' : `失败：${r.note}`,
          status: r.status,
          proxied: Boolean(proxyInfo('ai')),
        };
      },
    },
    {
      id: 'mediaServer',
      label: '媒体服务器 (Emby/Jellyfin)',
      run: async () => {
        const c = settings().mediaServer;
        if (!c.enabled || !c.url) return { ok: true, latency: 0, message: '未启用' };
        const r = await testUrl(`${c.url.replace(/\/+$/, '')}/System/Info?api_key=${encodeURIComponent(c.apiKey || '')}`, {
          scope: 'mediaServer',
          timeoutMs: 12000,
          expectJson: true,
        });
        return { ok: r.ok, latency: r.ms, message: r.ok ? '连接正常' : `失败：${r.note}`, status: r.status };
      },
    },
  ];

  if (customUrl) {
    tasks.push({
      id: 'custom',
      label: `自定义：${customUrl}`,
      run: async () => {
        const r = await testUrl(customUrl, { scope: 'other', timeoutMs: 12000 });
        return { ok: r.ok, latency: r.ms, message: r.ok ? `HTTP ${r.status}` : r.note, status: r.status };
      },
    });
  }

  const results = [];
  for (const t of tasks) {
    const started = Date.now();
    try {
      // eslint-disable-next-line no-await-in-loop
      const r = await t.run();
      results.push({ id: t.id, label: t.label, latency: r.latency ?? Date.now() - started, ...r });
    } catch (err) {
      results.push({ id: t.id, label: t.label, ok: false, latency: Date.now() - started, message: err.message });
    }
  }

  return {
    at: Date.now(),
    proxyEnabled: Boolean(settings().proxy.enabled),
    results,
  };
}
