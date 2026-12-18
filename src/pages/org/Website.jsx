import { useState } from 'react';
import { supabase, siteUrl } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLang } from '../../lib/i18n';
import { copyText, errText, fmtDate, uploadPublic } from '../../lib/util';
import { openExternal } from '../../lib/native';
import { Avatar, Badge, Button, Card, Empty, Field, ImagePicker, Input, Loading, Modal, Notice, Textarea, useAsync, useToast } from '../../components/ui';
import { Tabs } from '../../components/orgkit';
import { useOrg } from './OrgShell';

export const siteLink = (slug) => `${siteUrl()}/#/s/${slug}`;
const SECTIONS = [
  ['about', 'हमारे बारे में', 'About'], ['team', 'टीम', 'Team'], ['news', 'समाचार', 'News'], ['events', 'कार्यक्रम', 'Events'],
  ['gallery', 'फोटो गैलरी', 'Gallery'], ['contact', 'संपर्क', 'Contact'], ['join', 'सदस्य बनें बटन', 'Join button'],
];
const suggestSlug = (name) => (name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export default function Website() {
  const { T } = useLang();
  const [tab, setTab] = useState('settings');
  return (
    <div>
      <Tabs value={tab} onChange={setTab} tabs={[['settings', T('वेबसाइट', 'Website')], ['news', T('समाचार', 'News')], ['gallery', T('गैलरी', 'Gallery')], ['team', T('टीम', 'Team')]]} />
      {tab === 'settings' && <SiteSettings />}
      {tab === 'news' && <News />}
      {tab === 'gallery' && <Gallery />}
      {tab === 'team' && <SiteTeam />}
    </div>
  );
}

function SiteSettings() {
  const { org } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const st = useAsync(async () => (await supabase.from('org_sites').select('*').eq('org_id', org.id).maybeSingle()).data, [org.id]);
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState(null);
  if (st.loading && !st.data && !f) return <Loading />;
  const v = f || {
    slug: st.data?.slug || suggestSlug(org.name) || org.org_code.toLowerCase(), enabled: st.data?.enabled ?? true,
    tagline: st.data?.tagline || '', hero_title: st.data?.hero_title || '', hero_text: st.data?.hero_text || '', about: st.data?.about || '',
    sections: st.data?.sections || Object.fromEntries(SECTIONS.map((s) => [s[0], true])), whatsapp: st.data?.whatsapp || '', map_url: st.data?.map_url || '',
  };
  const set = (k) => (e) => setF({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const check = async () => { const { data } = await supabase.rpc('check_slug', { p_org: org.id, p_slug: v.slug }); setOk(!!data); };
  const save = async () => {
    if (v.map_url && !/^https:\/\//i.test(v.map_url)) return toast(T('नक्शे का लिंक https:// से शुरू हो', 'Map link must start with https://'));
    setBusy(true);
    const { error } = await supabase.rpc('save_site', { p_org: org.id, p: v });
    setBusy(false);
    if (error) return toast(errText(error, lang));
    toast(T('वेबसाइट सेव हुई', 'Website saved')); setF(null); st.reload();
  };
  const live = st.data?.enabled && st.data?.slug;
  return (
    <div className="grid grid-cols-1 gap-4">
      {live ? (
        <Card className="grid gap-2 bg-emerald-50">
          <p className="font-bold text-emerald-800">✅ {T('आपकी वेबसाइट चालू है', 'Your website is live')}</p>
          <p className="break-all font-mono text-sm">{siteLink(st.data.slug)}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => openExternal(siteLink(st.data.slug))}>{T('खोलें', 'Open')}</Button>
            <Button size="sm" variant="outline" onClick={async () => toast((await copyText(siteLink(st.data.slug))) ? T('लिंक कॉपी हुआ', 'Link copied') : siteLink(st.data.slug))}>{T('लिंक कॉपी', 'Copy link')}</Button>
            <Button size="sm" variant="success" onClick={() => openExternal(`https://wa.me/?text=${encodeURIComponent(`${org.name}\n${siteLink(st.data.slug)}`)}`)}>WhatsApp</Button>
          </div>
        </Card>
      ) : <Notice color="blue" title={T('नीचे जानकारी भरकर “सेव करें” दबाएँ — आपकी संस्था की वेबसाइट तुरंत बन जाएगी।', 'Fill in the details and press Save — your website is created instantly.')} />}
      <Card className="grid gap-4">
        <Field label={T('वेबसाइट का पता', 'Website address')} hint={T('छोटे अंग्रेज़ी अक्षर, अंक और - (3-40)', 'Lowercase letters, numbers and - (3-40)')}>
          <div className="flex items-center gap-2">
            <span className="hidden text-sm text-muted sm:inline">…/#/s/</span>
            <Input value={v.slug} onChange={(e) => { setOk(null); setF({ ...v, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') }); }} onBlur={check} maxLength={40} />
            {ok === true && <span className="text-emerald-600">✓</span>}{ok === false && <span className="text-sm text-red-600">{T('उपलब्ध नहीं', 'Taken')}</span>}
          </div>
        </Field>
        <label className="flex items-center gap-2 font-semibold"><input type="checkbox" className="size-5" checked={v.enabled} onChange={set('enabled')} /> {T('वेबसाइट सबके लिए चालू रखें', 'Keep the website public')}</label>
        <Field label={T('मुख्य शीर्षक', 'Main heading')} hint={T('खाली छोड़ें तो संस्था का नाम दिखेगा', 'Leave empty to show the organization name')}><Input value={v.hero_title} onChange={set('hero_title')} maxLength={200} /></Field>
        <Field label={T('नारा / टैगलाइन', 'Tagline')}><Input value={v.tagline} onChange={set('tagline')} maxLength={200} /></Field>
        <Field label={T('छोटा परिचय (ऊपर दिखेगा)', 'Short intro (shown on top)')}><Textarea rows={3} value={v.hero_text} onChange={set('hero_text')} maxLength={1000} /></Field>
        <Field label={T('हमारे बारे में (विस्तार से)', 'About us (detailed)')} hint={T('खाली छोड़ें तो संस्था का विवरण दिखेगा', 'Empty = organization description')}><Textarea rows={6} value={v.about} onChange={set('about')} maxLength={10000} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={T('WhatsApp नंबर', 'WhatsApp number')}><Input inputMode="numeric" value={v.whatsapp} onChange={(e) => setF({ ...v, whatsapp: e.target.value.replace(/\D/g, '').slice(0, 13) })} placeholder="91XXXXXXXXXX" /></Field>
          <Field label={T('Google Map लिंक', 'Google Maps link')}><Input value={v.map_url} onChange={set('map_url')} placeholder="https://maps.app.goo.gl/…" /></Field>
        </div>
        <div className="grid grid-cols-1 gap-2">
          <p className="font-semibold">{T('वेबसाइट पर क्या-क्या दिखे?', 'Show on the website')}</p>
          <div className="flex flex-wrap gap-2">
            {SECTIONS.map(([k, h, e]) => (
              <label key={k} className="flex items-center gap-2 rounded-full bg-canvas px-3 py-1.5 text-sm font-semibold">
                <input type="checkbox" checked={v.sections[k] !== false} onChange={(ev) => setF({ ...v, sections: { ...v.sections, [k]: ev.target.checked } })} /> {T(h, e)}
              </label>
            ))}
          </div>
        </div>
        <p className="text-xs text-muted">{T('लोगो, कवर फोटो, संपर्क, पता, उद्देश्य और सोशल लिंक “सेटिंग्स” से आते हैं।', 'Logo, cover photo, contact, address, mission and social links come from Settings.')}</p>
        <Button busy={busy} onClick={save}>{T('सेव करें', 'Save')}</Button>
      </Card>
    </div>
  );
}

function News() {
  const { org } = useOrg();
  const { user } = useAuth();
  const { lang, T } = useLang();
  const toast = useToast();
  const [edit, setEdit] = useState(null);
  const list = useAsync(async () => (await supabase.from('site_posts').select('*').eq('org_id', org.id).order('created_at', { ascending: false })).data || [], [org.id]);
  const del = async (p) => { if (!confirm(T('यह समाचार हटाएँ?', 'Delete this post?'))) return; await supabase.from('site_posts').delete().eq('id', p.id); list.reload(); };
  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex justify-end"><Button onClick={() => setEdit({ title: '', body: '', image_url: '', published: true })}>＋ {T('नया समाचार', 'New post')}</Button></div>
      {list.loading && !list.data ? <Loading /> : !list.data?.length ? <Empty title={T('अभी कोई समाचार नहीं', 'No posts yet')}>{T('कार्यक्रम, उपलब्धियाँ या प्रेस विज्ञप्ति यहाँ लिखें — वेबसाइट पर दिखेंगी।', 'Write about events, achievements or press notes — they appear on the website.')}</Empty> : list.data.map((p) => (
        <Card key={p.id} className="flex gap-3">
          {p.image_url && <img src={p.image_url} alt="" className="size-20 shrink-0 rounded-xl object-cover" />}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">{!p.published && <Badge color="slate">{T('छिपा', 'Hidden')}</Badge>}<span className="text-xs text-muted">{fmtDate(p.created_at)}</span></div>
            <p className="font-bold">{p.title}</p>
            <p className="line-clamp-2 text-sm text-muted">{p.body}</p>
            <div className="mt-1 flex gap-3 text-sm"><button className="font-semibold text-brand" onClick={() => setEdit(p)}>{T('बदलें', 'Edit')}</button><button className="text-red-600" onClick={() => del(p)}>{T('हटाएँ', 'Delete')}</button></div>
          </div>
        </Card>
      ))}
      {edit && <PostForm p={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload(); }} userId={user.id} toast={toast} lang={lang} />}
    </div>
  );
}

function PostForm({ p, onClose, onSaved, userId, toast, lang }) {
  const { org } = useOrg();
  const { T } = useLang();
  const [f, setF] = useState(p);
  const [busy, setBusy] = useState('');
  const pick = async (file) => {
    setBusy('img');
    try { setF({ ...f, image_url: await uploadPublic(`o/${org.id}/site`, file, 'news') }); } catch (e) { toast(errText(e, lang)); }
    setBusy('');
  };
  const save = async () => {
    setBusy('save');
    const row = { title: f.title, body: f.body || null, image_url: f.image_url || null, published: f.published };
    const { error } = p.id ? await supabase.from('site_posts').update(row).eq('id', p.id) : await supabase.from('site_posts').insert({ ...row, org_id: org.id, created_by: userId });
    setBusy('');
    if (error) return toast(errText(error, lang));
    onSaved();
  };
  return (
    <Modal open onClose={onClose} title={p.id ? T('समाचार बदलें', 'Edit post') : T('नया समाचार', 'New post')} wide>
      <div className="grid grid-cols-1 gap-4">
        <Field label={T('शीर्षक', 'Title')} required><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={200} /></Field>
        <ImagePicker value={f.image_url} onPick={pick} busy={busy === 'img'} label={T('फोटो (वैकल्पिक)', 'Photo (optional)')} />
        <Field label={T('समाचार', 'Story')}><Textarea rows={8} value={f.body || ''} onChange={(e) => setF({ ...f, body: e.target.value })} maxLength={20000} /></Field>
        <label className="flex items-center gap-2 font-semibold"><input type="checkbox" className="size-5" checked={f.published} onChange={(e) => setF({ ...f, published: e.target.checked })} /> {T('वेबसाइट पर दिखाएँ', 'Show on website')}</label>
        <Button busy={busy === 'save'} disabled={f.title.trim().length < 2} onClick={save}>{T('सेव करें', 'Save')}</Button>
      </div>
    </Modal>
  );
}

function Gallery() {
  const { org } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const list = useAsync(async () => (await supabase.from('site_gallery').select('*').eq('org_id', org.id).order('sort').order('created_at', { ascending: false })).data || [], [org.id]);
  const add = async (files) => {
    setBusy(true);
    for (const f of [...files].slice(0, 20)) {
      try {
        const url = await uploadPublic(`o/${org.id}/site`, f, 'gallery');
        const { error } = await supabase.from('site_gallery').insert({ org_id: org.id, image_url: url });
        if (error) throw error;
      } catch (e) { toast(errText(e, lang)); }
    }
    setBusy(false); list.reload();
  };
  return (
    <div className="grid grid-cols-1 gap-3">
      <label className={`flex h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand font-semibold text-white ${busy ? 'opacity-60' : ''}`}>
        📷 {busy ? T('अपलोड हो रहा…', 'Uploading…') : T('फोटो जोड़ें', 'Add photos')}
        <input type="file" multiple accept="image/png,image/jpeg,image/webp" className="hidden" disabled={busy} onChange={(e) => { if (e.target.files?.length) add(e.target.files); e.target.value = ''; }} />
      </label>
      {list.loading && !list.data ? <Loading /> : !list.data?.length ? <Empty title={T('गैलरी खाली है', 'Gallery is empty')} /> : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {list.data.map((g) => (
            <div key={g.id} className="overflow-hidden rounded-xl border border-line bg-white">
              <img src={g.image_url} alt="" className="aspect-square w-full object-cover" loading="lazy" />
              <div className="flex items-center gap-1 p-1.5">
                <input className="min-w-0 flex-1 rounded-lg bg-canvas px-2 py-1 text-sm" defaultValue={g.caption || ''} placeholder={T('कैप्शन', 'Caption')}
                  onBlur={(e) => e.target.value !== (g.caption || '') && supabase.from('site_gallery').update({ caption: e.target.value || null }).eq('id', g.id)} />
                <button className="px-2 text-red-600" onClick={async () => { if (confirm(T('फोटो हटाएँ?', 'Delete photo?'))) { await supabase.from('site_gallery').delete().eq('id', g.id); list.reload(); } }}>✕</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SiteTeam() {
  const { org } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const list = useAsync(async () => (await supabase.rpc('org_team', { p_org: org.id })).data || [], [org.id]);
  const set = async (m, show, order) => {
    const { error } = await supabase.rpc('set_member_website', { p_member: m.member_id, p_show: show, p_order: order });
    if (error) toast(errText(error, lang)); else list.reload();
  };
  const shown = (list.data || []).filter((m) => m.show_on_website).sort((a, b) => a.website_order - b.website_order);
  return (
    <div className="grid grid-cols-1 gap-3">
      <Notice color="blue" title={T('जिन पदाधिकारियों को वेबसाइट पर दिखाना है, उन्हें चुनें। केवल नाम, फोटो, पद और क्षेत्र दिखेगा — फोन नंबर नहीं।', 'Choose office-bearers to show on the website. Only name, photo, post and area are shown — never phone numbers.')} />
      {shown.length > 0 && <p className="text-sm text-muted">{T('वेबसाइट पर', 'On website')}: <b>{shown.length}</b> · {T('क्रम बदलने के लिए नंबर डालें (1 = सबसे ऊपर)', 'Enter a number to set order (1 = first)')}</p>}
      {list.loading && !list.data ? <Loading /> : (list.data || []).map((m) => (
        <div key={m.member_id} className="flex items-center gap-3 rounded-xl border border-line bg-white p-2">
          <Avatar src={m.photo_url} name={m.full_name} size={40} />
          <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{m.full_name}</span><span className="block truncate text-xs text-muted">{m.designation}</span></span>
          {m.show_on_website && <input type="number" min="1" defaultValue={m.website_order === 100 ? '' : m.website_order} className="w-14 rounded-lg bg-canvas px-2 py-1 text-center"
            onBlur={(e) => set(m, true, Number(e.target.value) || 100)} />}
          <input type="checkbox" className="size-6" checked={m.show_on_website} onChange={(e) => set(m, e.target.checked, m.website_order)} />
        </div>
      ))}
    </div>
  );
}
