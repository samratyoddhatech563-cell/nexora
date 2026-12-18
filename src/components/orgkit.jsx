// Shared pieces for the organization modules: files, targets (level/state/district), dates, counts.
import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useLang, useT } from '../lib/i18n';
import { errText, shrinkImage, STATES } from '../lib/util';
import { openExternal } from '../lib/native';
import { fmtSize } from '../lib/chat';
import { Button, Field, Input, Select, Spinner, cx, useToast } from './ui';

export const LEVELS = [
  ['national', 'राष्ट्रीय', 'National'],
  ['state', 'प्रदेश', 'State'],
  ['district', 'जिला', 'District'],
  ['block', 'ब्लॉक / तहसील', 'Block / Tehsil'],
  ['local', 'ग्राम / वार्ड', 'Village / Ward'],
];
export const levelName = (v, T) => { const l = LEVELS.find((x) => x[0] === v); return l ? T(l[1], l[2]) : ''; };

// ---- dates ----
export const fmtDateTime = (ts) => {
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d)) return '—';
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })
    .replace(',', '');
};
export const toLocalInput = (ts) => {
  if (!ts) return '';
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
export const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);
export const isPast = (ts) => ts && new Date(ts) < new Date();

// Only http(s) links are ever rendered as links.
export const safeUrl = (u) => {
  if (!u) return null;
  const s = String(u).trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(s)) return 'https://' + s;
  return null;
};

// ---- files in the private org-media bucket ----
const urlCache = new Map();
export async function uploadOrgFile(orgId, module, file) {
  if (file.size > 25 * 1024 * 1024) throw new Error('FILE_TOO_LARGE');
  let f = file;
  if (/^image\/(jpeg|png|webp)$/.test(file.type)) f = await shrinkImage(file, 1600, 0.88);
  const clean = (f.name || 'file').replace(/[^\w.\-ऀ-ॿ]+/g, '_').slice(-60);
  const path = `${orgId}/${module}/${crypto.randomUUID()}-${clean}`;
  const { error } = await supabase.storage.from('org-media').upload(path, f, { contentType: f.type || 'application/octet-stream' });
  if (error) throw error;
  return { path, name: file.name || clean, mime: f.type || '', size: f.size };
}
export async function orgFileUrls(paths) {
  const need = paths.filter((p) => { const c = urlCache.get(p); return !c || c.exp < Date.now(); });
  if (need.length) {
    const { data } = await supabase.storage.from('org-media').createSignedUrls(need, 3600);
    (data || []).forEach((d) => d.signedUrl && urlCache.set(d.path, { url: d.signedUrl, exp: Date.now() + 3300_000 }));
  }
  return Object.fromEntries(paths.map((p) => [p, urlCache.get(p)?.url]));
}
export function useOrgFileUrls(paths) {
  const key = paths.join('|');
  const [urls, setUrls] = useState({});
  useEffect(() => { if (paths.length) orgFileUrls(paths).then(setUrls); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [key]);
  return urls;
}

const isImg = (a) => /^image\//.test(a.mime || '') || /\.(jpe?g|png|webp|gif)$/i.test(a.name || '');
const fileIcon = (a) => (/pdf/.test(a.mime) ? 'PDF' : /video/.test(a.mime) ? '▶' : /audio/.test(a.mime) ? '♪' : /sheet|excel|csv/.test(a.mime) ? 'XLS' : /word|document/.test(a.mime) ? 'DOC' : 'FILE');

// Shows attachments: pictures as thumbnails, other files as rows that open in a new tab.
export function Attachments({ items }) {
  const list = items || [];
  const urls = useOrgFileUrls(list.map((a) => a.path));
  if (!list.length) return null;
  const imgs = list.filter(isImg), files = list.filter((a) => !isImg(a));
  const open = (a) => urls[a.path] && openExternal(urls[a.path]);
  return (
    <div className="grid gap-2">
      {imgs.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {imgs.map((a) => (
            <button key={a.path} type="button" onClick={() => open(a)} className="aspect-square overflow-hidden rounded-xl bg-canvas">
              {urls[a.path] ? <img src={urls[a.path]} alt={a.name} className="size-full object-cover" loading="lazy" /> : <span className="grid size-full place-items-center"><Spinner small /></span>}
            </button>
          ))}
        </div>
      )}
      {files.map((a) => (
        <button key={a.path} type="button" onClick={() => open(a)} className="flex items-center gap-3 rounded-xl border border-line bg-white p-2.5 text-left hover:bg-canvas">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand-soft text-xs font-bold text-brand">{fileIcon(a)}</span>
          <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{a.name}</span><span className="text-xs text-muted">{a.size ? fmtSize(a.size) : ''}</span></span>
        </button>
      ))}
    </div>
  );
}

