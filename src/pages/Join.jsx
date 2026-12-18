import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useLang } from '../lib/i18n';
import { errText, ORG_STATUS } from '../lib/util';
import { Avatar, Button, Card, Field, Input, Loading, Notice, PageTitle, StatusBadge, Textarea, useToast } from '../components/ui';

const INVITE_REASONS = {
  NOT_FOUND: ['यह आमंत्रण सही नहीं है।', 'This invitation is not valid.'],
  DISABLED: ['यह आमंत्रण बंद कर दिया गया है।', 'This invitation has been disabled.'],
  EXPIRED: ['इस आमंत्रण की समय-सीमा खत्म हो गई है।', 'This invitation has expired.'],
  USED_UP: ['यह आमंत्रण अपनी सीमा तक इस्तेमाल हो चुका है।', 'This invitation has reached its limit.'],
  ORG_NOT_ACCEPTING: ['यह संस्था अभी नए सदस्य नहीं ले रही।', 'This organization is not accepting members right now.'],
};

export default function Join() {
  const [params] = useSearchParams();
  const invite = (params.get('invite') || '').trim();
  const { user, profile } = useAuth();
  const { lang, T } = useLang();
  const toast = useToast();
  const nav = useNavigate();
  const [code, setCode] = useState(params.get('code') || '');
  const [org, setOrg] = useState(null);
  const [inviteState, setInviteState] = useState(null);
  const [looking, setLooking] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (invite) {
      setLooking(true);
      supabase.rpc('invitation_info', { p_code: invite }).then(({ data }) => {
        setInviteState(data); setOrg(data?.org || null); setLooking(false);
      });
    } else if (params.get('code')) {
      lookup(params.get('code'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invite]);

  async function lookup(c = code) {
    setLooking(true); setNotFound(false); setOrg(null);
    const { data } = await supabase.rpc('org_public_info', { p_code: c.trim() });
    setLooking(false);
    if (!data) setNotFound(true); else setOrg(data);
  }

  function goLogin(path) {
    try { sessionStorage.setItem('nexora.after', invite ? `/join?invite=${invite}` : `/join?code=${org?.org_code || code}`); } catch { /* ignore */ }
    nav(path);
  }

  async function apply() {
    setBusy(true);
    const { data, error } = await supabase.rpc('submit_application', {
      p_org_code: invite ? null : org.org_code, p_invite_code: invite || null, p_message: msg, p_details: {},
    });
    setBusy(false);
    if (error) return toast(errText(error, lang), 'err');
    setDone(data);
  }

  if (done?.auto_approved) {
    return (
      <Card className="mx-auto max-w-xl text-center">
        <p className="text-5xl">🎉</p>
        <h1 className="mt-2 text-2xl font-extrabold">{T('आप सदस्य बन गए!', 'You are now a member!')}</h1>
        <p className="mt-1 text-lg font-bold text-brand">{done.org_name}</p>
        <p className="mt-3 text-muted">{T('आपका पद और क्षेत्र संस्था की सूची के अनुसार तय हो गया है।', 'Your post and area were set from the organization’s list.')}</p>
        <Link to={`/org/${done.org_id}`}><Button className="mt-5 w-full" size="lg">{T('संस्था खोलें', 'Open organization')}</Button></Link>
      </Card>
    );
  }
  if (done) {
    return (
      <Card className="mx-auto max-w-xl text-center">
        <p className="text-sm font-semibold text-emerald-700">{T('आवेदन भेज दिया गया', 'Application sent')}</p>
        <h1 className="mt-1 text-2xl font-extrabold">{done.org_name}</h1>
        <p className="mt-4 text-muted">{T('आपकी आवेदन संख्या', 'Your application number')}</p>
        <p className="mt-1 text-2xl font-extrabold text-brand">{done.application_no}</p>
        <p className="mt-4 text-muted">{T('संस्था के एडमिन की मंज़ूरी के बाद आपकी सदस्यता सक्रिय होगी और आपको सूचना मिलेगी।', 'Your membership will be activated after the admin approves it. You will be notified.')}</p>
        <Link to="/"><Button className="mt-5 w-full" size="lg">{T('होम पर जाएँ', 'Go home')}</Button></Link>
      </Card>
    );
  }

  const canApply = org && org.accepting && (!inviteState || inviteState.valid);

  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <PageTitle title={T('संस्था से जुड़ें', 'Join an organization')}
        sub={invite ? T('आपको आमंत्रण मिला है', 'You have been invited') : T('संस्था की Organization ID डालें', 'Enter the Organization ID')} />

      {!invite && (
        <Card>
          <form onSubmit={(e) => { e.preventDefault(); lookup(); }} className="flex gap-2">
            <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="NEX-2026-000001" required className="font-semibold tracking-wide" />
            <Button type="submit" busy={looking}>{T('खोजें', 'Find')}</Button>
          </form>
          {notFound && <p className="mt-3 text-sm font-semibold text-red-600">{T('इस ID से कोई संस्था नहीं मिली।', 'No organization found with this ID.')}</p>}
        </Card>
      )}

      {looking && invite && <Loading />}

      {inviteState && !inviteState.valid && (
        <Notice color="red">{T(...(INVITE_REASONS[inviteState.reason] || INVITE_REASONS.NOT_FOUND))}</Notice>
      )}

      {org && (
        <Card className="rise">
          <div className="flex items-center gap-3">
            <Avatar src={org.logo_url} name={org.name} size={60} />
            <div className="min-w-0">
              <p className="text-xl font-extrabold">{org.name}</p>
              <p className="text-sm text-muted">{org.org_code} · {org.org_type}</p>
              <p className="text-sm text-muted">{[org.district, org.state].filter(Boolean).join(', ')}</p>
            </div>
          </div>
          <div className="mt-3"><StatusBadge map={ORG_STATUS} value={org.status} /></div>
          {org.description && <p className="mt-3 whitespace-pre-line text-muted">{org.description}</p>}
          {inviteState?.valid && inviteState.preset?.name && (
            <div className="mt-4"><Notice color="green" title={T(`${inviteState.preset.name} जी, आपको ${inviteState.preset.designation ? `"${inviteState.preset.designation}" पद पर ` : ''}जुड़ने का निजी आमंत्रण मिला है।`, `${inviteState.preset.name}, you have a personal invitation${inviteState.preset.designation ? ` as "${inviteState.preset.designation}"` : ''}.`)}>
              {T('अपनी प्रोफाइल में वही मोबाइल नंबर रखें जो संस्था के पास है — तब आप तुरंत सदस्य बन जाएँगे।', 'Keep the same mobile number in your profile as the organization has — then you join instantly.')}
            </Notice></div>
          )}

          {!org.accepting && <div className="mt-4"><Notice>{T('यह संस्था अभी नए सदस्य नहीं ले रही।', 'This organization is not accepting members right now.')}</Notice></div>}

          {canApply && (!user ? (
            <div className="mt-5 grid gap-2">
              <p className="text-muted">{T('आवेदन करने के लिए लॉगिन करें या नया खाता बनाएँ।', 'Log in or create an account to apply.')}</p>
              <div className="grid grid-cols-2 gap-2">
                <Button onClick={() => goLogin('/login')}>{T('लॉगिन', 'Log in')}</Button>
                <Button variant="outline" onClick={() => goLogin('/register')}>{T('रजिस्टर', 'Register')}</Button>
              </div>
            </div>
          ) : (
            <div className="mt-5 grid gap-3">
              {(!profile?.photo_url || !profile?.district) && (
                <Notice color="brand">
                  {T('आवेदन के साथ आपकी प्रोफाइल (नाम, फोटो, ज़िला) एडमिन को दिखेगी। पहले ', 'Your profile (name, photo, district) is shared with the admin. ')}
                  <Link to="/profile" className="font-bold underline">{T('प्रोफाइल पूरी करें', 'Complete your profile')}</Link>
                  {T('।', ' first.')}
                </Notice>
              )}
              <Field label={T('एडमिन के लिए संदेश (वैकल्पिक)', 'Message for the admin (optional)')}>
                <Textarea rows={3} value={msg} onChange={(e) => setMsg(e.target.value)}
                  placeholder={T('आप क्यों जुड़ना चाहते हैं, किस क्षेत्र में काम करेंगे…', 'Why you want to join, where you will work…')} />
              </Field>
              <Button size="lg" busy={busy} onClick={apply}>{T('जुड़ने का आवेदन भेजें', 'Send join request')}</Button>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
