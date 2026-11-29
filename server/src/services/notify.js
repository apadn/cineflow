import { settings } from '../lib/settings.js';
import { request } from '../lib/http.js';
import { log } from '../lib/logger.js';

export const CHANNEL_TYPES = [
  { type: 'bark', label: 'Bark (iOS)', fields: [
      { key: 'server', label: '服务器', placeholder: 'https://api.day.app', optional: true },
      { key: 'deviceKey', label: 'Device Key', placeholder: '你的 Bark Key', required: true },
      { key: 'group', label: '分组', placeholder: 'CineFlow', optional: true },
      { key: 'sound', label: '铃声', placeholder: 'minuet', optional: true },
    ] },
  { type: 'telegram', label: 'Telegram', fields: [
      { key: 'botToken', label: 'Bot Token', required: true },
      { key: 'chatId', label: 'Chat ID', required: true },
    ] },
  { type: 'serverchan', label: 'Server酱', fields: [
      { key: 'sendKey', label: 'SendKey', required: true },
    ] },
  { type: 'pushplus', label: 'PushPlus', fields: [
      { key: 'token', label: 'Token', required: true },
    ] },
  { type: 'gotify', label: 'Gotify', fields: [
      { key: 'url', label: '服务器地址', placeholder: 'https://gotify.example.com', required: true },
      { key: 'token', label: 'App Token', required: true },
    ] },
  { type: 'ntfy', label: 'ntfy', fields: [
      { key: 'url', label: '服务器地址', placeholder: 'https://ntfy.sh', required: true },
      { key: 'topic', label: 'Topic', required: true },
      { key: 'token', label: '访问令牌', optional: true },
    ] },
  { type: 'wecom', label: '企业微信机器人', fields: [
      { key: 'webhook', label: 'Webhook 地址', required: true },
    ] },
  { type: 'dingtalk', label: '钉钉机器人', fields: [
      { key: 'webhook', label: 'Webhook 地址', required: true },
      { key: 'secret', label: '加签密钥', optional: true },
    ] },
  { type: 'webhook', label: '自定义 Webhook', fields: [
      { key: 'url', label: 'URL', required: true },
    ] },
];

export function formatSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '未知';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  const text = i === 0 ? String(Math.round(v)) : v.toFixed(2).replace(/\.?0+$/, '');
  return `${text} ${units[i]}`;
}

export function qualityText(specs = {}, resolution = '') {
  const parts = [resolution || specs.resolution, specs.videoFormat, specs.videoCodec, specs.hdr].filter(Boolean);
  return parts.length ? parts.join(' ') : '未知';
}

/** 入库通知：主题「片名（年份）已入库」，正文只放类别/评分/大小/质量 */
export function buildDoneNotify({ details, media, size, resolution = '' }) {
  const isTv = details.mediaType === 'tv';
  const year = details.year ? `（${details.year}）` : '';
  const ep = isTv
    ? `S${String(media.season || 1).padStart(2, '0')}E${String(media.episode || 1).padStart(2, '0')} `
    : '';
  const title = `${details.title}${year}${ep}已入库`;
  const lines = [
    `类别：${(details.genres || []).join(' / ') || '未知'}`,
    `评分：${details.rating ? Number(details.rating).toFixed(1) : '暂无'}`,
    `大小：${formatSize(size)}`,
    `质量：${qualityText(media.specs, resolution)}`,
  ];
  return { title, body: lines.join('\n') };
}

const SCOPE = 'notify';

async function post(url, { json, body, headers = {}, timeoutMs = 15000 } = {}) {
  const h = { ...headers };
  let payload = body;
  if (json !== undefined) {
    payload = JSON.stringify(json);
    h['Content-Type'] = 'application/json';
  }
  const res = await request(url, { method: 'POST', body: payload, headers: h, scope: SCOPE, timeoutMs });
  let parsed = null;
  try {
    parsed = res.text ? JSON.parse(res.text) : null;
  } catch {
    parsed = res.text;
  }
  return { ok: res.ok, status: res.status, data: parsed };
}

function plainBody(task, message) {
  const lines = [message];
  if (task) {
    if (task.title) lines.push(`🎬 ${task.title}${task.year ? ` (${task.year})` : ''}`);
    if (task.media_type === 'tv' && task.episode) lines.push(`📺 S${String(task.season || 1).padStart(2, '0')}E${String(task.episode).padStart(2, '0')}`);
    if (task.dest_path) lines.push(`📁 ${task.dest_path}`);
  }
  return lines.join('\n');
}

/**
 * 推送一条通知
 * @param {{title:string, body?:string, level?:'info'|'success'|'error', task?:object}} msg
 */
