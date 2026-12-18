import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLang } from '../../lib/i18n';
import { errText, fmtDate } from '../../lib/util';
import { openExternal } from '../../lib/native';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, Notice, Select, Textarea, cx, useAsync, useToast } from '../../components/ui';
import { AttachPicker, Attachments, TargetFields, Tabs, fmtDateTime, fromLocalInput, isPast, targetText, toLocalInput, useHomeCounts } from '../../components/orgkit';
import { useOrg } from './OrgShell';

const CATS = {
  general: ['slate', 'सामान्य', 'General'], announcement: ['blue', 'घोषणा', 'Announcement'], urgent: ['red', 'ज़रूरी', 'Urgent'],
  event: ['green', 'कार्यक्रम', 'Event'], circular: ['amber', 'परिपत्र', 'Circular'],
};
const FB_KIND = { suggestion: ['blue', 'सुझाव', 'Suggestion'], complaint: ['red', 'शिकायत', 'Complaint'], feedback: ['green', 'प्रतिक्रिया', 'Feedback'] };
const FB_STATUS = { open: ['amber', 'खुली', 'Open'], in_progress: ['blue', 'कार्यवाही में', 'In progress'], resolved: ['green', 'हल हुई', 'Resolved'], closed: ['slate', 'बंद', 'Closed'] };
const B = ({ map, v, T }) => { const x = map[v] || ['slate', v, v]; return <Badge color={x[0]}>{T(x[1], x[2])}</Badge>; };

export default function Notices() {
  const { org, can } = useOrg();
  const { T } = useLang();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'notices';
  const [tick, setTick] = useState(0);
  const c = useHomeCounts(org.id, `${tab}${tick}`);
  const bump = () => setTick((t) => t + 1);
  return (
    <div>
      <Tabs value={tab} onChange={(k) => setParams(k === 'notices' ? {} : { tab: k }, { replace: true })} tabs={[
        ['notices', T('सूचनाएँ', 'Notices'), c.notices_unread],
        ['surveys', T('सर्वे / राय', 'Surveys'), c.surveys_open],
        ['feedback', T('सुझाव / शिकायत', 'Suggestions / complaints'), can('notices') ? c.feedback_open : 0],
      ]} />
      {tab === 'notices' && <NoticeBoard onChange={bump} />}
      {tab === 'surveys' && <Surveys onChange={bump} />}
      {tab === 'feedback' && <Feedback onChange={bump} />}
    </div>
  );
}

// ---------------------------------------------------------------- Notices
function NoticeBoard({ onChange }) {
  const { org, can } = useOrg();
  const { user } = useAuth();
  const { T } = useLang();
  const mgr = can('notices');
  const [open, setOpen] = useState(null);
  const [edit, setEdit] = useState(null);
  const list = useAsync(async () => {
    const { data, error } = await supabase.from('notices').select('*, notice_reads(user_id)').eq('org_id', org.id)
      .order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(150);
    if (error) throw error;
    return (data || []).filter((n) => mgr || !isPast(n.expires_at));
  }, [org.id]);

  const view = async (n) => {
    setOpen(n);
    if (!n.notice_reads.some((r) => r.user_id === user.id)) {
      await supabase.rpc('mark_notice_read', { p_id: n.id });
      list.reload(); onChange();
    }
  };

  return (
    <div className="grid grid-cols-1 gap-3">
      {mgr && <div className="flex justify-end"><Button onClick={() => setEdit({})}>＋ {T('नई सूचना', 'New notice')}</Button></div>}
      {list.loading && !list.data ? <Loading /> : !list.data?.length ? (
        <Empty title={T('अभी कोई सूचना नहीं', 'No notices yet')}>{mgr ? T('ऊपर “नई सूचना” से सभी सदस्यों को सूचना भेजें।', 'Use “New notice” to inform members.') : T('संस्था की सूचनाएँ यहाँ दिखेंगी।', 'Organization notices will appear here.')}</Empty>
      ) : list.data.map((n) => {
        const read = n.notice_reads.some((r) => r.user_id === user.id);
        return (
          <button key={n.id} onClick={() => view(n)} className={cx('rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:shadow', n.category === 'urgent' ? 'border-red-300' : 'border-line')}>
            <div className="mb-1 flex flex-wrap items-center gap-2">
              {n.pinned && <span title="pinned">📌</span>}
              <B map={CATS} v={n.category} T={T} />
              {!read && <span className="size-2.5 rounded-full bg-emerald-500" />}
              {isPast(n.expires_at) && <Badge color="slate">{T('समाप्त', 'Expired')}</Badge>}
              <span className="ml-auto text-xs text-muted">{fmtDateTime(n.created_at)}</span>
            </div>
            <p className={cx('text-lg leading-snug', read ? 'font-semibold' : 'font-extrabold')}>{n.title}</p>
            {n.body && <p className="mt-1 line-clamp-2 text-sm text-muted">{n.body}</p>}
            <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted">
              <span>👥 {targetText(n, T)}</span>
              {n.attachments?.length > 0 && <span>📎 {n.attachments.length}</span>}
              {mgr && <span>👁 {T('पढ़ा', 'Read by')} {n.notice_reads.length}</span>}
            </div>
          </button>
        );
      })}
      {open && <NoticeView n={open} mgr={mgr} onClose={() => setOpen(null)} onEdit={() => { setEdit(open); setOpen(null); }}
        onDeleted={() => { setOpen(null); list.reload(); onChange(); }} />}
      {edit && <NoticeForm initial={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload(); onChange(); }} />}
    </div>
  );
}

