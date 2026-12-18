import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLang } from '../../lib/i18n';
import { errText } from '../../lib/util';
import { Avatar, Badge, Button, Card, Empty, Field, Input, Loading, Modal, Select, Textarea, cx, useAsync, useToast } from '../../components/ui';
import { AttachPicker, Attachments, MemberPicker, PRIORITY, Tabs, fmtDateTime, fromLocalInput, isPast } from '../../components/orgkit';
import { useOrg } from './OrgShell';

export const TASK_STATUS = {
  assigned: ['blue', 'नया', 'New'], in_progress: ['amber', 'चल रहा है', 'In progress'], submitted: ['brand', 'जाँच में', 'Under review'],
  revision: ['red', 'सुधार चाहिए', 'Needs changes'], approved: ['green', 'पूरा ✓', 'Done ✓'],
};
const Pri = ({ v, T }) => <Badge color={v === 'urgent' ? 'red' : v === 'high' ? 'amber' : 'slate'}>{T(PRIORITY[v][1], PRIORITY[v][2])}</Badge>;
const St = ({ v, T }) => { const x = TASK_STATUS[v]; return <Badge color={x[0] === 'blue' ? 'slate' : x[0]}>{T(x[1], x[2])}</Badge>; };
const Due = ({ t, T }) => t.due_at ? <span className={cx('text-sm', isPast(t.due_at) && t.status === 'open' ? 'font-semibold text-red-600' : 'text-muted')}>⏰ {T('अंतिम तिथि', 'Due')} {fmtDateTime(t.due_at)}</span> : null;

function useTeam(orgId) {
  return useAsync(async () => (await supabase.rpc('org_team', { p_org: orgId })).data || [], [orgId]);
}

export default function Tasks() {
  const { org, can } = useOrg();
  const { user } = useAuth();
  const { T } = useLang();
  const nav = useNavigate();
  const mgr = can('tasks');
  const [tab, setTab] = useState(mgr ? 'all' : 'mine');
  const [form, setForm] = useState(false);
  const mine = useAsync(async () => {
    const { data, error } = await supabase.from('task_assignees').select('status, updated_at, tasks!inner(*)').eq('user_id', user.id).eq('tasks.org_id', org.id).limit(300);
    if (error) throw error;
    return (data || []).sort((a, b) => (a.status === 'approved') - (b.status === 'approved') || new Date(b.tasks.created_at) - new Date(a.tasks.created_at));
  }, [org.id]);
  const all = useAsync(async () => {
    if (!mgr) return [];
    const { data, error } = await supabase.from('tasks').select('*, task_assignees(status)').eq('org_id', org.id).order('created_at', { ascending: false }).limit(300);
    if (error) throw error;
    return data || [];
  }, [org.id, mgr]);
  const toReview = (all.data || []).filter((t) => t.task_assignees.some((a) => a.status === 'submitted'));
  const pendingMine = (mine.data || []).filter((a) => a.tasks.status === 'open' && ['assigned', 'in_progress', 'revision'].includes(a.status)).length;

  const tabs = [mgr && ['all', T('सभी कार्य', 'All tasks')], mgr && ['review', T('जाँच बाकी', 'To review'), toReview.length], ['mine', T('मेरे कार्य', 'My tasks'), pendingMine]].filter(Boolean);
  const list = tab === 'mine' ? (mine.data || []).map((a) => ({ ...a.tasks, myStatus: a.status })) : tab === 'review' ? toReview : all.data || [];
  const loading = tab === 'mine' ? mine.loading && !mine.data : all.loading && !all.data;

  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={tab} onChange={setTab} tabs={tabs} />
        {mgr && <Button onClick={() => setForm(true)}>＋ {T('नया कार्य दें', 'Assign a task')}</Button>}
      </div>
      {loading ? <Loading /> : !list.length ? (
        <Empty title={tab === 'mine' ? T('आपको अभी कोई कार्य नहीं मिला', 'You have no tasks yet') : T('कोई कार्य नहीं', 'No tasks')} />
      ) : list.map((t) => {
        const as = t.task_assignees || [];
        const done = as.filter((a) => a.status === 'approved').length;
        return (
          <Link key={t.id} to={t.id} className="grid gap-1.5 rounded-2xl border border-line bg-white p-4 shadow-sm transition hover:shadow">
            <div className="flex flex-wrap items-center gap-1.5">
              <Pri v={t.priority} T={T} />
              {t.status !== 'open' && <Badge color="slate">{t.status === 'closed' ? T('बंद', 'Closed') : T('रद्द', 'Cancelled')}</Badge>}
              {t.myStatus && <St v={t.myStatus} T={T} />}
            </div>
            <p className="text-lg font-bold leading-snug">{t.title}</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <Due t={t} T={T} />
              {!t.myStatus && as.length > 0 && (
                <span className="flex items-center gap-2 text-sm text-muted">
                  <span className="h-2 w-20 overflow-hidden rounded-full bg-canvas"><span className="block h-full bg-emerald-500" style={{ width: `${(done / as.length) * 100}%` }} /></span>
                  {done}/{as.length} {T('पूरे', 'done')}
                </span>
              )}
            </div>
          </Link>
        );
      })}
      {form && <TaskForm onClose={() => setForm(false)} onSaved={(t) => { setForm(false); all.reload(); mine.reload(); nav(t.id); }} />}
    </div>
  );
}

