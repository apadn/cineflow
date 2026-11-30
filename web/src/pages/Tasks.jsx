import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ChevronDown,
  CircleDot,
  Eraser,
  Film,
  FolderInput,
  ListVideo,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Tv,
  Wand2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatBytes, formatTime, seasonEpisode, timeAgo } from '../lib/format';
import {
  Button,
  Card,
  EmptyState,
  Field,
  IconButton,
  Input,
  Modal,
  PageHeader,
  Pill,
  Progress,
  Segmented,
  Select,
  Skeleton,
  StatusPill,
  cx,
  useToast,
} from '../components/ui';
import { useLive } from '../lib/store';

const FILTERS = [
  { value: 'all', label: '全部' },
  { value: 'active', label: '进行中' },
  { value: 'done', label: '已完成' },
  { value: 'review', label: '待确认' },
  { value: 'failed', label: '失败' },
];

export default function Tasks() {
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(null);
  const [matchTask, setMatchTask] = useState(null);
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  const { lastEvent, stats } = useLive();
  const reqRef = useRef(0);

  const load = useCallback(
    async (nextPage = 1, append = false) => {
      const rid = ++reqRef.current;
      setLoading(true);
      try {
        const q = new URLSearchParams({ status: filter, page: nextPage, pageSize: 20 });
        if (query.trim()) q.set('query', query.trim());
        const data = await api.get(`/api/tasks?${q.toString()}`);
        if (rid !== reqRef.current) return;
        setItems((prev) => (append ? [...prev, ...data.items] : data.items));
        setTotal(data.total);
        setPage(nextPage);
      } catch (err) {
        toast.error(err.message);
      } finally {
        if (rid === reqRef.current) setLoading(false);
      }
    },
    [filter, query, toast]
  );

  useEffect(() => {
    const t = setTimeout(() => load(1, false), 220);
    return () => clearTimeout(t);
  }, [filter, query, load]);

  useEffect(() => {
    const focus = params.get('focus');
    if (focus) {
      setExpanded(Number(focus));
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  useEffect(() => {
    if (!lastEvent) return;
    if (['task', 'tasks:cleared', 'task:deleted'].includes(lastEvent.type)) {
      const t = setTimeout(() => load(page, false), 300);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [lastEvent?.at, lastEvent?.type]);

  const act = async (task, action) => {
    try {
      if (action === 'retry') {
        await api.post(`/api/tasks/${task.id}/retry`);
        toast.success('已重新排队');
      } else if (action === 'cancel') {
        await api.post(`/api/tasks/${task.id}/cancel`);
        toast.info('已取消');
      } else if (action === 'delete') {
        await api.del(`/api/tasks/${task.id}`);
        toast.success('记录已删除');
      }
      load(page, false);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const clearAll = async () => {
    try {
      const r = await api.post('/api/tasks/clear');
      toast.success(`已清理 ${r.removed} 条记录`);
      load(1, false);
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className="animate-fade-up">
      <PageHeader title="任务" desc="每一次识别、匹配、转移的完整记录。">
        <Button variant="ghost" icon={Eraser} onClick={clearAll}>
          清理已完成
        </Button>
        <Button variant="ghost" icon={RefreshCw} onClick={() => load(1, false)} loading={loading}>
          刷新
        </Button>
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented value={filter} onChange={setFilter} options={FILTERS} />
        <div className="relative ml-auto w-full sm:w-64">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索片名或文件名"
            className="pl-8"
          />
        </div>
      </div>

      {stats && (stats.needsReview > 0 || stats.failed > 0) ? (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-[13px] border border-[#ff9f0a]/25 bg-[#fffaf2] px-3.5 py-2.5">
          <AlertTriangle size={14} className="text-[#c93400]" />
          <span className="text-[12px] text-ink-600">
            {stats.needsReview > 0 ? `${stats.needsReview} 个任务匹配度偏低` : ''}
            {stats.needsReview > 0 && stats.failed > 0 ? '，' : ''}
            {stats.failed > 0 ? `${stats.failed} 个任务失败` : ''}
            ，可在下方手动指定 TMDB 结果。
          </span>
        </div>
      ) : null}

      <Card className="overflow-hidden">
        {loading && items.length === 0 ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={ListVideo}
            title="没有符合条件的任务"
            desc="视频出现在监控目录后会自动创建任务。也可以到「媒体库」里手动扫描。"
          />
        ) : (
          <div className="divide-y divide-black/[0.05]">
            {items.map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                open={expanded === t.id}
                onToggle={() => setExpanded(expanded === t.id ? null : t.id)}
                onAction={act}
                onMatch={() => setMatchTask(t)}
              />
            ))}
          </div>
        )}
      </Card>

      {items.length < total ? (
        <div className="mt-4 flex justify-center">
          <Button variant="ghost" onClick={() => load(page + 1, true)} loading={loading}>
            加载更多（{items.length}/{total}）
          </Button>
        </div>
      ) : null}

      <MatchModal
        task={matchTask}
        onClose={() => setMatchTask(null)}
        onDone={() => {
          setMatchTask(null);
          load(page, false);
        }}
      />
    </div>
  );
}

function TaskRow({ task: t, open, onToggle, onAction, onMatch }) {
  const [imgError, setImgError] = useState(false);
  const hasPoster = t.status === 'done' && t.tmdb_id && !imgError;
  const active = t.status === 'running';

  return (
    <div className={cx('row-hover', open && 'bg-black/[0.015]')}>
      <div className="flex cursor-pointer items-center gap-3 px-4 py-3" onClick={onToggle}>
        <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-black/[0.045] text-ink-300">
          {hasPoster ? (
            <img
              src={`/api/media/poster/${t.tmdb_id}?type=${t.media_type || 'movie'}`}
              alt=""
              className="h-full w-full object-cover"
              onError={() => setImgError(true)}
            />
          ) : t.media_type === 'tv' ? (
            <Tv size={15} />
          ) : (
            <Film size={15} />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[13px] font-medium text-ink-900">
              {t.title || t.source_name}
            </span>
            {t.year ? <span className="shrink-0 text-[11px] text-ink-400">{t.year}</span> : null}
            {t.ai_used ? (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-[5px] bg-[#f0edff] px-1 py-[1px] text-[9.5px] font-medium text-[#5e5ce6]">
                <Sparkles size={8} /> AI
              </span>
            ) : null}
            {t.confidence != null && t.status === 'done' ? (
              <span className="shrink-0 text-[10px] text-ink-300">{Math.round(t.confidence * 100)}%</span>
            ) : null}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11.5px] text-ink-400">
            <span className="truncate font-mono text-[10.5px]">{t.source_name}</span>
          </div>
          {active ? (
            <div className="mt-1.5 flex items-center gap-2">
              <Progress value={t.progress || 0} height={3} className="max-w-[220px]" />
              <span className="mono shrink-0 text-[10px] text-ink-400">{t.message}</span>
            </div>
          ) : null}
        </div>

        <div className="hidden shrink-0 flex-col items-end gap-1 sm:flex">
          <StatusPill status={t.status} />
          <span className="text-[10.5px] text-ink-300">{timeAgo(t.updated_at)}</span>
        </div>
        <ChevronDown
          size={15}
          className={cx('shrink-0 text-ink-300 transition-transform duration-200', open && 'rotate-180')}
        />
      </div>

      {open ? (
        <div className="animate-fade-up border-t border-black/[0.04] bg-white/60 px-4 py-4">
          <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
            <div>
              <div className="mb-2 text-[11px] font-medium uppercase tracking-wide text-ink-300">处理过程</div>
              <div className="space-y-1.5">
                {(t.steps || []).map((s, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <CircleDot
                      size={11}
                      className={cx(
                        'mt-[3px] shrink-0',
                        s.level === 'error'
                          ? 'text-[#ff453a]'
                          : s.level === 'warn'
                          ? 'text-[#ff9f0a]'
                          : s.level === 'success'
                          ? 'text-[#34c759]'
                          : 'text-ink-300'
                      )}
                    />
                    <div className="min-w-0">
                      <span className="text-[12px] leading-snug text-ink-600">{s.msg}</span>
                      <span className="ml-1.5 mono text-[10px] text-ink-300">
                        {new Date(s.t).toLocaleTimeString('zh-CN')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2.5">
              <MetaRow label="媒体类型" value={t.media_type === 'tv' ? '剧集' : t.media_type === 'movie' ? '电影' : '待识别'} />
              {t.media_type === 'tv' ? (
                <MetaRow label="集数" value={seasonEpisode(t.season, t.episode) || '—'} />
              ) : null}
              <MetaRow label="文件大小" value={formatBytes(t.file_size)} />
              <MetaRow label="TMDB ID" value={t.tmdb_id || '—'} mono />
              <MetaRow label="创建时间" value={formatTime(t.created_at)} />
              {t.dest_path ? (
                <div>
                  <div className="mb-1 text-[11px] text-ink-300">输出路径</div>
                  <div className="break-all rounded-[9px] bg-black/[0.035] px-2.5 py-2 mono text-[10.5px] leading-relaxed text-ink-600">
                    {t.dest_path}
                  </div>
                </div>
              ) : null}
              {t.status === 'failed' || t.status === 'review' ? (
                <div className="rounded-[9px] bg-[#fff4f3] px-2.5 py-2 text-[11.5px] leading-relaxed text-[#a5201b]">
                  {t.message}
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" icon={Wand2} variant="ghost" onClick={onMatch}>
                  手动匹配
                </Button>
                {['failed', 'review', 'skipped', 'done'].includes(t.status) ? (
                  <Button size="sm" icon={RotateCcw} variant="ghost" onClick={() => onAction(t, 'retry')}>
                    重试
                  </Button>
                ) : null}
                {['pending', 'running', 'review'].includes(t.status) ? (
                  <Button size="sm" icon={X} variant="quiet" onClick={() => onAction(t, 'cancel')}>
                    取消
                  </Button>
                ) : null}
                <Button size="sm" icon={Trash2} variant="quiet" onClick={() => onAction(t, 'delete')}>
                  删除记录
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function MetaRow({ label, value, mono }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-[11px] text-ink-300">{label}</span>
      <span className={cx('text-[11.5px] text-ink-600', mono && 'mono')}>{value}</span>
    </div>
  );
}

function MatchModal({ task, onClose, onDone }) {
  const [query, setQuery] = useState('');
  const [type, setType] = useState('movie');
  const [season, setSeason] = useState('');
  const [episode, setEpisode] = useState('');
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false);
  const [resolving, setResolving] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (task) {
      // 用原始文件名而不是已刮出的标题：解析器能保住续集编号（Running Out of Time 2）
      setQuery(task.source_name || task.title || '');
      setType(task.media_type || 'movie');
      setSeason(task.season ?? '');
      setEpisode(task.episode ?? '');
      setResults(null);
    }
  }, [task]);

  const searchTmdb = async () => {
    if (!query.trim()) return;
    setBusy(true);
    try {
      const data = await api.post('/api/tasks/identify', { fileName: query, mediaType: type, useAi: false });
      setResults(data);
      if (!data.candidates?.length) toast.info('没有找到候选，试试只输入片名');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const choose = async (c) => {
    setResolving(true);
    try {
      await api.post(`/api/tasks/${task.id}/resolve`, {
        tmdbId: c.tmdbId,
        mediaType: c.mediaType || type,
        season: type === 'tv' ? season : undefined,
        episode: type === 'tv' ? episode : undefined,
      });
      toast.success(`已指定《${c.title}》，正在重新处理`);
      onDone();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setResolving(false);
    }
  };

  return (
    <Modal
      open={Boolean(task)}
      onClose={onClose}
      title="手动匹配"
      desc={task?.source_name}
      width="max-w-2xl"
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            关闭
          </Button>
          <Button variant="primary" icon={Search} onClick={searchTmdb} loading={busy}>
            搜索 TMDB
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-3">
        <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
          <Field label="片名 / 文件名">
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="片名，或完整文件名" />
          </Field>
          <Field label="类型">
            <Select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="movie">电影</option>
              <option value="tv">剧集</option>
            </Select>
          </Field>
        </div>

        {type === 'tv' ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="季">
              <Input value={season} onChange={(e) => setSeason(e.target.value)} placeholder="1" />
            </Field>
            <Field label="集">
              <Input value={episode} onChange={(e) => setEpisode(e.target.value)} placeholder="1" />
            </Field>
          </div>
        ) : null}

        {results ? (
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[12px] font-medium text-ink-500">选择正确的结果</span>
              {results.guess ? (
                <span className="mono text-[10.5px] text-ink-400">
                  解析：{results.media?.title} {results.media?.year || ''}{' '}
                  {results.media?.mediaType === 'tv' ? seasonEpisode(results.media.season, results.media.episode) : ''}
                </span>
              ) : null}
            </div>
            {results.candidates?.length ? (
              <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                {results.candidates.map((c) => (
                  <button
                    key={`${c.mediaType}-${c.tmdbId}`}
                    onClick={() => choose(c)}
                    disabled={resolving}
                    className="flex w-full items-center gap-3 rounded-[11px] border border-black/[0.05] bg-white px-3 py-2 text-left transition-all hover:border-[#0a84ff]/40 hover:bg-[#f7fbff]"
                  >
                    {c.posterPath ? (
                      <img
                        src={`/api/media/poster/${c.tmdbId}?type=${c.mediaType || type}`}
                        alt=""
                        className="h-12 w-8 shrink-0 rounded-[5px] object-cover"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                    ) : (
                      <div className="h-12 w-8 shrink-0 rounded-[5px] bg-black/[0.06]" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px] font-medium">
                        {c.titleZh || c.displayTitle || c.title}
                        {c.year ? <span className="ml-1 text-[11px] font-normal text-ink-400">({c.year})</span> : null}
                      </div>
                      <div className="truncate text-[11px] text-ink-400">
                        {c.titleZh && c.title && c.title !== c.titleZh ? `${c.title} · ` : ''}
                        {c.originalTitle && c.originalTitle !== c.title ? `${c.originalTitle} · ` : ''}
                        {c.mediaType === 'tv' ? '剧集' : '电影'} · TMDB {c.tmdbId}
                      </div>
                    </div>
                    <Pill color="#0a6bd6" bg="rgba(10,132,255,.1)">
                      {Math.round((c.score || 0) * 100)}%
                    </Pill>
                  </button>
                ))}
              </div>
            ) : (
              <div className="rounded-[11px] bg-black/[0.03] px-3 py-3 text-[12px] text-ink-400">
                没有搜索结果，换个关键词试试。
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-[11px] bg-black/[0.03] px-3 py-3 text-[11.5px] leading-relaxed text-ink-400">
            修改片名后点击「搜索 TMDB」，从候选里挑一个，系统会用你选的结果重新生成 TMM 命名并转移文件。
          </div>
        )}
      </div>
    </Modal>
  );
}