function NoticeView({ n, mgr, onClose, onEdit, onDeleted }) {
  const { org } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const share = () => openExternal(`https://wa.me/?text=${encodeURIComponent(`*${org.name}*\n\n*${n.title}*\n${n.body || ''}`)}`);
  const del = async () => {
    if (!confirm(T('यह सूचना हटाएँ?', 'Delete this notice?'))) return;
    const { error } = await supabase.rpc('delete_notice', { p_id: n.id });
    if (error) toast(errText(error, lang)); else onDeleted();
  };
  return (
    <Modal open onClose={onClose} title={T('सूचना', 'Notice')} wide>
      <div className="grid grid-cols-1 gap-4">
        <div className="flex flex-wrap items-center gap-2"><B map={CATS} v={n.category} T={T} /><span className="text-sm text-muted">{fmtDateTime(n.created_at)}</span></div>
        <h2 className="text-2xl font-extrabold leading-snug">{n.title}</h2>
        {n.body && <p className="whitespace-pre-wrap text-[17px] leading-relaxed">{n.body}</p>}
        <Attachments items={n.attachments} />
        <p className="text-sm text-muted">👥 {targetText(n, T)}{n.expires_at ? ` · ${T('समाप्ति', 'Expires')}: ${fmtDate(n.expires_at)}` : ''}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="success" onClick={share}>WhatsApp {T('पर भेजें', 'share')}</Button>
          {mgr && <Button variant="outline" onClick={onEdit}>{T('बदलें', 'Edit')}</Button>}
          {mgr && <Button variant="ghost" className="text-red-600" onClick={del}>{T('हटाएँ', 'Delete')}</Button>}
        </div>
      </div>
    </Modal>
  );
}

