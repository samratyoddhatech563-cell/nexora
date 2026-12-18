import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import fs from 'fs';
import crypto from 'crypto';

const db = new PGlite({ extensions: { pgcrypto } });
const MIG = new URL('../migrations/', import.meta.url).pathname;

// ---- Supabase-like stubs ----
await db.exec(`
create schema extensions; create schema auth; create schema storage;
create role anon nologin; create role authenticated nologin;
grant usage on schema public, extensions, auth, storage to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create publication supabase_realtime;
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'),1)-1] $$;
grant execute on function storage.foldername(text) to anon, authenticated;
alter table storage.objects enable row level security;
grant all on storage.objects to authenticated;
`);
await db.exec(`create extension pgcrypto with schema extensions; grant execute on all functions in schema extensions to anon, authenticated;`);

for (const f of fs.readdirSync(MIG).sort()) {
  await db.exec(fs.readFileSync(MIG + f, 'utf8'));
  console.log('applied', f);
}


const U = {}; for (const k of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']) U[k] = crypto.randomUUID();
for (const [k, id] of Object.entries(U)) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`, [id, k.toLowerCase() + '@t.in', { full_name: 'User ' + k }]);
}
let pass = 0, fail = 0;
async function as(user, sql, params = []) {
  await db.exec('begin');
  try {
    if (user === 'anon') await db.exec(`set local role anon`);
    else if (user !== 'root') { await db.exec(`set local role authenticated`); await db.exec(`select set_config('request.jwt.claim.sub', '${U[user]}', true)`); }
    const r = await db.query(sql, params); await db.exec('commit'); return r.rows;
  } catch (e) { await db.exec('rollback'); throw e; }
}
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
async function err(p, re, m) { try { await p; ok(false, m + ' (no error)'); } catch (e) { ok(re.test(e.message), m + ' → ' + e.message); } }
const one = async (...a) => (await as(...a))[0];

// Org: A owner, E admin (notices, meetings, tasks, volunteers, website), B (UP/Lucknow), C (Bihar/Patna). D owns another org.
const org = await one('A', `select * from create_organization('{"name":"Phase3 Org","org_type":"NGO"}')`);
const org2 = await one('D', `select * from create_organization('{"name":"Solo","org_type":"Club"}')`);
await as('root', `update organizations set status='verified'`);
const area = { E: ['state', 'Uttar Pradesh', 'Lucknow'], B: ['district', 'Uttar Pradesh', 'Lucknow'], C: ['district', 'Bihar', 'Patna'] };
let n = 2;
for (const k of ['E', 'B', 'C']) {
  await as('root', `insert into organization_members (org_id, user_id, member_code, role, level, state, district) values ($1,$2,$3,'member',$4,$5,$6)`,
    [org.id, U[k], 'X-M' + n++, ...area[k]]);
}
const mem = async (k) => (await one('root', `select id from organization_members where org_id=$1 and user_id=$2`, [org.id, U[k]])).id;
const notifs = async (k, t) => (await one('root', `select count(*)::int c from notifications where user_id=$1 and title=$2`, [U[k], t])).c;

try {
console.log('— Roles, team structure, ownership');
await as('A', `select set_member_role($1,'admin',array['notices','meetings','tasks','volunteers','website','bogus'])`, [await mem('E')]);
ok((await one('root', `select permissions from organization_members where user_id=$1`, [U.E])).permissions.length === 5, 'new permissions accepted, unknown dropped');
await as('A', `select update_member($1,'{"level":"block","block":"Chinhat"}')`, [await mem('B')]);
ok((await one('root', `select level, block from organization_members where user_id=$1`, [U.B])).block === 'Chinhat', 'owner sets level and block');
await err(as('A', `select update_member($1,'{"level":"galaxy"}')`, [await mem('B')]), /BAD_LEVEL/, 'unknown level rejected');
ok((await as('B', `select * from org_team($1)`, [org.id])).length === 4, 'member sees team list');
ok((await as('D', `select * from org_team($1)`, [org.id])).length === 0, 'outsider sees no team');
ok(!('mobile' in (await as('B', `select * from org_team($1)`, [org.id]))[0]), 'team list has no phone numbers');

console.log('— Bulk invitations');
await err(as('E', `select * from bulk_create_invites($1,'[{"name":"X"}]','b',30)`, [org.id]), /FORBIDDEN/, 'admin without members permission cannot bulk invite');
const inv = await as('A', `select * from bulk_create_invites($1,$2,'batch1',30)`, [org.id, JSON.stringify([
  { name: 'Farhan', mobile: '+91 98765-43210', designation: 'जिला अध्यक्ष', level: 'district', state: 'Uttar Pradesh', district: 'Agra' },
  { name: 'Gita', mobile: '9000000001', designation: 'सचिव' },
  { name: '', mobile: '9' },
  { name: 'Hari', level: 'planet' }])]);
ok(inv.length === 3 && inv[0].mobile === '9876543210', 'rows created, blank names skipped, mobile normalised');
const info = await one('anon', `select invitation_info($1) j`, [inv[0].code]);
ok(info.j.valid && info.j.auto_approve && info.j.preset.designation === 'जिला अध्यक्ष' && !info.j.preset.mobile, 'invite info shows role, hides mobile');
await as('root', `update profiles set mobile='09876543210' where id=$1`, [U.F]);
const r1 = await one('F', `select submit_application(null,$1,null,null) j`, [inv[0].code]);
ok(r1.j.auto_approved === true, 'matching mobile joins automatically');
const fm = await one('root', `select * from organization_members where org_id=$1 and user_id=$2`, [org.id, U.F]);
ok(fm && fm.status === 'active' && fm.designation === 'जिला अध्यक्ष' && fm.district === 'Agra' && fm.level === 'district', 'member created with preset role and area');
await err(as('H', `select submit_application(null,$1,null,null)`, [inv[0].code]), /INVITE_USED_UP/, 'single-use link cannot be reused');
await as('root', `update profiles set mobile='9111111111' where id=$1`, [U.G]);
const r2 = await one('G', `select submit_application(null,$1,null,null) j`, [inv[1].code]);
ok(r2.j.auto_approved === false, 'different mobile → normal approval queue');
ok(await notifs('A', 'invite_joined') === 1, 'owner told when someone joins from the list');
ok((await one('root', `select level from organization_invitations where code=$1`.replace('level', "preset->>'level' as level"), [inv[2].code])).level === null, 'invalid level dropped from preset');

console.log('— Notices');
await err(as('B', `select save_notice($1,null,'{"title":"Hello"}')`, [org.id]), /FORBIDDEN/, 'member cannot post notice');
const nt = await one('E', `select * from save_notice($1,null,'{"title":"बिहार बैठक","body":"सभी आएं","category":"urgent","target_state":"Bihar"}')`, [org.id]);
ok((await as('C', `select * from notices`)).length === 1, 'targeted member sees notice');
ok((await as('B', `select * from notices`)).length === 0, 'member outside target does not');
ok((await as('A', `select * from notices`)).length === 1, 'owner sees all notices');
ok((await as('D', `select * from notices`)).length === 0, 'outsider sees none');
ok(await notifs('C', 'notice_urgent') === 1 && await notifs('B', 'notice_urgent') === 0, 'only targeted members notified');
ok((await one('C', `select org_home_counts($1) j`, [org.id])).j.notices_unread === 1, 'unread count before reading');
await as('C', `select mark_notice_read($1)`, [nt.id]);
await as('B', `select mark_notice_read($1)`, [nt.id]);
ok((await as('E', `select * from notice_reads`)).length === 1, 'manager sees who read (outsider read ignored)');
ok((await one('C', `select org_home_counts($1) j`, [org.id])).j.notices_unread === 0, 'unread count after reading');
await err(as('E', `select save_notice($1,null,$2)`, [org.id, JSON.stringify({ title: 'x2', attachments: [{ path: org2.id + '/a.pdf' }] })]), /check|valid_attachments/, 'attachment from another org rejected');
await as('E', `select delete_notice($1)`, [nt.id]);
ok((await as('A', `select * from notices`)).length === 0, 'notice deleted');

console.log('— Surveys');
const sv = await one('E', `select * from create_survey($1,$2)`, [org.id, JSON.stringify({ title: 'राय', questions: [
  { type: 'single', text: 'बैठक कब?', options: ['सुबह', 'शाम'] }, { type: 'multi', text: 'रुचि', options: ['शिक्षा', 'खेल', 'स्वास्थ्य'] },
  { type: 'rating', text: 'संतुष्टि' }, { type: 'text', text: 'सुझाव', required: false }] })]);
ok(sv.questions[0].id === 'q1' && sv.questions.length === 4, 'survey created with question ids');
await err(as('B', `select submit_survey($1,'{"q1":"दोपहर","q2":["खेल"],"q3":4}')`, [sv.id]), /BAD_ANSWER/, 'unknown option rejected');
await err(as('B', `select submit_survey($1,'{"q1":"सुबह","q3":4}')`, [sv.id]), /ANSWER_REQUIRED/, 'required answer enforced');
await as('B', `select submit_survey($1,'{"q1":"सुबह","q2":["खेल","शिक्षा"],"q3":4,"q4":"अच्छा है"}')`, [sv.id]);
await as('C', `select submit_survey($1,'{"q1":"शाम","q2":["खेल"],"q3":2}')`, [sv.id]);
await err(as('B', `select submit_survey($1,'{"q1":"सुबह","q2":["खेल"],"q3":4}')`, [sv.id]), /ALREADY_RESPONDED/, 'one response per person');
await err(as('D', `select submit_survey($1,'{"q1":"सुबह","q2":["खेल"],"q3":4}')`, [sv.id]), /FORBIDDEN/, 'outsider cannot respond');
await err(as('B', `select survey_results($1)`, [sv.id]), /FORBIDDEN/, 'member cannot see results');
ok((await as('B', `select * from survey_responses`)).length === 1, 'member sees only own response');
const res = (await one('E', `select survey_results($1) j`, [sv.id])).j;
ok(res.total === 2 && res.questions[1].counts['खेल'] === 2 && res.questions[2].average == 3, 'results counted and averaged');
ok(res.questions[3].answers[0].name === 'User B' && res.eligible === 5, 'named text answers when not anonymous');
const sv2 = await one('E', `select * from create_survey($1,'{"title":"गुप्त","anonymous":true,"questions":[{"type":"text","text":"शिकायत"}]}')`, [org.id]);
await as('C', `select submit_survey($1,'{"q1":"निजी बात"}')`, [sv2.id]);
const res2 = (await one('E', `select survey_results($1) j`, [sv2.id])).j;
ok(res2.questions[0].answers[0].name === null && res2.respondents.length === 0, 'anonymous survey hides names');
await as('E', `select close_survey($1)`, [sv2.id]);
await err(as('B', `select submit_survey($1,'{"q1":"x"}')`, [sv2.id]), /SURVEY_CLOSED/, 'closed survey takes no responses');

console.log('— Suggestions & complaints');
const fb = await one('B', `select * from submit_feedback($1,'{"kind":"complaint","subject":"पानी","body":"शिविर में पानी नहीं","anonymous":true}')`, [org.id]);
ok(fb.ticket_no.endsWith('-F00001'), 'ticket number given');
ok((await as('C', `select * from feedback`)).length === 0, 'others cannot read it');
const fbl = await as('E', `select * from org_feedback($1)`, [org.id]);
ok(fbl.length === 1 && fbl[0].user_name === null, 'manager sees complaint without the name');
ok((await as('C', `select * from org_feedback($1)`, [org.id])).length === 0, 'member cannot list all feedback');
await as('E', `select reply_feedback($1,'resolved','पानी की व्यवस्था हो गई')`, [fb.id]);
ok(await notifs('B', 'feedback_reply') === 1 && (await one('B', `select status from feedback`)).status === 'resolved', 'reply reaches the person');
await err(as('D', `select submit_feedback($1,'{"subject":"xx","body":"y"}')`, [org.id]), /FORBIDDEN/, 'outsider cannot send feedback');

console.log('— Meetings & events');
const soon = new Date(Date.now() + 3600e3 * 0.5).toISOString();
await err(as('B', `select save_event($1,null,$2)`, [org.id, JSON.stringify({ title: 'x', starts_at: soon })]), /FORBIDDEN/, 'member cannot create event');
const ev = await one('E', `select * from save_event($1,null,$2)`, [org.id, JSON.stringify({ title: 'मासिक बैठक', starts_at: soon, capacity: 2, venue: 'लखनऊ', show_on_website: true })]);
ok(await notifs('C', 'event_created') === 1, 'members notified about event');
await as('B', `select rsvp_event($1,'yes')`, [ev.id]);
await as('C', `select rsvp_event($1,'yes')`, [ev.id]);
await err(as('F', `select rsvp_event($1,'yes')`, [ev.id]), /EVENT_FULL/, 'capacity enforced');
await err(as('D', `select rsvp_event($1,'yes')`, [ev.id]), /FORBIDDEN/, 'outsider cannot reply');
await err(as('B', `select * from event_secrets`), /permission denied/, 'members cannot read check-in codes');
await err(as('B', `select event_checkin_code($1)`, [ev.id]), /FORBIDDEN/, 'member cannot get code');
const code = (await one('E', `select event_checkin_code($1) c`, [ev.id])).c;
await err(as('C', `select checkin_event($1,'WRONG')`, [ev.id]), /WRONG_CODE/, 'wrong code rejected');
await as('C', `select checkin_event($1,$2)`, [ev.id, code.toLowerCase()]);
ok((await one('C', `select attended from event_participants`)).attended === true, 'self check-in marks attendance');
ok((await as('B', `select * from event_participants`)).length === 1, 'member sees only own attendance');
await as('E', `select mark_attendance($1,$2,true)`, [ev.id, [U.B, U.D]]);
const sum = (await one('B', `select event_summary($1) j`, [ev.id])).j;
ok(sum.attended === 2 && sum.yes === 2 && sum.invited === 5, 'summary counts (outsider skipped)');
ok((await as('E', `select * from event_people($1)`, [ev.id])).length === 5, 'manager sees invite list');
await err(as('B', `select * from event_people($1)`, [ev.id]), /FORBIDDEN/, 'member cannot see invite list');
await as('E', `select save_minutes($1,'1. निर्णय: शिविर लगेगा')`, [ev.id]);
ok(await notifs('B', 'minutes_posted') === 1, 'attendees told minutes are up');
ok((await as('root', `select send_event_reminders() n`))[0].n === 1, 'reminders sent');
ok(await notifs('B', 'event_reminder_hour') === 1 && (await as('root', `select send_event_reminders() n`))[0].n === 0, 'reminder sent once');
await as('root', `insert into storage.objects (bucket_id, name, owner) values ('x','y',null)`);
await err(as('B', `insert into event_photos (event_id, org_id, path, uploaded_by) values ($1,$2,$3,$4)`, [ev.id, org.id, org.id + '/events/p.jpg', U.B]), /row-level security|permission/, 'member cannot add event photos');
await as('E', `insert into event_photos (event_id, org_id, path, uploaded_by) values ($1,$2,$3,$4)`, [ev.id, org.id, org.id + '/events/p.jpg', U.E]);
ok((await as('B', `select * from event_photos`)).length === 1 && (await as('D', `select * from event_photos`)).length === 0, 'photos visible to members only');
const ev2 = await one('E', `select * from save_event($1,null,$2)`, [org.id, JSON.stringify({ title: 'बिहार सभा', starts_at: soon, target_state: 'Bihar' })]);
ok((await as('B', `select * from events where id=$1`, [ev2.id])).length === 0 && (await as('C', `select * from events where id=$1`, [ev2.id])).length === 1, 'targeted event visible to its area');
await as('E', `select cancel_event($1,'बारिश')`, [ev2.id]);
await err(as('C', `select rsvp_event($1,'yes')`, [ev2.id]), /EVENT_CLOSED/, 'cancelled event takes no replies');

console.log('— Tasks');
await err(as('B', `select create_task($1,'{"title":"x"}',$2)`, [org.id, [U.C]]), /FORBIDDEN/, 'member cannot create task');
const tk = await one('E', `select * from create_task($1,'{"title":"सदस्यता अभियान","priority":"high"}',$2)`, [org.id, [U.B, U.C, U.D]]);
ok((await as('root', `select * from task_assignees where task_id=$1`, [tk.id])).length === 2, 'only active members assigned');
ok(await notifs('B', 'task_assigned') === 1, 'assignee notified');
ok((await as('B', `select * from tasks`)).length === 1 && (await as('F', `select * from tasks`)).length === 0, 'task visible to assignees only');
await as('B', `select start_task($1)`, [tk.id]);
await err(as('B', `select submit_task($1,null,'[]')`, [tk.id]), /EMPTY_SUBMISSION/, 'empty submission rejected');
await err(as('B', `select submit_task($1,'x',$2)`, [tk.id, JSON.stringify([{ path: 'other/x.pdf' }])]), /BAD_ATTACHMENT/, 'attachment must be in org folder');
const sid = (await one('B', `select submit_task($1,'50 सदस्य जोड़े',$2) s`, [tk.id, JSON.stringify([{ path: org.id + '/tasks/r.pdf', name: 'r.pdf' }])])).s;
ok(await notifs('E', 'task_submitted') === 1, 'task creator told about submission');
ok((await as('C', `select * from task_submissions`)).length === 0, 'co-assignee cannot see others\' reports');
ok((await one('E', `select org_home_counts($1) j`, [org.id])).j.tasks_to_review === 1, 'review count for manager');
await as('E', `select review_task_submission($1,'revision','फोटो भी लगाएं')`, [sid]);
ok((await one('B', `select status from task_assignees where user_id=$1`, [U.B])).status === 'revision', 'sent back for changes');
await err(as('E', `select review_task_submission($1,'approved','')`, [sid]), /ALREADY_DECIDED/, 'one decision per report');
const sid2 = (await one('B', `select submit_task($1,'फोटो जोड़ी',null) s`, [tk.id])).s;
await as('E', `select review_task_submission($1,'approved','शाबाश')`, [sid2]);
ok(await notifs('B', 'task_approved') === 1, 'approval notified');
await as('E', `select update_task($1,'{"status":"cancelled"}',null)`, [tk.id]);
ok(await notifs('C', 'task_cancelled') === 1 && await notifs('B', 'task_cancelled') === 0, 'cancel notifies unfinished assignees only');

console.log('— Volunteers');
await err(as('D', `select register_volunteer($1,'{}')`, [org.id]), /FORBIDDEN/, 'outsider cannot register');
const vol = await one('B', `select * from register_volunteer($1,'{"skills":["प्राथमिक चिकित्सा","ड्राइविंग"],"availability":"weekends","area_district":"Lucknow"}')`, [org.id]);
ok(vol.status === 'pending' && await notifs('E', 'volunteer_new') === 1, 'registration waits for approval');
await err(as('B', `select log_volunteer_hours($1,'{"hours":3,"activity":"शिविर"}')`, [org.id]), /NOT_ACTIVE_VOLUNTEER/, 'cannot log before approval');
await as('E', `select review_volunteer($1,'active',null)`, [vol.id]);
ok(await notifs('B', 'volunteer_active') === 1, 'volunteer told about approval');
const lg = await one('B', `select * from log_volunteer_hours($1,'{"hours":3.5,"activity":"रक्तदान शिविर"}')`, [org.id]);
ok(lg.status === 'pending', 'own hours wait for approval');
await err(as('B', `select log_volunteer_hours($1,$2)`, [org.id, JSON.stringify({ hours: 2, activity: 'future', work_date: '2099-01-01' })]), /BAD_DATE/, 'future date rejected');
await err(as('B', `select log_volunteer_hours($1,'{"hours":30,"activity":"too long"}')`, [org.id]), /check/, 'more than 24 hours rejected');
await as('E', `select review_volunteer_log($1,'approved',null)`, [lg.id]);
await as('E', `select log_volunteer_hours($1,$2)`, [org.id, JSON.stringify({ volunteer_id: vol.id, hours: 2, activity: 'सफाई', work_date: new Date(Date.now() - 864e5).toISOString().slice(0, 10) })]);
const vs = await one('E', `select * from volunteer_summary($1)`, [org.id]);
ok(Number(vs.hours) === 5.5 && Number(vs.days) === 2 && Number(vs.pending_logs) === 0, 'hours and days totalled');
ok((await as('C', `select * from volunteer_summary($1)`, [org.id])).length === 0 && (await as('C', `select * from volunteers`)).length === 0, 'others cannot see volunteer details');
ok((await as('B', `select * from volunteer_logs`)).length === 2, 'volunteer sees own logs');
await err(as('B', `select set_volunteer_policy($1,'x')`, [org.id]), /FORBIDDEN/, 'member cannot set volunteer policy');
await as('E', `select set_volunteer_policy($1,'सेवा निःशुल्क है')`, [org.id]);
ok((await one('root', `select volunteer_policy from organizations where id=$1`, [org.id])).volunteer_policy === 'सेवा निःशुल्क है', 'volunteer manager sets policy');

console.log('— Public website');
await err(as('B', `select save_site($1,'{"slug":"phase3"}')`, [org.id]), /FORBIDDEN/, 'member cannot edit website');
await err(as('E', `select save_site($1,'{"slug":"admin"}')`, [org.id]), /SLUG_TAKEN/, 'reserved address rejected');
await err(as('E', `select save_site($1,'{"slug":"A b"}')`, [org.id]), /SLUG_TAKEN/, 'bad address rejected');
await as('E', `select save_site($1,'{"slug":"phase3-org","tagline":"सेवा ही धर्म","enabled":false}')`, [org.id]);
await err(as('D', `select save_site($1,'{"slug":"phase3-org"}')`, [org2.id]), /SLUG_TAKEN/, 'address unique across organizations');
ok((await one('anon', `select public_site('phase3-org') j`)).j === null, 'disabled site is hidden');
await as('E', `select save_site($1,'{"slug":"phase3-org","tagline":"सेवा ही धर्म","enabled":true,"map_url":"https://maps.google.com/x"}')`, [org.id]);
await err(as('E', `select save_site($1,'{"slug":"phase3-org","map_url":"javascript:alert(1)"}')`, [org.id]), /check/, 'unsafe map link rejected');
await as('E', `select set_member_website($1,true,1)`, [await mem('B')]);
await as('E', `insert into site_posts (org_id, title, body, created_by) values ($1,'शिविर सफल','100 लोग आए',$2)`, [org.id, U.E]);
await err(as('B', `insert into site_posts (org_id, title, created_by) values ($1,'x',$2)`, [org.id, U.B]), /row-level security/, 'member cannot post on website');
await as('E', `insert into site_gallery (org_id, image_url, caption) values ($1,'https://x.supabase.co/a.jpg','शिविर')`, [org.id]);
const site = (await one('anon', `select public_site('PHASE3-ORG') j`)).j;
ok(site && site.org.name === 'Phase3 Org' && site.team.length === 1 && site.posts.length === 1 && site.gallery.length === 1, 'public site has org, team, news, gallery');
ok(site.events.length === 1 && site.events[0].title === 'मासिक बैठक', 'only website events shown');
ok(!JSON.stringify(site).includes('9876543210') && !('mobile' in site.team[0]), 'no member phone numbers on public site');
await err(as('anon', `select * from org_sites`), /permission denied/, 'anon cannot read site tables directly');
await as('root', `update organizations set status='suspended' where id=$1`, [org.id]);
ok((await one('anon', `select public_site('phase3-org') j`)).j === null, 'suspended organization site hidden');
await as('root', `update organizations set status='verified' where id=$1`, [org.id]);

console.log('— File storage');
const put = (k, b, name) => as(k, `insert into storage.objects (bucket_id, name, owner) values ($1,$2,$3)`, [b, name, U[k]]);
await put('B', 'org-media', org.id + '/tasks/b.pdf'); ok(true, 'member uploads to org-media');
await err(put('D', 'org-media', org.id + '/tasks/d.pdf'), /row-level security/, 'outsider cannot upload to org-media');
ok((await as('C', `select * from storage.objects where bucket_id='org-media'`)).length === 1, 'members can open org files');
ok((await as('D', `select * from storage.objects where bucket_id='org-media'`)).length === 0, 'outsider cannot open org files');
await put('E', 'public-assets', `o/${org.id}/site/hero.jpg`); ok(true, 'website editor uploads site picture');
await err(put('B', 'public-assets', `o/${org.id}/site/x.jpg`), /row-level security/, 'member cannot upload site picture');

console.log('— Platform settings & push');
ok((await one('anon', `select platform_info() j`)).j.operator_name === 'Samrat Yodha Foundation', 'anyone can read platform contact info');
await err(as('B', `select update_platform_settings('{"operator_name":"X"}')`), /FORBIDDEN/, 'normal user cannot change platform settings');
await as('root', `update profiles set is_super_admin=true where id=$1`, [U.H]);
await as('H', `select update_platform_settings('{"operator_name":"Samrat Yodha Foundation","grievance_email":"help@example.org"}')`);
ok((await one('anon', `select platform_info() j`)).j.grievance_email === 'help@example.org', 'super admin updates grievance contact');
await err(as('B', `select * from platform_settings`), /permission denied/, 'settings table not directly readable');
await as('B', `select register_push_token('tok_bbbbbbbbbbbbbbbbbbbbbbbbbbbb','android')`);
ok((await as('B', `select * from push_tokens`)).length === 1 && (await as('C', `select * from push_tokens`)).length === 0, 'push tokens private');

console.log('— Delete account');
await as('root', `insert into storage.objects (bucket_id, name, owner) values ('public-assets',$1,$2), ('chat-media','c1/v.ogg',$2), ('org-media',$3,$2)`,
  ['u/' + U.A + '/p.jpg', U.A, org.id + '/events/keep.jpg']);
ok((await as('A', `select * from my_media_paths()`)).length === 2, 'own personal files listed, org files kept');
ok((await as('A', `select * from my_deletion_blockers()`)).length === 1, 'owned org with members blocks deletion');
await err(as('A', `select delete_my_account('test')`), /TRANSFER_OWNERSHIP_FIRST/, 'must hand over organization first');
await err(as('E', `select transfer_ownership($1)`, [await mem('B')]), /ONLY_OWNER/, 'only owner can hand over');
await as('A', `select transfer_ownership($1)`, [await mem('E')]);
const roles = await as('root', `select user_id, role, array_length(permissions,1) p from organization_members where org_id=$1 and role<>'member'`, [org.id]);
ok(roles.find(r => r.user_id === U.E).role === 'owner' && roles.find(r => r.user_id === U.A).p === 11, 'E is owner, A admin with all permissions');
const dm = (await one('A', `select open_direct($1,$2) c`, [org.id, U.B])).c;
await as('A', `select send_message($1,'text','अलविदा')`, [dm]);
await as('A', `select delete_my_account('no longer needed')`);
ok((await as('root', `select * from auth.users where id=$1`, [U.A])).length === 0 && (await as('root', `select * from profiles where id=$1`, [U.A])).length === 0, 'account and profile removed');
ok((await one('root', `select created_by from organizations where id=$1`, [org.id])).created_by === null, 'organization stays, creator link cleared');
const msg = await one('B', `select body, deleted_at, sender_id from messages where conversation_id=$1`, [dm]);
ok(msg.body === null && msg.deleted_at && msg.sender_id === null, 'their messages blanked for others');
ok((await one('root', `select reason from account_deletions`)).reason === 'no longer needed', 'only reason kept');
await as('D', `select delete_my_account(null)`);
ok((await as('root', `select * from organizations where id=$1`, [org2.id])).length === 0, 'solo organization removed with its owner');
ok((await as('root', `select count(*)::int c from audit_logs where org_id=$1 and actor_id is null`, [org.id]))[0].c > 0, 'audit trail kept without the person');

} catch (e) { fail++; console.log('  ✗ CRASH', e.message, e.stack?.split('\n')[1]); }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
