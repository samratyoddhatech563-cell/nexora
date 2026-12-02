import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useLang } from '../lib/i18n';
import { fmtDate, CARD_TYPES } from '../lib/util';
import { Avatar, Button, Input, Loading, cx } from '../components/ui';
import { Logo } from '../components/Layout';

const STATES = {
  valid: ['मान्य ✓', 'Valid ✓', 'bg-emerald-600', 'यह दस्तावेज़ असली है और अभी मान्य है।', 'This record is genuine and currently valid.'],
  revoked: ['रद्द', 'Revoked', 'bg-red-600', 'यह दस्तावेज़ संस्था द्वारा रद्द किया जा चुका है।', 'This record has been revoked by the organization.'],
  expired: ['समय-सीमा समाप्त', 'Expired', 'bg-amber-600', 'इस ID कार्ड की वैधता समाप्त हो चुकी है।', 'This ID card has expired.'],
  member_inactive: ['सदस्यता सक्रिय नहीं', 'Membership inactive', 'bg-amber-600', 'धारक की सदस्यता अभी सक्रिय नहीं है (निलंबित या हटाई गई)।', 'The holder’s membership is not active (suspended or removed).'],
  org_suspended: ['संस्था निलंबित', 'Organization suspended', 'bg-red-600', 'जारी करने वाली संस्था NEXORA पर निलंबित है।', 'The issuing organization is suspended on NEXORA.'],
  not_found: ['नहीं मिला', 'Not found', 'bg-slate-600', 'इस कोड से कोई ID कार्ड या पत्र नहीं मिला। यह नकली हो सकता है।', 'No ID card or letter found for this code. It may be fake.'],
};

export default function Verify() {
  const { code } = useParams();
  const { lang, setLang, T } = useLang();
  const nav = useNavigate();
  const [r, setR] = useState(null);
  const [input, setInput] = useState('');

  useEffect(() => {
    if (!code) return;
    setR(null);
    supabase.rpc('verify_record', { p_code: code }).then(({ data, error }) => setR(error ? { state: 'not_found' } : data));
  }, [code]);

  const s = r && (STATES[r.state] || STATES.not_found);
  const h = r?.holder || {};
  const cardType = CARD_TYPES.find((x) => x[0] === r?.card_type);

  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex h-14 max-w-xl items-center justify-between px-4">
          <Link to="/"><Logo /></Link>
          <button onClick={() => setLang(lang === 'hi' ? 'en' : 'hi')} className="h-9 rounded-lg border border-line px-2.5 text-sm font-semibold">{lang === 'hi' ? 'EN' : 'हिं'}</button>
        </div>
      </header>
      <main className="mx-auto max-w-xl px-4 py-6">
        <h1 className="text-2xl font-extrabold">{T('दस्तावेज़ सत्यापन', 'Document verification')}</h1>
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (input.trim()) nav(`/verify/${input.trim().toUpperCase()}`); }}>
          <Input value={input} onChange={(e) => setInput(e.target.value)} placeholder={T('सत्यापन कोड डालें', 'Enter verification code')} />
          <Button type="submit">{T('जाँचें', 'Check')}</Button>
        </form>

        {code && !r && <Loading />}
        {r && (
          <div className="rise mt-5 overflow-hidden rounded-3xl border border-line bg-white">
            <div className={cx('px-5 py-4 text-white', s[2])}>
              <p className="text-2xl font-extrabold">{T(s[0], s[1])}</p>
              <p className="text-white/90">{T(s[3], s[4])}</p>
            </div>
            {r.kind && (
              <div className="grid gap-4 p-5">
                <div className="flex items-center gap-3">
                  <Avatar src={h.photo_url} name={h.full_name} size={64} />
                  <div>
                    <p className="text-xl font-extrabold">{h.full_name}</p>
                    <p className="font-semibold text-brand">{h.designation}</p>
                    <p className="text-sm text-muted">{h.member_code}</p>
                  </div>
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                  <dt className="text-muted">{T('प्रकार', 'Type')}</dt>
                  <dd className="font-semibold">{r.kind === 'id_card' ? `${T('ID कार्ड', 'ID card')}${cardType ? ` · ${T(cardType[1], cardType[2])}` : ''}` : r.title}</dd>
                  <dt className="text-muted">{T('क्रमांक', 'Number')}</dt><dd className="font-semibold">{r.number}</dd>
                  <dt className="text-muted">{T('जारी तिथि', 'Issued')}</dt><dd className="font-semibold">{fmtDate(r.issue_date)}</dd>
                  {r.expiry_date && <><dt className="text-muted">{T('वैधता', 'Valid till')}</dt><dd className="font-semibold">{fmtDate(r.expiry_date)}</dd></>}
                  {(h.district || h.state) && <><dt className="text-muted">{T('क्षेत्र', 'Area')}</dt><dd className="font-semibold">{[h.district, h.state].filter(Boolean).join(', ')}</dd></>}
                  {r.signatory?.name && <><dt className="text-muted">{T('हस्ताक्षरकर्ता', 'Signed by')}</dt><dd className="font-semibold">{r.signatory.name}{r.signatory.designation ? `, ${r.signatory.designation}` : ''}</dd></>}
                </dl>
                <div className="flex items-center gap-3 rounded-2xl bg-canvas p-3">
                  <Avatar src={r.org.logo_url} name={r.org.name} size={44} />
                  <div className="min-w-0">
                    <p className="font-bold">{r.org.name}</p>
                    <p className="text-sm text-muted">{r.org.org_code} · {r.org.status === 'verified' ? T('NEXORA द्वारा Verified', 'Verified by NEXORA') : r.org.status === 'unverified' ? 'Unverified' : r.org.status}</p>
                  </div>
                </div>
                <p className="text-xs text-muted">
                  {T('"Verified" का अर्थ केवल NEXORA प्लेटफॉर्म द्वारा की गई जाँच है, सरकारी मान्यता नहीं।', '"Verified" means checked by the NEXORA platform only, not government recognition.')}
                </p>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