function NoticeForm({ initial, onClose, onSaved }) {
  const { org } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const isNew = !initial.id;
  const [f, setF] = useState({ title: '', body: '', category: 'general', pinned: false, attachments: [], target_level: '', target_state: '', target_district: '', ...initial,
    expires_at: initial.expires_at ? toLocalInput(initial.expires_at).slice(0, 10) : '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = async () => {
    setBusy(true);
    const p = { ...f, expires_at: f.expires_at ? new Date(f.expires_at + 'T23:59:59').toISOString() : '' };
    delete p.notice_reads;
    const { error } = await supabase.rpc('save_notice', { p_org: org.id, p_id: initial.id || null, p });
    setBusy(false);
    if (error) return toast(errText(error, lang));
    toast(isNew ? T('सूचना भेज दी गई', 'Notice posted') : T('सूचना बदल दी गई', 'Notice updated'));
    onSaved();
  };
  return (
    <Modal open onClose={onClose} title={isNew ? T('नई सूचना', 'New notice') : T('सूचना बदलें', 'Edit notice')} wide>
      <div className="grid grid-cols-1 gap-4">
        <Field label={T('शीर्षक', 'Title')} required><Input value={f.title} onChange={set('title')} maxLength={200} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={T('प्रकार', 'Type')}><Select value={f.category} onChange={set('category')} options={Object.entries(CATS).map(([k, v]) => [k, T(v[1], v[2])])} /></Field>
          <Field label={T('समाप्ति तारीख (वैकल्पिक)', 'Expiry date (optional)')}><Input type="date" value={f.expires_at} onChange={set('expires_at')} /></Field>
        </div>
        <Field label={T('विवरण', 'Details')}><Textarea rows={7} value={f.body} onChange={set('body')} maxLength={10000} /></Field>
        <AttachPicker orgId={org.id} module="notices" value={f.attachments} onChange={(a) => setF({ ...f, attachments: a })} />
        {isNew ? <TargetFields value={f} onChange={setF} /> : <p className="text-sm text-muted">👥 {targetText(f, T)}</p>}
        <label className="flex items-center gap-2 font-semibold"><input type="checkbox" className="size-5" checked={f.pinned} onChange={set('pinned')} /> 📌 {T('ऊपर पिन करें', 'Pin to top')}</label>
        {isNew && <Notice color="blue" title={T('भेजते ही चुने गए सभी सदस्यों को ऐप में सूचना जाएगी।', 'Selected members are notified in the app as soon as you post.')} />}
        <Button busy={busy} onClick={save}>{isNew ? T('सूचना भेजें', 'Post notice') : T('सेव करें', 'Save')}</Button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Surveys
function Surveys({ onChange }) {
  const { org, can } = useOrg();
  const { user } = useAuth();
  const { lang, T } = useLang();
  const toast = useToast();
  const mgr = can('notices');
  const [fill, setFill] = useState(null);
  const [results, setResults] = useState(null);
  const [create, setCreate] = useState(false);
  const list = useAsync(async () => {
    const { data, error } = await supabase.from('surveys').select('*, survey_responses(user_id)').eq('org_id', org.id).order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    return data || [];
  }, [org.id]);
  const closed = (s) => s.status === 'closed' || isPast(s.closes_at);
  const act = async (s, del) => {
    if (!confirm(del ? T('सर्वे और उसके सभी जवाब हटाएँ?', 'Delete survey and all answers?') : T('सर्वे बंद करें?', 'Close the survey?'))) return;
    const { error } = await supabase.rpc('close_survey', { p_id: s.id, p_delete: del });
    if (error) toast(errText(error, lang)); else { list.reload(); onChange(); }
  };
  return (
    <div className="grid grid-cols-1 gap-3">
      {mgr && <div className="flex justify-end"><Button onClick={() => setCreate(true)}>＋ {T('नया सर्वे', 'New survey')}</Button></div>}
      {list.loading && !list.data ? <Loading /> : !list.data?.length ? <Empty title={T('अभी कोई सर्वे नहीं', 'No surveys yet')} /> : list.data.map((s) => {
        const done = s.survey_responses.some((r) => r.user_id === user.id);
        return (
          <Card key={s.id} className="grid gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {closed(s) ? <Badge color="slate">{T('बंद', 'Closed')}</Badge> : <Badge color="green">{T('खुला', 'Open')}</Badge>}
              {s.anonymous && <Badge color="blue">{T('गुमनाम', 'Anonymous')}</Badge>}
              {done && <Badge color="green">✓ {T('आपने जवाब दिया', 'You answered')}</Badge>}
              <span className="ml-auto text-xs text-muted">{fmtDate(s.created_at)}</span>
            </div>
            <p className="text-lg font-bold">{s.title}</p>
            {s.description && <p className="text-sm text-muted">{s.description}</p>}
            <p className="text-xs text-muted">{s.questions.length} {T('सवाल', 'questions')} · 👥 {targetText(s, T)}{s.closes_at ? ` · ${T('अंतिम तिथि', 'Closes')} ${fmtDateTime(s.closes_at)}` : ''}</p>
            <div className="flex flex-wrap gap-2">
              {!done && !closed(s) && <Button size="sm" onClick={() => setFill(s)}>{T('जवाब दें', 'Answer')}</Button>}
              {mgr && <Button size="sm" variant="soft" onClick={() => setResults(s)}>{T('नतीजे देखें', 'See results')}</Button>}
              {mgr && !closed(s) && <Button size="sm" variant="outline" onClick={() => act(s, false)}>{T('बंद करें', 'Close')}</Button>}
              {mgr && <Button size="sm" variant="ghost" className="text-red-600" onClick={() => act(s, true)}>{T('हटाएँ', 'Delete')}</Button>}
            </div>
          </Card>
        );
      })}
      {fill && <SurveyFill s={fill} onClose={() => setFill(null)} onDone={() => { setFill(null); list.reload(); onChange(); }} />}
      {results && <SurveyResults s={results} onClose={() => setResults(null)} />}
      {create && <SurveyForm onClose={() => setCreate(false)} onSaved={() => { setCreate(false); list.reload(); onChange(); }} />}
    </div>
  );
}

function SurveyFill({ s, onClose, onDone }) {
  const { lang, T } = useLang();
  const toast = useToast();
  const [a, setA] = useState({});
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    const { error } = await supabase.rpc('submit_survey', { p_id: s.id, p_answers: a });
    setBusy(false);
    if (error) return toast(errText(error, lang));
    toast(T('धन्यवाद! आपका जवाब दर्ज हुआ', 'Thank you! Your answer was recorded'));
    onDone();
  };
  return (
    <Modal open onClose={onClose} title={s.title} wide>
      <div className="grid gap-5">
        {s.description && <p className="text-muted">{s.description}</p>}
        {s.anonymous && <Notice color="blue" title={T('यह सर्वे गुमनाम है — आपका नाम किसी को नहीं दिखेगा।', 'This survey is anonymous — your name is not shown to anyone.')} />}
        {s.questions.map((q, i) => (
          <div key={q.id} className="grid gap-2">
            <p className="font-bold">{i + 1}. {q.text}{q.required && <span className="text-red-600"> *</span>}</p>
            {q.type === 'single' && q.options.map((o) => (
              <label key={o} className={cx('flex cursor-pointer items-center gap-3 rounded-xl border p-3', a[q.id] === o ? 'border-brand bg-brand-soft' : 'border-line')}>
                <input type="radio" name={q.id} className="size-5" checked={a[q.id] === o} onChange={() => setA({ ...a, [q.id]: o })} /> {o}
              </label>
            ))}
            {q.type === 'multi' && q.options.map((o) => {
              const cur = a[q.id] || [];
              const on = cur.includes(o);
              return (
                <label key={o} className={cx('flex cursor-pointer items-center gap-3 rounded-xl border p-3', on ? 'border-brand bg-brand-soft' : 'border-line')}>
                  <input type="checkbox" className="size-5" checked={on} onChange={() => setA({ ...a, [q.id]: on ? cur.filter((x) => x !== o) : [...cur, o] })} /> {o}
                </label>
              );
            })}
            {q.type === 'rating' && (
              <div className="flex gap-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" onClick={() => setA({ ...a, [q.id]: n })} className={cx('grid size-12 place-items-center rounded-xl text-2xl', (a[q.id] || 0) >= n ? 'bg-amber-100 text-amber-500' : 'bg-canvas text-slate-300')}>★</button>
                ))}
              </div>
            )}
            {q.type === 'text' && <Textarea rows={3} maxLength={2000} value={a[q.id] || ''} onChange={(e) => setA({ ...a, [q.id]: e.target.value })} />}
          </div>
        ))}
        <Button busy={busy} onClick={submit}>{T('जवाब भेजें', 'Submit answers')}</Button>
      </div>
    </Modal>
  );
}

