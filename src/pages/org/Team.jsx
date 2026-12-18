import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useLang } from '../../lib/i18n';
import { downloadBlob, errText, STATES, toCSV } from '../../lib/util';
import { Avatar, Badge, Button, Card, Empty, Field, Input, Loading, Modal, Select, useAsync, useToast } from '../../components/ui';
import { LEVELS, SearchBox, levelName } from '../../components/orgkit';
import { useOrg } from './OrgShell';

const groupBy = (arr, f) => arr.reduce((m, x) => { const k = f(x) || ''; (m[k] = m[k] || []).push(x); return m; }, {});

export default function Team() {
  const { org, can } = useOrg();
  const { T } = useLang();
  const [q, setQ] = useState('');
  const [state, setState] = useState('');
  const [edit, setEdit] = useState(null);
  const st = useAsync(async () => {
    const { data, error } = await supabase.rpc('org_team', { p_org: org.id });
    if (error) throw error;
    return data || [];
  }, [org.id]);
  const all = st.data || [];
  const states = [...new Set(all.map((m) => m.state).filter(Boolean))].sort();
  const list = all.filter((m) => (!state || m.state === state)
    && (!q || `${m.full_name} ${m.designation || ''} ${m.district || ''} ${m.block || ''} ${m.member_code}`.toLowerCase().includes(q.toLowerCase())));
  const levels = [...LEVELS.map((l) => l[0]), ''];
  const byLevel = groupBy(list, (m) => m.level);
  const exportCsv = () => downloadBlob(new Blob([toCSV([
    ['नाम', 'सदस्य ID', 'पद', 'विभाग', 'स्तर', 'राज्य', 'जिला', 'ब्लॉक'],
    ...all.map((m) => [m.full_name, m.member_code, m.designation, m.department, levelName(m.level, T), m.state, m.district, m.block]),
  ])], { type: 'text/csv' }), 'team.csv');

  const Person = ({ m }) => (
    <button type="button" disabled={!can('members')} onClick={() => setEdit(m)} className="flex items-center gap-3 rounded-xl border border-line bg-white p-2.5 text-left disabled:cursor-default enabled:hover:bg-canvas">
      <Avatar src={m.photo_url} name={m.full_name} size={44} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5"><span className="truncate font-bold">{m.full_name}</span>{m.role !== 'member' && <Badge color="brand">{m.role === 'owner' ? T('मुख्य एडमिन', 'Main admin') : T('एडमिन', 'Admin')}</Badge>}</span>
        <span className="block truncate text-sm font-semibold text-brand">{m.designation || T('सदस्य', 'Member')}</span>
        <span className="block truncate text-xs text-muted">{[m.block, m.district, m.state].filter(Boolean).join(', ') || '—'}</span>
      </span>
    </button>
  );

  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <SearchBox value={q} onChange={setQ} placeholder={T('नाम, पद, जिला खोजें', 'Search name, post, district')} />
        <Select value={state} onChange={(e) => setState(e.target.value)} placeholder={T('सभी राज्य', 'All states')} options={states} />
        {can('members') && <Button variant="outline" onClick={exportCsv}>⬇ Excel</Button>}
      </div>
      <div className="scroll-x flex gap-2">
        {LEVELS.map(([k, h, e]) => <span key={k} className="shrink-0 rounded-full bg-white px-3 py-1 text-sm ring-1 ring-line">{T(h, e)}: <b>{(byLevel[k] || []).length}</b></span>)}
        <span className="shrink-0 rounded-full bg-white px-3 py-1 text-sm ring-1 ring-line">{T('कुल', 'Total')}: <b>{list.length}</b></span>
      </div>
      {can('members') && <p className="text-xs text-muted">{T('किसी सदस्य पर टैप करके उसका स्तर और क्षेत्र तय करें।', 'Tap a member to set their level and area.')}</p>}
      {st.loading && !st.data ? <Loading /> : !list.length ? <Empty title={T('कोई सदस्य नहीं मिला', 'No members found')} /> : levels.filter((l) => byLevel[l]?.length).map((l) => {
        const people = byLevel[l];
        const sub = l === 'national' || l === '' ? { '': people } : groupBy(people, (m) => (l === 'state' ? m.state : [m.state, m.district, l === 'block' || l === 'local' ? m.block : null].filter(Boolean).join(' › ')));
        return (
          <details key={l || 'none'} open={l !== ''} className="rounded-2xl border border-line bg-canvas/60 p-3">
            <summary className="cursor-pointer text-lg font-extrabold">{l ? levelName(l, T) + ' ' + T('स्तर', 'level') : T('स्तर तय नहीं', 'No level set')} <span className="text-muted">({people.length})</span></summary>
            <div className="mt-3 grid gap-3">
              {Object.entries(sub).sort(([a], [b]) => a.localeCompare(b)).map(([k, ms]) => (
                <div key={k} className="grid gap-2">
                  {k && <p className="text-sm font-bold text-muted">📍 {k} ({ms.length})</p>}
                  <div className="grid gap-2 sm:grid-cols-2">{ms.map((m) => <Person key={m.member_id} m={m} />)}</div>
                </div>
              ))}
            </div>
          </details>
        );
      })}
      {edit && <EditArea m={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); st.reload(); }} />}
    </div>
  );
}

function EditArea({ m, onClose, onSaved }) {
  const { lang, T } = useLang();
  const toast = useToast();
  const [f, setF] = useState({ designation: m.designation || '', level: m.level || '', state: m.state || '', district: m.district || '', block: m.block || '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    const { error } = await supabase.rpc('update_member', { p_member: m.member_id, p: f });
    setBusy(false);
    if (error) return toast(errText(error, lang));
    onSaved();
  };
  return (
    <Modal open onClose={onClose} title={m.full_name}>
      <div className="grid grid-cols-1 gap-3">
        <Field label={T('पद', 'Post')}><Input value={f.designation} onChange={set('designation')} /></Field>
        <Field label={T('स्तर', 'Level')}><Select value={f.level} onChange={set('level')} placeholder={T('तय नहीं', 'Not set')} options={LEVELS.map(([v, h, e]) => [v, T(h, e)])} /></Field>
        <Field label={T('राज्य', 'State')}><Select value={f.state} onChange={set('state')} placeholder="—" options={STATES} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={T('जिला', 'District')}><Input value={f.district} onChange={set('district')} /></Field>
          <Field label={T('ब्लॉक / तहसील', 'Block')}><Input value={f.block} onChange={set('block')} /></Field>
        </div>
        <Button busy={busy} onClick={save}>{T('सेव करें', 'Save')}</Button>
      </div>
    </Modal>
  );
}
