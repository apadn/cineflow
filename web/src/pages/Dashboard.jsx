import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Clapperboard,
  Clock3,
  Film,
  HardDrive,
  Inbox,
  Play,
  RefreshCw,
  Server,
  Sparkles,
  Tv,
  Users,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatBytes, seasonEpisode, timeAgo } from '../lib/format';
import { Button, Card, EmptyState, PageHeader, Progress, SectionHeader, Skeleton, StatusPill, Pill, cx } from '../components/ui';
import { useLive } from '../lib/store';
import { useToast } from '../components/ui';

export default function Dashboard() {
  const { stats, system, refresh, lastEvent } = useLive();
  const [media, setMedia] = useState(null);
  const [recent, setRecent] = useState([]);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const navigate = useNavigate();
  const toast = useToast();

  const load = async () => {
    try {
      const [m, s] = await Promise.all([
        api.get('/api/media/stats').catch(() => null),
        api.get('/api/tasks?pageSize=6').catch(() => null),
      ]);
      if (m) setMedia(m);
      if (s) setRecent(s.items || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (lastEvent?.type === 'task' && ['done', 'failed'].includes(lastEvent.payload?.status)) {
      load();
    }
  }, [lastEvent?.at]);

  const scan = async () => {
    setScanning(true);
    try {
      const r = await api.post('/api/watcher/scan');
      toast.success(`扫描完成，新入队 ${r.queued} 个文件`, `共检查 ${r.found} 个视频文件`);
      refresh();
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setScanning(false);
    }
  };

  const counts = media?.counts;
  const storage = media?.storage || [];

  return (
    <div className="animate-fade-up">
      <PageHeader title="概览" desc="下载目录一有动静，这里就会开始工作。">
        <Button variant="ghost" icon={RefreshCw} onClick={load} loading={loading}>
          刷新
        </Button>
        <Button variant="primary" icon={Film} onClick={scan} loading={scanning}>
          立即扫描
        </Button>
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="今日完成"
          value={stats?.todayDone ?? 0}
          unit="部"
          icon={Sparkles}
          tint="#0a84ff"
          loading={!stats}
          hint={`累计 ${stats?.done ?? 0} 部 · ${formatBytes(stats?.doneBytes || 0)}`}
        />
        <StatCard
          label="待处理"
          value={(stats?.pending ?? 0) + (stats?.running ?? 0)}
          unit="个"
          icon={Clock3}
          tint="#ff9f0a"
          loading={!stats}
          hint={stats?.running ? `${stats.running} 个正在处理` : '队列空闲'}
        />
        <StatCard
          label="媒体库电影"
          value={counts?.movies ?? '—'}
          unit={counts ? '部' : ''}
          icon={Clapperboard}
          tint="#5e5ce6"
          loading={loading && !media}
          hint={media?.configured ? media.server?.name || '已连接' : '未连接媒体服务器'}
        />
        <StatCard
          label="剧集"
          value={counts?.series ?? '—'}
          unit={counts ? '部' : ''}
          icon={Tv}
          tint="#34c759"
          loading={loading && !media}
          hint={counts?.episodes ? `${counts.episodes} 集` : '—'}
        />
      </div>

      {!system?.tmdbConfigured ? (
        <Card className="mt-4 flex flex-wrap items-center gap-4 border-[#0a84ff]/20 bg-[#f7fbff] p-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-[#eaf3ff] text-[#0a84ff]">
            <Sparkles size={16} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium text-ink-900">还没有配置 TMDB API Key</div>
            <div className="text-[12px] text-ink-500">刮削依赖 TMDB，申请一个免费的 Key 即可开始。</div>
          </div>
          <Button variant="primary" onClick={() => navigate('/settings?tab=tmdb')}>
            去配置
          </Button>
        </Card>
      ) : null}

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.35fr_1fr]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between px-4 pb-1 pt-4">
            <SectionHeader title="最近刮削" desc="最新的处理记录" className="mb-0" />
            <button
              onClick={() => navigate('/tasks')}
              className="flex items-center gap-1 text-[12px] font-medium text-[#0a84ff] hover:underline"
            >
              全部任务 <ArrowRight size={12} />
            </button>
          </div>
          {loading ? (
            <div className="space-y-2 p-4">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-14 w-full" />
              ))}
            </div>
          ) : recent.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title="还没有刮削记录"
              desc="把视频放进监控目录，或点右上角「立即扫描」开始。"
            />
          ) : (
            <div className="divide-y divide-black/[0.05]">
              {recent.map((t) => (
                <button
                  key={t.id}
                  onClick={() => navigate(`/tasks?focus=${t.id}`)}
                  className="row-hover flex w-full items-center gap-3 px-4 py-3 text-left"
                >
                  <MediaThumb task={t} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-ink-900">
                        {t.title || t.source_name}
                      </span>
                      {t.year ? <span className="shrink-0 text-[11px] text-ink-400">{t.year}</span> : null}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-ink-400">
                      {t.media_type === 'tv' ? <Tv size={11} /> : <Film size={11} />}
                      <span className="truncate">
                        {t.media_type === 'tv'
                          ? `${seasonEpisode(t.season, t.episode)}${t.episode_title ? ` · ${t.episode_title}` : ''}`
                          : formatBytes(t.file_size)}
                      </span>
                      <span className="text-ink-200">·</span>
                      <span>{timeAgo(t.updated_at)}</span>
                    </div>
                  </div>
                  <StatusPill status={t.status} />
                </button>
              ))}
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card className="p-4">
            <SectionHeader
              title="正在播放"
              desc={media?.sessions?.length ? `${media.sessions.length} 个会话` : '来自媒体服务器'}
              className="mb-2"
            />
            {!media?.configured ? (
              <div className="rounded-[12px] bg-black/[0.03] px-3 py-3 text-[12px] text-ink-500">
                未连接 Emby / Jellyfin。
                <button onClick={() => navigate('/settings?tab=media')} className="ml-1 font-medium text-[#0a84ff]">
                  去连接
                </button>
              </div>
            ) : media.sessions?.length ? (
              <div className="space-y-2">
                {media.sessions.slice(0, 3).map((s, i) => (
                  <div key={i} className="flex items-center gap-3 rounded-[12px] bg-black/[0.025] px-3 py-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-white text-[#0a84ff] shadow-sm">
                      <Play size={13} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px] font-medium">
                        {s.series ? `${s.series} · ${seasonEpisode(s.season, s.episode)}` : s.title}
                      </div>
                      <div className="truncate text-[11px] text-ink-400">
                        {s.user} · {s.device || s.client} {s.paused ? '· 已暂停' : ''}
                      </div>
                    </div>
                    <div className="w-14 shrink-0">
                      <Progress
                        value={s.duration ? (s.position / s.duration) * 100 : 0}
                        height={3}
                        color="#34c759"
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-[12px] bg-black/[0.025] px-3 py-3 text-[12px] text-ink-400">
                <Users size={13} /> 当前没有正在播放的会话
              </div>
            )}
          </Card>

          <Card className="p-4">
            <SectionHeader title="存储空间" desc="媒体库所在磁盘" className="mb-3" />
            {storage.length === 0 ? (
              <div className="text-[12px] text-ink-400">尚未添加媒体库路径。</div>
            ) : (
              <div className="space-y-3">
                {storage.map((s, i) => {
                  const pct = s.total ? Math.round((s.used / s.total) * 100) : 0;
                  return (
                    <div key={i}>
                      <div className="mb-1 flex items-center justify-between text-[11.5px]">
                        <span className="flex items-center gap-1.5 truncate text-ink-600">
                          <HardDrive size={11} className="text-ink-300" />
                          {s.label || s.path}
                        </span>
                        <span className="mono shrink-0 text-ink-400">
                          {s.reachable === false ? '不可访问' : `${formatBytes(s.free)} 可用`}
                        </span>
                      </div>
                      <Progress value={pct} height={5} color={pct > 88 ? '#ff453a' : pct > 70 ? '#ff9f0a' : '#0a84ff'} />
                      <div className="mt-1 text-[10.5px] text-ink-300">
                        {s.reachable === false ? s.error : `已用 ${formatBytes(s.used)} / ${formatBytes(s.total)}`}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card className="flex items-center gap-3 p-4">
            <div className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-black/[0.04] text-ink-500">
              <Server size={16} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-medium text-ink-800">
                {media?.server?.name || '媒体服务器未连接'}
              </div>
              <div className="mono truncate text-[10.5px] text-ink-400">
                {media?.server ? `${media.type} ${media.server.version}` : 'Emby / Jellyfin'}
              </div>
            </div>
            <Pill color={media?.ok ? '#248a3d' : '#8e8e93'} bg={media?.ok ? 'rgba(52,199,89,.14)' : 'rgba(142,142,147,.12)'} dot>
              {media?.ok ? '在线' : '离线'}
            </Pill>
          </Card>
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value, unit, icon: Icon, tint, hint, loading }) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <span className="text-[11.5px] font-medium text-ink-400">{label}</span>
        <span
          className="flex h-6 w-6 items-center justify-center rounded-[8px]"
          style={{ background: `${tint}14`, color: tint }}
        >
          <Icon size={13} />
        </span>
      </div>
      {loading ? (
        <Skeleton className="mt-2 h-7 w-16" />
      ) : (
        <div className="mt-1.5 flex items-baseline gap-1">
          <span className="text-[26px] font-semibold leading-none tracking-tight tabular-nums">{value}</span>
          {unit ? <span className="text-[11.5px] text-ink-400">{unit}</span> : null}
        </div>
      )}
      <div className="mt-1.5 truncate text-[10.5px] text-ink-300">{hint}</div>
    </Card>
  );
}

function MediaThumb({ task }) {
  const [broken, setBroken] = useState(false);
  const showImg = task.status === 'done' && task.tmdb_id && !broken;
  return (
    <div
      className={cx(
        'flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[10px]',
        'bg-black/[0.04] text-ink-300'
      )}
    >
      {showImg ? (
        <img
          src={`/api/media/poster/${task.tmdb_id}?type=${task.media_type || 'movie'}`}
          alt=""
          className="h-full w-full object-cover"
          onError={() => setBroken(true)}
        />
      ) : task.media_type === 'tv' ? (
        <Tv size={15} />
      ) : (
        <Film size={15} />
      )}
    </div>
  );
}
