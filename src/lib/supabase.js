import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
export const configured = Boolean(SUPABASE_URL && SUPABASE_KEY);

export const supabase = configured
  ? createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } })
  : null;

export const publicUrl = (path) =>
  path ? supabase.storage.from('public-assets').getPublicUrl(path).data.publicUrl : null;

// Public site address used inside QR codes and invitation links.
export const siteUrl = () => (import.meta.env.VITE_SITE_URL || `${location.origin}${location.pathname}`).replace(/\/$/, '').replace(/index\.html$/, '');
export const verifyUrl = (code) => `${siteUrl()}/#/verify/${code}`;
export const inviteUrl = (code) => `${siteUrl()}/#/join?invite=${code}`;
