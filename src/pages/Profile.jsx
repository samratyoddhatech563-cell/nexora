import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useLang } from '../lib/i18n';
import { errText, uploadPublic, STATES } from '../lib/util';
import { Button, Card, Field, ImagePicker, Input, Loading, PageTitle, Select, Textarea, useToast } from '../components/ui';

const FIELDS = ['full_name', 'mobile', 'dob', 'gender', 'address', 'state', 'district', 'education', 'profession', 'language', 'photo_url'];

export default function Profile() {
  const { user, profile, refreshProfile } = useAuth();
  const { lang, setLang, T } = useLang();
  const toast = useToast();
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [up, setUp] = useState(false);

  useEffect(() => {
    if (profile) setF(Object.fromEntries(FIELDS.map((k) => [k, profile[k] ?? ''])));
  }, [profile]);

  if (!f) return <Loading />;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function pickPhoto(file) {
    setUp(true);
    try { setF({ ...f, photo_url: await uploadPublic(`u/${user.id}`, file, 'photo') }); }
    catch (e) { toast(errText(e, lang), 'err'); }
    setUp(false);
  }

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    const patch = Object.fromEntries(FIELDS.map((k) => [k, f[k] === '' ? null : f[k]]));
    patch.full_name = (f.full_name || '').trim();
    patch.language = f.language || 'hi';
    const { error } = await supabase.from('profiles').update(patch).eq('id', user.id);
    setBusy(false);
    if (error) return toast(errText(error, lang), 'err');
    if (patch.language !== lang) setLang(patch.language);
    await refreshProfile();
    toast(T('प्रोफाइल सेव हो गई', 'Profile saved'));
  }

  return (
    <form onSubmit={save} className="mx-auto grid max-w-2xl gap-4">
      <PageTitle title={T('मेरी प्रोफाइल', 'My profile')} sub={user.email} />
      <Card className="grid gap-4">
        <ImagePicker round value={f.photo_url} busy={up} onPick={pickPhoto}
          label={T('पासपोर्ट जैसी साफ़ फोटो (ID कार्ड पर छपेगी)', 'A clear passport-style photo (printed on your ID card)')} />
        <Field label={T('पूरा नाम', 'Full name')} required><Input value={f.full_name} onChange={set('full_name')} required /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={T('मोबाइल नंबर', 'Mobile number')}><Input value={f.mobile} onChange={set('mobile')} inputMode="numeric" /></Field>
          <Field label={T('जन्म तिथि (वैकल्पिक)', 'Date of birth (optional)')}><Input type="date" value={f.dob} onChange={set('dob')} /></Field>
          <Field label={T('लिंग (वैकल्पिक)', 'Gender (optional)')}>
            <Select value={f.gender} onChange={set('gender')} placeholder="—"
              options={[['male', T('पुरुष', 'Male')], ['female', T('महिला', 'Female')], ['other', T('अन्य', 'Other')]]} />
          </Field>
          <Field label={T('भाषा', 'Language')}>
            <Select value={f.language} onChange={set('language')} options={[['hi', 'हिंदी'], ['en', 'English']]} />
          </Field>
          <Field label={T('राज्य', 'State')}><Select value={f.state} onChange={set('state')} placeholder="—" options={STATES} /></Field>
          <Field label={T('ज़िला', 'District')}><Input value={f.district} onChange={set('district')} /></Field>
          <Field label={T('शिक्षा', 'Education')}><Input value={f.education} onChange={set('education')} /></Field>
          <Field label={T('पेशा / कार्य', 'Profession')}><Input value={f.profession} onChange={set('profession')} /></Field>
        </div>
        <Field label={T('पता', 'Address')}><Textarea rows={2} value={f.address} onChange={set('address')} /></Field>
      </Card>
      <p className="text-sm text-muted">
        {T('संस्था में आपका पद और सदस्य ID केवल संस्था के अधिकृत एडमिन बदल सकते हैं।', 'Your designation and Member ID in an organization can only be changed by its authorized admins.')}
      </p>
      <Button type="submit" size="lg" busy={busy}>{T('सेव करें', 'Save')}</Button>
      {!profile.is_super_admin && (
        <Link to="/claim" className="mt-2 text-center text-sm text-muted underline">{T('NEXORA प्लेटफॉर्म एडमिन कोड डालें', 'Enter NEXORA platform admin code')}</Link>
      )}
      <div className="mt-4 flex flex-wrap justify-center gap-4 border-t border-line pt-4 text-sm">
        <Link to="/privacy" className="text-brand">{T('गोपनीयता नीति', 'Privacy policy')}</Link>
        <Link to="/terms" className="text-brand">{T('उपयोग की शर्तें', 'Terms of use')}</Link>
        <Link to="/delete-account" className="text-red-600">{T('खाता हटाएँ', 'Delete account')}</Link>
      </div>
    </form>
  );
}
