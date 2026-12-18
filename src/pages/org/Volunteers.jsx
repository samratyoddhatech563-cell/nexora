import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useLang } from '../../lib/i18n';
import { downloadBlob, errText, fmtDate, STATES, toCSV, todayISO } from '../../lib/util';
import { Avatar, Badge, Button, Card, Empty, Field, Input, Loading, Modal, Notice, Select, Textarea, useAsync, useToast } from '../../components/ui';
import { SearchBox, Tabs } from '../../components/orgkit';
import { useOrg } from './OrgShell';

const AVAIL = {
  weekdays: ['सप्ताह के दिनों में', 'Weekdays'], weekends: ['शनिवार-रविवार', 'Weekends'], evenings: ['शाम को', 'Evenings'],
  full_time: ['पूरा समय', 'Full time'], on_call: ['ज़रूरत पड़ने पर', 'When needed'],
};
const VST = { pending: ['amber', 'समीक्षा में', 'Under review'], active: ['green', 'सक्रिय', 'Active'], inactive: ['slate', 'निष्क्रिय', 'Inactive'], rejected: ['red', 'अस्वीकृत', 'Rejected'] };
const SKILLS = ['प्राथमिक चिकित्सा', 'शिक्षण', 'कंप्यूटर', 'ड्राइविंग', 'सोशल मीडिया', 'फोटोग्राफी', 'मंच संचालन', 'लेखन', 'कानूनी जानकारी', 'रक्तदान', 'आयोजन प्रबंधन', 'सर्वे'];
const VB = ({ v, T }) => <Badge color={VST[v][0]}>{T(VST[v][1], VST[v][2])}</Badge>;
const hrs = (n) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 1 });

export default function Volunteers() {
  const { can } = useOrg();
  const { T } = useLang();
  const mgr = can('volunteers');
  const [tab, setTab] = useState(mgr ? 'all' : 'me');
  if (!mgr) return <MyVolunteer />;
  return (
    <div>
      <Tabs value={tab} onChange={setTab} tabs={[['all', T('सभी स्वयंसेवक', 'All volunteers')], ['logs', T('घंटों की मंज़ूरी', 'Approve hours')], ['me', T('मेरा पंजीकरण', 'My registration')], ['policy', T('स्वयंसेवक नीति', 'Volunteer policy')]]} />
      {tab === 'all' && <AllVolunteers />}
      {tab === 'logs' && <PendingLogs />}
      {tab === 'me' && <MyVolunteer />}
      {tab === 'policy' && <Policy />}
    </div>
  );
}