function SurveyResults({ s, onClose }) {
  const { lang, T } = useLang();
  const r = useAsync(async () => {
    const { data, error } = await supabase.rpc('survey_results', { p_id: s.id });
    if (error) throw error;
    return data;
  }, [s.id]);
  const d = r.data;
  return (
    <Modal open onClose={onClose} title={T('नतीजे', 'Results') + ' · ' + s.title} wide>
      {r.error ? <Notice color="red" title={errText(r.error, lang)} /> : !d ? <Loading /> : (
        <div className="grid gap-5">
          <div className="grid grid-cols-2 gap-3">
            <Card className="text-center"><p className="text-3xl font-extrabold text-brand">{d.total}</p><p className="text-sm text-muted">{T('जवाब मिले', 'Responses')}</p></Card>
            <Card className="text-center"><p className="text-3xl font-extrabold">{d.eligible ? Math.round((d.total / d.eligible) * 100) : 0}%</p><p className="text-sm text-muted">{T(`${d.eligible} सदस्यों में से`, `of ${d.eligible} members`)}</p></Card>
          </div>
          {d.questions.map((q, i) => (
            <div key={q.id} className="grid gap-2">
              <p className="font-bold">{i + 1}. {q.text}</p>
              {(q.type === 'single' || q.type === 'multi') && q.options.map((o) => {
                const n = q.counts?.[o] || 0;
                const pct = d.total ? Math.round((n / d.total) * 100) : 0;
                return (
                  <div key={o} className="grid gap-1">
                    <div className="flex justify-between text-sm"><span>{o}</span><span className="font-semibold">{n} ({pct}%)</span></div>
                    <div className="h-3 overflow-hidden rounded-full bg-canvas"><div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} /></div>
                  </div>
                );
              })}
              {q.type === 'rating' && <p className="text-lg"><span className="text-amber-500">★</span> <b>{q.average ?? '—'}</b> / 5 <span className="text-sm text-muted">({q.answered} {T('जवाब', 'answers')})</span></p>}
              {q.type === 'text' && (q.answers?.length ? (
                <div className="grid max-h-64 gap-2 overflow-y-auto">
                  {q.answers.map((x, k) => <div key={k} className="rounded-xl bg-canvas p-3 text-sm">{x.text}{x.name && <p className="mt-1 text-xs text-muted">— {x.name}</p>}</div>)}
                </div>
              ) : <p className="text-sm text-muted">{T('कोई जवाब नहीं', 'No answers')}</p>)}
            </div>
          ))}
          {!d.anonymous && d.respondents?.length > 0 && (
            <details className="rounded-xl bg-canvas p-3 text-sm"><summary className="cursor-pointer font-semibold">{T('किसने जवाब दिया', 'Who answered')} ({d.respondents.length})</summary><p className="mt-2">{d.respondents.join(', ')}</p></details>
          )}
        </div>
      )}
    </Modal>
  );
}