function TaskForm({ onClose, onSaved }) {
  const { org } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const team = useTeam(org.id);
  const [f, setF] = useState({ title: '', description: '', priority: 'normal', due_at: '', attachments: [] });
  const [who, setWho] = useState([]);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc('create_task', { p_org: org.id, p: { ...f, due_at: fromLocalInput(f.due_at) || '' }, p_assignees: who });
    setBusy(false);
    if (error) return toast(errText(error, lang));
    toast(T(`${who.length} सदस्यों को कार्य भेजा गया`, `Task sent to ${who.length} members`));
    onSaved(data);
  };
  return (
    <Modal open onClose={onClose} title={T('नया कार्य दें', 'Assign a task')} wide>
      <div className="grid grid-cols-1 gap-4">
        <Field label={T('कार्य', 'Task')} required><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={200} placeholder={T('जैसे: अपने ब्लॉक में 50 नए सदस्य जोड़ें', 'e.g. Add 50 new members in your block')} /></Field>
        <Field label={T('पूरा विवरण', 'Details')}><Textarea rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={T('प्राथमिकता', 'Priority')}><Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })} options={Object.entries(PRIORITY).map(([k, v]) => [k, T(v[1], v[2])])} /></Field>
          <Field label={T('अंतिम तिथि', 'Deadline')}><Input type="datetime-local" value={f.due_at} onChange={(e) => setF({ ...f, due_at: e.target.value })} /></Field>
        </div>
        <AttachPicker orgId={org.id} module="tasks" value={f.attachments} onChange={(a) => setF({ ...f, attachments: a })} />
        <div className="grid grid-cols-1 gap-2">
          <p className="font-semibold">{T('किसे देना है?', 'Assign to')}</p>
          {team.loading ? <Loading /> : <MemberPicker team={team.data || []} value={who} onChange={setWho} />}
        </div>
        <Button busy={busy} disabled={!who.length} onClick={save}>{T('कार्य भेजें', 'Send task')} ({who.length})</Button>
      </div>
    </Modal>
  );
}

