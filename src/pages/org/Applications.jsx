import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useLang } from '../../lib/i18n';
import { errText, fmtDate, APP_STATUS } from '../../lib/util';
import { Avatar, Button, Card, Empty, Field, Input, Loading, Modal, StatusBadge, Textarea, cx, useAsync, useToast } from '../../components/ui';
import { useOrg } from './OrgShell';

const FILTERS = [['open', 'लंबित', 'Pending'], ['approved', 'स्वीकृत', 'Approved'], ['rejected', 'अस्वीकृत', 'Rejected'], ['all', 'सभी', 'All']];

export default function Applications() {
  const { org } = useOrg();
  const { lang, T } = useLang();
  const toast = useToast();
  const [filter, setFilter] = useState('open');
  const [act, setAct] = useState(null); // { app, decision }
  const [form, setForm] = useState({ note: '', designation: '', department: '' });
  const [busy, setBusy] = useState(false);

  const list = useAsync(async () => {
    let q = supabase.from('membership_applications').select('*').eq('org_id', org.id).order('created_at', { ascending: false }).limit(300);
    if (filter === 'open') q = q.in('status', ['pending', 'more_info_required']);
    else if (filter !== 'all') q = q.eq('status', filter);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  }, [org.id, filter]);

  function start(app, decision) {
    setForm({ note: '', designation: decision === 'approved' ? 'Member' : '', department: '' });
    setAct({ app, decision });
  }

  async function submit() {
    if (act.decision !== 'approved' && !form.note.trim()) return toast(T('कारण / संदेश लिखें', 'Please write a reason / message'), 'err');
    setBusy(true);
    const { error } = await supabase.rpc('review_application', {
      p_id: act.app.id, p_decision: act.decision, p_note: form.note,
      p_designation: form.designation, p_department: form.department,
    });
    setBusy(false);
    if (error) return toast(errText(error, lang), 'err');
    toast({ approved: T('सदस्यता स्वीकृत, Member ID बन गई', 'Approved, Member ID created'), rejected: T('आवेदन अस्वीकार किया', 'Application rejected'), more_info_required: T('आवेदक से जानकारी माँगी गई', 'Asked the applicant for information') }[act.decision]);
    setAct(null); list.reload();
  }

  const titles = {
    approved: T('सदस्यता स्वीकृत करें', 'Approve membership'),
    rejected: T('आवेदन अस्वीकार करें', 'Reject application'),
    more_info_required: T('और जानकारी माँगें', 'Ask for more information'),
  };

  return (
    <div className="grid gap-4">
      <div className="scroll-x -mx-4 flex gap-2 px-4">
        {FILTERS.map(([k, hi, en]) => (
          <button key={k} onClick={() => setFilter(k)} className={cx('h-9 shrink-0 rounded-full px-4 text-sm font-semibold', filter === k ? 'bg-brand text-white' : 'border border-line bg-white')}>{T(hi, en)}</button>
        ))}
      </div>

      {list.loading ? <Loading /> : !list.data?.length ? (
        <Empty title={filter === 'open' ? T('कोई लंबित आवेदन नहीं', 'No pending applications') : T('कोई आवेदन नहीं', 'No applications')}>
          {T('Organization ID या आमंत्रण लिंक शेयर करें ताकि लोग आवेदन कर सकें।', 'Share your Organization ID or an invite link so people can apply.')}
        </Empty>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {list.data.map((a) => {
            const d = a.details || {};
            return (
              <Card key={a.id}>
                <div className="flex items-start gap-3">
                  <Avatar src={d.photo_url} name={d.full_name} size={56} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><p className="text-lg font-bold">{d.full_name}</p><StatusBadge map={APP_STATUS} value={a.status} /></div>
                    <p className="text-sm text-muted">{a.application_no} · {fmtDate(a.created_at)}</p>
                  </div>
                </div>
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                  {d.mobile && <><dt className="text-muted">{T('मोबाइल', 'Mobile')}</dt><dd><a className="font-semibold text-brand" href={`tel:${d.mobile}`}>{d.mobile}</a></dd></>}
                  {d.email && <><dt className="text-muted">{T('ईमेल', 'Email')}</dt><dd className="break-all">{d.email}</dd></>}
                  {(d.district || d.state) && <><dt className="text-muted">{T('क्षेत्र', 'Area')}</dt><dd>{[d.district, d.state].filter(Boolean).join(', ')}</dd></>}
                  {d.education && <><dt className="text-muted">{T('शिक्षा', 'Education')}</dt><dd>{d.education}</dd></>}
                  {d.profession && <><dt className="text-muted">{T('पेशा', 'Profession')}</dt><dd>{d.profession}</dd></>}
                  {a.invitation_id && <><dt className="text-muted">{T('माध्यम', 'Via')}</dt><dd>{T('आमंत्रण लिंक', 'Invite link')}</dd></>}
                </dl>
                {a.message && <p className="mt-3 whitespace-pre-line rounded-xl bg-canvas px-3 py-2 text-sm">{a.message}</p>}
                {a.admin_note && <p className="mt-2 text-sm text-muted"><b>{T('एडमिन नोट', 'Admin note')}:</b> {a.admin_note}</p>}
                {(a.status === 'pending' || a.status === 'more_info_required') && (
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <Button size="sm" variant="success" onClick={() => start(a, 'approved')}>{T('स्वीकार', 'Approve')}</Button>
                    <Button size="sm" variant="outline" onClick={() => start(a, 'more_info_required')}>{T('जानकारी माँगें', 'Ask info')}</Button>
                    <Button size="sm" variant="danger" onClick={() => start(a, 'rejected')}>{T('अस्वीकार', 'Reject')}</Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={!!act} onClose={() => setAct(null)} title={act ? titles[act.decision] : ''}>
        {act && (
          <div className="grid gap-4">
            <p className="font-semibold">{act.app.details?.full_name} · {act.app.application_no}</p>
            {act.decision === 'approved' && (
              <>
                <Field label={T('पद', 'Designation')} hint={T('जैसे: सदस्य, ज़िला अध्यक्ष, सचिव', 'e.g. Member, District President, Secretary')}>
                  <Input value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} />
                </Field>
                <Field label={T('विभाग / विंग (वैकल्पिक)', 'Department / wing (optional)')}>
                  <Input value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} placeholder={T('जैसे: युवा विंग', 'e.g. Youth Wing')} />
                </Field>
              </>
            )}
            <Field label={act.decision === 'approved' ? T('आवेदक के लिए संदेश (वैकल्पिक)', 'Message for applicant (optional)') : T('कारण / संदेश', 'Reason / message')} required={act.decision !== 'approved'}>
              <Textarea rows={3} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </Field>
            <Button busy={busy} variant={act.decision === 'rejected' ? 'danger' : act.decision === 'approved' ? 'success' : 'primary'} onClick={submit}>
              {titles[act.decision]}
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
