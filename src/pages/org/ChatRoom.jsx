import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLang } from '../../lib/i18n';
import { copyText, errText } from '../../lib/util';
import { openExternal } from '../../lib/native';
import { QUICK_REACTIONS, fmtClock, fmtDay, fmtSize, lastSeenText, nameColor, signUrls, systemText, uploadChatFile, useDirectory } from '../../lib/chat';
import { Avatar, Button, Field, Input, Loading, Modal, Spinner, Textarea, cx, useToast } from '../../components/ui';
import { useOrg } from './OrgShell';
import { GroupAvatar } from './Chats';
import ChatInfo from './ChatInfo';

const PAGE = 40;
const Icon = ({ d, size = 22, fill }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);
const I = {
  back: 'M15 18l-6-6 6-6', search: 'M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16zM21 21l-4.3-4.3', more: 'M12 5h.01M12 12h.01M12 19h.01',
  clip: 'M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5',
  send: 'M3 11.5L21 3l-8.5 18-2.2-7.3L3 11.5z', mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  x: 'M6 6l12 12M18 6L6 18', pin: 'M9 4h6l-1 6 3 3H7l3-3-1-6zM12 13v8', star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
};

function linkify(text) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return parts.map((p, i) => (/^https?:\/\//.test(p)
    ? <a key={i} href={p} target="_blank" rel="noreferrer" className="break-all text-brand underline">{p}</a> : p));
}