function MyVolunteer() {
  const { org, me } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const [log, setLog] = useState(false);
  const st = useAsync(async () => {
    const { data } = await supabase.rpc('volunteer_summary', { p_org: org.id });
    const mine = (data || []).find((v) => v.user_id === me.user_id) || null;
    const logs = mine ? (await supabase.from('volunteer_logs').select('*').eq('volunteer_id', mine.volunteer_id).order('work_date', { ascending: false }).limit(100)).data || [] : [];
    return { v: mine, logs };
  }, [org.id]);
  if (st.loading && !st.data) return <Loading />;
  const { v, logs = [] } = st.data || {};

  if (!v || edit) {
    return (
      <div className="grid grid-cols-1 gap-4">
        {org.volunteer_policy && <Card className="bg-brand-soft/50"><p className="mb-1 font-bold">{T('स्वयंसेवक नीति', 'Volunteer policy')}</p><p className="whitespace-pre-wrap text-sm">{org.volunteer_policy}</p></Card>}
        <RegisterForm initial={v} onCancel={v ? () => setEdit(false) : null} onDone={() => { setEdit(false); st.reload(); toast(T('पंजीकरण भेजा गया', 'Registration sent')); }} />
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-4">
      <Card className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><p className="text-sm text-muted">{T('मेरी स्वयंसेवक स्थिति', 'My volunteer status')}</p><VB v={v.status} T={T} /></div>
          <Button size="sm" variant="outline" onClick={() => setEdit(true)}>{T('जानकारी बदलें', 'Edit details')}</Button>
        </div>
        {v.status === 'pending' && <Notice color="amber" title={T('आपका पंजीकरण संस्था की समीक्षा में है।', 'Your registration is being reviewed.')} />}
        <div className="grid grid-cols-2 gap-3 text-center">
          <div className="rounded-2xl bg-canvas p-3"><p className="text-3xl font-extrabold text-brand">{hrs(v.hours)}</p><p className="text-sm text-muted">{T('कुल सेवा-घंटे', 'Total hours')}</p></div>
          <div className="rounded-2xl bg-canvas p-3"><p className="text-3xl font-extrabold text-brand">{v.days}</p><p className="text-sm text-muted">{T('सेवा के दिन', 'Days served')}</p></div>
        </div>
        {v.skills?.length > 0 && <div className="flex flex-wrap gap-1.5">{v.skills.map((s) => <Badge key={s} color="brand">{s}</Badge>)}</div>}
        {v.status === 'active' && <Button onClick={() => setLog(true)}>＋ {T('आज की सेवा दर्ज करें', 'Log my service')}</Button>}
      </Card>
      <section className="grid gap-2">
        <p className="text-lg font-bold">{T('मेरी सेवा का रिकॉर्ड', 'My service record')}</p>
        {!logs.length ? <Empty title={T('अभी कोई प्रविष्टि नहीं', 'No entries yet')} /> : logs.map((l) => (
          <Card key={l.id} className="flex items-center gap-3 p-3">
            <div className="grid size-14 shrink-0 place-items-center rounded-xl bg-brand-soft text-center text-brand"><span className="text-lg font-extrabold leading-none">{hrs(l.hours)}</span><span className="text-[10px]">{T('घंटे', 'hrs')}</span></div>
            <div className="min-w-0 flex-1"><p className="font-semibold">{l.activity}</p><p className="text-xs text-muted">{fmtDate(l.work_date)}{l.review_note ? ` · ${l.review_note}` : ''}</p></div>
            <Badge color={l.status === 'approved' ? 'green' : l.status === 'rejected' ? 'red' : 'amber'}>{l.status === 'approved' ? T('मंज़ूर', 'Approved') : l.status === 'rejected' ? T('अस्वीकार', 'Rejected') : T('बाकी', 'Pending')}</Badge>
          </Card>
        ))}
      </section>
      {log && <LogHours onClose={() => setLog(false)} onDone={() => { setLog(false); st.reload(); toast(T('दर्ज हुआ, मंज़ूरी के बाद जुड़ेगा', 'Saved — counts after approval')); }} />}
      {st.error && <Notice color="red" title={errText(st.error, lang)} />}
    </div>
  );
}

function RegisterForm({ initial, onDone, onCancel }) {
  const { org, me } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const [f, setF] = useState({
    skills: initial?.skills || [], availability: initial?.availability || 'weekends', days_per_month: initial?.days_per_month ?? 4,
    area_state: initial?.area_state || me.state || '', area_district: initial?.area_district || me.district || '', area_block: initial?.area_block || me.block || '',
    about: initial?.about || '', emergency_contact: initial?.emergency_contact || '',
  });
  const [extra, setExtra] = useState('');
  const [agree, setAgree] = useState(!!initial);
  const [busy, setBusy] = useState(false);
  const toggle = (s) => setF({ ...f, skills: f.skills.includes(s) ? f.skills.filter((x) => x !== s) : [...f.skills, s] });
  const save = async () => {
    setBusy(true);
    const skills = [...new Set([...f.skills, ...extra.split(',').map((x) => x.trim()).filter(Boolean)])];
    const { error } = await supabase.rpc('register_volunteer', { p_org: org.id, p: { ...f, skills, days_per_month: String(f.days_per_month ?? '') } });
    setBusy(false);
    if (error) return toast(errText(error, lang));
    onDone();
  };
  return (
    <Card className="grid gap-4">
      <div><p className="text-xl font-extrabold">{initial ? T('स्वयंसेवक जानकारी', 'Volunteer details') : T('स्वयंसेवक बनें 🙌', 'Become a volunteer 🙌')}</p>
        <p className="text-sm text-muted">{T('अपना समय और हुनर संस्था के काम में दें। सेवा के घंटे दर्ज होंगे और प्रमाण पत्र मिल सकेगा।', 'Give your time and skills. Hours are recorded and you can get a certificate.')}</p></div>
      <div className="grid grid-cols-1 gap-2">
        <p className="font-semibold">{T('आपके हुनर', 'Your skills')}</p>
        <div className="flex flex-wrap gap-2">
          {SKILLS.map((s) => <button key={s} type="button" onClick={() => toggle(s)} className={`rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ${f.skills.includes(s) ? 'bg-brand text-white ring-brand' : 'bg-white ring-line'}`}>{s}</button>)}
        </div>
        <Input value={extra} onChange={(e) => setExtra(e.target.value)} placeholder={T('और हुनर (कॉमा से अलग करें)', 'Other skills (comma separated)')} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={T('कब समय दे सकते हैं?', 'When are you available?')}><Select value={f.availability} onChange={(e) => setF({ ...f, availability: e.target.value })} options={Object.entries(AVAIL).map(([k, v]) => [k, T(...v)])} /></Field>
        <Field label={T('महीने में लगभग कितने दिन?', 'About how many days a month?')}><Input type="number" min="0" max="31" value={f.days_per_month} onChange={(e) => setF({ ...f, days_per_month: e.target.value })} /></Field>
        <Field label={T('राज्य', 'State')}><Select value={f.area_state} onChange={(e) => setF({ ...f, area_state: e.target.value })} placeholder={T('चुनें', 'Choose')} options={STATES} /></Field>
        <Field label={T('जिला', 'District')}><Input value={f.area_district} onChange={(e) => setF({ ...f, area_district: e.target.value })} /></Field>
        <Field label={T('ब्लॉक / तहसील', 'Block / tehsil')}><Input value={f.area_block} onChange={(e) => setF({ ...f, area_block: e.target.value })} /></Field>
        <Field label={T('आपात संपर्क (नाम, नंबर)', 'Emergency contact (name, number)')}><Input value={f.emergency_contact} onChange={(e) => setF({ ...f, emergency_contact: e.target.value })} /></Field>
      </div>
      <Field label={T('अपने बारे में (वैकल्पिक)', 'About you (optional)')}><Textarea rows={3} value={f.about} onChange={(e) => setF({ ...f, about: e.target.value })} maxLength={2000} /></Field>
      {!initial && <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-5" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> {T('मैं संस्था की स्वयंसेवक नीति मानूँगा/मानूँगी। मेरी सेवा निःशुल्क और स्वैच्छिक है।', 'I will follow the volunteer policy. My service is free and voluntary.')}</label>}
      <div className="flex gap-2">
        <Button className="flex-1" busy={busy} disabled={!agree} onClick={save}>{initial ? T('सेव करें', 'Save') : T('पंजीकरण भेजें', 'Register')}</Button>
        {onCancel && <Button variant="outline" onClick={onCancel}>{T('रद्द', 'Cancel')}</Button>}
      </div>
    </Card>
  );
}

function LogHours({ volunteer, onClose, onDone }) {
  const { org } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const [f, setF] = useState({ work_date: todayISO(), hours: '2', activity: '', event_id: '' });
  const [busy, setBusy] = useState(false);
  const events = useAsync(async () => (await supabase.from('events').select('id, title, starts_at').eq('org_id', org.id).lte('starts_at', new Date().toISOString()).order('starts_at', { ascending: false }).limit(30)).data || [], [org.id]);
  const save = async () => {
    setBusy(true);
    const { error } = await supabase.rpc('log_volunteer_hours', { p_org: org.id, p: { ...f, volunteer_id: volunteer?.volunteer_id || '' } });
    setBusy(false);
    if (error) return toast(errText(error, lang));
    onDone();
  };
  return (
    <Modal open onClose={onClose} title={volunteer ? `${T('सेवा दर्ज करें', 'Log service')} · ${volunteer.full_name}` : T('सेवा दर्ज करें', 'Log service')}>
      <div className="grid grid-cols-1 gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label={T('तारीख', 'Date')}><Input type="date" max={todayISO()} value={f.work_date} onChange={(e) => setF({ ...f, work_date: e.target.value })} /></Field>
          <Field label={T('घंटे', 'Hours')}><Input type="number" min="0.5" max="24" step="0.5" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} /></Field>
        </div>
        <Field label={T('क्या सेवा की?', 'What did you do?')} required><Textarea rows={3} value={f.activity} onChange={(e) => setF({ ...f, activity: e.target.value })} placeholder={T('जैसे: रक्तदान शिविर में पंजीकरण संभाला', 'e.g. Handled registration at the blood donation camp')} /></Field>
        {events.data?.length > 0 && <Field label={T('किस कार्यक्रम में? (वैकल्पिक)', 'Which event? (optional)')}><Select value={f.event_id} onChange={(e) => setF({ ...f, event_id: e.target.value })} placeholder="—" options={events.data.map((e) => [e.id, `${e.title} (${fmtDate(e.starts_at)})`])} /></Field>}
        <Button busy={busy} onClick={save}>{T('दर्ज करें', 'Save')}</Button>
      </div>
    </Modal>
  );
}

function AllVolunteers() {
  const { org, can } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('');
  const [log, setLog] = useState(null);
  const [open, setOpen] = useState(null);
  const st = useAsync(async () => {
    const [{ data, error }, { data: team }] = await Promise.all([supabase.rpc('volunteer_summary', { p_org: org.id }), supabase.rpc('org_team', { p_org: org.id })]);
    if (error) throw error;
    const mid = Object.fromEntries((team || []).map((m) => [m.user_id, m.member_id]));
    return (data || []).map((v) => ({ ...v, member_id: mid[v.user_id] }));
  }, [org.id]);
  const list = (st.data || []).filter((v) => (!filter || v.status === filter)
    && (!q || `${v.full_name} ${v.skills.join(' ')} ${v.area_district || ''} ${v.area_block || ''}`.toLowerCase().includes(q.toLowerCase())));
  const act = async (v, status) => {
    const { error } = await supabase.rpc('review_volunteer', { p_id: v.volunteer_id, p_status: status, p_note: null });
    if (error) toast(errText(error, lang)); else { setOpen(null); st.reload(); }
  };
  const cert = (v) => nav(`../letters?member=${v.member_id}&type=volunteer_cert&hours=${hrs(v.hours)}&days=${v.days}&from=${v.first_day || ''}&to=${v.last_day || ''}`);
  const exportCsv = () => downloadBlob(new Blob([toCSV([
    ['नाम', 'सदस्य ID', 'स्थिति', 'हुनर', 'उपलब्धता', 'जिला', 'ब्लॉक', 'कुल घंटे', 'दिन', 'आपात संपर्क'],
    ...(st.data || []).map((v) => [v.full_name, v.member_code, T(VST[v.status][1], VST[v.status][2]), v.skills.join(', '), v.availability ? T(...AVAIL[v.availability]) : '', v.area_district, v.area_block, hrs(v.hours), v.days, v.emergency_contact]),
  ])], { type: 'text/csv' }), 'volunteers.csv');
  const total = (st.data || []).filter((v) => v.status === 'active');

  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="grid grid-cols-3 gap-2 text-center">
        <Card className="p-2"><p className="text-2xl font-extrabold text-brand">{total.length}</p><p className="text-xs text-muted">{T('सक्रिय', 'Active')}</p></Card>
        <Card className="p-2"><p className="text-2xl font-extrabold text-amber-600">{(st.data || []).filter((v) => v.status === 'pending').length}</p><p className="text-xs text-muted">{T('समीक्षा बाकी', 'To review')}</p></Card>
        <Card className="p-2"><p className="text-2xl font-extrabold text-emerald-600">{hrs(total.reduce((a, v) => a + Number(v.hours), 0))}</p><p className="text-xs text-muted">{T('कुल घंटे', 'Total hours')}</p></Card>
      </div>
      <SearchBox value={q} onChange={setQ} placeholder={T('नाम, हुनर, जिला', 'Name, skill, district')} />
      <div className="flex gap-2">
        <div className="flex-1"><Select value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={T('सभी स्थिति', 'All statuses')} options={Object.entries(VST).map(([k, v]) => [k, T(v[1], v[2])])} /></div>
        <Button variant="outline" onClick={exportCsv}>⬇ Excel</Button>
      </div>
      {st.loading && !st.data ? <Loading /> : !list.length ? <Empty title={T('अभी कोई स्वयंसेवक नहीं', 'No volunteers yet')}>{T('सदस्य “स्वयंसेवक” टैब से पंजीकरण कर सकते हैं।', 'Members can register from the Volunteers tab.')}</Empty> : list.map((v) => (
        <button key={v.volunteer_id} onClick={() => setOpen(v)} className="flex items-center gap-3 rounded-2xl border border-line bg-white p-3 text-left shadow-sm hover:shadow">
          <Avatar src={v.photo_url} name={v.full_name} size={48} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2"><span className="truncate font-bold">{v.full_name}</span><VB v={v.status} T={T} /></span>
            <span className="block truncate text-sm text-muted">{[v.skills.slice(0, 3).join(', '), v.area_district].filter(Boolean).join(' · ')}</span>
          </span>
          <span className="text-right"><span className="block text-lg font-extrabold text-brand">{hrs(v.hours)}</span><span className="text-xs text-muted">{T('घंटे', 'hrs')}</span>{v.pending_logs > 0 && <span className="block text-xs font-semibold text-amber-600">+{v.pending_logs} {T('बाकी', 'pending')}</span>}</span>
        </button>
      ))}
      {open && (
        <Modal open onClose={() => setOpen(null)} title={open.full_name}>
          <div className="grid grid-cols-1 gap-3">
            <div className="flex items-center gap-2"><VB v={open.status} T={T} /><span className="text-sm text-muted">{open.member_code} · {open.designation}</span></div>
            <div className="grid grid-cols-2 gap-2 text-center"><div className="rounded-xl bg-canvas p-2"><b className="text-xl">{hrs(open.hours)}</b><p className="text-xs">{T('घंटे', 'hours')}</p></div><div className="rounded-xl bg-canvas p-2"><b className="text-xl">{open.days}</b><p className="text-xs">{T('दिन', 'days')}</p></div></div>
            {open.skills.length > 0 && <div className="flex flex-wrap gap-1.5">{open.skills.map((s) => <Badge key={s} color="brand">{s}</Badge>)}</div>}
            <p className="text-sm">{open.availability && `🕒 ${T(...AVAIL[open.availability])}`}{open.days_per_month ? ` · ${open.days_per_month} ${T('दिन/माह', 'days/month')}` : ''}</p>
            <p className="text-sm">📍 {[open.area_block, open.area_district, open.area_state].filter(Boolean).join(', ') || '—'}</p>
            {open.emergency_contact && <p className="text-sm">🆘 {open.emergency_contact}</p>}
            {open.about && <p className="whitespace-pre-wrap rounded-xl bg-canvas p-2 text-sm">{open.about}</p>}
            <div className="flex flex-wrap gap-2">
              {open.status !== 'active' && <Button variant="success" onClick={() => act(open, 'active')}>✓ {T('स्वीकार / सक्रिय', 'Approve / activate')}</Button>}
              {open.status === 'pending' && <Button variant="outline" className="text-red-600" onClick={() => act(open, 'rejected')}>{T('अस्वीकार', 'Reject')}</Button>}
              {open.status === 'active' && <Button variant="outline" onClick={() => { setLog(open); setOpen(null); }}>＋ {T('घंटे जोड़ें', 'Add hours')}</Button>}
              {open.status === 'active' && <Button variant="ghost" onClick={() => act(open, 'inactive')}>{T('निष्क्रिय करें', 'Deactivate')}</Button>}
              {can('documents') && open.member_id && Number(open.hours) > 0 && <Button variant="soft" onClick={() => cert(open)}>🏅 {T('प्रमाण पत्र बनाएँ', 'Make certificate')}</Button>}
            </div>
          </div>
        </Modal>
      )}
      {log && <LogHours volunteer={log} onClose={() => setLog(null)} onDone={() => { setLog(null); st.reload(); toast(T('घंटे जोड़े गए', 'Hours added')); }} />}
    </div>
  );
}

