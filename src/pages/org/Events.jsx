import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { supabase, siteUrl } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLang } from '../../lib/i18n';
import { downloadBlob, errText, toCSV } from '../../lib/util';
import { openExternal } from '../../lib/native';
import { Avatar, Badge, Button, Card, Empty, Field, Input, Loading, Modal, Notice, Select, Textarea, cx, useAsync, useToast } from '../../components/ui';
import { Qr } from '../../components/docs';
import { TargetFields, Tabs, fmtDateTime, fromLocalInput, safeUrl, targetText, toLocalInput, uploadOrgFile, useOrgFileUrls } from '../../components/orgkit';
import { useOrg } from './OrgShell';

export const EVENT_KINDS = {
  meeting: ['बैठक', 'Meeting'], event: ['कार्यक्रम', 'Event'], program: ['आयोजन', 'Program'],
  training: ['प्रशिक्षण', 'Training'], campaign: ['अभियान', 'Campaign'], other: ['अन्य', 'Other'],
};
const MODES = { offline: ['स्थल पर', 'In person'], online: ['ऑनलाइन', 'Online'], hybrid: ['दोनों', 'Hybrid'] };
const RSVP = { yes: ['green', 'आऊँगा', 'Going'], maybe: ['amber', 'शायद', 'Maybe'], no: ['red', 'नहीं आ पाऊँगा', 'Not going'] };
const MONTHS = ['जन', 'फ़र', 'मार्च', 'अप्रै', 'मई', 'जून', 'जुला', 'अग', 'सित', 'अक्टू', 'नव', 'दिस'];

function DateBlock({ ts, cancelled }) {
  const d = new Date(ts);
  return (
    <div className={cx('grid w-16 shrink-0 place-items-center rounded-2xl py-2 text-center', cancelled ? 'bg-slate-100 text-slate-400' : 'bg-brand-soft text-brand')}>
      <span className="text-2xl font-extrabold leading-none">{d.getDate()}</span>
      <span className="text-xs font-semibold">{MONTHS[d.getMonth()]} {String(d.getFullYear()).slice(2)}</span>
    </div>
  );
}

export default function Events() {
  const { org, can } = useOrg();
  const { user } = useAuth();
  const { T } = useLang();
  const nav = useNavigate();
  const mgr = can('meetings');
  const [tab, setTab] = useState('upcoming');
  const [form, setForm] = useState(false);
  const list = useAsync(async () => {
    const { data, error } = await supabase.from('events').select('*').eq('org_id', org.id).order('starts_at', { ascending: false }).limit(300);
    if (error) throw error;
    const ids = (data || []).map((e) => e.id);
    const mine = ids.length ? (await supabase.from('event_participants').select('event_id, rsvp, attended').eq('user_id', user.id).in('event_id', ids)).data || [] : [];
    const by = Object.fromEntries(mine.map((m) => [m.event_id, m]));
    return (data || []).map((e) => ({ ...e, mine: by[e.id] }));
  }, [org.id]);
  const now = Date.now();
  const upcoming = (list.data || []).filter((e) => new Date(e.ends_at || e.starts_at).getTime() + 3 * 3600e3 > now && e.status !== 'completed').reverse();
  const past = (list.data || []).filter((e) => !upcoming.includes(e));
  const shown = tab === 'upcoming' ? upcoming : past;

  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={tab} onChange={setTab} tabs={[['upcoming', T('आने वाले', 'Upcoming'), upcoming.length], ['past', T('पिछले', 'Past')]]} />
        {mgr && <Button onClick={() => setForm(true)}>＋ {T('नई बैठक / कार्यक्रम', 'New meeting / event')}</Button>}
      </div>
      {list.loading && !list.data ? <Loading /> : !shown.length ? (
        <Empty title={tab === 'upcoming' ? T('कोई आने वाली बैठक या कार्यक्रम नहीं', 'No upcoming meetings or events') : T('अभी कोई पुराना कार्यक्रम नहीं', 'No past events yet')} />
      ) : shown.map((e) => (
        <Link key={e.id} to={e.id} className="flex gap-3 rounded-2xl border border-line bg-white p-3 shadow-sm transition hover:shadow">
          <DateBlock ts={e.starts_at} cancelled={e.status === 'cancelled'} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge color="brand">{T(...EVENT_KINDS[e.kind])}</Badge>
              {e.status === 'cancelled' && <Badge color="red">{T('रद्द', 'Cancelled')}</Badge>}
              {e.status === 'completed' && <Badge color="slate">{T('संपन्न', 'Completed')}</Badge>}
              {e.mine?.attended && <Badge color="green">✓ {T('उपस्थित', 'Attended')}</Badge>}
              {!e.mine?.attended && e.mine?.rsvp && <Badge color={RSVP[e.mine.rsvp][0]}>{T(RSVP[e.mine.rsvp][1], RSVP[e.mine.rsvp][2])}</Badge>}
            </div>
            <p className={cx('mt-1 truncate text-lg font-bold', e.status === 'cancelled' && 'line-through opacity-60')}>{e.title}</p>
            <p className="truncate text-sm text-muted">🕒 {fmtDateTime(e.starts_at)} · {e.mode === 'online' ? '💻 ' + T('ऑनलाइन', 'Online') : '📍 ' + (e.venue || T('स्थान बाद में', 'Venue TBA'))}</p>
          </div>
        </Link>
      ))}
      {form && <EventForm onClose={() => setForm(false)} onSaved={(ev) => { setForm(false); list.reload(); nav(ev.id); }} />}
    </div>
  );
}

