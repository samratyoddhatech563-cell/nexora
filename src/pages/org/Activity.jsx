import { supabase } from '../../lib/supabase';
import { useLang } from '../../lib/i18n';
import { fmtDate } from '../../lib/util';
import { Card, Empty, Loading, useAsync } from '../../components/ui';
import { useOrg } from './OrgShell';

const LABELS = {
  'org.created': ['संस्था बनाई गई', 'Organization created'],
  'org.renamed': ['संस्था का नाम बदला', 'Organization renamed'],
  'org.reviewed': ['NEXORA ने समीक्षा की', 'Reviewed by NEXORA'],
  'application.submitted': ['नया आवेदन आया', 'New application'],
  'application.approved': ['आवेदन स्वीकृत', 'Application approved'],
  'application.rejected': ['आवेदन अस्वीकृत', 'Application rejected'],
  'application.more_info_required': ['आवेदक से जानकारी माँगी', 'Asked applicant for info'],
  'member.updated': ['सदस्य की जानकारी बदली', 'Member updated'],
  'member.role_changed': ['सदस्य की भूमिका बदली', 'Member role changed'],
  'invitation.rotated': ['आमंत्रण कोड बदला', 'Invite code rotated'],
  'id_card.issued': ['ID कार्ड जारी', 'ID card issued'],
  'id_card.revoked': ['ID कार्ड रद्द', 'ID card revoked'],
  'document.issued': ['पत्र जारी', 'Letter issued'],
  'document.revoked': ['पत्र रद्द', 'Letter revoked'],
  'group.created': ['ग्रुप बनाया गया', 'Group created'],
  'chat.message_removed': ['एडमिन ने चैट संदेश हटाया', 'Admin removed a chat message'],
  'notice.posted': ['सूचना भेजी गई', 'Notice posted'],
  'notice.deleted': ['सूचना हटाई गई', 'Notice deleted'],
  'survey.created': ['सर्वे भेजा गया', 'Survey posted'],
  'event.created': ['बैठक/कार्यक्रम बना', 'Event created'],
  'event.cancelled': ['कार्यक्रम रद्द', 'Event cancelled'],
  'event.deleted': ['कार्यक्रम हटाया', 'Event deleted'],
  'task.created': ['कार्य दिया गया', 'Task assigned'],
  'website.saved': ['वेबसाइट बदली गई', 'Website updated'],
  'invitation.bulk_created': ['Excel सूची से आमंत्रण बने', 'Invites created from Excel'],
  'org.ownership_transferred': ['मुख्य एडमिन पद सौंपा गया', 'Main admin role handed over'],
};

export function actionLabel(l, T) {
  const e = LABELS[l.action];
  const base = e ? T(e[0], e[1]) : l.action;
  const extra = l.meta?.no || l.meta?.card_no || l.meta?.doc_no || l.meta?.status || l.meta?.title || (l.meta?.count ? `${l.meta.count}` : '') || (l.meta?.to ? `→ ${l.meta.to}` : '');
  return extra ? `${base} · ${extra}` : base;
}

export default function Activity() {
  const { org } = useOrg();
  const { T } = useLang();
  const list = useAsync(async () => {
    const { data } = await supabase.from('audit_logs').select('*, profiles:actor_id(full_name)').eq('org_id', org.id).order('created_at', { ascending: false }).limit(300);
    return data || [];
  }, [org.id]);

  if (list.loading) return <Loading />;
  if (!list.data.length) return <Empty title={T('अभी कोई गतिविधि नहीं', 'No activity yet')} />;
  return (
    <Card>
      <ul className="divide-y divide-line">
        {list.data.map((l) => (
          <li key={l.id} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-2.5 text-sm">
            <span className="font-semibold">{actionLabel(l, T)}</span>
            <span className="text-muted">{l.profiles?.full_name || '—'} · {fmtDate(l.created_at)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
