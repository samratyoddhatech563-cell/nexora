import { createContext, useContext, useEffect, useState } from 'react';
import { NavLink, Route, Routes, Link, useLocation, useParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLang } from '../../lib/i18n';
import { copyText, ORG_STATUS } from '../../lib/util';
import { Avatar, Button, Empty, Loading, Notice, StatusBadge, cx, useAsync, useToast } from '../../components/ui';
import Dashboard from './Dashboard';
import Applications from './Applications';
import Members from './Members';
import Invitations from './Invitations';
import Cards from './Cards';
import Letters from './Letters';
import Settings from './Settings';
import Activity from './Activity';
import MemberHome from './MemberHome';
import Chats from './Chats';
import ChatRoom from './ChatRoom';
import { useOrgPresence } from '../../lib/chat';
import Notices from './Notices';
import Events, { EventDetail } from './Events';
import Tasks, { TaskDetail } from './Tasks';
import Team from './Team';
import Volunteers from './Volunteers';
import Website from './Website';
import { useHomeCounts } from '../../components/orgkit';

const OrgCtx = createContext(null);
export const useOrg = () => useContext(OrgCtx);

export default function OrgShell() {
  const { orgId } = useParams();
  const { user } = useAuth();
  const { T } = useLang();
  const toast = useToast();
  const loc = useLocation();
  const online = useOrgPresence(orgId, user.id);
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    const get = () => supabase.rpc('org_unread_total', { p_org: orgId }).then(({ data }) => setUnread(data || 0));
    get();
    const t = setInterval(get, 30_000);
    return () => clearInterval(t);
  }, [orgId, loc.pathname]);

  const counts = useHomeCounts(orgId, loc.pathname);

  const st = useAsync(async () => {
    const [{ data: org }, { data: me }] = await Promise.all([
      supabase.from('organizations').select('*').eq('id', orgId).maybeSingle(),
      supabase.from('organization_members').select('*').eq('org_id', orgId).eq('user_id', user.id).maybeSingle(),
    ]);
    return { org, me };
  }, [orgId, user.id]);

  if (st.loading && !st.data) return <Loading />;
  const { org, me } = st.data || {};

  if (!org || !me || me.status !== 'active') {
    return (
      <Empty title={me?.status === 'suspended' ? T('इस संस्था में आपकी सदस्यता निलंबित है', 'Your membership here is suspended') : T('आप इस संस्था के सक्रिय सदस्य नहीं हैं', 'You are not an active member of this organization')}
        action={<Link to="/"><Button variant="outline">{T('होम पर जाएँ', 'Go home')}</Button></Link>}>
        {T('अधिक जानकारी के लिए संस्था के एडमिन से संपर्क करें।', 'Contact the organization admin for details.')}
      </Empty>
    );
  }

  const isAdmin = me.role === 'owner' || me.role === 'admin';
  const can = (p) => me.role === 'owner' || (me.role === 'admin' && me.permissions.includes(p));
  const ctx = { org, me, isAdmin, isOwner: me.role === 'owner', can, reload: st.reload, online, counts };
  const base = `/org/${org.id}`;

  const ctx2 = counts;
  const tabs = [
    isAdmin && ['', T('डैशबोर्ड', 'Dashboard')],
    !isAdmin && ['', T('होम', 'Home')],
    ['chats', T('चैट', 'Chats'), unread],
    ['notices', T('सूचना', 'Notices'), (ctx2.notices_unread || 0) + (ctx2.surveys_open || 0) + (ctx2.feedback_open || 0)],
    ['events', T('बैठक-कार्यक्रम', 'Events'), ctx2.events_upcoming],
    ['tasks', T('कार्य', 'Tasks'), (ctx2.tasks_mine || 0) + (ctx2.tasks_to_review || 0)],
    ['team', T('टीम', 'Team')],
    ['volunteers', T('स्वयंसेवक', 'Volunteers'), ctx2.volunteers_pending],
    can('website') && ['website', T('वेबसाइट', 'Website')],
    can('members') && ['applications', T('आवेदन', 'Applications')],
    can('members') && ['members', T('सदस्य', 'Members')],
    can('members') && ['invitations', T('आमंत्रण', 'Invitations')],
    can('members') && ['cards', T('ID कार्ड', 'ID cards')],
    can('documents') && ['letters', T('पत्र', 'Letters')],
    can('settings') && ['settings', T('सेटिंग्स', 'Settings')],
    can('reports') && ['activity', T('गतिविधि', 'Activity')],
    isAdmin && ['me', T('मेरा कार्ड', 'My card')],
  ].filter(Boolean);

  const statusNote = {
    pending_review: T('आपकी संस्था NEXORA समीक्षा में है। स्वीकृति के बाद सदस्य जुड़ सकेंगे और ID कार्ड/पत्र जारी होंगे।', 'Your organization is under NEXORA review. Members can join and ID cards/letters can be issued after approval.'),
    more_info_required: T('NEXORA ने और जानकारी माँगी है। सेटिंग्स में जानकारी/दस्तावेज़ अपडेट करें।', 'NEXORA has asked for more information. Update details/documents in Settings.'),
    rejected: T('संस्था का आवेदन अस्वीकार हुआ है।', 'The organization application was rejected.'),
    suspended: T('संस्था निलंबित है। नए सदस्य, ID कार्ड और पत्र अभी नहीं बन सकते।', 'The organization is suspended. New members, ID cards and letters are paused.'),
  }[org.status];

  return (
    <OrgCtx.Provider value={ctx}>
      <div className="mb-4 flex items-center gap-3">
        <Avatar src={org.logo_url} name={org.name} size={56} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-extrabold leading-tight">{org.name}</h1>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm">
            <button className="font-semibold text-brand" onClick={async () => toast((await copyText(org.org_code)) ? T('Organization ID कॉपी हुई', 'Organization ID copied') : org.org_code)}>
              {org.org_code} ⧉
            </button>
            <StatusBadge map={ORG_STATUS} value={org.status} />
          </div>
        </div>
      </div>

      {isAdmin && statusNote && (
        <div className="mb-4"><Notice color={org.status === 'rejected' || org.status === 'suspended' ? 'red' : 'amber'} title={statusNote}>
          {org.review_note && <span><b>{T('NEXORA का संदेश', 'Message from NEXORA')}:</b> {org.review_note}</span>}
        </Notice></div>
      )}

      {tabs.length > 1 && (
        <nav className="scroll-x -mx-4 mb-5 flex gap-1 border-b border-line px-4">
          {tabs.map(([to, label, badge]) => (
            <NavLink key={to || 'index'} to={to ? `${base}/${to}` : base} end={!['chats', 'events', 'tasks'].includes(to)}
              className={({ isActive }) => cx('flex shrink-0 items-center gap-1.5 border-b-[3px] px-3 py-2.5 font-semibold', isActive ? 'border-brand text-brand' : 'border-transparent text-muted hover:text-ink')}>
              {label}
              {badge > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-emerald-600 px-1.5 text-xs font-bold text-white">{badge > 99 ? '99+' : badge}</span>}
            </NavLink>
          ))}
        </nav>
      )}

      <Routes>
        <Route index element={isAdmin ? <Dashboard /> : <MemberHome />} />
        <Route path="me" element={<MemberHome />} />
        <Route path="chats" element={<Chats />} />
        <Route path="chats/:convId" element={<><Chats /><ChatRoom /></>} />
        <Route path="notices" element={<Notices />} />
        <Route path="events" element={<Events />} />
        <Route path="events/:eventId" element={<EventDetail />} />
        <Route path="tasks" element={<Tasks />} />
        <Route path="tasks/:taskId" element={<TaskDetail />} />
        <Route path="team" element={<Team />} />
        <Route path="volunteers" element={<Volunteers />} />
        {can('website') && <Route path="website" element={<Website />} />}
        {can('members') && <Route path="applications" element={<Applications />} />}
        {can('members') && <Route path="members" element={<Members />} />}
        {can('members') && <Route path="invitations" element={<Invitations />} />}
        {can('members') && <Route path="cards" element={<Cards />} />}
        {can('documents') && <Route path="letters" element={<Letters />} />}
        {can('settings') && <Route path="settings" element={<Settings />} />}
        {can('reports') && <Route path="activity" element={<Activity />} />}
        <Route path="*" element={<Empty title={T('यह पेज आपके लिए उपलब्ध नहीं है', 'This page is not available to you')} />} />
      </Routes>
    </OrgCtx.Provider>
  );
}
