import React, { useMemo, useState } from 'react';
import { Check, Clapperboard, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { Button, Field, Input } from '../components/ui';

const RULES = [
  { key: 'len', label: '至少 8 位', test: (v) => v.length >= 8 },
  { key: 'alpha', label: '含字母或符号', test: (v) => /[A-Za-z]|[^\d]/.test(v) },
  { key: 'num', label: '含数字', test: (v) => /\d/.test(v) },
];

export default function Setup({ onSuccess }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const passed = useMemo(() => RULES.filter((r) => r.test(password)).length, [password]);
  const strength = useMemo(() => {
    if (!password) return 0;
    let s = passed;
    if (password.length >= 12) s += 1;
    if (/[^\w]/.test(password)) s += 1;
    return Math.min(4, s);
  }, [password, passed]);

  const mismatch = confirm.length > 0 && confirm !== password;
  const ready = username.trim().length >= 3 && passed === RULES.length && confirm === password && password.length > 0;

  const submit = async (e) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError('');
    try {
      await api.post('/api/auth/setup', { username: username.trim(), password });
      onSuccess?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-[360px] animate-fade-up">
        <div className="mb-6 flex flex-col items-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-[15px] bg-gradient-to-b from-[#3a9bff] to-[#0a84ff] text-white shadow-[0_10px_30px_-12px_rgba(10,132,255,.9)]">
            <Clapperboard size={22} strokeWidth={2.2} />
          </div>
          <h1 className="text-[20px] font-semibold tracking-tight">初始化 CineFlow</h1>
          <p className="mt-1 max-w-[300px] text-center text-[12px] leading-relaxed text-ink-400">
            首次启动，请设置管理员账号。完成后所有接口都需要登录才能访问。
          </p>
        </div>

        <form onSubmit={submit} className="card space-y-3.5 p-5">
          <Field label="用户名">
            <Input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoFocus
              placeholder="admin"
            />
          </Field>

          <Field label="密码">
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              placeholder="至少 8 位"
            />
          </Field>

          <div className="space-y-1.5">
            <div className="flex gap-1">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className={`h-[3px] flex-1 rounded-full transition-colors duration-300 ${
                    i < strength
                      ? strength <= 1
                        ? 'bg-[#ff3b30]'
                        : strength <= 2
                          ? 'bg-[#ff9500]'
                          : 'bg-[#34c759]'
                      : 'bg-ink-100'
                  }`}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {RULES.map((r) => {
                const ok = r.test(password);
                return (
                  <span
                    key={r.key}
                    className={`flex items-center gap-1 text-[10.5px] transition-colors ${
                      ok ? 'text-[#34c759]' : 'text-ink-300'
                    }`}
                  >
                    {ok ? <Check size={10} strokeWidth={3} /> : <span className="h-[10px] w-[10px]" />}
                    {r.label}
                  </span>
                );
              })}
            </div>
          </div>

          <Field label="确认密码">
            <Input
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
              placeholder="再输入一次"
            />
          </Field>

          {mismatch ? <div className="text-[11.5px] text-[#d70015]">两次输入的密码不一致</div> : null}
          {error ? <div className="text-[11.5px] text-[#d70015]">{error}</div> : null}

          <Button variant="primary" type="submit" className="w-full" loading={busy} disabled={!ready}>
            创建并进入
          </Button>
        </form>

        <div className="mt-4 flex items-center justify-center gap-1.5 text-[10.5px] text-ink-300">
          <ShieldCheck size={11} />
          密码以 scrypt 加盐哈希保存，不会明文落库
        </div>
      </div>
    </div>
  );
}
