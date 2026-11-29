import React, { useEffect, useState } from 'react';
import { ArrowUp, Check, CornerLeftUp, Folder, HardDrive, Loader2 } from 'lucide-react';
import { api } from '../lib/api';
import { Button, Input, Modal, cx } from './ui';
import { formatBytes } from '../lib/format';

export default function PathPicker({ open, onClose, onPick, initial = '' }) {
  const [path, setPath] = useState(initial || '');
  const [data, setData] = useState(null);
  const [manual, setManual] = useState(initial || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const browse = async (target) => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get(`/api/fs/list${target ? `?path=${encodeURIComponent(target)}` : ''}`);
      setData(res);
      setPath(res.path);
      setManual(res.path);
    } catch (err) {
      setError(err.message);
      if (err.data?.roots) setData((d) => ({ ...(d || {}), roots: err.data.roots }));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) browse(initial || '');
  }, [open]);

  const confirm = () => {
    const p = manual.trim();
    if (!p) return;
    onPick(p.replace(/[\\/]+$/, '') || p);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="选择目录"
      desc="浏览容器内可见的路径，也可直接输入"
      width="max-w-xl"
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" icon={Check} onClick={confirm}>
            使用此目录
          </Button>
        </>
      }
    >
      <div className="space-y-3 pb-3">
        <div className="flex gap-2">
          <Input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="/downloads" className="font-mono text-[11.5px]" />
          <Button variant="ghost" onClick={() => browse(manual)} loading={loading}>
            打开
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(data?.roots || []).map((r) => (
            <button
              key={r}
              onClick={() => browse(r)}
              className="flex items-center gap-1 rounded-[7px] bg-black/[0.05] px-2 py-1 text-[11px] text-ink-600 hover:bg-black/[0.08]"
            >
              <HardDrive size={10} /> {r}
            </button>
          ))}
        </div>

        <div className="overflow-hidden rounded-[12px] border border-black/[0.06]">
          <div className="flex items-center gap-2 border-b border-black/[0.05] bg-black/[0.02] px-2.5 py-1.5">
            <button
              onClick={() => data?.parent && browse(data.parent)}
              disabled={!data?.parent}
              className="flex h-6 w-6 items-center justify-center rounded-[6px] text-ink-500 hover:bg-black/[0.06] disabled:opacity-30"
            >
              <CornerLeftUp size={13} />
            </button>
            <span className="mono truncate text-[10.5px] text-ink-500">{path || '—'}</span>
            {data?.free != null ? (
              <span className="ml-auto shrink-0 text-[10px] text-ink-300">
                {formatBytes(data.free)} 可用
              </span>
            ) : null}
          </div>
          <div className="max-h-64 overflow-y-auto p-1.5">
            {loading ? (
              <div className="flex items-center justify-center py-8 text-ink-400">
                <Loader2 size={16} className="animate-spin" />
              </div>
            ) : error ? (
              <div className="px-2 py-6 text-center text-[11.5px] text-[#d70015]">{error}</div>
            ) : data?.dirs?.length ? (
              data.dirs.map((d) => (
                <button
                  key={d.path}
                  onClick={() => browse(d.path)}
                  className="flex w-full items-center gap-2 rounded-[7px] px-2 py-1.5 text-left text-[12px] text-ink-700 hover:bg-black/[0.04]"
                >
                  <Folder size={13} className="shrink-0 text-[#0a84ff]" />
                  <span className="truncate">{d.name}</span>
                </button>
              ))
            ) : (
              <div className="px-2 py-6 text-center text-[11.5px] text-ink-400">该目录下没有子文件夹</div>
            )}
          </div>
        </div>

        {data?.videos?.length ? (
          <div className="text-[10.5px] leading-relaxed text-ink-400">
            此目录下有 {data.videos.length} 个视频文件（仅展示，用于确认路径是否正确）
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
