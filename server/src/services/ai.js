import { settings } from '../lib/settings.js';
import { requestJson, HttpError } from '../lib/http.js';
import { stripExt } from '../lib/parser.js';
import { log } from '../lib/logger.js';

export function aiConfigured() {
  const c = settings().ai;
  return Boolean(c.enabled && c.baseUrl);
}

function endpoint(pathname) {
  let base = settings().ai.baseUrl.replace(/\/+$/, '');
  base = base.replace(/\/chat\/completions$/, '');
  return base + (pathname.startsWith('/') ? pathname : `/${pathname}`);
}

const SYSTEM_PROMPT = `你是一个影视资源文件名清洗专家。用户会给你一个下载完成的媒体文件名，你需要从中提取结构化信息。

规则：
1. 去掉所有发布组、画质、编码、音轨、字幕、广告、网址等噪声。
2. title 是作品的正式名称，保持原语言（中文资源用中文名，英文资源用英文名），不要翻译，不要加书名号。
3. year 是上映/首播年份，只填 4 位数字；无法确定填 null。
4. mediaType 只能是 "movie" 或 "tv"。出现 S01E02、第01集、EP01 这类集数标记时是 "tv"。
5. season / episode 是数字，电影填 null。
6. episodeTitle 只在文件名里明确出现单集标题时填写，否则 null。
7. 如果文件名是合集/整个季，episode 填 null。
8. 只输出 JSON，不要解释，不要 markdown 代码块。

输出格式：
{"title":"","year":null,"mediaType":"movie","season":null,"episode":null,"episodeTitle":null,"confidence":0.0}`;

function extractJson(text) {
  if (!text) return null;
  const cleaned = String(text)
    .replace(/^\s*```(?:json)?/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    /* 尝试截取第一个完整对象 */
  }
  const start = cleaned.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  for (let i = start; i < cleaned.length; i++) {
    if (cleaned[i] === '{') depth++;
    else if (cleaned[i] === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(cleaned.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/**
 * AI 初级解析：在真正刮削前先用本地/远端大模型把文件名清洗成规范结构
 * @param {string} fileName 原始文件名
 * @param {object} guess 启发式解析结果（作为提示与兜底）
 */
export async function preParse(fileName, guess) {
  const c = settings().ai;
  if (!c.enabled || !c.baseUrl) return null;

  const hint = guess
    ? `启发式解析参考（可能不准）：标题="${guess.title || ''}" 年份=${guess.year || '未知'} 类型=${guess.mediaType || '未知'}`
    : '';
  const userPrompt = c.prompt?.trim()
    ? `${c.prompt.trim()}\n\n文件名：${stripExt(fileName)}\n${hint}`
    : `文件名：${stripExt(fileName)}\n${hint}\n请输出 JSON。`;

  const body = {
    model: c.model || 'local',
    temperature: Number(c.temperature) || 0.1,
    max_tokens: Number(c.maxTokens) || 512,
    stream: false,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ],
  };

  const started = Date.now();
  const data = await requestJson(endpoint('/chat/completions'), {
    method: 'POST',
    json: body,
    scope: 'ai',
    timeoutMs: Number(c.timeoutMs) || 60000,
    headers: c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {},
  });

  const content = data?.choices?.[0]?.message?.content ?? data?.content ?? '';
  const json = extractJson(content);
  const elapsed = Date.now() - started;

  if (!json || !json.title) {
    log.warn('AI 返回内容无法解析，回退启发式结果', { content: String(content).slice(0, 200) });
    return { ok: false, reason: 'AI 输出无法解析', raw: String(content).slice(0, 500), elapsed };
  }

  const mediaType = json.mediaType === 'tv' ? 'tv' : json.mediaType === 'movie' ? 'movie' : guess?.mediaType || 'movie';
  const season = Number(json.season);
  const episode = Number(json.episode);

  return {
    ok: true,
    elapsed,
    raw: json,
    media: {
      title: String(json.title).trim(),
      year: Number(json.year) || null,
      mediaType,
      season: mediaType === 'tv' && Number.isFinite(season) && season > 0 ? season : mediaType === 'tv' ? 1 : null,
      episode: mediaType === 'tv' && Number.isFinite(episode) && episode > 0 ? episode : null,
      episodeTitle: json.episodeTitle ? String(json.episodeTitle).trim() : null,
      confidence: Math.min(1, Math.max(0, Number(json.confidence) || 0.75)),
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
    headers: c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {},
  });
  return (data?.data || []).map((m) => m.id || m.name).filter(Boolean);
}

export async function testAi() {
  const c = settings().ai;
  const started = Date.now();
  try {
    const models = await listModels().catch(() => []);
    const res = await requestJson(endpoint('/chat/completions'), {
      method: 'POST',
      json: {
        model: c.model || models[0] || 'local',
        temperature: 0,
        max_tokens: 32,
        stream: false,
        messages: [
          { role: 'system', content: '只输出 JSON。' },
          { role: 'user', content: '读取文件名 Blue.Orbit.1999.1080p.BluRay.x264-GRP.mkv，输出 {"title":"","year":0,"mediaType":""}' },
        ],
      },
      scope: 'ai',
      timeoutMs: Math.min(Number(c.timeoutMs) || 30000, 60000),
      headers: c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {},
    });
    const content = res?.choices?.[0]?.message?.content || '';
    return {
      ok: true,
      latency: Date.now() - started,
      message: `模型可用，返回 ${content.length} 字符`,
      models,
      sample: String(content).slice(0, 200),
    };
  } catch (err) {
    return { ok: false, latency: Date.now() - started, message: err.message, models: [] };
  }
}
