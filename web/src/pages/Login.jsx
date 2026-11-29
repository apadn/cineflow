import React, { useState } from 'react';
import { Clapperboard, Loader2, LockKeyhole } from 'lucide-react';
import { api } from '../lib/api';
import { Button, Field, Input } from '../components/ui';

export default function Login({ onSuccess }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post('/api/auth/login', { username, password });
      onSuccess?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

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
            <Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
          </Field>
          <Field label="密码">
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              placeholder="••••••••"
            />
          </Field>
          {error ? <div className="text-[11.5px] text-[#d70015]">{error}</div> : null}
          <Button variant="primary" type="submit" className="w-full" loading={busy}>
            登录
          </Button>
        </form>

        <div className="mt-4 flex items-center justify-center gap-1.5 text-[10.5px] text-ink-300">
          <LockKeyhole size={10} />
          已在设置中开启访问保护
        </div>
      </div>
    </div>
  );
}
