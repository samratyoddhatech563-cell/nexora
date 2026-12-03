import { useNavigate } from 'react-router-dom';
import { supabase, siteUrl } from '../../lib/supabase';
import { useLang } from '../../lib/i18n';
import { copyText, fmtDate } from '../../lib/util';
import { Avatar, Button, Card, Stat, useAsync, useToast } from '../../components/ui';
import { useDirectory } from '../../lib/chat';
import { errText } from '../../lib/util';
import { useOrg } from './OrgShell';
import { actionLabel } from './Activity';

const count = async (q) => (await q).count ?? 0;

export default function Dashboard() {
  const { org, can } = useOrg();
  const { lang, T } = useLang();
  const dir = useDirectory(org.id);
  const toast = useToast();
  const nav = useNavigate();
  const base = `/org/${org.id}`;

  const s = useAsync(async () => {
    const h = { count: 'exact', head: true };
    const r = {};
    if (can('members')) {
      [r.active, r.pending, r.rejected, r.cards, r.bearers] = await Promise.all([
        count(supabase.from('organization_members').select('id', h).eq('org_id', org.id).eq('status', 'active')),
        count(supabase.from('membership_applications').select('id', h).eq('org_id', org.id).in('status', ['pending', 'more_info_required'])),
        count(supabase.from('membership_applications').select('id', h).eq('org_id', org.id).eq('status', 'rejected')),
        count(supabase.from('id_cards').select('id', h).eq('org_id', org.id).eq('status', 'valid')),
        count(supabase.from('organization_members').select('id', h).eq('org_id', org.id).eq('status', 'active').in('role', ['owner', 'admin'])),
      ]);
    }
    if (can('documents')) r.letters = await count(supabase.from('documents').select('id', h).eq('org_id', org.id).eq('status', 'valid'));
    if (can('chat')) r.reports = (await supabase.from('message_reports').select('*').eq('org_id', org.id).eq('status', 'open').order('created_at', { ascending: false }).limit(20)).data || [];
    if (can('reports')) r.logs = (await supabase.from('audit_logs').select('*').eq('org_id', org.id).order('created_at', { ascending: false }).limit(8)).data;
    return r;
  }, [org.id]);
  const d = s.data || {};

  const joinLink = `${siteUrl()}/#/join?code=${org.org_code}`;
  const shareText = T(
    `${org.name} से जुड़ें। NEXORA पर Organization ID ${org.org_code} डालें या इस लिंक से आवेदन करें: ${joinLink}`,
    `Join ${org.name} on NEXORA. Use Organization ID ${org.org_code} or apply here: ${joinLink}`,
  );

  return (
    <div className="grid gap-5">
      {can('members') && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label={T('सक्रिय सदस्य', 'Active members')} value={d.active} onClick={() => nav(`${base}/members`)} />
          <Stat label={T('लंबित आवेदन', 'Pending applications')} value={d.pending} tone={d.pending ? 'amber' : 'brand'} onClick={() => nav(`${base}/applications`)} />
          <Stat label={T('अस्वीकृत आवेदन', 'Rejected applications')} value={d.rejected} />
          <Stat label={T('एडमिन / पदाधिकारी', 'Admins')} value={d.bearers} />
          <Stat label={T('मान्य ID कार्ड', 'Valid ID cards')} value={d.cards} onClick={() => nav(`${base}/cards`)} />
          {can('documents') && <Stat label={T('जारी पत्र', 'Letters issued')} value={d.letters} onClick={() => nav(`${base}/letters`)} />}
        </div>
      )}

      {can('members') && (
        <Card className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
          <div>
            <p className="font-bold">{T('सदस्य जोड़ें', 'Add members')}</p>
            <p className="text-sm text-muted">{T('Organization ID शेयर करें या आमंत्रण लिंक बनाएँ। हर आवेदन आपकी मंज़ूरी के बाद ही सदस्यता बनेगा।', 'Share the Organization ID or create an invite link. Every request becomes a membership only after your approval.')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer"><Button variant="success" size="sm">WhatsApp</Button></a>
            <Button size="sm" variant="outline" onClick={async () => toast((await copyText(shareText)) ? T('कॉपी हो गया', 'Copied') : joinLink)}>{T('कॉपी', 'Copy')}</Button>
            <Button size="sm" variant="soft" onClick={() => nav(`${base}/invitations`)}>{T('आमंत्रण लिंक', 'Invite links')}</Button>
          </div>
        </Card>
      )}

      {can('reports') && d.logs?.length > 0 && (
        <Card>
          <p className="mb-2 font-bold">{T('हाल की गतिविधि', 'Recent activity')}</p>
          <ul className="divide-y divide-line">
            {d.logs.map((l) => (
              <li key={l.id} className="flex justify-between gap-3 py-2 text-sm">
                <span>{actionLabel(l, T)}</span><span className="shrink-0 text-muted">{fmtDate(l.created_at)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {can('chat') && d.reports?.length > 0 && (
        <Card className="grid gap-3 border-red-200">
          <p className="font-bold text-red-700">{T(`चैट रिपोर्ट (${d.reports.length})`, `Chat reports (${d.reports.length})`)}</p>
          {d.reports.map((r) => (
            <div key={r.id} className="grid gap-1 rounded-xl bg-canvas p-3 text-sm">
              <div className="flex items-center gap-2">
                <Avatar src={dir.map[r.reported_user]?.photo_url} name={dir.map[r.reported_user]?.full_name} size={28} />
                <b>{dir.map[r.reported_user]?.full_name || T('पूर्व सदस्य', 'Former member')}</b>
                <span className="text-muted">· {T('रिपोर्ट', 'reported by')} {dir.map[r.reporter_id]?.full_name || '—'}</span>
              </div>
              <p className="whitespace-pre-line rounded-lg bg-white p-2">“{r.snapshot}”</p>
              <p className="text-muted">{T('कारण', 'Reason')}: {r.reason || '—'}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={async () => { const { error } = await supabase.rpc('resolve_report', { p_id: r.id }); if (error) toast(errText(error, lang), 'err'); else s.reload(); }}>{T('हल हुआ', 'Mark resolved')}</Button>
                {can('members') && <Button size="sm" variant="ghost" onClick={() => nav(`${base}/members`)}>{T('सदस्य पर कार्रवाई', 'Act on member')}</Button>}
              </div>
            </div>
          ))}
          <p className="text-xs text-muted">{T('यहाँ केवल रिपोर्ट किया गया संदेश दिखता है; बाकी निजी चैट एडमिन नहीं देख सकते।', 'Only the reported message is shown here; admins cannot see the rest of private chats.')}</p>
        </Card>
      )}

      <Card className="bg-brand-soft/60">
        <p className="font-bold">{T('अगले चरण में जुड़ेंगे', 'Coming in the next phases')}</p>
        <p className="mt-1 text-sm text-muted">
          {T('ऑडियो/वीडियो कॉल · मीटिंग और इवेंट · कार्य प्रबंधन · स्वयंसेवक मॉड्यूल · नोटिस बोर्ड · संस्था की वेबसाइट · फ़ोन पर नए संदेश की सूचना (push) · iOS ऐप',
            'Audio/video calls · Meetings and events · Tasks · Volunteers · Notice board · Organization website · Push notifications · iOS app')}
        </p>
      </Card>
    </div>
  );
}