export function TaskDetail() {
  const { taskId } = useParams();
  const { org, can } = useOrg();
  const { user } = useAuth();
  const { lang, T } = useLang();
  const toast = useToast();
  const mgr = can('tasks');
  const team = useTeam(org.id);
  const [submit, setSubmit] = useState(false);
  const [add, setAdd] = useState(false);
  const [busy, setBusy] = useState('');
  const st = useAsync(async () => {
    const [{ data: t, error }, { data: as }, { data: subs }] = await Promise.all([
      supabase.from('tasks').select('*').eq('id', taskId).maybeSingle(),
      supabase.from('task_assignees').select('*').eq('task_id', taskId),
      supabase.from('task_submissions').select('*').eq('task_id', taskId).order('created_at', { ascending: false }),
    ]);
    if (error) throw error;
    return { t, as: as || [], subs: subs || [] };
  }, [taskId]);
  if (st.loading && !st.data) return <Loading />;
  const { t, as, subs } = st.data || {};
  if (!t) return <Empty title={T('यह कार्य नहीं मिला', 'Task not found')} action={<Link to=".."><Button variant="outline">{T('वापस', 'Back')}</Button></Link>} />;
  const people = Object.fromEntries((team.data || []).map((m) => [m.user_id, m]));
  const me = as.find((a) => a.user_id === user.id);
  const run = async (k, fn, ok) => {
    setBusy(k);
    const { error } = await fn();
    setBusy('');
    if (error) toast(errText(error, lang)); else { if (ok) toast(ok); st.reload(); }
  };
  const review = (s, d) => {
    const note = d === 'revision' ? prompt(T('क्या सुधार चाहिए? (सदस्य को दिखेगा)', 'What needs changing? (shown to the member)')) : '';
    if (note === null) return;
    run('r' + s.id, () => supabase.rpc('review_task_submission', { p_sub: s.id, p_decision: d, p_note: note }), d === 'approved' ? T('स्वीकृत', 'Approved') : T('सुधार हेतु लौटाया', 'Sent back'));
  };
  const counts = Object.keys(TASK_STATUS).map((k) => [k, as.filter((a) => a.status === k).length]).filter(([, n]) => n);

  return (
    <div className="grid grid-cols-1 gap-4">
      <Link to=".." relative="path" className="text-sm font-semibold text-brand">← {T('सभी कार्य', 'All tasks')}</Link>
      <Card className="grid gap-3">
        <div className="flex flex-wrap gap-1.5"><Pri v={t.priority} T={T} />{t.status !== 'open' && <Badge color="slate">{t.status === 'closed' ? T('बंद', 'Closed') : T('रद्द', 'Cancelled')}</Badge>}{me && <St v={me.status} T={T} />}</div>
        <h1 className="text-2xl font-extrabold leading-snug">{t.title}</h1>
        <Due t={t} T={T} />
        {t.description && <p className="whitespace-pre-wrap rounded-xl bg-canvas p-3">{t.description}</p>}
        <Attachments items={t.attachments} />
        <p className="text-xs text-muted">{T('दिया गया', 'Assigned')} {fmtDateTime(t.created_at)}{people[t.created_by] ? ` · ${people[t.created_by].full_name}` : ''}</p>
      </Card>

      {me && t.status === 'open' && me.status !== 'approved' && (
        <Card className="grid gap-2">
          <p className="font-bold">{T('आपका कार्य', 'Your part')}</p>
          {me.status === 'revision' && subs.find((s) => s.user_id === user.id && s.review_note) && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800"><b>{T('सुधार', 'Changes')}:</b> {subs.find((s) => s.user_id === user.id && s.review_note).review_note}</p>}
          <div className="flex flex-wrap gap-2">
            {['assigned', 'revision'].includes(me.status) && <Button variant="outline" busy={busy === 'start'} onClick={() => run('start', () => supabase.rpc('start_task', { p_task: t.id }), T('बढ़िया! काम शुरू', 'Great, started'))}>▶ {T('काम शुरू किया', 'I have started')}</Button>}
            {me.status !== 'submitted' && <Button onClick={() => setSubmit(true)}>📤 {T('रिपोर्ट भेजें', 'Submit report')}</Button>}
            {me.status === 'submitted' && <p className="text-muted">{T('आपकी रिपोर्ट जाँच में है।', 'Your report is being reviewed.')}</p>}
          </div>
        </Card>
      )}

      {mgr && (
        <Card className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold">{T('सदस्यों की स्थिति', 'Member progress')} ({as.length})</p>
            <div className="flex flex-wrap gap-1.5">{counts.map(([k, n]) => <span key={k} className="flex items-center gap-1"><St v={k} T={T} /><b className="text-sm">{n}</b></span>)}</div>
          </div>
          <div className="grid max-h-80 gap-1 overflow-y-auto">
            {as.map((a) => {
              const p = people[a.user_id] || {};
              return (
                <div key={a.user_id} className="flex items-center gap-3 rounded-xl border border-line p-2">
                  <Avatar src={p.photo_url} name={p.full_name || '?'} size={36} />
                  <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{p.full_name || T('पूर्व सदस्य', 'Former member')}</span><span className="block truncate text-xs text-muted">{[p.designation, p.district].filter(Boolean).join(' · ')}</span></span>
                  <St v={a.status} T={T} />
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            {t.status === 'open' && <Button variant="soft" onClick={() => setAdd(true)}>＋ {T('और सदस्य जोड़ें', 'Add members')}</Button>}
            {t.status === 'open' && <Button variant="outline" busy={busy === 'close'} onClick={() => run('close', () => supabase.rpc('update_task', { p_id: t.id, p: { status: 'closed' }, p_add: null }), T('कार्य बंद किया', 'Task closed'))}>✓ {T('कार्य बंद करें', 'Close task')}</Button>}
            {t.status !== 'open' && <Button variant="outline" onClick={() => run('open', () => supabase.rpc('update_task', { p_id: t.id, p: { status: 'open' }, p_add: null }))}>{T('फिर से खोलें', 'Reopen')}</Button>}
            {t.status === 'open' && <Button variant="ghost" className="text-red-600" onClick={() => confirm(T('कार्य रद्द करें? सदस्यों को सूचना जाएगी।', 'Cancel task? Members will be told.')) && run('cancel', () => supabase.rpc('update_task', { p_id: t.id, p: { status: 'cancelled' }, p_add: null }))}>{T('रद्द करें', 'Cancel')}</Button>}
          </div>
        </Card>
      )}

      {subs.length > 0 && (
        <section className="grid gap-2">
          <p className="text-lg font-bold">{mgr ? T('आई रिपोर्ट', 'Reports received') : T('मेरी रिपोर्ट', 'My reports')} ({subs.length})</p>
          {subs.map((s) => {
            const p = people[s.user_id] || {};
            return (
              <Card key={s.id} className="grid gap-2">
                <div className="flex items-center gap-2">
                  <Avatar src={p.photo_url} name={p.full_name || '?'} size={32} />
                  <span className="min-w-0 flex-1 truncate font-semibold">{p.full_name || ''}</span>
                  <Badge color={s.review_status === 'approved' ? 'green' : s.review_status === 'revision' ? 'red' : 'amber'}>
                    {s.review_status === 'approved' ? T('स्वीकृत', 'Approved') : s.review_status === 'revision' ? T('सुधार', 'Changes asked') : T('जाँच बाकी', 'Pending')}
                  </Badge>
                </div>
                <p className="text-xs text-muted">{fmtDateTime(s.created_at)}</p>
                {s.note && <p className="whitespace-pre-wrap">{s.note}</p>}
                <Attachments items={s.attachments} />
                {s.review_note && <p className="rounded-xl bg-canvas p-2 text-sm"><b>{T('टिप्पणी', 'Note')}:</b> {s.review_note}</p>}
                {mgr && s.review_status === 'pending' && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="success" busy={busy === 'r' + s.id} onClick={() => review(s, 'approved')}>✓ {T('स्वीकार', 'Approve')}</Button>
                    <Button size="sm" variant="outline" onClick={() => review(s, 'revision')}>↺ {T('सुधार माँगें', 'Ask for changes')}</Button>
                  </div>
                )}
              </Card>
            );
          })}
        </section>
      )}

      {submit && <SubmitTask t={t} onClose={() => setSubmit(false)} onDone={() => { setSubmit(false); st.reload(); }} />}
      {add && (
        <Modal open onClose={() => setAdd(false)} title={T('और सदस्य जोड़ें', 'Add members')} wide>
          <AddMore team={(team.data || []).filter((m) => !as.some((a) => a.user_id === m.user_id))}
            onSave={(ids) => run('add', () => supabase.rpc('update_task', { p_id: t.id, p: {}, p_add: ids }), T('जोड़े गए', 'Added')).then(() => setAdd(false))} busy={busy === 'add'} />
        </Modal>
      )}
    </div>
  );
}

function AddMore({ team, onSave, busy }) {
  const { T } = useLang();
  const [who, setWho] = useState([]);
  return <div className="grid grid-cols-1 gap-3"><MemberPicker team={team} value={who} onChange={setWho} /><Button busy={busy} disabled={!who.length} onClick={() => onSave(who)}>{T('जोड़ें', 'Add')} ({who.length})</Button></div>;
}

function SubmitTask({ t, onClose, onDone }) {
  const { org } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const [note, setNote] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const { error } = await supabase.rpc('submit_task', { p_task: t.id, p_note: note, p_attachments: files });
    setBusy(false);
    if (error) return toast(errText(error, lang));
    toast(T('रिपोर्ट भेज दी गई', 'Report sent'));
    onDone();
  };
  return (
    <Modal open onClose={onClose} title={T('कार्य की रिपोर्ट', 'Task report')}>
      <div className="grid grid-cols-1 gap-4">
        <p className="font-semibold">{t.title}</p>
        <Field label={T('क्या किया? (संक्षेप में)', 'What did you do? (briefly)')}><Textarea rows={5} value={note} onChange={(e) => setNote(e.target.value)} maxLength={5000} /></Field>
        <AttachPicker orgId={org.id} module="tasks" value={files} onChange={setFiles} label={T('फोटो / PDF / रिपोर्ट जोड़ें', 'Add photos / PDF / report')} />
        <Button busy={busy} onClick={save}>{T('भेजें', 'Submit')}</Button>
      </div>
    </Modal>
  );
}
