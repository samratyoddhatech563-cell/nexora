import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useLang } from '../../lib/i18n';
import { errText, fmtDate, downloadBlob, toCSV, MEMBER_STATUS, ROLE, PERMISSIONS, STATES } from '../../lib/util';
import { Avatar, Button, Card, Empty, Field, Input, Loading, Modal, Notice, Select, StatusBadge, cx, useAsync, useToast } from '../../components/ui';
import { LEVELS } from '../../components/orgkit';
import { useOrg } from './OrgShell';

export default function Members() {
  const { org, me, isOwner, can } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const nav = useNavigate();
  const [filter, setFilter] = useState('active');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);

  const list = useAsync(async () => {
    const { data, error } = await supabase.from('organization_members')
      .select('*, profiles(full_name, photo_url, mobile, email, state, district)')
      .eq('org_id', org.id).order('joined_at', { ascending: true }).limit(2000);
    if (error) throw error;
    return data;
  }, [org.id]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (list.data || []).filter((m) => (filter === 'all' || m.status === filter) && (!s ||
      [m.profiles?.full_name, m.member_code, m.designation, m.department, m.district, m.profiles?.mobile].some((x) => (x || '').toLowerCase().includes(s))));
  }, [list.data, filter, q]);

  function exportCSV() {
    const rows = [['Member ID', 'Name', 'Mobile', 'Email', 'Designation', 'Department', 'District', 'State', 'Role', 'Status', 'Joined']];
    shown.forEach((m) => rows.push([m.member_code, m.profiles?.full_name, m.profiles?.mobile, m.profiles?.email, m.designation, m.department,
      m.district, m.state, m.role, m.status, fmtDate(m.joined_at)]));
    downloadBlob(new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8' }), `${org.org_code}-members.csv`);
  }

  const counts = (list.data || []).reduce((a, m) => ({ ...a, [m.status]: (a[m.status] || 0) + 1 }), {});

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        <Input className="min-w-0 flex-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder={T('नाम, ID, पद या ज़िले से खोजें', 'Search by name, ID, designation, district')} />
        <Button variant="outline" onClick={exportCSV} disabled={!shown.length}>{T('सूची डाउनलोड (Excel/CSV)', 'Export CSV')}</Button>
      </div>
      <div className="scroll-x -mx-4 flex gap-2 px-4">
        {[['active', 'सक्रिय', 'Active'], ['suspended', 'निलंबित', 'Suspended'], ['removed', 'हटाए गए', 'Removed'], ['all', 'सभी', 'All']].map(([k, hi, en]) => (
          <button key={k} onClick={() => setFilter(k)} className={cx('h-9 shrink-0 rounded-full px-4 text-sm font-semibold', filter === k ? 'bg-brand text-white' : 'border border-line bg-white')}>
            {T(hi, en)}{k !== 'all' && counts[k] ? ` (${counts[k]})` : ''}
          </button>
        ))}
      </div>

      {list.loading ? <Loading /> : !shown.length ? <Empty title={T('कोई सदस्य नहीं मिला', 'No members found')} /> : (
        <div className="grid gap-2 md:grid-cols-2">
          {shown.map((m) => (
            <button key={m.id} onClick={() => setOpen(m)} className="text-left">
              <Card className="flex items-center gap-3 hover:border-brand">
                <Avatar src={m.profiles?.photo_url} name={m.profiles?.full_name} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{m.profiles?.full_name}</p>
                  <p className="truncate text-sm text-muted">{m.designation || '—'}{m.district ? ` · ${m.district}` : ''}</p>
                  <p className="text-xs text-muted">{m.member_code}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  {m.role !== 'member' && <StatusBadge map={ROLE} value={m.role} />}
                  {m.status !== 'active' && <StatusBadge map={MEMBER_STATUS} value={m.status} />}
                </div>
              </Card>
            </button>
          ))}
        </div>
      )}

      {open && (
        <MemberModal m={open} me={me} isOwner={isOwner} can={can} lang={lang} T={T} toast={toast}
          onClose={() => setOpen(null)}
          onSaved={() => { setOpen(null); list.reload(); }}
          go={(path) => nav(`/org/${org.id}/${path}?member=${open.id}`)} />
      )}
    </div>
  );
}

