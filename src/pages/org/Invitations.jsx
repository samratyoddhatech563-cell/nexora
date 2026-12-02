import { useRef, useState } from 'react';
import { supabase, inviteUrl } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLang } from '../../lib/i18n';
import { errText, fmtDate, copyText } from '../../lib/util';
import { savePNG } from '../../lib/pdf';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, Select, useAsync, useToast } from '../../components/ui';
import { Qr } from '../../components/docs';
import { useOrg } from './OrgShell';

export default function Invitations() {
  const { org } = useOrg();
  const { user } = useAuth();
  const { lang, T } = useLang();
  const toast = useToast();
  const [f, setF] = useState({ label: '', days: '30', max_uses: '' });
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState(null);
  const qrRef = useRef();

  const list = useAsync(async () => {
    const { data, error } = await supabase.from('organization_invitations').select('*').eq('org_id', org.id).order('created_at', { ascending: false });
    if (error) throw error;
    return data;
  }, [org.id]);

  async function create(e) {
    e.preventDefault();
    setBusy(true);
    const expires_at = f.days === 'never' ? null : new Date(Date.now() + Number(f.days) * 864e5).toISOString();
    const { error } = await supabase.from('organization_invitations').insert({
      org_id: org.id, label: f.label.trim() || null, expires_at, max_uses: f.max_uses ? Number(f.max_uses) : null, created_by: user.id,
    });
    setBusy(false);
    if (error) return toast(errText(error, lang), 'err');
    setF({ label: '', days: '30', max_uses: '' });
    toast(T('आमंत्रण लिंक बन गया', 'Invite link created'));
    list.reload();
  }

  async function update(i, patch, msg) {
    const { error } = await supabase.from('organization_invitations').update(patch).eq('id', i.id);
    if (error) return toast(errText(error, lang), 'err');
    toast(msg); list.reload();
  }
  async function rotate(i) {
    if (!window.confirm(T('पुराना लिंक काम करना बंद कर देगा। नया कोड बनाएँ?', 'The old link will stop working. Create a new code?'))) return;
    const { error } = await supabase.rpc('rotate_invitation', { p_id: i.id });
    if (error) return toast(errText(error, lang), 'err');
    toast(T('नया कोड बन गया', 'New code created')); list.reload();
  }
  async function remove(i) {
    if (!window.confirm(T('यह आमंत्रण हटाएँ?', 'Delete this invitation?'))) return;
    const { error } = await supabase.from('organization_invitations').delete().eq('id', i.id);
    if (error) return toast(errText(error, lang), 'err');
    list.reload();
  }

  const shareText = (i) => T(`${org.name} से जुड़ने के लिए इस लिंक से आवेदन करें: ${inviteUrl(i.code)}`, `Apply to join ${org.name} with this link: ${inviteUrl(i.code)}`);
  const state = (i) => !i.is_active ? ['slate', T('बंद', 'Disabled')]
    : i.expires_at && new Date(i.expires_at) < new Date() ? ['red', T('समय-सीमा खत्म', 'Expired')]
    : i.max_uses && i.use_count >= i.max_uses ? ['amber', T('सीमा पूरी', 'Limit reached')]
    : ['green', T('चालू', 'Active')];

  return (
    <div className="grid gap-4">
      <Card>
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-[1.4fr_1fr_1fr_auto] sm:items-end">
          <Field label={T('नाम (आपकी पहचान के लिए)', 'Label (for you)')}><Input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder={T('जैसे: लखनऊ टीम', 'e.g. Lucknow team')} /></Field>
          <Field label={T('वैधता', 'Valid for')}>
            <Select value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })}
              options={[['1', T('1 दिन', '1 day')], ['7', T('7 दिन', '7 days')], ['30', T('30 दिन', '30 days')], ['90', T('90 दिन', '90 days')], ['never', T('हमेशा', 'No expiry')]]} />
          </Field>
          <Field label={T('अधिकतम आवेदन', 'Max uses')}><Input type="number" min="1" value={f.max_uses} onChange={(e) => setF({ ...f, max_uses: e.target.value })} placeholder={T('असीमित', 'Unlimited')} /></Field>
          <Button type="submit" busy={busy}>{T('लिंक बनाएँ', 'Create link')}</Button>
        </form>
        <p className="mt-3 text-sm text-muted">{T('लिंक से सीधे सदस्यता नहीं मिलती। हर व्यक्ति आवेदन भेजेगा और आप मंज़ूरी देंगे।', 'A link never grants membership directly. Each person sends a request that you approve.')}</p>
      </Card>

      {list.loading ? <Loading /> : !list.data?.length ? <Empty title={T('अभी कोई आमंत्रण लिंक नहीं', 'No invite links yet')} /> : (
        <div className="grid gap-3 md:grid-cols-2">
          {list.data.map((i) => {
            const [c, l] = state(i);
            return (
              <Card key={i.id} className="grid gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold">{i.label || T('आमंत्रण', 'Invitation')}</p>
                    <p className="font-mono text-lg font-bold tracking-wider text-brand">{i.code}</p>
                    <p className="text-sm text-muted">
                      {T('आवेदन', 'Uses')}: {i.use_count}{i.max_uses ? ` / ${i.max_uses}` : ''} · {i.expires_at ? `${T('वैध', 'Valid till')} ${fmtDate(i.expires_at)}` : T('हमेशा वैध', 'No expiry')}
                    </p>
                  </div>
                  <Badge color={c}>{l}</Badge>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a href={`https://wa.me/?text=${encodeURIComponent(shareText(i))}`} target="_blank" rel="noreferrer"><Button size="sm" variant="success">WhatsApp</Button></a>
                  <Button size="sm" variant="outline" onClick={async () => toast((await copyText(inviteUrl(i.code))) ? T('लिंक कॉपी हुआ', 'Link copied') : inviteUrl(i.code))}>{T('लिंक कॉपी', 'Copy link')}</Button>
                  <Button size="sm" variant="outline" onClick={() => setQr(i)}>QR</Button>
                  <Button size="sm" variant="ghost" onClick={() => update(i, { is_active: !i.is_active }, i.is_active ? T('लिंक बंद किया', 'Link disabled') : T('लिंक चालू किया', 'Link enabled'))}>
                    {i.is_active ? T('बंद करें', 'Disable') : T('चालू करें', 'Enable')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => rotate(i)}>{T('नया कोड', 'New code')}</Button>
                  <Button size="sm" variant="ghost" className="text-red-600" onClick={() => remove(i)}>{T('हटाएँ', 'Delete')}</Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={!!qr} onClose={() => setQr(null)} title={T('आमंत्रण QR', 'Invitation QR')}>
        {qr && (
          <div className="grid gap-4">
            <div ref={qrRef} className="mx-auto w-[300px] rounded-2xl bg-white p-5 text-center">
              <p className="text-lg font-extrabold">{org.name}</p>
              <p className="text-sm text-muted">{T('स्कैन करके जुड़ने का आवेदन करें', 'Scan to apply to join')}</p>
              <Qr value={inviteUrl(qr.code)} size={240} className="mx-auto mt-3" />
              <p className="mt-2 font-mono font-bold tracking-wider">{qr.code}</p>
            </div>
            <Button onClick={() => savePNG(qrRef.current, `${org.org_code}-invite-${qr.code}.png`)}>{T('QR डाउनलोड करें', 'Download QR')}</Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
