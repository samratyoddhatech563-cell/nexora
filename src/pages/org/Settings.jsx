import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { openExternal } from '../../lib/native';
import { useAuth } from '../../lib/auth';
import { useLang } from '../../lib/i18n';
import { errText, uploadPublic, ORG_TYPES, STATES } from '../../lib/util';
import { Button, Card, Field, ImagePicker, Input, Loading, Notice, Select, Textarea, cx, useAsync, useToast } from '../../components/ui';
import { useOrg } from './OrgShell';

const EDITABLE = ['name', 'org_type', 'purpose', 'description', 'mission', 'vision', 'founder_name', 'contact_phone', 'contact_email',
  'state', 'district', 'address', 'website', 'logo_url', 'signatory_name', 'signatory_designation', 'signature_url', 'brand_color'];
const COLORS = ['#1f3a93', '#0f766e', '#8b1a1a', '#b45309', '#6d28d9', '#be185d', '#15803d', '#111827'];
const QR_TYPES = [['upi', 'UPI QR'], ['website', 'Website'], ['whatsapp', 'WhatsApp'], ['social', 'Social media'], ['location', 'Location'], ['membership_form', 'Membership form'], ['custom', 'Custom']];

export default function Settings() {
  const { org, reload } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const [f, setF] = useState(() => ({
    ...Object.fromEntries(EDITABLE.map((k) => [k, org[k] ?? ''])),
    facebook: org.social_links?.facebook || '', instagram: org.social_links?.instagram || '', youtube: org.social_links?.youtube || '', x: org.social_links?.x || '',
  }));
  const [busy, setBusy] = useState(false);
  const [up, setUp] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function pick(key, file, name) {
    setUp(key);
    try { setF((x) => ({ ...x, [key]: '' })); const url = await uploadPublic(`o/${org.id}`, file, name); setF((x) => ({ ...x, [key]: url })); }
    catch (e) { toast(errText(e, lang), 'err'); }
    setUp('');
  }

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    const patch = Object.fromEntries(EDITABLE.map((k) => [k, f[k] === '' ? null : f[k]]));
    patch.name = f.name.trim();
    patch.brand_color = f.brand_color || '#1f3a93';
    patch.social_links = Object.fromEntries(['facebook', 'instagram', 'youtube', 'x'].filter((k) => f[k].trim()).map((k) => [k, f[k].trim()]));
    const { error } = await supabase.from('organizations').update(patch).eq('id', org.id);
    setBusy(false);
    if (error) return toast(errText(error, lang), 'err');
    toast(T('सेटिंग्स सेव हो गईं', 'Settings saved'));
    reload();
  }

  return (
    <div className="grid gap-5">
      <form onSubmit={save} className="grid gap-4">
        <Card className="grid gap-4">
          <p className="text-lg font-bold">{T('संस्था की प्रोफाइल', 'Organization profile')}</p>
          <ImagePicker value={f.logo_url} busy={up === 'logo_url'} onPick={(file) => pick('logo_url', file, 'logo')} label={T('लोगो (ID कार्ड और पत्रों पर छपेगा)', 'Logo (printed on ID cards and letters)')} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={T('संस्था का नाम', 'Name')} required><Input value={f.name} onChange={set('name')} required /></Field>
            <Field label={T('प्रकार', 'Type')}><Select value={f.org_type} onChange={set('org_type')} options={ORG_TYPES.map(([en, hi]) => [en, lang === 'en' ? en : hi])} /></Field>
          </div>
          <Field label={T('उद्देश्य', 'Purpose')}><Input value={f.purpose} onChange={set('purpose')} /></Field>
          <Field label={T('परिचय', 'Description')}><Textarea value={f.description} onChange={set('description')} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={T('मिशन', 'Mission')}><Textarea rows={3} value={f.mission} onChange={set('mission')} /></Field>
            <Field label={T('विज़न', 'Vision')}><Textarea rows={3} value={f.vision} onChange={set('vision')} /></Field>
            <Field label={T('संस्थापक', 'Founder')}><Input value={f.founder_name} onChange={set('founder_name')} /></Field>
            <Field label={T('संपर्क मोबाइल', 'Contact mobile')}><Input value={f.contact_phone} onChange={set('contact_phone')} /></Field>
            <Field label={T('संपर्क ईमेल', 'Contact email')}><Input type="email" value={f.contact_email} onChange={set('contact_email')} /></Field>
            <Field label={T('वेबसाइट', 'Website')}><Input value={f.website} onChange={set('website')} /></Field>
            <Field label={T('राज्य', 'State')}><Select value={f.state} onChange={set('state')} placeholder="—" options={STATES} /></Field>
            <Field label={T('ज़िला', 'District')}><Input value={f.district} onChange={set('district')} /></Field>
          </div>
          <Field label={T('कार्यालय का पता', 'Office address')}><Textarea rows={2} value={f.address} onChange={set('address')} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            {['facebook', 'instagram', 'youtube', 'x'].map((k) => <Field key={k} label={k === 'x' ? 'X (Twitter)' : k[0].toUpperCase() + k.slice(1)}><Input value={f[k]} onChange={set(k)} placeholder="https://" /></Field>)}
          </div>
          <Field label={T('पहचान का रंग (कार्ड और पत्र पर)', 'Brand colour (cards and letters)')}>
            <div className="flex flex-wrap items-center gap-2">
              {COLORS.map((c) => (
                <button type="button" key={c} onClick={() => setF({ ...f, brand_color: c })} aria-label={c}
                  className={cx('size-9 rounded-full ring-offset-2', f.brand_color === c && 'ring-2 ring-ink')} style={{ background: c }} />
              ))}
              <input type="color" value={f.brand_color || '#1f3a93'} onChange={set('brand_color')} className="h-9 w-12 cursor-pointer rounded border border-line" />
            </div>
          </Field>
        </Card>

        <Card className="grid gap-4">
          <p className="text-lg font-bold">{T('अधिकृत हस्ताक्षरकर्ता', 'Authorized signatory')}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={T('नाम', 'Name')}><Input value={f.signatory_name} onChange={set('signatory_name')} /></Field>
            <Field label={T('पद', 'Designation')}><Input value={f.signatory_designation} onChange={set('signatory_designation')} placeholder={T('जैसे: राष्ट्रीय अध्यक्ष', 'e.g. National President')} /></Field>
          </div>
          <ImagePicker value={f.signature_url} busy={up === 'signature_url'} onPick={(file) => pick('signature_url', file, 'signature')}
            label={T('हस्ताक्षर की फोटो (सफ़ेद कागज़ पर, साफ़)', 'Signature image (clear, on white paper)')} />
        </Card>

        <Button type="submit" size="lg" busy={busy}>{T('सेटिंग्स सेव करें', 'Save settings')}</Button>
      </form>

      <QrCodes org={org} T={T} lang={lang} toast={toast} />
      <RegDocs org={org} T={T} lang={lang} toast={toast} />
    </div>
  );
}

