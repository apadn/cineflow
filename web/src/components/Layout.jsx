import React from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Activity,
  Clapperboard,
  FolderTree,
  LayoutDashboard,
  ListVideo,
  LogOut,
  Settings2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { cx } from './ui';
import { useLive } from '../lib/store';
import { api } from '../lib/api';

const NAV = [
  { to: '/', label: '概览', icon: LayoutDashboard, end: true },
  { to: '/tasks', label: '任务', icon: ListVideo },
  { to: '/libraries', label: '媒体库', icon: FolderTree },
  { to: '/settings', label: '设置', icon: Settings2 },
  { to: '/system', label: '系统', icon: Activity },
];

async function logout() {
  await api.post('/api/auth/logout').catch(() => {});
  window.location.reload();
}

export default function Layout({ auth }) {
  const { stats, queue, connected, system } = useLive();
  const location = useLocation();
  const active = queue.running.length + queue.waiting.length;

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-[232px] shrink-0 flex-col border-r border-black/[0.05] bg-white/45 px-3.5 py-5 backdrop-blur-xl md:flex">
        <div className="mb-7 flex items-center gap-2.5 px-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-gradient-to-b from-[#3a9bff] to-[#0a84ff] text-white shadow-[0_6px_16px_-8px_rgba(10,132,255,.9)]">
            <Clapperboard size={16} strokeWidth={2.2} />
          </div>
          <div className="leading-tight">
            <div className="text-[14px] font-semibold tracking-tight">CineFlow</div>
            <div className="text-[10.5px] text-ink-400">影视自动刮削</div>
          </div>
        </div>

        <nav className="flex flex-col gap-0.5">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => cx('nav-item', isActive && 'nav-item-active')}
            >
              <item.icon size={15.5} className="text-ink-400" />
              <span>{item.label}</span>
              {item.to === '/tasks' && active > 0 ? (
                <span className="ml-auto rounded-full bg-[#0a84ff] px-1.5 py-[1px] text-[10px] font-semibold text-white">
                  {active}
                </span>
              ) : null}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto space-y-3">
          <div className="rounded-[13px] border border-black/[0.05] bg-white/70 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-medium text-ink-400">处理队列</span>
              <span className="mono text-[10.5px] text-ink-400">
                {queue.running.length}/{queue.concurrency}
              </span>
            </div>
            <div className="flex items-end gap-1.5">
              <span className="text-[20px] font-semibold leading-none tabular-nums">
                {stats?.pending ?? 0}
              </span>
              <span className="pb-0.5 text-[11px] text-ink-400">待处理</span>
              {queue.paused ? (
                <span className="mb-0.5 ml-auto rounded-full bg-[#fff4e5] px-1.5 py-[1px] text-[10px] font-medium text-[#a45b00]">
                  已暂停
                </span>
              ) : null}
            </div>
            <div className="mt-2.5 flex items-center gap-1.5 text-[10.5px] text-ink-400">
              <span
                className={cx('h-1.5 w-1.5 rounded-full', connected ? 'bg-[#34c759] live-dot' : 'bg-[#ff9f0a]')}
              />
              {connected ? '实时连接正常' : '连接中断，重试中'}
            </div>
          </div>

          <div className="space-y-1.5 px-1">
            <StatusLine label="TMDB" ok={system?.tmdbConfigured} />
            <StatusLine label="AI 清洗" ok={system?.aiEnabled} neutral={!system?.aiEnabled} />
            <StatusLine label="代理" ok={system?.proxyEnabled} neutral={!system?.proxyEnabled} />
            <StatusLine label="媒体服务器" ok={system?.mediaServerEnabled} neutral={!system?.mediaServerEnabled} />
          </div>
          <div className="flex items-center justify-between px-1 pt-1">
            <span className="text-[10px] text-ink-300">{system?.version ? `v${system.version}` : ''}</span>
            {auth?.hasPassword && auth?.authEnabled ? (
              <button
                onClick={logout}
                className="flex items-center gap-1 rounded-[7px] px-1.5 py-1 text-[10.5px] text-ink-400 transition-colors hover:bg-black/[0.05] hover:text-[#d70015]"
              >
                <LogOut size={10} />
                退出登录
              </button>
            ) : null}
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <MobileNav current={location.pathname} onLogout={auth?.hasPassword && auth?.authEnabled ? logout : null} />
        <main className="mx-auto w-full max-w-[1220px] px-5 pb-16 pt-7 md:px-8 md:pt-9">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function StatusLine({ label, ok, neutral }) {
  return (
    <div className="flex items-center justify-between text-[11px]">
      <span className="text-ink-400">{label}</span>
      <span className="flex items-center gap-1 text-ink-500">
        {ok ? <Wifi size={11} className="text-[#34c759]" /> : <WifiOff size={11} className={neutral ? 'text-ink-300' : 'text-[#ff9f0a]'} />}
        {ok ? '已配置' : neutral ? '未启用' : '待配置'}
      </span>
    </div>
  );
}

function MobileNav({ current, onLogout }) {
  return (
    <div className="sticky top-0 z-30 flex items-center gap-1 overflow-x-auto border-b border-black/[0.05] bg-white/80 px-3 py-2 backdrop-blur-xl no-scrollbar md:hidden">
      <div className="mr-2 flex h-7 w-7 items-center justify-center rounded-[8px] bg-[#0a84ff] text-white">
        <Clapperboard size={14} />
      </div>
      {NAV.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) =>
            cx(
              'shrink-0 rounded-[9px] px-2.5 py-1.5 text-[12.5px] font-medium',
              isActive ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500'
            )
          }
        >
          {item.label}
        </NavLink>
      ))}
      {onLogout ? (
        <button
          onClick={onLogout}
          aria-label="退出登录"
          className="ml-auto shrink-0 rounded-[9px] p-1.5 text-ink-400 active:bg-black/[0.05]"
        >
          <LogOut size={14} />
        </button>
      ) : null}
    </div>
  );
}
