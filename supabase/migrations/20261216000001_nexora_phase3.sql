-- =====================================================================
-- NEXORA · Phase 3
--   Notices, surveys, suggestions/complaints, meetings & events, tasks,
--   volunteers, each organization's public website, team structure,
--   bulk invitations, ownership transfer, account deletion,
--   platform settings and a push-token registry.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Let accounts be deleted: records that only mention a person
--    (created_by, reviewed_by, issued_by ...) keep the record, lose the link.
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select c.conname, c.conrelid::regclass::text as tbl, a.attname as col
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'a'
      and c.connamespace = 'public'::regnamespace
  loop
    execute format('alter table %s alter column %I drop not null', r.tbl, r.col);
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
    execute format('alter table %s add constraint %I foreign key (%I) references public.profiles(id) on delete set null',
                   r.tbl, r.conname, r.col);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 2. New columns on existing tables
-- ---------------------------------------------------------------------
alter table public.organization_members
  add column level text check (level is null or level in ('national','state','district','block','local')),
  add column block text,
  add column show_on_website boolean not null default false,
  add column website_order int not null default 100;

alter table public.organizations
  add column volunteer_policy text check (volunteer_policy is null or length(volunteer_policy) <= 5000),
  add column feedback_seq int not null default 0;

alter table public.organization_invitations
  add column auto_approve boolean not null default false,
  add column preset jsonb not null default '{}'::jsonb,
  add column batch text;

-- Attachments are stored as [{path, name, mime, size}] with paths inside the organization's folder.
create or replace function public.valid_attachments(p_org uuid, j jsonb) returns boolean
language sql immutable set search_path = public as $$
  select j is null or (jsonb_typeof(j) = 'array' and jsonb_array_length(j) <= 10 and not exists (
    select 1 from jsonb_array_elements(j) e
    where jsonb_typeof(e) <> 'object'
       or coalesce(e->>'path', '') not like p_org::text || '/%'
       or (e->>'path') like '%..%'));
$$;

-- Is this user an active member inside the given target (level/state/district)? Null target = everyone.
create or replace function public.member_in_scope(p_org uuid, p_user uuid, p_level text, p_state text, p_district text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.organization_members m
                 where m.org_id = p_org and m.user_id = p_user and m.status = 'active'
                   and (p_level is null or m.level = p_level)
                   and (p_state is null or lower(trim(m.state)) = lower(trim(p_state)))
                   and (p_district is null or lower(trim(m.district)) = lower(trim(p_district))));
$$;

create or replace function public.notify_scope(p_org uuid, p_level text, p_state text, p_district text,
                                               p_title text, p_body text, p_link text, p_skip uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, org_id, title, body, link)
  select m.user_id, p_org, p_title, p_body, p_link
  from public.organization_members m
  where m.org_id = p_org and m.status = 'active'
    and m.user_id is distinct from p_skip
    and (p_level is null or m.level = p_level)
    and (p_state is null or lower(trim(m.state)) = lower(trim(p_state)))
    and (p_district is null or lower(trim(m.district)) = lower(trim(p_district)));
$$;

