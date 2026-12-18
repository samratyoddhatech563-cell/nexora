// Invite many people at once from an Excel / CSV list. Each row gets a single-use link
// that joins the person straight away with the post and area given in the list.
import { useRef, useState } from 'react';
import { supabase, inviteUrl } from '../../lib/supabase';
import { useLang } from '../../lib/i18n';
import { downloadBlob, errText, fmtDate, toCSV } from '../../lib/util';
import { openExternal } from '../../lib/native';
import { Badge, Button, Card, Field, Input, Modal, Notice, Select, useToast } from '../../components/ui';
import { levelName } from '../../components/orgkit';
import { useOrg } from './OrgShell';

const COLS = {
  name: ['नाम', 'name', 'full name', 'पूरा नाम', 'सदस्य का नाम'],
  mobile: ['मोबाइल', 'mobile', 'phone', 'फोन', 'मोबाइल नंबर', 'mobile number', 'whatsapp'],
  designation: ['पद', 'designation', 'post', 'पदनाम'],
  department: ['विभाग', 'department', 'wing', 'प्रकोष्ठ'],
  level: ['स्तर', 'level'],
  state: ['राज्य', 'प्रदेश', 'state'],
  district: ['जिला', 'ज़िला', 'district'],
  block: ['ब्लॉक', 'तहसील', 'block', 'tehsil'],
};
const LEVEL_WORDS = { national: ['राष्ट्रीय', 'national'], state: ['प्रदेश', 'राज्य', 'state'], district: ['जिला', 'ज़िला', 'district'], block: ['ब्लॉक', 'तहसील', 'block', 'tehsil'], local: ['ग्राम', 'वार्ड', 'गांव', 'गाँव', 'local', 'village', 'ward'] };
const toLevel = (v) => { const s = String(v || '').trim().toLowerCase(); if (!s) return ''; return Object.keys(LEVEL_WORDS).find((k) => LEVEL_WORDS[k].some((w) => s.includes(w))) || ''; };
const digits = (v) => String(v ?? '').replace(/\D/g, '').slice(-10);

function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',' || ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim()));
}

async function readRows(file) {
  if (/\.(xlsx|xlsm)$/i.test(file.name)) {
    const { default: readXlsxFile } = await import('read-excel-file');
    return (await readXlsxFile(file)).map((r) => r.map((c) => (c == null ? '' : String(c))));
  }
  return parseCSV((await file.text()).replace(/^\uFEFF/, ''));
}

function mapRows(raw) {
  const head = (raw[0] || []).map((h) => String(h).trim().toLowerCase());
  const idx = Object.fromEntries(Object.entries(COLS).map(([k, names]) => [k, head.findIndex((h) => names.some((n) => h === n.toLowerCase() || h.startsWith(n.toLowerCase())))]));
  if (idx.name < 0) return { error: 'NO_NAME_COLUMN' };
  const rows = raw.slice(1).map((r) => {
    const g = (k) => (idx[k] >= 0 ? String(r[idx[k]] ?? '').trim() : '');
    return { name: g('name'), mobile: digits(g('mobile')), designation: g('designation'), department: g('department'), level: toLevel(g('level')), state: g('state'), district: g('district'), block: g('block') };
  }).filter((r) => r.name);
  return { rows, found: Object.entries(idx).filter(([, i]) => i >= 0).map(([k]) => k) };
}

export function downloadTemplate() {
  const rows = [['नाम', 'मोबाइल', 'पद', 'विभाग', 'स्तर', 'राज्य', 'जिला', 'ब्लॉक'],
    ['राम कुमार', '9876543210', 'जिला अध्यक्ष', 'युवा प्रकोष्ठ', 'जिला', 'Uttar Pradesh', 'Lucknow', ''],
    ['सीता देवी', '9123456780', 'ब्लॉक सचिव', '', 'ब्लॉक', 'Uttar Pradesh', 'Lucknow', 'Chinhat']];
  downloadBlob(new Blob([toCSV(rows)], { type: 'text/csv' }), 'nexora-member-list-template.csv');
}

