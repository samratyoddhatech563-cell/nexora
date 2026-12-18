import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useLang } from '../../lib/i18n';
import { errText, fmtDate, fill, todayISO } from '../../lib/util';
import { DOC_TYPES, defaultTemplate } from '../../lib/templates';
import { savePDF, savePNG } from '../../lib/pdf';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, Notice, Select, Textarea, useAsync, useToast } from '../../components/ui';
import { Letter, Scaled, A4_W, A4_H } from '../../components/docs';
import { useOrg } from './OrgShell';
import { orgReady } from './Cards';

const typeName = (t, T) => { const e = DOC_TYPES.find((x) => x[0] === t); return e ? T(e[1], e[2]) : t; };

export function LetterViewer({ doc, org, onClose, onRevoke, T }) {
  const ref = useRef();
  const [busy, setBusy] = useState('');
  const run = async (k, fn) => { setBusy(k); try { await fn(); } finally { setBusy(''); } };
  const name = (doc.doc_no || 'preview').replace(/\//g, '-');
  return (
    <Modal open onClose={onClose} title={doc.title} wide>
      <div className="grid gap-4">
        <div className="overflow-hidden rounded-xl border border-line"><Scaled width={A4_W} height={A4_H}><Letter ref={ref} doc={doc} org={org} /></Scaled></div>
        {doc.doc_no && (
          <div className="grid grid-cols-2 gap-2">
            <Button busy={busy === 'pdf'} onClick={() => run('pdf', () => savePDF(ref.current, `${name}.pdf`, 'a4'))}>{T('PDF डाउनलोड', 'Download PDF')}</Button>
            <Button variant="outline" busy={busy === 'png'} onClick={() => run('png', () => savePNG(ref.current, `${name}.png`))}>{T('फोटो (PNG)', 'Image (PNG)')}</Button>
          </div>
        )}
        {onRevoke && doc.status === 'valid' && <Button variant="ghost" className="text-red-600" onClick={onRevoke}>{T('यह पत्र रद्द करें', 'Revoke this letter')}</Button>}
      </div>
    </Modal>
  );
}

export default function Letters() {
  const { org } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const [params] = useSearchParams();
  const ready = orgReady(org);
  const [f, setF] = useState({ member: params.get('member') || '', type: params.get('type') || 'appointment', title: '', date: todayISO(), body: '' });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [view, setView] = useState(null);
  const [editTpl, setEditTpl] = useState(null);

  const members = useAsync(async () => {
    const { data } = await supabase.from('organization_members').select('id, member_code, designation, department, district, state, profiles(full_name, photo_url)')
      .eq('org_id', org.id).eq('status', 'active').order('joined_at');
    return data || [];
  }, [org.id]);
  const templates = useAsync(async () => {
    const { data } = await supabase.from('document_templates').select('*').eq('org_id', org.id);
    return Object.fromEntries((data || []).map((t) => [t.doc_type, t]));
  }, [org.id]);
  const docs = useAsync(async () => {
    const { data } = await supabase.from('documents').select('*').eq('org_id', org.id).order('created_at', { ascending: false }).limit(500);
    return data || [];
  }, [org.id]);

  const member = (members.data || []).find((m) => m.id === f.member);
  const tpl = (type) => templates.data?.[type] || { title: typeName(type, (hi) => hi), body: defaultTemplate(type) };
  const vars = (m) => ({
    name: m?.profiles?.full_name || '______', member_id: m?.member_code || '______', designation: m?.designation || '______',
    department: m?.department || '—', district: m?.district || '______', state: m?.state || '______', org_name: org.name,
    date: fmtDate(f.date), signatory: org.signatory_name || '', signatory_designation: org.signatory_designation || '',
    hours: params.get('hours') || '______', days: params.get('days') || '______',
    from: params.get('from') ? fmtDate(params.get('from')) : '______', to: params.get('to') ? fmtDate(params.get('to')) : '______',
  });

  // Fill title and body from the template whenever type/member/date change, unless the admin has edited the text.
  useEffect(() => {
    if (!templates.data || dirty) return;
    const t = tpl(f.type);
    setF((x) => ({ ...x, title: t.title, body: fill(t.body, vars(member)) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.type, f.member, f.date, templates.data, members.data, dirty]);

  const draft = { title: f.title, body: f.body, issue_date: f.date, status: 'valid' };

  async function issue() {
    if (!f.member) return toast(T('सदस्य चुनें', 'Choose a member'), 'err');
    if (/_{4,}/.test(f.body) && !window.confirm(T('पत्र में कुछ खाली जगह (____) बाकी हैं। फिर भी जारी करें?', 'Some blanks (____) are still empty. Issue anyway?'))) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('issue_document', { p_member: f.member, p_doc_type: f.type, p_title: f.title, p_body: f.body, p_issue_date: f.date });
    setBusy(false);
    if (error) return toast(errText(error, lang), 'err');
    toast(T('पत्र जारी हो गया', 'Letter issued'));
    setDirty(false); docs.reload(); setView(data);
  }

  async function revoke(d) {
    const reason = window.prompt(T('रद्द करने का कारण', 'Reason for revoking'));
    if (reason === null) return;
    const { error } = await supabase.rpc('revoke_document', { p_id: d.id, p_reason: reason });
    if (error) return toast(errText(error, lang), 'err');
    toast(T('पत्र रद्द किया गया', 'Letter revoked')); setView(null); docs.reload();
  }

  async function saveTemplate() {
    const existing = templates.data?.[editTpl.type];
    const q = existing
      ? supabase.from('document_templates').update({ title: editTpl.title, body: editTpl.body, updated_at: new Date().toISOString() }).eq('id', existing.id)
      : supabase.from('document_templates').insert({ org_id: org.id, doc_type: editTpl.type, title: editTpl.title, body: editTpl.body });
    const { error } = await q;
    if (error) return toast(errText(error, lang), 'err');
    toast(T('टेम्पलेट सेव हुआ', 'Template saved'));
    setEditTpl(null); setDirty(false); templates.reload();
  }

  return (
    <div className="grid gap-5">
      {!ready && <Notice>{T('संस्था की NEXORA स्वीकृति के बाद ही पत्र जारी हो सकेंगे। तब तक आप टेम्पलेट तैयार कर सकते हैं।', 'Letters can be issued after NEXORA approves the organization. You can prepare templates meanwhile.')}</Notice>}
      {!org.signatory_name && <Notice color="brand">{T('सेटिंग्स में अधिकृत हस्ताक्षरकर्ता का नाम, पद और हस्ताक्षर की फोटो जोड़ें, ताकि पत्रों पर छपें।', 'Add the authorized signatory’s name, designation and signature image in Settings so they print on letters.')}</Notice>}

      <Card className="grid gap-4">
        <p className="text-lg font-bold">{T('नया पत्र जारी करें', 'Issue a new letter')}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={T('सदस्य', 'Member')}>
            <Select value={f.member} onChange={(e) => setF({ ...f, member: e.target.value })} placeholder={T('सदस्य चुनें', 'Choose member')}
              options={(members.data || []).map((m) => [m.id, `${m.profiles?.full_name} · ${m.designation || ''} · ${m.member_code}`])} />
          </Field>
          <Field label={T('पत्र का प्रकार', 'Letter type')}>
            <Select value={f.type} onChange={(e) => { setDirty(false); setF({ ...f, type: e.target.value }); }} options={DOC_TYPES.map(([k, hi, en]) => [k, T(hi, en)])} />
          </Field>
          <Field label={T('शीर्षक', 'Title')}><Input value={f.title} onChange={(e) => { setDirty(true); setF({ ...f, title: e.target.value }); }} /></Field>
          <Field label={T('दिनांक', 'Date')}><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        </div>
        <Field label={T('पत्र का विषय-वस्तु', 'Letter text')} hint={T('आप इसे यहीं बदल सकते हैं। ____ वाली जगह भरना न भूलें।', 'You can edit it here. Remember to fill the ____ blanks.')}>
          <Textarea rows={12} value={f.body} onChange={(e) => { setDirty(true); setF({ ...f, body: e.target.value }); }} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setPreview(draft)}>{T('नमूना देखें', 'Preview')}</Button>
          {dirty && <Button variant="ghost" onClick={() => setDirty(false)}>{T('टेम्पलेट से दोबारा भरें', 'Refill from template')}</Button>}
          <Button variant="ghost" onClick={() => setEditTpl({ type: f.type, ...tpl(f.type) })}>{T('टेम्पलेट बदलें', 'Edit template')}</Button>
          <div className="flex-1" />
          <Button busy={busy} disabled={!ready} onClick={issue}>{T('पत्र जारी करें', 'Issue letter')}</Button>
        </div>
      </Card>

      <section>
        <h2 className="mb-3 text-xl font-bold">{T('जारी किए गए पत्र', 'Issued letters')}</h2>
        {docs.loading ? <Loading /> : !docs.data.length ? <Empty title={T('अभी कोई पत्र जारी नहीं हुआ', 'No letters issued yet')} /> : (
          <div className="grid gap-2 md:grid-cols-2">
            {docs.data.map((d) => (
              <button key={d.id} onClick={() => setView(d)} className="text-left">
                <Card className="hover:border-brand">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold">{d.title}</p>
                    {d.status === 'valid' ? <Badge color="green">{T('मान्य', 'Valid')}</Badge> : <Badge color="red">{T('रद्द', 'Revoked')}</Badge>}
                  </div>
                  <p className="text-sm text-muted">{d.holder?.full_name} · {typeName(d.doc_type, T)}</p>
                  <p className="text-xs text-muted">{d.doc_no} · {fmtDate(d.issue_date)}</p>
                </Card>
              </button>
            ))}
          </div>
        )}
      </section>

      {preview && <LetterViewer doc={preview} org={org} T={T} onClose={() => setPreview(null)} />}
      {view && <LetterViewer doc={view} org={org} T={T} onClose={() => setView(null)} onRevoke={() => revoke(view)} />}

      <Modal open={!!editTpl} onClose={() => setEditTpl(null)} title={`${T('टेम्पलेट', 'Template')}: ${editTpl ? typeName(editTpl.type, T) : ''}`} wide>
        {editTpl && (
          <div className="grid gap-3">
            <Field label={T('शीर्षक', 'Title')}><Input value={editTpl.title} onChange={(e) => setEditTpl({ ...editTpl, title: e.target.value })} /></Field>
            <Field label={T('विषय-वस्तु', 'Text')}><Textarea rows={14} value={editTpl.body} onChange={(e) => setEditTpl({ ...editTpl, body: e.target.value })} /></Field>
            <div className="rounded-xl bg-canvas p-3 text-sm">
              <p className="font-semibold">{T('ये शब्द अपने-आप सदस्य की जानकारी से भर जाएँगे:', 'These are filled automatically from the member’s details:')}</p>
              <p className="mt-1 font-mono text-xs leading-6 text-muted">{'{{name}} {{member_id}} {{designation}} {{department}} {{district}} {{state}} {{org_name}} {{date}} {{signatory}} {{signatory_designation}}'}</p>
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setEditTpl({ ...editTpl, title: typeName(editTpl.type, (hi) => hi), body: defaultTemplate(editTpl.type) })}>{T('मूल टेम्पलेट', 'Reset to default')}</Button>
              <div className="flex-1" />
              <Button onClick={saveTemplate}>{T('टेम्पलेट सेव करें', 'Save template')}</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
