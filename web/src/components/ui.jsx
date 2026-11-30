import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Check, Info, Loader2, X } from 'lucide-react';
import { statusMeta } from '../lib/format';

export const cx = (...args) => args.filter(Boolean).join(' ');

/* ------------------------------- Button ------------------------------- */
export function Button({ variant = 'ghost', size, icon: Icon, children, className, loading, ...rest }) {
  const map = {
    primary: 'btn-primary',
    ghost: 'btn-ghost',
    danger: 'btn-danger',
    quiet: 'btn-quiet',
  };
  return (
    <button className={cx(map[variant] || map.ghost, className)} disabled={loading || rest.disabled} {...rest}>
      {loading ? <Loader2 size={14} className="animate-spin" /> : Icon ? <Icon size={14} /> : null}
      {children}
    </button>
  );
}

export function IconButton({ icon: Icon, label, className, ...rest }) {
  return (
    <button
      title={label}
      aria-label={label}
      className={cx(
        'inline-flex h-8 w-8 items-center justify-center rounded-[9px] text-ink-400 transition-all duration-150',
        'hover:bg-black/[0.05] hover:text-ink-800 active:scale-95',
        className
      )}
      {...rest}
    >
      <Icon size={15} />
    </button>
  );
}

/* ------------------------------- Layout ------------------------------- */
export function Card({ className, children, flat, ...rest }) {
  return (
    <div className={cx(flat ? 'card-flat' : 'card', className)} {...rest}>
      {children}
    </div>
  );
}

export function SectionHeader({ title, desc, action, className }) {
  return (
    <div className={cx('mb-3 flex items-end justify-between gap-4', className)}>
      <div>
        <h2 className="text-[15px] font-semibold text-ink-900">{title}</h2>
        {desc ? <p className="mt-0.5 text-[12px] text-ink-400">{desc}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ title, desc, children }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-[26px] font-semibold leading-tight text-ink-900">{title}</h1>
        {desc ? <p className="mt-1 text-[13px] text-ink-400">{desc}</p> : null}
      </div>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}

/* ------------------------------- Form ------------------------------- */
export function Field({ label, hint, children, className, right }) {
  return (
    <div className={className}>
      {(label || right) && (
        <div className="mb-1.5 flex items-center justify-between">
          {label ? <span className="text-[12px] font-medium text-ink-500">{label}</span> : <span />}
          {right}
        </div>
      )}
      {children}
      {hint ? <p className="hint mt-1.5">{hint}</p> : null}
    </div>
  );
}

export function Input({ className, ...rest }) {
  return <input className={cx('input', className)} {...rest} />;
}

export function Textarea({ className, rows = 3, ...rest }) {
  return (
    <textarea
      rows={rows}
      className={cx('input h-auto py-2 leading-relaxed resize-y', className)}
      {...rest}
    />
  );
}

export function Select({ className, children, ...rest }) {
  return (
    <select className={cx('input pr-8 cursor-pointer', className)} {...rest}>
      {children}
    </select>
  );
}

export function Toggle({ checked, onChange, disabled, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors duration-200 disabled:opacity-40',
        checked ? 'bg-[#34c759]' : 'bg-[#e3e3e8]'
      )}
    >
      <span
        className={cx(
          'absolute top-[2px] h-[22px] w-[22px] rounded-full bg-white shadow-sm transition-all duration-200',
          checked ? 'left-[20px]' : 'left-[2px]'
        )}
      />
    </button>
  );
}

export function SwitchRow({ title, desc, checked, onChange, disabled }) {
  return (
    <div className="flex items-start justify-between gap-6 py-3">
      <div className="min-w-0">
        <div className="text-[13.5px] font-medium text-ink-800">{title}</div>
        {desc ? <div className="mt-0.5 text-[12px] leading-relaxed text-ink-400">{desc}</div> : null}
      </div>
      <Toggle checked={checked} onChange={onChange} disabled={disabled} label={title} />
    </div>
  );
}

