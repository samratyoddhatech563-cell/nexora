import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useLang } from '../lib/i18n';
import { supabase } from '../lib/supabase';
import { Avatar, cx } from './ui';

export function Logo({ light }) {
  return (
    <span className="flex items-center gap-2">
      <svg width="30" height="30" viewBox="0 0 64 64" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill={light ? '#fff' : '#1f3a93'} />
        <path d="M18 46V18h6l16 18V18h6v28h-6L24 28v18z" fill={light ? '#1f3a93' : '#fff'} />
        <circle cx="49" cy="15" r="5" fill="#f5a524" />
      </svg>
      <span className={cx('text-xl font-extrabold tracking-wide', light ? 'text-white' : 'text-brand')}>NEXORA</span>
    </span>
  );
}

export default function Layout() {
  const { user, profile, signOut } = useAuth();
  const { lang, setLang, T } = useLang();
  const [unread, setUnread] = useState(0);
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();

  useEffect(() => {
    if (!user) return;
    supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('is_read', false)
      .then(({ count }) => setUnread(count || 0));
  }, [user, loc.pathname]);

  useEffect(() => setMenu(false), [loc.pathname]);

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-line bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4">
          <Link to="/" aria-label="NEXORA home"><Logo /></Link>
          <div className="flex-1" />
          <button onClick={() => setLang(lang === 'hi' ? 'en' : 'hi')}
            className="h-9 rounded-lg border border-line px-2.5 text-sm font-semibold hover:bg-black/5" aria-label="Language">
            {lang === 'hi' ? 'EN' : 'हिं'}
          </button>
          {user && (
            <>
              <Link to="/notifications" className="relative grid size-10 place-items-center rounded-full hover:bg-black/5" aria-label={T('सूचनाएँ', 'Notifications')}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" /><path d="M10 20a2 2 0 0 0 4 0" /></svg>
                {unread > 0 && <span className="absolute right-1 top-1 grid min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">{unread > 9 ? '9+' : unread}</span>}
              </Link>
              <div className="relative">
                <button onClick={() => setMenu((m) => !m)} className="rounded-full" aria-label={T('मेनू', 'Menu')}>
                  <Avatar src={profile?.photo_url} name={profile?.full_name || user.email} size={36} />
                </button>
                {menu && (
                  <div className="rise absolute right-0 mt-2 w-56 overflow-hidden rounded-2xl border border-line bg-white py-1 shadow-xl">
                    <p className="truncate px-4 py-2 text-sm text-muted">{profile?.full_name || user.email}</p>
                    <MenuLink to="/">{T('मेरी संस्थाएँ', 'My organizations')}</MenuLink>
                    <MenuLink to="/profile">{T('मेरी प्रोफाइल', 'My profile')}</MenuLink>
                    {profile?.is_super_admin && <MenuLink to="/super">{T('सुपर एडमिन पैनल', 'Super admin panel')}</MenuLink>}
                    <button className="block w-full px-4 py-2.5 text-left font-semibold text-red-600 hover:bg-red-50"
                      onClick={async () => { await signOut(); nav('/login'); }}>
                      {T('लॉग आउट', 'Log out')}
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 pb-16 pt-5">
        <Outlet />
      </main>
    </div>
  );
}

const MenuLink = ({ to, children }) => (
  <Link to={to} className="block px-4 py-2.5 font-semibold hover:bg-black/5">{children}</Link>
);
