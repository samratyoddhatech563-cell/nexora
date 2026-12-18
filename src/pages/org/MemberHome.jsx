import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useLang } from '../../lib/i18n';
import { fmtDate, ROLE } from '../../lib/util';
import { DOC_TYPES } from '../../lib/templates';
import { Badge, Button, Card, Empty, Loading, StatusBadge, useAsync } from '../../components/ui';
import { IdCard, Scaled, CARD_W, CARD_H } from '../../components/docs';
import { useOrg } from './OrgShell';
import { CardViewer } from './Cards';
import { LetterViewer } from './Letters';
import Tiles from './Tiles';

export default function MemberHome() {
  const { org, me, isAdmin } = useOrg();
  const { T } = useLang();
  const [card, setCard] = useState(null);
  const [doc, setDoc] = useState(null);

  const cards = useAsync(async () => (await supabase.from('id_cards').select('*').eq('member_id', me.id).order('created_at', { ascending: false })).data || [], [me.id]);
  const docs = useAsync(async () => (await supabase.from('documents').select('*').eq('member_id', me.id).order('created_at', { ascending: false })).data || [], [me.id]);
  const qrs = useAsync(async () => (await supabase.from('org_qr_codes').select('*').eq('org_id', org.id).order('created_at')).data || [], [org.id]);

  const valid = (cards.data || []).filter((c) => c.status === 'valid');
  const social = Object.entries(org.social_links || {});

  return (
    <div className="grid gap-6">
      {!isAdmin && <Tiles />}
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-muted">{T('मेरी सदस्यता', 'My membership')}</p>
          <p className="text-xl font-extrabold">{me.designation || T('सदस्य', 'Member')}</p>
          <p className="text-sm text-muted">{me.member_code}{me.department ? ` · ${me.department}` : ''}{me.district ? ` · ${me.district}` : ''}</p>
        </div>
        <div className="text-right"><StatusBadge map={ROLE} value={me.role} /><p className="mt-1 text-xs text-muted">{T('सदस्य बने', 'Member since')} {fmtDate(me.joined_at)}</p></div>
      </Card>

      <section>
        <h2 className="mb-3 text-xl font-bold">{T('मेरा डिजिटल ID कार्ड', 'My digital ID card')}</h2>
        {cards.loading ? <Loading /> : !valid.length ? (
          <Empty title={T('अभी ID कार्ड जारी नहीं हुआ', 'No ID card issued yet')}>
            {T('संस्था का एडमिन कार्ड जारी करेगा। तब तक अपनी प्रोफाइल में साफ़ फोटो लगा लें।', 'Your admin will issue it. Meanwhile, add a clear photo to your profile.')}
          </Empty>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {valid.map((c) => (
              <div key={c.id} className="grid gap-2">
                <div className="mx-auto w-full max-w-[324px]"><Scaled width={CARD_W} height={CARD_H}><IdCard card={c} org={org} /></Scaled></div>
                <Button className="mx-auto w-full max-w-[324px]" onClick={() => setCard(c)}>{T('डाउनलोड करें', 'Download')}</Button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-xl font-bold">{T('मेरे नियुक्ति पत्र और प्रमाण पत्र', 'My letters and certificates')}</h2>
        {docs.loading ? <Loading /> : !docs.data.length ? <Empty title={T('अभी कोई पत्र नहीं', 'No letters yet')} /> : (
          <div className="grid gap-2 sm:grid-cols-2">
            {docs.data.map((d) => {
              const t = DOC_TYPES.find((x) => x[0] === d.doc_type);
              return (
                <button key={d.id} onClick={() => setDoc(d)} className="text-left">
                  <Card className="hover:border-brand">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-bold">{d.title}</p>
                      {d.status === 'valid' ? <Badge color="green">{T('मान्य', 'Valid')}</Badge> : <Badge color="red">{T('रद्द', 'Revoked')}</Badge>}
                    </div>
                    <p className="text-sm text-muted">{t ? T(t[1], t[2]) : d.doc_type} · {d.doc_no} · {fmtDate(d.issue_date)}</p>
                  </Card>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="grid gap-3">
        <h2 className="text-xl font-bold">{T('संस्था के बारे में', 'About the organization')}</h2>
        <Card className="grid gap-2">
          {org.description && <p className="whitespace-pre-line">{org.description}</p>}
          {org.mission && <p><b>{T('मिशन', 'Mission')}:</b> {org.mission}</p>}
          {org.vision && <p><b>{T('विज़न', 'Vision')}:</b> {org.vision}</p>}
          <p className="text-sm text-muted">{[org.contact_phone, org.contact_email, org.website].filter(Boolean).join(' · ')}</p>
          {social.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {social.map(([k, v]) => <a key={k} href={v} target="_blank" rel="noreferrer" className="rounded-full bg-brand-soft px-3 py-1 text-sm font-semibold capitalize text-brand">{k}</a>)}
            </div>
          )}
        </Card>
        {qrs.data?.length > 0 && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {qrs.data.map((q) => (
              <Card key={q.id} className="p-2 text-center">
                <img src={q.image_url} alt="" className="aspect-square w-full rounded-lg object-contain" />
                <p className="mt-1 truncate text-sm font-semibold">{q.label || q.qr_type}</p>
              </Card>
            ))}
          </div>
        )}
        {qrs.data?.some((q) => q.qr_type === 'upi') && (
          <p className="text-xs text-muted">{T('UPI QR संस्था द्वारा लगाया गया है। NEXORA कोई भुगतान नहीं लेता या दर्ज करता।', 'The UPI QR is provided by the organization. NEXORA does not collect or record payments.')}</p>
        )}
      </section>

      {card && <CardViewer card={card} org={org} T={T} onClose={() => setCard(null)} />}
      {doc && <LetterViewer doc={doc} org={org} T={T} onClose={() => setDoc(null)} />}
    </div>
  );
}