-- ---------------------------------------------------------------------
-- 3. Members: team structure, roles, ownership
-- ---------------------------------------------------------------------
create or replace function public.update_member(p_member uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare m public.organization_members; caller_role public.member_role;
begin
  select * into m from public.organization_members where id = p_member for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.has_org_perm(m.org_id, 'members') then raise exception 'FORBIDDEN'; end if;
  select role into caller_role from public.organization_members where org_id = m.org_id and user_id = auth.uid();
  if m.role = 'owner' and caller_role <> 'owner' then raise exception 'FORBIDDEN'; end if;
  if m.role = 'owner' and p ? 'status' and p->>'status' <> 'active' then raise exception 'CANNOT_CHANGE_OWNER_STATUS'; end if;
  if m.role = 'admin' and caller_role <> 'owner' and p ? 'status' then raise exception 'ONLY_OWNER_CAN_CHANGE_ADMIN'; end if;
  if p ? 'level' and nullif(p->>'level', '') is not null
     and p->>'level' not in ('national','state','district','block','local') then
    raise exception 'BAD_LEVEL';
  end if;

  update public.organization_members set
    designation = case when p ? 'designation' then nullif(trim(p->>'designation'), '') else designation end,
    department  = case when p ? 'department'  then nullif(trim(p->>'department'), '')  else department end,
    state       = case when p ? 'state'       then nullif(trim(p->>'state'), '')       else state end,
    district    = case when p ? 'district'    then nullif(trim(p->>'district'), '')    else district end,
    block       = case when p ? 'block'       then nullif(trim(p->>'block'), '')       else block end,
    level       = case when p ? 'level'       then nullif(trim(p->>'level'), '')       else level end,
    status      = case when p ? 'status'      then (p->>'status')::public.member_status else status end,
    role        = case when p ? 'status' and p->>'status' <> 'active' then 'member'::public.member_role else role end,
    permissions = case when p ? 'status' and p->>'status' <> 'active' then '{}'::text[] else permissions end
  where id = m.id;

  perform public.log_action(m.org_id, 'member.updated', 'member', m.id, p);
end $$;

create or replace function public.set_member_role(p_member uuid, p_role public.member_role, p_permissions text[])
returns void language plpgsql security definer set search_path = public as $$
declare m public.organization_members;
begin
  select * into m from public.organization_members where id = p_member for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not exists (select 1 from public.organization_members
                 where org_id = m.org_id and user_id = auth.uid() and role = 'owner' and status = 'active') then
    raise exception 'ONLY_OWNER';
  end if;
  if m.role = 'owner' or p_role = 'owner' then raise exception 'CANNOT_CHANGE_OWNER'; end if;
  if m.status <> 'active' then raise exception 'MEMBER_NOT_ACTIVE'; end if;
  update public.organization_members
     set role = p_role,
         permissions = case when p_role = 'admin' then
                         array(select distinct x from unnest(coalesce(p_permissions, '{}')) x
                               where x in ('members','groups','chat','documents','meetings','tasks','website',
                                           'reports','settings','notices','volunteers'))
                       else '{}' end
   where id = m.id;
  perform public.log_action(m.org_id, 'member.role_changed', 'member', m.id,
                            jsonb_build_object('role', p_role, 'permissions', p_permissions));
  perform public.notify(m.user_id, m.org_id, 'role_changed', p_role::text, '/org/' || m.org_id);
end $$;

-- The Owner hands the organization to another active member and becomes an admin with every permission.
create or replace function public.transfer_ownership(p_member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t public.organization_members; me public.organization_members;
begin
  select * into t from public.organization_members where id = p_member for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into me from public.organization_members
   where org_id = t.org_id and user_id = auth.uid() and role = 'owner' and status = 'active' for update;
  if not found then raise exception 'ONLY_OWNER'; end if;
  if t.id = me.id then raise exception 'ALREADY_OWNER'; end if;
  if t.status <> 'active' then raise exception 'MEMBER_NOT_ACTIVE'; end if;

  update public.organization_members
     set role = 'admin',
         permissions = array['members','groups','chat','documents','meetings','tasks','website',
                             'reports','settings','notices','volunteers']
   where id = me.id;
  update public.organization_members set role = 'owner', permissions = '{}' where id = t.id;

  perform public.log_action(t.org_id, 'org.ownership_transferred', 'member', t.id, '{}'::jsonb);
  perform public.notify(t.user_id, t.org_id, 'ownership_transferred', null, '/org/' || t.org_id);
end $$;

-- Team list for any active member (no phone numbers or emails).
create or replace function public.org_team(p_org uuid) returns table (
  member_id uuid, user_id uuid, full_name text, photo_url text, member_code text, role public.member_role,
  designation text, department text, level text, state text, district text, block text,
  show_on_website boolean, website_order int)
language sql stable security definer set search_path = public as $$
  select m.id, m.user_id, p.full_name, p.photo_url, m.member_code, m.role,
         m.designation, m.department, m.level, m.state, m.district, m.block, m.show_on_website, m.website_order
  from public.organization_members m join public.profiles p on p.id = m.user_id
  where m.org_id = p_org and m.status = 'active' and public.is_org_member(p_org)
  order by case m.level when 'national' then 1 when 'state' then 2 when 'district' then 3
                        when 'block' then 4 when 'local' then 5 else 6 end,
           m.state nulls first, m.district nulls first, m.block nulls first,
           case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, p.full_name;
$$;

-- ---------------------------------------------------------------------
-- 4. Bulk invitations (from an Excel/CSV list) with automatic approval
-- ---------------------------------------------------------------------
create or replace function public.digits10(p text) returns text
language sql immutable as $$ select right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 10); $$;

create or replace function public.bulk_create_invites(p_org uuid, p_rows jsonb, p_batch text, p_days int)
returns table (code text, name text, mobile text, designation text)
language plpgsql security definer set search_path = public as $$
declare o public.organizations; r jsonb; n int := 0;
begin
  if not public.has_org_perm(p_org, 'members') then raise exception 'FORBIDDEN'; end if;
  select * into o from public.organizations where id = p_org;
  if not public.org_accepting(o.status) then raise exception 'ORG_NOT_ACCEPTING'; end if;
  if coalesce(jsonb_typeof(p_rows), '') <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'NO_ROWS'; end if;
  if jsonb_array_length(p_rows) > 1000 then raise exception 'TOO_MANY_ROWS'; end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    if coalesce(trim(r->>'name'), '') = '' then continue; end if;
    if nullif(r->>'level', '') is not null and r->>'level' not in ('national','state','district','block','local') then
      r := r - 'level';
    end if;
    insert into public.organization_invitations (org_id, label, max_uses, expires_at, auto_approve, preset, batch, created_by)
    values (p_org, left(trim(r->>'name'), 120), 1, now() + make_interval(days => greatest(1, least(coalesce(p_days, 30), 365))),
            true,
            jsonb_strip_nulls(jsonb_build_object(
              'name', left(trim(r->>'name'), 120), 'mobile', nullif(public.digits10(r->>'mobile'), ''),
              'designation', nullif(trim(r->>'designation'), ''), 'department', nullif(trim(r->>'department'), ''),
              'level', nullif(trim(r->>'level'), ''), 'state', nullif(trim(r->>'state'), ''),
              'district', nullif(trim(r->>'district'), ''), 'block', nullif(trim(r->>'block'), ''))),
            nullif(trim(p_batch), ''), auth.uid())
    returning organization_invitations.code, preset->>'name', preset->>'mobile', preset->>'designation'
      into code, name, mobile, designation;
    n := n + 1;
    return next;
  end loop;
  perform public.log_action(p_org, 'invitation.bulk_created', 'organization', p_org,
                            jsonb_build_object('count', n, 'batch', p_batch));
end $$;

create or replace function public.invitation_info(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare i public.organization_invitations; info jsonb; reason text := null;
begin
  select * into i from public.organization_invitations where code = upper(trim(p_code));
  if not found then return jsonb_build_object('valid', false, 'reason', 'NOT_FOUND'); end if;
  select public.org_public_info(o.org_code) into info from public.organizations o where o.id = i.org_id;
  if not i.is_active then reason := 'DISABLED';
  elsif i.expires_at is not null and i.expires_at < now() then reason := 'EXPIRED';
  elsif i.max_uses is not null and i.use_count >= i.max_uses then reason := 'USED_UP';
  elsif info is null or not (info->>'accepting')::boolean then reason := 'ORG_NOT_ACCEPTING';
  end if;
  return jsonb_build_object('valid', reason is null, 'reason', reason, 'org', info,
                            'auto_approve', i.auto_approve, 'preset', i.preset - 'mobile');
end $$;

-- Join request. A single-use bulk invitation joins the person straight away when the
-- mobile number in their profile matches the one in the list (or the list had none).
create or replace function public.submit_application(p_org_code text, p_invite_code text, p_message text, p_details jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  o public.organizations;
  inv public.organization_invitations;
  m public.organization_members;
  prof public.profiles;
  n int;
  app_no text;
  new_id uuid;
  auto boolean := false;
  ps jsonb;
begin
  if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;

  if coalesce(trim(p_invite_code), '') <> '' then
    select * into inv from public.organization_invitations where code = upper(trim(p_invite_code)) for update;
    if not found then raise exception 'INVITE_NOT_FOUND'; end if;
    if not inv.is_active then raise exception 'INVITE_DISABLED'; end if;
    if inv.expires_at is not null and inv.expires_at < now() then raise exception 'INVITE_EXPIRED'; end if;
    if inv.max_uses is not null and inv.use_count >= inv.max_uses then raise exception 'INVITE_USED_UP'; end if;
    select * into o from public.organizations where id = inv.org_id;
  else
    select * into o from public.organizations where upper(org_code) = upper(trim(p_org_code));
    if not found then raise exception 'ORG_NOT_FOUND'; end if;
  end if;

  if not public.org_accepting(o.status) then raise exception 'ORG_NOT_ACCEPTING'; end if;

  select * into m from public.organization_members where org_id = o.id and user_id = uid;
  if found and m.status = 'active' then raise exception 'ALREADY_MEMBER'; end if;
  if found and m.status = 'suspended' then raise exception 'MEMBERSHIP_SUSPENDED'; end if;

  if exists (select 1 from public.membership_applications
             where org_id = o.id and user_id = uid and status in ('pending','more_info_required')) then
    raise exception 'ALREADY_APPLIED';
  end if;

  select * into prof from public.profiles where id = uid;
  if coalesce(trim(prof.full_name), '') = '' then raise exception 'PROFILE_INCOMPLETE'; end if;

  ps := coalesce(inv.preset, '{}'::jsonb);
  auto := coalesce(inv.auto_approve, false)
          and (coalesce(ps->>'mobile', '') = '' or public.digits10(prof.mobile) = ps->>'mobile');

  n := public.bump_seq(o.id, 'app');
  app_no := o.org_code || '-A' || lpad(n::text, 5, '0');

  insert into public.membership_applications (org_id, user_id, application_no, invitation_id, message, details)
  values (o.id, uid, app_no, inv.id, nullif(trim(p_message), ''),
          jsonb_build_object('full_name', prof.full_name, 'mobile', prof.mobile, 'email', prof.email,
                             'photo_url', prof.photo_url, 'state', prof.state, 'district', prof.district,
                             'education', prof.education, 'profession', prof.profession, 'address', prof.address)
          || coalesce(p_details, '{}'::jsonb)
          || case when ps <> '{}'::jsonb then jsonb_build_object('invited_as', ps) else '{}'::jsonb end)
  returning id into new_id;

  if inv.id is not null then
    update public.organization_invitations set use_count = use_count + 1 where id = inv.id;
  end if;

  if auto then
    if m.id is not null then
      update public.organization_members
         set status = 'active', role = 'member', permissions = '{}',
             designation = coalesce(ps->>'designation', designation, 'Member'),
             department = coalesce(ps->>'department', department),
             level = coalesce(ps->>'level', level),
             state = coalesce(ps->>'state', prof.state, state),
             district = coalesce(ps->>'district', prof.district, district),
             block = coalesce(ps->>'block', block), joined_at = now()
       where id = m.id;
    else
      n := public.bump_seq(o.id, 'member');
      insert into public.organization_members (org_id, user_id, member_code, designation, department, level, state, district, block)
      values (o.id, uid, o.org_code || '-M' || lpad(n::text, 4, '0'), coalesce(ps->>'designation', 'Member'),
              ps->>'department', ps->>'level', coalesce(ps->>'state', prof.state),
              coalesce(ps->>'district', prof.district), ps->>'block');
    end if;
    update public.membership_applications
       set status = 'approved', admin_note = 'Auto-approved (invitation list)', reviewed_by = inv.created_by, reviewed_at = now()
     where id = new_id;
    perform public.notify(uid, o.id, 'application_approved', o.name || ' · ' || app_no, '/org/' || o.id);
    perform public.notify_org_admins(o.id, 'members', 'invite_joined', prof.full_name || ' · ' || coalesce(ps->>'designation', ''),
                                     '/org/' || o.id || '/members');
    perform public.log_action(o.id, 'application.approved', 'application', new_id,
                              jsonb_build_object('no', app_no, 'auto', true));
  else
    perform public.notify_org_admins(o.id, 'members', 'new_application', prof.full_name || ' · ' || app_no,
                                     '/org/' || o.id || '/applications');
    perform public.log_action(o.id, 'application.submitted', 'application', new_id, jsonb_build_object('no', app_no));
  end if;
  return jsonb_build_object('id', new_id, 'application_no', app_no, 'org_name', o.name, 'org_id', o.id, 'auto_approved', auto);
end $$;

-- ---------------------------------------------------------------------
-- 5. Platform settings, account deletion, push tokens
-- ---------------------------------------------------------------------
create table public.platform_settings (
  id                int primary key default 1 check (id = 1),
  operator_name     text not null default 'Samrat Yodha Foundation',
  contact_email     text,
  contact_phone     text,
  address           text,
  grievance_officer text,
  grievance_email   text,
  grievance_phone   text,
  updated_at        timestamptz not null default now(),
  updated_by        uuid references public.profiles(id) on delete set null
);
insert into public.platform_settings (id) values (1);

create or replace function public.platform_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('operator_name', operator_name, 'contact_email', contact_email, 'contact_phone', contact_phone,
                            'address', address, 'grievance_officer', grievance_officer, 'grievance_email', grievance_email,
                            'grievance_phone', grievance_phone, 'updated_at', updated_at)
  from public.platform_settings where id = 1;
$$;

create or replace function public.update_platform_settings(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'FORBIDDEN'; end if;
  if coalesce(trim(p->>'operator_name'), '') = '' then raise exception 'NAME_REQUIRED'; end if;
  update public.platform_settings set
    operator_name = trim(p->>'operator_name'),
    contact_email = nullif(trim(p->>'contact_email'), ''), contact_phone = nullif(trim(p->>'contact_phone'), ''),
    address = nullif(trim(p->>'address'), ''), grievance_officer = nullif(trim(p->>'grievance_officer'), ''),
    grievance_email = nullif(trim(p->>'grievance_email'), ''), grievance_phone = nullif(trim(p->>'grievance_phone'), ''),
    updated_at = now(), updated_by = auth.uid()
  where id = 1;
end $$;

-- Only the fact and an optional reason are kept, never who it was.
create table public.account_deletions (
  id         bigint generated always as identity primary key,
  reason     text,
  deleted_at timestamptz not null default now()
);

-- Organizations the caller owns that still have other active members (must be handed over first).
create or replace function public.my_deletion_blockers() returns table (org_id uuid, org_name text, other_members bigint)
language sql stable security definer set search_path = public as $$
  select o.id, o.name,
         (select count(*) from public.organization_members x where x.org_id = o.id and x.user_id <> auth.uid() and x.status = 'active')
  from public.organizations o
  join public.organization_members m on m.org_id = o.id and m.user_id = auth.uid() and m.role = 'owner'
  where exists (select 1 from public.organization_members x where x.org_id = o.id and x.user_id <> auth.uid() and x.status = 'active');
$$;

-- Files the caller uploaded that should go with the account (the app deletes them first).
create or replace function public.my_media_paths() returns table (bucket text, path text)
language sql stable security definer set search_path = public as $$
  select o.bucket_id, o.name from storage.objects o
  where o.owner = auth.uid()
    and ((o.bucket_id = 'public-assets' and o.name like 'u/' || auth.uid()::text || '/%')
      or o.bucket_id = 'chat-media'
      or (o.bucket_id = 'org-media' and (o.name like '%/tasks/%' or o.name like '%/feedback/%')));
$$;

create or replace function public.delete_my_account(p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if exists (select 1 from public.my_deletion_blockers()) then raise exception 'TRANSFER_OWNERSHIP_FIRST'; end if;
  -- Organizations where the caller is the only active member go with the account.
  delete from public.organizations o
   where exists (select 1 from public.organization_members m where m.org_id = o.id and m.user_id = uid and m.role = 'owner');
  -- Messages the person sent are blanked; the other side sees "message deleted".
  update public.messages set body = null, attachment = null, poll = null, deleted_at = coalesce(deleted_at, now())
   where sender_id = uid;
  insert into public.account_deletions (reason) values (left(nullif(trim(p_reason), ''), 500));
  delete from auth.users where id = uid;
end $$;

create table public.push_tokens (
  token        text primary key check (length(token) between 20 and 4096),
  user_id      uuid not null references public.profiles(id) on delete cascade,
  platform     text not null default 'android' check (platform in ('android','ios','web')),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index on public.push_tokens(user_id);

create or replace function public.register_push_token(p_token text, p_platform text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
  insert into public.push_tokens (token, user_id, platform) values (p_token, auth.uid(), coalesce(p_platform, 'android'))
  on conflict (token) do update set user_id = auth.uid(), platform = excluded.platform, last_seen_at = now();
end $$;

create or replace function public.unregister_push_token(p_token text) returns void
language sql security definer set search_path = public as $$
  delete from public.push_tokens where token = p_token and user_id = auth.uid();
$$;

-- ---------------------------------------------------------------------
-- 6. Notices (notice board), surveys, suggestions & complaints
-- ---------------------------------------------------------------------
create table public.notices (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  title           text not null check (length(trim(title)) between 2 and 200),
  body            text check (body is null or length(body) <= 10000),
  category        text not null default 'general' check (category in ('general','announcement','urgent','event','circular')),
  pinned          boolean not null default false,
  attachments     jsonb not null default '[]'::jsonb,
  target_level    text,
  target_state    text,
  target_district text,
  expires_at      timestamptz,
  created_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (public.valid_attachments(org_id, attachments))
);
create index on public.notices(org_id, created_at desc);
create trigger t_notices_touch before update on public.notices for each row execute function public.touch_updated_at();

create table public.notice_reads (
  notice_id uuid not null references public.notices(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  read_at   timestamptz not null default now(),
  primary key (notice_id, user_id)
);

create or replace function public.save_notice(p_org uuid, p_id uuid, p jsonb) returns public.notices
language plpgsql security definer set search_path = public as $$
declare n public.notices;
begin
  if not public.has_org_perm(p_org, 'notices') then raise exception 'FORBIDDEN'; end if;
  if length(trim(coalesce(p->>'title', ''))) < 2 then raise exception 'TITLE_REQUIRED'; end if;
  if p_id is null then
    insert into public.notices (org_id, title, body, category, pinned, attachments,
                                target_level, target_state, target_district, expires_at, created_by)
    values (p_org, trim(p->>'title'), nullif(trim(p->>'body'), ''), coalesce(nullif(p->>'category', ''), 'general'),
            coalesce((p->>'pinned')::boolean, false), coalesce(p->'attachments', '[]'::jsonb),
            nullif(trim(p->>'target_level'), ''), nullif(trim(p->>'target_state'), ''),
            nullif(trim(p->>'target_district'), ''), nullif(p->>'expires_at', '')::timestamptz, auth.uid())
    returning * into n;
    perform public.notify_scope(p_org, n.target_level, n.target_state, n.target_district,
                                case when n.category = 'urgent' then 'notice_urgent' else 'notice_posted' end,
                                n.title, '/org/' || p_org || '/notices', auth.uid());
    perform public.log_action(p_org, 'notice.posted', 'notice', n.id, jsonb_build_object('title', n.title));
  else
    update public.notices set
      title = trim(p->>'title'), body = nullif(trim(p->>'body'), ''),
      category = coalesce(nullif(p->>'category', ''), category),
      pinned = coalesce((p->>'pinned')::boolean, pinned),
      attachments = coalesce(p->'attachments', attachments),
      expires_at = case when p ? 'expires_at' then nullif(p->>'expires_at', '')::timestamptz else expires_at end
    where id = p_id and org_id = p_org
    returning * into n;
    if not found then raise exception 'NOT_FOUND'; end if;
  end if;
  return n;
end $$;

create or replace function public.delete_notice(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n public.notices;
begin
  select * into n from public.notices where id = p_id;
  if not found or not public.has_org_perm(n.org_id, 'notices') then raise exception 'FORBIDDEN'; end if;
  delete from public.notices where id = p_id;
  perform public.log_action(n.org_id, 'notice.deleted', 'notice', n.id, jsonb_build_object('title', n.title));
end $$;

create or replace function public.mark_notice_read(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n public.notices;
begin
  select * into n from public.notices where id = p_id;
  if not found or not public.member_in_scope(n.org_id, auth.uid(), n.target_level, n.target_state, n.target_district) then
    return;
  end if;
  insert into public.notice_reads (notice_id, user_id) values (p_id, auth.uid()) on conflict do nothing;
end $$;

create table public.surveys (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  title           text not null check (length(trim(title)) between 2 and 200),
  description     text check (description is null or length(description) <= 5000),
  questions       jsonb not null check (jsonb_typeof(questions) = 'array'),
  anonymous       boolean not null default false,
  target_level    text,
  target_state    text,
  target_district text,
  closes_at       timestamptz,
  status          text not null default 'open' check (status in ('open','closed')),
  created_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index on public.surveys(org_id, created_at desc);

create table public.survey_responses (
  survey_id  uuid not null references public.surveys(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  answers    jsonb not null check (jsonb_typeof(answers) = 'object'),
  created_at timestamptz not null default now(),
  primary key (survey_id, user_id)
);

create or replace function public.create_survey(p_org uuid, p jsonb) returns public.surveys
language plpgsql security definer set search_path = public as $$
declare s public.surveys; q jsonb; qs jsonb := '[]'::jsonb; i int := 0;
begin
  if not public.has_org_perm(p_org, 'notices') then raise exception 'FORBIDDEN'; end if;
  if length(trim(coalesce(p->>'title', ''))) < 2 then raise exception 'TITLE_REQUIRED'; end if;
  if coalesce(jsonb_typeof(p->'questions'), '') <> 'array' or jsonb_array_length(p->'questions') = 0 then raise exception 'NO_QUESTIONS'; end if;
  if jsonb_array_length(p->'questions') > 30 then raise exception 'TOO_MANY_QUESTIONS'; end if;
  for q in select * from jsonb_array_elements(p->'questions') loop
    i := i + 1;
    if coalesce(q->>'type', '') not in ('single','multi','text','rating') or length(trim(coalesce(q->>'text', ''))) < 1 then
      raise exception 'BAD_QUESTION';
    end if;
    if q->>'type' in ('single','multi') and (jsonb_typeof(q->'options') <> 'array' or jsonb_array_length(q->'options') < 2) then
      raise exception 'BAD_QUESTION';
    end if;
    qs := qs || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id', 'q' || i, 'type', q->>'type', 'text', left(trim(q->>'text'), 500),
      'options', case when q->>'type' in ('single','multi') then q->'options' end,
      'required', coalesce((q->>'required')::boolean, true))));
  end loop;
  insert into public.surveys (org_id, title, description, questions, anonymous, target_level, target_state, target_district,
                              closes_at, created_by)
  values (p_org, trim(p->>'title'), nullif(trim(p->>'description'), ''), qs, coalesce((p->>'anonymous')::boolean, false),
          nullif(trim(p->>'target_level'), ''), nullif(trim(p->>'target_state'), ''), nullif(trim(p->>'target_district'), ''),
          nullif(p->>'closes_at', '')::timestamptz, auth.uid())
  returning * into s;
  perform public.notify_scope(p_org, s.target_level, s.target_state, s.target_district, 'survey_posted', s.title,
                              '/org/' || p_org || '/notices?tab=surveys', auth.uid());
  perform public.log_action(p_org, 'survey.created', 'survey', s.id, jsonb_build_object('title', s.title));
  return s;
end $$;

create or replace function public.close_survey(p_id uuid, p_delete boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare s public.surveys;
begin
  select * into s from public.surveys where id = p_id;
  if not found or not public.has_org_perm(s.org_id, 'notices') then raise exception 'FORBIDDEN'; end if;
  if p_delete then delete from public.surveys where id = p_id;
  else update public.surveys set status = 'closed' where id = p_id; end if;
end $$;

create or replace function public.submit_survey(p_id uuid, p_answers jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare s public.surveys; q jsonb; a jsonb;
begin
  select * into s from public.surveys where id = p_id;
  if not found or not public.member_in_scope(s.org_id, auth.uid(), s.target_level, s.target_state, s.target_district) then
    raise exception 'FORBIDDEN';
  end if;
  if s.status <> 'open' or (s.closes_at is not null and s.closes_at < now()) then raise exception 'SURVEY_CLOSED'; end if;
  if coalesce(jsonb_typeof(p_answers), '') <> 'object' then raise exception 'BAD_ANSWER'; end if;
  for q in select * from jsonb_array_elements(s.questions) loop
    a := p_answers->(q->>'id');
    if a is null or a = 'null'::jsonb or a = '""'::jsonb or a = '[]'::jsonb then
      if coalesce((q->>'required')::boolean, true) then raise exception 'ANSWER_REQUIRED'; end if;
      continue;
    end if;
    if q->>'type' = 'single' and not (q->'options' ? (a #>> '{}')) then raise exception 'BAD_ANSWER'; end if;
    if q->>'type' = 'multi' and (jsonb_typeof(a) <> 'array'
        or exists (select 1 from jsonb_array_elements_text(a) x where not (q->'options' ? x))) then
      raise exception 'BAD_ANSWER';
    end if;
    if q->>'type' = 'rating' and (jsonb_typeof(a) <> 'number' or (a #>> '{}')::numeric not between 1 and 5) then
      raise exception 'BAD_ANSWER';
    end if;
    if q->>'type' = 'text' and length(a #>> '{}') > 2000 then raise exception 'BAD_ANSWER'; end if;
  end loop;
  insert into public.survey_responses (survey_id, user_id, answers) values (p_id, auth.uid(), p_answers);
exception when unique_violation then
  raise exception 'ALREADY_RESPONDED';
end $$;

create or replace function public.survey_results(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s public.surveys; q jsonb; out jsonb := '[]'::jsonb; qid text; item jsonb; total int; eligible int;
begin
  select * into s from public.surveys where id = p_id;
  if not found or not public.has_org_perm(s.org_id, 'notices') then raise exception 'FORBIDDEN'; end if;
  select count(*) into total from public.survey_responses where survey_id = p_id;
  select count(*) into eligible from public.organization_members m
   where m.org_id = s.org_id and m.status = 'active'
     and public.member_in_scope(s.org_id, m.user_id, s.target_level, s.target_state, s.target_district);
  for q in select * from jsonb_array_elements(s.questions) loop
    qid := q->>'id';
    if q->>'type' in ('single','multi') then
      item := q || jsonb_build_object('counts', (
        select coalesce(jsonb_object_agg(opt, c), '{}'::jsonb) from (
          select x.opt, count(*) c
          from public.survey_responses r,
               lateral jsonb_array_elements_text(case when jsonb_typeof(r.answers->qid) = 'array' then r.answers->qid
                                                      else jsonb_build_array(r.answers->qid) end) as x(opt)
          where r.survey_id = p_id and r.answers ? qid
          group by x.opt) t));
    elsif q->>'type' = 'rating' then
      item := q || (select jsonb_build_object('average', round(avg((r.answers->>qid)::numeric), 2), 'answered', count(*))
                    from public.survey_responses r where r.survey_id = p_id and jsonb_typeof(r.answers->qid) = 'number');
    else
      item := q || jsonb_build_object('answers', (
        select coalesce(jsonb_agg(jsonb_build_object('text', r.answers->>qid,
                                                     'name', case when s.anonymous then null else p.full_name end)
                                  order by r.created_at desc), '[]'::jsonb)
        from public.survey_responses r left join public.profiles p on p.id = r.user_id
        where r.survey_id = p_id and coalesce(r.answers->>qid, '') <> ''));
    end if;
    out := out || jsonb_build_array(item);
  end loop;
  return jsonb_build_object('total', total, 'eligible', eligible, 'anonymous', s.anonymous, 'questions', out,
    'respondents', case when s.anonymous then '[]'::jsonb else (
      select coalesce(jsonb_agg(p.full_name order by r.created_at), '[]'::jsonb)
      from public.survey_responses r join public.profiles p on p.id = r.user_id where r.survey_id = p_id) end);
end $$;

create table public.feedback (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  ticket_no   text not null unique,
  user_id     uuid references public.profiles(id) on delete set null,
  kind        text not null default 'suggestion' check (kind in ('suggestion','complaint','feedback')),
  subject     text not null check (length(trim(subject)) between 2 and 200),
  body        text not null check (length(body) between 1 and 5000),
  attachments jsonb not null default '[]'::jsonb,
  anonymous   boolean not null default false,
  status      text not null default 'open' check (status in ('open','in_progress','resolved','closed')),
  admin_reply text check (admin_reply is null or length(admin_reply) <= 5000),
  replied_by  uuid references public.profiles(id) on delete set null,
  replied_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (public.valid_attachments(org_id, attachments))
);
create index on public.feedback(org_id, created_at desc);
create index on public.feedback(user_id);
create trigger t_feedback_touch before update on public.feedback for each row execute function public.touch_updated_at();

create or replace function public.submit_feedback(p_org uuid, p jsonb) returns public.feedback
language plpgsql security definer set search_path = public as $$
declare f public.feedback; o public.organizations; n int;
begin
  if not public.is_org_member(p_org) then raise exception 'FORBIDDEN'; end if;
  if length(trim(coalesce(p->>'subject', ''))) < 2 or length(trim(coalesce(p->>'body', ''))) < 1 then
    raise exception 'TITLE_REQUIRED';
  end if;
  if (select count(*) from public.feedback where user_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then
    raise exception 'TOO_MANY_REQUESTS';
  end if;
  update public.organizations set feedback_seq = feedback_seq + 1 where id = p_org returning * into o;
  n := o.feedback_seq;
  insert into public.feedback (org_id, ticket_no, user_id, kind, subject, body, attachments, anonymous)
  values (p_org, o.org_code || '-F' || lpad(n::text, 5, '0'), auth.uid(), coalesce(nullif(p->>'kind', ''), 'suggestion'),
          trim(p->>'subject'), trim(p->>'body'), coalesce(p->'attachments', '[]'::jsonb),
          coalesce((p->>'anonymous')::boolean, false))
  returning * into f;
  perform public.notify_org_admins(p_org, 'notices', 'feedback_new', f.ticket_no || ' · ' || f.subject,
                                   '/org/' || p_org || '/notices?tab=feedback');
  return f;
end $$;

-- Managers' view: names are hidden for anonymous entries.
create or replace function public.org_feedback(p_org uuid) returns table (
  id uuid, ticket_no text, kind text, subject text, body text, attachments jsonb, anonymous boolean, status text,
  admin_reply text, replied_at timestamptz, created_at timestamptz, user_name text, user_photo text, member_code text)
language sql stable security definer set search_path = public as $$
  select f.id, f.ticket_no, f.kind, f.subject, f.body, f.attachments, f.anonymous, f.status, f.admin_reply, f.replied_at,
         f.created_at,
         case when f.anonymous then null else p.full_name end,
         case when f.anonymous then null else p.photo_url end,
         case when f.anonymous then null else m.member_code end
  from public.feedback f
  left join public.profiles p on p.id = f.user_id
  left join public.organization_members m on m.org_id = f.org_id and m.user_id = f.user_id
  where f.org_id = p_org and public.has_org_perm(p_org, 'notices')
  order by case f.status when 'open' then 0 when 'in_progress' then 1 else 2 end, f.created_at desc
  limit 500;
$$;

create or replace function public.reply_feedback(p_id uuid, p_status text, p_reply text) returns void
language plpgsql security definer set search_path = public as $$
declare f public.feedback;
begin
  select * into f from public.feedback where id = p_id for update;
  if not found or not public.has_org_perm(f.org_id, 'notices') then raise exception 'FORBIDDEN'; end if;
  if p_status not in ('open','in_progress','resolved','closed') then raise exception 'BAD_STATUS'; end if;
  update public.feedback set status = p_status,
         admin_reply = coalesce(nullif(trim(p_reply), ''), admin_reply),
         replied_by = case when nullif(trim(p_reply), '') is not null then auth.uid() else replied_by end,
         replied_at = case when nullif(trim(p_reply), '') is not null then now() else replied_at end
   where id = p_id;
  if f.user_id is not null then
    perform public.notify(f.user_id, f.org_id, 'feedback_reply', f.ticket_no || ' · ' || f.subject,
                          '/org/' || f.org_id || '/notices?tab=feedback');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 7. Meetings & events
-- ---------------------------------------------------------------------
create table public.events (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations(id) on delete cascade,
  title              text not null check (length(trim(title)) between 2 and 200),
  description        text check (description is null or length(description) <= 10000),
  kind               text not null default 'meeting' check (kind in ('meeting','event','program','training','campaign','other')),
  mode               text not null default 'offline' check (mode in ('offline','online','hybrid')),
  venue              text,
  online_link        text check (online_link is null or online_link ~* '^https://'),
  starts_at          timestamptz not null,
  ends_at            timestamptz,
  target_level       text,
  target_state       text,
  target_district    text,
  capacity           int check (capacity is null or capacity > 0),
  status             text not null default 'scheduled' check (status in ('scheduled','cancelled','completed')),
  cancel_reason      text,
  minutes            text check (minutes is null or length(minutes) <= 20000),
  minutes_updated_at timestamptz,
  show_on_website    boolean not null default false,
  reminder_day_sent  boolean not null default false,
  reminder_hour_sent boolean not null default false,
  created_by         uuid references public.profiles(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);
create index on public.events(org_id, starts_at desc);
create index on public.events(starts_at) where status = 'scheduled';
create trigger t_events_touch before update on public.events for each row execute function public.touch_updated_at();

-- Check-in codes are kept apart so ordinary members cannot read them.
create table public.event_secrets (
  event_id     uuid primary key references public.events(id) on delete cascade,
  checkin_code text not null default upper(encode(extensions.gen_random_bytes(4), 'hex'))
);

create table public.event_participants (
  event_id    uuid not null references public.events(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  rsvp        text check (rsvp in ('yes','no','maybe')),
  attended    boolean not null default false,
  attended_at timestamptz,
  marked_by   uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (event_id, user_id)
);

create table public.event_photos (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events(id) on delete cascade,
  org_id      uuid not null references public.organizations(id) on delete cascade,
  path        text not null,
  caption     text check (caption is null or length(caption) <= 300),
  uploaded_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  check (path like org_id::text || '/%' and path not like '%..%')
);
create index on public.event_photos(event_id);

create or replace function public.event_org(p_event uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select org_id from public.events where id = p_event;
$$;

create or replace function public.can_see_event(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.events e where e.id = p_event
                 and (public.has_org_perm(e.org_id, 'meetings')
                      or public.member_in_scope(e.org_id, auth.uid(), e.target_level, e.target_state, e.target_district)));
$$;

create or replace function public.save_event(p_org uuid, p_id uuid, p jsonb) returns public.events
language plpgsql security definer set search_path = public as $$
declare e public.events; prev public.events;
begin
  if not public.has_org_perm(p_org, 'meetings') then raise exception 'FORBIDDEN'; end if;
  if length(trim(coalesce(p->>'title', ''))) < 2 then raise exception 'TITLE_REQUIRED'; end if;
  if nullif(p->>'starts_at', '') is null then raise exception 'DATE_REQUIRED'; end if;
  if p_id is null then
    insert into public.events (org_id, title, description, kind, mode, venue, online_link, starts_at, ends_at,
                               target_level, target_state, target_district, capacity, show_on_website, created_by)
    values (p_org, trim(p->>'title'), nullif(trim(p->>'description'), ''), coalesce(nullif(p->>'kind', ''), 'meeting'),
            coalesce(nullif(p->>'mode', ''), 'offline'), nullif(trim(p->>'venue'), ''), nullif(trim(p->>'online_link'), ''),
            (p->>'starts_at')::timestamptz, nullif(p->>'ends_at', '')::timestamptz,
            nullif(trim(p->>'target_level'), ''), nullif(trim(p->>'target_state'), ''), nullif(trim(p->>'target_district'), ''),
            nullif(p->>'capacity', '')::int, coalesce((p->>'show_on_website')::boolean, false), auth.uid())
    returning * into e;
    insert into public.event_secrets (event_id) values (e.id);
    perform public.notify_scope(p_org, e.target_level, e.target_state, e.target_district, 'event_created',
                                e.title || ' · ' || to_char(e.starts_at at time zone 'Asia/Kolkata', 'DD-MM-YYYY HH24:MI'),
                                '/org/' || p_org || '/events/' || e.id, auth.uid());
    perform public.log_action(p_org, 'event.created', 'event', e.id, jsonb_build_object('title', e.title));
  else
    select * into prev from public.events where id = p_id and org_id = p_org for update;
    if not found then raise exception 'NOT_FOUND'; end if;
    update public.events set
      title = trim(p->>'title'), description = nullif(trim(p->>'description'), ''),
      kind = coalesce(nullif(p->>'kind', ''), kind), mode = coalesce(nullif(p->>'mode', ''), mode),
      venue = nullif(trim(p->>'venue'), ''), online_link = nullif(trim(p->>'online_link'), ''),
      starts_at = (p->>'starts_at')::timestamptz, ends_at = nullif(p->>'ends_at', '')::timestamptz,
      capacity = nullif(p->>'capacity', '')::int,
      show_on_website = coalesce((p->>'show_on_website')::boolean, show_on_website),
      status = case when p->>'status' in ('scheduled','completed') then p->>'status' else status end,
      reminder_day_sent = case when (p->>'starts_at')::timestamptz <> prev.starts_at then false else reminder_day_sent end,
      reminder_hour_sent = case when (p->>'starts_at')::timestamptz <> prev.starts_at then false else reminder_hour_sent end
    where id = p_id
    returning * into e;
    if e.starts_at <> prev.starts_at and e.status = 'scheduled' then
      perform public.notify_scope(p_org, e.target_level, e.target_state, e.target_district, 'event_updated',
                                  e.title || ' · ' || to_char(e.starts_at at time zone 'Asia/Kolkata', 'DD-MM-YYYY HH24:MI'),
                                  '/org/' || p_org || '/events/' || e.id, auth.uid());
    end if;
  end if;
  return e;
end $$;

create or replace function public.cancel_event(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare e public.events;
begin
  select * into e from public.events where id = p_id for update;
  if not found or not public.has_org_perm(e.org_id, 'meetings') then raise exception 'FORBIDDEN'; end if;
  if e.status = 'cancelled' then return; end if;
  update public.events set status = 'cancelled', cancel_reason = nullif(trim(p_reason), '') where id = p_id;
  perform public.notify_scope(e.org_id, e.target_level, e.target_state, e.target_district, 'event_cancelled', e.title,
                              '/org/' || e.org_id || '/events/' || e.id, auth.uid());
  perform public.log_action(e.org_id, 'event.cancelled', 'event', e.id, jsonb_build_object('title', e.title));
end $$;

create or replace function public.delete_event(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e public.events;
begin
  select * into e from public.events where id = p_id;
  if not found or not public.has_org_perm(e.org_id, 'meetings') then raise exception 'FORBIDDEN'; end if;
  delete from public.events where id = p_id;
  perform public.log_action(e.org_id, 'event.deleted', 'event', e.id, jsonb_build_object('title', e.title));
end $$;

create or replace function public.rsvp_event(p_event uuid, p_rsvp text) returns void
language plpgsql security definer set search_path = public as $$
declare e public.events; going int;
begin
  select * into e from public.events where id = p_event;
  if not found or not public.member_in_scope(e.org_id, auth.uid(), e.target_level, e.target_state, e.target_district) then
    raise exception 'FORBIDDEN';
  end if;
  if e.status <> 'scheduled' then raise exception 'EVENT_CLOSED'; end if;
  if p_rsvp not in ('yes','no','maybe') then raise exception 'BAD_RSVP'; end if;
  if p_rsvp = 'yes' and e.capacity is not null then
    select count(*) into going from public.event_participants
     where event_id = p_event and rsvp = 'yes' and user_id <> auth.uid();
    if going >= e.capacity then raise exception 'EVENT_FULL'; end if;
  end if;
  insert into public.event_participants (event_id, user_id, rsvp) values (p_event, auth.uid(), p_rsvp)
  on conflict (event_id, user_id) do update set rsvp = excluded.rsvp, updated_at = now();
end $$;

create or replace function public.event_checkin_code(p_event uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare c text;
begin
  if not public.has_org_perm(public.event_org(p_event), 'meetings') then raise exception 'FORBIDDEN'; end if;
  select checkin_code into c from public.event_secrets where event_id = p_event;
  return c;
end $$;

-- Member marks their own attendance with the code shown (as a QR) at the venue.
create or replace function public.checkin_event(p_event uuid, p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare e public.events; c text;
begin
  select * into e from public.events where id = p_event;
  if not found or not public.member_in_scope(e.org_id, auth.uid(), e.target_level, e.target_state, e.target_district) then
    raise exception 'FORBIDDEN';
  end if;
  if e.status = 'cancelled' then raise exception 'EVENT_CLOSED'; end if;
  select checkin_code into c from public.event_secrets where event_id = p_event;
  if c is null or upper(trim(coalesce(p_code, ''))) <> c then raise exception 'WRONG_CODE'; end if;
  if now() < e.starts_at - interval '6 hours' or now() > coalesce(e.ends_at, e.starts_at) + interval '12 hours' then
    raise exception 'CHECKIN_CLOSED';
  end if;
  insert into public.event_participants (event_id, user_id, rsvp, attended, attended_at, marked_by)
  values (p_event, auth.uid(), 'yes', true, now(), auth.uid())
  on conflict (event_id, user_id) do update set attended = true, attended_at = coalesce(event_participants.attended_at, now()),
                                                marked_by = auth.uid(), updated_at = now();
end $$;

create or replace function public.mark_attendance(p_event uuid, p_users uuid[], p_attended boolean) returns int
language plpgsql security definer set search_path = public as $$
declare o uuid := public.event_org(p_event); n int;
begin
  if o is null or not public.has_org_perm(o, 'meetings') then raise exception 'FORBIDDEN'; end if;
  insert into public.event_participants (event_id, user_id, attended, attended_at, marked_by)
  select p_event, m.user_id, p_attended, case when p_attended then now() end, auth.uid()
  from public.organization_members m
  where m.org_id = o and m.status = 'active' and m.user_id = any(p_users)
  on conflict (event_id, user_id) do update
    set attended = excluded.attended, attended_at = case when excluded.attended then coalesce(event_participants.attended_at, now()) end,
        marked_by = auth.uid(), updated_at = now();
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.save_minutes(p_event uuid, p_minutes text) returns void
language plpgsql security definer set search_path = public as $$
declare e public.events;
begin
  select * into e from public.events where id = p_event for update;
  if not found or not public.has_org_perm(e.org_id, 'meetings') then raise exception 'FORBIDDEN'; end if;
  update public.events set minutes = nullif(trim(p_minutes), ''), minutes_updated_at = now() where id = p_event;
  if e.minutes is null and nullif(trim(p_minutes), '') is not null then
    insert into public.notifications (user_id, org_id, title, body, link)
    select ep.user_id, e.org_id, 'minutes_posted', e.title, '/org/' || e.org_id || '/events/' || e.id
    from public.event_participants ep join public.organization_members m on m.org_id = e.org_id and m.user_id = ep.user_id
    where ep.event_id = e.id and m.status = 'active' and ep.user_id <> auth.uid()
      and (ep.attended or ep.rsvp in ('yes','maybe'));
  end if;
end $$;

create or replace function public.event_summary(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e public.events; invited int;
begin
  select * into e from public.events where id = p_event;
  if not found or not public.can_see_event(p_event) then raise exception 'FORBIDDEN'; end if;
  select count(*) into invited from public.organization_members m
   where m.org_id = e.org_id and m.status = 'active'
     and public.member_in_scope(e.org_id, m.user_id, e.target_level, e.target_state, e.target_district);
  return (select jsonb_build_object(
            'invited', invited,
            'yes', count(*) filter (where rsvp = 'yes'), 'no', count(*) filter (where rsvp = 'no'),
            'maybe', count(*) filter (where rsvp = 'maybe'), 'attended', count(*) filter (where attended),
            'photos', (select count(*) from public.event_photos where event_id = p_event))
          from public.event_participants where event_id = p_event);
end $$;

-- Managers: who was invited, their reply and attendance.
create or replace function public.event_people(p_event uuid) returns table (
  user_id uuid, full_name text, photo_url text, designation text, district text, rsvp text, attended boolean, attended_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare e public.events;
begin
  select * into e from public.events where id = p_event;
  if not found or not public.has_org_perm(e.org_id, 'meetings') then raise exception 'FORBIDDEN'; end if;
  return query
  select m.user_id, p.full_name, p.photo_url, m.designation, m.district, ep.rsvp, coalesce(ep.attended, false), ep.attended_at
  from public.organization_members m
  join public.profiles p on p.id = m.user_id
  left join public.event_participants ep on ep.event_id = p_event and ep.user_id = m.user_id
  where m.org_id = e.org_id and m.status = 'active'
    and (ep.user_id is not null
         or public.member_in_scope(e.org_id, m.user_id, e.target_level, e.target_state, e.target_district))
  order by coalesce(ep.attended, false) desc, ep.rsvp nulls last, p.full_name;
end $$;

-- Reminder notifications: a day before and an hour before (run every 15 minutes by pg_cron where available).
create or replace function public.send_event_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare e public.events; n int := 0; v_kind text;
begin
  for e in select * from public.events
           where status = 'scheduled' and starts_at > now()
             and ((not reminder_day_sent and starts_at <= now() + interval '24 hours')
               or (not reminder_hour_sent and starts_at <= now() + interval '1 hour'))
           for update skip locked
  loop
    v_kind := case when e.starts_at <= now() + interval '1 hour' then 'event_reminder_hour' else 'event_reminder_day' end;
    insert into public.notifications (user_id, org_id, title, body, link)
    select m.user_id, e.org_id, v_kind,
           e.title || ' · ' || to_char(e.starts_at at time zone 'Asia/Kolkata', 'DD-MM-YYYY HH24:MI'),
           '/org/' || e.org_id || '/events/' || e.id
    from public.organization_members m
    left join public.event_participants ep on ep.event_id = e.id and ep.user_id = m.user_id
    where m.org_id = e.org_id and m.status = 'active' and coalesce(ep.rsvp, '') <> 'no'
      and public.member_in_scope(e.org_id, m.user_id, e.target_level, e.target_state, e.target_district);
    update public.events set reminder_day_sent = true,
                             reminder_hour_sent = reminder_hour_sent or v_kind = 'event_reminder_hour'
     where id = e.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 8. Tasks
-- ---------------------------------------------------------------------
create table public.tasks (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  title       text not null check (length(trim(title)) between 2 and 200),
  description text check (description is null or length(description) <= 10000),
  priority    text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  due_at      timestamptz,
  attachments jsonb not null default '[]'::jsonb,
  event_id    uuid references public.events(id) on delete set null,
  status      text not null default 'open' check (status in ('open','closed','cancelled')),
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (public.valid_attachments(org_id, attachments))
);
create index on public.tasks(org_id, created_at desc);
create trigger t_tasks_touch before update on public.tasks for each row execute function public.touch_updated_at();

create table public.task_assignees (
  task_id    uuid not null references public.tasks(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  status     text not null default 'assigned' check (status in ('assigned','in_progress','submitted','revision','approved')),
  updated_at timestamptz not null default now(),
  primary key (task_id, user_id)
);
create index on public.task_assignees(user_id);

create table public.task_submissions (
  id            uuid primary key default gen_random_uuid(),
  task_id       uuid not null references public.tasks(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  note          text check (note is null or length(note) <= 5000),
  attachments   jsonb not null default '[]'::jsonb,
  review_status text not null default 'pending' check (review_status in ('pending','approved','revision')),
  review_note   text check (review_note is null or length(review_note) <= 2000),
  reviewed_by   uuid references public.profiles(id) on delete set null,
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now()
);
create index on public.task_submissions(task_id, created_at desc);

create or replace function public.task_org(p_task uuid) returns uuid
language sql stable security definer set search_path = public as $$ select org_id from public.tasks where id = p_task; $$;

create or replace function public.is_task_assignee(p_task uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.task_assignees a where a.task_id = p_task and a.user_id = auth.uid());
$$;

create or replace function public.create_task(p_org uuid, p jsonb, p_assignees uuid[]) returns public.tasks
language plpgsql security definer set search_path = public as $$
declare t public.tasks; n int;
begin
  if not public.has_org_perm(p_org, 'tasks') then raise exception 'FORBIDDEN'; end if;
  if length(trim(coalesce(p->>'title', ''))) < 2 then raise exception 'TITLE_REQUIRED'; end if;
  if coalesce(array_length(p_assignees, 1), 0) = 0 then raise exception 'NO_ASSIGNEES'; end if;
  if array_length(p_assignees, 1) > 2000 then raise exception 'TOO_MANY_ROWS'; end if;
  insert into public.tasks (org_id, title, description, priority, due_at, attachments, event_id, created_by)
  values (p_org, trim(p->>'title'), nullif(trim(p->>'description'), ''), coalesce(nullif(p->>'priority', ''), 'normal'),
          nullif(p->>'due_at', '')::timestamptz, coalesce(p->'attachments', '[]'::jsonb),
          (select id from public.events where id = nullif(p->>'event_id', '')::uuid and org_id = p_org), auth.uid())
  returning * into t;
  insert into public.task_assignees (task_id, user_id)
  select t.id, m.user_id from public.organization_members m
  where m.org_id = p_org and m.status = 'active' and m.user_id = any(p_assignees)
  on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'NO_ASSIGNEES'; end if;
  insert into public.notifications (user_id, org_id, title, body, link)
  select a.user_id, p_org, 'task_assigned', t.title, '/org/' || p_org || '/tasks/' || t.id
  from public.task_assignees a where a.task_id = t.id and a.user_id <> auth.uid();
  perform public.log_action(p_org, 'task.created', 'task', t.id, jsonb_build_object('title', t.title, 'assignees', n));
  return t;
end $$;

create or replace function public.update_task(p_id uuid, p jsonb, p_add uuid[] default null) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_id for update;
  if not found or not public.has_org_perm(t.org_id, 'tasks') then raise exception 'FORBIDDEN'; end if;
  update public.tasks set
    title = coalesce(nullif(trim(p->>'title'), ''), title),
    description = case when p ? 'description' then nullif(trim(p->>'description'), '') else description end,
    priority = coalesce(nullif(p->>'priority', ''), priority),
    due_at = case when p ? 'due_at' then nullif(p->>'due_at', '')::timestamptz else due_at end,
    status = case when p->>'status' in ('open','closed','cancelled') then p->>'status' else status end
  where id = p_id;
  if coalesce(array_length(p_add, 1), 0) > 0 then
    with added as (
      insert into public.task_assignees (task_id, user_id)
      select p_id, m.user_id from public.organization_members m
      where m.org_id = t.org_id and m.status = 'active' and m.user_id = any(p_add)
      on conflict do nothing returning user_id)
    insert into public.notifications (user_id, org_id, title, body, link)
    select user_id, t.org_id, 'task_assigned', t.title, '/org/' || t.org_id || '/tasks/' || t.id from added;
  end if;
  if p->>'status' = 'cancelled' and t.status <> 'cancelled' then
    insert into public.notifications (user_id, org_id, title, body, link)
    select a.user_id, t.org_id, 'task_cancelled', t.title, '/org/' || t.org_id || '/tasks/' || t.id
    from public.task_assignees a where a.task_id = t.id and a.status <> 'approved';
  end if;
end $$;

create or replace function public.start_task(p_task uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.task_assignees set status = 'in_progress', updated_at = now()
   where task_id = p_task and user_id = auth.uid() and status in ('assigned','revision')
     and exists (select 1 from public.tasks t where t.id = p_task and t.status = 'open');
end $$;

create or replace function public.submit_task(p_task uuid, p_note text, p_attachments jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare t public.tasks; a public.task_assignees; sid uuid; who text;
begin
  select * into t from public.tasks where id = p_task;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into a from public.task_assignees where task_id = p_task and user_id = auth.uid() for update;
  if not found or not public.is_org_member(t.org_id) then raise exception 'FORBIDDEN'; end if;
  if t.status <> 'open' then raise exception 'TASK_CLOSED'; end if;
  if a.status = 'approved' then raise exception 'ALREADY_APPROVED'; end if;
  if nullif(trim(p_note), '') is null and coalesce(jsonb_array_length(p_attachments), 0) = 0 then
    raise exception 'EMPTY_SUBMISSION';
  end if;
  if not public.valid_attachments(t.org_id, coalesce(p_attachments, '[]'::jsonb)) then raise exception 'BAD_ATTACHMENT'; end if;
  insert into public.task_submissions (task_id, user_id, note, attachments)
  values (p_task, auth.uid(), nullif(trim(p_note), ''), coalesce(p_attachments, '[]'::jsonb))
  returning id into sid;
  update public.task_assignees set status = 'submitted', updated_at = now() where task_id = p_task and user_id = auth.uid();
  select full_name into who from public.profiles where id = auth.uid();
  if t.created_by is not null and t.created_by <> auth.uid() and exists (
       select 1 from public.organization_members m where m.org_id = t.org_id and m.user_id = t.created_by and m.status = 'active') then
    perform public.notify(t.created_by, t.org_id, 'task_submitted', who || ' · ' || t.title, '/org/' || t.org_id || '/tasks/' || t.id);
  else
    perform public.notify_org_admins(t.org_id, 'tasks', 'task_submitted', who || ' · ' || t.title,
                                     '/org/' || t.org_id || '/tasks/' || t.id);
  end if;
  return sid;
end $$;

create or replace function public.review_task_submission(p_sub uuid, p_decision text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.task_submissions; t public.tasks;
begin
  select * into s from public.task_submissions where id = p_sub for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into t from public.tasks where id = s.task_id;
  if not public.has_org_perm(t.org_id, 'tasks') then raise exception 'FORBIDDEN'; end if;
  if p_decision not in ('approved','revision') then raise exception 'BAD_DECISION'; end if;
  if s.review_status <> 'pending' then raise exception 'ALREADY_DECIDED'; end if;
  update public.task_submissions set review_status = p_decision, review_note = nullif(trim(p_note), ''),
         reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_sub;
  update public.task_assignees set status = p_decision, updated_at = now() where task_id = s.task_id and user_id = s.user_id;
  perform public.notify(s.user_id, t.org_id, 'task_' || p_decision, t.title, '/org/' || t.org_id || '/tasks/' || t.id);
end $$;

-- ---------------------------------------------------------------------
-- 9. Volunteers
-- ---------------------------------------------------------------------
create table public.volunteers (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations(id) on delete cascade,
  user_id           uuid not null references public.profiles(id) on delete cascade,
  skills            text[] not null default '{}',
  availability      text check (availability is null or availability in ('weekdays','weekends','evenings','full_time','on_call')),
  days_per_month    int check (days_per_month is null or days_per_month between 0 and 31),
  area_state        text,
  area_district     text,
  area_block        text,
  about             text check (about is null or length(about) <= 2000),
  emergency_contact text,
  status            text not null default 'pending' check (status in ('pending','active','inactive','rejected')),
  review_note       text,
  reviewed_by       uuid references public.profiles(id) on delete set null,
  reviewed_at       timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (org_id, user_id)
);
create trigger t_volunteers_touch before update on public.volunteers for each row execute function public.touch_updated_at();

create table public.volunteer_logs (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  volunteer_id uuid not null references public.volunteers(id) on delete cascade,
  work_date    date not null default current_date,
  hours        numeric(5,2) not null check (hours > 0 and hours <= 24),
  activity     text not null check (length(trim(activity)) between 2 and 1000),
  event_id     uuid references public.events(id) on delete set null,
  status       text not null default 'pending' check (status in ('pending','approved','rejected')),
  review_note  text,
  reviewed_by  uuid references public.profiles(id) on delete set null,
  reviewed_at  timestamptz,
  logged_by    uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index on public.volunteer_logs(volunteer_id, work_date desc);
create index on public.volunteer_logs(org_id, status);

create or replace function public.is_own_volunteer(p_vol uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.volunteers v where v.id = p_vol and v.user_id = auth.uid());
$$;

create or replace function public.register_volunteer(p_org uuid, p jsonb) returns public.volunteers
language plpgsql security definer set search_path = public as $$
declare v public.volunteers; who text; was text;
begin
  if not public.is_org_member(p_org) then raise exception 'FORBIDDEN'; end if;
  select status into was from public.volunteers where org_id = p_org and user_id = auth.uid();
  insert into public.volunteers (org_id, user_id, skills, availability, days_per_month, area_state, area_district, area_block,
                                 about, emergency_contact)
  values (p_org, auth.uid(),
          coalesce(array(select left(trim(x), 60) from jsonb_array_elements_text(coalesce(p->'skills', '[]'::jsonb)) x
                         where trim(x) <> '' limit 20), '{}'),
          nullif(p->>'availability', ''), nullif(p->>'days_per_month', '')::int,
          nullif(trim(p->>'area_state'), ''), nullif(trim(p->>'area_district'), ''), nullif(trim(p->>'area_block'), ''),
          nullif(trim(p->>'about'), ''), nullif(trim(p->>'emergency_contact'), ''))
  on conflict (org_id, user_id) do update set
    skills = excluded.skills, availability = excluded.availability, days_per_month = excluded.days_per_month,
    area_state = excluded.area_state, area_district = excluded.area_district, area_block = excluded.area_block,
    about = excluded.about, emergency_contact = excluded.emergency_contact,
    status = case when volunteers.status in ('rejected','inactive') then 'pending' else volunteers.status end
  returning * into v;
  if was is null or was in ('rejected','inactive') then
    select full_name into who from public.profiles where id = auth.uid();
    perform public.notify_org_admins(p_org, 'volunteers', 'volunteer_new', who, '/org/' || p_org || '/volunteers');
  end if;
  return v;
end $$;

create or replace function public.review_volunteer(p_id uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v public.volunteers;
begin
  select * into v from public.volunteers where id = p_id for update;
  if not found or not public.has_org_perm(v.org_id, 'volunteers') then raise exception 'FORBIDDEN'; end if;
  if p_status not in ('active','inactive','rejected','pending') then raise exception 'BAD_STATUS'; end if;
  update public.volunteers set status = p_status, review_note = nullif(trim(p_note), ''), reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_id;
  if p_status <> v.status then
    perform public.notify(v.user_id, v.org_id, 'volunteer_' || p_status, null, '/org/' || v.org_id || '/volunteers');
  end if;
end $$;

-- A volunteer logs their own hours (approved later); managers may log for a volunteer (approved at once).
create or replace function public.log_volunteer_hours(p_org uuid, p jsonb) returns public.volunteer_logs
language plpgsql security definer set search_path = public as $$
declare v public.volunteers; l public.volunteer_logs; mgr boolean := public.has_org_perm(p_org, 'volunteers'); d date;
begin
  if nullif(p->>'volunteer_id', '') is not null then
    if not mgr then raise exception 'FORBIDDEN'; end if;
    select * into v from public.volunteers where id = (p->>'volunteer_id')::uuid and org_id = p_org;
  else
    select * into v from public.volunteers where org_id = p_org and user_id = auth.uid();
    mgr := false;
  end if;
  if not found or v.status <> 'active' or not public.member_in_scope(p_org, v.user_id, null, null, null) then
    raise exception 'NOT_ACTIVE_VOLUNTEER';
  end if;
  d := coalesce(nullif(p->>'work_date', '')::date, current_date);
  if d > current_date or d < current_date - 90 then raise exception 'BAD_DATE'; end if;
  insert into public.volunteer_logs (org_id, volunteer_id, work_date, hours, activity, event_id, status, reviewed_by, reviewed_at)
  values (p_org, v.id, d, (p->>'hours')::numeric, trim(p->>'activity'),
          (select id from public.events where id = nullif(p->>'event_id', '')::uuid and org_id = p_org),
          case when mgr then 'approved' else 'pending' end,
          case when mgr then auth.uid() end, case when mgr then now() end)
  returning * into l;
  return l;
end $$;

create or replace function public.review_volunteer_log(p_id uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare l public.volunteer_logs; v public.volunteers;
begin
  select * into l from public.volunteer_logs where id = p_id for update;
  if not found or not public.has_org_perm(l.org_id, 'volunteers') then raise exception 'FORBIDDEN'; end if;
  if p_status not in ('approved','rejected') then raise exception 'BAD_STATUS'; end if;
  update public.volunteer_logs set status = p_status, review_note = nullif(trim(p_note), ''), reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_id;
  select * into v from public.volunteers where id = l.volunteer_id;
  if p_status = 'rejected' then
    perform public.notify(v.user_id, l.org_id, 'volunteer_log_rejected', to_char(l.work_date, 'DD-MM-YYYY') || ' · ' || l.hours || 'h',
                          '/org/' || l.org_id || '/volunteers');
  end if;
end $$;

-- Hours and days per volunteer. Managers see everyone; others see only themselves.
create or replace function public.volunteer_summary(p_org uuid) returns table (
  volunteer_id uuid, user_id uuid, full_name text, photo_url text, member_code text, designation text,
  status text, skills text[], availability text, days_per_month int, area_state text, area_district text, area_block text,
  about text, emergency_contact text, created_at timestamptz,
  hours numeric, days bigint, pending_logs bigint, first_day date, last_day date)
language sql stable security definer set search_path = public as $$
  select v.id, v.user_id, p.full_name, p.photo_url, m.member_code, m.designation,
         v.status, v.skills, v.availability, v.days_per_month, v.area_state, v.area_district, v.area_block,
         v.about, case when public.has_org_perm(p_org, 'volunteers') or v.user_id = auth.uid() then v.emergency_contact end,
         v.created_at,
         coalesce(sum(l.hours) filter (where l.status = 'approved'), 0),
         count(distinct l.work_date) filter (where l.status = 'approved'),
         count(*) filter (where l.status = 'pending'),
         min(l.work_date) filter (where l.status = 'approved'), max(l.work_date) filter (where l.status = 'approved')
  from public.volunteers v
  join public.profiles p on p.id = v.user_id
  left join public.organization_members m on m.org_id = v.org_id and m.user_id = v.user_id
  left join public.volunteer_logs l on l.volunteer_id = v.id
  where v.org_id = p_org and (public.has_org_perm(p_org, 'volunteers') or v.user_id = auth.uid())
  group by v.id, p.full_name, p.photo_url, m.member_code, m.designation
  order by case v.status when 'pending' then 0 when 'active' then 1 else 2 end, p.full_name;
$$;

-- ---------------------------------------------------------------------
-- 10. Public website for each organization
-- ---------------------------------------------------------------------
create table public.org_sites (
  org_id     uuid primary key references public.organizations(id) on delete cascade,
  slug       text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  enabled    boolean not null default false,
  tagline    text check (tagline is null or length(tagline) <= 200),
  hero_title text check (hero_title is null or length(hero_title) <= 200),
  hero_text  text check (hero_text is null or length(hero_text) <= 1000),
  about      text check (about is null or length(about) <= 10000),
  sections   jsonb not null default '{"about":true,"team":true,"news":true,"events":true,"gallery":true,"contact":true,"join":true}'::jsonb,
  whatsapp   text check (whatsapp is null or whatsapp ~ '^[0-9]{10,13}$'),
  map_url    text check (map_url is null or map_url ~* '^https://'),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

create table public.site_posts (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  title      text not null check (length(trim(title)) between 2 and 200),
  body       text check (body is null or length(body) <= 20000),
  image_url  text check (image_url is null or image_url ~* '^https://'),
  published  boolean not null default true,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.site_posts(org_id, created_at desc);
create trigger t_site_posts_touch before update on public.site_posts for each row execute function public.touch_updated_at();

create table public.site_gallery (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  image_url  text not null check (image_url ~* '^https://'),
  caption    text check (caption is null or length(caption) <= 300),
  sort       int not null default 100,
  created_at timestamptz not null default now()
);
create index on public.site_gallery(org_id, sort, created_at desc);

create or replace function public.reserved_slug(p text) returns boolean
language sql immutable as $$
  select p in ('admin','nexora','login','register','join','verify','super','api','www','app','help','support',
               'privacy','terms','delete-account','settings','official','site');
$$;

create or replace function public.check_slug(p_org uuid, p_slug text) returns boolean
language sql stable security definer set search_path = public as $$
  select lower(trim(p_slug)) ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' and not public.reserved_slug(lower(trim(p_slug)))
     and not exists (select 1 from public.org_sites s where s.slug = lower(trim(p_slug)) and s.org_id <> p_org);
$$;

create or replace function public.save_site(p_org uuid, p jsonb) returns public.org_sites
language plpgsql security definer set search_path = public as $$
declare s public.org_sites; sl text := lower(trim(coalesce(p->>'slug', '')));
begin
  if not public.has_org_perm(p_org, 'website') then raise exception 'FORBIDDEN'; end if;
  if not public.check_slug(p_org, sl) then raise exception 'SLUG_TAKEN'; end if;
  insert into public.org_sites (org_id, slug, enabled, tagline, hero_title, hero_text, about, sections, whatsapp, map_url, updated_by)
  values (p_org, sl, coalesce((p->>'enabled')::boolean, false), nullif(trim(p->>'tagline'), ''),
          nullif(trim(p->>'hero_title'), ''), nullif(trim(p->>'hero_text'), ''), nullif(trim(p->>'about'), ''),
          coalesce(p->'sections', '{"about":true,"team":true,"news":true,"events":true,"gallery":true,"contact":true,"join":true}'::jsonb),
          nullif(regexp_replace(coalesce(p->>'whatsapp', ''), '\D', '', 'g'), ''), nullif(trim(p->>'map_url'), ''), auth.uid())
  on conflict (org_id) do update set
    slug = excluded.slug, enabled = excluded.enabled, tagline = excluded.tagline, hero_title = excluded.hero_title,
    hero_text = excluded.hero_text, about = excluded.about, sections = excluded.sections, whatsapp = excluded.whatsapp,
    map_url = excluded.map_url, updated_at = now(), updated_by = auth.uid()
  returning * into s;
  perform public.log_action(p_org, 'website.saved', 'organization', p_org, jsonb_build_object('slug', sl, 'enabled', s.enabled));
  return s;
end $$;

create or replace function public.set_member_website(p_member uuid, p_show boolean, p_order int) returns void
language plpgsql security definer set search_path = public as $$
declare m public.organization_members;
begin
  select * into m from public.organization_members where id = p_member;
  if not found or not public.has_org_perm(m.org_id, 'website') then raise exception 'FORBIDDEN'; end if;
  update public.organization_members set show_on_website = coalesce(p_show, false), website_order = coalesce(p_order, 100)
   where id = p_member;
end $$;

-- Everything the public site shows. Only for enabled sites of organizations that are active.
create or replace function public.public_site(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'site', to_jsonb(s) - 'updated_by',
    'org', jsonb_build_object(
      'id', o.id, 'org_code', o.org_code, 'name', o.name, 'org_type', o.org_type, 'purpose', o.purpose,
      'description', o.description, 'mission', o.mission, 'vision', o.vision, 'founder_name', o.founder_name,
      'contact_phone', o.contact_phone, 'contact_email', o.contact_email, 'state', o.state, 'district', o.district,
      'address', o.address, 'website', o.website, 'social_links', o.social_links, 'logo_url', o.logo_url,
      'cover_url', o.cover_url, 'brand_color', o.brand_color, 'status', o.status,
      'accepting', public.org_accepting(o.status), 'created_at', o.created_at,
      'members', (select count(*) from public.organization_members x where x.org_id = o.id and x.status = 'active')),
    'team', (select coalesce(jsonb_agg(jsonb_build_object(
               'name', p.full_name, 'photo_url', p.photo_url, 'designation', m.designation, 'level', m.level,
               'state', m.state, 'district', m.district) order by m.website_order, p.full_name), '[]'::jsonb)
             from public.organization_members m join public.profiles p on p.id = m.user_id
             where m.org_id = o.id and m.status = 'active' and m.show_on_website),
    'posts', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'body', x.body,
                                                           'image_url', x.image_url, 'created_at', x.created_at)
                                        order by x.created_at desc), '[]'::jsonb)
              from (select * from public.site_posts where org_id = o.id and published order by created_at desc limit 30) x),
    'gallery', (select coalesce(jsonb_agg(jsonb_build_object('image_url', g.image_url, 'caption', g.caption)
                                          order by g.sort, g.created_at desc), '[]'::jsonb)
                from (select * from public.site_gallery where org_id = o.id order by sort, created_at desc limit 60) g),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('title', e.title, 'description', e.description, 'kind', e.kind,
                                                            'mode', e.mode, 'venue', e.venue, 'starts_at', e.starts_at,
                                                            'ends_at', e.ends_at, 'status', e.status)
                                         order by e.starts_at), '[]'::jsonb)
               from (select * from public.events where org_id = o.id and show_on_website and status <> 'cancelled'
                       and starts_at > now() - interval '180 days' order by starts_at desc limit 20) e))
  from public.org_sites s join public.organizations o on o.id = s.org_id
  where s.slug = lower(trim(p_slug)) and s.enabled and public.org_accepting(o.status);
$$;

-- ---------------------------------------------------------------------
-- 11. Home screen counts for the organization tabs
-- ---------------------------------------------------------------------
create or replace function public.org_home_counts(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); res jsonb;
begin
  if not public.is_org_member(p_org) then return '{}'::jsonb; end if;
  res := jsonb_build_object(
    'notices_unread', (select count(*) from public.notices n
                       where n.org_id = p_org and (n.expires_at is null or n.expires_at > now())
                         and public.member_in_scope(p_org, uid, n.target_level, n.target_state, n.target_district)
                         and not exists (select 1 from public.notice_reads nr where nr.notice_id = n.id and nr.user_id = uid)),
    'surveys_open', (select count(*) from public.surveys s
                     where s.org_id = p_org and s.status = 'open' and (s.closes_at is null or s.closes_at > now())
                       and public.member_in_scope(p_org, uid, s.target_level, s.target_state, s.target_district)
                       and not exists (select 1 from public.survey_responses x where x.survey_id = s.id and x.user_id = uid)),
    'events_upcoming', (select count(*) from public.events e
                        where e.org_id = p_org and e.status = 'scheduled' and coalesce(e.ends_at, e.starts_at) > now()
                          and (public.has_org_perm(p_org, 'meetings')
                               or public.member_in_scope(p_org, uid, e.target_level, e.target_state, e.target_district))),
    'tasks_mine', (select count(*) from public.task_assignees a join public.tasks t on t.id = a.task_id
                   where t.org_id = p_org and a.user_id = uid and t.status = 'open'
                     and a.status in ('assigned','in_progress','revision')),
    'tasks_to_review', case when public.has_org_perm(p_org, 'tasks') then
                         (select count(*) from public.task_submissions s join public.tasks t on t.id = s.task_id
                          where t.org_id = p_org and s.review_status = 'pending') else 0 end,
    'volunteers_pending', case when public.has_org_perm(p_org, 'volunteers') then
                            (select count(*) from public.volunteers where org_id = p_org and status = 'pending')
                            + (select count(*) from public.volunteer_logs where org_id = p_org and status = 'pending') else 0 end,
    'feedback_open', case when public.has_org_perm(p_org, 'notices') then
                       (select count(*) from public.feedback where org_id = p_org and status = 'open') else 0 end);
  return res;
end $$;

-- Volunteer managers may write the organization's volunteer policy.
create or replace function public.set_volunteer_policy(p_org uuid, p_text text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_org_perm(p_org, 'volunteers') then raise exception 'FORBIDDEN'; end if;
  update public.organizations set volunteer_policy = nullif(trim(p_text), '') where id = p_org;
end $$;

-- ---------------------------------------------------------------------
-- 12. File storage: org-media (private) and website images
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('org-media', 'org-media', false, 26214400,
        array['image/png','image/jpeg','image/webp','image/gif','application/pdf','video/mp4','video/webm','video/quicktime',
              'audio/mpeg','audio/mp4','audio/ogg','audio/webm','audio/aac','text/plain','text/csv',
              'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation'])
on conflict (id) do nothing;

create or replace function public.storage_org_member(p_folder text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return public.is_org_member(p_folder::uuid);
exception when others then
  return false;
end $$;

create policy nexora_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'org-media' and public.storage_org_member((storage.foldername(name))[1]));
create policy nexora_media_select on storage.objects for select to authenticated
  using (bucket_id = 'org-media' and (public.storage_org_member((storage.foldername(name))[1]) or public.is_super_admin()));
create policy nexora_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'org-media' and (owner = auth.uid() or public.storage_org_perm((storage.foldername(name))[1], 'settings')));

-- Website editors may upload pictures under public-assets/o/<org_id>/site/
create policy nexora_assets_site_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'public-assets' and (storage.foldername(name))[1] = 'o' and (storage.foldername(name))[3] = 'site'
              and public.storage_org_perm((storage.foldername(name))[2], 'website'));
create policy nexora_assets_site_delete on storage.objects for delete to authenticated
  using (bucket_id = 'public-assets' and (storage.foldername(name))[1] = 'o' and (storage.foldername(name))[3] = 'site'
         and public.storage_org_perm((storage.foldername(name))[2], 'website'));

-- People may remove chat files they sent themselves (used when an account is deleted).
create policy nexora_chat_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'chat-media' and owner = auth.uid());

-- ---------------------------------------------------------------------
-- 13. Row Level Security
-- ---------------------------------------------------------------------
alter table public.platform_settings  enable row level security;
alter table public.account_deletions  enable row level security;
alter table public.push_tokens        enable row level security;
alter table public.notices            enable row level security;
alter table public.notice_reads       enable row level security;
alter table public.surveys            enable row level security;
alter table public.survey_responses   enable row level security;
alter table public.feedback           enable row level security;
alter table public.events             enable row level security;
alter table public.event_secrets      enable row level security;
alter table public.event_participants enable row level security;
alter table public.event_photos       enable row level security;
alter table public.tasks              enable row level security;
alter table public.task_assignees     enable row level security;
alter table public.task_submissions   enable row level security;
alter table public.volunteers         enable row level security;
alter table public.volunteer_logs     enable row level security;
alter table public.org_sites          enable row level security;
alter table public.site_posts         enable row level security;
alter table public.site_gallery       enable row level security;

create policy push_select on public.push_tokens for select to authenticated using (user_id = auth.uid());
create policy deletions_select on public.account_deletions for select to authenticated using (public.is_super_admin());

create policy notices_select on public.notices for select to authenticated
  using (public.has_org_perm(org_id, 'notices')
         or public.member_in_scope(org_id, auth.uid(), target_level, target_state, target_district));
create policy notice_reads_select on public.notice_reads for select to authenticated
  using (user_id = auth.uid()
         or public.has_org_perm((select n.org_id from public.notices n where n.id = notice_id), 'notices'));

create policy surveys_select on public.surveys for select to authenticated
  using (public.has_org_perm(org_id, 'notices')
         or public.member_in_scope(org_id, auth.uid(), target_level, target_state, target_district));
create policy survey_responses_select on public.survey_responses for select to authenticated using (user_id = auth.uid());

create policy feedback_select on public.feedback for select to authenticated using (user_id = auth.uid());

create policy events_select on public.events for select to authenticated
  using (public.has_org_perm(org_id, 'meetings')
         or public.member_in_scope(org_id, auth.uid(), target_level, target_state, target_district));
create policy event_participants_select on public.event_participants for select to authenticated
  using (user_id = auth.uid() or public.has_org_perm(public.event_org(event_id), 'meetings'));
create policy event_photos_select on public.event_photos for select to authenticated
  using (public.can_see_event(event_id));
create policy event_photos_insert on public.event_photos for insert to authenticated
  with check (public.has_org_perm(org_id, 'meetings') and org_id = public.event_org(event_id) and uploaded_by = auth.uid());
create policy event_photos_delete on public.event_photos for delete to authenticated
  using (public.has_org_perm(org_id, 'meetings'));

create policy tasks_select on public.tasks for select to authenticated
  using (public.has_org_perm(org_id, 'tasks') or (public.is_task_assignee(id) and public.is_org_member(org_id)));
create policy task_assignees_select on public.task_assignees for select to authenticated
  using (user_id = auth.uid() or public.has_org_perm(public.task_org(task_id), 'tasks'));
create policy task_submissions_select on public.task_submissions for select to authenticated
  using (user_id = auth.uid() or public.has_org_perm(public.task_org(task_id), 'tasks'));

create policy volunteers_select on public.volunteers for select to authenticated
  using (user_id = auth.uid() or public.has_org_perm(org_id, 'volunteers'));
create policy volunteer_logs_select on public.volunteer_logs for select to authenticated
  using (public.is_own_volunteer(volunteer_id) or public.has_org_perm(org_id, 'volunteers'));

create policy org_sites_select on public.org_sites for select to authenticated
  using (public.is_org_member(org_id) or public.is_super_admin());
create policy site_posts_select on public.site_posts for select to authenticated using (public.is_org_member(org_id));
create policy site_posts_insert on public.site_posts for insert to authenticated
  with check (public.has_org_perm(org_id, 'website') and created_by = auth.uid());
create policy site_posts_update on public.site_posts for update to authenticated
  using (public.has_org_perm(org_id, 'website')) with check (public.has_org_perm(org_id, 'website'));
create policy site_posts_delete on public.site_posts for delete to authenticated using (public.has_org_perm(org_id, 'website'));
create policy site_gallery_select on public.site_gallery for select to authenticated using (public.is_org_member(org_id));
create policy site_gallery_insert on public.site_gallery for insert to authenticated with check (public.has_org_perm(org_id, 'website'));
create policy site_gallery_update on public.site_gallery for update to authenticated
  using (public.has_org_perm(org_id, 'website')) with check (public.has_org_perm(org_id, 'website'));
create policy site_gallery_delete on public.site_gallery for delete to authenticated using (public.has_org_perm(org_id, 'website'));

-- ---------------------------------------------------------------------
-- 14. Privileges
-- ---------------------------------------------------------------------
revoke all on public.platform_settings, public.account_deletions, public.push_tokens, public.notices, public.notice_reads,
              public.surveys, public.survey_responses, public.feedback, public.events, public.event_secrets,
              public.event_participants, public.event_photos, public.tasks, public.task_assignees, public.task_submissions,
              public.volunteers, public.volunteer_logs, public.org_sites, public.site_posts, public.site_gallery
  from anon, authenticated;
grant select on public.account_deletions, public.push_tokens, public.notices, public.notice_reads, public.surveys,
                public.survey_responses, public.feedback, public.events, public.event_participants, public.event_photos,
                public.tasks, public.task_assignees, public.task_submissions, public.volunteers, public.volunteer_logs,
                public.org_sites, public.site_posts, public.site_gallery
  to authenticated;
grant insert (event_id, org_id, path, caption, uploaded_by), delete on public.event_photos to authenticated;
grant insert (org_id, title, body, image_url, published, created_by), update (title, body, image_url, published), delete
  on public.site_posts to authenticated;
grant insert (org_id, image_url, caption, sort), update (caption, sort), delete on public.site_gallery to authenticated;
grant update (volunteer_policy) on public.organizations to authenticated;

revoke execute on function
  public.valid_attachments(uuid, jsonb), public.member_in_scope(uuid, uuid, text, text, text),
  public.notify_scope(uuid, text, text, text, text, text, text, uuid), public.digits10(text),
  public.send_event_reminders(), public.reserved_slug(text), public.event_org(uuid), public.task_org(uuid),
  public.can_see_event(uuid), public.is_task_assignee(uuid), public.is_own_volunteer(uuid), public.storage_org_member(text),
  public.update_member(uuid, jsonb), public.set_member_role(uuid, public.member_role, text[]), public.transfer_ownership(uuid),
  public.org_team(uuid), public.bulk_create_invites(uuid, jsonb, text, int), public.invitation_info(text),
  public.submit_application(text, text, text, jsonb), public.platform_info(), public.update_platform_settings(jsonb),
  public.my_deletion_blockers(), public.my_media_paths(), public.delete_my_account(text),
  public.register_push_token(text, text), public.unregister_push_token(text),
  public.save_notice(uuid, uuid, jsonb), public.delete_notice(uuid), public.mark_notice_read(uuid),
  public.create_survey(uuid, jsonb), public.close_survey(uuid, boolean), public.submit_survey(uuid, jsonb),
  public.survey_results(uuid), public.submit_feedback(uuid, jsonb), public.org_feedback(uuid),
  public.reply_feedback(uuid, text, text), public.save_event(uuid, uuid, jsonb), public.cancel_event(uuid, text),
  public.delete_event(uuid), public.rsvp_event(uuid, text), public.event_checkin_code(uuid), public.checkin_event(uuid, text),
  public.mark_attendance(uuid, uuid[], boolean), public.save_minutes(uuid, text), public.event_summary(uuid),
  public.event_people(uuid), public.create_task(uuid, jsonb, uuid[]), public.update_task(uuid, jsonb, uuid[]),
  public.start_task(uuid), public.submit_task(uuid, text, jsonb), public.review_task_submission(uuid, text, text),
  public.register_volunteer(uuid, jsonb), public.review_volunteer(uuid, text, text), public.log_volunteer_hours(uuid, jsonb),
  public.review_volunteer_log(uuid, text, text), public.volunteer_summary(uuid), public.check_slug(uuid, text),
  public.save_site(uuid, jsonb), public.set_member_website(uuid, boolean, int), public.public_site(text),
  public.org_home_counts(uuid), public.set_volunteer_policy(uuid, text)
  from public, anon, authenticated;

-- Helpers used inside RLS policies must be callable by signed-in users.
grant execute on function
  public.valid_attachments(uuid, jsonb), public.member_in_scope(uuid, uuid, text, text, text), public.event_org(uuid),
  public.task_org(uuid), public.can_see_event(uuid), public.is_task_assignee(uuid), public.is_own_volunteer(uuid),
  public.storage_org_member(text), public.digits10(text), public.reserved_slug(text)
  to authenticated;

grant execute on function
  public.update_member(uuid, jsonb), public.set_member_role(uuid, public.member_role, text[]), public.transfer_ownership(uuid),
  public.org_team(uuid), public.bulk_create_invites(uuid, jsonb, text, int),
  public.submit_application(text, text, text, jsonb), public.update_platform_settings(jsonb),
  public.my_deletion_blockers(), public.my_media_paths(), public.delete_my_account(text),
  public.register_push_token(text, text), public.unregister_push_token(text),
  public.save_notice(uuid, uuid, jsonb), public.delete_notice(uuid), public.mark_notice_read(uuid),
  public.create_survey(uuid, jsonb), public.close_survey(uuid, boolean), public.submit_survey(uuid, jsonb),
  public.survey_results(uuid), public.submit_feedback(uuid, jsonb), public.org_feedback(uuid),
  public.reply_feedback(uuid, text, text), public.save_event(uuid, uuid, jsonb), public.cancel_event(uuid, text),
  public.delete_event(uuid), public.rsvp_event(uuid, text), public.event_checkin_code(uuid), public.checkin_event(uuid, text),
  public.mark_attendance(uuid, uuid[], boolean), public.save_minutes(uuid, text), public.event_summary(uuid),
  public.event_people(uuid), public.create_task(uuid, jsonb, uuid[]), public.update_task(uuid, jsonb, uuid[]),
  public.start_task(uuid), public.submit_task(uuid, text, jsonb), public.review_task_submission(uuid, text, text),
  public.register_volunteer(uuid, jsonb), public.review_volunteer(uuid, text, text), public.log_volunteer_hours(uuid, jsonb),
  public.review_volunteer_log(uuid, text, text), public.volunteer_summary(uuid), public.check_slug(uuid, text),
  public.save_site(uuid, jsonb), public.set_member_website(uuid, boolean, int), public.org_home_counts(uuid),
  public.set_volunteer_policy(uuid, text)
  to authenticated;

grant execute on function public.invitation_info(text), public.platform_info(), public.public_site(text) to anon, authenticated;