export default function ChatRoom() {
  const { convId } = useParams();
  const { org, online, can } = useOrg();
  const { user } = useAuth();
  const { lang, T } = useLang();
  const toast = useToast();
  const nav = useNavigate();
  const dir = useDirectory(org.id);
  const [conv, setConv] = useState(undefined);
  const [members, setMembers] = useState([]);
  const [msgs, setMsgs] = useState([]);
  const [reactions, setReactions] = useState({});
  const [votes, setVotes] = useState({});
  const [stars, setStars] = useState(() => new Set());
  const [urls, setUrls] = useState({});
  const [hasMore, setHasMore] = useState(false);
  const [loadingOld, setLoadingOld] = useState(false);
  const [typing, setTyping] = useState({});
  const [reply, setReply] = useState(null);
  const [editing, setEditing] = useState(null);
  const [text, setText] = useState('');
  const [sheet, setSheet] = useState(null);
  const [modal, setModal] = useState(null);
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [highlight, setHighlight] = useState(null);
  const listRef = useRef();
  const typingCh = useRef();
  const lastTyping = useRef(0);
  const atBottom = useRef(true);

  const me = members.find((m) => m.user_id === user.id);
  const other = conv?.kind === 'direct' ? members.find((m) => m.user_id !== user.id) : null;
  const otherInfo = other ? dir.map[other.user_id] : null;
  const isManager = conv && (conv.kind === 'direct' || (conv.kind === 'private_group' && me?.role === 'admin') || (conv.kind === 'official_group' && can('groups')));
  const activeOthers = members.filter((m) => m.status === 'active' && m.user_id !== user.id);
  const nameOf = useCallback((uid) => (uid === user.id ? T('आप', 'You') : dir.map[uid]?.full_name || T('पूर्व सदस्य', 'Former member')), [dir, user.id, T]);

  // ---------- loading ----------
  const loadConv = useCallback(async () => {
    const [{ data: c }, { data: mem }] = await Promise.all([
      supabase.from('conversations').select('*').eq('id', convId).maybeSingle(),
      supabase.from('conversation_members').select('*').eq('conversation_id', convId),
    ]);
    setConv(c || null); setMembers(mem || []);
    return { c, mem };
  }, [convId]);

  const hydrate = useCallback(async (page) => {
    const ids = page.filter((m) => !String(m.id).startsWith('tmp')).map((m) => m.id);
    if (!ids.length) return;
    const polls = page.filter((m) => m.kind === 'poll').map((m) => m.id);
    const [r, v, s] = await Promise.all([
      supabase.from('message_reactions').select('message_id,user_id,emoji').in('message_id', ids),
      polls.length ? supabase.from('poll_votes').select('message_id,user_id,option_index').in('message_id', polls) : Promise.resolve({ data: [] }),
      supabase.from('message_stars').select('message_id').eq('user_id', user.id).in('message_id', ids),
    ]);
    setReactions((prev) => { const n = { ...prev }; ids.forEach((id) => { n[id] = {}; }); (r.data || []).forEach((x) => { n[x.message_id][x.user_id] = x.emoji; }); return n; });
    if (polls.length) setVotes((prev) => { const n = { ...prev }; polls.forEach((id) => { n[id] = {}; }); (v.data || []).forEach((x) => { (n[x.message_id][x.user_id] ||= []).push(x.option_index); }); return n; });
    setStars((prev) => new Set([...prev, ...(s.data || []).map((x) => x.message_id)]));
    const paths = page.map((m) => m.attachment?.path).filter(Boolean);
    if (paths.length) { const u = await signUrls(paths); setUrls((prev) => ({ ...prev, ...u })); }
  }, [user.id]);

  const loadPage = useCallback(async (before) => {
    let q = supabase.from('messages').select('*').eq('conversation_id', convId).order('created_at', { ascending: false }).limit(PAGE);
    if (before) q = q.lt('created_at', before);
    const { data } = await q;
    const page = (data || []).reverse();
    setHasMore((data || []).length === PAGE);
    setMsgs((prev) => (before ? [...page, ...prev] : page));
    hydrate(page);
  }, [convId, hydrate]);

  const markRead = useCallback(() => { if (document.visibilityState === 'visible') supabase.rpc('mark_read', { p_conv: convId }).then(() => {}); }, [convId]);

  useEffect(() => {
    setConv(undefined); setMsgs([]); setReply(null); setEditing(null); setText('');
    loadConv().then(({ c, mem }) => {
      if (!c) return;
      atBottom.current = true;
      loadPage();
      markRead();
      const o = c.kind === 'direct' && (mem || []).find((m) => m.user_id !== user.id);
      if (o) supabase.from('user_blocks').select('blocked_id').eq('blocker_id', user.id).eq('blocked_id', o.user_id).then(({ data }) => setBlockedByMe(!!data?.length));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convId]);

  // ---------- live updates ----------
  useEffect(() => {
    const ch = supabase.channel(`room-${convId}-${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${convId}` }, ({ new: m }) => {
        setMsgs((prev) => {
          if (prev.some((x) => x.id === m.id)) return prev;
          if (m.sender_id === user.id && prev.some((x) => x.pending)) return prev;
          return [...prev, m];
        });
        hydrate([m]);
        if (m.sender_id !== user.id) { markRead(); setTyping((t) => ({ ...t, [m.sender_id]: 0 })); }
        if (atBottom.current) setTimeout(scrollDown, 50);
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: `conversation_id=eq.${convId}` }, ({ new: m }) => {
        setMsgs((prev) => prev.map((x) => (x.id === m.id ? m : x)));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions', filter: `conversation_id=eq.${convId}` }, ({ eventType, new: n, old: o }) => {
        setReactions((prev) => {
          const r = { ...prev };
          if (eventType === 'DELETE') { if (r[o.message_id]) { r[o.message_id] = { ...r[o.message_id] }; delete r[o.message_id][o.user_id]; } }
          else r[n.message_id] = { ...(r[n.message_id] || {}), [n.user_id]: n.emoji };
          return r;
        });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'poll_votes', filter: `conversation_id=eq.${convId}` }, ({ new: n, old: o }) => {
        const id = n?.message_id || o?.message_id;
        if (id) supabase.from('poll_votes').select('user_id,option_index').eq('message_id', id).then(({ data }) => {
          const map = {}; (data || []).forEach((x) => { (map[x.user_id] ||= []).push(x.option_index); });
          setVotes((prev) => ({ ...prev, [id]: map }));
        });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_members', filter: `conversation_id=eq.${convId}` }, () => {
        supabase.from('conversation_members').select('*').eq('conversation_id', convId).then(({ data }) => data && setMembers(data));
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversations', filter: `id=eq.${convId}` }, ({ new: c }) => setConv(c))
      .subscribe();
    const tch = supabase.channel(`typing-${convId}`)
      .on('broadcast', { event: 'typing' }, ({ payload }) => { if (payload?.uid && payload.uid !== user.id) setTyping((t) => ({ ...t, [payload.uid]: Date.now() })); })
      .subscribe();
    typingCh.current = tch;
    const vis = () => markRead();
    document.addEventListener('visibilitychange', vis);
    return () => { supabase.removeChannel(ch); supabase.removeChannel(tch); document.removeEventListener('visibilitychange', vis); };
  }, [convId, user.id, hydrate, markRead]);

  useEffect(() => { if (atBottom.current) requestAnimationFrame(scrollDown); }, [msgs.length]);
  const onMediaLoad = () => { if (atBottom.current) scrollDown(); };

  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1500); return () => clearInterval(t); }, []);
  const typingNames = Object.entries(typing).filter(([, ts]) => Date.now() - ts < 4000).map(([uid]) => nameOf(uid).split(' ')[0]);

  function scrollDown() { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }
  function onScroll() {
    const el = listRef.current;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  }
  async function loadOlder() {
    if (!msgs.length) return;
    const el = listRef.current; const h = el.scrollHeight;
    setLoadingOld(true); await loadPage(msgs.find((m) => !m.pending)?.created_at); setLoadingOld(false);
    requestAnimationFrame(() => { el.scrollTop = el.scrollHeight - h; });
  }

  // ---------- sending ----------
  async function send(kind, body, attachment, poll, forwarded) {
    const tmpId = `tmp-${Date.now()}`;
    const tmp = { id: tmpId, pending: true, conversation_id: convId, sender_id: user.id, kind, body, attachment, poll, reply_to: reply?.id || null, created_at: new Date().toISOString() };
    setMsgs((prev) => [...prev, tmp]); setReply(null); atBottom.current = true; setTimeout(scrollDown, 30);
    const { data, error } = await supabase.rpc('send_message', {
      p_conv: convId, p_kind: kind, p_body: body || null, p_attachment: attachment || null, p_reply_to: tmp.reply_to, p_poll: poll || null, p_forwarded: !!forwarded,
    });
    setMsgs((prev) => {
      const rest = prev.filter((x) => x.id !== tmpId);
      if (error || !data) return rest;
      return rest.some((x) => x.id === data.id) ? rest : [...rest, data];
    });
    if (error) { toast(errText(error, lang), 'err'); if (kind === 'text') setText(body); return null; }
    hydrate([data]);
    return data;
  }

  async function submitText() {
    const body = text.trim();
    if (!body) return;
    if (editing) {
      const { error } = await supabase.rpc('edit_message', { p_id: editing.id, p_body: body });
      if (error) return toast(errText(error, lang), 'err');
      setMsgs((prev) => prev.map((x) => (x.id === editing.id ? { ...x, body, edited_at: new Date().toISOString() } : x)));
      setEditing(null); setText(''); return;
    }
    setText('');
    await send('text', body);
  }

  function onType(v) {
    setText(v);
    if (Date.now() - lastTyping.current > 2500 && v.trim()) {
      lastTyping.current = Date.now();
      typingCh.current?.send({ type: 'broadcast', event: 'typing', payload: { uid: user.id } });
    }
  }

  async function sendFile(file, kindHint) {
    setUploading(true);
    try {
      const { kind, attachment } = await uploadChatFile(convId, file, kindHint);
      const caption = kind === 'image' || kind === 'video' ? text.trim() : '';
      if (caption) setText('');
      await send(kind, caption, attachment);
    } catch (e) { toast(errText(e, lang), 'err'); }
    setUploading(false);
  }

  // ---------- message actions ----------
  const canDeleteAll = (m) => m && !m.deleted_at && m.kind !== 'system' && (
    (m.sender_id === user.id && Date.now() - new Date(m.created_at) < 3600_000)
    || (conv.kind !== 'direct' && isManager) || (conv.kind === 'official_group' && can('chat')));
  async function act(type, m) {
    setSheet(null);
    const rpc = async (fn, args, okMsg) => { const { error } = await supabase.rpc(fn, args); if (error) toast(errText(error, lang), 'err'); else if (okMsg) toast(okMsg); return !error; };
    if (type === 'reply') setReply(m);
    if (type === 'copy') toast((await copyText(m.body || '')) ? T('कॉपी हो गया', 'Copied') : m.body);
    if (type === 'edit') { setEditing(m); setText(m.body); }
    if (type === 'star') {
      if (stars.has(m.id)) { await supabase.from('message_stars').delete().eq('message_id', m.id).eq('user_id', user.id); setStars((s) => { const n = new Set(s); n.delete(m.id); return n; }); }
      else { await supabase.from('message_stars').insert({ message_id: m.id, user_id: user.id }); setStars((s) => new Set([...s, m.id])); }
    }
    if (type === 'pin') await rpc('pin_message', { p_conv: convId, p_message: conv.pinned_message_id === m.id ? null : m.id }, conv.pinned_message_id === m.id ? T('पिन हटाया', 'Unpinned') : T('संदेश पिन हुआ', 'Message pinned'));
    if (type === 'hide') {
      const { error } = await supabase.from('message_hidden').insert({ message_id: m.id, user_id: user.id });
      if (error) toast(errText(error, lang), 'err'); else setMsgs((prev) => prev.filter((x) => x.id !== m.id));
    }
    if (type === 'deleteAll' && window.confirm(T('यह संदेश सबके लिए हटाएँ?', 'Delete this message for everyone?'))) {
      if (await rpc('delete_message_for_all', { p_id: m.id })) setMsgs((prev) => prev.map((x) => (x.id === m.id ? { ...x, body: null, attachment: null, poll: null, deleted_at: new Date().toISOString() } : x)));
    }
    if (type === 'forward') setModal({ forward: m });
    if (type === 'report') setModal({ report: m });
    if (type === 'readby') setModal({ readby: m });
  }
  async function react(m, emoji) {
    setSheet(null);
    setReactions((prev) => { const r = { ...(prev[m.id] || {}) }; if (r[user.id] === emoji) delete r[user.id]; else r[user.id] = emoji; return { ...prev, [m.id]: r }; });
    const { error } = await supabase.rpc('toggle_reaction', { p_id: m.id, p_emoji: emoji });
    if (error) toast(errText(error, lang), 'err');
  }
  async function vote(m, idx) {
    const mine = votes[m.id]?.[user.id] || [];
    const multiple = m.poll?.multiple;
    const next = multiple ? (mine.includes(idx) ? mine.filter((x) => x !== idx) : [...mine, idx]) : (mine.includes(idx) ? [] : [idx]);
    setVotes((prev) => ({ ...prev, [m.id]: { ...(prev[m.id] || {}), [user.id]: next } }));
    const { error } = await supabase.rpc('vote_poll', { p_id: m.id, p_options: next });
    if (error) toast(errText(error, lang), 'err');
  }
  function jumpTo(id) {
    const el = document.getElementById(`msg-${id}`);
    if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); setHighlight(id); setTimeout(() => setHighlight(null), 1600); return true; }
    return false;
  }

  // ---------- ticks ----------
  const tickState = (m) => {
    if (m.pending) return 'pending';
    if (!activeOthers.length) return 'sent';
    if (activeOthers.every((o) => new Date(o.last_read_at) >= new Date(m.created_at))) return 'read';
    if (activeOthers.every((o) => new Date(o.last_delivered_at) >= new Date(m.created_at))) return 'delivered';
    return 'sent';
  };

  const byId = useMemo(() => Object.fromEntries(msgs.map((m) => [m.id, m])), [msgs]);
  const pinned = conv?.pinned_message_id ? byId[conv.pinned_message_id] : null;

  if (conv === undefined) return <Overlay><Loading /></Overlay>;
  if (conv === null || (me && me.status !== 'active')) {
    return (
      <Overlay>
        <div className="grid flex-1 place-items-center p-6 text-center">
          <div><p className="font-bold">{T('यह चैट आपके लिए उपलब्ध नहीं है', 'This chat is not available to you')}</p>
            <Button className="mt-4" variant="outline" onClick={() => nav(`/org/${org.id}/chats`)}>{T('चैट सूची', 'Chat list')}</Button></div>
        </div>
      </Overlay>
    );
  }

  const title = conv.kind === 'direct' ? (otherInfo?.full_name || T('पूर्व सदस्य', 'Former member')) : conv.name;
  const subtitle = typingNames.length
    ? (conv.kind === 'direct' ? T('लिख रहे हैं…', 'typing…') : T(`${typingNames.join(', ')} लिख रहे हैं…`, `${typingNames.join(', ')} typing…`))
    : conv.kind === 'direct' ? lastSeenText(otherInfo?.last_seen_at, online.has(other?.user_id), T)
      : T(`${members.filter((m) => m.status === 'active').length} सदस्य`, `${members.filter((m) => m.status === 'active').length} members`);
  const otherGone = conv.kind === 'direct' && other && !dir.map[other.user_id] && dir.list.length > 0;
  const cannotPost = conv.admin_only && me?.role !== 'admin' && !isManager;

  let lastDay = '';
  return (
    <Overlay>
      <header className="flex items-center gap-2 border-b border-line bg-white px-2 py-2">
        <button onClick={() => nav(`/org/${org.id}/chats`)} className="grid size-10 place-items-center rounded-full hover:bg-black/5" aria-label={T('वापस', 'Back')}><Icon d={I.back} /></button>
        <button onClick={() => setModal('info')} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          {conv.kind === 'direct' ? <Avatar src={otherInfo?.photo_url} name={title} size={40} /> : <GroupAvatar src={conv.photo_url} size={40} official={conv.kind === 'official_group'} />}
          <span className="min-w-0"><span className="block truncate font-bold leading-tight">{title}</span>
            <span className={cx('block truncate text-xs', typingNames.length ? 'font-semibold text-emerald-600' : 'text-muted')}>{subtitle}</span></span>
        </button>
        <button onClick={() => setModal('search')} className="grid size-10 place-items-center rounded-full hover:bg-black/5" aria-label={T('खोजें', 'Search')}><Icon d={I.search} /></button>
        <button onClick={() => setModal('info')} className="grid size-10 place-items-center rounded-full hover:bg-black/5" aria-label={T('जानकारी', 'Info')}><Icon d={I.more} /></button>
      </header>

      {pinned && (
        <button onClick={() => jumpTo(pinned.id)} className="flex items-center gap-2 border-b border-line bg-white/95 px-4 py-2 text-left text-sm">
          <span className="text-brand"><Icon d={I.pin} size={16} /></span>
          <span className="truncate"><b>{T('पिन किया गया', 'Pinned')}:</b> {pinned.body || T('मीडिया', 'Media')}</span>
        </button>
      )}

      <div ref={listRef} onScroll={onScroll} className="flex-1 overflow-y-auto bg-[#f3eefa] px-3 py-3">
        <div className="mx-auto grid max-w-3xl gap-1">
          {hasMore && <button onClick={loadOlder} className="mx-auto mb-2 rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-brand shadow-sm">{loadingOld ? '…' : T('पुराने संदेश देखें', 'Load older messages')}</button>}
          {conv.kind === 'direct' && !hasMore && (
            <p className="mx-auto mb-2 max-w-sm rounded-xl bg-[#fff6d6] px-3 py-2 text-center text-xs text-[#6b5a1e]">
              🔒 {T('यह आपकी निजी चैट है। संस्था के एडमिन या दूसरे सदस्य इसे नहीं देख सकते।', 'This is a private chat. Organization admins and other members cannot see it.')}
            </p>
          )}
          {msgs.map((m, i) => {
            const day = new Date(m.created_at).toDateString();
            const sep = day !== lastDay; lastDay = day;
            const prev = msgs[i - 1];
            const grouped = prev && !sep && prev.sender_id === m.sender_id && prev.kind !== 'system' && new Date(m.created_at) - new Date(prev.created_at) < 300_000;
            return (
              <div key={m.id}>
                {sep && <p className="mx-auto my-2 w-fit rounded-lg bg-white/90 px-3 py-1 text-xs font-semibold text-muted shadow-sm">{fmtDay(m.created_at, T)}</p>}
                {m.kind === 'system'
                  ? <p className="mx-auto my-1 w-fit max-w-[85%] rounded-lg bg-white/80 px-3 py-1 text-center text-xs text-muted">{systemText(m, nameOf(m.sender_id), T)}</p>
                  : <Bubble m={m} mine={m.sender_id === user.id} showName={conv.kind !== 'direct' && !grouped} name={nameOf(m.sender_id)} grouped={grouped}
                      url={m.attachment ? urls[m.attachment.path] : null} replyMsg={m.reply_to ? byId[m.reply_to] : null} replyName={m.reply_to && byId[m.reply_to] ? nameOf(byId[m.reply_to].sender_id) : ''}
                      reactions={reactions[m.id]} votes={votes[m.id]} starred={stars.has(m.id)} tick={tickState(m)} me={user.id} highlight={highlight === m.id}
                      onMenu={() => !m.pending && setSheet(m)} onVote={(idx) => vote(m, idx)} onReplyJump={() => jumpTo(m.reply_to)}
                      onImage={(u) => setModal({ image: u })} onFile={(u) => openExternal(u)} onMediaLoad={onMediaLoad} T={T} />}
              </div>
            );
          })}
        </div>
      </div>

      {otherGone ? <Bar>{T('यह सदस्य अब संस्था में सक्रिय नहीं है।', 'This member is no longer active in the organization.')}</Bar>
        : blockedByMe ? <Bar>{T('आपने इन्हें ब्लॉक किया है।', 'You blocked this person.')} <button className="font-bold text-brand underline" onClick={() => setModal('info')}>{T('अनब्लॉक करें', 'Unblock')}</button></Bar>
          : cannotPost ? <Bar>{T('इस ग्रुप में केवल एडमिन संदेश भेज सकते हैं।', 'Only admins can send messages in this group.')}</Bar>
            : <Composer text={text} onType={onType} onSubmit={submitText} reply={reply} replyName={reply ? nameOf(reply.sender_id) : ''} editing={editing}
                onCancel={() => { setReply(null); setEditing(null); if (editing) setText(''); }} onFile={sendFile} uploading={uploading}
                onPoll={conv.kind !== 'direct' ? () => setModal('poll') : null} onVoice={(file) => sendFile(file, 'voice')} T={T} toast={toast} lang={lang} />}

      {sheet && (
        <Modal open onClose={() => setSheet(null)} title={T('संदेश', 'Message')}>
          {!sheet.deleted_at && (
            <div className="mb-3 flex justify-between rounded-2xl bg-canvas p-2">
              {QUICK_REACTIONS.map((e) => (
                <button key={e} onClick={() => react(sheet, e)} className={cx('grid size-11 place-items-center rounded-full text-2xl hover:bg-white', reactions[sheet.id]?.[user.id] === e && 'bg-white ring-2 ring-brand')}>{e}</button>
              ))}
            </div>
          )}
          <div className="grid">
            {[
              !sheet.deleted_at && ['reply', T('जवाब दें', 'Reply')],
              sheet.body && !sheet.deleted_at && ['copy', T('कॉपी करें', 'Copy')],
              !sheet.deleted_at && sheet.kind !== 'poll' && ['forward', T('आगे भेजें', 'Forward')],
              !sheet.deleted_at && ['star', stars.has(sheet.id) ? T('स्टार हटाएँ', 'Unstar') : T('स्टार करें', 'Star')],
              isManager && !sheet.deleted_at && ['pin', conv.pinned_message_id === sheet.id ? T('पिन हटाएँ', 'Unpin') : T('पिन करें', 'Pin')],
              sheet.sender_id === user.id && sheet.kind === 'text' && !sheet.deleted_at && Date.now() - new Date(sheet.created_at) < 900_000 && ['edit', T('बदलें', 'Edit')],
              sheet.sender_id === user.id && conv.kind !== 'direct' && ['readby', T('किसने पढ़ा', 'Read by')],
              ['hide', T('मेरे लिए हटाएँ', 'Delete for me')],
              canDeleteAll(sheet) && ['deleteAll', T('सबके लिए हटाएँ', 'Delete for everyone')],
              sheet.sender_id !== user.id && !sheet.deleted_at && ['report', T('रिपोर्ट करें', 'Report')],
            ].filter(Boolean).map(([k, label]) => (
              <button key={k} onClick={() => act(k, sheet)} className={cx('rounded-xl px-3 py-3 text-left font-semibold hover:bg-canvas', (k === 'deleteAll' || k === 'report') && 'text-red-600')}>{label}</button>
            ))}
          </div>
        </Modal>
      )}

      {modal === 'info' && <ChatInfo conv={conv} members={members} dir={dir} me={me} isManager={isManager} other={other} blockedByMe={blockedByMe}
        onBlocked={setBlockedByMe} onClose={() => setModal(null)} onChanged={loadConv} onLeft={() => nav(`/org/${org.id}/chats`)}
        starred={msgs.filter((m) => stars.has(m.id))} onJump={(id) => { setModal(null); setTimeout(() => jumpTo(id), 100); }} />}
      {modal === 'search' && <SearchModal convId={convId} nameOf={nameOf} onClose={() => setModal(null)}
        onPick={(id) => { setModal(null); setTimeout(() => { if (!jumpTo(id)) toast(T('यह संदेश पुराना है, "पुराने संदेश देखें" दबाएँ।', 'This is older; tap "Load older messages".')); }, 100); }} T={T} />}
      {modal === 'poll' && <PollModal onClose={() => setModal(null)} onSend={async (poll) => { setModal(null); await send('poll', null, null, poll); }} T={T} />}
      {modal?.forward && <ForwardModal msg={modal.forward} org={org} fromConv={convId} onClose={() => setModal(null)} T={T} lang={lang} toast={toast} />}
      {modal?.report && <ReportModal msg={modal.report} onClose={() => setModal(null)} T={T} lang={lang} toast={toast} />}
      {modal?.readby && (
        <Modal open onClose={() => setModal(null)} title={T('किसने पढ़ा', 'Read by')}>
          <div className="grid gap-2">
            {activeOthers.map((o) => {
              const read = new Date(o.last_read_at) >= new Date(modal.readby.created_at);
              return <div key={o.user_id} className="flex items-center gap-3"><Avatar src={dir.map[o.user_id]?.photo_url} name={nameOf(o.user_id)} size={36} />
                <span className="flex-1 font-semibold">{nameOf(o.user_id)}</span><span className={cx('text-sm', read ? 'text-sky-600' : 'text-muted')}>{read ? T('पढ़ा ✓✓', 'Read ✓✓') : T('अभी नहीं', 'Not yet')}</span></div>;
            })}
          </div>
        </Modal>
      )}
      {modal?.image && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-black/90 p-3" onClick={() => setModal(null)}>
          <img src={modal.image} alt="" className="max-h-full max-w-full object-contain" />
        </div>
      )}
    </Overlay>
  );
}

