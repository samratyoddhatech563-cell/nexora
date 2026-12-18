import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useLang } from '../lib/i18n';
import { fmtDate } from '../lib/util';
import { Card, Empty, Loading, PageTitle, cx, useAsync } from '../components/ui';

const TITLES = {
  new_application: ['नया सदस्यता आवेदन', 'New membership application'],
  application_updated: ['आवेदक ने जानकारी भेजी', 'Applicant sent information'],
  application_approved: ['आपका आवेदन स्वीकार हुआ 🎉', 'Your application was approved 🎉'],
  application_rejected: ['आपका आवेदन अस्वीकार हुआ', 'Your application was rejected'],
  application_more_info_required: ['आपके आवेदन पर और जानकारी चाहिए', 'More information needed for your application'],
  id_card_issued: ['आपका डिजिटल ID कार्ड जारी हुआ', 'Your digital ID card was issued'],
  document_issued: ['आपको नया पत्र जारी हुआ', 'A new letter was issued to you'],
  role_changed: ['संस्था में आपकी भूमिका बदली', 'Your role was changed'],
  org_verified: ['आपकी संस्था Verified हुई', 'Your organization is Verified'],
  org_unverified: ['आपकी संस्था Unverified रूप में स्वीकृत हुई', 'Your organization was approved as Unverified'],
  org_more_info_required: ['संस्था की समीक्षा हेतु और जानकारी चाहिए', 'More information needed for your organization'],
  org_rejected: ['संस्था का आवेदन अस्वीकार हुआ', 'Organization application rejected'],
  org_suspended: ['संस्था निलंबित की गई', 'Organization suspended'],
  org_pending_review: ['संस्था दोबारा समीक्षा में', 'Organization back in review'],
  notice_posted: ['नई सूचना', 'New notice'],
  notice_urgent: ['ज़रूरी सूचना ⚠️', 'Urgent notice ⚠️'],
  survey_posted: ['नया सर्वे — अपनी राय दें', 'New survey — share your view'],
  feedback_new: ['नया सुझाव / शिकायत', 'New suggestion / complaint'],
  feedback_reply: ['आपके सुझाव/शिकायत पर जवाब आया', 'Reply to your suggestion/complaint'],
  event_created: ['नई बैठक / कार्यक्रम', 'New meeting / event'],
  event_updated: ['कार्यक्रम का समय बदला', 'Event time changed'],
  event_cancelled: ['कार्यक्रम रद्द हुआ', 'Event cancelled'],
  event_reminder_day: ['याद दिलाना: कल कार्यक्रम है', 'Reminder: event tomorrow'],
  event_reminder_hour: ['याद दिलाना: कार्यक्रम 1 घंटे में', 'Reminder: event in 1 hour'],
  minutes_posted: ['बैठक का कार्यवृत्त जारी हुआ', 'Meeting minutes posted'],
  task_assigned: ['आपको नया कार्य मिला', 'You have a new task'],
  task_cancelled: ['कार्य रद्द हुआ', 'Task cancelled'],
  task_submitted: ['कार्य की रिपोर्ट आई', 'Task report submitted'],
  task_approved: ['आपका कार्य स्वीकृत हुआ ✅', 'Your task was approved ✅'],
  task_revision: ['कार्य में सुधार चाहिए', 'Task needs changes'],
  volunteer_new: ['नया स्वयंसेवक पंजीकरण', 'New volunteer registration'],
  volunteer_active: ['आप स्वयंसेवक के रूप में स्वीकृत हुए 🎉', 'You are approved as a volunteer 🎉'],
  volunteer_inactive: ['स्वयंसेवक स्थिति: निष्क्रिय', 'Volunteer status: inactive'],
  volunteer_rejected: ['स्वयंसेवक पंजीकरण अस्वीकार हुआ', 'Volunteer registration rejected'],
  volunteer_pending: ['स्वयंसेवक पंजीकरण समीक्षा में', 'Volunteer registration under review'],
  volunteer_log_rejected: ['सेवा-घंटे की प्रविष्टि अस्वीकार हुई', 'Volunteer hours entry rejected'],
  ownership_transferred: ['अब आप संस्था के मुख्य एडमिन हैं', 'You are now the main admin'],
  invite_joined: ['आमंत्रण सूची से नया सदस्य जुड़ा', 'A new member joined from the invite list'],
  message_reported: ['एक चैट संदेश रिपोर्ट हुआ', 'A chat message was reported'],
};

export default function Notifications() {
  const { user } = useAuth();
  const { T } = useLang();
  const list = useAsync(async () => {
    const { data, error } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    return data;
  }, [user.id]);

  useEffect(() => {
    if (list.data?.some((n) => !n.is_read)) {
      supabase.from('notifications').update({ is_read: true }).eq('user_id', user.id).eq('is_read', false).then(() => {});
    }
  }, [list.data, user.id]);

  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle title={T('सूचनाएँ', 'Notifications')} />
      {list.loading ? <Loading /> : !list.data?.length ? <Empty title={T('कोई सूचना नहीं', 'No notifications')} /> : (
        <div className="grid gap-2">
          {list.data.map((n) => {
            const t = TITLES[n.title];
            const inner = (
              <Card className={cx('transition hover:border-brand', !n.is_read && 'border-brand bg-brand-soft/50')}>
                <p className="font-bold">{t ? T(t[0], t[1]) : n.title}</p>
                {n.body && <p className="text-sm text-muted">{n.body}</p>}
                <p className="mt-1 text-xs text-muted">{fmtDate(n.created_at)}</p>
              </Card>
            );
            return n.link ? <Link key={n.id} to={n.link}>{inner}</Link> : <div key={n.id}>{inner}</div>;
          })}
        </div>
      )}
    </div>
  );
}
