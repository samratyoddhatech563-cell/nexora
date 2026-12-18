import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { openExternal } from '../lib/native';
import { useAuth } from '../lib/auth';
import { useLang } from '../lib/i18n';
import { errText, fmtDate, ORG_STATUS } from '../lib/util';
import { Avatar, Button, Card, Empty, Field, Loading, Modal, Notice, PageTitle, Stat, StatusBadge, Textarea, cx, useAsync, useToast } from '../components/ui';

const FILTERS = ['pending_review', 'more_info_required', 'verified', 'unverified', 'rejected', 'suspended', 'all'];

export default function Super() {
  const { profile } = useAuth();
  const { lang, T } = useLang();
  const toast = useToast();
  const [filter, setFilter] = useState('pending_review');
  const [open, setOpen] = useState(null);

  const stats = useAsync(async () => (await supabase.rpc('super_stats')).data, []);
  const orgs = useAsync(async () => {
    let q = supabase.from('organizations').select('*').order('created_at', { ascending: false }).limit(200);
    if (filter !== 'all') q = q.eq('status', filter);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  }, [filter]);

  if (profile && !profile.is_super_admin) return <Navigate to="/" replace />;
  const s = stats.data;

  return (
    <div className="grid gap-5">
      <PageTitle title={T('सुपर एडमिन पैनल', 'Super admin panel')} sub={T('पूरे NEXORA प्लेटफॉर्म का नियंत्रण', 'Control of the whole NEXORA platform')} />
      <PlatformSettings />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={T('कुल यूज़र', 'Total users')} value={s?.users} />
        <Stat label={T('कुल संस्थाएँ', 'Organizations')} value={s?.organizations} />
        <Stat label={T('समीक्षा लंबित', 'Pending review')} value={s?.by_status?.pending_review ?? 0} tone="amber" onClick={() => setFilter('pending_review')} />
        <Stat label={T('सक्रिय सदस्यताएँ', 'Active memberships')} value={s?.members} />
        <Stat label="Verified" value={s?.by_status?.verified ?? 0} onClick={() => setFilter('verified')} />
        <Stat label="Unverified" value={s?.by_status?.unverified ?? 0} onClick={() => setFilter('unverified')} />
        <Stat label={T('निलंबित', 'Suspended')} value={s?.by_status?.suspended ?? 0} tone="red" onClick={() => setFilter('suspended')} />
        <Stat label={T('मान्य ID कार्ड / पत्र', 'Valid ID cards / letters')} value={s ? `${s.id_cards} / ${s.documents}` : null} />
      </div>

      <div className="scroll-x -mx-4 flex gap-2 px-4">
        {FILTERS.map((f) => (
          <button key={f} onClick={() => setFilter(f)}
            className={cx('h-9 shrink-0 rounded-full px-4 text-sm font-semibold', filter === f ? 'bg-brand text-white' : 'border border-line bg-white')}>
            {f === 'all' ? T('सभी', 'All') : T(ORG_STATUS[f][0], ORG_STATUS[f][1])}
          </button>
        ))}
      </div>

      {orgs.loading ? <Loading /> : !orgs.data?.length ? <Empty title={T('इस सूची में कोई संस्था नहीं', 'No organizations here')} /> : (
        <div className="grid gap-2">
          {orgs.data.map((o) => (
            <button key={o.id} onClick={() => setOpen(o)} className="text-left">
              <Card className="flex items-center gap-3 hover:border-brand">
                <Avatar src={o.logo_url} name={o.name} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{o.name}</p>
                  <p className="text-sm text-muted">{o.org_code} · {o.org_type} · {[o.district, o.state].filter(Boolean).join(', ')}</p>
                </div>
                <div className="text-right">
                  <StatusBadge map={ORG_STATUS} value={o.status} />
                  <p className="mt-1 text-xs text-muted">{o.has_documents ? T('दस्तावेज़ सहित', 'With documents') : T('बिना दस्तावेज़', 'No documents')}</p>
                </div>
              </Card>
            </button>
          ))}
        </div>
      )}

      {open && <Review org={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); orgs.reload(); stats.reload(); toast(T('निर्णय सेव हो गया', 'Decision saved')); }} lang={lang} T={T} toast={toast} />}
    </div>
  );
}

