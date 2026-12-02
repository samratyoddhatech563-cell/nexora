import { useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useLang } from '../../lib/i18n';
import { errText, fmtDate, addYearsISO, CARD_TYPES } from '../../lib/util';
import { savePDF, savePNG } from '../../lib/pdf';
import { Avatar, Badge, Button, Card, Empty, Field, Input, Loading, Modal, Notice, Select, cx, useAsync, useToast } from '../../components/ui';
import { IdCard, Scaled, CARD_W, CARD_H } from '../../components/docs';
import { useOrg } from './OrgShell';

export const orgReady = (o) => o.status === 'verified' || o.status === 'unverified';

export function CardViewer({ card, org, onClose, onRevoke, T }) {
  const ref = useRef();
  const [busy, setBusy] = useState('');
  const run = async (k, fn) => { setBusy(k); try { await fn(); } finally { setBusy(''); } };
  return (
    <Modal open onClose={onClose} title={`${card.snapshot?.full_name} · ${card.card_no}`}>
      <div className="grid gap-4">
        <div className="mx-auto w-full max-w-[324px]"><Scaled width={CARD_W} height={CARD_H}><IdCard ref={ref} card={card} org={org} /></Scaled></div>
        <div className="grid grid-cols-2 gap-2">
          <Button busy={busy === 'pdf'} onClick={() => run('pdf', () => savePDF(ref.current, `${card.card_no}.pdf`, 'card'))}>PDF</Button>
          <Button variant="outline" busy={busy === 'png'} onClick={() => run('png', () => savePNG(ref.current, `${card.card_no}.png`))}>{T('फोटो (PNG)', 'Image (PNG)')}</Button>
        </div>
        {onRevoke && card.status === 'valid' && <Button variant="ghost" className="text-red-600" onClick={onRevoke}>{T('यह कार्ड रद्द करें', 'Revoke this card')}</Button>}
      </div>
    </Modal>
  );
}

