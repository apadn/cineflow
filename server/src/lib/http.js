import { fetch as undiciFetch, ProxyAgent } from 'undici';
import { settings } from './settings.js';

/* 代理 dispatcher 缓存：配置变化时自动重建 */
let cachedKey = '';
let cachedAgent = null;

function proxyForScope(scope) {
  const cfg = settings().proxy;
  if (!cfg.enabled || !cfg.url) return null;
  if (cfg.scope && cfg.scope[scope] === false) return null;
  return cfg.url;
}

function dispatcherFor(scope, url) {
  const proxy = proxyForScope(scope);
  if (!proxy) return undefined;
  try {
    const host = new URL(url).hostname;
    const bypass = String(settings().proxy.noProxy || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (bypass.some((b) => host === b || host.endsWith('.' + b))) return undefined;
  } catch {
    /* ignore */
  }
  const key = `${proxy}|${scope}`;
  if (key !== cachedKey) {
    try {
      cachedAgent = new ProxyAgent({ uri: proxy, connectTimeout: 15000 });
      cachedKey = key;
    } catch (e) {
      cachedAgent = null;
    }
  }
  return cachedAgent || undefined;
}

export class HttpError extends Error {
  constructor(message, status, body) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.body = body;
  }
}

/**
 * 统一的外网请求入口：自动应用代理、超时、JSON 解析
 * @param {string} url
 * @param {{method?:string, headers?:object, body?:any, timeoutMs?:number, scope?:string, json?:any}} opts
 */
export async function request(url, opts = {}) {
  const {
    method = 'GET',
    headers = {},
    body,
    timeoutMs = 20000,
    scope = 'tmdb',
    json,
  } = opts;

  const finalHeaders = { 'User-Agent': 'CineFlow/1.0 (+https://github.com/cineflow)', ...headers };
  let payload = body;
  if (json !== undefined) {
    payload = JSON.stringify(json);
    finalHeaders['Content-Type'] = finalHeaders['Content-Type'] || 'application/json';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await undiciFetch(url, {
      method,
      headers: finalHeaders,
      body: payload,
      signal: controller.signal,
      dispatcher: dispatcherFor(scope, url),
      redirect: 'follow',
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, headers: res.headers, text };
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new HttpError(`请求超时（${timeoutMs}ms）`, 0, null);
    }
    const cause = err.cause?.code || err.cause?.message || err.message;
    throw new HttpError(`网络请求失败: ${cause}`, 0, null);
  } finally {
    clearTimeout(timer);
  }
}

export async function requestJson(url, opts = {}) {
  const res = await request(url, opts);
  let data = null;
  try {
    data = res.text ? JSON.parse(res.text) : null;
  } catch {
    throw new HttpError(`响应不是合法 JSON（HTTP ${res.status}）`, res.status, res.text?.slice(0, 300));
  }
  if (!res.ok) {
    const msg = data?.status_message || data?.message || data?.error || `HTTP ${res.status}`;
    throw new HttpError(msg, res.status, data);
  }
  return data;
}

/** 下载二进制（图片 / 归档），返回 Buffer */
export async function requestBuffer(url, { scope = 'tmdb', timeoutMs = 45000, headers = {} } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await undiciFetch(url, {
      headers: { 'User-Agent': 'CineFlow/1.0', ...headers },
      signal: controller.signal,
      dispatcher: dispatcherFor(scope, url),
      redirect: 'follow',
    });
    const buffer = Buffer.from(await res.arrayBuffer());
    if (!res.ok) throw new HttpError(`下载失败 HTTP ${res.status}`, res.status, null);
    return { buffer, contentType: res.headers.get('content-type') || '' };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if (err.name === 'AbortError') throw new HttpError(`下载超时（${timeoutMs}ms）`, 0, null);
    const cause = err.cause?.code || err.cause?.message || err.message;
    throw new HttpError(`下载失败: ${cause}`, 0, null);
  } finally {
    clearTimeout(timer);
  }
}

/** 连通性测试：返回耗时与状态，不抛异常 */
export async function testUrl(url, { scope = 'tmdb', timeoutMs = 10000, expectJson = false } = {}) {
  const started = Date.now();
  try {
    const res = await request(url, { scope, timeoutMs });
    const ms = Date.now() - started;
    let note = '';
    if (expectJson && res.ok) {
      try {
        JSON.parse(res.text);
        note = 'JSON 正常';
      } catch {
        note = '响应非 JSON';
      }
    }
    return {
      ok: res.ok,
      status: res.status,
      ms,
      note: note || (res.ok ? '连通' : `HTTP ${res.status}`),
    };
  } catch (err) {
    return { ok: false, status: 0, ms: Date.now() - started, note: err.message };
  }
}
