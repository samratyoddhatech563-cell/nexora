// Public website of an organization: /#/s/<slug>. No login needed.
import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useLang } from '../lib/i18n';
import { fmtDate } from '../lib/util';
import { Avatar, Loading, useAsync } from '../components/ui';
import { fmtDateTime, levelName, safeUrl } from '../components/orgkit';
import { EVENT_KINDS } from './org/Events';

const SOCIAL = { facebook: 'Facebook', instagram: 'Instagram', youtube: 'YouTube', twitter: 'X / Twitter', x: 'X', telegram: 'Telegram', linkedin: 'LinkedIn' };

export default function Site() {
  const { slug } = useParams();
  const { lang, setLang, T } = useLang();
  const st = useAsync(async () => {
    const { data, error } = await supabase.rpc('public_site', { p_slug: slug });
    if (error) throw error;
    return data;
  }, [slug]);
  const d = st.data;
  useEffect(() => { if (d?.org?.name) document.title = d.org.name; return () => { document.title = 'NEXORA'; }; }, [d?.org?.name]);

  if (st.loading) return <div className="pt-24"><Loading /></div>;
  if (!d) {
    return (
      <div className="mx-auto max-w-md p-8 pt-24 text-center">
        <p className="text-5xl">🌐</p>
        <h1 className="mt-3 text-2xl font-extrabold">{T('यह वेबसाइट उपलब्ध नहीं है', 'This website is not available')}</h1>
        <p className="mt-2 text-muted">{T('पता जाँचें, या हो सकता है संस्था ने वेबसाइट बंद रखी हो।', 'Check the address, or the organization may have turned it off.')}</p>
        <Link to="/" className="mt-6 inline-block font-semibold text-brand">NEXORA →</Link>
      </div>
    );
  }
  const { site, org, team, posts, gallery, events } = d;
  const sec = (k) => site.sections?.[k] !== false;
  const c = /^#[0-9a-f]{6}$/i.test(org.brand_color || '') ? org.brand_color : '#6d28d9';
  const social = Object.entries(org.social_links || {}).map(([k, v]) => [SOCIAL[k] || k, safeUrl(v)]).filter(([, u]) => u);
  const web = safeUrl(org.website);
  const map = safeUrl(site.map_url);
  const now = Date.now();
  const upcoming = events.filter((e) => new Date(e.ends_at || e.starts_at).getTime() > now).reverse();
  const past = events.filter((e) => !upcoming.includes(e)).slice(0, 6);
  const nav = [sec('about') && ['about', T('परिचय', 'About')], sec('team') && team.length && ['team', T('टीम', 'Team')],
    sec('events') && events.length && ['events', T('कार्यक्रम', 'Events')], sec('news') && posts.length && ['news', T('समाचार', 'News')],
    sec('gallery') && gallery.length && ['gallery', T('गैलरी', 'Gallery')], sec('contact') && ['contact', T('संपर्क', 'Contact')]].filter(Boolean);
  const go = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  const H = ({ children }) => <h2 className="mb-5 text-center text-3xl font-extrabold" style={{ color: c }}>{children}</h2>;

  return (
    <div className="min-h-screen bg-white text-ink" style={{ '--c': c }}>
      <header className="sticky top-0 z-30 border-b border-black/5 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4">
          <Avatar src={org.logo_url} name={org.name} size={42} />
          <p className="min-w-0 flex-1 truncate text-lg font-extrabold">{org.name}</p>
          <nav className="hidden gap-1 md:flex">{nav.map(([id, l]) => <button key={id} onClick={() => go(id)} className="rounded-lg px-3 py-2 font-semibold hover:bg-black/5">{l}</button>)}</nav>
          <button onClick={() => setLang(lang === 'hi' ? 'en' : 'hi')} className="h-9 rounded-lg border border-line px-2.5 text-sm font-semibold">{lang === 'hi' ? 'EN' : 'हिं'}</button>
        </div>
      </header>

      <section className="relative overflow-hidden text-white" style={{ background: `linear-gradient(135deg, ${c}, #111)` }}>
        {org.cover_url && <img src={org.cover_url} alt="" className="absolute inset-0 size-full object-cover opacity-35" />}
        <div className="relative mx-auto grid max-w-6xl gap-5 px-4 py-16 text-center sm:py-24">
          {org.logo_url && <img src={org.logo_url} alt="" className="mx-auto size-28 rounded-full bg-white object-contain p-1 shadow-xl" />}
          <h1 className="text-4xl font-extrabold leading-tight sm:text-5xl">{site.hero_title || org.name}</h1>
          {site.tagline && <p className="text-xl font-semibold opacity-95">{site.tagline}</p>}
          {(site.hero_text || org.purpose) && <p className="mx-auto max-w-2xl text-lg opacity-90">{site.hero_text || org.purpose}</p>}
          <div className="flex flex-wrap justify-center gap-3">
            {sec('join') && org.accepting && <Link to={`/join?code=${org.org_code}`} className="rounded-xl bg-white px-6 py-3 text-lg font-bold" style={{ color: c }}>{T('सदस्य बनें', 'Become a member')}</Link>}
            {sec('contact') && <button onClick={() => go('contact')} className="rounded-xl border-2 border-white/80 px-6 py-3 text-lg font-bold">{T('संपर्क करें', 'Contact us')}</button>}
          </div>
          <div className="mx-auto flex flex-wrap justify-center gap-6 pt-4 text-center">
            <div><p className="text-3xl font-extrabold">{org.members}</p><p className="text-sm opacity-80">{T('सदस्य', 'Members')}</p></div>
            <div><p className="text-3xl font-extrabold">{new Date(org.created_at).getFullYear()}</p><p className="text-sm opacity-80">{T('NEXORA पर', 'On NEXORA since')}</p></div>
            {org.status === 'verified' && <div><p className="text-3xl">✔</p><p className="text-sm opacity-80">{T('NEXORA सत्यापित', 'NEXORA verified')}</p></div>}
          </div>
        </div>
      </section>

      {sec('about') && (
        <section id="about" className="mx-auto max-w-4xl scroll-mt-20 px-4 py-14">
          <H>{T('हमारे बारे में', 'About us')}</H>
          {(site.about || org.description) && <p className="whitespace-pre-wrap text-lg leading-relaxed">{site.about || org.description}</p>}
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {org.mission && <div className="rounded-2xl p-5" style={{ background: `${c}12` }}><p className="mb-1 text-lg font-extrabold" style={{ color: c }}>🎯 {T('हमारा उद्देश्य', 'Our mission')}</p><p className="whitespace-pre-wrap">{org.mission}</p></div>}
            {org.vision && <div className="rounded-2xl p-5" style={{ background: `${c}12` }}><p className="mb-1 text-lg font-extrabold" style={{ color: c }}>🌅 {T('हमारी सोच', 'Our vision')}</p><p className="whitespace-pre-wrap">{org.vision}</p></div>}
          </div>
          {org.founder_name && <p className="mt-6 text-center text-lg">{T('संस्थापक', 'Founder')}: <b>{org.founder_name}</b></p>}
        </section>
      )}

      {sec('team') && team.length > 0 && (
        <section id="team" className="scroll-mt-20 bg-canvas px-4 py-14">
          <H>{T('हमारी टीम', 'Our team')}</H>
          <div className="mx-auto grid max-w-6xl grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {team.map((m, i) => (
              <div key={i} className="rounded-2xl bg-white p-4 text-center shadow-sm">
                <div className="mx-auto w-fit"><Avatar src={m.photo_url} name={m.name} size={96} /></div>
                <p className="mt-3 font-extrabold">{m.name}</p>
                <p className="text-sm font-semibold" style={{ color: c }}>{m.designation}</p>
                <p className="text-xs text-muted">{[levelName(m.level, T), m.district, m.state].filter(Boolean).join(' · ')}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {sec('events') && events.length > 0 && (
        <section id="events" className="mx-auto max-w-4xl scroll-mt-20 px-4 py-14">
          <H>{T('कार्यक्रम', 'Events')}</H>
          {[[upcoming, T('आने वाले', 'Upcoming')], [past, T('पिछले', 'Recent')]].filter(([l]) => l.length).map(([l, title]) => (
            <div key={title} className="mb-6 grid gap-3">
              <p className="font-bold text-muted">{title}</p>
              {l.map((e, i) => (
                <div key={i} className="flex gap-4 rounded-2xl border border-line p-4">
                  <div className="grid w-16 shrink-0 place-items-center rounded-xl py-2 text-white" style={{ background: c }}>
                    <span className="text-2xl font-extrabold leading-none">{new Date(e.starts_at).getDate()}</span>
                    <span className="text-xs">{new Date(e.starts_at).toLocaleString('en', { month: 'short' })}</span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold uppercase" style={{ color: c }}>{T(...(EVENT_KINDS[e.kind] || EVENT_KINDS.other))}</p>
                    <p className="text-lg font-bold">{e.title}</p>
                    <p className="text-sm text-muted">🕒 {fmtDateTime(e.starts_at)}{e.venue ? ` · 📍 ${e.venue}` : e.mode === 'online' ? ` · 💻 ${T('ऑनलाइन', 'Online')}` : ''}</p>
                    {e.description && <p className="mt-1 line-clamp-3 text-sm">{e.description}</p>}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </section>
      )}

      {sec('news') && posts.length > 0 && (
        <section id="news" className="scroll-mt-20 bg-canvas px-4 py-14">
          <H>{T('समाचार', 'News')}</H>
          <div className="mx-auto grid max-w-6xl gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {posts.map((p) => (
              <article key={p.id} className="overflow-hidden rounded-2xl bg-white shadow-sm">
                {p.image_url && <img src={p.image_url} alt="" className="aspect-video w-full object-cover" loading="lazy" />}
                <div className="p-4">
                  <p className="text-xs text-muted">{fmtDate(p.created_at)}</p>
                  <h3 className="text-lg font-extrabold leading-snug">{p.title}</h3>
                  {p.body && <details><summary className="mt-1 line-clamp-3 cursor-pointer list-none text-sm">{p.body}</summary><p className="mt-2 whitespace-pre-wrap text-sm">{p.body}</p></details>}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {sec('gallery') && gallery.length > 0 && (
        <section id="gallery" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-14">
          <H>{T('फोटो गैलरी', 'Photo gallery')}</H>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {gallery.map((g, i) => (
              <a key={i} href={g.image_url} target="_blank" rel="noreferrer" className="group relative block overflow-hidden rounded-xl">
                <img src={g.image_url} alt={g.caption || ''} className="aspect-square w-full object-cover transition group-hover:scale-105" loading="lazy" />
                {g.caption && <span className="absolute inset-x-0 bottom-0 bg-black/55 p-1.5 text-xs text-white">{g.caption}</span>}
              </a>
            ))}
          </div>
        </section>
      )}

      {sec('contact') && (
        <section id="contact" className="scroll-mt-20 px-4 py-14 text-white" style={{ background: c }}>
          <h2 className="mb-6 text-center text-3xl font-extrabold">{T('संपर्क करें', 'Contact us')}</h2>
          <div className="mx-auto grid max-w-3xl gap-3 text-lg">
            {org.address && <p>📍 {org.address}{org.district ? `, ${org.district}` : ''}{org.state ? `, ${org.state}` : ''}</p>}
            {org.contact_phone && <a href={`tel:${org.contact_phone.replace(/[^\d+]/g, '')}`}>📞 {org.contact_phone}</a>}
            {org.contact_email && <a href={`mailto:${org.contact_email}`}>✉️ {org.contact_email}</a>}
            {web && <a href={web} target="_blank" rel="noreferrer">🌐 {org.website}</a>}
            <div className="flex flex-wrap gap-2 pt-2">
              {site.whatsapp && <a href={`https://wa.me/${site.whatsapp.length === 10 ? '91' + site.whatsapp : site.whatsapp}`} target="_blank" rel="noreferrer" className="rounded-xl bg-white px-4 py-2 font-bold text-emerald-700">WhatsApp</a>}
              {map && <a href={map} target="_blank" rel="noreferrer" className="rounded-xl bg-white px-4 py-2 font-bold" style={{ color: c }}>🗺 {T('नक्शा', 'Map')}</a>}
              {social.map(([n, u]) => <a key={n} href={u} target="_blank" rel="noreferrer" className="rounded-xl border border-white/70 px-4 py-2 font-semibold">{n}</a>)}
            </div>
          </div>
        </section>
      )}

      <footer className="bg-[#0d011b] px-4 py-8 text-center text-sm text-white/70">
        <p className="font-semibold text-white">{org.name}</p>
        <p>{T('संस्था ID', 'Organization ID')}: {org.org_code}</p>
        <p className="mt-3">{T('यह वेबसाइट', 'Website made with')} <Link to="/" className="font-bold text-white">NEXORA</Link> {T('पर बनी है', '')} · <Link to="/privacy" className="underline">{T('गोपनीयता', 'Privacy')}</Link></p>
        {org.status === 'verified' && <p className="mt-2 text-xs">{T('“Verified” केवल NEXORA की जाँच है, सरकारी मान्यता नहीं।', '“Verified” is only a NEXORA check, not government recognition.')}</p>}
      </footer>
    </div>
  );
}