export default function Cards() {
  const { org } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const [params] = useSearchParams();
  const [f, setF] = useState({ member: params.get('member') || '', type: 'member', expiry: addYearsISO(1) });
  const [busy, setBusy] = useState(false);
  const [bulk, setBulk] = useState(null);
  const [view, setView] = useState(null);
  const [filter, setFilter] = useState('valid');
  const ready = orgReady(org);

  const members = useAsync(async () => {
    const { data } = await supabase.from('organization_members').select('id, member_code, designation, profiles(full_name, photo_url)')
      .eq('org_id', org.id).eq('status', 'active').order('joined_at');
    return data || [];
  }, [org.id]);
  const cards = useAsync(async () => {
    const { data } = await supabase.from('id_cards').select('*').eq('org_id', org.id).order('created_at', { ascending: false }).limit(1000);
    return data || [];
  }, [org.id]);

  const withValid = useMemo(() => new Set((cards.data || []).filter((c) => c.status === 'valid').map((c) => c.member_id)), [cards.data]);
  const without = (members.data || []).filter((m) => !withValid.has(m.id));
  const shown = (cards.data || []).filter((c) => filter === 'all' || c.status === filter);

  async function issue(e) {
    e.preventDefault();
    if (!f.member) return toast(T('सदस्य चुनें', 'Choose a member'), 'err');
    setBusy(true);
    const { data, error } = await supabase.rpc('issue_id_card', { p_member: f.member, p_card_type: f.type, p_expiry: f.expiry || null });
    setBusy(false);
    if (error) return toast(errText(error, lang), 'err');
    toast(T('ID कार्ड जारी हो गया', 'ID card issued'));
    cards.reload(); setView(data);
  }

  async function issueAll() {
    if (!window.confirm(T(`${without.length} सदस्यों को "${f.type}" कार्ड जारी करें?`, `Issue "${f.type}" cards to ${without.length} members?`))) return;
    let done = 0, failed = 0;
    setBulk({ done, total: without.length });
    for (const m of without) {
      const { error } = await supabase.rpc('issue_id_card', { p_member: m.id, p_card_type: f.type, p_expiry: f.expiry || null });
      if (error) failed++; else done++;
      setBulk({ done: done + failed, total: without.length });
    }
    setBulk(null);
    toast(T(`${done} कार्ड जारी हुए${failed ? `, ${failed} में त्रुटि` : ''}`, `${done} cards issued${failed ? `, ${failed} failed` : ''}`), failed ? 'err' : 'ok');
    cards.reload();
  }

  async function revoke(c) {
    const reason = window.prompt(T('रद्द करने का कारण', 'Reason for revoking'));
    if (reason === null) return;
    const { error } = await supabase.rpc('revoke_id_card', { p_id: c.id, p_reason: reason });
    if (error) return toast(errText(error, lang), 'err');
    toast(T('कार्ड रद्द किया गया', 'Card revoked')); setView(null); cards.reload();
  }

  return (
    <div className="grid gap-4">
      {!ready && <Notice>{T('संस्था की NEXORA स्वीकृति के बाद ही ID कार्ड जारी हो सकेंगे।', 'ID cards can be issued after NEXORA approves the organization.')}</Notice>}

      <Card>
        <form onSubmit={issue} className="grid gap-3 sm:grid-cols-[1.6fr_1fr_1fr_auto] sm:items-end">
          <Field label={T('सदस्य', 'Member')}>
            <Select value={f.member} onChange={(e) => setF({ ...f, member: e.target.value })} placeholder={T('सदस्य चुनें', 'Choose member')}
              options={(members.data || []).map((m) => [m.id, `${m.profiles?.full_name} · ${m.designation || ''} · ${m.member_code}${withValid.has(m.id) ? ' ✓' : ''}`])} />
          </Field>
          <Field label={T('कार्ड का प्रकार', 'Card type')}><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} options={CARD_TYPES.map(([k, hi, en]) => [k, T(hi, en)])} /></Field>
          <Field label={T('वैधता तिथि', 'Valid till')}><Input type="date" value={f.expiry} onChange={(e) => setF({ ...f, expiry: e.target.value })} /></Field>
          <Button type="submit" busy={busy} disabled={!ready}>{T('जारी करें', 'Issue')}</Button>
        </form>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">{T('कार्ड पर सदस्य की प्रोफाइल फोटो, नाम, पद और Member ID छपेगी। पद बदलने पर नया कार्ड जारी करें; पुराना अपने-आप रद्द होगा।', 'The card shows the member’s photo, name, designation and Member ID. Re-issue after a designation change; the old one is revoked automatically.')}</p>
          {without.length > 0 && ready && (
            <Button variant="soft" size="sm" busy={!!bulk} onClick={issueAll}>
              {bulk ? `${bulk.done}/${bulk.total}` : T(`बिना कार्ड वाले सभी ${without.length} सदस्यों को जारी करें`, `Issue to all ${without.length} members without a card`)}
            </Button>
          )}
        </div>
      </Card>

      <div className="flex gap-2">
        {[['valid', 'मान्य', 'Valid'], ['revoked', 'रद्द / पुराने', 'Revoked / old'], ['all', 'सभी', 'All']].map(([k, hi, en]) => (
          <button key={k} onClick={() => setFilter(k)} className={cx('h-9 rounded-full px-4 text-sm font-semibold', filter === k ? 'bg-brand text-white' : 'border border-line bg-white')}>{T(hi, en)}</button>
        ))}
      </div>

      {cards.loading ? <Loading /> : !shown.length ? <Empty title={T('कोई ID कार्ड नहीं', 'No ID cards')} /> : (
        <div className="grid gap-2 md:grid-cols-2">
          {shown.map((c) => {
            const t = CARD_TYPES.find((x) => x[0] === c.card_type);
            const expired = c.expiry_date && new Date(c.expiry_date) < new Date(new Date().toDateString());
            return (
              <button key={c.id} onClick={() => setView(c)} className="text-left">
                <Card className="flex items-center gap-3 hover:border-brand">
                  <Avatar src={c.snapshot?.photo_url} name={c.snapshot?.full_name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold">{c.snapshot?.full_name}</p>
                    <p className="truncate text-sm text-muted">{c.card_no} · {t ? T(t[1], t[2]) : c.card_type}</p>
                    <p className="text-xs text-muted">{T('वैधता', 'Valid till')}: {fmtDate(c.expiry_date)}</p>
                  </div>
                  {c.status === 'revoked' ? <Badge color="red">{c.revoke_reason === 'replaced' ? T('बदला गया', 'Replaced') : T('रद्द', 'Revoked')}</Badge>
                    : expired ? <Badge color="amber">{T('समाप्त', 'Expired')}</Badge> : <Badge color="green">{T('मान्य', 'Valid')}</Badge>}
                </Card>
              </button>
            );
          })}
        </div>
      )}

      {view && <CardViewer card={view} org={org} T={T} onClose={() => setView(null)} onRevoke={() => revoke(view)} />}
    </div>
  );
}