function Review({ org, onClose, onDone, lang, T, toast }) {
  const [note, setNote] = useState(org.review_note || '');
  const [busy, setBusy] = useState('');
  const docs = useAsync(async () => {
    const { data } = await supabase.from('organization_documents').select('*').eq('org_id', org.id).order('created_at');
    return data || [];
  }, [org.id]);
  const creator = useAsync(async () => (await supabase.from('profiles').select('full_name, mobile, email').eq('id', org.created_by).maybeSingle()).data, [org.id]);

  async function openDoc(d) {
    const { data, error } = await supabase.storage.from('org-docs').createSignedUrl(d.file_path, 300);
    if (error) return toast(errText(error, lang), 'err');
    openExternal(data.signedUrl);
  }

  async function decide(status) {
    if ((status === 'rejected' || status === 'more_info_required' || status === 'suspended') && !note.trim()) {
      return toast(T('कारण / संदेश लिखें', 'Please write a reason / message'), 'err');
    }
    setBusy(status);
    const { error } = await supabase.rpc('review_organization', { p_org: org.id, p_status: status, p_note: note });
    setBusy('');
    if (error) return toast(errText(error, lang), 'err');
    onDone();
  }

  const row = (k, v) => v ? <><dt className="text-muted">{k}</dt><dd className="font-semibold break-words">{v}</dd></> : null;
  const social = Object.entries(org.social_links || {});

  return (
    <Modal open onClose={onClose} title={org.name} wide>
      <div className="grid gap-4">
        <div className="flex items-center gap-3">
          <Avatar src={org.logo_url} name={org.name} size={64} />
          <div><p className="text-lg font-extrabold">{org.org_code}</p><StatusBadge map={ORG_STATUS} value={org.status} /></div>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {row(T('प्रकार', 'Type'), org.org_type)}
          {row(T('उद्देश्य', 'Purpose'), org.purpose)}
          {row(T('परिचय', 'Description'), org.description)}
          {row(T('संस्थापक', 'Founder'), org.founder_name)}
          {row(T('संपर्क', 'Contact'), [org.contact_phone, org.contact_email].filter(Boolean).join(' · '))}
          {row(T('पता', 'Address'), [org.address, org.district, org.state].filter(Boolean).join(', '))}
          {row(T('वेबसाइट', 'Website'), org.website)}
          {social.length > 0 && row('Social', social.map(([k, v]) => `${k}: ${v}`).join('\n'))}
          {row(T('आवेदक', 'Applicant'), creator.data && `${creator.data.full_name} · ${creator.data.mobile || ''} · ${creator.data.email || ''}`)}
          {row(T('आवेदन तिथि', 'Applied on'), fmtDate(org.created_at))}
        </dl>

        <div>
          <p className="mb-2 font-bold">{T('रजिस्ट्रेशन दस्तावेज़', 'Registration documents')}</p>
          {docs.loading ? <Loading /> : !docs.data.length ? <p className="text-sm text-muted">{T('कोई दस्तावेज़ अपलोड नहीं किया गया।', 'No documents uploaded.')}</p> : (
            <div className="grid gap-2">
              {docs.data.map((d) => (
                <button key={d.id} onClick={() => openDoc(d)} className="flex items-center justify-between rounded-xl bg-canvas px-3 py-2 text-left hover:bg-brand-soft">
                  <span className="truncate text-sm font-semibold">{d.file_name}</span><span className="text-sm text-brand">{T('खोलें', 'Open')}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <Field label={T('संस्था के लिए संदेश / कारण', 'Message / reason for the organization')}>
          <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Notice color="slate">{T('Verified केवल तभी दें जब दस्तावेज़ जाँच लिए हों। बिना दस्तावेज़ वाली संस्था को Unverified रूप में स्वीकृति दें।', 'Give Verified only after checking documents. Approve organizations without documents as Unverified.')}</Notice>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Button variant="success" busy={busy === 'verified'} onClick={() => decide('verified')}>Verified</Button>
          <Button variant="soft" busy={busy === 'unverified'} onClick={() => decide('unverified')}>Unverified</Button>
          <Button variant="outline" busy={busy === 'more_info_required'} onClick={() => decide('more_info_required')}>{T('और जानकारी माँगें', 'Ask for more info')}</Button>
          <Button variant="danger" busy={busy === 'rejected'} onClick={() => decide('rejected')}>{T('अस्वीकार', 'Reject')}</Button>
          {(org.status === 'verified' || org.status === 'unverified') && <Button variant="danger" busy={busy === 'suspended'} onClick={() => decide('suspended')}>{T('निलंबित करें', 'Suspend')}</Button>}
          {org.status === 'suspended' && <Button variant="success" busy={busy === 'verified'} onClick={() => decide(org.has_documents ? 'verified' : 'unverified')}>{T('फिर से सक्रिय करें', 'Reactivate')}</Button>}
        </div>
      </div>
    </Modal>
  );
}

// Contact and grievance details shown on the privacy, terms and delete-account pages.
function PlatformSettings() {
  const { lang, T } = useLang();
  const toast = useToast();
  const st = useAsync(async () => (await supabase.rpc('platform_info')).data || {}, []);
  const [f, setF] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const v = f || st.data || {};
  const set = (k) => (e) => setF({ ...v, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    const { error } = await supabase.rpc('update_platform_settings', { p: v });
    setBusy(false);
    if (error) return toast(errText(error, lang), 'err');
    toast(T('सेव हुआ', 'Saved')); setOpen(false); st.reload();
  };
  const missing = st.data && !st.data.grievance_email && !st.data.contact_email;
  return (
    <Card className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><p className="font-bold">{T('गोपनीयता नीति का संपर्क / शिकायत अधिकारी', 'Privacy contact / grievance officer')}</p>
          <p className="text-sm text-muted">{T('यह जानकारी गोपनीयता नीति, शर्तें और खाता-हटाएँ पेज पर दिखती है (Play Store के लिए ज़रूरी)।', 'Shown on the privacy, terms and delete-account pages (needed for Play Store).')}</p></div>
        <Button size="sm" variant={missing ? 'primary' : 'outline'} onClick={() => setOpen(true)}>{T('बदलें', 'Edit')}</Button>
      </div>
      {missing && <Notice color="amber" title={T('शिकायत के लिए ईमेल अभी नहीं भरा गया है।', 'No grievance email has been added yet.')} />}
      <Modal open={open} onClose={() => setOpen(false)} title={T('प्लेटफॉर्म संपर्क', 'Platform contact')}>
        <div className="grid gap-3">
          {[['operator_name', T('संचालक संस्था का नाम', 'Operator name')], ['grievance_officer', T('शिकायत अधिकारी का नाम', 'Grievance officer name')],
            ['grievance_email', T('शिकायत ईमेल', 'Grievance email')], ['grievance_phone', T('शिकायत फोन', 'Grievance phone')],
            ['contact_email', T('सामान्य संपर्क ईमेल', 'General contact email')], ['contact_phone', T('सामान्य संपर्क फोन', 'General contact phone')]].map(([k, l]) => (
            <Field key={k} label={l}><input className="h-11 w-full rounded-xl border border-line bg-white px-3" value={v[k] || ''} onChange={set(k)} /></Field>
          ))}
          <Field label={T('पता', 'Address')}><Textarea rows={2} value={v.address || ''} onChange={set('address')} /></Field>
          <Button busy={busy} onClick={save}>{T('सेव करें', 'Save')}</Button>
        </div>
      </Modal>
    </Card>
  );
}
