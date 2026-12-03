import { useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { shrinkImage } from './util';

// ---------- Organization directory (names/photos for chats), cached per org ----------
const dirCache = new Map();
export async function loadDirectory(orgId, force = false) {
  const hit = dirCache.get(orgId);
  if (!force && hit && Date.now() - hit.at < 60_000) return hit.data;
  const { data, error } = await supabase.rpc('org_directory', { p_org: orgId });
  if (error) throw error;
  const map = Object.fromEntries((data || []).map((u) => [u.user_id, u]));
  const value = { list: data || [], map };
  dirCache.set(orgId, { at: Date.now(), data: value });
  return value;
}

export function useDirectory(orgId) {
  const [dir, setDir] = useState(() => dirCache.get(orgId)?.data || { list: [], map: {} });
  useEffect(() => { let live = true; loadDirectory(orgId).then((d) => live && setDir(d)).catch(() => {}); return () => { live = false; }; }, [orgId]);
  return dir;
}

// ---------- Private media: signed links, cached ----------
const urlCache = new Map();
export async function signUrls(paths) {
  const now = Date.now();
  const need = [...new Set(paths.filter(Boolean))].filter((p) => !(urlCache.get(p)?.exp > now + 60_000));
  if (need.length) {
    const { data } = await supabase.storage.from('chat-media').createSignedUrls(need, 3600);
    (data || []).forEach((d) => d.signedUrl && urlCache.set(d.path, { url: d.signedUrl, exp: now + 3_500_000 }));
  }
  return Object.fromEntries(paths.filter(Boolean).map((p) => [p, urlCache.get(p)?.url]));
}
export const cachedUrl = (p) => urlCache.get(p)?.url;

const MAX = 25 * 1024 * 1024;
export async function uploadChatFile(convId, file, kindHint) {
  let f = file;
  if (file.type.startsWith('image/') && file.type !== 'image/gif') f = await shrinkImage(file, 1600, 0.88);
  if (f.size > MAX) throw new Error('FILE_TOO_LARGE');
  const ext = (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6) || 'bin';
  const path = `${convId}/${crypto.randomUUID()}.${ext}`;
  const type = (f.type || 'application/octet-stream').split(';')[0];
  const { error } = await supabase.storage.from('chat-media').upload(path, f, { contentType: type });
  if (error) throw error;
  const kind = kindHint || (type.startsWith('image/') ? 'image' : type.startsWith('video/') ? 'video' : type.startsWith('audio/') ? 'voice' : 'file');
  return { kind, attachment: { path, name: file.name, size: f.size, mime: type } };
}

// ---------- Formatting ----------
export function fmtClock(ts) {
  const d = new Date(ts);
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
}
export function fmtListTime(ts, T) {
  if (!ts) return '';
  const d = new Date(ts); const now = new Date();
  if (d.toDateString() === now.toDateString()) return fmtClock(ts);
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return T('कल', 'Yesterday');
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: '2-digit' });
}
export function fmtDay(ts, T) {
  const d = new Date(ts); const now = new Date();
  if (d.toDateString() === now.toDateString()) return T('आज', 'Today');
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return T('कल', 'Yesterday');
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}
export function lastSeenText(ts, online, T) {
  if (online) return T('ऑनलाइन', 'online');
  if (!ts) return '';
  const d = new Date(ts);
  if (Date.now() - d < 120_000) return T('अभी-अभी देखे गए', 'last seen just now');
  const day = new Date().toDateString() === d.toDateString() ? T('आज', 'today') : fmtListTime(ts, T);
  return T(`आख़िरी बार देखे गए: ${day} ${fmtClock(ts)}`, `last seen ${day} at ${fmtClock(ts)}`);
}
export const fmtSize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function systemText(m, name, T) {
  const b = m.body || '';
  if (b === 'group_created') return T(`${name} ने ग्रुप बनाया`, `${name} created the group`);
  if (b === 'member_joined') return T(`${name} ग्रुप से जुड़े`, `${name} joined`);
  if (b === 'member_left') return T(`${name} ने ग्रुप छोड़ा`, `${name} left`);
  if (b.startsWith('members_added:')) return T(`${name} ने ${b.split(':')[1]} सदस्य जोड़े`, `${name} added ${b.split(':')[1]} members`);
  return b;
}

const COLORS = ['#7c3aed', '#0f766e', '#b45309', '#be185d', '#1d4ed8', '#15803d', '#9333ea', '#c2410c'];
export const nameColor = (id = '') => COLORS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];

// ---------- Online presence for one organization ----------
export function useOrgPresence(orgId, userId) {
  const [online, setOnline] = useState(() => new Set());
  useEffect(() => {
    if (!orgId || !userId) return undefined;
    const ch = supabase.channel(`presence-${orgId}`, { config: { presence: { key: userId } } });
    ch.on('presence', { event: 'sync' }, () => setOnline(new Set(Object.keys(ch.presenceState()))));
    ch.subscribe((s) => { if (s === 'SUBSCRIBED') ch.track({ at: Date.now() }); });
    supabase.rpc('mark_delivered').then(() => {});
    const t = setInterval(() => supabase.rpc('touch_presence').then(() => {}), 60_000);
    return () => { clearInterval(t); supabase.removeChannel(ch); };
  }, [orgId, userId]);
  return online;
}

// Debounced callback for bursts of live events.
export function useDebounced(fn, ms = 300) {
  const t = useRef(); const f = useRef(fn); f.current = fn;
  return () => { clearTimeout(t.current); t.current = setTimeout(() => f.current(), ms); };
}

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '🙏', '👏'];
