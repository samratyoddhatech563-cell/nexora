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


const ids = {}; for (const k of ['A', 'B', 'C', 'D', 'E']) ids[k] = crypto.randomUUID();
const U = ids;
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

// Org with A owner, E admin (groups+chat), B and C members. D belongs to another org.
const [org] = await as('A', `select * from create_organization('{"name":"Chat Org","org_type":"NGO"}')`);
const [org2] = await as('D', `select * from create_organization('{"name":"Other","org_type":"Club"}')`);
await as('root', `update organizations set status='verified'`);
let n = 2;
for (const k of ['E', 'B', 'C']) {
  await as('root', `insert into organization_members (org_id, user_id, member_code, role, permissions) values ($1,$2,$3,$4,$5)`,
    [org.id, U[k], 'X-M' + n++, k === 'E' ? 'admin' : 'member', k === 'E' ? ['groups', 'chat'] : []]);
}

try {
console.log('— Directory & direct chat');
ok((await as('B', `select * from org_directory($1)`, [org.id])).length === 4, 'member sees org directory');
ok((await as('D', `select * from org_directory($1)`, [org.id])).length === 0, 'outsider sees no directory');
const [{ open_direct: dm }] = await as('B', `select open_direct($1,$2)`, [org.id, U.C]);
const [{ open_direct: dm2 }] = await as('C', `select open_direct($1,$2)`, [org.id, U.B]);
ok(dm === dm2, 'same direct chat reused from both sides');
await err(as('D', `select open_direct($1,$2)`, [org.id, U.B]), /FORBIDDEN/, 'outsider cannot open chat in org');
await err(as('B', `select open_direct($1,$2)`, [org.id, U.D]), /MEMBER_NOT_ACTIVE/, 'cannot chat with non-member');
const [m1] = await as('B', `select * from send_message($1,'text','नमस्ते C')`, [dm]);
ok(m1.body === 'नमस्ते C', 'B sends message');
ok((await as('C', `select * from messages where conversation_id=$1`, [dm])).length === 1, 'C reads it');
ok((await as('A', `select * from messages where conversation_id=$1`, [dm])).length === 0, 'org owner cannot read private chat');
ok((await as('E', `select * from messages where conversation_id=$1`, [dm])).length === 0, 'chat moderator cannot read private chat');
await as('root', `update profiles set is_super_admin=true where id=$1`, [U.D]);
ok((await as('D', `select * from messages`)).length === 0, 'super admin cannot read chats');
await err(as('B', `insert into messages (conversation_id, sender_id, body) values ($1,$2,'x')`, [dm, U.B]), /permission denied/, 'no direct message insert');
let lc = await as('C', `select * from my_conversations($1)`, [org.id]);
ok(lc.length === 1 && lc[0].unread === 1 && lc[0].name === 'User B', 'C chat list: 1 unread from User B');
ok((await as('C', `select org_unread_total($1) n`, [org.id]))[0].n === 1, 'unread total 1');
await as('C', `select mark_read($1)`, [dm]);
ok((await as('C', `select * from my_conversations($1)`, [org.id]))[0].unread === 0, 'read → 0 unread');
ok((await as('B', `select * from conversation_members where conversation_id=$1 and user_id=$2`, [dm, U.C]))[0].last_read_at >= m1.created_at, 'B can see C read receipt');

console.log('— Block, edit, delete, react, hide');
await as('C', `insert into user_blocks (blocker_id, blocked_id) values ($1,$2)`, [U.C, U.B]);
await err(as('B', `select send_message($1,'text','hi')`, [dm]), /BLOCKED/, 'blocked user cannot message');
await as('C', `delete from user_blocks where blocker_id=$1`, [U.C]);
await as('B', `select edit_message($1,'नमस्ते C!')`, [m1.id]);
ok((await as('C', `select body, edited_at from messages where id=$1`, [m1.id]))[0].edited_at, 'own message edited');
await err(as('C', `select edit_message($1,'hack')`, [m1.id]), /NOT_ALLOWED/, 'cannot edit others');
await as('C', `select toggle_reaction($1,'👍')`, [m1.id]);
ok((await as('B', `select * from message_reactions where message_id=$1`, [m1.id])).length === 1, 'reaction visible');
ok((await as('A', `select * from message_reactions`)).length === 0, 'reaction hidden from non-members');
await err(as('C', `select delete_message_for_all($1)`, [m1.id]), /NOT_ALLOWED/, 'cannot delete others in direct chat');
const [m2] = await as('B', `select * from send_message($1,'text','oops')`, [dm]);
await as('B', `select delete_message_for_all($1)`, [m2.id]);
ok((await as('C', `select body, deleted_at from messages where id=$1`, [m2.id]))[0].body === null, 'deleted for everyone');
await as('C', `insert into message_hidden (message_id, user_id) values ($1,$2)`, [m1.id, U.C]);
ok((await as('C', `select * from messages where id=$1`, [m1.id])).length === 0, 'delete for me hides only for C');
ok((await as('B', `select * from messages where id=$1`, [m1.id])).length === 1, 'B still sees it');

console.log('— Official groups');
await err(as('B', `select create_group($1,'official_group','State',null,null,$2)`, [org.id, [U.C]]), /FORBIDDEN/, 'member cannot create official group');
const [{ create_group: og }] = await as('E', `select create_group($1,'official_group','Uttar Pradesh',null,null,$2,true)`, [org.id, [U.B, U.C]]);
ok((await as('B', `select * from conversation_members where conversation_id=$1 and user_id=$2`, [og, U.B]))[0].status === 'active', 'members added directly');
await err(as('B', `select send_message($1,'text','hi')`, [og]), /ADMINS_ONLY/, 'admin-only group blocks members');
await as('E', `select send_message($1,'text','सूचना')`, [og]);
ok((await as('C', `select * from messages where conversation_id=$1 and kind='text'`, [og])).length === 1, 'members read announcement');
await err(as('B', `select add_group_members($1,$2)`, [og, [U.A]]), /FORBIDDEN/, 'group member cannot add to official group');
await err(as('B', `select leave_group($1)`, [og]), /NOT_ALLOWED/, 'cannot leave official group');
await as('E', `select update_group($1,'{"admin_only":false}')`, [og]);
const [poll] = await as('B', `select * from send_message($1,'poll',null,null,null,'{"question":"बैठक कब?","options":["सोम","मंगल"]}')`, [og]);
await as('C', `select vote_poll($1,'{1}')`, [poll.id]);
await err(as('C', `select vote_poll($1,'{0,1}')`, [poll.id]), /BAD_POLL/, 'single-choice poll enforced');
ok((await as('B', `select * from poll_votes where message_id=$1`, [poll.id])).length === 1, 'vote recorded');
await as('E', `select delete_message_for_all($1)`, [poll.id]);
ok((await as('B', `select deleted_at from messages where id=$1`, [poll.id]))[0].deleted_at, 'group manager removes any message');
ok((await as('E', `select * from official_groups($1)`, [org.id])).length === 1, 'manager lists official groups');
await as('E', `select remove_group_member($1,$2)`, [og, U.C]);
ok((await as('C', `select * from messages where conversation_id=$1`, [og])).length === 0, 'removed member loses access');

console.log('— Private groups & invitations');
const [{ create_group: pg }] = await as('B', `select create_group($1,'private_group','Study',null,null,$2)`, [org.id, [U.C]]);
ok((await as('C', `select * from conversation_members where conversation_id=$1 and user_id=$2`, [pg, U.C]))[0].status === 'invited', 'C invited, not added');
ok((await as('C', `select * from conversations where id=$1`, [pg])).length === 1, 'invitee sees group name');
await as('B', `select send_message($1,'text','before you joined')`, [pg]);
ok((await as('C', `select * from messages where conversation_id=$1`, [pg])).length === 0, 'invitee cannot read messages');
lc = await as('C', `select * from my_conversations($1)`, [org.id]);
ok(lc.some((x) => x.id === pg && x.my_status === 'invited'), 'invite shows in chat list');
await new Promise((r) => setTimeout(r, 15));
await as('C', `select respond_group_invite($1,true)`, [pg]);
const seen = await as('C', `select body from messages where conversation_id=$1`, [pg]);
ok(!seen.some((x) => x.body === 'before you joined'), 'no history from before joining');
await err(as('C', `select add_group_members($1,$2)`, [pg, [U.A]]), /FORBIDDEN/, 'non-admin cannot invite');
await as('B', `select set_group_admin($1,$2,true)`, [pg, U.C]);
ok((await as('C', `select add_group_members($1,$2) n`, [pg, [U.A]]))[0].n === 1, 'new group admin can invite');
ok((await as('C', `select add_group_members($1,$2) n`, [pg, [U.D]]))[0].n === 0, 'outsider from another org never added');
await as('C', `select leave_group($1)`, [pg]);
ok((await as('C', `select * from messages where conversation_id=$1`, [pg])).length === 0, 'left member loses access');

console.log('— Media storage, reports, suspension');
await as('B', `insert into storage.objects (bucket_id, name) values ('chat-media', $1)`, [dm + '/a.jpg']);
await err(as('D', `insert into storage.objects (bucket_id, name) values ('chat-media', $1)`, [dm + '/b.jpg']), /row-level security/, 'outsider cannot upload');
ok((await as('C', `select * from storage.objects where bucket_id='chat-media'`)).length === 1, 'member can read media');
ok((await as('A', `select * from storage.objects where bucket_id='chat-media'`)).length === 0, 'org owner cannot read private media');
await err(as('B', `select send_message($1,'image',null,'{"path":"other/x.jpg"}')`, [dm]), /BAD_ATTACHMENT/, 'attachment must be in this chat folder');
const [m3] = await as('B', `select * from send_message($1,'text','abusive text')`, [dm]);
await as('C', `select report_message($1,'abuse')`, [m3.id]);
ok((await as('E', `select * from message_reports`)).length === 1, 'chat moderator sees report');
ok((await as('B', `select * from message_reports`)).length === 0, 'reported user does not see report');
await as('root', `update organization_members set status='suspended' where user_id=$1`, [U.B]);
ok((await as('B', `select * from messages`)).length === 0, 'suspended org member loses chat access');
await err(as('B', `select send_message($1,'text','x')`, [dm]), /FORBIDDEN/, 'suspended member cannot send');

} catch (e) { fail++; console.log('  ✗ CRASH', e.message); }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
