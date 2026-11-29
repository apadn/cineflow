export function formatBytes(n, digits = 1) {
  if (!n || n < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), units.length - 1);
  const v = n / Math.pow(1024, i);
  return `${i === 0 ? Math.round(v) : v.toFixed(digits)} ${units[i]}`;
}

export function timeAgo(ts) {
  if (!ts) return '';
  const diff = Date.now() - Number(ts);
  const m = Math.floor(diff / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} 天前`;
  return new Date(Number(ts)).toLocaleDateString('zh-CN');
}

export function formatTime(ts) {
  if (!ts) return '';
  const d = new Date(Number(ts));
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatDuration(sec) {
  if (!sec) return '0 分钟';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h) return `${h} 小时 ${m} 分`;
  return `${m} 分钟`;
}

export const STATUS_META = {
  pending: { label: '排队中', color: '#8e8e93', bg: 'rgba(142,142,147,0.12)' },
  running: { label: '处理中', color: '#0a84ff', bg: 'rgba(10,132,255,0.12)' },
  done: { label: '已完成', color: '#248a3d', bg: 'rgba(52,199,89,0.14)' },
  failed: { label: '失败', color: '#d70015', bg: 'rgba(255,59,48,0.12)' },
  skipped: { label: '已跳过', color: '#8e8e93', bg: 'rgba(142,142,147,0.12)' },
  review: { label: '待确认', color: '#c93400', bg: 'rgba(255,159,10,0.16)' },
};

export function statusMeta(status) {
  return STATUS_META[status] || { label: status || '未知', color: '#8e8e93', bg: 'rgba(142,142,147,0.12)' };
}

export function seasonEpisode(season, episode) {
  if (season == null && episode == null) return '';
  const pad = (n) => String(n ?? 0).padStart(2, '0');
  return `S${pad(season ?? 1)}E${pad(episode ?? 1)}`;
}
