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

const U = { A: crypto.randomUUID(), B: crypto.randomUUID(), C: crypto.randomUUID(), D: crypto.randomUUID() };
for (const [k, id] of Object.entries(U)) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`,
    [id, k.toLowerCase() + '@test.in', { full_name: 'User ' + k, mobile: '98765' + k }]);
}
const CLAIM = 'TESTCLAIMCODE123';
await db.query(`insert into public.super_admin_claims (code_hash) values ($1)`,
  [crypto.createHash('sha256').update(CLAIM).digest('hex')]);

let pass = 0, fail = 0;
async function as(user, sql, params = []) {
  await db.exec('begin');
  try {
    if (user === 'anon') await db.exec(`set local role anon`);
    else { await db.exec(`set local role authenticated`); await db.exec(`select set_config('request.jwt.claim.sub', '${U[user]}', true)`); }
    const r = await db.query(sql, params);
    await db.exec('commit');
    return r.rows;
  } catch (e) { await db.exec('rollback'); throw e; }
}
function ok(cond, msg) { if (cond) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } }
async function expectErr(p, re, msg) {
  try { await p; ok(false, msg + ' (no error)'); } catch (e) { ok(re.test(e.message), msg + ' → ' + e.message); }
}

console.log('\n— Organization creation');
const [org] = await as('A', `select * from create_organization($1)`, [{ name: 'Test Foundation', org_type: 'NGO', state: 'Uttar Pradesh', district: 'Lucknow' }]);
ok(/^NEX-\d{4}-000001$/.test(org.org_code), 'org code ' + org.org_code);
ok(org.status === 'pending_review', 'status pending_review');
const ownerRows = await as('A', `select * from organization_members where org_id=$1`, [org.id]);
ok(ownerRows.length === 1 && ownerRows[0].role === 'owner' && ownerRows[0].member_code.endsWith('-M0001'), 'owner membership ' + ownerRows[0]?.member_code);
const [org2] = await as('D', `select * from create_organization($1)`, [{ name: 'Other Org', org_type: 'Club' }]);
ok(org2.org_code.endsWith('000002'), 'second org code ' + org2.org_code);

console.log('\n— Joining before approval');
const pub = await as('B', `select org_public_info($1) j`, [org.org_code.toLowerCase()]);
ok(pub[0].j.accepting === false, 'not accepting while pending');
await expectErr(as('B', `select submit_application($1,null,'hi','{}')`, [org.org_code]), /ORG_NOT_ACCEPTING/, 'apply blocked while pending');

console.log('\n— Super admin');
await expectErr(as('A', `select review_organization($1,'verified','x')`, [org.id]), /FORBIDDEN/, 'non-super cannot review');
await expectErr(as('D', `select claim_super_admin('WRONG')`), /INVALID_CODE/, 'wrong claim code rejected');
ok((await as('C', `select claim_super_admin($1) r`, [CLAIM]))[0].r === true, 'C claims super admin');
await expectErr(as('D', `select claim_super_admin($1)`, [CLAIM]), /INVALID_CODE/, 'claim code is single-use');
await as('C', `select review_organization($1,'verified','Documents checked')`, [org.id]);
const st = await as('C', `select super_stats() s`);
ok(st[0].s.organizations === 2, 'super stats orgs=2');
ok((await as('C', `select * from organizations`)).length === 2, 'super admin sees all orgs');

console.log('\n— Org settings & invitations');
await as('A', `update organizations set signatory_name='Ram Kumar', signatory_designation='President', name='Test Foundation India' where id=$1`, [org.id]);
await expectErr(as('A', `update organizations set status='verified' where id=$1`, [org.id]), /permission denied/, 'owner cannot set status');
await expectErr(as('A', `update organizations set org_code='X' where id=$1`, [org.id]), /permission denied/, 'org code is permanent');
const [inv] = await as('A', `insert into organization_invitations (org_id, label, max_uses) values ($1,'Lucknow',5) returning *`, [org.id]);
ok(/^[0-9A-F]{10}$/.test(inv.code), 'invite code ' + inv.code);
await expectErr(as('D', `insert into organization_invitations (org_id) values ($1)`, [org.id]), /row-level security/, 'outsider cannot create invite');
ok((await as('D', `select * from organization_invitations`)).length === 0, 'outsider sees no invites');
const ii = await as('anon', `select invitation_info($1) j`, [inv.code]);
ok(ii[0].j.valid === true && ii[0].j.org.name === 'Test Foundation India', 'anon invitation_info valid');

console.log('\n— Application');
await as('B', `update profiles set state='Uttar Pradesh', district='Kanpur', education='BA' where id=auth.uid()`);
await expectErr(as('B', `update profiles set is_super_admin=true where id=auth.uid()`), /permission denied/, 'user cannot make self super admin');
const [app] = await as('B', `select submit_application(null,$1,'I want to join',$2) j`, [inv.code, { reason: 'social work' }]);
ok(app.j.application_no.endsWith('-A00001'), 'application no ' + app.j.application_no);
await expectErr(as('B', `select submit_application($1,null,'again','{}')`, [org.org_code]), /ALREADY_APPLIED/, 'duplicate application blocked');
const myapps = await as('B', `select * from my_applications()`);
ok(myapps.length === 1 && myapps[0].org_name === 'Test Foundation India', 'my_applications shows org');
ok((await as('B', `select * from organizations where id=$1`, [org.id])).length === 0, 'applicant cannot read full org row');
ok((await as('D', `select * from membership_applications`)).length === 0, 'outsider sees no applications');
await expectErr(as('D', `select review_application($1,'approved','')`, [app.j.id]), /FORBIDDEN/, 'outsider cannot review');
const adminApps = await as('A', `select * from membership_applications where org_id=$1`, [org.id]);
ok(adminApps.length === 1 && adminApps[0].details.district === 'Kanpur', 'admin sees application with profile snapshot');
ok((await as('A', `select * from profiles where id=$1`, [U.B])).length === 1, 'admin can view applicant profile');
ok((await as('D', `select * from profiles where id=$1`, [U.B])).length === 0, 'outsider cannot view profile');
const notesA = await as('A', `select * from notifications`);
ok(notesA.some(n => n.title === 'new_application'), 'owner notified of application');

await as('A', `select review_application($1,'more_info_required','Send your photo')`, [app.j.id]);
await as('B', `select respond_application($1,'Photo added')`, [app.j.id]);
await as('A', `select review_application($1,'approved','Welcome','District President','Youth Wing')`, [app.j.id]);
await expectErr(as('A', `select review_application($1,'approved','')`, [app.j.id]), /ALREADY_DECIDED/, 'cannot decide twice');
const bm = await as('B', `select * from organization_members where user_id=auth.uid()`);
ok(bm.length === 1 && bm[0].designation === 'District President' && bm[0].member_code.endsWith('-M0002'), 'B is member ' + bm[0]?.member_code);
ok((await as('B', `select * from organizations where id=$1`, [org.id])).length === 1, 'member can read org');
ok((await as('B', `select * from organization_members where org_id=$1`, [org.id])).length === 1, 'plain member sees only own membership');
await expectErr(as('B', `update organization_members set designation='President' where user_id=auth.uid()`), /permission denied/, 'member cannot change own designation');

console.log('\n— ID card & letter');
const [card] = await as('A', `select * from issue_id_card($1,'member','2027-12-31')`, [bm[0].id]);
ok(card.card_no.endsWith('-C00001') && /^[0-9A-F]{12}$/.test(card.verify_code), 'card ' + card.card_no);
ok(card.snapshot.designation === 'District President', 'card snapshot has designation');
const [doc] = await as('A', `select * from issue_document($1,'appointment','नियुक्ति पत्र','आपको जिला अध्यक्ष नियुक्त किया जाता है।','2026-12-02')`, [bm[0].id]);
ok(/\/2026\/0001$/.test(doc.doc_no) && doc.signatory_name === 'Ram Kumar', 'doc ' + doc.doc_no);
ok((await as('B', `select * from id_cards`)).length === 1, 'member sees own card');
ok((await as('B', `select * from documents`)).length === 1, 'member sees own letter');
ok((await as('D', `select * from id_cards`)).length === 0, 'outsider sees no cards');
const v1 = await as('anon', `select verify_record($1) j`, [card.verify_code.toLowerCase()]);
ok(v1[0].j.state === 'valid' && v1[0].j.holder.full_name === 'User B' && !('mobile' in v1[0].j.holder), 'anon verifies card, mobile hidden');
const v2 = await as('anon', `select verify_record($1) j`, [doc.verify_code]);
ok(v2[0].j.kind === 'document' && v2[0].j.state === 'valid', 'anon verifies letter');
ok((await as('anon', `select verify_record('NOPE') j`))[0].j.state === 'not_found', 'unknown code not found');
await expectErr(as('anon', `select * from id_cards`), /permission denied/, 'anon cannot read tables');

const [card2] = await as('A', `select * from issue_id_card($1,'member',null)`, [bm[0].id]);
const v3 = await as('anon', `select verify_record($1) j`, [card.verify_code]);
ok(v3[0].j.state === 'revoked', 'old card replaced → revoked');

console.log('\n— Admin roles & permissions');
await expectErr(as('B', `select set_member_role($1,'admin','{members}')`, [bm[0].id]), /ONLY_OWNER/, 'member cannot promote self');
await as('A', `select set_member_role($1,'admin',$2)`, [bm[0].id, ['documents', 'bogus']]);
const bm2 = await as('B', `select * from organization_members where user_id=auth.uid()`);
ok(bm2[0].role === 'admin' && JSON.stringify(bm2[0].permissions) === '["documents"]', 'B admin with documents only');
const [doc2] = await as('B', `select * from issue_document($1,'designation','पद पत्र','Body','2026-12-02')`, [bm[0].id]);
ok(!!doc2.doc_no, 'admin with documents perm can issue letter');
await expectErr(as('B', `select issue_id_card($1,'member',null)`, [bm[0].id]), /FORBIDDEN/, 'admin without members perm cannot issue card');
await expectErr(as('B', `select update_member($1,'{"designation":"x"}')`, [ownerRows[0].id]), /FORBIDDEN/, 'admin cannot edit owner');
ok((await as('B', `select * from audit_logs`)).length === 0, 'no reports perm → no audit log');
ok((await as('A', `select * from audit_logs where action='org.renamed'`)).length === 1, 'rename was audited');

console.log('\n— Suspend & revoke');
await as('A', `select update_member($1,'{"status":"suspended"}')`, [bm[0].id]);
const bm3 = await as('B', `select * from organization_members where user_id=auth.uid()`);
ok(bm3[0].status === 'suspended' && bm3[0].role === 'member' && bm3[0].permissions.length === 0, 'suspended member loses admin rights');
await expectErr(as('B', `select issue_document($1,'x','t','b',null)`, [bm[0].id]), /FORBIDDEN/, 'suspended cannot issue');
ok((await as('anon', `select verify_record($1) j`, [card2.verify_code]))[0].j.state === 'member_inactive', 'suspended member card → member_inactive');
ok((await as('B', `select * from organizations where id=$1`, [org.id])).length === 0, 'suspended member cannot read org');
await expectErr(as('A', `select update_member($1,'{"status":"removed"}')`, [ownerRows[0].id]), /CANNOT_CHANGE_OWNER_STATUS/, 'owner cannot be removed');
await as('A', `select revoke_document($1,'Mistake')`, [doc.id]);
ok((await as('anon', `select verify_record($1) j`, [doc.verify_code]))[0].j.state === 'revoked', 'revoked letter shows revoked');

console.log('\n— Storage policies');
await as('A', `insert into storage.objects (bucket_id, name) values ('public-assets', $1)`, ['o/' + org.id + '/logo.png']);
await expectErr(as('D', `insert into storage.objects (bucket_id, name) values ('public-assets', $1)`, ['o/' + org.id + '/x.png']), /row-level security/, 'outsider cannot upload org asset');
await as('B', `insert into storage.objects (bucket_id, name) values ('public-assets', $1)`, ['u/' + U.B + '/photo.jpg']);
await expectErr(as('B', `insert into storage.objects (bucket_id, name) values ('public-assets', $1)`, ['u/' + U.A + '/photo.jpg']), /row-level security/, 'cannot upload into another user folder');
await expectErr(as('B', `insert into storage.objects (bucket_id, name) values ('org-docs', 'not-a-uuid/x.pdf')`), /row-level security/, 'bad org folder rejected');
await as('A', `insert into storage.objects (bucket_id, name) values ('org-docs', $1)`, [org.id + '/reg.pdf']);
ok((await as('C', `select * from storage.objects where bucket_id='org-docs'`)).length === 1, 'super admin can read org docs');
ok((await as('D', `select * from storage.objects where bucket_id='org-docs'`)).length === 0, 'outsider cannot read org docs');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