export function inviteMessage(org, r, T) {
  return T(`नमस्ते ${r.name} जी,\n${org.name} में आपको${r.designation ? ` "${r.designation}" पद पर` : ''} जोड़ा जा रहा है।\nइस लिंक से NEXORA ऐप में जुड़ें (केवल आपके लिए, एक बार चलेगा):\n${inviteUrl(r.code)}`,
    `Hello ${r.name},\nYou are being added to ${org.name}${r.designation ? ` as "${r.designation}"` : ''}.\nJoin on NEXORA with this personal one-time link:\n${inviteUrl(r.code)}`);
}
export const waLink = (mobile, text) => `https://wa.me/${mobile ? '91' + mobile : ''}?text=${encodeURIComponent(text)}`;

export default function BulkInvites({ onClose, onDone }) {
  const { org } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const ref = useRef();
  const [data, setData] = useState(null);
  const [batch, setBatch] = useState(`${T('सूची', 'List')} ${fmtDate(new Date())}`);
  const [days, setDays] = useState('30');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  const pick = async (file) => {
    try {
      const m = mapRows(await readRows(file));
      if (m.error) return toast(T('पहली पंक्ति में “नाम” वाला कॉलम नहीं मिला। नमूना फ़ाइल देखें।', 'No “Name” column in the first row. See the sample file.'));
      if (!m.rows.length) return toast(T('सूची में कोई नाम नहीं मिला', 'No names found in the list'));
      setData(m);
    } catch (e) { toast(T('फ़ाइल पढ़ी नहीं जा सकी। Excel (.xlsx) या CSV फ़ाइल चुनें।', 'Could not read the file. Choose an Excel (.xlsx) or CSV file.')); console.warn(e); }
  };
  const create = async () => {
    setBusy(true);
    const out = [];
    try {
      for (let i = 0; i < data.rows.length; i += 500) {
        const { data: res, error } = await supabase.rpc('bulk_create_invites', { p_org: org.id, p_rows: data.rows.slice(i, i + 500), p_batch: batch, p_days: Number(days) });
        if (error) throw error;
        out.push(...res);
      }
      setDone(out);
      onDone?.();
    } catch (e) { toast(errText(e, lang)); }
    setBusy(false);
  };
  const exportLinks = (rows) => downloadBlob(new Blob([toCSV([
    [T('नाम', 'Name'), T('मोबाइल', 'Mobile'), T('पद', 'Post'), T('लिंक', 'Link'), T('संदेश', 'Message')],
    ...rows.map((r) => [r.name, r.mobile, r.designation, inviteUrl(r.code), inviteMessage(org, r, T)]),
  ])], { type: 'text/csv' }), `invite-links-${batch.replace(/\W+/g, '-')}.csv`);

  return (
    <Modal open onClose={onClose} title={T('Excel से सदस्य जोड़ें', 'Add members from Excel')} wide>
      {done ? (
        <div className="grid gap-4">
          <Notice color="green" title={T(`${done.length} लोगों के लिए निजी लिंक बन गए ✅`, `${done.length} personal links created ✅`)}>
            {T('हर व्यक्ति को उसका लिंक भेजें। लिंक खोलकर खाता बनाते ही वह सदस्य बन जाएगा (अगर उसका मोबाइल नंबर सूची से मिलता है)। नंबर न मिलने पर आवेदन आपकी मंज़ूरी के लिए आएगा।', 'Send each person their link. They join as soon as they sign up (if their mobile matches the list). Otherwise the request comes to you for approval.')}
          </Notice>
          <Button onClick={() => exportLinks(done)}>⬇ {T('सभी लिंक Excel में डाउनलोड करें', 'Download all links (Excel)')}</Button>
          <div className="grid max-h-[50vh] gap-1 overflow-y-auto">
            {done.map((r) => (
              <div key={r.code} className="flex items-center gap-2 rounded-xl border border-line p-2">
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{r.name}</span><span className="block truncate text-xs text-muted">{[r.designation, r.mobile].filter(Boolean).join(' · ')}</span></span>
                <Button size="sm" variant="success" onClick={() => openExternal(waLink(r.mobile, inviteMessage(org, r, T)))}>WhatsApp</Button>
              </div>
            ))}
          </div>
        </div>
      ) : !data ? (
        <div className="grid gap-4">
          <p>{T('अपनी सदस्य सूची की Excel (.xlsx) या CSV फ़ाइल चुनें। पहली पंक्ति में कॉलम के नाम हों:', 'Choose your member list as Excel (.xlsx) or CSV. The first row must have column names:')}</p>
          <div className="flex flex-wrap gap-1.5">{['नाम *', 'मोबाइल', 'पद', 'विभाग', 'स्तर', 'राज्य', 'जिला', 'ब्लॉक'].map((c) => <Badge key={c} color="brand">{c}</Badge>)}</div>
          <p className="text-sm text-muted">{T('“स्तर” में लिखें: राष्ट्रीय / प्रदेश / जिला / ब्लॉक / ग्राम। एक बार में 1000 तक नाम।', '“Level”: national / state / district / block / village. Up to 1000 names at a time.')}</p>
          <Button variant="outline" onClick={downloadTemplate}>⬇ {T('नमूना फ़ाइल डाउनलोड करें', 'Download sample file')}</Button>
          <Button onClick={() => ref.current.click()}>📄 {T('Excel / CSV फ़ाइल चुनें', 'Choose Excel / CSV file')}</Button>
          <input ref={ref} type="file" accept=".xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pick(f); }} />
        </div>
      ) : (
        <div className="grid gap-4">
          <Notice color="blue" title={T(`${data.rows.length} नाम मिले`, `${data.rows.length} names found`)}>
            {T('मिले कॉलम', 'Columns found')}: {data.found.join(', ')}
          </Notice>
          {data.rows.length > 1000 && <Notice color="red" title={T('एक बार में अधिकतम 1000 नाम। फ़ाइल को छोटे हिस्सों में बाँटें।', 'At most 1000 names at a time. Split the file.')} />}
          <div className="max-h-64 overflow-auto rounded-xl border border-line">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-canvas"><tr>{['नाम', 'मोबाइल', 'पद', 'स्तर', 'जिला'].map((h) => <th key={h} className="px-2 py-1.5">{h}</th>)}</tr></thead>
              <tbody>{data.rows.slice(0, 50).map((r, i) => (
                <tr key={i} className="border-t border-line"><td className="px-2 py-1">{r.name}</td><td className="px-2 py-1">{r.mobile || <span className="text-amber-600">—</span>}</td><td className="px-2 py-1">{r.designation}</td><td className="px-2 py-1">{levelName(r.level, T)}</td><td className="px-2 py-1">{r.district}</td></tr>
              ))}</tbody>
            </table>
          </div>
          {data.rows.some((r) => !r.mobile) && <p className="text-sm text-amber-700">{T('जिनका मोबाइल नहीं है, उनका लिंक कोई भी इस्तेमाल कर सकता है — ध्यान से भेजें।', 'Links without a mobile number can be used by anyone — send them carefully.')}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={T('सूची का नाम', 'List name')}><Input value={batch} onChange={(e) => setBatch(e.target.value)} /></Field>
            <Field label={T('लिंक कितने दिन चलें', 'Links valid for')}><Select value={days} onChange={(e) => setDays(e.target.value)} options={[['7', T('7 दिन', '7 days')], ['30', T('30 दिन', '30 days')], ['90', T('90 दिन', '90 days')], ['365', T('1 साल', '1 year')]]} /></Field>
          </div>
          <div className="flex gap-2">
            <Button className="flex-1" busy={busy} disabled={data.rows.length > 1000} onClick={create}>{T(`${data.rows.length} निजी लिंक बनाएँ`, `Create ${data.rows.length} personal links`)}</Button>
            <Button variant="outline" onClick={() => setData(null)}>{T('दूसरी फ़ाइल', 'Other file')}</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
