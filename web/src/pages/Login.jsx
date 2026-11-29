import React, { useEffect, useState } from 'react';
import { Clapperboard, LockKeyhole, ShieldAlert } from 'lucide-react';
import { api } from '../lib/api';
import { Button, Field, Input } from '../components/ui';

export default function Login({ onSuccess }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [remaining, setRemaining] = useState(null);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [countdown, setCountdown] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!lockedUntil) {
      setCountdown(0);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
      setCountdown(left);
      if (left === 0) setLockedUntil(0);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [lockedUntil]);

  const locked = countdown > 0;

  const submit = async (e) => {
    e.preventDefault();
    if (locked) return;
    setBusy(true);
    setError('');
    try {
      await api.post('/api/auth/login', { username, password });
      setRemaining(null);
      onSuccess?.();
    } catch (err) {
      setError(err.message);
      const data = err.data || {};
      if (err.status === 429 && data.retryAfter) {
        setLockedUntil(Date.now() + data.retryAfter * 1000);
        setRemaining(0);
      } else if (typeof data.remaining === 'number') {
        setRemaining(data.remaining);
      } else {
        setRemaining(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const hint = locked
    ? `尝试次数过多，请 ${Math.floor(countdown / 60)}:${String(countdown % 60).padStart(2, '0')} 后重试`
    : remaining !== null && remaining <= 3
      ? `还可尝试 ${remaining} 次，超限将临时锁定`
      : '';

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-[340px] animate-fade-up">
        <div className="mb-7 flex flex-col items-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-[15px] bg-gradient-to-b from-[#3a9bff] to-[#0a84ff] text-white shadow-[0_10px_30px_-12px_rgba(10,132,255,.9)]">
            <Clapperboard size={22} strokeWidth={2.2} />
          </div>
          <h1 className="text-[20px] font-semibold tracking-tight">CineFlow</h1>
          <p className="mt-0.5 text-[12px] text-ink-400">影视自动刮削</p>
        </div>

        <form onSubmit={submit} className="card space-y-3.5 p-5">
          <Field label="用户名">
            <Input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              disabled={locked}
            />
          </Field>
          <Field label="密码">
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              placeholder="••••••••"
              autoFocus
              disabled={locked}
            />
          </Field>

          {error ? <div className="text-[11.5px] text-[#d70015]">{error}</div> : null}
          {hint ? (
            <div className="flex items-start gap-1.5 text-[11px] leading-relaxed text-[#b25000]">
              <ShieldAlert size={12} className="mt-[1px] shrink-0" />
              {hint}
            </div>
          ) : null}

          <Button variant="primary" type="submit" className="w-full" loading={busy} disabled={locked}>
            {locked ? '已临时锁定' : '登录'}
          </Button>
        </form>

        <div className="mt-4 flex items-center justify-center gap-1.5 text-[10.5px] text-ink-300">
          <LockKeyhole size={10} />
          会话仅存于 HttpOnly Cookie，无法被脚本读取
        </div>
      </div>
    </div>
  );
}
