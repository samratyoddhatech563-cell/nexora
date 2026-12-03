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
