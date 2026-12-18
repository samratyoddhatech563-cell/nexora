import { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { useT } from '../lib/i18n';

export const cx = (...a) => a.filter(Boolean).join(' ');

export function Button({ variant = 'primary', size = 'md', busy, className, children, ...p }) {
  const v = {
    primary: 'bg-brand text-white hover:bg-brand-dark',
    soft: 'bg-brand-soft text-brand hover:bg-[#e6d8fd]',
    ghost: 'bg-transparent text-ink hover:bg-black/5',
    outline: 'bg-white border border-line text-ink hover:bg-black/[.03]',
    danger: 'bg-red-600 text-white hover:bg-red-700',
    success: 'bg-emerald-600 text-white hover:bg-emerald-700',
    saffron: 'bg-saffron text-ink hover:brightness-95',
  }[variant];
  const s = { sm: 'h-9 px-3 text-sm', md: 'h-11 px-4', lg: 'h-12 px-5 text-lg' }[size];
  return (
    <button
      {...p}
      disabled={p.disabled || busy}
      className={cx('inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed', v, s, className)}
    >
      {busy && <Spinner small />}
      {children}
    </button>
  );
}

export function Spinner({ small }) {
  return <span className={cx('inline-block animate-spin rounded-full border-2 border-current border-r-transparent', small ? 'size-4' : 'size-7')} />;
}

export function Loading() {
  return <div className="grid place-items-center py-20 text-brand"><Spinner /></div>;
}

export function Field({ label, hint, required, children, className }) {
  return (
    <label className={cx('block', className)}>
      {label && <span className="mb-1 block text-sm font-semibold text-ink">{label}{required && <span className="text-red-600"> *</span>}</span>}
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

const inputCls = 'w-full rounded-xl border border-line bg-white px-3 py-2.5 outline-none focus:border-brand';
export const Input = (p) => <input {...p} className={cx(inputCls, 'h-11', p.className)} />;
export const Textarea = (p) => <textarea rows={4} {...p} className={cx(inputCls, 'leading-relaxed', p.className)} />;
export function Select({ options, placeholder, ...p }) {
  return (
    <select {...p} className={cx(inputCls, 'h-11', p.className)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o} value={o}>{o}</option>))}
    </select>
  );
}

export const Card = ({ className, children, ...p }) => (
  <div {...p} className={cx('rounded-2xl border border-line bg-white p-4', className)}>{children}</div>
);

const tone = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  red: 'bg-red-50 text-red-700 ring-red-200',
  slate: 'bg-slate-100 text-slate-700 ring-slate-200',
  blue: 'bg-sky-50 text-sky-700 ring-sky-200',
  brand: 'bg-brand-soft text-brand ring-[#dcc8fb]',
};
export const Badge = ({ color = 'slate', children }) => (
  <span className={cx('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 whitespace-nowrap', tone[color])}>{children}</span>
);

// Status badge from a [hi, en, color] map entry.
export function StatusBadge({ map, value }) {
  const T = useT();
  const e = map[value] || [value, value, 'slate'];
  return <Badge color={e[2]}>{T(e[0], e[1])}</Badge>;
}

export function Avatar({ src, name, size = 44 }) {
  const words = (name || '?').trim().split(/\s+/);
  // Latin names get two initials (RK); Indian scripts read better with one letter.
  const initials = /^[A-Za-z]/.test(words[0]) ? words.map((w) => w[0]).slice(0, 2).join('').toUpperCase() : words[0][0];
  return src
    ? <img src={src} alt="" className="shrink-0 rounded-full object-cover bg-brand-soft" style={{ width: size, height: size }} />
    : <span className="grid shrink-0 place-items-center rounded-full bg-brand-soft font-bold text-brand" style={{ width: size, height: size, fontSize: size / 2.6 }}>{initials}</span>;
}

export function Empty({ title, children, action }) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-white/60 px-5 py-10 text-center">
      <p className="font-semibold">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-md text-sm text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Notice({ color = 'amber', title, children }) {
  return (
    <div className={cx('rounded-2xl px-4 py-3 ring-1', tone[color])}>
      {title && <p className="font-bold">{title}</p>}
      {children && <div className="text-sm leading-relaxed">{children}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }) {
  useEffect(() => {
    if (!open) return;
    const k = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className={cx('rise max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white sm:rounded-3xl safe-bottom', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-white px-5 py-3">
          <h2 className="text-lg font-bold">{title}</h2>
          <button onClick={onClose} className="grid size-10 place-items-center rounded-full hover:bg-black/5" aria-label="Close">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((text, kind = 'ok') => {
    const id = Math.random();
    setItems((x) => [...x, { id, text, kind }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 3800);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4">
        {items.map((i) => (
          <div key={i.id} className={cx('rise pointer-events-auto max-w-md rounded-xl px-4 py-3 text-sm font-semibold shadow-lg', i.kind === 'err' ? 'bg-red-600 text-white' : 'bg-ink text-white')}>
            {i.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

export function ImagePicker({ value, onPick, label, round, busy }) {
  const ref = useRef();
  const T = useT();
  return (
    <div className="flex items-center gap-3">
      <button type="button" onClick={() => ref.current.click()}
        className={cx('grid size-20 shrink-0 place-items-center overflow-hidden border-2 border-dashed border-line bg-canvas text-muted', round ? 'rounded-full' : 'rounded-2xl')}>
        {busy ? <Spinner small /> : value ? <img src={value} alt="" className="size-full object-cover" /> : <span className="text-3xl leading-none">+</span>}
      </button>
      <div className="text-sm">
        <p className="font-semibold">{label}</p>
        <button type="button" className="text-brand underline" onClick={() => ref.current.click()}>{value ? T('बदलें', 'Change') : T('चुनें', 'Choose')}</button>
      </div>
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f); }} />
    </div>
  );
}

export function PageTitle({ title, sub, action }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-extrabold leading-tight sm:text-3xl">{title}</h1>
        {sub && <p className="mt-0.5 text-muted">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function Stat({ label, value, tone: t = 'brand', onClick }) {
  return (
    <button onClick={onClick} disabled={!onClick}
      className="rounded-2xl border border-line bg-white p-4 text-left transition enabled:hover:border-brand disabled:cursor-default">
      <p className={cx('text-3xl font-extrabold tabular-nums', t === 'amber' ? 'text-amber-600' : t === 'red' ? 'text-red-600' : 'text-brand')}>{value ?? '—'}</p>
      <p className="mt-0.5 text-sm text-muted">{label}</p>
    </button>
  );
}

export function useAsync(fn, deps) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const reload = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try { setState({ loading: false, data: await fn(), error: null }); }
    catch (error) { setState({ loading: false, data: null, error }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}