function MemberModal({ m, me, isOwner, can, lang, T, toast, onClose, onSaved, go }) {
  const p = m.profiles || {};
  const [f, setF] = useState({ designation: m.designation || '', department: m.department || '', level: m.level || '', state: m.state || '', district: m.district || '', block: m.block || '' });
  const [role, setRole] = useState(m.role === 'admin' ? 'admin' : 'member');
  const [perms, setPerms] = useState(m.permissions || []);
  const [busy, setBusy] = useState('');
  const isSelf = m.user_id === me.user_id;
  const targetOwner = m.role === 'owner';
  const canEditDetails = !targetOwner || isOwner;
  const canChangeStatus = !targetOwner && (m.role !== 'admin' || isOwner) && !isSelf;

  async function rpc(name, args, key, okMsg) {
    setBusy(key);
    const { error } = await supabase.rpc(name, args);
    setBusy('');
    if (error) { toast(errText(error, lang), 'err'); return false; }
    toast(okMsg); return true;
  }

  const saveDetails = async () => (await rpc('update_member', { p_member: m.id, p: f }, 'details', T('सदस्य की जानकारी सेव हुई', 'Member details saved'))) && onSaved();
  const setStatus = async (status) => {
    const msg = { suspended: T('क्या इस सदस्य को निलंबित करें?', 'Suspend this member?'), removed: T('क्या इस सदस्य को संस्था से हटाएँ?', 'Remove this member from the organization?') }[status];
    if (msg && !window.confirm(msg)) return;
    (await rpc('update_member', { p_member: m.id, p: { status } }, status, T('स्थिति बदल दी गई', 'Status updated'))) && onSaved();
  };
  const saveRole = async () => (await rpc('set_member_role', { p_member: m.id, p_role: role, p_permissions: role === 'admin' ? perms : [] }, 'role', T('भूमिका और अधिकार सेव हुए', 'Role and permissions saved'))) && onSaved();
  const toggle = (k) => setPerms(perms.includes(k) ? perms.filter((x) => x !== k) : [...perms, k]);

  return (
    <Modal open onClose={onClose} title={p.full_name} wide>
      <div className="grid gap-5">
        <div className="flex items-center gap-3">
          <Avatar src={p.photo_url} name={p.full_name} size={64} />
          <div className="min-w-0">
            <p className="font-bold">{m.member_code}</p>
            <p className="text-sm text-muted">{[p.mobile, p.email].filter(Boolean).join(' · ')}</p>
            <div className="mt-1 flex gap-1.5"><StatusBadge map={ROLE} value={m.role} /><StatusBadge map={MEMBER_STATUS} value={m.status} /></div>
          </div>
        </div>

        {m.status === 'active' && (
          <div className="grid grid-cols-2 gap-2">
            {can('members') && <Button variant="soft" onClick={() => go('cards')}>{T('ID कार्ड जारी करें', 'Issue ID card')}</Button>}
            {can('documents') && <Button variant="soft" onClick={() => go('letters')}>{T('पत्र जारी करें', 'Issue letter')}</Button>}
          </div>
        )}

        <section className="grid gap-3">
          <p className="font-bold">{T('आधिकारिक जानकारी', 'Official details')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={T('पद', 'Designation')}><Input disabled={!canEditDetails} value={f.designation} onChange={(e) => setF({ ...f, designation: e.target.value })} /></Field>
            <Field label={T('विभाग / विंग', 'Department / wing')}><Input disabled={!canEditDetails} value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })} /></Field>
            <Field label={T('राज्य', 'State')}><Select disabled={!canEditDetails} value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })} placeholder="—" options={STATES} /></Field>
            <Field label={T('ज़िला', 'District')}><Input disabled={!canEditDetails} value={f.district} onChange={(e) => setF({ ...f, district: e.target.value })} /></Field>
            <Field label={T('स्तर (टीम ढाँचा)', 'Level (team structure)')}><Select disabled={!canEditDetails} value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })} placeholder={T('तय नहीं', 'Not set')} options={LEVELS.map(([v, h, e]) => [v, T(h, e)])} /></Field>
            <Field label={T('ब्लॉक / तहसील', 'Block / tehsil')}><Input disabled={!canEditDetails} value={f.block} onChange={(e) => setF({ ...f, block: e.target.value })} /></Field>
          </div>
          {canEditDetails && <Button busy={busy === 'details'} onClick={saveDetails}>{T('जानकारी सेव करें', 'Save details')}</Button>}
          <p className="text-xs text-muted">{T('पद बदलने के बाद नया ID कार्ड जारी करें ताकि कार्ड पर नया पद दिखे।', 'After changing the designation, issue a new ID card so it shows the new designation.')}</p>
        </section>

        {isOwner && !targetOwner && m.status === 'active' && (
          <section className="grid gap-3 rounded-2xl bg-canvas p-4">
            <p className="font-bold">{T('एडमिन अधिकार', 'Admin rights')}</p>
            <div className="grid grid-cols-2 gap-2">
              {[['member', T('सामान्य सदस्य', 'Member')], ['admin', T('एडमिन', 'Admin')]].map(([k, l]) => (
                <button key={k} onClick={() => setRole(k)} className={cx('h-11 rounded-xl border-2 font-semibold', role === k ? 'border-brand bg-white text-brand' : 'border-line bg-white')}>{l}</button>
              ))}
            </div>
            {role === 'admin' && (
              <div className="grid gap-1">
                {PERMISSIONS.map(([k, hi, en]) => (
                  <label key={k} className="flex items-center gap-3 rounded-lg px-1 py-1.5">
                    <input type="checkbox" className="size-5 accent-[#6d28d9]" checked={perms.includes(k)} onChange={() => toggle(k)} />
                    <span className="text-sm">{T(hi, en)}</span>
                  </label>
                ))}
              </div>
            )}
            <Button busy={busy === 'role'} onClick={saveRole}>{T('अधिकार सेव करें', 'Save rights')}</Button>
            <Button variant="ghost" className="text-red-700" busy={busy === 'owner'} onClick={async () => {
              if (!window.confirm(T(`क्या आप मुख्य एडमिन पद ${p.full_name} को सौंपना चाहते हैं? आप एडमिन बने रहेंगे (सभी अधिकार के साथ), पर मुख्य एडमिन वे होंगे।`, `Hand over the main admin role to ${p.full_name}? You stay an admin with all rights.`))) return;
              if (await rpc('transfer_ownership', { p_member: m.id }, 'owner', T('मुख्य एडमिन पद सौंप दिया गया', 'Main admin role handed over'))) setTimeout(() => window.location.reload(), 800);
            }}>👑 {T('मुख्य एडमिन पद इन्हें सौंपें', 'Make them the main admin')}</Button>
          </section>
        )}

        {canChangeStatus && (
          <section className="grid gap-2">
            <p className="font-bold">{T('सदस्यता की स्थिति', 'Membership status')}</p>
            {m.status !== 'active' && <Notice color="slate">{T('दोबारा सक्रिय करने पर सदस्य फिर से संस्था देख सकेगा।', 'Reactivating lets the member access the organization again.')}</Notice>}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {m.status !== 'active' && <Button variant="success" busy={busy === 'active'} onClick={() => setStatus('active')}>{T('सक्रिय करें', 'Activate')}</Button>}
              {m.status !== 'suspended' && <Button variant="outline" busy={busy === 'suspended'} onClick={() => setStatus('suspended')}>{T('निलंबित करें', 'Suspend')}</Button>}
              {m.status !== 'removed' && <Button variant="danger" busy={busy === 'removed'} onClick={() => setStatus('removed')}>{T('संस्था से हटाएँ', 'Remove')}</Button>}
            </div>
          </section>
        )}
        <p className="text-xs text-muted">{T('जुड़ने की तिथि', 'Joined')}: {fmtDate(m.joined_at)}</p>
      </div>
    </Modal>
  );
}
