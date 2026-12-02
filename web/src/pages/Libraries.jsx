import React, { useEffect, useState } from 'react';
import {
  Copy,
  Download,
  Film,
  FolderPlus,
  FolderSearch,
  HardDrive,
  Link2,
  MoveRight,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  Tv,
  Waves,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  Button,
  Card,
  Field,
  IconButton,
  Input,
  Modal,
  PageHeader,
  Pill,
  Progress,
  SectionHeader,
  Select,
  Skeleton,
  SwitchRow,
  Toggle,
  cx,
  useToast,
} from '../components/ui';
import PathPicker from '../components/PathPicker';
import { useLive } from '../lib/store';
import { formatBytes } from '../lib/format';

const MAJOR_TYPES = [
  { value: 'movie', label: '电影', icon: Film, tone: 'bg-[#eaf3ff] text-[#0a84ff]' },
  { value: 'tv', label: '剧集', icon: Tv, tone: 'bg-[#eafaf0] text-[#248a3d]' },
  { value: 'anime', label: '动漫', icon: Tv, tone: 'bg-[#fff2e8] text-[#c2410c]' },
  { value: 'music', label: '音乐', icon: Waves, tone: 'bg-[#f2edff] text-[#7c3aed]' },
  { value: 'other', label: '其他', icon: HardDrive, tone: 'bg-black/[0.05] text-ink-500' },
];

const majorOf = (mediaType) => MAJOR_TYPES.find((m) => m.value === mediaType) || MAJOR_TYPES[0];

const TRANSFER_MODES = [
  { value: 'move', label: '移动', icon: MoveRight, desc: '源文件移入媒体库，下载目录不保留' },
  { value: 'hardlink', label: '硬链接', icon: Link2, desc: '同一磁盘内零占用，可继续做种' },
  { value: 'copy', label: '复制', icon: Copy, desc: '保留源文件，占用双倍空间' },
  { value: 'symlink', label: '软链接', icon: Waves, desc: '仅创建链接，适合跨盘整理' },
];