// Lets the user add files; uploads them right away and keeps the list in `value`.
export function AttachPicker({ orgId, module, value, onChange, accept, max = 10, label }) {
  const { lang, T } = useLang();
  const toast = useToast();
  const ref = useRef();
  const [busy, setBusy] = useState(0);
  const add = async (files) => {
    const room = max - value.length;
    const pick = [...files].slice(0, room);
    if (files.length > room) toast(T(`अधिकतम ${max} फ़ाइलें`, `At most ${max} files`));
    setBusy((b) => b + pick.length);
    const done = [];
    for (const f of pick) {
      try { done.push(await uploadOrgFile(orgId, module, f)); }
      catch (e) { toast(e.message === 'FILE_TOO_LARGE' ? T('फ़ाइल 25 MB से बड़ी है', 'File is larger than 25 MB') : errText(e, lang)); }
      finally { setBusy((b) => b - 1); }
    }
    if (done.length) onChange([...value, ...done]);
  };
  return (
    <div className="grid gap-2">
      {value.map((a) => (
        <div key={a.path} className="flex items-center gap-2 rounded-xl border border-line bg-white p-2 text-sm">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-[10px] font-bold text-brand">{isImg(a) ? 'IMG' : fileIcon(a)}</span>
          <span className="min-w-0 flex-1 truncate">{a.name}</span>
          <button type="button" className="px-2 text-red-600" onClick={() => onChange(value.filter((x) => x.path !== a.path))}>✕</button>
        </div>
      ))}
      {value.length < max && (
        <Button type="button" variant="outline" size="sm" busy={busy > 0} onClick={() => ref.current.click()}>
          📎 {label || T('फोटो / फ़ाइल जोड़ें', 'Add photo / file')}
        </Button>
      )}
      <input ref={ref} type="file" multiple accept={accept || 'image/*,application/pdf,video/*,audio/*,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv'} className="hidden"
        onChange={(e) => { const f = e.target.files; if (f?.length) add(f); e.target.value = ''; }} />
    </div>
  );
}

// ---- who receives a notice / survey / event ----
export function TargetFields({ value, onChange }) {
  const T = useT();
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="grid gap-3 rounded-2xl bg-canvas p-3">
      <p className="text-sm font-semibold">{T('किसके लिए?', 'Who is it for?')} <span className="font-normal text-muted">{T('(खाली = सभी सदस्य)', '(blank = all members)')}</span></p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={T('स्तर', 'Level')}>
          <Select value={value.target_level || ''} onChange={set('target_level')} placeholder={T('सभी स्तर', 'All levels')}
            options={LEVELS.map(([v, h, e]) => [v, T(h, e)])} />
        </Field>
        <Field label={T('राज्य', 'State')}>
          <Select value={value.target_state || ''} onChange={set('target_state')} placeholder={T('सभी राज्य', 'All states')} options={STATES.map((s) => [s, s])} />
        </Field>
        <Field label={T('जिला', 'District')}>
          <Input value={value.target_district || ''} onChange={set('target_district')} placeholder={T('सभी जिले', 'All districts')} />
        </Field>
      </div>
    </div>
  );
}
export function targetText(x, T) {
  const parts = [levelName(x.target_level, T), x.target_district, x.target_state].filter(Boolean);
  return parts.length ? parts.join(' · ') : T('सभी सदस्य', 'All members');
}

// ---- small UI helpers ----
export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="scroll-x -mx-1 mb-4 flex gap-2 px-1">
      {tabs.map(([k, label, badge]) => (
        <button key={k} type="button" onClick={() => onChange(k)}
          className={cx('flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition',
            value === k ? 'bg-brand text-white' : 'bg-white text-ink ring-1 ring-line hover:bg-canvas')}>
          {label}
          {badge > 0 && <span className={cx('grid min-w-5 place-items-center rounded-full px-1.5 text-xs font-bold', value === k ? 'bg-white text-brand' : 'bg-emerald-600 text-white')}>{badge}</span>}
        </button>
      ))}
    </div>
  );
}

