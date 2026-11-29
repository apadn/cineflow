import { settings } from '../lib/settings.js';
import { requestJson, HttpError } from '../lib/http.js';
import { log } from '../lib/logger.js';
import { buildMessages, parseAiOutput, normalizeAiResult } from '../lib/aiPrompt.js';

export function aiConfigured() {
  const c = settings().ai;
  return Boolean(c.enabled && c.baseUrl);
}

function endpoint(pathname) {
  let base = settings().ai.baseUrl.replace(/\/+$/, '');
  base = base.replace(/\/chat\/completions$/, '');
  return base + (pathname.startsWith('/') ? pathname : `/${pathname}`);
}

function authHeaders() {
  const key = settings().ai.apiKey;
  return key ? { Authorization: `Bearer ${key}` } : {};
}

/**
 * AI 初级解析：在刮削前用本地/远端模型把文件名清洗成规范结构。
 * 提示词与解析逻辑在 lib/aiPrompt.js，这里只负责发请求。
 * @param {string} fileName 原始文件名
 * @param {object} guess 启发式解析结果（作为提示与兜底）
 */
export async function preParse(fileName, guess) {
  const c = settings().ai;
  if (!c.enabled || !c.baseUrl) return null;

  const { system, user } = buildMessages(fileName, guess, c.prompt);
  const body = {
    model: c.model || 'local',
    temperature: Number(c.temperature) || 0.1,
    max_tokens: Number(c.maxTokens) || 512,
    stream: false,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  };

  const started = Date.now();
  const data = await requestJson(endpoint('/chat/completions'), {
    method: 'POST',
    json: body,
    scope: 'ai',
    timeoutMs: Number(c.timeoutMs) || 60000,
    headers: authHeaders(),
  });

  const content = data?.choices?.[0]?.message?.content ?? data?.content ?? '';
  const parsed = parseAiOutput(content);
  const normalized = parsed ? normalizeAiResult(parsed, guess) : null;
  const elapsed = Date.now() - started;

  if (!normalized) {
    log.warn('AI 返回内容无法解析，回退启发式结果', { content: String(content).slice(0, 200) });
    return { ok: false, reason: 'AI 输出无法解析', raw: String(content).slice(0, 500), elapsed };
  }

  return {
    ok: true,
    elapsed,
    raw: parsed,
    media: {
      ...normalized,
      // 供 TMDB 多语言检索使用（buildQueries 会读 originalTitle）
      originalTitle: normalized.titleAlt || null,
      episodeTitle: parsed?.episodeTitle ? String(parsed.episodeTitle).trim() : null,
      origin: 'ai',
      specs: guess?.specs || {},
    },
  };
}

export async function listModels() {
  const c = settings().ai;
  if (!c.baseUrl) throw new HttpError('未配置 AI 服务地址', 412, null);
  const data = await requestJson(endpoint('/models'), {
    scope: 'ai',
    timeoutMs: 15000,
    headers: authHeaders(),
  });
  return (data?.data || []).map((m) => m.id || m.name).filter(Boolean);
}

/**
 * 连通性 + 解析能力测试：用一份真实场景的文件名跑完整链路，
 * 小模型最常见的失败是「格式跑偏」，只看 HTTP 200 没有意义。
 */
export async function testAi() {
  const c = settings().ai;
  const started = Date.now();
  const sampleFile = '(www.haimianxz.com)黑岛 Island of Greed 1997.1080p.WEB-DL.H264.mkv';
  try {
    const models = await listModels().catch(() => []);
    const { system, user } = buildMessages(sampleFile, null, c.prompt);
    const res = await requestJson(endpoint('/chat/completions'), {
      method: 'POST',
      json: {
        model: c.model || models[0] || 'local',
        temperature: 0,
        max_tokens: 256,
        stream: false,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      },
      scope: 'ai',
      timeoutMs: Math.min(Number(c.timeoutMs) || 30000, 60000),
      headers: authHeaders(),
    });
    const content = res?.choices?.[0]?.message?.content || '';
    const parsed = parseAiOutput(content);
    const normalized = parsed ? normalizeAiResult(parsed, null) : null;
    const latency = Date.now() - started;

    if (!normalized) {
      return {
        ok: false,
        latency,
        message: '模型连通但输出无法解析为 JSON，建议换更擅长指令遵循的模型，或在自定义提示词里给出示例',
        models,
        sample: String(content).slice(0, 300),
      };
    }
    return {
      ok: true,
      latency,
      message: `解析成功：${normalized.title}${normalized.year ? ` (${normalized.year})` : ''} · 置信度 ${normalized.confidence.toFixed(2)}`,
      models,
      sample: String(content).slice(0, 300),
      parsed: normalized,
    };
  } catch (err) {
    return { ok: false, latency: Date.now() - started, message: err.message, models: [] };
  }
}
