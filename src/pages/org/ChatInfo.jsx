import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLang } from '../../lib/i18n';
import { errText, uploadPublic } from '../../lib/util';
import { openExternal } from '../../lib/native';
import { fmtDay, signUrls } from '../../lib/chat';
import { Avatar, Badge, Button, Field, ImagePicker, Input, Loading, Modal, Textarea, cx, useToast } from '../../components/ui';
import { GroupAvatar, PickMembers } from './Chats';

export default function ChatInfo({ conv, members, dir, me, isManager, other, blockedByMe, onBlocked, onClose, onChanged, onLeft, starred, onJump }) {
  const { user } = useAuth();
  const { lang, T } = useLang();
  const toast = useToast();
  const [tab, setTab] = useState(conv.kind === 'direct' ? 'about' : 'members');
  const [edit, setEdit] = useState(null);
  const [adding, setAdding] = useState(false);
  const [media, setMedia] = useState(null);
  const group = conv.kind !== 'direct';
  const name = (uid) => dir.map[uid]?.full_name || T('पूर्व सदस्य', 'Former member');
  const rpc = async (fn, args, ok) => { const { error } = await supabase.rpc(fn, args); if (error) { toast(errText(error, lang), 'err'); return false; } if (ok) toast(ok); onChanged(); return true; };

  useEffect(() => {
    if (tab !== 'media' || media) return;
    supabase.from('messages').select('id,kind,attachment,created_at').eq('conversation_id', conv.id).not('attachment', 'is', null).is('deleted_at', null)
      .order('created_at', { ascending: false }).limit(60)
      .then(async ({ data }) => { const rows = (data || []).filter((m) => m.attachment?.path); const urls = await signUrls(rows.map((m) => m.attachment.path)); setMedia(rows.map((m) => ({ ...m, url: urls[m.attachment.path] }))); });
  }, [tab, media, conv.id]);

  async function setMine(patch, msg) {
    const { error } = await supabase.from('conversation_members').update(patch).eq('conversation_id', conv.id).eq('user_id', user.id);
    if (error) return toast(errText(error, lang), 'err');
    toast(msg); onChanged();
  }
  async function toggleBlock() {
    if (blockedByMe) await supabase.from('user_blocks').delete().eq('blocker_id', user.id).eq('blocked_id', other.user_id);
    else {
      if (!window.confirm(T('इन्हें ब्लॉक करें? ये आपको संदेश नहीं भेज सकेंगे।', 'Block this person? They will not be able to message you.'))) return;
      await supabase.from('user_blocks').insert({ blocker_id: user.id, blocked_id: other.user_id });
    }
    onBlocked(!blockedByMe);
    toast(blockedByMe ? T('अनब्लॉक किया', 'Unblocked') : T('ब्लॉक किया', 'Blocked'));
  }

  const active = members.filter((m) => m.status === 'active' || m.status === 'invited')
    .sort((a, b) => (a.role === b.role ? name(a.user_id).localeCompare(name(b.user_id)) : a.role === 'admin' ? -1 : 1));
  const otherInfo = other ? dir.map[other.user_id] : null;

  return (
    <Modal open onClose={onClose} title={group ? T('ग्रुप की जानकारी', 'Group info') : T('संपर्क की जानकारी', 'Contact info')} wide>
      <div className="grid gap-4">
        <div className="flex flex-col items-center text-center">
          {group ? <GroupAvatar src={conv.photo_url} size={88} official={conv.kind === 'official_group'} /> : <Avatar src={otherInfo?.photo_url} name={otherInfo?.full_name} size={88} />}
          <p className="mt-2 text-xl font-extrabold">{group ? conv.name : otherInfo?.full_name || T('पूर्व सदस्य', 'Former member')}</p>
          {group ? (
            <p className="text-sm text-muted">{conv.kind === 'official_group' ? T('संस्था का आधिकारिक ग्रुप', 'Official organization group') : T('निजी ग्रुप', 'Private group')} · {T(`${members.filter((m) => m.status === 'active').length} सदस्य`, `${members.filter((m) => m.status === 'active').length} members`)}</p>
          ) : (
            <p className="text-sm text-muted">{[otherInfo?.designation, otherInfo?.district, otherInfo?.member_code].filter(Boolean).join(' · ')}</p>
          )}
          {conv.description && <p className="mt-2 max-w-md whitespace-pre-line text-sm">{conv.description}</p>}
          {group && isManager && <Button size="sm" variant="soft" className="mt-2" onClick={() => setEdit({ name: conv.name, description: conv.description || '', photo_url: conv.photo_url || '' })}>{T('ग्रुप बदलें', 'Edit group')}</Button>}
        </div>

        <div className="grid gap-2 rounded-2xl bg-canvas p-3">
          <Toggle label={T('सूचनाएँ म्यूट करें', 'Mute notifications')} on={me?.muted} onChange={(v) => setMine({ muted: v }, v ? T('म्यूट किया', 'Muted') : T('म्यूट हटाया', 'Unmuted'))} />
          <Toggle label={T('आर्काइव करें', 'Archive chat')} on={me?.archived} onChange={(v) => setMine({ archived: v }, v ? T('आर्काइव किया', 'Archived') : T('आर्काइव से हटाया', 'Unarchived'))} />
          {group && isManager && <Toggle label={T('केवल एडमिन संदेश भेज सकें', 'Only admins can send messages')} on={conv.admin_only} onChange={(v) => rpc('update_group', { p_conv: conv.id, p: { admin_only: v } }, T('सेटिंग बदली', 'Setting changed'))} />}
        </div>

        <div className="flex gap-2 border-b border-line">
          {[group && ['members', T('सदस्य', 'Members')], !group && ['about', T('जानकारी', 'About')], ['media', T('मीडिया', 'Media')], ['starred', T('स्टार', 'Starred')]].filter(Boolean).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={cx('border-b-[3px] px-3 py-2 font-semibold', tab === k ? 'border-brand text-brand' : 'border-transparent text-muted')}>{l}</button>
          ))}
        </div>

        {tab === 'members' && (
          <div className="grid gap-1">
            {isManager && <Button variant="soft" onClick={() => setAdding(true)}>+ {conv.kind === 'official_group' ? T('सदस्य जोड़ें', 'Add members') : T('सदस्य आमंत्रित करें', 'Invite members')}</Button>}
            {conv.kind === 'official_group' && !isManager && <p className="text-sm text-muted">{T('इस ग्रुप के सदस्य केवल संस्था के एडमिन जोड़ या हटा सकते हैं।', 'Only organization admins can add or remove members of this group.')}</p>}
            {active.map((m) => (
              <div key={m.user_id} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-canvas">
                <Avatar src={dir.map[m.user_id]?.photo_url} name={name(m.user_id)} size={40} />
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{m.user_id === user.id ? T('आप', 'You') : name(m.user_id)}</span>
                  <span className="block truncate text-xs text-muted">{dir.map[m.user_id]?.designation}</span></span>
                {m.role === 'admin' && <Badge color="brand">{T('एडमिन', 'Admin')}</Badge>}
                {m.status === 'invited' && <Badge color="amber">{T('आमंत्रित', 'Invited')}</Badge>}
                {isManager && m.user_id !== user.id && (
                  <select className="h-9 rounded-lg border border-line bg-white px-1 text-sm" value="" onChange={(e) => {
                    const v = e.target.value; e.target.value = '';
                    if (v === 'admin') rpc('set_group_admin', { p_conv: conv.id, p_user: m.user_id, p_admin: true }, T('एडमिन बनाया', 'Made admin'));
                    if (v === 'member') rpc('set_group_admin', { p_conv: conv.id, p_user: m.user_id, p_admin: false }, T('एडमिन हटाया', 'Admin removed'));
                    if (v === 'remove' && window.confirm(T('इन्हें ग्रुप से हटाएँ?', 'Remove from group?'))) rpc('remove_group_member', { p_conv: conv.id, p_user: m.user_id }, T('हटाया गया', 'Removed'));
                  }}>
                    <option value="">⋯</option>
                    {m.status === 'active' && m.role !== 'admin' && <option value="admin">{T('एडमिन बनाएँ', 'Make admin')}</option>}
                    {m.role === 'admin' && <option value="member">{T('एडमिन हटाएँ', 'Remove admin')}</option>}
                    <option value="remove">{T('ग्रुप से हटाएँ', 'Remove')}</option>
                  </select>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'about' && other && (
          <div className="grid gap-3">
            <p className="rounded-2xl bg-[#fff6d6] p-3 text-sm text-[#6b5a1e]">🔒 {T('यह आपकी निजी चैट है। संस्था के एडमिन या दूसरे सदस्य इसे नहीं देख सकते।', 'This is a private chat. Organization admins and other members cannot see it.')}</p>
            <Button variant={blockedByMe ? 'outline' : 'danger'} onClick={toggleBlock}>{blockedByMe ? T('अनब्लॉक करें', 'Unblock') : T(`${otherInfo?.full_name || ''} को ब्लॉक करें`, `Block ${otherInfo?.full_name || ''}`)}</Button>
          </div>
        )}

        {tab === 'media' && (!media ? <Loading /> : !media.length ? <p className="p-4 text-center text-sm text-muted">{T('अभी कोई फोटो या फ़ाइल नहीं', 'No photos or files yet')}</p> : (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {media.map((m) => (m.kind === 'image'
              ? <button key={m.id} onClick={() => m.url && openExternal(m.url)}><img src={m.url} alt="" className="aspect-square w-full rounded-lg object-cover" /></button>
              : <button key={m.id} onClick={() => m.url && openExternal(m.url)} className="flex aspect-square flex-col items-center justify-center gap-1 rounded-lg bg-canvas p-2 text-center text-xs">
                  <span className="text-2xl">{m.kind === 'voice' ? '🎤' : m.kind === 'video' ? '🎬' : '📄'}</span><span className="line-clamp-2 break-all">{m.attachment?.name}</span>
                  <span className="text-muted">{fmtDay(m.created_at, T)}</span></button>))}
          </div>
        ))}

        {tab === 'starred' && (!starred.length ? <p className="p-4 text-center text-sm text-muted">{T('इस चैट में अभी कोई स्टार संदेश नहीं', 'No starred messages in this chat')}</p> : (
          <div className="grid gap-1">
            {starred.map((m) => (
              <button key={m.id} onClick={() => onJump(m.id)} className="rounded-xl px-3 py-2 text-left hover:bg-canvas">
                <span className="text-xs text-muted">⭐ {name(m.sender_id)} · {fmtDay(m.created_at, T)}</span>
                <span className="line-clamp-2 block text-sm">{m.body || T('मीडिया', 'Media')}</span>
              </button>
            ))}
          </div>
        ))}

        {conv.kind === 'private_group' && (
          <Button variant="ghost" className="text-red-600" onClick={async () => { if (window.confirm(T('क्या आप यह ग्रुप छोड़ना चाहते हैं?', 'Leave this group?')) && await rpc('leave_group', { p_conv: conv.id }, T('ग्रुप छोड़ दिया', 'You left the group'))) onLeft(); }}>
            {T('ग्रुप छोड़ें', 'Leave group')}
          </Button>
        )}
      </div>

      {adding && (
        <PickMembers title={conv.kind === 'official_group' ? T('सदस्य जोड़ें', 'Add members') : T('सदस्य आमंत्रित करें', 'Invite members')} dir={dir} me={user.id}
          exclude={members.filter((m) => m.status === 'active' || m.status === 'invited').map((m) => m.user_id)} onClose={() => setAdding(false)} T={T}
          cta={T('जोड़ें', 'Add')}
          onPick={async (ids) => { if (await rpc('add_group_members', { p_conv: conv.id, p_users: ids }, conv.kind === 'official_group' ? T('सदस्य जोड़े गए', 'Members added') : T('आमंत्रण भेजे गए', 'Invitations sent'))) setAdding(false); }} />
      )}
      {edit && <EditGroup conv={conv} value={edit} onClose={() => setEdit(null)} onSave={async (p) => { if (await rpc('update_group', { p_conv: conv.id, p }, T('ग्रुप अपडेट हुआ', 'Group updated'))) setEdit(null); }} T={T} lang={lang} toast={toast} me={user.id} />}
    </Modal>
  );
}

function Toggle({ label, on, onChange }) {
  return (
    <button onClick={() => onChange(!on)} className="flex items-center justify-between gap-3 py-1 text-left font-semibold">
      <span>{label}</span>
      <span className={cx('relative h-7 w-12 shrink-0 rounded-full transition', on ? 'bg-brand' : 'bg-slate-300')}>
        <span className={cx('absolute top-1 size-5 rounded-full bg-white shadow transition-all', on ? 'left-6' : 'left-1')} />
      </span>
    </button>
  );
}

function EditGroup({ value, onClose, onSave, T, lang, toast, me }) {
  const [f, setF] = useState(value);
  const [up, setUp] = useState(false);
  return (
    <Modal open onClose={onClose} title={T('ग्रुप बदलें', 'Edit group')}>
      <div className="grid gap-3">
        <ImagePicker round value={f.photo_url} busy={up} label={T('ग्रुप की फोटो', 'Group photo')}
          onPick={async (file) => { setUp(true); try { const u = await uploadPublic(`u/${me}`, file, 'group'); setF((x) => ({ ...x, photo_url: u })); } catch (e) { toast(errText(e, lang), 'err'); } setUp(false); }} />
        <Field label={T('नाम', 'Name')}><Input value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label={T('विवरण / नियम', 'Description / rules')}><Textarea rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Button disabled={up || !f.name.trim()} onClick={() => onSave(f)}>{T('सेव करें', 'Save')}</Button>
      </div>
    </Modal>
  );
}