const Overlay = ({ children }) => (
  <div className="fixed inset-0 z-50 flex flex-col bg-white md:inset-x-[max(0px,calc(50%-34rem))] md:my-4 md:overflow-hidden md:rounded-2xl md:border md:border-line md:shadow-2xl">{children}</div>
);
const Bar = ({ children }) => <div className="border-t border-line bg-white px-4 py-3 text-center text-sm text-muted safe-bottom">{children}</div>;

function Ticks({ state }) {
  if (state === 'pending') return <span className="text-[11px] text-muted">🕓</span>;
  const color = state === 'read' ? '#0ea5e9' : '#8b8f98';
  return (
    <svg width="18" height="11" viewBox="0 0 18 11" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-label={state}>
      <path d="M1 6l3 3 6-7" />{state !== 'sent' && <path d="M7 7.5l1.5 1.5 6-7" />}
    </svg>
  );
}

function Bubble({ m, mine, showName, name, grouped, url, replyMsg, replyName, reactions, votes, starred, tick, me, highlight, onMenu, onVote, onReplyJump, onImage, onFile, onMediaLoad, T }) {
  const press = useRef();
  const start = () => { press.current = setTimeout(onMenu, 450); };
  const stop = () => clearTimeout(press.current);
  const counts = Object.values(reactions || {}).reduce((a, e) => ({ ...a, [e]: (a[e] || 0) + 1 }), {});
  const totalVoters = Object.keys(votes || {}).filter((k) => votes[k]?.length).length;
  const optCount = (i) => Object.values(votes || {}).filter((arr) => arr.includes(i)).length;
  const myVotes = votes?.[me] || [];
  return (
    <div id={`msg-${m.id}`} className={cx('flex', mine ? 'justify-end' : 'justify-start', grouped ? 'mt-0.5' : 'mt-2')}>
      <div className="max-w-[82%] md:max-w-[65%]">
        <div onContextMenu={(e) => { e.preventDefault(); onMenu(); }} onTouchStart={start} onTouchEnd={stop} onTouchMove={stop} onDoubleClick={onMenu}
          className={cx('relative select-text rounded-2xl px-3 py-2 shadow-sm transition', mine ? 'rounded-tr-md bg-[#e9dcff]' : 'rounded-tl-md bg-white', highlight && 'ring-4 ring-amber-300')}>
          {showName && !mine && <p className="mb-0.5 text-xs font-bold" style={{ color: nameColor(m.sender_id || '') }}>{name}</p>}
          {m.forwarded && !m.deleted_at && <p className="mb-0.5 text-xs italic text-muted">↪ {T('आगे भेजा गया', 'Forwarded')}</p>}
          {m.reply_to && !m.deleted_at && (
            <button onClick={onReplyJump} className="mb-1 block w-full rounded-lg border-l-4 border-brand bg-black/5 px-2 py-1 text-left text-xs">
              <b className="block text-brand">{replyName || T('संदेश', 'Message')}</b>
              <span className="line-clamp-2 text-muted">{replyMsg ? (replyMsg.deleted_at ? T('हटाया गया संदेश', 'Deleted message') : replyMsg.body || (replyMsg.kind === 'voice' ? '🎤' : replyMsg.kind === 'image' ? '📷' : '📎')) : T('पुराना संदेश', 'Earlier message')}</span>
            </button>
          )}
          {m.deleted_at ? <p className="italic text-muted">🚫 {T('यह संदेश हटा दिया गया', 'This message was deleted')}</p> : (
            <>
              {m.kind === 'image' && (url ? <img src={url} alt="" onLoad={onMediaLoad} onClick={() => onImage(url)} className="mb-1 max-h-72 w-full cursor-zoom-in rounded-xl object-cover" /> : <div className="grid h-48 w-60 place-items-center rounded-xl bg-black/5"><Spinner /></div>)}
              {m.kind === 'video' && (url ? <video src={url} controls preload="metadata" className="mb-1 max-h-72 w-full rounded-xl bg-black" /> : <div className="grid h-40 w-60 place-items-center rounded-xl bg-black/5"><Spinner /></div>)}
              {m.kind === 'voice' && (url ? <audio src={url} controls preload="metadata" className="h-10 w-64 max-w-full" /> : <Spinner small />)}
              {m.kind === 'file' && (
                <button onClick={() => url && onFile(url)} className="flex w-64 max-w-full items-center gap-3 rounded-xl bg-black/5 p-2 text-left">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand text-xs font-bold text-white">{(m.attachment?.name?.split('.').pop() || 'FILE').slice(0, 4).toUpperCase()}</span>
                  <span className="min-w-0"><span className="block truncate text-sm font-semibold">{m.attachment?.name}</span><span className="text-xs text-muted">{m.attachment?.size ? fmtSize(m.attachment.size) : ''} · {T('खोलें', 'Open')}</span></span>
                </button>
              )}
              {m.kind === 'poll' && m.poll && (
                <div className="w-64 max-w-full">
                  <p className="font-bold">📊 {m.poll.question}</p>
                  <p className="mb-2 text-xs text-muted">{m.poll.multiple ? T('एक से ज़्यादा चुन सकते हैं', 'Select one or more') : T('एक विकल्प चुनें', 'Select one')}</p>
                  {m.poll.options.map((o, i) => {
                    const c = optCount(i); const pct = totalVoters ? Math.round((c / totalVoters) * 100) : 0;
                    return (
                      <button key={i} onClick={() => onVote(i)} className="mb-1.5 block w-full text-left">
                        <span className="flex items-center gap-2 text-sm"><span className={cx('grid size-5 shrink-0 place-items-center rounded-full border-2', myVotes.includes(i) ? 'border-brand bg-brand text-[10px] text-white' : 'border-slate-400')}>{myVotes.includes(i) ? '✓' : ''}</span>
                          <span className="flex-1">{o}</span><span className="text-xs text-muted">{c}</span></span>
                        <span className="ml-7 mt-1 block h-1.5 rounded-full bg-black/10"><span className="block h-full rounded-full bg-brand" style={{ width: `${pct}%` }} /></span>
                      </button>
                    );
                  })}
                  <p className="mt-1 text-xs text-muted">{T(`${totalVoters} लोगों ने वोट दिया`, `${totalVoters} voted`)}</p>
                </div>
              )}
              {m.body && m.kind !== 'poll' && <p className="whitespace-pre-wrap break-words leading-snug">{linkify(m.body)}</p>}
            </>
          )}
          <span className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-muted">
            {starred && <span title="★">⭐</span>}
            {m.edited_at && !m.deleted_at && <span>{T('बदला गया', 'edited')}</span>}
            <span>{fmtClock(m.created_at)}</span>
            {mine && !m.deleted_at && <Ticks state={tick} />}
          </span>
        </div>
        {Object.keys(counts).length > 0 && (
          <div className={cx('-mt-1.5 flex', mine ? 'justify-end pr-2' : 'pl-2')}>
            <button onClick={onMenu} className="rounded-full border border-line bg-white px-1.5 text-sm shadow-sm">
              {Object.entries(counts).map(([e, c]) => <span key={e}>{e}{c > 1 ? <span className="text-xs text-muted">{c}</span> : null}</span>)}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Composer({ text, onType, onSubmit, reply, replyName, editing, onCancel, onFile, uploading, onPoll, onVoice, T, toast, lang }) {
  const [menu, setMenu] = useState(false);
  const [rec, setRec] = useState(null);
  const media = useRef(); const doc = useRef(); const ta = useRef();
  useEffect(() => { const el = ta.current; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(140, el.scrollHeight)}px`; } }, [text]);
  useEffect(() => { if (editing) ta.current?.focus(); }, [editing]);

  async function startRec() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';
      const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks = [];
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (r.cancelled) return;
        const mime = (r.mimeType || type || 'audio/webm').split(';')[0];
        const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
        onVoice(new File([new Blob(chunks, { type: mime })], `voice-${Date.now()}.${ext}`, { type: mime }));
      };
      r.start();
      setRec({ r, at: Date.now() });
    } catch {
      toast(T('माइक्रोफ़ोन की अनुमति नहीं मिली।', 'Microphone permission was not given.'), 'err');
    }
  }
  const stopRec = (cancel) => { if (!rec) return; rec.r.cancelled = cancel; rec.r.stop(); setRec(null); };
  const [, force] = useState(0);
  useEffect(() => { if (!rec) return undefined; const t = setInterval(() => force((x) => x + 1), 500); return () => clearInterval(t); }, [rec]);
  const secs = rec ? Math.floor((Date.now() - rec.at) / 1000) : 0;

  return (
    <div className="border-t border-line bg-white px-2 pt-2 safe-bottom">
      {(reply || editing) && (
        <div className="mx-1 mb-2 flex items-center gap-2 rounded-xl border-l-4 border-brand bg-canvas px-3 py-2 text-sm">
          <span className="min-w-0 flex-1"><b className="block text-brand">{editing ? T('संदेश बदलें', 'Edit message') : T(`${replyName} को जवाब`, `Replying to ${replyName}`)}</b>
            <span className="block truncate text-muted">{(editing || reply).body || T('मीडिया', 'Media')}</span></span>
          <button onClick={onCancel} className="grid size-8 place-items-center rounded-full hover:bg-black/5"><Icon d={I.x} size={18} /></button>
        </div>
      )}
      {rec ? (
        <div className="flex items-center gap-2 pb-2">
          <button onClick={() => stopRec(true)} className="grid size-11 place-items-center rounded-full text-red-600 hover:bg-red-50" aria-label={T('रद्द', 'Cancel')}><Icon d={I.x} /></button>
          <span className="flex flex-1 items-center gap-2 font-semibold text-red-600"><span className="size-2.5 animate-pulse rounded-full bg-red-600" />{T('रिकॉर्ड हो रहा है', 'Recording')} {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>
          <button onClick={() => stopRec(false)} className="grid size-11 place-items-center rounded-full bg-brand text-white" aria-label={T('भेजें', 'Send')}><Icon d={I.send} size={20} /></button>
        </div>
      ) : (
        <div className="relative flex items-end gap-1 pb-2">
          <button onClick={() => setMenu((x) => !x)} disabled={uploading || !!editing} className="grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-black/5 disabled:opacity-40" aria-label={T('फ़ाइल जोड़ें', 'Attach')}>
            {uploading ? <Spinner small /> : <Icon d={I.clip} />}
          </button>
          {menu && (
            <div className="absolute bottom-14 left-1 z-10 grid w-56 overflow-hidden rounded-2xl border border-line bg-white py-1 shadow-xl">
              <button className="px-4 py-3 text-left font-semibold hover:bg-canvas" onClick={() => { setMenu(false); media.current.click(); }}>🖼️ {T('फोटो / वीडियो', 'Photo / video')}</button>
              <button className="px-4 py-3 text-left font-semibold hover:bg-canvas" onClick={() => { setMenu(false); doc.current.click(); }}>📄 {T('दस्तावेज़ (PDF आदि)', 'Document (PDF etc.)')}</button>
              {onPoll && <button className="px-4 py-3 text-left font-semibold hover:bg-canvas" onClick={() => { setMenu(false); onPoll(); }}>📊 {T('पोल', 'Poll')}</button>}
            </div>
          )}
          <input ref={media} type="file" accept="image/*,video/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
          <input ref={doc} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip,application/pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f, 'file'); }} />
          <textarea ref={ta} rows={1} value={text} onChange={(e) => onType(e.target.value)} maxLength={4000}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer:fine)').matches) { e.preventDefault(); onSubmit(); } }}
            placeholder={T('संदेश लिखें', 'Type a message')} className="max-h-36 min-h-11 flex-1 resize-none rounded-3xl border border-line bg-canvas px-4 py-2.5 outline-none focus:border-brand" />
          {text.trim() || editing
            ? <button onClick={onSubmit} className="grid size-11 shrink-0 place-items-center rounded-full bg-brand text-white" aria-label={T('भेजें', 'Send')}><Icon d={editing ? 'M5 12l5 5L20 7' : I.send} size={20} /></button>
            : <button onClick={startRec} disabled={uploading} className="grid size-11 shrink-0 place-items-center rounded-full bg-brand text-white disabled:opacity-40" aria-label={T('वॉइस संदेश', 'Voice message')}><Icon d={I.mic} size={20} /></button>}
        </div>
      )}
    </div>
  );
}

function SearchModal({ convId, nameOf, onClose, onPick, T }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  useEffect(() => {
    if (q.trim().length < 2) { setRes(null); return undefined; }
    const t = setTimeout(async () => {
      const { data } = await supabase.from('messages').select('id,sender_id,body,created_at').eq('conversation_id', convId)
        .is('deleted_at', null).ilike('body', `%${q.trim().replace(/[%_]/g, '')}%`).order('created_at', { ascending: false }).limit(50);
      setRes(data || []);
    }, 300);
    return () => clearTimeout(t);
  }, [q, convId]);
  return (
    <Modal open onClose={onClose} title={T('संदेश खोजें', 'Search messages')}>
      <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={T('कम से कम 2 अक्षर लिखें', 'Type at least 2 letters')} />
      <div className="mt-3 grid max-h-[55vh] gap-1 overflow-y-auto">
        {res && !res.length && <p className="p-4 text-center text-sm text-muted">{T('कुछ नहीं मिला', 'Nothing found')}</p>}
        {res?.map((m) => (
          <button key={m.id} onClick={() => onPick(m.id)} className="rounded-xl px-3 py-2 text-left hover:bg-canvas">
            <span className="flex justify-between text-xs text-muted"><b>{nameOf(m.sender_id)}</b><span>{fmtDay(m.created_at, T)} {fmtClock(m.created_at)}</span></span>
            <span className="line-clamp-2 text-sm">{m.body}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function PollModal({ onClose, onSend, T }) {
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState(['', '']);
  const [multi, setMulti] = useState(false);
  const clean = opts.map((o) => o.trim()).filter(Boolean);
  return (
    <Modal open onClose={onClose} title={T('पोल बनाएँ', 'Create poll')}>
      <div className="grid gap-3">
        <Field label={T('सवाल', 'Question')}><Input value={q} onChange={(e) => setQ(e.target.value)} maxLength={200} /></Field>
        {opts.map((o, i) => (
          <div key={i} className="flex gap-2">
            <Input value={o} maxLength={100} onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value : x)))} placeholder={T(`विकल्प ${i + 1}`, `Option ${i + 1}`)} />
            {opts.length > 2 && <button className="px-2 text-red-600" onClick={() => setOpts(opts.filter((_, j) => j !== i))}>✕</button>}
          </div>
        ))}
        {opts.length < 12 && <button className="text-left font-semibold text-brand" onClick={() => setOpts([...opts, ''])}>+ {T('विकल्प जोड़ें', 'Add option')}</button>}
        <label className="flex items-center gap-3"><input type="checkbox" className="size-5 accent-[#6d28d9]" checked={multi} onChange={(e) => setMulti(e.target.checked)} />{T('एक से ज़्यादा विकल्प चुनने दें', 'Allow multiple answers')}</label>
        <Button disabled={!q.trim() || clean.length < 2} onClick={() => onSend({ question: q.trim(), options: clean, multiple: multi })}>{T('पोल भेजें', 'Send poll')}</Button>
      </div>
    </Modal>
  );
}

function ForwardModal({ msg, org, fromConv, onClose, T, lang, toast }) {
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState('');
  useEffect(() => { supabase.rpc('my_conversations', { p_org: org.id }).then(({ data }) => setList((data || []).filter((c) => c.my_status === 'active'))); }, [org.id]);
  async function forward(c) {
    setBusy(c.id);
    try {
      let attachment = null;
      if (msg.attachment?.path) {
        const ext = msg.attachment.path.split('.').pop();
        const to = `${c.id}/${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage.from('chat-media').copy(msg.attachment.path, to);
        if (error) throw error;
        attachment = { ...msg.attachment, path: to };
      }
      const { error } = await supabase.rpc('send_message', { p_conv: c.id, p_kind: msg.kind, p_body: msg.body, p_attachment: attachment, p_reply_to: null, p_poll: null, p_forwarded: true });
      if (error) throw error;
      toast(T(`${c.name} को भेजा गया`, `Forwarded to ${c.name}`));
      onClose();
    } catch (e) { toast(errText(e, lang), 'err'); }
    setBusy('');
  }
  return (
    <Modal open onClose={onClose} title={T('आगे भेजें', 'Forward to')}>
      {!list ? <Loading /> : (
        <div className="grid max-h-[60vh] gap-1 overflow-y-auto">
          {list.filter((c) => c.id !== fromConv).map((c) => (
            <button key={c.id} disabled={!!busy} onClick={() => forward(c)} className="flex items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-canvas">
              {c.kind === 'direct' ? <Avatar src={c.photo_url} name={c.name} size={40} /> : <GroupAvatar src={c.photo_url} size={40} official={c.kind === 'official_group'} />}
              <span className="flex-1 truncate font-semibold">{c.name}</span>{busy === c.id && <Spinner small />}
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

function ReportModal({ msg, onClose, T, lang, toast }) {
  const reasons = [T('स्पैम', 'Spam'), T('अपमानजनक / गाली-गलौज', 'Abusive'), T('गलत / भ्रामक जानकारी', 'Misinformation'), T('हिंसा या धमकी', 'Violence or threat'), T('अन्य', 'Other')];
  const [r, setR] = useState(reasons[0]);
  const [note, setNote] = useState('');
  async function submit() {
    const { error } = await supabase.rpc('report_message', { p_id: msg.id, p_reason: note.trim() ? `${r}: ${note.trim()}` : r });
    if (error) return toast(errText(error, lang), 'err');
    toast(T('रिपोर्ट संस्था के एडमिन को भेज दी गई', 'Report sent to organization admins'));
    onClose();
  }
  return (
    <Modal open onClose={onClose} title={T('संदेश रिपोर्ट करें', 'Report message')}>
      <div className="grid gap-3">
        <p className="text-sm text-muted">{T('रिपोर्ट के साथ यह संदेश संस्था के चैट एडमिन को दिखेगा।', 'This message will be shared with the organization chat admins along with your report.')}</p>
        {reasons.map((x) => <label key={x} className="flex items-center gap-3"><input type="radio" name="r" className="size-5 accent-[#6d28d9]" checked={r === x} onChange={() => setR(x)} />{x}</label>)}
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={T('और जानकारी (वैकल्पिक)', 'More details (optional)')} />
        <Button variant="danger" onClick={submit}>{T('रिपोर्ट भेजें', 'Send report')}</Button>
      </div>
    </Modal>
  );
}