export function useHomeCounts(orgId, dep) {
  const [c, setC] = useState({});
  useEffect(() => {
    let live = true;
    supabase.rpc('org_home_counts', { p_org: orgId }).then(({ data }) => live && setC(data || {}));
    return () => { live = false; };
  }, [orgId, dep]);
  return c;
}

export const PRIORITY = {
  low: ['slate', 'कम', 'Low'], normal: ['blue', 'सामान्य', 'Normal'], high: ['amber', 'ज़रूरी', 'High'], urgent: ['red', 'अति आवश्यक', 'Urgent'],
};

export function SearchBox({ value, onChange, placeholder }) {
  return (
    <div className="relative">
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="pl-10" />
      <svg className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
    </div>
  );
}

// Pick members (with level/state/district filters and "select all shown").
export function MemberPicker({ team, value, onChange }) {
  const T = useT();
  const [q, setQ] = useState('');
  const [lv, setLv] = useState('');
  const [st, setSt] = useState('');
  const [di, setDi] = useState('');
  const states = [...new Set(team.map((m) => m.state).filter(Boolean))].sort();
  const districts = [...new Set(team.filter((m) => !st || m.state === st).map((m) => m.district).filter(Boolean))].sort();
  const shown = team.filter((m) => (!lv || m.level === lv) && (!st || m.state === st) && (!di || m.district === di)
    && (!q || `${m.full_name} ${m.designation || ''} ${m.member_code}`.toLowerCase().includes(q.toLowerCase())));
  const sel = new Set(value);
  const allOn = shown.length > 0 && shown.every((m) => sel.has(m.user_id));
  const toggleAll = () => {
    const s = new Set(value);
    shown.forEach((m) => (allOn ? s.delete(m.user_id) : s.add(m.user_id)));
    onChange([...s]);
  };
  return (
    <div className="grid gap-2">
      <SearchBox value={q} onChange={setQ} placeholder={T('नाम / पद से खोजें', 'Search name / post')} />
      <div className="grid grid-cols-3 gap-2">
        <Select value={lv} onChange={(e) => setLv(e.target.value)} placeholder={T('सभी स्तर', 'All levels')} options={LEVELS.map(([v, h, e]) => [v, T(h, e)])} />
        <Select value={st} onChange={(e) => { setSt(e.target.value); setDi(''); }} placeholder={T('सभी राज्य', 'All states')} options={states.map((s) => [s, s])} />
        <Select value={di} onChange={(e) => setDi(e.target.value)} placeholder={T('सभी जिले', 'All districts')} options={districts.map((s) => [s, s])} />
      </div>
      <div className="flex items-center justify-between text-sm">
        <button type="button" className="font-semibold text-brand" onClick={toggleAll}>{allOn ? T('दिखाए गए सब हटाएँ', 'Unselect shown') : T(`दिखाए गए सब चुनें (${shown.length})`, `Select all shown (${shown.length})`)}</button>
        <span className="text-muted">{T('चुने गए', 'Selected')}: <b className="text-ink">{value.length}</b></span>
      </div>
      <div className="max-h-72 overflow-y-auto rounded-xl border border-line">
        {shown.map((m) => (
          <label key={m.user_id} className="flex cursor-pointer items-center gap-3 border-b border-line px-3 py-2 last:border-0 hover:bg-canvas">
            <input type="checkbox" className="size-5 accent-[var(--color-brand)]" checked={sel.has(m.user_id)}
              onChange={() => { const s = new Set(value); s.has(m.user_id) ? s.delete(m.user_id) : s.add(m.user_id); onChange([...s]); }} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{m.full_name}</span>
              <span className="block truncate text-xs text-muted">{[m.designation, m.district, m.state].filter(Boolean).join(' · ')}</span>
            </span>
          </label>
        ))}
        {!shown.length && <p className="p-4 text-center text-sm text-muted">{T('कोई सदस्य नहीं मिला', 'No members found')}</p>}
      </div>
    </div>
  );
}