function PendingLogs() {
  const { org } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const st = useAsync(async () => {
    const [{ data, error }, { data: team }] = await Promise.all([
      supabase.from('volunteer_logs').select('*, volunteers(user_id)').eq('org_id', org.id).eq('status', 'pending').order('work_date', { ascending: false }).limit(300),
      supabase.rpc('org_team', { p_org: org.id }),
    ]);
    if (error) throw error;
    const ppl = Object.fromEntries((team || []).map((m) => [m.user_id, m]));
    return (data || []).map((l) => ({ ...l, who: ppl[l.volunteers?.user_id] || {} }));
  }, [org.id]);
  const act = async (l, s) => {
    const note = s === 'rejected' ? prompt(T('कारण (वैकल्पिक)', 'Reason (optional)')) : null;
    if (s === 'rejected' && note === null) return;
    const { error } = await supabase.rpc('review_volunteer_log', { p_id: l.id, p_status: s, p_note: note });
    if (error) toast(errText(error, lang)); else st.reload();
  };
  const all = async () => {
    for (const l of st.data || []) await supabase.rpc('review_volunteer_log', { p_id: l.id, p_status: 'approved', p_note: null });
    st.reload(); toast(T('सभी मंज़ूर', 'All approved'));
  };
  return (
    <div className="grid grid-cols-1 gap-2">
      {st.data?.length > 1 && <div className="flex justify-end"><Button variant="success" size="sm" onClick={all}>✓ {T('सभी मंज़ूर करें', 'Approve all')} ({st.data.length})</Button></div>}
      {st.loading && !st.data ? <Loading /> : !st.data?.length ? <Empty title={T('कोई प्रविष्टि मंज़ूरी के लिए बाकी नहीं', 'Nothing waiting for approval')} /> : st.data.map((l) => (
        <Card key={l.id} className="grid gap-2 p-3">
          <div className="flex items-center gap-3">
            <Avatar src={l.who.photo_url} name={l.who.full_name || '?'} size={40} />
            <div className="min-w-0 flex-1"><p className="truncate font-bold">{l.who.full_name}</p><p className="text-xs text-muted">{fmtDate(l.work_date)} · <b>{hrs(l.hours)} {T('घंटे', 'hours')}</b></p></div>
          </div>
          <p>{l.activity}</p>
          <div className="flex gap-2"><Button size="sm" variant="success" onClick={() => act(l, 'approved')}>✓ {T('मंज़ूर', 'Approve')}</Button><Button size="sm" variant="outline" onClick={() => act(l, 'rejected')}>{T('अस्वीकार', 'Reject')}</Button></div>
        </Card>
      ))}
    </div>
  );
}

