import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useLang } from '../lib/i18n';
import { errText } from '../lib/util';
import { Button, Field, Input, Notice } from '../components/ui';

function afterLogin() {
  try {
    const p = sessionStorage.getItem('nexora.after');
    sessionStorage.removeItem('nexora.after');
    return p && p !== '/login' && p !== '/register' ? p : '/';
  } catch { return '/'; }
}

export default function Auth({ mode }) {
  const { user } = useAuth();
  const { lang, T } = useLang();
  const nav = useNavigate();
  const [f, setF] = useState({ full_name: '', mobile: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const reg = mode === 'register';
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  useEffect(() => { if (user) nav(afterLogin(), { replace: true }); }, [user, nav]);

  async function submit(e) {
    e.preventDefault();
    setErr(''); setInfo(''); setBusy(true);
    try {
      if (reg) {
        if (!/^[6-9]\d{9}$/.test(f.mobile.replace(/\D/g, '').slice(-10))) throw new Error(T('सही 10 अंकों का मोबाइल नंबर डालें।', 'Enter a valid 10-digit mobile number.'));
        const { data, error } = await supabase.auth.signUp({
          email: f.email.trim(), password: f.password,
          options: { data: { full_name: f.full_name.trim(), mobile: f.mobile.replace(/\D/g, '').slice(-10) } },
        });
        if (error) throw error;
        if (!data.session) setInfo(T('खाता बन गया। अपने ईमेल में आया लिंक खोलकर पुष्टि करें, फिर लॉगिन करें।', 'Account created. Confirm via the link in your email, then log in.'));
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: f.email.trim(), password: f.password });
        if (error) throw error;
      }
    } catch (e2) { setErr(errText(e2, lang)); }
    setBusy(false);
  }

  return (
    <div className="grid gap-6 md:grid-cols-[1.1fr_1fr] md:items-center md:pt-6">
      <section className="rounded-3xl bg-[radial-gradient(120%_90%_at_50%_0%,#2a0a52_0%,#0d011b_60%)] p-6 text-white sm:p-8">
        <img src="./logo.png" alt="NEXORA — Organization App" width="220" height="220" className="mx-auto mb-4 w-44 sm:w-52" />
        <p className="text-sm font-semibold text-saffron">One Platform. Every Organization.</p>
        <h1 className="mt-2 text-3xl font-extrabold leading-tight sm:text-4xl">
          {T('आपकी संस्था, पूरी तरह डिजिटल', 'Your organization, fully digital')}
        </h1>
        <p className="mt-3 text-white/85">
          {T('संस्था बनाइए, सदस्यों को जोड़िए, और उन्हें QR से जाँचे जा सकने वाले डिजिटल ID कार्ड व नियुक्ति पत्र जारी कीजिए।',
            'Create your organization, add members, and issue QR-verifiable digital ID cards and appointment letters.')}
        </p>
        <ul className="mt-5 grid gap-2 text-white/90">
          {[
            T('हर संस्था को स्थायी Organization ID', 'A permanent Organization ID for every organization'),
            T('ID या आमंत्रण लिंक से जुड़ना, एडमिन की मंज़ूरी के बाद', 'Join by ID or invite link, after admin approval'),
            T('डिजिटल ID कार्ड, नियुक्ति पत्र और प्रमाण पत्र', 'Digital ID cards, appointment letters, certificates'),
            T('हर दस्तावेज़ QR से सत्यापित', 'Every document verifiable by QR'),
          ].map((x) => (
            <li key={x} className="flex gap-2"><span className="mt-2 size-2 shrink-0 rounded-full bg-saffron" />{x}</li>
          ))}
        </ul>
      </section>

      <section className="rounded-3xl border border-line bg-white p-6 sm:p-8">
        <h2 className="text-2xl font-extrabold">{reg ? T('नया खाता बनाएँ', 'Create account') : T('लॉगिन करें', 'Log in')}</h2>
        <form onSubmit={submit} className="mt-5 grid gap-4">
          {reg && (
            <>
              <Field label={T('पूरा नाम', 'Full name')} required>
                <Input value={f.full_name} onChange={set('full_name')} required autoComplete="name" />
              </Field>
              <Field label={T('मोबाइल नंबर', 'Mobile number')} required>
                <Input value={f.mobile} onChange={set('mobile')} required inputMode="numeric" autoComplete="tel" placeholder="98XXXXXXXX" />
              </Field>
            </>
          )}
          <Field label={T('ईमेल', 'Email')} required>
            <Input type="email" value={f.email} onChange={set('email')} required autoComplete="email" />
          </Field>
          <Field label={T('पासवर्ड', 'Password')} required hint={reg ? T('कम से कम 6 अक्षर', 'At least 6 characters') : null}>
            <Input type="password" value={f.password} onChange={set('password')} required minLength={6} autoComplete={reg ? 'new-password' : 'current-password'} />
          </Field>
          {err && <Notice color="red">{err}</Notice>}
          {info && <Notice color="green">{info}</Notice>}
          <Button type="submit" size="lg" busy={busy}>{reg ? T('खाता बनाएँ', 'Create account') : T('लॉगिन', 'Log in')}</Button>
          {reg && <p className="text-center text-xs text-muted">{T('खाता बनाकर आप ', 'By creating an account you agree to the ')}<Link to="/terms" className="underline">{T('उपयोग की शर्तें', 'Terms of use')}</Link>{T(' और ', ' and ')}<Link to="/privacy" className="underline">{T('गोपनीयता नीति', 'Privacy policy')}</Link>{T(' से सहमत होते हैं।', '.')}</p>}
        </form>
        <p className="mt-5 text-center text-muted">
          {reg ? T('पहले से खाता है?', 'Already have an account?') : T('नया खाता चाहिए?', 'New here?')}{' '}
          <Link to={reg ? '/login' : '/register'} className="font-semibold text-brand underline">
            {reg ? T('लॉगिन करें', 'Log in') : T('रजिस्टर करें', 'Register')}
          </Link>
        </p>
        {!reg && (
          <p className="mt-2 text-center text-sm text-muted">
            {T('पासवर्ड भूल गए? अपनी संस्था के एडमिन या NEXORA सहायता से संपर्क करें।', 'Forgot password? Contact your organization admin or NEXORA support.')}
          </p>
        )}
      </section>
    </div>
  );
}
