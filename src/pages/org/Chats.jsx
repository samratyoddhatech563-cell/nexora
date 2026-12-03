import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLang } from '../../lib/i18n';
import { errText, uploadPublic } from '../../lib/util';
import { fmtListTime, loadDirectory, useDebounced, useDirectory, systemText } from '../../lib/chat';
import { Avatar, Badge, Button, Card, Empty, Field, ImagePicker, Input, Loading, Modal, Textarea, cx, useAsync, useToast } from '../../components/ui';
import { useOrg } from './OrgShell';

export function GroupAvatar({ src, name, size = 48, official }) {
  if (src) return <img src={src} alt="" className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />;
  return (
    <span className={cx('grid shrink-0 place-items-center rounded-full text-white', official ? 'bg-brand' : 'bg-[#9f7aea]')} style={{ width: size, height: size }}>
      <svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24" fill="currentColor"><circle cx="8" cy="8" r="3.2" /><circle cx="16.5" cy="8.5" r="2.7" /><path d="M2 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5v1H2zM14.6 14.1c.6-.2 1.2-.3 1.9-.3 3 0 5.5 2 5.5 5V20h-6v-1c0-1.9-.5-3.5-1.4-4.9z" /></svg>
    </span>
  );
}

export default function Chats() {
  const { org, can, online } = useOrg();
  const { user } = useAuth();
  const { lang, T } = useLang();
  const toast = useToast();
  const nav = useNavigate();
  const dir = useDirectory(org.id);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [modal, setModal] = useState(null);

  const list = useAsync(async () => {
    const { data, error } = await supabase.rpc('my_conversations', { p_org: org.id });
    if (error) throw error;
    return data;
  }, [org.id]);
  const reload = useDebounced(() => list.reload(), 400);

  useEffect(() => {
    const ch = supabase.channel(`inbox-${org.id}-${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_members', filter: `user_id=eq.${user.id}` }, reload)
      .subscribe();
    supabase.rpc('mark_delivered').then(() => {});
    return () => { supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [org.id, user.id]);

  const rows = list.data || [];
  const invites = rows.filter((c) => c.my_status === 'invited');
  const shown = useMemo(() => rows.filter((c) => c.my_status === 'active')
    .filter((c) => (filter === 'archived' ? c.archived : !c.archived))
    .filter((c) => filter !== 'unread' || c.unread > 0)
    .filter((c) => filter !== 'groups' || c.kind !== 'direct')
    .filter((c) => !q.trim() || (c.name || '').toLowerCase().includes(q.trim().toLowerCase())), [rows, filter, q]);

  async function respond(c, accept) {
    const { error } = await supabase.rpc('respond_group_invite', { p_conv: c.id, p_accept: accept });
    if (error) return toast(errText(error, lang), 'err');
    if (accept) nav(`/org/${org.id}/chats/${c.id}`); else list.reload();
  }

  const preview = (c) => {
    if (!c.last_message_preview) return c.kind === 'direct' ? T('बातचीत शुरू करें', 'Start the conversation') : '';
    const sys = ['group_created', 'member_joined', 'member_left'].includes(c.last_message_preview) || c.last_message_preview.startsWith('members_added:');
    const who = c.last_sender_id === user.id ? T('आप', 'You') : (c.last_sender_name || '').split(' ')[0];
    if (sys) return systemText({ body: c.last_message_preview }, who, T);
    return c.kind !== 'direct' && who ? `${who}: ${c.last_message_preview}` : c.last_message_preview;
  };

  return (
    <div className="grid gap-4">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={T('चैट खोजें', 'Search chats')} />
      <div className="scroll-x -mx-4 flex gap-2 px-4">
        <Button className="shrink-0" onClick={() => setModal('direct')}>{T('नई चैट', 'New chat')}</Button>
        <Button className="shrink-0" variant="soft" onClick={() => setModal('group')}>{T('नया ग्रुप', 'New group')}</Button>
        {can('groups') && <Button className="shrink-0" variant="outline" onClick={() => setModal('official')}>{T('आधिकारिक ग्रुप', 'Official groups')}</Button>}
      </div>

      <div className="scroll-x -mx-4 flex gap-2 px-4">
        {[['all', 'सभी', 'All'], ['unread', 'अपठित', 'Unread'], ['groups', 'ग्रुप', 'Groups'], ['archived', 'आर्काइव', 'Archived']].map(([k, hi, en]) => (
          <button key={k} onClick={() => setFilter(k)} className={cx('h-9 shrink-0 rounded-full px-4 text-sm font-semibold', filter === k ? 'bg-brand text-white' : 'border border-line bg-white')}>{T(hi, en)}</button>
        ))}
      </div>

      {invites.length > 0 && (
        <Card className="grid gap-3 border-brand/40 bg-brand-soft/40">
          <p className="font-bold">{T('ग्रुप आमंत्रण', 'Group invitations')}</p>
          {invites.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-3">
              <GroupAvatar src={c.photo_url} name={c.name} size={44} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{c.name}</p>
                <p className="text-sm text-muted">{T(`${c.invited_by_name || ''} ने आपको जोड़ने के लिए आमंत्रित किया`, `${c.invited_by_name || ''} invited you`)}</p>
              </div>
              <Button size="sm" variant="success" onClick={() => respond(c, true)}>{T('जुड़ें', 'Join')}</Button>
              <Button size="sm" variant="outline" onClick={() => respond(c, false)}>{T('मना करें', 'Decline')}</Button>
            </div>
          ))}
        </Card>
      )}

      {list.loading && !list.data ? <Loading /> : !shown.length ? (
        <Empty title={filter === 'all' && !q ? T('अभी कोई चैट नहीं', 'No chats yet') : T('कुछ नहीं मिला', 'Nothing found')}>
          {filter === 'all' && !q && T('"नई चैट" से किसी सदस्य से बात शुरू करें या ग्रुप बनाएँ।', 'Start with "New chat" or create a group.')}
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line bg-white">
          {shown.map((c) => (
            <button key={c.id} onClick={() => nav(`/org/${org.id}/chats/${c.id}`)}
              className="flex w-full items-center gap-3 border-b border-line px-4 py-3 text-left last:border-0 hover:bg-canvas">
              <span className="relative">
                {c.kind === 'direct' ? <Avatar src={c.photo_url} name={c.name} size={50} /> : <GroupAvatar src={c.photo_url} name={c.name} size={50} official={c.kind === 'official_group'} />}
                {c.kind === 'direct' && online.has(c.other_user_id) && <span className="absolute bottom-0.5 right-0.5 size-3.5 rounded-full border-2 border-white bg-emerald-500" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate font-bold">{c.name || T('पूर्व सदस्य', 'Former member')}</span>
                  {c.kind === 'official_group' && <Badge color="brand">{T('आधिकारिक', 'Official')}</Badge>}
                  <span className={cx('ml-auto shrink-0 text-xs', c.unread ? 'font-bold text-emerald-600' : 'text-muted')}>{fmtListTime(c.last_message_at, T)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="truncate text-sm text-muted">{preview(c)}</span>
                  <span className="ml-auto flex shrink-0 items-center gap-1">
                    {c.muted && <span title={T('म्यूट', 'Muted')} className="text-muted">🔕</span>}
                    {c.unread > 0 && <span className={cx('grid min-w-5 place-items-center rounded-full px-1.5 text-xs font-bold text-white', c.muted ? 'bg-slate-400' : 'bg-emerald-600')}>{c.unread}</span>}
                  </span>
                </span>
              </span>
            </button>
          ))}
        </div>
      )}

      {modal === 'direct' && <PickMembers title={T('नई चैट', 'New chat')} dir={dir} me={user.id} single onClose={() => setModal(null)}
        onPick={async ([uid]) => {
          const { data, error } = await supabase.rpc('open_direct', { p_org: org.id, p_user: uid });
          if (error) return toast(errText(error, lang), 'err');
          nav(`/org/${org.id}/chats/${data}`);
        }} T={T} />}
      {modal === 'group' && <NewGroup org={org} dir={dir} me={user.id} canOfficial={can('groups')} onClose={() => setModal(null)}
        onDone={(id) => nav(`/org/${org.id}/chats/${id}`)} T={T} lang={lang} toast={toast} />}
      {modal === 'official' && <OfficialGroups org={org} onClose={() => setModal(null)} onOpen={(id) => nav(`/org/${org.id}/chats/${id}`)} T={T} lang={lang} toast={toast} />}
    </div>
  );
}

export function PickMembers({ title, dir, me, single, exclude = [], onPick, onClose, T, extra, cta }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState([]);
  const [district, setDistrict] = useState('');
  const [busy, setBusy] = useState(false);
  const districts = [...new Set(dir.list.map((u) => u.district).filter(Boolean))].sort();
  const people = dir.list.filter((u) => u.user_id !== me && !exclude.includes(u.user_id))
    .filter((u) => !district || u.district === district)
    .filter((u) => !q.trim() || [u.full_name, u.designation, u.district, u.member_code].some((x) => (x || '').toLowerCase().includes(q.trim().toLowerCase())));
  const toggle = (id) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  const go = async (ids) => { setBusy(true); try { await onPick(ids); } finally { setBusy(false); } };

  return (
    <Modal open onClose={onClose} title={title}>
      <div className="grid gap-3">
        {extra}
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={T('नाम, पद या ज़िले से खोजें', 'Search by name, designation, district')} />
        {!single && districts.length > 1 && (
          <div className="scroll-x flex gap-2">
            <button onClick={() => setDistrict('')} className={cx('h-8 shrink-0 rounded-full px-3 text-sm', !district ? 'bg-brand text-white' : 'border border-line')}>{T('सभी ज़िले', 'All districts')}</button>
            {districts.map((d) => <button key={d} onClick={() => setDistrict(d)} className={cx('h-8 shrink-0 rounded-full px-3 text-sm', district === d ? 'bg-brand text-white' : 'border border-line')}>{d}</button>)}
          </div>
        )}
        {!single && people.length > 0 && (
          <button className="text-left text-sm font-semibold text-brand" onClick={() => setSel([...new Set([...sel, ...people.map((p) => p.user_id)])])}>
            {T(`ये सभी ${people.length} चुनें`, `Select all ${people.length}`)}
          </button>
        )}
        <div className="max-h-[50vh] overflow-y-auto rounded-xl border border-line">
          {!people.length && <p className="p-4 text-center text-sm text-muted">{T('कोई सदस्य नहीं मिला', 'No members found')}</p>}
          {people.map((u) => (
            <button key={u.user_id} disabled={busy} onClick={() => (single ? go([u.user_id]) : toggle(u.user_id))}
              className="flex w-full items-center gap-3 border-b border-line px-3 py-2.5 text-left last:border-0 hover:bg-canvas">
              <Avatar src={u.photo_url} name={u.full_name} size={40} />
              <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{u.full_name}</span>
                <span className="block truncate text-xs text-muted">{[u.designation, u.district].filter(Boolean).join(' · ')}</span></span>
              {!single && <input type="checkbox" readOnly checked={sel.includes(u.user_id)} className="size-5 accent-[#6d28d9]" />}
            </button>
          ))}
        </div>
        {!single && <Button busy={busy} onClick={() => go(sel)}>{cta || T(`आगे (${sel.length})`, `Next (${sel.length})`)}</Button>}
      </div>
    </Modal>
  );
}

function NewGroup({ org, dir, me, canOfficial, onClose, onDone, T, lang, toast }) {
  const [step, setStep] = useState(1);
  const [f, setF] = useState({ name: '', description: '', photo: '', official: false, adminOnly: false });
  const [up, setUp] = useState(false);
  const pick = async (file) => { setUp(true); try { setF((x) => ({ ...x, photo: '' })); const u = await uploadPublic(`u/${me}`, file, 'group'); setF((x) => ({ ...x, photo: u })); } catch (e) { toast(errText(e, lang), 'err'); } setUp(false); };

  if (step === 2) {
    return (
      <PickMembers title={T('सदस्य चुनें', 'Choose members')} dir={dir} me={me} onClose={onClose} T={T}
        cta={f.official ? T('ग्रुप बनाएँ और सदस्य जोड़ें', 'Create group and add members') : T('ग्रुप बनाएँ और आमंत्रण भेजें', 'Create group and send invites')}
        onPick={async (ids) => {
          const { data, error } = await supabase.rpc('create_group', {
            p_org: org.id, p_kind: f.official ? 'official_group' : 'private_group', p_name: f.name, p_description: f.description,
            p_photo: f.photo || null, p_members: ids, p_admin_only: f.adminOnly,
          });
          if (error) return toast(errText(error, lang), 'err');
          onDone(data);
        }} />
    );
  }
  return (
    <Modal open onClose={onClose} title={T('नया ग्रुप', 'New group')}>
      <div className="grid gap-4">
        <ImagePicker round value={f.photo} busy={up} onPick={pick} label={T('ग्रुप की फोटो (वैकल्पिक)', 'Group photo (optional)')} />
        <Field label={T('ग्रुप का नाम', 'Group name')} required><Input value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label={T('विवरण / नियम (वैकल्पिक)', 'Description / rules (optional)')}><Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        {canOfficial && (
          <div className="grid gap-2 rounded-2xl bg-canvas p-3">
            <label className="flex items-start gap-3"><input type="checkbox" className="mt-1 size-5 accent-[#6d28d9]" checked={f.official} onChange={(e) => setF({ ...f, official: e.target.checked })} />
              <span><b>{T('संस्था का आधिकारिक ग्रुप', 'Official organization group')}</b><br /><span className="text-sm text-muted">{T('सदस्य सीधे जुड़ेंगे। केवल संस्था एडमिन सदस्य जोड़/हटा सकेंगे।', 'Members are added directly. Only org admins can add or remove members.')}</span></span></label>
            {f.official && (
              <label className="flex items-start gap-3"><input type="checkbox" className="mt-1 size-5 accent-[#6d28d9]" checked={f.adminOnly} onChange={(e) => setF({ ...f, adminOnly: e.target.checked })} />
                <span><b>{T('केवल एडमिन संदेश भेज सकें', 'Only admins can send messages')}</b><br /><span className="text-sm text-muted">{T('घोषणा / सूचना वाले ग्रुप के लिए', 'For announcement groups')}</span></span></label>
            )}
          </div>
        )}
        {!f.official && <p className="text-sm text-muted">{T('जिन्हें आप चुनेंगे, उन्हें आमंत्रण जाएगा; वे स्वीकार करने पर ही जुड़ेंगे।', 'People you choose get an invitation and join only if they accept.')}</p>}
        <Button disabled={!f.name.trim() || up} onClick={() => setStep(2)}>{T('आगे: सदस्य चुनें', 'Next: choose members')}</Button>
      </div>
    </Modal>
  );
}

function OfficialGroups({ org, onClose, onOpen, T, lang, toast }) {
  const list = useAsync(async () => (await supabase.rpc('official_groups', { p_org: org.id })).data || [], [org.id]);
  async function open(g) {
    if (!g.i_am_member) {
      const { error } = await supabase.rpc('join_official_group_as_admin', { p_conv: g.id });
      if (error) return toast(errText(error, lang), 'err');
    }
    onOpen(g.id);
  }
  return (
    <Modal open onClose={onClose} title={T('संस्था के आधिकारिक ग्रुप', 'Official groups')}>
      {list.loading ? <Loading /> : !list.data.length ? <Empty title={T('अभी कोई आधिकारिक ग्रुप नहीं', 'No official groups yet')}>{T('"नया ग्रुप" से बनाइए और "संस्था का आधिकारिक ग्रुप" चुनिए।', 'Use "New group" and tick "Official organization group".')}</Empty> : (
        <div className="grid gap-2">
          {list.data.map((g) => (
            <button key={g.id} onClick={() => open(g)} className="flex items-center gap-3 rounded-xl border border-line p-3 text-left hover:border-brand">
              <GroupAvatar src={g.photo_url} name={g.name} size={44} official />
              <span className="min-w-0 flex-1"><span className="block truncate font-bold">{g.name}</span>
                <span className="text-sm text-muted">{T(`${g.member_count} सदस्य`, `${g.member_count} members`)}{g.admin_only ? T(' · केवल एडमिन', ' · admins only') : ''}</span></span>
              {!g.i_am_member && <Badge color="amber">{T('आप सदस्य नहीं', 'Not a member')}</Badge>}
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

export { loadDirectory };