export default function Libraries() {
  const [settings, setSettings] = useState(null);
  const [storage, setStorage] = useState([]);
  const [watchModal, setWatchModal] = useState(false);
  const [libModal, setLibModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const toast = useToast();
  const { watcher, queue, refresh } = useLive();

  const load = async () => {
    const [s, m] = await Promise.all([
      api.get('/api/settings'),
      api.get('/api/media/stats').catch(() => null),
    ]);
    setSettings(s);
    setStorage(m?.storage || []);
  };

  useEffect(() => {
    load();
  }, []);

  const save = async (patch, okMsg = '已保存') => {
    setSaving(true);
    try {
      const r = await api.put('/api/settings', patch);
      setSettings(r.settings);
      if (okMsg) toast.success(okMsg);
      refresh();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const updateWatch = (items, msg) => save({ paths: { watch: items } }, msg);
  const updateLibs = (items, msg) => save({ paths: { libraries: items } }, msg);
  const updateTransfer = (patch, msg) => save({ transfer: patch }, msg);

  const scan = async () => {
    setScanning(true);
    try {
      const r = await api.post('/api/watcher/scan');
      toast.success(`扫描完成，新入队 ${r.queued} 个`, `共 ${r.found} 个视频文件`);
      refresh();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setScanning(false);
    }
  };

  if (!settings) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  const watch = settings.paths.watch || [];
  const libs = settings.paths.libraries || [];
  const transfer = settings.transfer;

  return (
    <div className="animate-fade-up">
      <PageHeader title="媒体库" desc="监控下载目录，自动把文件整理进 TMM 标准结构的媒体库。">
        <Button variant="ghost" icon={FolderSearch} onClick={scan} loading={scanning}>
          立即扫描
        </Button>
        <Button
          variant="ghost"
          icon={queue.paused ? Play : Pause}
          onClick={async () => {
            await api.post(queue.paused ? '/api/queue/resume' : '/api/queue/pause');
            refresh();
            toast.info(queue.paused ? '队列已恢复' : '队列已暂停');
          }}
        >
          {queue.paused ? '恢复队列' : '暂停队列'}
        </Button>
        <Button
          variant="ghost"
          icon={RefreshCw}
          onClick={async () => {
            await api.post('/api/watcher/restart');
            toast.success('监控已重启');
            refresh();
          }}
        >
          重启监控
        </Button>
      </PageHeader>

      <Card className="mb-4 overflow-hidden">
        <div className="flex items-center justify-between px-4 pt-4">
          <SectionHeader
            title="监控目录"
            desc={
              watcher.running
                ? `${watcher.dirs?.length || 0} 个目录正在监控中`
                : '监控未启动，配置后点「重启监控」'
            }
            className="mb-0"
          />
          <Button variant="ghost" icon={Plus} onClick={() => setWatchModal(true)}>
            添加目录
          </Button>
        </div>
        <div className="mt-2 divide-y divide-black/[0.05]">
          {watch.length === 0 ? (
            <div className="px-4 py-8 text-center text-[12px] text-ink-400">
              还没有监控目录。添加下载目录后，一旦有新文件就会自动开始刮削。
            </div>
          ) : (
            watch.map((w) => (
              <div key={w.id} className="row-hover flex items-center gap-3 px-4 py-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-black/[0.04] text-ink-400">
                  <HardDrive size={15} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="mono truncate text-[12px] text-ink-800">{w.path}</div>
                  <div className="mt-0.5 flex items-center gap-2 text-[10.5px] text-ink-400">
                    <Pill color="#55555e" bg="rgba(16,17,20,.05)">
                      {w.mediaType === 'movie' ? '电影' : w.mediaType === 'tv' ? '剧集' : '自动识别'}
                    </Pill>
                    {w.recursive !== false ? <span>递归子目录</span> : <span>仅当前目录</span>}
                  </div>
                </div>
                <Toggle
                  checked={w.enabled !== false}
                  onChange={(v) =>
                    updateWatch(
                      watch.map((x) => (x.id === w.id ? { ...x, enabled: v } : x)),
                      v ? '已启用' : '已停用'
                    )
                  }
                />
                <IconButton
                  icon={Trash2}
                  label="删除"
                  onClick={() => updateWatch(watch.filter((x) => x.id !== w.id), '已删除监控目录')}
                />
              </div>
            ))
          )}
        </div>
      </Card>

      <Card className="mb-4 overflow-hidden">
        <div className="flex items-center justify-between px-4 pt-4">
          <SectionHeader
            title="媒体库目标"
            desc="按大类落库，库内再按分类建子目录"
            className="mb-0"
          />
          <Button variant="ghost" icon={FolderPlus} onClick={() => setLibModal(true)}>
            添加媒体库
          </Button>
        </div>
        <div className="mt-2 divide-y divide-black/[0.05]">
          {libs.length === 0 ? (
            <div className="px-4 py-8 text-center text-[12px] text-ink-400">
              至少添加一个电影库和一个剧集库，刮削完成才有地方可去。
            </div>
          ) : (
            libs.map((l) => {
              const usage = storage.find((s) => s.path === l.path);
              const pct = usage?.total ? Math.round((usage.used / usage.total) * 100) : 0;
              return (
                <div key={l.id} className="row-hover flex items-center gap-3 px-4 py-3">
                  <div
                    className={cx(
                      'flex h-9 w-9 items-center justify-center rounded-[10px]',
                      majorOf(l.mediaType).tone
                    )}
                  >
                    {React.createElement(majorOf(l.mediaType).icon, { size: 15 })}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[12.5px] font-medium text-ink-900">{l.name}</span>
                      {l.isDefault ? (
                        <Pill color="#a45b00" bg="rgba(255,159,10,.14)">
                          默认
                        </Pill>
                      ) : null}
                    </div>
                    <div className="mono truncate text-[10.5px] text-ink-400">{l.path}</div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                      <span className="text-[10.5px] text-ink-400">大类</span>
                      <select
                        value={l.mediaType || 'movie'}
                        onChange={(e) =>
                          updateLibs(
                            libs.map((x) =>
                              x.id === l.id ? { ...x, mediaType: e.target.value } : x
                            ),
                            '已更新大类'
                          )
                        }
                        className="cursor-pointer rounded-[7px] bg-black/[0.05] px-1.5 py-1 text-[10.5px] text-ink-700 outline-none"
                      >
                        {MAJOR_TYPES.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                      <span className="ml-1 text-[10.5px] text-ink-400">分类子目录</span>
                      <Toggle
                        checked={l.subfolders !== false}
                        label="分类子目录"
                        onChange={(v) =>
                          updateLibs(
                            libs.map((x) => (x.id === l.id ? { ...x, subfolders: v } : x)),
                            v ? '已在库内按分类建子目录' : '已关闭分类子目录'
                          )
                        }
                      />
                    </div>
                    {usage?.total ? (
                      <div className="mt-1.5 flex items-center gap-2">
                        <Progress
                          value={pct}
                          height={3}
                          className="max-w-[180px]"
                          color={pct > 88 ? '#ff453a' : pct > 70 ? '#ff9f0a' : '#34c759'}
                        />
                        <span className="shrink-0 text-[10px] text-ink-300">
                          {formatBytes(usage.free)} 可用 / {formatBytes(usage.total)}
                        </span>
                      </div>
                    ) : null}
                  </div>
                  <IconButton
                    icon={Star}
                    label="设为默认"
                    className={l.isDefault ? 'text-[#ff9f0a]' : ''}
                    onClick={() => {
                      const next = libs.map((x) =>
                        x.mediaType === l.mediaType ? { ...x, isDefault: x.id === l.id } : x
                      );
                      updateLibs(next, '已设置默认媒体库');
                    }}
                  />
                  <IconButton
                    icon={Trash2}
                    label="删除"
                    onClick={() => updateLibs(libs.filter((x) => x.id !== l.id), '已删除媒体库')}
                  />
                </div>
              );
            })
          )}
        </div>
      </Card>

      <Card className="p-4">
        <SectionHeader title="转移策略" desc="刮削完成后如何把文件放进媒体库" />
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {TRANSFER_MODES.map((m) => (
            <button
              key={m.value}
              onClick={() => updateTransfer({ mode: m.value }, `已切换为${m.label}`)}
              className={cx(
                'flex flex-col items-start gap-1.5 rounded-[13px] border p-3 text-left transition-all duration-150',
                transfer.mode === m.value
                  ? 'border-[#0a84ff]/40 bg-[#f7fbff] shadow-[0_0_0_3px_rgba(10,132,255,.09)]'
                  : 'border-black/[0.06] bg-white hover:border-black/[0.12]'
              )}
            >
              <div className="flex items-center gap-2">
                <m.icon size={14} className={transfer.mode === m.value ? 'text-[#0a84ff]' : 'text-ink-400'} />
                <span className="text-[12.5px] font-medium">{m.label}</span>
                {transfer.mode === m.value ? (
                  <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#0a84ff]" />
                ) : null}
              </div>
              <span className="text-[10.5px] leading-snug text-ink-400">{m.desc}</span>
            </button>
          ))}
        </div>

        <div className="mt-4 grid gap-x-8 sm:grid-cols-2">
          <Field label="目标已存在时">
            <Select value={transfer.conflict} onChange={(e) => updateTransfer({ conflict: e.target.value })}>
              <option value="rename">自动改名（推荐）</option>
              <option value="skip">跳过</option>
              <option value="overwrite">覆盖</option>
            </Select>
          </Field>
          <div className="divide-y divide-black/[0.05]">
            <SwitchRow
              title="写入 NFO 元数据"
              desc="Kodi / Emby / Jellyfin 通用格式"
              checked={transfer.writeNfo !== false}
              onChange={(v) => updateTransfer({ writeNfo: v })}
            />
            <SwitchRow
              title="下载海报与背景图"
              desc="poster / fanart / logo / thumb"
              checked={transfer.downloadImages !== false}
              onChange={(v) => updateTransfer({ downloadImages: v })}
            />
          </div>
        </div>
        <div className="mt-1 grid gap-x-8 sm:grid-cols-2">
          <SwitchRow
            title="同步外挂字幕"
            desc="与视频同名的 .srt / .ass 一并转移"
            checked={transfer.keepSidecarSubs !== false}
            onChange={(v) => updateTransfer({ keepSidecarSubs: v })}
          />
          <SwitchRow
            title="清理空目录"
            desc="转移后删除下载目录里的空文件夹"
            checked={transfer.removeEmptyDirs !== false}
            onChange={(v) => updateTransfer({ removeEmptyDirs: v })}
          />
        </div>
      </Card>

      <AddWatchModal
        open={watchModal}
        onClose={() => setWatchModal(false)}
        onAdd={(item) => {
          updateWatch([...watch, item], '监控目录已添加');
          setWatchModal(false);
        }}
        saving={saving}
      />
      <AddLibraryModal
        open={libModal}
        onClose={() => setLibModal(false)}
        onAdd={(item) => {
          updateLibs([...libs, item], '媒体库已添加');
          setLibModal(false);
        }}
      />
    </div>
  );
}

function AddWatchModal({ open, onClose, onAdd, saving }) {
  const [path, setPath] = useState('');
  const [mediaType, setMediaType] = useState('auto');
  const [recursive, setRecursive] = useState(true);
  const [picker, setPicker] = useState(false);

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="添加监控目录"
        desc="视频文件出现后自动进入刮削队列"
        footer={
          <>
            <Button variant="quiet" onClick={onClose}>
              取消
            </Button>
            <Button
              variant="primary"
              loading={saving}
              disabled={!path}
              onClick={() =>
                onAdd({
                  id: Math.random().toString(36).slice(2, 10),
                  path: path.replace(/[\\/]+$/, ''),
                  mediaType,
                  recursive,
                  enabled: true,
                })
              }
            >
              添加
            </Button>
          </>
        }
      >
        <div className="space-y-3.5 pb-3">
          <Field label="目录路径" hint="容器内路径，例如 /downloads 或 /volume1/downloads">
            <div className="flex gap-2">
              <Input value={path} onChange={(e) => setPath(e.target.value)} placeholder="/downloads" className="font-mono text-[11.5px]" />
              <Button variant="ghost" onClick={() => setPicker(true)}>
                浏览
              </Button>
            </div>
          </Field>
          <Field label="内容类型">
            <Select value={mediaType} onChange={(e) => setMediaType(e.target.value)}>
              <option value="auto">自动识别</option>
              <option value="movie">电影</option>
              <option value="tv">剧集</option>
            </Select>
          </Field>
          <div className="flex items-center justify-between rounded-[11px] bg-black/[0.025] px-3 py-2.5">
            <div>
              <div className="text-[12.5px] font-medium text-ink-800">包含子目录</div>
              <div className="text-[10.5px] text-ink-400">下载工具按文件夹存放时开启</div>
            </div>
            <Toggle checked={recursive} onChange={setRecursive} />
          </div>
        </div>
      </Modal>
      <PathPicker open={picker} onClose={() => setPicker(false)} onPick={setPath} initial={path} />
    </>
  );
}

function AddLibraryModal({ open, onClose, onAdd }) {
  const [name, setName] = useState('');
  const [path, setPath] = useState('');
  const [mediaType, setMediaType] = useState('movie');
  const [subfolders, setSubfolders] = useState(true);
  const [picker, setPicker] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setPath('');
      setMediaType('movie');
      setSubfolders(true);
    }
  }, [open]);

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="添加媒体库"
        desc="刮削完成后的落盘位置"
        footer={
          <>
            <Button variant="quiet" onClick={onClose}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={!name || !path}
              onClick={() =>
                onAdd({
                  id: Math.random().toString(36).slice(2, 10),
                  name,
                  path: path.replace(/[\\/]+$/, ''),
                  mediaType,
                  subfolders,
                  enabled: true,
                })
              }
            >
              添加
            </Button>
          </>
        }
      >
        <div className="space-y-3.5 pb-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="名称">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="电影库" />
            </Field>
            <Field label="大类">
              <Select value={mediaType} onChange={(e) => setMediaType(e.target.value)}>
                {MAJOR_TYPES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <SwitchRow
            title="库内按分类建子目录"
            desc="电影库下分 华语电影 / 外语电影 / 动画电影 / 日韩电影 / 纪录片，剧集库下分 国产剧 / 欧美剧 / 日韩剧 / 综艺"
            checked={subfolders}
            onChange={setSubfolders}
          />
          <Field label="目录路径" hint="例如 /media/movies，需要已挂载到容器内">
            <div className="flex gap-2">
              <Input value={path} onChange={(e) => setPath(e.target.value)} placeholder="/media/movies" className="font-mono text-[11.5px]" />
              <Button variant="ghost" onClick={() => setPicker(true)}>
                浏览
              </Button>
            </div>
          </Field>
        </div>
      </Modal>
      <PathPicker open={picker} onClose={() => setPicker(false)} onPick={setPath} initial={path} />
    </>
  );
}