function QrCodes({ org, T, lang, toast }) {
  const [f, setF] = useState({ qr_type: 'upi', label: '' });
  const [busy, setBusy] = useState(false);
  const list = useAsync(async () => (await supabase.from('org_qr_codes').select('*').eq('org_id', org.id).order('created_at')).data || [], [org.id]);

  async function add(file) {
    setBusy(true);
    try {
      const url = await uploadPublic(`o/${org.id}`, file, 'qr');
      const { error } = await supabase.from('org_qr_codes').insert({ org_id: org.id, qr_type: f.qr_type, label: f.label.trim() || null, image_url: url });
      if (error) throw error;
      setF({ ...f, label: '' }); list.reload();
    } catch (e) { toast(errText(e, lang), 'err'); }
    setBusy(false);
  }
  async function del(q) {
    if (!window.confirm(T('यह QR हटाएँ?', 'Delete this QR?'))) return;
    await supabase.from('org_qr_codes').delete().eq('id', q.id);
    list.reload();
  }

  return (
    <Card className="grid gap-4">
      <p className="text-lg font-bold">{T('संस्था के QR कोड', 'Organization QR codes')}</p>
      <Notice color="slate">{T('NEXORA केवल QR दिखाता है। पैसे का कोई लेन-देन, वसूली या रिकॉर्ड NEXORA में नहीं होता। UPI QR को सदस्य अपने UPI ऐप से स्कैन करेंगे।',
        'NEXORA only displays QR codes. No money is collected, processed or recorded in NEXORA. Members scan UPI QRs in their own UPI app.')}</Notice>
      <div className="grid gap-3 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end">
        <Field label={T('प्रकार', 'Type')}><Select value={f.qr_type} onChange={(e) => setF({ ...f, qr_type: e.target.value })} options={QR_TYPES} /></Field>
        <Field label={T('नाम', 'Label')}><Input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder={T('जैसे: सदस्यता फ़ॉर्म', 'e.g. Membership form')} /></Field>
        <label className={cx('inline-flex h-11 cursor-pointer items-center justify-center rounded-xl bg-brand px-4 font-semibold text-white', busy && 'opacity-50')}>
          {busy ? '…' : T('QR फोटो जोड़ें', 'Add QR image')}
          <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={busy} onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) add(x); }} />
        </label>
      </div>
      {list.loading ? <Loading /> : list.data.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {list.data.map((q) => (
            <div key={q.id} className="rounded-xl border border-line p-2 text-center">
              <img src={q.image_url} alt="" className="aspect-square w-full rounded-lg object-contain" />
              <p className="mt-1 truncate text-sm font-semibold">{q.label || QR_TYPES.find((x) => x[0] === q.qr_type)?.[1]}</p>
              <button className="text-sm text-red-600" onClick={() => del(q)}>{T('हटाएँ', 'Delete')}</button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function RegDocs({ org, T, lang, toast }) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const list = useAsync(async () => (await supabase.from('organization_documents').select('*').eq('org_id', org.id).order('created_at')).data || [], [org.id]);

  async function add(file) {
    if (file.size > 10 * 1024 * 1024) return toast(T('फ़ाइल 10 MB से बड़ी है', 'File is larger than 10 MB'), 'err');
    setBusy(true);
    try {
      const path = `${org.id}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, '_')}`;
      const up = await supabase.storage.from('org-docs').upload(path, file, { contentType: file.type });
      if (up.error) throw up.error;
      const { error } = await supabase.from('organization_documents').insert({ org_id: org.id, doc_type: 'other', file_name: file.name, file_path: path, uploaded_by: user.id });
      if (error) throw error;
      list.reload(); toast(T('दस्तावेज़ जुड़ गया', 'Document added'));
    } catch (e) { toast(errText(e, lang), 'err'); }
    setBusy(false);
  }
  async function open(d) {
    const { data, error } = await supabase.storage.from('org-docs').createSignedUrl(d.file_path, 300);
    if (error) return toast(errText(error, lang), 'err');
    openExternal(data.signedUrl);
  }

  return (
    <Card className="grid gap-3">
      <p className="text-lg font-bold">{T('रजिस्ट्रेशन दस्तावेज़', 'Registration documents')}</p>
      <p className="text-sm text-muted">{T('ये केवल आपकी संस्था के एडमिन और NEXORA समीक्षा टीम देख सकती है।', 'Only your admins and the NEXORA review team can see these.')}</p>
      {list.data?.map((d) => (
        <button key={d.id} onClick={() => open(d)} className="flex items-center justify-between rounded-xl bg-canvas px-3 py-2 text-left hover:bg-brand-soft">
          <span className="truncate text-sm font-semibold">{d.file_name}</span><span className="text-sm text-brand">{T('खोलें', 'Open')}</span>
        </button>
      ))}
      <label className={cx('inline-flex h-11 cursor-pointer items-center justify-center rounded-xl border border-dashed border-brand font-semibold text-brand', busy && 'opacity-50')}>
        {busy ? '…' : `+ ${T('दस्तावेज़ जोड़ें (PDF / फोटो)', 'Add document (PDF / photo)')}`}
        <input type="file" className="hidden" disabled={busy} accept="application/pdf,image/png,image/jpeg,image/webp" onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) add(x); }} />
      </label>
    </Card>
  );
}
