import { forwardRef, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { verifyUrl } from '../lib/supabase';
import { fmtDate, CARD_TYPES } from '../lib/util';

export function Qr({ value, size = 96, className }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(value, { margin: 1, width: size * 3, errorCorrectionLevel: 'M' }).then((d) => live && setSrc(d));
    return () => { live = false; };
  }, [value, size]);
  return src ? <img src={src} width={size} height={size} alt="QR" className={className} /> : <div style={{ width: size, height: size }} />;
}

// Shows a fixed-size document scaled down to fit the screen.
export function Scaled({ width, height, children, max = 1 }) {
  const outer = useRef();
  const [s, setS] = useState(1);
  useEffect(() => {
    const el = outer.current;
    const ro = new ResizeObserver(() => setS(Math.min(max, el.clientWidth / width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [width, max]);
  return (
    <div ref={outer} className="w-full">
      <div style={{ width: width * s, height: height * s, margin: '0 auto', overflow: 'hidden' }}>
        <div data-scaler style={{ width, height, transform: `scale(${s})`, transformOrigin: 'top left' }}>{children}</div>
      </div>
    </div>
  );
}

const cardTypeLabel = (t) => {
  const e = CARD_TYPES.find((x) => x[0] === t);
  return e ? `${e[1]} / ${e[2]}` : t;
};

export const CARD_W = 324;
export const CARD_H = 514;

export const IdCard = forwardRef(function IdCard({ card, org }, ref) {
  const s = card.snapshot || {};
  const color = org.brand_color || '#1f3a93';
  const revoked = card.status === 'revoked';
  const row = (k, v) => v ? (
    <div style={{ display: 'flex', gap: 8, fontSize: 12.5, lineHeight: '18px' }}>
      <span style={{ width: 92, color: '#5b6474', flexShrink: 0 }}>{k}</span>
      <span style={{ fontWeight: 700, color: '#111827', wordBreak: 'break-word' }}>{v}</span>
    </div>
  ) : null;
  return (
    <div ref={ref} style={{ width: CARD_W, height: CARD_H, background: '#fff', position: 'relative', overflow: 'hidden', fontFamily: 'Mukta, sans-serif', borderRadius: 14, border: '1px solid #e3e7ef' }}>
      <div style={{ background: color, height: 132, padding: '14px 14px 0', color: '#fff', position: 'relative' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {org.logo_url
            ? <img src={org.logo_url} crossOrigin="anonymous" alt="" style={{ width: 46, height: 46, borderRadius: 999, background: '#fff', objectFit: 'contain', padding: 3 }} />
            : <div style={{ width: 46, height: 46, borderRadius: 999, background: 'rgba(255,255,255,.2)' }} />}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: org.name.length > 34 ? 14 : 16, fontWeight: 800, lineHeight: 1.3 }}>{org.name}</div>
            <div style={{ fontSize: 11, opacity: 0.85 }}>{org.org_code}</div>
          </div>
        </div>
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 10, textAlign: 'center', fontSize: 11, fontWeight: 700, letterSpacing: 0.5, opacity: 0.95 }}>
          {cardTypeLabel(card.card_type)} ID CARD
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', marginTop: -2 }}>
        <div style={{ width: 104, height: 124, marginTop: 12, borderRadius: 10, overflow: 'hidden', border: `3px solid ${color}`, background: '#eef1f8' }}>
          {s.photo_url
            ? <img src={s.photo_url} crossOrigin="anonymous" alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            : <div style={{ display: 'grid', placeItems: 'center', height: '100%', fontSize: 40, fontWeight: 800, color }}>{(s.full_name || '?')[0]}</div>}
        </div>
      </div>
      <div style={{ textAlign: 'center', padding: '8px 14px 0' }}>
        <div style={{ fontSize: 19, fontWeight: 800, lineHeight: '22px', color: '#111827' }}>{s.full_name}</div>
        <div style={{ fontSize: 14, fontWeight: 700, color, marginTop: 2 }}>{s.designation || 'Member'}</div>
      </div>
      <div style={{ padding: '8px 18px 0', display: 'grid', gap: 1 }}>
        {row('सदस्य ID', s.member_code)}
        {row('विभाग', s.department)}
        {row('क्षेत्र', [s.district, s.state].filter(Boolean).join(', '))}
        {row('वैधता', card.expiry_date ? `${fmtDate(card.issue_date)} – ${fmtDate(card.expiry_date)}` : `${fmtDate(card.issue_date)} से`)}
      </div>
      <div style={{ position: 'absolute', left: 14, right: 14, bottom: 30, display: 'flex', alignItems: 'flex-end', gap: 10 }}>
        <Qr value={verifyUrl(card.verify_code)} size={72} />
        <div style={{ fontSize: 10.5, lineHeight: '14px', color: '#5b6474' }}>
          <div style={{ fontWeight: 700, color: '#111827' }}>{card.card_no}</div>
          <div>स्कैन करके सत्यापित करें</div>
          <div>Verify code: <b style={{ color: '#111827' }}>{card.verify_code}</b></div>
        </div>
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 22, background: color, color: '#fff', fontSize: 10, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        Issued on NEXORA{org.status === 'verified' ? ' · Verified organization' : org.status === 'unverified' ? ' · Unverified organization' : ''}
      </div>
      {revoked && <Stamp text="REVOKED · रद्द" />}
    </div>
  );
});

export const A4_W = 794;
export const A4_H = 1123;

export const Letter = forwardRef(function Letter({ doc, org }, ref) {
  const color = org.brand_color || '#1f3a93';
  const contact = [org.contact_phone, org.contact_email, org.website].filter(Boolean).join('  ·  ');
  return (
    <div ref={ref} style={{ width: A4_W, height: A4_H, background: '#fff', position: 'relative', fontFamily: 'Mukta, sans-serif', color: '#111827', padding: '44px 60px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
        {org.logo_url && <img src={org.logo_url} crossOrigin="anonymous" alt="" style={{ width: 86, height: 86, objectFit: 'contain' }} />}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 30, fontWeight: 800, lineHeight: '34px', color }}>{org.name}</div>
          {org.address && <div style={{ fontSize: 14, color: '#374151', marginTop: 4 }}>{org.address}{org.district ? `, ${org.district}` : ''}{org.state ? `, ${org.state}` : ''}</div>}
          {contact && <div style={{ fontSize: 13, color: '#5b6474' }}>{contact}</div>}
        </div>
        <div style={{ fontSize: 12, color: '#5b6474', textAlign: 'right', whiteSpace: 'nowrap' }}>Org ID<br /><b style={{ color: '#111827', fontSize: 13 }}>{org.org_code}</b></div>
      </div>
      <div style={{ height: 4, background: color, marginTop: 16 }} />
      <div style={{ height: 1, background: color, marginTop: 3, opacity: 0.6 }} />

      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 20, fontSize: 15 }}>
        <span>पत्र क्रमांक: <b>{doc.doc_no || '—'}</b></span>
        <span>दिनांक: <b>{fmtDate(doc.issue_date)}</b></span>
      </div>

      <div style={{ textAlign: 'center', marginTop: 26, fontSize: 24, fontWeight: 800, textDecoration: 'underline', textUnderlineOffset: 6 }}>{doc.title}</div>

      <div style={{ marginTop: 26, fontSize: 17, lineHeight: '30px', whiteSpace: 'pre-wrap', minHeight: 420 }}>{doc.body}</div>

      <div style={{ position: 'absolute', left: 60, right: 60, bottom: 96, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end' }}>
          {doc.verify_code && <Qr value={verifyUrl(doc.verify_code)} size={96} />}
          {doc.verify_code && (
            <div style={{ fontSize: 12, lineHeight: '17px', color: '#5b6474' }}>
              सत्यापन हेतु QR स्कैन करें<br />Verify code: <b style={{ color: '#111827' }}>{doc.verify_code}</b>
            </div>
          )}
        </div>
        <div style={{ textAlign: 'center', minWidth: 220 }}>
          {(doc.signature_url ?? org.signature_url) && <img src={doc.signature_url ?? org.signature_url} crossOrigin="anonymous" alt="" style={{ height: 56, maxWidth: 200, objectFit: 'contain', display: 'block', margin: '0 auto 4px' }} />}
          <div style={{ borderTop: '1px solid #9ca3af', paddingTop: 6, fontSize: 15, fontWeight: 700 }}>{doc.signatory_name ?? org.signatory_name ?? 'अधिकृत हस्ताक्षरकर्ता'}</div>
          <div style={{ fontSize: 13, color: '#374151' }}>{doc.signatory_designation ?? org.signatory_designation ?? ''}</div>
          <div style={{ fontSize: 13, color: '#374151' }}>{org.name}</div>
        </div>
      </div>

      <div style={{ position: 'absolute', left: 60, right: 60, bottom: 30, borderTop: `1px solid ${color}`, paddingTop: 8, fontSize: 11, color: '#6b7280', lineHeight: '15px' }}>
        यह दस्तावेज़ NEXORA प्लेटफॉर्म पर डिजिटल रूप से जारी किया गया है। सत्यता QR कोड से जाँची जा सकती है।
        {org.status === 'unverified' && ' यह संस्था NEXORA पर Unverified है; यह पत्र किसी सरकारी मान्यता का प्रमाण नहीं है।'}
        {org.status === 'verified' && ' "Verified" का अर्थ केवल NEXORA द्वारा की गई जाँच है, सरकारी मान्यता नहीं।'}
      </div>
      {doc.status === 'revoked' && <Stamp text="REVOKED · रद्द" big />}
      {!doc.doc_no && <Stamp text="PREVIEW · नमूना" big soft />}
    </div>
  );
});

function Stamp({ text, big, soft }) {
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
      <div style={{ transform: 'rotate(-24deg)', border: `${big ? 6 : 4}px solid ${soft ? 'rgba(31,58,147,.18)' : 'rgba(220,38,38,.75)'}`, color: soft ? 'rgba(31,58,147,.18)' : 'rgba(220,38,38,.8)', fontSize: big ? 64 : 30, fontWeight: 800, padding: '4px 18px', borderRadius: 12, whiteSpace: 'nowrap' }}>{text}</div>
    </div>
  );
}
