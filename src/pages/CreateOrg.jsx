import { useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useLang } from '../lib/i18n';
import { errText, uploadPublic, ORG_TYPES, STATES, copyText } from '../lib/util';
import { Button, Card, Field, ImagePicker, Input, Notice, PageTitle, Select, Textarea, cx, useToast } from '../components/ui';

const DOC_KINDS = [
  ['trust', 'ट्रस्ट रजिस्ट्रेशन प्रमाण पत्र', 'Trust Registration Certificate'],
  ['society', 'सोसाइटी रजिस्ट्रेशन प्रमाण पत्र', 'Society Registration Certificate'],
  ['ngo', 'NGO रजिस्ट्रेशन दस्तावेज़', 'NGO Registration Documents'],
  ['company', 'कंपनी रजिस्ट्रेशन दस्तावेज़', 'Company Registration Documents'],
  ['other', 'अन्य दस्तावेज़', 'Other document'],
];

export default function CreateOrg() {
  const { user, profile } = useAuth();
  const { lang, T } = useLang();
  const toast = useToast();
  const [hasDocs, setHasDocs] = useState(null);
  const [f, setF] = useState({
    name: '', org_type: '', purpose: '', description: '', founder_name: profile?.full_name || '', founder_designation: '',
    contact_phone: profile?.mobile || '', contact_email: user.email, state: profile?.state || '', district: profile?.district || '',
    address: '', website: '', facebook: '', instagram: '', youtube: '', logo_url: '',
  });
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function pickLogo(file) {
    setLogoBusy(true);
    try { setF({ ...f, logo_url: await uploadPublic(`u/${user.id}`, file, 'org-logo') }); }
    catch (e) { toast(errText(e, lang), 'err'); }
    setLogoBusy(false);
  }

  async function submit(e) {
    e.preventDefault();
    if (hasDocs && !files.length) return toast(T('कम से कम एक दस्तावेज़ जोड़ें, या "दस्तावेज़ नहीं हैं" चुनें।', 'Add at least one document, or choose "No documents".'), 'err');
    setBusy(true);
    try {
      const social = Object.fromEntries(['facebook', 'instagram', 'youtube'].filter((k) => f[k].trim()).map((k) => [k, f[k].trim()]));
      const { data: org, error } = await supabase.rpc('create_organization', {
        p: { ...f, social_links: social, has_documents: !!hasDocs },
      });
      if (error) throw error;
      for (const d of files) {
        const path = `${org.id}/${Date.now()}-${d.file.name.replace(/[^\w.-]+/g, '_')}`;
        const up = await supabase.storage.from('org-docs').upload(path, d.file, { contentType: d.file.type });
        if (up.error) throw up.error;
        const ins = await supabase.from('organization_documents').insert({ org_id: org.id, doc_type: d.kind, file_name: d.file.name, file_path: path, uploaded_by: user.id });
        if (ins.error) throw ins.error;
      }
      setDone(org);
    } catch (e2) { toast(errText(e2, lang), 'err'); }
    setBusy(false);
  }

  if (done) {
    return (
      <div className="mx-auto max-w-xl">
        <Card className="text-center">
          <p className="text-sm font-semibold text-emerald-700">{T('आवेदन जमा हो गया', 'Application submitted')}</p>
          <h1 className="mt-1 text-2xl font-extrabold">{done.name}</h1>
          <p className="mt-4 text-muted">{T('आपकी Organization ID', 'Your Organization ID')}</p>
          <p className="mt-1 text-3xl font-extrabold tracking-wide text-brand">{done.org_code}</p>
          <Button variant="soft" size="sm" className="mt-2" onClick={async () => toast((await copyText(done.org_code)) ? T('कॉपी हो गया', 'Copied') : done.org_code)}>
            {T('ID कॉपी करें', 'Copy ID')}
          </Button>
          <div className="mt-5 text-left">
            <Notice color="amber" title={T('अब NEXORA टीम समीक्षा करेगी', 'NEXORA will now review it')}>
              {T('समीक्षा के बाद संस्था Verified या Unverified के रूप में स्वीकृत होगी। तब तक आप संस्था की प्रोफाइल, लोगो और सेटिंग्स तैयार कर सकते हैं। सदस्य स्वीकृति के बाद ही जुड़ सकेंगे।',
                'After review it will be approved as Verified or Unverified. Meanwhile you can set up the profile, logo and settings. Members can join after approval.')}
            </Notice>
          </div>
          <Link to={`/org/${done.id}`}><Button className="mt-5 w-full" size="lg">{T('संस्था पैनल खोलें', 'Open organization panel')}</Button></Link>
        </Card>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mx-auto grid max-w-2xl gap-4">
      <PageTitle title={T('नई संस्था बनाएँ', 'Create an organization')}
        sub={T('किसी भी प्रकार की संस्था यहाँ रजिस्टर हो सकती है।', 'Any kind of organization can register here.')} />

      <Card>
        <p className="font-bold">{T('क्या आपकी संस्था के पास रजिस्ट्रेशन दस्तावेज़ हैं?', 'Does your organization have registration documents?')}</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {[[true, T('हाँ, दस्तावेज़ हैं', 'Yes, I have documents'), T('अपलोड करें, जाँच के बाद Verified हो सकती है', 'Upload them; it can be Verified after review')],
            [false, T('दस्तावेज़ नहीं हैं', 'No documents'), T('फिर भी आवेदन करें, Unverified के रूप में स्वीकृति मिल सकती है', 'Apply anyway; may be approved as Unverified')]].map(([v, a, b]) => (
            <button type="button" key={String(v)} onClick={() => setHasDocs(v)}
              className={cx('rounded-2xl border-2 p-4 text-left transition', hasDocs === v ? 'border-brand bg-brand-soft' : 'border-line bg-white hover:border-brand/50')}>
              <p className="font-bold">{a}</p><p className="text-sm text-muted">{b}</p>
            </button>
          ))}
        </div>
      </Card>

      {hasDocs !== null && (
        <>
          <Card className="grid gap-4">
            <ImagePicker value={f.logo_url} busy={logoBusy} onPick={pickLogo} label={T('संस्था का लोगो', 'Organization logo')} />
            <Field label={T('संस्था का नाम', 'Organization name')} required><Input value={f.name} onChange={set('name')} required maxLength={150} /></Field>
            <Field label={T('संस्था का प्रकार', 'Organization type')} required>
              <Select value={f.org_type} onChange={set('org_type')} required placeholder={T('चुनें', 'Choose')}
                options={ORG_TYPES.map(([en, hi]) => [en, lang === 'en' ? en : hi])} />
            </Field>
            <Field label={T('संस्था का उद्देश्य', 'Purpose')}><Input value={f.purpose} onChange={set('purpose')} /></Field>
            <Field label={T('संस्था का परिचय', 'Description')}><Textarea value={f.description} onChange={set('description')} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={T('संस्थापक का नाम', 'Founder name')}><Input value={f.founder_name} onChange={set('founder_name')} /></Field>
              <Field label={T('संस्था में आपका पद', 'Your designation')} hint={T('जैसे: संस्थापक, अध्यक्ष', 'e.g. Founder, President')}>
                <Input value={f.founder_designation} onChange={set('founder_designation')} placeholder="Founder" />
              </Field>
              <Field label={T('संपर्क मोबाइल', 'Contact mobile')}><Input value={f.contact_phone} onChange={set('contact_phone')} inputMode="tel" /></Field>
              <Field label={T('संपर्क ईमेल', 'Contact email')}><Input type="email" value={f.contact_email} onChange={set('contact_email')} /></Field>
              <Field label={T('राज्य', 'State')} required><Select value={f.state} onChange={set('state')} required placeholder={T('चुनें', 'Choose')} options={STATES} /></Field>
              <Field label={T('ज़िला', 'District')} required><Input value={f.district} onChange={set('district')} required /></Field>
            </div>
            <Field label={T('कार्यालय का पता (वैकल्पिक)', 'Office address (optional)')}><Textarea rows={2} value={f.address} onChange={set('address')} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={T('वेबसाइट', 'Website')}><Input value={f.website} onChange={set('website')} placeholder="https://" /></Field>
              <Field label="Facebook"><Input value={f.facebook} onChange={set('facebook')} placeholder="https://" /></Field>
              <Field label="Instagram"><Input value={f.instagram} onChange={set('instagram')} placeholder="https://" /></Field>
              <Field label="YouTube"><Input value={f.youtube} onChange={set('youtube')} placeholder="https://" /></Field>
            </div>
          </Card>

          {hasDocs && (
            <Card className="grid gap-3">
              <p className="font-bold">{T('रजिस्ट्रेशन दस्तावेज़', 'Registration documents')}</p>
              <p className="text-sm text-muted">{T('PDF या फोटो, हर फ़ाइल 10 MB तक। ये केवल NEXORA समीक्षा टीम और आपकी संस्था के एडमिन देख सकेंगे।', 'PDF or photo, up to 10 MB each. Only the NEXORA review team and your admins can see them.')}</p>
              {files.map((d, i) => (
                <div key={i} className="flex items-center gap-2 rounded-xl bg-canvas p-2">
                  <Select className="max-w-[55%]" value={d.kind} onChange={(e) => setFiles(files.map((x, j) => (j === i ? { ...x, kind: e.target.value } : x)))}
                    options={DOC_KINDS.map(([k, hi, en]) => [k, T(hi, en)])} />
                  <span className="min-w-0 flex-1 truncate text-sm">{d.file.name}</span>
                  <button type="button" className="px-2 text-red-600" onClick={() => setFiles(files.filter((_, j) => j !== i))}>✕</button>
                </div>
              ))}
              <label className="inline-flex h-11 cursor-pointer items-center justify-center rounded-xl border border-dashed border-brand font-semibold text-brand">
                + {T('दस्तावेज़ जोड़ें', 'Add document')}
                <input type="file" className="hidden" accept="application/pdf,image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0]; e.target.value = '';
                    if (!file) return;
                    if (file.size > 10 * 1024 * 1024) return toast(T('फ़ाइल 10 MB से बड़ी है', 'File is larger than 10 MB'), 'err');
                    setFiles([...files, { file, kind: 'ngo' }]);
                  }} />
              </label>
            </Card>
          )}

          <Notice color="slate">
            {T('"Verified" का अर्थ केवल NEXORA प्लेटफॉर्म द्वारा की गई जाँच है, सरकारी मान्यता नहीं। Unverified संस्था को सरकारी मान्यता प्राप्त संस्था के रूप में प्रस्तुत नहीं किया जाएगा।',
              '"Verified" only means checked by the NEXORA platform, not government recognition. Unverified organizations are never presented as government-recognized.')}
          </Notice>
          <Button type="submit" size="lg" busy={busy}>{T('आवेदन जमा करें', 'Submit application')}</Button>
        </>
      )}
    </form>
  );
}
