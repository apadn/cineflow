import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Eraser,
  HardDrive,
  Pause,
  Play,
  RefreshCw,
  ScrollText,
  ServerCog,
  Terminal,
  Wifi,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  Button,
  Card,
  Field,
  Input,
  PageHeader,
  Pill,
  SectionHeader,
  Segmented,
  cx,
  useToast,
} from '../components/ui';
import { useLive } from '../lib/store';
import { formatBytes, formatTime, timeAgo } from '../lib/format';

export default function System() {
  const { system, queue, refresh, logs, setLogs } = useLive();
  const [level, setLevel] = useState('all');
  const [results, setResults] = useState(null);
  const [customUrl, setCustomUrl] = useState('');
  const [testing, setTesting] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const logRef = useRef(null);
  const toast = useToast();

  const loadLogs = async () => {
    try {
      const r = await api.get('/api/system/logs?limit=300');
      setLogs(r.items || []);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  useEffect(() => {
    if (autoScroll && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [logs, autoScroll]);

  const runTest = async () => {
    setTesting(true);
    try {
      const r = await api.post('/api/settings/nettest', { customUrl: customUrl || undefined });
      setResults(r.results || []);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setTesting(false);
    }
  };

  const filtered = logs.filter((l) => (level === 'all' ? true : l.level === level));
  const up = system?.uptime || 0;
  const upText = up > 86400 ? `${Math.floor(up / 86400)} 天 ${Math.floor((up % 86400) / 3600)} 小时` : up > 3600 ? `${Math.floor(up / 3600)} 小时 ${Math.floor((up % 3600) / 60)} 分` : `${Math.floor(up / 60)} 分钟`;

  return (
    <div className="animate-fade-up">
      <PageHeader title="系统" desc="运行状态、连通性与日志。">
        <Button variant="ghost" icon={RefreshCw} onClick={() => { refresh(); loadLogs(); }}>
          刷新
        </Button>
      </PageHeader>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <InfoCard icon={ServerCog} label="版本" value={system?.version ? `v${system.version}` : '—'} sub={system?.node} />
        <InfoCard icon={Activity} label="运行时长" value={upText} sub={`队列 ${queue.running.length} 运行 / ${queue.waiting.length} 等待`} />
        <InfoCard icon={Cpu} label="内存占用" value={formatBytes(system?.memory?.rss || 0)} sub={`堆 ${formatBytes(system?.memory?.heapUsed || 0)}`} />
        <InfoCard
          icon={Wifi}
          label="队列状态"
          value={queue.paused ? '已暂停' : '运行中'}
          sub={`并发 ${queue.concurrency}`}
          tone={queue.paused ? 'warn' : 'ok'}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="p-4">
          <SectionHeader
            title="连通性测试"
            desc="诊断 TMDB 等外网依赖"
            action={
              <Button variant="ghost" icon={Activity} onClick={runTest} loading={testing}>
                测试
              </Button>
            }
          />
          <div className="mb-3 flex gap-2">
            <Input
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="可选：自定义测试地址 https://…"
              className="text-[11.5px]"
            />
          </div>
          {results ? (
            <div className="space-y-1.5">
              {results.map((r) => (
                <div key={r.id} className="flex items-center gap-2.5 rounded-[10px] bg-black/[0.025] px-3 py-2">
                  {r.ok ? (
                    <CheckCircle2 size={13} className="shrink-0 text-[#34c759]" />
                  ) : (
                    <XCircle size={13} className="shrink-0 text-[#ff453a]" />
                  )}
                  <span className="min-w-0 flex-1 truncate text-[12px] text-ink-700">{r.label}</span>
                  {r.proxied ? <Pill color="#5e5ce6" bg="rgba(94,92,230,.1)">代理</Pill> : null}
                  <span className="mono shrink-0 text-[10.5px] text-ink-400">{r.latency}ms</span>
                  <span className={cx('w-36 shrink-0 truncate text-right text-[10.5px]', r.ok ? 'text-ink-400' : 'text-[#d70015]')}>
                    {r.message}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-[11px] bg-black/[0.025] px-3 py-8 text-center text-[11.5px] text-ink-400">
              检查 DNS 解析、TMDB API、图片 CDN、AI 服务与媒体服务器。
            </div>
          )}
        </Card>

        <Card className="p-4">
          <SectionHeader title="队列控制" desc="暂停后新文件不会被处理" />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={queue.paused ? 'primary' : 'ghost'}
              icon={queue.paused ? Play : Pause}
              onClick={async () => {
                await api.post(queue.paused ? '/api/queue/resume' : '/api/queue/pause');
                refresh();
              }}
            >
              {queue.paused ? '恢复队列' : '暂停队列'}
            </Button>
            <Button
              variant="ghost"
              icon={RefreshCw}
              onClick={async () => {
                const r = await api.post('/api/watcher/scan');
                toast.success(`扫描完成，新入队 ${r.queued} 个`);
                refresh();
              }}
            >
              立即扫描
            </Button>
          </div>
          <div className="mt-3 space-y-1.5">
            {queue.running.length === 0 && queue.waiting.length === 0 ? (
              <div className="rounded-[10px] bg-black/[0.025] px-3 py-6 text-center text-[11.5px] text-ink-400">
                队列空闲
              </div>
            ) : (
              <>
                {queue.running.map((id) => (
                  <QueueRow key={id} id={id} label="运行中" tone="running" />
                ))}
                {queue.waiting.slice(0, 8).map((id) => (
                  <QueueRow key={id} id={id} label="等待" tone="waiting" />
                ))}
                {queue.waiting.length > 8 ? (
                  <div className="px-1 text-[10.5px] text-ink-300">…还有 {queue.waiting.length - 8} 个在等待</div>
                ) : null}
              </>
            )}
          </div>
        </Card>
      </div>

      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
          <SectionHeader title="运行日志" desc={`最近 ${filtered.length} 条`} className="mb-0" />
          <div className="flex items-center gap-2">
            <Segmented
              value={level}
              onChange={setLevel}
              options={[
                { value: 'all', label: '全部' },
                { value: 'info', label: '信息' },
                { value: 'warn', label: '警告' },
                { value: 'error', label: '错误' },
              ]}
            />
            <Button variant="quiet" icon={Eraser} onClick={() => setLogs([])}>
              清屏
            </Button>
          </div>
        </div>
        <div
          ref={logRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            setAutoScroll(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
          }}
          className="mt-2 h-[360px] overflow-y-auto bg-[#fbfbfc] px-4 py-3 font-mono text-[10.5px] leading-relaxed"
        >
          {filtered.length === 0 ? (
            <div className="flex h-full items-center justify-center text-ink-300">暂无日志</div>
          ) : (
            filtered.map((l, i) => (
              <div key={i} className="flex gap-2 py-[1px]">
                <span className="shrink-0 text-ink-300">{new Date(l.t).toLocaleTimeString('zh-CN')}</span>
                <span
                  className={cx(
                    'w-9 shrink-0 uppercase',
                    l.level === 'error' ? 'text-[#d70015]' : l.level === 'warn' ? 'text-[#a45b00]' : 'text-ink-400'
                  )}
                >
                  {l.level}
                </span>
                <span className="min-w-0 break-all text-ink-700">{l.msg}</span>
                {l.extra ? <span className="truncate text-ink-300">{typeof l.extra === 'string' ? l.extra : JSON.stringify(l.extra)}</span> : null}
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}

function InfoCard({ icon: Icon, label, value, sub, tone }) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <span className="text-[11.5px] font-medium text-ink-400">{label}</span>
        <span className="text-ink-300">
          <Icon size={13} />
        </span>
      </div>
      <div
        className={cx(
          'mt-1.5 truncate text-[17px] font-semibold tracking-tight',
          tone === 'warn' ? 'text-[#a45b00]' : tone === 'ok' ? 'text-[#248a3d]' : 'text-ink-900'
        )}
      >
        {value}
      </div>
      <div className="mt-0.5 truncate text-[10.5px] text-ink-300">{sub}</div>
    </Card>
  );
}

function QueueRow({ id, label, tone }) {
  return (
    <div className="flex items-center gap-2 rounded-[10px] bg-black/[0.025] px-3 py-2">
      <span
        className={cx(
          'h-1.5 w-1.5 shrink-0 rounded-full',
          tone === 'running' ? 'bg-[#0a84ff] live-dot' : 'bg-ink-300'
        )}
      />
      <span className="text-[11.5px] text-ink-600">任务 #{id}</span>
      <span className="ml-auto text-[10.5px] text-ink-400">{label}</span>
    </div>
  );
}
