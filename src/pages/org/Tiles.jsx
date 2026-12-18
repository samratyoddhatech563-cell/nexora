// Quick links to every part of the organization, with counts of what needs attention.
import { Link } from 'react-router-dom';
import { useLang } from '../../lib/i18n';
import { useOrg } from './OrgShell';

export default function Tiles() {
  const { org, can, counts: c = {} } = useOrg();
  const { T } = useLang();
  const b = `/org/${org.id}`;
  const tiles = [
    ['📢', T('सूचना पटल', 'Notice board'), `${b}/notices`, c.notices_unread],
    ['📊', T('सर्वे / राय', 'Surveys'), `${b}/notices?tab=surveys`, c.surveys_open],
    ['💬', T('सुझाव / शिकायत', 'Suggestions'), `${b}/notices?tab=feedback`, can('notices') ? c.feedback_open : 0],
    ['📅', T('बैठक-कार्यक्रम', 'Meetings & events'), `${b}/events`, c.events_upcoming],
    ['✅', T('कार्य', 'Tasks'), `${b}/tasks`, (c.tasks_mine || 0) + (c.tasks_to_review || 0)],
    ['🧭', T('टीम ढाँचा', 'Team structure'), `${b}/team`, 0],
    ['🙌', T('स्वयंसेवक', 'Volunteers'), `${b}/volunteers`, c.volunteers_pending],
    ['🗨️', T('चैट / ग्रुप', 'Chats / groups'), `${b}/chats`, 0],
    can('website') && ['🌐', T('संस्था की वेबसाइट', 'Website'), `${b}/website`, 0],
    can('members') && ['📄', T('Excel से सदस्य', 'Members from Excel'), `${b}/invitations`, 0],
  ].filter(Boolean);
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
      {tiles.map(([icon, label, to, n]) => (
        <Link key={label} to={to} className="relative grid place-items-center gap-1 rounded-2xl border border-line bg-white px-1 py-3 text-center shadow-sm transition hover:shadow">
          <span className="text-2xl leading-none">{icon}</span>
          <span className="text-[13px] font-semibold leading-tight">{label}</span>
          {n > 0 && <span className="absolute right-1.5 top-1.5 grid min-w-5 place-items-center rounded-full bg-emerald-600 px-1.5 text-xs font-bold text-white">{n > 99 ? '99+' : n}</span>}
        </Link>
      ))}
    </div>
  );
}