export async function notify({ title, body = '', level = 'info', task = null }) {
  const cfg = settings().notify;
  const channels = (cfg.channels || []).filter((c) => c.enabled !== false);
  if (!channels.length) return { sent: 0, results: [] };

  const fullBody = plainBody(task, body);
  const results = [];
  for (const channel of channels) {
    try {
      const r = await sendOne(channel, { title, body: fullBody, level });
      results.push({ id: channel.id, type: channel.type, ok: r.ok, message: r.message });
      if (!r.ok) log.warn(`通知发送失败 [${channel.type}]`, r.message);
    } catch (err) {
      results.push({ id: channel.id, type: channel.type, ok: false, message: err.message });
      log.warn(`通知发送异常 [${channel.type}]`, err.message);
    }
  }
  return { sent: results.filter((r) => r.ok).length, results };
}

export async function sendOne(channel, { title, body, level = 'info' }) {
  const c = channel.config || {};
  const type = channel.type;
  switch (type) {
    case 'bark': {
      const server = (c.server || 'https://api.day.app').replace(/\/+$/, '');
      const res = await post(`${server}/push`, {
        json: {
          device_key: c.deviceKey,
          title,
          body,
          group: c.group || 'CineFlow',
          sound: c.sound || undefined,
          level: level === 'error' ? 'timeSensitive' : 'active',
          icon: 'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f3ac.png',
        },
      });
      const ok = res.ok && (res.data?.code === 200 || res.data?.code === undefined);
      return { ok, message: ok ? 'ok' : res.data?.message || `HTTP ${res.status}` };
    }
    case 'telegram': {
      const res = await post(`https://api.telegram.org/bot${c.botToken}/sendMessage`, {
        json: { chat_id: c.chatId, text: `<b>${title}</b>\n${body}`, parse_mode: 'HTML', disable_web_page_preview: true },
      });
      return { ok: res.ok && res.data?.ok !== false, message: res.data?.description || 'ok' };
    }
    case 'serverchan': {
      const form = new URLSearchParams({ title, desp: body.replace(/\n/g, '\n\n') }).toString();
      const res = await post(`https://sctapi.ftqq.com/${c.sendKey}.send`, {
        body: form,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
      return { ok: res.ok && res.data?.code === 0, message: res.data?.message || 'ok' };
    }
    case 'pushplus': {
      const res = await post('https://www.pushplus.plus/send', {
        json: { token: c.token, title, content: body.replace(/\n/g, '<br/>'), template: 'html' },
      });
      return { ok: res.ok && res.data?.code === 200, message: res.data?.msg || 'ok' };
    }
    case 'gotify': {
      const base = (c.url || '').replace(/\/+$/, '');
      const res = await post(`${base}/message?token=${encodeURIComponent(c.token)}`, {
        json: { title, message: body, priority: level === 'error' ? 8 : 4 },
      });
      return { ok: res.ok, message: res.ok ? 'ok' : `HTTP ${res.status}` };
    }
    case 'ntfy': {
      const base = (c.url || 'https://ntfy.sh').replace(/\/+$/, '');
      const headers = { Title: encodeURIComponent(title), Priority: level === 'error' ? 'high' : 'default' };
      if (c.token) headers.Authorization = `Bearer ${c.token}`;
      const res = await post(`${base}/${encodeURIComponent(c.topic)}`, { body, headers });
      return { ok: res.ok, message: res.ok ? 'ok' : `HTTP ${res.status}` };
    }
    case 'wecom': {
      const res = await post(c.webhook, {
        json: { msgtype: 'markdown', markdown: { content: `**${title}**\n${body}` } },
      });
      return { ok: res.ok && res.data?.errcode === 0, message: res.data?.errmsg || 'ok' };
    }
    case 'dingtalk': {
      let url = c.webhook || '';
      if (c.secret) {
        const crypto = await import('node:crypto');
        const ts = Date.now();
        const sign = crypto
          .createHmac('sha256', c.secret)
          .update(`${ts}\n${c.secret}`)
          .digest('base64');
        url += `&timestamp=${ts}&sign=${encodeURIComponent(sign)}`;
      }
      const res = await post(url, {
        json: { msgtype: 'markdown', markdown: { title, text: `### ${title}\n${body}` } },
      });
      return { ok: res.ok && res.data?.errcode === 0, message: res.data?.errmsg || 'ok' };
    }
    case 'webhook': {
      const res = await post(c.url, { json: { title, body, level, source: 'CineFlow', ts: Date.now() } });
      return { ok: res.ok, message: res.ok ? 'ok' : `HTTP ${res.status}` };
    }
    default:
      return { ok: false, message: `未知渠道类型 ${type}` };
  }
}

export async function testChannel(channel) {
  const started = Date.now();
  try {
    const r = await sendOne(channel, { title: 'CineFlow 测试通知', body: '如果你看到这条消息，说明通知配置正确 ✅', level: 'info' });
    return { ok: r.ok, latency: Date.now() - started, message: r.message };
  } catch (err) {
    return { ok: false, latency: Date.now() - started, message: err.message };
  }
}