export function Segmented({ value, onChange, options, className }) {
  return (
    <div className={cx('seg', className)}>
      {options.map((opt) => {
        const val = typeof opt === 'string' ? opt : opt.value;
        const label = typeof opt === 'string' ? opt : opt.label;
        const active = val === value;
        return (
          <button
            key={val}
            onClick={() => onChange(val)}
            className={cx('seg-item', active && 'seg-item-active')}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------- Feedback ------------------------------- */
export function Pill({ children, color, bg, className, dot }) {
  return (
    <span className={cx('pill', className)} style={{ color, background: bg }}>
      {dot ? <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} /> : null}
      {children}
    </span>
  );
}

export function StatusPill({ status }) {
  const m = statusMeta(status);
  return (
    <Pill color={m.color} bg={m.bg} dot>
      {m.label}
    </Pill>
  );
}

export function Tag({ children, onRemove, tone = 'neutral' }) {
  const tones = {
    neutral: 'bg-black/[0.05] text-ink-600',
    accent: 'bg-[#eaf3ff] text-[#0a6bd6]',
    warn: 'bg-[#fff4e5] text-[#a45b00]',
  };
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-[7px] px-2 py-1 mono', tones[tone])}>
      {children}
      {onRemove ? (
        <button onClick={onRemove} className="ml-0.5 opacity-50 transition-opacity hover:opacity-100">
          <X size={11} />
        </button>
      ) : null}
    </span>
  );
}

export function Progress({ value = 0, color = '#0a84ff', className, height = 4 }) {
  return (
    <div className={cx('w-full overflow-hidden rounded-full bg-black/[0.07]', className)} style={{ height }}>
      <div
        className="h-full rounded-full transition-all duration-500"
        style={{ width: `${Math.min(100, Math.max(0, value))}%`, background: color }}
      />
    </div>
  );
}

export function Spinner({ size = 16, className }) {
  return <Loader2 size={size} className={cx('animate-spin text-ink-400', className)} />;
}

export function EmptyState({ icon: Icon, title, desc, action }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {Icon ? (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-[14px] bg-black/[0.04] text-ink-300">
          <Icon size={20} />
        </div>
      ) : null}
      <div className="text-[13.5px] font-medium text-ink-700">{title}</div>
      {desc ? <div className="mt-1 max-w-sm text-[12px] leading-relaxed text-ink-400">{desc}</div> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className }) {
  return <div className={cx('animate-pulse rounded-[10px] bg-black/[0.055]', className)} />;
}

/* ------------------------------- Modal ------------------------------- */
export function Modal({ open, onClose, title, desc, children, footer, width = 'max-w-lg' }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open) return null;
  // 挂到 body：避免祖先上的 transform / backdrop-filter / overflow 让 fixed 失效而错位
  return createPortal(
    <div className="fixed inset-0 z-50 overflow-y-auto overscroll-contain">
      <div
        className="fixed inset-0 bg-ink-950/25 backdrop-blur-[2px] animate-[fade-up_.2s_ease]"
        onClick={onClose}
      />
      <div className="relative flex min-h-full items-center justify-center p-4">
        <div
          className={cx(
            'relative w-full overflow-hidden rounded-[20px] bg-white shadow-pop animate-fade-up',
            width
          )}
        >
          <div className="flex items-start justify-between gap-4 px-5 pb-3 pt-5">
            <div>
              <h3 className="text-[16px] font-semibold text-ink-900">{title}</h3>
              {desc ? <p className="mt-0.5 text-[12px] text-ink-400">{desc}</p> : null}
            </div>
            <IconButton icon={X} label="关闭" onClick={onClose} />
          </div>
          <div className="max-h-[65vh] overflow-y-auto px-5 pb-2">{children}</div>
          {footer ? <div className="flex justify-end gap-2 border-t border-black/[0.06] px-5 py-3.5">{footer}</div> : null}
        </div>
      </div>
    </div>,
    document.body
  );
}

/* ------------------------------- Toast ------------------------------- */
const ToastCtx = createContext(null);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const idRef = useRef(0);

  const push = useCallback((message, tone = 'success', detail) => {
    const id = ++idRef.current;
    setItems((prev) => [...prev, { id, message, tone, detail }]);
    setTimeout(() => setItems((prev) => prev.filter((i) => i.id !== id)), tone === 'error' ? 6000 : 3200);
  }, []);

  const api = useMemo(
    () => ({
      success: (m, d) => push(m, 'success', d),
      error: (m, d) => push(m, 'error', d),
      info: (m, d) => push(m, 'info', d),
    }),
    [push]
  );

  const icons = {
    success: <Check size={13} />,
    error: <AlertCircle size={13} />,
    info: <Info size={13} />,
  };
  const tones = {
    success: 'bg-[#248a3d]',
    error: 'bg-[#d70015]',
    info: 'bg-ink-800',
  };

  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed bottom-5 left-1/2 z-[60] flex -translate-x-1/2 flex-col items-center gap-2">
        {items.map((i) => (
          <div
            key={i.id}
            className="pointer-events-auto flex max-w-md items-start gap-2.5 rounded-[13px] bg-ink-900/95 px-3.5 py-2.5 text-white shadow-pop backdrop-blur animate-fade-up"
          >
            <span className={cx('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full', tones[i.tone])}>
              {icons[i.tone]}
            </span>
            <div className="min-w-0">
              <div className="text-[12.5px] font-medium leading-snug">{i.message}</div>
              {i.detail ? <div className="mt-0.5 text-[11px] leading-snug text-white/60">{i.detail}</div> : null}
            </div>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error('useToast 必须在 ToastProvider 内使用');
  return ctx;
}