const QTYPES = [['single', 'एक विकल्प', 'One choice'], ['multi', 'कई विकल्प', 'Many choices'], ['rating', 'रेटिंग (1-5 ★)', 'Rating (1-5 ★)'], ['text', 'लिखित जवाब', 'Written answer']];

function SurveyForm({ onClose, onSaved }) {
  const { org } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const [f, setF] = useState({ title: '', description: '', anonymous: false, closes_at: '', target_level: '', target_state: '', target_district: '' });
  const [qs, setQs] = useState([{ type: 'single', text: '', options: T('हाँ\nनहीं', 'Yes\nNo'), required: true }]);
  const [busy, setBusy] = useState(false);
  const setQ = (i, k, v) => setQs(qs.map((q, j) => (j === i ? { ...q, [k]: v } : q)));
  const save = async () => {
    setBusy(true);
    const p = { ...f, closes_at: fromLocalInput(f.closes_at) || '',
      questions: qs.map((q) => ({ type: q.type, text: q.text, required: q.required,
        options: ['single', 'multi'].includes(q.type) ? [...new Set(q.options.split('\n').map((x) => x.trim()).filter(Boolean))] : undefined })) };
    const { error } = await supabase.rpc('create_survey', { p_org: org.id, p });
    setBusy(false);
    if (error) return toast(errText(error, lang));
    toast(T('सर्वे भेज दिया गया', 'Survey posted'));
    onSaved();
  };
  return (
    <Modal open onClose={onClose} title={T('नया सर्वे / राय', 'New survey')} wide>
      <div className="grid grid-cols-1 gap-4">
        <Field label={T('शीर्षक', 'Title')} required><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={200} /></Field>
        <Field label={T('विवरण (वैकल्पिक)', 'Description (optional)')}><Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        {qs.map((q, i) => (
          <div key={i} className="grid gap-2 rounded-2xl border border-line p-3">
            <div className="flex items-center gap-2">
              <span className="font-bold">{i + 1}.</span>
              <Select className="flex-1" value={q.type} onChange={(e) => setQ(i, 'type', e.target.value)} options={QTYPES.map(([v, h, e]) => [v, T(h, e)])} />
              {qs.length > 1 && <button type="button" className="px-2 text-red-600" onClick={() => setQs(qs.filter((_, j) => j !== i))}>✕</button>}
            </div>
            <Input value={q.text} onChange={(e) => setQ(i, 'text', e.target.value)} placeholder={T('सवाल लिखें', 'Write the question')} />
            {['single', 'multi'].includes(q.type) && <Textarea rows={3} value={q.options} onChange={(e) => setQ(i, 'options', e.target.value)} placeholder={T('हर विकल्प नई पंक्ति में', 'One option per line')} />}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={q.required} onChange={(e) => setQ(i, 'required', e.target.checked)} /> {T('जवाब ज़रूरी', 'Required')}</label>
          </div>
        ))}
        {qs.length < 30 && <Button variant="outline" onClick={() => setQs([...qs, { type: 'single', text: '', options: '', required: true }])}>＋ {T('सवाल जोड़ें', 'Add question')}</Button>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={T('अंतिम समय (वैकल्पिक)', 'Closes at (optional)')}><Input type="datetime-local" value={f.closes_at} onChange={(e) => setF({ ...f, closes_at: e.target.value })} /></Field>
          <label className="flex items-center gap-2 self-end pb-3 font-semibold"><input type="checkbox" className="size-5" checked={f.anonymous} onChange={(e) => setF({ ...f, anonymous: e.target.checked })} /> {T('गुमनाम (नाम नहीं दिखेंगे)', 'Anonymous (no names)')}</label>
        </div>
        <TargetFields value={f} onChange={setF} />
        <Button busy={busy} onClick={save}>{T('सर्वे भेजें', 'Post survey')}</Button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Suggestions & complaints
function Feedback({ onChange }) {
  const { org, can } = useOrg();
  const { lang, T } = useLang();
  const mgr = can('notices');
  const [form, setForm] = useState(false);
  const [reply, setReply] = useState(null);
  const [filter, setFilter] = useState('open');
  const mine = useAsync(async () => (await supabase.from('feedback').select('*').eq('org_id', org.id).order('created_at', { ascending: false })).data || [], [org.id]);
  const all = useAsync(async () => {
    if (!mgr) return [];
    const { data, error } = await supabase.rpc('org_feedback', { p_org: org.id });
    if (error) throw error;
    return data || [];
  }, [org.id, mgr]);
  const shown = (all.data || []).filter((x) => filter === 'all' || (filter === 'open' ? ['open', 'in_progress'].includes(x.status) : ['resolved', 'closed'].includes(x.status)));
  const reload = () => { mine.reload(); all.reload(); onChange(); };

  const Item = ({ x, manage }) => (
    <Card className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <B map={FB_KIND} v={x.kind} T={T} /><B map={FB_STATUS} v={x.status} T={T} />
        {x.anonymous && <Badge color="slate">{T('गुमनाम', 'Anonymous')}</Badge>}
        <span className="ml-auto text-xs text-muted">{x.ticket_no} · {fmtDate(x.created_at)}</span>
      </div>
      <p className="text-lg font-bold">{x.subject}</p>
      <p className="whitespace-pre-wrap text-sm">{x.body}</p>
      <Attachments items={x.attachments} />
      {manage && <p className="text-xs text-muted">{x.user_name ? `${T('भेजने वाले', 'From')}: ${x.user_name}${x.member_code ? ` (${x.member_code})` : ''}` : T('नाम छिपा है', 'Name hidden')}</p>}
      {x.admin_reply && <div className="rounded-xl bg-emerald-50 p-3 text-sm"><b>{T('संस्था का जवाब', 'Reply')}:</b> <span className="whitespace-pre-wrap">{x.admin_reply}</span></div>}
      {manage && <div><Button size="sm" variant="soft" onClick={() => setReply(x)}>{T('जवाब / स्थिति बदलें', 'Reply / update status')}</Button></div>}
    </Card>
  );

  return (
    <div className="grid grid-cols-1 gap-4">
      <Card className="flex flex-wrap items-center justify-between gap-3 bg-brand-soft/60">
        <div><p className="font-bold">{T('अपनी बात संस्था तक पहुँचाएँ', 'Tell the organization')}</p><p className="text-sm text-muted">{T('सुझाव, शिकायत या प्रतिक्रिया — चाहें तो गुमनाम भी।', 'Suggestion, complaint or feedback — anonymously if you like.')}</p></div>
        <Button onClick={() => setForm(true)}>{T('लिखें', 'Write')}</Button>
      </Card>
      {mgr && (
        <section className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold">{T('सभी सुझाव / शिकायतें', 'All suggestions / complaints')}</h2>
            <Select className="!w-auto" value={filter} onChange={(e) => setFilter(e.target.value)} options={[['open', T('खुली', 'Open')], ['done', T('हल / बंद', 'Resolved / closed')], ['all', T('सभी', 'All')]]} />
          </div>
          {all.error ? <Notice color="red" title={errText(all.error, lang)} /> : all.loading && !all.data ? <Loading /> : !shown.length ? <Empty title={T('कुछ नहीं', 'Nothing here')} /> : shown.map((x) => <Item key={x.id} x={x} manage />)}
        </section>
      )}
      <section className="grid gap-3">
        <h2 className="text-xl font-bold">{T('मेरे भेजे हुए', 'Sent by me')}</h2>
        {mine.loading && !mine.data ? <Loading /> : !mine.data?.length ? <Empty title={T('आपने अभी कुछ नहीं भेजा', 'You have not sent anything yet')} /> : mine.data.map((x) => <Item key={x.id} x={x} />)}
      </section>
      {form && <FeedbackForm onClose={() => setForm(false)} onSaved={() => { setForm(false); reload(); }} />}
      {reply && <FeedbackReply x={reply} onClose={() => setReply(null)} onSaved={() => { setReply(null); reload(); }} />}
    </div>
  );
}

function FeedbackForm({ onClose, onSaved }) {
  const { org } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const [f, setF] = useState({ kind: 'suggestion', subject: '', body: '', anonymous: false, attachments: [] });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc('submit_feedback', { p_org: org.id, p: f });
    setBusy(false);
    if (error) return toast(errText(error, lang));
    toast(T(`भेज दिया गया · क्रमांक ${data.ticket_no}`, `Sent · No. ${data.ticket_no}`));
    onSaved();
  };
  return (
    <Modal open onClose={onClose} title={T('सुझाव / शिकायत लिखें', 'Write a suggestion / complaint')}>
      <div className="grid grid-cols-1 gap-4">
        <div className="grid grid-cols-3 gap-2">
          {Object.entries(FB_KIND).map(([k, v]) => (
            <button key={k} type="button" onClick={() => setF({ ...f, kind: k })} className={cx('rounded-xl border p-3 font-semibold', f.kind === k ? 'border-brand bg-brand-soft text-brand' : 'border-line')}>{T(v[1], v[2])}</button>
          ))}
        </div>
        <Field label={T('विषय', 'Subject')} required><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} maxLength={200} /></Field>
        <Field label={T('पूरी बात', 'Details')} required><Textarea rows={6} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} maxLength={5000} /></Field>
        <AttachPicker orgId={org.id} module="feedback" max={5} value={f.attachments} onChange={(a) => setF({ ...f, attachments: a })} />
        <label className="flex items-center gap-2 font-semibold"><input type="checkbox" className="size-5" checked={f.anonymous} onChange={(e) => setF({ ...f, anonymous: e.target.checked })} /> {T('मेरा नाम न दिखाएँ (गुमनाम)', 'Hide my name (anonymous)')}</label>
        <Button busy={busy} onClick={save}>{T('भेजें', 'Send')}</Button>
      </div>
    </Modal>
  );
}

function FeedbackReply({ x, onClose, onSaved }) {
  const { lang, T } = useLang();
  const toast = useToast();
  const [status, setStatus] = useState(x.status === 'open' ? 'in_progress' : x.status);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const { error } = await supabase.rpc('reply_feedback', { p_id: x.id, p_status: status, p_reply: text });
    setBusy(false);
    if (error) return toast(errText(error, lang));
    onSaved();
  };
  return (
    <Modal open onClose={onClose} title={x.ticket_no}>
      <div className="grid grid-cols-1 gap-4">
        <p className="font-bold">{x.subject}</p>
        <Field label={T('स्थिति', 'Status')}><Select value={status} onChange={(e) => setStatus(e.target.value)} options={Object.entries(FB_STATUS).map(([k, v]) => [k, T(v[1], v[2])])} /></Field>
        <Field label={T('जवाब (भेजने वाले को दिखेगा)', 'Reply (shown to the sender)')}><Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={x.admin_reply || ''} /></Field>
        <Button busy={busy} onClick={save}>{T('सेव करें', 'Save')}</Button>
      </div>
    </Modal>
  );
}