function Policy() {
  const { org, reload } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const [text, setText] = useState(org.volunteer_policy || T(
    '1. स्वयंसेवा पूरी तरह निःशुल्क और स्वैच्छिक है।\n2. स्वयंसेवक संस्था के नियमों, अनुशासन और गरिमा का पालन करेंगे।\n3. किसी से कोई पैसा या उपहार नहीं लेंगे।\n4. सेवा के घंटे सही-सही दर्ज करेंगे।\n5. महिलाओं, बच्चों और बुज़ुर्गों के साथ सम्मानजनक व्यवहार करेंगे।\n6. संस्था की जानकारी बिना अनुमति बाहर साझा नहीं करेंगे।',
    '1. Volunteering is free and voluntary.\n2. Follow the organization\'s rules and discipline.\n3. Never accept money or gifts.\n4. Log hours honestly.\n5. Treat everyone with respect.\n6. Do not share organization information without permission.'));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const { error } = await supabase.rpc('set_volunteer_policy', { p_org: org.id, p_text: text });
    setBusy(false);
    if (error) return toast(errText(error, lang));
    toast(T('नीति सेव हुई', 'Policy saved')); reload();
  };
  return (
    <Card className="grid gap-3">
      <p className="text-sm text-muted">{T('यह नीति स्वयंसेवक पंजीकरण के समय सदस्यों को दिखेगी।', 'Members see this policy when they register as volunteers.')}</p>
      <Textarea rows={12} value={text} onChange={(e) => setText(e.target.value)} maxLength={5000} />
      <Button busy={busy} onClick={save}>{T('सेव करें', 'Save')}</Button>
    </Card>
  );
}