export function EventForm({ initial = {}, onClose, onSaved }) {
  const { org } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const isNew = !initial.id;
  const [f, setF] = useState({ title: '', kind: 'meeting', mode: 'offline', venue: '', online_link: '', description: '', capacity: '',
    show_on_website: false, target_level: '', target_state: '', target_district: '', ...initial,
    starts_at: toLocalInput(initial.starts_at), ends_at: toLocalInput(initial.ends_at), capacity: initial.capacity ?? '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = async () => {
    if (f.online_link && !/^https:\/\//i.test(f.online_link.trim())) return toast(T('मीटिंग लिंक https:// से शुरू होना चाहिए', 'Meeting link must start with https://'));
    setBusy(true);
    const p = { ...f, starts_at: fromLocalInput(f.starts_at) || '', ends_at: fromLocalInput(f.ends_at) || '', capacity: f.capacity === '' ? '' : String(f.capacity) };
    const { data, error } = await supabase.rpc('save_event', { p_org: org.id, p_id: initial.id || null, p });
    setBusy(false);
    if (error) return toast(errText(error, lang));
    toast(isNew ? T('सभी सदस्यों को सूचना भेज दी गई', 'Members have been notified') : T('बदलाव सेव हुआ', 'Saved'));
    onSaved(data);
  };
  return (
    <Modal open onClose={onClose} title={isNew ? T('नई बैठक / कार्यक्रम', 'New meeting / event') : T('बदलें', 'Edit')} wide>
      <div className="grid grid-cols-1 gap-4">
        <Field label={T('शीर्षक', 'Title')} required><Input value={f.title} onChange={set('title')} maxLength={200} placeholder={T('जैसे: जिला कार्यकारिणी बैठक', 'e.g. District committee meeting')} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={T('प्रकार', 'Type')}><Select value={f.kind} onChange={set('kind')} options={Object.entries(EVENT_KINDS).map(([k, v]) => [k, T(...v)])} /></Field>
          <Field label={T('कैसे', 'How')}><Select value={f.mode} onChange={set('mode')} options={Object.entries(MODES).map(([k, v]) => [k, T(...v)])} /></Field>
          <Field label={T('शुरू', 'Starts')} required><Input type="datetime-local" value={f.starts_at} onChange={set('starts_at')} /></Field>
          <Field label={T('समाप्त (वैकल्पिक)', 'Ends (optional)')}><Input type="datetime-local" value={f.ends_at} onChange={set('ends_at')} /></Field>
        </div>
        {f.mode !== 'online' && <Field label={T('स्थान / पता', 'Venue / address')}><Input value={f.venue} onChange={set('venue')} /></Field>}
        {f.mode !== 'offline' && <Field label={T('ऑनलाइन मीटिंग लिंक', 'Online meeting link')} hint="Google Meet / Zoom / YouTube"><Input value={f.online_link} onChange={set('online_link')} placeholder="https://" /></Field>}
        <Field label={T('विवरण / एजेंडा', 'Details / agenda')}><Textarea rows={5} value={f.description} onChange={set('description')} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={T('अधिकतम लोग (वैकल्पिक)', 'Max people (optional)')}><Input type="number" min="1" value={f.capacity} onChange={set('capacity')} /></Field>
          <label className="flex items-center gap-2 self-end pb-3 font-semibold"><input type="checkbox" className="size-5" checked={f.show_on_website} onChange={set('show_on_website')} /> 🌐 {T('संस्था की वेबसाइट पर दिखाएँ', 'Show on the website')}</label>
        </div>
        {isNew ? <TargetFields value={f} onChange={setF} /> : <p className="text-sm text-muted">👥 {targetText(f, T)}</p>}
        <Button busy={busy} onClick={save}>{isNew ? T('बनाएँ और सूचना भेजें', 'Create and notify') : T('सेव करें', 'Save')}</Button>
      </div>
    </Modal>
  );
}

export function EventDetail() {
  const { eventId } = useParams();
  const { org, can } = useOrg();
  const { user } = useAuth();
  const { lang, T } = useLang();
  const toast = useToast();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const mgr = can('meetings');
  const [edit, setEdit] = useState(false);
  const [qr, setQr] = useState(null);
  const [people, setPeople] = useState(false);
  const [minutes, setMinutes] = useState(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState('');

  const st = useAsync(async () => {
    const [{ data: ev, error }, { data: sum }, { data: mine }, { data: photos }] = await Promise.all([
      supabase.from('events').select('*').eq('id', eventId).maybeSingle(),
      supabase.rpc('event_summary', { p_event: eventId }),
      supabase.from('event_participants').select('*').eq('event_id', eventId).eq('user_id', user.id).maybeSingle(),
      supabase.from('event_photos').select('*').eq('event_id', eventId).order('created_at', { ascending: false }),
    ]);
    if (error) throw error;
    return { ev, sum: sum || {}, mine, photos: photos || [] };
  }, [eventId]);
  const { ev, sum = {}, mine, photos = [] } = st.data || {};
  const urls = useOrgFileUrls(photos.map((p) => p.path));

  const run = async (k, fn, ok) => {
    setBusy(k);
    const { error } = await fn();
    setBusy('');
    if (error) toast(errText(error, lang)); else { if (ok) toast(ok); st.reload(); }
  };
  const checkin = (c) => run('checkin', () => supabase.rpc('checkin_event', { p_event: eventId, p_code: c }), T('आपकी उपस्थिति दर्ज हो गई ✅', 'Your attendance is marked ✅'));

  // Opening the QR link at the venue marks attendance straight away.
  useEffect(() => {
    const c = params.get('checkin');
    if (c && ev && !mine?.attended) { checkin(c); setParams({}, { replace: true }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev?.id]);

  if (st.loading && !st.data) return <Loading />;
  if (!ev) return <Empty title={T('यह कार्यक्रम नहीं मिला', 'Event not found')} action={<Link to=".."><Button variant="outline">{T('वापस', 'Back')}</Button></Link>} />;

  const link = safeUrl(ev.online_link);
  const cancelled = ev.status === 'cancelled';
  const showQr = async () => {
    const { data, error } = await supabase.rpc('event_checkin_code', { p_event: ev.id });
    if (error) return toast(errText(error, lang));
    setQr(data);
  };
  const addPhotos = async (files) => {
    setBusy('photos');
    for (const f of [...files].slice(0, 20)) {
      try {
        const a = await uploadOrgFile(org.id, 'events', f);
        const { error } = await supabase.from('event_photos').insert({ event_id: ev.id, org_id: org.id, path: a.path, uploaded_by: user.id });
        if (error) throw error;
      } catch (e) { toast(errText(e, lang)); }
    }
    setBusy(''); st.reload();
  };
  const share = () => openExternal(`https://wa.me/?text=${encodeURIComponent(`*${org.name}*\n${T(...EVENT_KINDS[ev.kind])}: *${ev.title}*\n🕒 ${fmtDateTime(ev.starts_at)}\n${ev.venue ? '📍 ' + ev.venue + '\n' : ''}${link ? '💻 ' + link + '\n' : ''}${ev.description || ''}`)}`);

  return (
    <div className="grid grid-cols-1 gap-4">
      <Link to=".." relative="path" className="text-sm font-semibold text-brand">← {T('सभी कार्यक्रम', 'All events')}</Link>
      <Card className="grid gap-3">
        <div className="flex gap-3">
          <DateBlock ts={ev.starts_at} cancelled={cancelled} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap gap-1.5">
              <Badge color="brand">{T(...EVENT_KINDS[ev.kind])}</Badge><Badge color="slate">{T(...MODES[ev.mode])}</Badge>
              {cancelled && <Badge color="red">{T('रद्द', 'Cancelled')}</Badge>}
              {ev.status === 'completed' && <Badge color="slate">{T('संपन्न', 'Completed')}</Badge>}
              {ev.show_on_website && <Badge color="green">🌐</Badge>}
            </div>
            <h1 className="mt-1 text-2xl font-extrabold leading-snug">{ev.title}</h1>
          </div>
        </div>
        <div className="grid gap-1 text-[15px]">
          <p>🕒 {fmtDateTime(ev.starts_at)}{ev.ends_at ? ` — ${fmtDateTime(ev.ends_at)}` : ''}</p>
          {ev.venue && <p>📍 {ev.venue}</p>}
          <p className="text-sm text-muted">👥 {targetText(ev, T)}{ev.capacity ? ` · ${T('अधिकतम', 'Max')} ${ev.capacity}` : ''}</p>
          {cancelled && ev.cancel_reason && <p className="text-red-700">{T('कारण', 'Reason')}: {ev.cancel_reason}</p>}
        </div>
        {ev.description && <p className="whitespace-pre-wrap rounded-xl bg-canvas p-3">{ev.description}</p>}
        <div className="flex flex-wrap gap-2">
          {link && !cancelled && <Button onClick={() => openExternal(link)}>💻 {T('ऑनलाइन जुड़ें', 'Join online')}</Button>}
          <Button variant="success" onClick={share}>WhatsApp {T('पर भेजें', 'share')}</Button>
        </div>
      </Card>

      <div className="grid grid-cols-4 gap-2 text-center">
        {[['invited', T('आमंत्रित', 'Invited')], ['yes', T('आएँगे', 'Going')], ['maybe', T('शायद', 'Maybe')], ['attended', T('उपस्थित', 'Attended')]].map(([k, l]) => (
          <Card key={k} className="p-2"><p className="text-2xl font-extrabold text-brand">{sum[k] ?? 0}</p><p className="text-xs text-muted">{l}</p></Card>
        ))}
      </div>

      {!cancelled && ev.status !== 'completed' && (
        <Card className="grid gap-3">
          {mine?.attended ? <Notice color="green" title={T('आपकी उपस्थिति दर्ज है ✅', 'Your attendance is marked ✅')} /> : (
            <>
              <p className="font-bold">{T('क्या आप आएँगे?', 'Will you come?')}</p>
              <div className="grid grid-cols-3 gap-2">
                {Object.entries(RSVP).map(([k, v]) => (
                  <Button key={k} variant={mine?.rsvp === k ? (k === 'no' ? 'danger' : k === 'maybe' ? 'saffron' : 'success') : 'outline'} busy={busy === k}
                    onClick={() => run(k, () => supabase.rpc('rsvp_event', { p_event: ev.id, p_rsvp: k }))}>{T(v[1], v[2])}</Button>
                ))}
              </div>
              <div className="flex gap-2">
                <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder={T('स्थल पर बताया गया उपस्थिति कोड', 'Attendance code given at the venue')} maxLength={12} />
                <Button busy={busy === 'checkin'} disabled={code.length < 4} onClick={() => checkin(code)}>{T('उपस्थित', 'Check in')}</Button>
              </div>
            </>
          )}
        </Card>
      )}

      {mgr && (
        <Card className="grid gap-2">
          <p className="font-bold">{T('प्रबंधन', 'Manage')}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="soft" onClick={showQr}>▦ {T('उपस्थिति QR / कोड', 'Attendance QR / code')}</Button>
            <Button variant="soft" onClick={() => setPeople(true)}>☑ {T('उपस्थिति सूची', 'Attendance list')}</Button>
            <Button variant="soft" onClick={() => setMinutes(ev.minutes || '')}>📝 {T('कार्यवृत्त लिखें', 'Write minutes')}</Button>
            <label className={cx('inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl bg-brand-soft px-4 font-semibold text-brand', busy === 'photos' && 'opacity-50')}>
              📷 {busy === 'photos' ? T('अपलोड हो रहा…', 'Uploading…') : T('फोटो जोड़ें', 'Add photos')}
              <input type="file" accept="image/*" multiple className="hidden" disabled={busy === 'photos'} onChange={(e) => { if (e.target.files?.length) addPhotos(e.target.files); e.target.value = ''; }} />
            </label>
            {!cancelled && <Button variant="outline" onClick={() => setEdit(true)}>{T('बदलें', 'Edit')}</Button>}
            {!cancelled && ev.status !== 'completed' && <Button variant="outline" busy={busy === 'done'} onClick={() => run('done', () => supabase.rpc('save_event', { p_org: org.id, p_id: ev.id, p: { ...ev, status: 'completed', capacity: ev.capacity ?? '' } }), T('संपन्न चिह्नित', 'Marked completed'))}>✓ {T('संपन्न हुआ', 'Mark completed')}</Button>}
            {!cancelled && <Button variant="ghost" className="text-red-600" onClick={() => { const r = prompt(T('रद्द करने का कारण (वैकल्पिक)', 'Reason (optional)')); if (r !== null) run('cancel', () => supabase.rpc('cancel_event', { p_id: ev.id, p_reason: r }), T('रद्द किया गया, सदस्यों को सूचना गई', 'Cancelled, members notified')); }}>{T('रद्द करें', 'Cancel event')}</Button>}
            <Button variant="ghost" className="text-red-600" onClick={async () => { if (!confirm(T('यह कार्यक्रम पूरी तरह हटाएँ?', 'Delete this event completely?'))) return; const { error } = await supabase.rpc('delete_event', { p_id: ev.id }); if (error) toast(errText(error, lang)); else nav('..', { relative: 'path' }); }}>{T('हटाएँ', 'Delete')}</Button>
          </div>
        </Card>
      )}

      {ev.minutes && (
        <Card className="grid gap-2">
          <p className="font-bold">📝 {T('कार्यवृत्त (मिनट्स)', 'Minutes')}</p>
          <p className="whitespace-pre-wrap leading-relaxed">{ev.minutes}</p>
        </Card>
      )}

      {photos.length > 0 && (
        <section className="grid gap-2">
          <p className="font-bold">📷 {T('फोटो', 'Photos')} ({photos.length})</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {photos.map((p) => (
              <div key={p.id} className="relative aspect-square overflow-hidden rounded-xl bg-canvas">
                {urls[p.path] && <button className="size-full" onClick={() => openExternal(urls[p.path])}><img src={urls[p.path]} alt="" className="size-full object-cover" loading="lazy" /></button>}
                {mgr && <button className="absolute right-1 top-1 grid size-7 place-items-center rounded-full bg-black/60 text-sm text-white"
                  onClick={async () => { if (confirm(T('फोटो हटाएँ?', 'Delete photo?'))) { await supabase.from('event_photos').delete().eq('id', p.id); await supabase.storage.from('org-media').remove([p.path]); st.reload(); } }}>✕</button>}
              </div>
            ))}
          </div>
        </section>
      )}

      {edit && <EventForm initial={ev} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); st.reload(); }} />}
      {qr && (
        <Modal open onClose={() => setQr(null)} title={T('उपस्थिति QR', 'Attendance QR')}>
          <div className="grid justify-items-center gap-3 text-center">
            <p className="text-muted">{T('सदस्य इसे फोन से स्कैन करें, या ऐप में नीचे वाला कोड डालें।', 'Members scan this, or type the code below in the app.')}</p>
            <div className="rounded-2xl bg-white p-3 ring-1 ring-line"><Qr value={`${siteUrl()}/#/org/${org.id}/events/${ev.id}?checkin=${qr}`} size={240} /></div>
            <p className="font-mono text-4xl font-extrabold tracking-[0.3em] text-brand">{qr}</p>
            <p className="text-xs text-muted">{T('कोड कार्यक्रम से 6 घंटे पहले से 12 घंटे बाद तक चलता है।', 'The code works from 6 hours before to 12 hours after the event.')}</p>
          </div>
        </Modal>
      )}
      {people && <AttendanceList ev={ev} onClose={() => { setPeople(false); st.reload(); }} />}
      {minutes !== null && (
        <Modal open onClose={() => setMinutes(null)} title={T('कार्यवृत्त (मिनट्स)', 'Minutes')} wide>
          <div className="grid grid-cols-1 gap-3">
            <Textarea rows={12} value={minutes} onChange={(e) => setMinutes(e.target.value)} placeholder={T('1. उपस्थित सदस्य…\n2. चर्चा के विषय…\n3. लिए गए निर्णय…\n4. अगली बैठक…', '1. Present…\n2. Topics…\n3. Decisions…\n4. Next meeting…')} />
            <Button busy={busy === 'min'} onClick={async () => { await run('min', () => supabase.rpc('save_minutes', { p_event: ev.id, p_minutes: minutes }), T('कार्यवृत्त सेव हुआ', 'Minutes saved')); setMinutes(null); }}>{T('सेव करें', 'Save')}</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function AttendanceList({ ev, onClose }) {
  const { lang, T } = useLang();
  const toast = useToast();
  const [q, setQ] = useState('');
  const list = useAsync(async () => {
    const { data, error } = await supabase.rpc('event_people', { p_event: ev.id });
    if (error) throw error;
    return data || [];
  }, [ev.id]);
  const toggle = async (p) => {
    const { error } = await supabase.rpc('mark_attendance', { p_event: ev.id, p_users: [p.user_id], p_attended: !p.attended });
    if (error) toast(errText(error, lang)); else list.reload();
  };
  const exportCsv = () => {
    const rows = [[T('नाम', 'Name'), T('पद', 'Post'), T('जिला', 'District'), T('जवाब', 'Reply'), T('उपस्थित', 'Attended'), T('समय', 'Time')],
      ...(list.data || []).map((p) => [p.full_name, p.designation, p.district, p.rsvp || '', p.attended ? 'हाँ' : 'नहीं', p.attended_at ? fmtDateTime(p.attended_at) : ''])];
    downloadBlob(new Blob([toCSV(rows)], { type: 'text/csv' }), `attendance-${ev.title.slice(0, 30)}.csv`);
  };
  const shown = (list.data || []).filter((p) => !q || `${p.full_name} ${p.designation || ''} ${p.district || ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal open onClose={onClose} title={T('उपस्थिति सूची', 'Attendance list')} wide>
      {list.error ? <Notice color="red" title={errText(list.error, lang)} /> : !list.data ? <Loading /> : (
        <div className="grid grid-cols-1 gap-3">
          <div className="flex gap-2"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={T('खोजें', 'Search')} /><Button variant="outline" onClick={exportCsv}>⬇ Excel</Button></div>
          <p className="text-sm text-muted">{T('नाम पर टैप करके उपस्थित / अनुपस्थित करें।', 'Tap a name to mark present / absent.')} ✓ {(list.data || []).filter((p) => p.attended).length} / {list.data.length}</p>
          <div className="grid max-h-[60vh] gap-1 overflow-y-auto">
            {shown.map((p) => (
              <button key={p.user_id} onClick={() => toggle(p)} className={cx('flex items-center gap-3 rounded-xl border p-2 text-left', p.attended ? 'border-emerald-300 bg-emerald-50' : 'border-line bg-white')}>
                <Avatar src={p.photo_url} name={p.full_name} size={40} />
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{p.full_name}</span><span className="block truncate text-xs text-muted">{[p.designation, p.district].filter(Boolean).join(' · ')}</span></span>
                {p.rsvp && <Badge color={RSVP[p.rsvp][0]}>{T(RSVP[p.rsvp][1], RSVP[p.rsvp][2])}</Badge>}
                <span className={cx('grid size-8 place-items-center rounded-full text-lg', p.attended ? 'bg-emerald-600 text-white' : 'bg-canvas text-muted')}>{p.attended ? '✓' : ''}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
