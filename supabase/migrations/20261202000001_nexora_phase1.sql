-- =====================================================================
-- NEXORA · Phase 1 · Core platform schema
-- Users, organizations, membership, ID cards, letters, QR codes,
-- notifications, audit logs. No financial tables by design.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------
create type public.org_status    as enum ('pending_review','verified','unverified','more_info_required','rejected','suspended');
create type public.member_role   as enum ('owner','admin','member');
create type public.member_status as enum ('active','suspended','removed');
create type public.app_status    as enum ('pending','approved','rejected','more_info_required','withdrawn');
create type public.record_status as enum ('valid','revoked');

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table public.profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  full_name      text not null default '',
  mobile         text,
  email          text,
  photo_url      text,
  dob            date,
  gender         text,
  address        text,
  state          text,
  district       text,
  education      text,
  profession     text,
  language       text not null default 'hi',
  is_super_admin boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create sequence public.org_code_seq;

create table public.organizations (
  id                    uuid primary key default gen_random_uuid(),
  org_code              text not null unique,
  name                  text not null check (length(trim(name)) between 2 and 150),
  org_type              text not null,
  purpose               text,
  description           text,
  mission               text,
  vision                text,
  founder_name          text,
  contact_phone         text,
  contact_email         text,
  state                 text,
  district              text,
  address               text,
  website               text,
  social_links          jsonb not null default '{}'::jsonb,
  logo_url              text,
  cover_url             text,
  signatory_name        text,
  signatory_designation text,
  signature_url         text,
  brand_color           text not null default '#1f3a93',
  has_documents         boolean not null default false,
  status                public.org_status not null default 'pending_review',
  review_note           text,
  reviewed_by           uuid references public.profiles(id),
  reviewed_at           timestamptz,
  created_by            uuid not null references public.profiles(id),
  member_seq            int not null default 0,
  app_seq               int not null default 0,
  card_seq              int not null default 0,
  doc_seq               int not null default 0,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table public.organization_documents (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  doc_type    text not null,
  file_name   text,
  file_path   text not null,
  uploaded_by uuid not null default auth.uid() references public.profiles(id),
  created_at  timestamptz not null default now()
);

create table public.organization_members (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  member_code text not null unique,
  role        public.member_role not null default 'member',
  permissions text[] not null default '{}',
  designation text,
  department  text,
  state       text,
  district    text,
  status      public.member_status not null default 'active',
  joined_at   timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (org_id, user_id)
);
create unique index one_owner_per_org on public.organization_members(org_id) where role = 'owner';
create index on public.organization_members(user_id);

create table public.organization_invitations (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  code       text not null unique default upper(encode(extensions.gen_random_bytes(5), 'hex')),
  label      text,
  expires_at timestamptz,
  max_uses   int check (max_uses is null or max_uses > 0),
  use_count  int not null default 0,
  is_active  boolean not null default true,
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.membership_applications (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  user_id        uuid not null references public.profiles(id) on delete cascade,
  application_no text not null unique,
  invitation_id  uuid references public.organization_invitations(id) on delete set null,
  message        text,
  details        jsonb not null default '{}'::jsonb,
  status         public.app_status not null default 'pending',
  admin_note     text,
  reviewed_by    uuid references public.profiles(id),
  reviewed_at    timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index one_open_app on public.membership_applications(org_id, user_id)
  where status in ('pending','more_info_required');
create index on public.membership_applications(org_id, status);

create table public.id_cards (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  member_id     uuid not null references public.organization_members(id) on delete cascade,
  card_type     text not null default 'member',
  card_no       text not null unique,
  verify_code   text not null unique,
  issue_date    date not null default current_date,
  expiry_date   date,
  snapshot      jsonb not null,
  status        public.record_status not null default 'valid',
  revoke_reason text,
  issued_by     uuid references public.profiles(id),
  created_at    timestamptz not null default now(),
  revoked_at    timestamptz
);
create index on public.id_cards(member_id);

create table public.document_templates (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  doc_type   text not null,
  title      text not null,
  body       text not null,
  updated_by uuid default auth.uid() references public.profiles(id),
  updated_at timestamptz not null default now(),
  unique (org_id, doc_type)
);

create table public.documents (
  id                    uuid primary key default gen_random_uuid(),
  org_id                uuid not null references public.organizations(id) on delete cascade,
  member_id             uuid not null references public.organization_members(id) on delete cascade,
  doc_type              text not null,
  doc_no                text not null unique,
  verify_code           text not null unique,
  title                 text not null,
  body                  text not null,
  issue_date            date not null default current_date,
  signatory_name        text,
  signatory_designation text,
  signature_url         text,
  holder                jsonb not null default '{}'::jsonb,
  status                public.record_status not null default 'valid',
  revoke_reason         text,
  issued_by             uuid references public.profiles(id),
  created_at            timestamptz not null default now(),
  revoked_at            timestamptz
);
create index on public.documents(member_id);

create table public.org_qr_codes (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  qr_type    text not null,
  label      text,
  image_url  text not null,
  created_at timestamptz not null default now()
);

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  org_id     uuid references public.organizations(id) on delete cascade,
  title      text not null,
  body       text,
  link       text,
  is_read    boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.notifications(user_id, created_at desc);

create table public.audit_logs (
  id          bigint generated always as identity primary key,
  org_id      uuid references public.organizations(id) on delete cascade,
  actor_id    uuid references public.profiles(id) on delete set null,
  action      text not null,
  target_type text,
  target_id   uuid,
  meta        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index on public.audit_logs(org_id, created_at desc);

-- One-time codes that let the platform owner become Super Admin (sha256 hashes only).
create table public.super_admin_claims (
  code_hash text primary key,
  used_by   uuid references public.profiles(id),
  used_at   timestamptz
);

-- ---------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, mobile, email)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'full_name', ''),
          new.raw_user_meta_data->>'mobile',
          new.email)
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;

create trigger t_profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
create trigger t_orgs_touch     before update on public.organizations for each row execute function public.touch_updated_at();
create trigger t_members_touch  before update on public.organization_members for each row execute function public.touch_updated_at();
create trigger t_apps_touch     before update on public.membership_applications for each row execute function public.touch_updated_at();

create or replace function public.set_org_code() returns trigger
language plpgsql set search_path = public as $$
begin
  new.org_code := 'NEX-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.org_code_seq')::text, 6, '0');
  return new;
end $$;
create trigger t_org_code before insert on public.organizations for each row execute function public.set_org_code();

-- ---------------------------------------------------------------------
-- Permission helpers (used by RLS policies)
-- ---------------------------------------------------------------------
create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.is_super_admin from public.profiles p where p.id = auth.uid()), false);
$$;

create or replace function public.is_org_member(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.organization_members m
                 where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active');
$$;

-- Owner has every permission. Admins have only the permissions granted to them.
-- Permissions: members, groups, chat, documents, meetings, tasks, website, reports, settings
create or replace function public.has_org_perm(p_org uuid, p_perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.organization_members m
                 where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active'
                   and (m.role = 'owner' or (m.role = 'admin' and p_perm = any(m.permissions))));
$$;

create or replace function public.can_view_profile(p_target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_target = auth.uid()
      or public.is_super_admin()
      or exists (select 1 from public.organization_members t
                 where t.user_id = p_target and public.has_org_perm(t.org_id, 'members'))
      or exists (select 1 from public.membership_applications a
                 where a.user_id = p_target and public.has_org_perm(a.org_id, 'members'));
$$;

-- ---------------------------------------------------------------------
-- Internal helpers (not callable by clients)
-- ---------------------------------------------------------------------
create or replace function public.bump_seq(p_org uuid, p_kind text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.organizations set
    member_seq = member_seq + (p_kind = 'member')::int,
    app_seq    = app_seq    + (p_kind = 'app')::int,
    card_seq   = card_seq   + (p_kind = 'card')::int,
    doc_seq    = doc_seq    + (p_kind = 'doc')::int
  where id = p_org
  returning case p_kind when 'member' then member_seq when 'app' then app_seq
                        when 'card' then card_seq else doc_seq end into n;
  return n;
end $$;

create or replace function public.new_verify_code() returns text
language sql volatile set search_path = public as $$
  select upper(encode(extensions.gen_random_bytes(6), 'hex'));
$$;

create or replace function public.log_action(p_org uuid, p_action text, p_target_type text, p_target uuid, p_meta jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs (org_id, actor_id, action, target_type, target_id, meta)
  values (p_org, auth.uid(), p_action, p_target_type, p_target, coalesce(p_meta, '{}'::jsonb));
$$;

create or replace function public.notify(p_user uuid, p_org uuid, p_title text, p_body text, p_link text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, org_id, title, body, link) values (p_user, p_org, p_title, p_body, p_link);
$$;

create or replace function public.notify_org_admins(p_org uuid, p_perm text, p_title text, p_body text, p_link text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, org_id, title, body, link)
  select m.user_id, p_org, p_title, p_body, p_link from public.organization_members m
  where m.org_id = p_org and m.status = 'active'
    and (m.role = 'owner' or (m.role = 'admin' and p_perm = any(m.permissions)));
$$;

create or replace function public.org_accepting(p_status public.org_status) returns boolean
language sql immutable as $$ select p_status in ('verified','unverified'); $$;

-- Log organization name changes so the platform can review them.
create or replace function public.log_org_rename() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.name is distinct from old.name then
    perform public.log_action(new.id, 'org.renamed', 'organization', new.id,
                              jsonb_build_object('from', old.name, 'to', new.name));
  end if;
  return new;
end $$;
create trigger t_org_rename after update of name on public.organizations for each row execute function public.log_org_rename();

-- ---------------------------------------------------------------------
-- Client RPCs
-- ---------------------------------------------------------------------

-- Create an organization. The creator becomes its Owner (main admin).
create or replace function public.create_organization(p jsonb) returns public.organizations
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  o public.organizations;
  n int;
begin
  if uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if coalesce(trim(p->>'name'), '') = '' or coalesce(trim(p->>'org_type'), '') = '' then
    raise exception 'NAME_AND_TYPE_REQUIRED';
  end if;
  if (select count(*) from public.organizations where created_by = uid and status = 'pending_review') >= 3 then
    raise exception 'TOO_MANY_PENDING';
  end if;

  insert into public.organizations (name, org_type, purpose, description, founder_name, contact_phone, contact_email,
                                    state, district, address, website, social_links, logo_url, has_documents, created_by)
  values (trim(p->>'name'), trim(p->>'org_type'), p->>'purpose', p->>'description', p->>'founder_name',
          p->>'contact_phone', p->>'contact_email', p->>'state', p->>'district', p->>'address', p->>'website',
          coalesce(p->'social_links', '{}'::jsonb), p->>'logo_url',
          coalesce((p->>'has_documents')::boolean, false), uid)
  returning * into o;

  n := public.bump_seq(o.id, 'member');
  insert into public.organization_members (org_id, user_id, member_code, role, designation, state, district)
  values (o.id, uid, o.org_code || '-M' || lpad(n::text, 4, '0'), 'owner',
          coalesce(nullif(trim(p->>'founder_designation'), ''), 'Founder'), p->>'state', p->>'district');

  perform public.log_action(o.id, 'org.created', 'organization', o.id, '{}'::jsonb);
  select * into o from public.organizations where id = o.id;
  return o;
end $$;

-- Limited public info about an organization, by its Organization ID (e.g. NEX-2026-000001).
create or replace function public.org_public_info(p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'org_code', o.org_code, 'name', o.name, 'org_type', o.org_type,
    'description', o.description, 'logo_url', o.logo_url, 'state', o.state, 'district', o.district,
    'status', o.status, 'accepting', public.org_accepting(o.status), 'brand_color', o.brand_color)
  from public.organizations o
  where upper(o.org_code) = upper(trim(p_code)) and o.status not in ('rejected');
$$;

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
  return jsonb_build_object('valid', reason is null, 'reason', reason, 'org', info);
end $$;

-- Send a join request, by Organization ID or by invitation code.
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

  n := public.bump_seq(o.id, 'app');
  app_no := o.org_code || '-A' || lpad(n::text, 5, '0');

  insert into public.membership_applications (org_id, user_id, application_no, invitation_id, message, details)
  values (o.id, uid, app_no, inv.id, nullif(trim(p_message), ''),
          jsonb_build_object('full_name', prof.full_name, 'mobile', prof.mobile, 'email', prof.email,
                             'photo_url', prof.photo_url, 'state', prof.state, 'district', prof.district,
                             'education', prof.education, 'profession', prof.profession, 'address', prof.address)
          || coalesce(p_details, '{}'::jsonb))
  returning id into new_id;

  if inv.id is not null then
    update public.organization_invitations set use_count = use_count + 1 where id = inv.id;
  end if;

  perform public.notify_org_admins(o.id, 'members', 'new_application', prof.full_name || ' · ' || app_no,
                                   '/org/' || o.id || '/applications');
  perform public.log_action(o.id, 'application.submitted', 'application', new_id, jsonb_build_object('no', app_no));
  return jsonb_build_object('id', new_id, 'application_no', app_no, 'org_name', o.name);
end $$;

-- The applicant's own applications, with limited organization info.
create or replace function public.my_applications() returns table (
  id uuid, application_no text, status public.app_status, admin_note text, message text, created_at timestamptz,
  org_id uuid, org_code text, org_name text, org_logo text, org_type text, org_status public.org_status)
language sql stable security definer set search_path = public as $$
  select a.id, a.application_no, a.status, a.admin_note, a.message, a.created_at,
         o.id, o.org_code, o.name, o.logo_url, o.org_type, o.status
  from public.membership_applications a join public.organizations o on o.id = a.org_id
  where a.user_id = auth.uid()
  order by a.created_at desc;
$$;

create or replace function public.withdraw_application(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.membership_applications set status = 'withdrawn'
  where id = p_id and user_id = auth.uid() and status in ('pending','more_info_required');
  if not found then raise exception 'NOT_ALLOWED'; end if;
end $$;

-- Applicant answers a "more information required" request.
create or replace function public.respond_application(p_id uuid, p_message text) returns void
language plpgsql security definer set search_path = public as $$
declare a public.membership_applications;
begin
  update public.membership_applications
     set status = 'pending',
         message = coalesce(message, '') || E'\n\n— ' || to_char(now(), 'DD-MM-YYYY') || ': ' || trim(p_message)
   where id = p_id and user_id = auth.uid() and status = 'more_info_required'
  returning * into a;
  if not found then raise exception 'NOT_ALLOWED'; end if;
  perform public.notify_org_admins(a.org_id, 'members', 'application_updated', a.application_no,
                                   '/org/' || a.org_id || '/applications');
end $$;

-- Approve / reject / ask for more info.
create or replace function public.review_application(p_id uuid, p_decision text, p_note text,
                                                     p_designation text default null, p_department text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  a public.membership_applications;
  o public.organizations;
  m public.organization_members;
  n int;
begin
  select * into a from public.membership_applications where id = p_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.has_org_perm(a.org_id, 'members') then raise exception 'FORBIDDEN'; end if;
  if a.status not in ('pending','more_info_required') then raise exception 'ALREADY_DECIDED'; end if;
  if p_decision not in ('approved','rejected','more_info_required') then raise exception 'BAD_DECISION'; end if;
  select * into o from public.organizations where id = a.org_id;

  if p_decision = 'approved' then
    if not public.org_accepting(o.status) then raise exception 'ORG_NOT_ACCEPTING'; end if;
    select * into m from public.organization_members where org_id = a.org_id and user_id = a.user_id;
    if found then
      if m.status = 'active' then raise exception 'ALREADY_MEMBER'; end if;
      update public.organization_members
         set status = 'active', role = 'member', permissions = '{}',
             designation = coalesce(nullif(trim(p_designation), ''), designation, 'Member'),
             department = coalesce(nullif(trim(p_department), ''), department),
             state = coalesce(a.details->>'state', state), district = coalesce(a.details->>'district', district),
             joined_at = now()
       where id = m.id;
    else
      n := public.bump_seq(a.org_id, 'member');
      insert into public.organization_members (org_id, user_id, member_code, designation, department, state, district)
      values (a.org_id, a.user_id, o.org_code || '-M' || lpad(n::text, 4, '0'),
              coalesce(nullif(trim(p_designation), ''), 'Member'), nullif(trim(p_department), ''),
              a.details->>'state', a.details->>'district');
    end if;
  end if;

  update public.membership_applications
     set status = p_decision::public.app_status, admin_note = nullif(trim(p_note), ''),
         reviewed_by = auth.uid(), reviewed_at = now()
   where id = a.id;

  perform public.notify(a.user_id, a.org_id, 'application_' || p_decision, o.name || ' · ' || a.application_no,
                        case when p_decision = 'approved' then '/org/' || a.org_id else '/' end);
  perform public.log_action(a.org_id, 'application.' || p_decision, 'application', a.id, jsonb_build_object('no', a.application_no));
end $$;

-- Edit a member's official details (designation, department, area, status).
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

  update public.organization_members set
    designation = case when p ? 'designation' then nullif(trim(p->>'designation'), '') else designation end,
    department  = case when p ? 'department'  then nullif(trim(p->>'department'), '')  else department end,
    state       = case when p ? 'state'       then nullif(trim(p->>'state'), '')       else state end,
    district    = case when p ? 'district'    then nullif(trim(p->>'district'), '')    else district end,
    status      = case when p ? 'status'      then (p->>'status')::public.member_status else status end,
    role        = case when p ? 'status' and p->>'status' <> 'active' then 'member'::public.member_role else role end,
    permissions = case when p ? 'status' and p->>'status' <> 'active' then '{}'::text[] else permissions end
  where id = m.id;

  perform public.log_action(m.org_id, 'member.updated', 'member', m.id, p);
end $$;

-- Owner appoints or removes admins and sets their permissions.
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
                               where x in ('members','groups','chat','documents','meetings','tasks','website','reports','settings'))
                       else '{}' end
   where id = m.id;
  perform public.log_action(m.org_id, 'member.role_changed', 'member', m.id,
                            jsonb_build_object('role', p_role, 'permissions', p_permissions));
  perform public.notify(m.user_id, m.org_id, 'role_changed', p_role::text, '/org/' || m.org_id);
end $$;

create or replace function public.rotate_invitation(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare i public.organization_invitations; c text;
begin
  select * into i from public.organization_invitations where id = p_id;
  if not found or not public.has_org_perm(i.org_id, 'members') then raise exception 'FORBIDDEN'; end if;
  c := upper(encode(extensions.gen_random_bytes(5), 'hex'));
  update public.organization_invitations set code = c, use_count = 0 where id = p_id;
  perform public.log_action(i.org_id, 'invitation.rotated', 'invitation', i.id, '{}'::jsonb);
  return c;
end $$;

-- Issue a digital ID card. Any earlier valid card of the same type is marked replaced.
create or replace function public.issue_id_card(p_member uuid, p_card_type text, p_expiry date) returns public.id_cards
language plpgsql security definer set search_path = public as $$
declare
  m public.organization_members; o public.organizations; prof public.profiles;
  c public.id_cards; n int;
begin
  select * into m from public.organization_members where id = p_member;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.has_org_perm(m.org_id, 'members') then raise exception 'FORBIDDEN'; end if;
  if m.status <> 'active' then raise exception 'MEMBER_NOT_ACTIVE'; end if;
  select * into o from public.organizations where id = m.org_id;
  if not public.org_accepting(o.status) then raise exception 'ORG_NOT_APPROVED'; end if;
  select * into prof from public.profiles where id = m.user_id;

  update public.id_cards set status = 'revoked', revoke_reason = 'replaced', revoked_at = now()
   where member_id = m.id and card_type = coalesce(nullif(p_card_type, ''), 'member') and status = 'valid';

  n := public.bump_seq(o.id, 'card');
  insert into public.id_cards (org_id, member_id, card_type, card_no, verify_code, expiry_date, snapshot, issued_by)
  values (o.id, m.id, coalesce(nullif(p_card_type, ''), 'member'), o.org_code || '-C' || lpad(n::text, 5, '0'),
          public.new_verify_code(), p_expiry,
          jsonb_build_object('full_name', prof.full_name, 'photo_url', prof.photo_url, 'mobile', prof.mobile,
                             'member_code', m.member_code, 'designation', m.designation, 'department', m.department,
                             'state', coalesce(m.state, prof.state), 'district', coalesce(m.district, prof.district),
                             'blood_group', null),
          auth.uid())
  returning * into c;

  perform public.notify(m.user_id, o.id, 'id_card_issued', c.card_no, '/org/' || o.id);
  perform public.log_action(o.id, 'id_card.issued', 'id_card', c.id, jsonb_build_object('card_no', c.card_no));
  return c;
end $$;

create or replace function public.revoke_id_card(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare c public.id_cards;
begin
  select * into c from public.id_cards where id = p_id;
  if not found or not public.has_org_perm(c.org_id, 'members') then raise exception 'FORBIDDEN'; end if;
  update public.id_cards set status = 'revoked', revoke_reason = nullif(trim(p_reason), ''), revoked_at = now() where id = p_id;
  perform public.log_action(c.org_id, 'id_card.revoked', 'id_card', c.id, jsonb_build_object('reason', p_reason));
end $$;

-- Issue an official letter / certificate (appointment letter etc.).
create or replace function public.issue_document(p_member uuid, p_doc_type text, p_title text, p_body text, p_issue_date date)
returns public.documents language plpgsql security definer set search_path = public as $$
declare
  m public.organization_members; o public.organizations; prof public.profiles;
  d public.documents; n int;
begin
  select * into m from public.organization_members where id = p_member;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.has_org_perm(m.org_id, 'documents') then raise exception 'FORBIDDEN'; end if;
  if m.status <> 'active' then raise exception 'MEMBER_NOT_ACTIVE'; end if;
  if coalesce(trim(p_title), '') = '' or coalesce(trim(p_body), '') = '' then raise exception 'TITLE_BODY_REQUIRED'; end if;
  select * into o from public.organizations where id = m.org_id;
  if not public.org_accepting(o.status) then raise exception 'ORG_NOT_APPROVED'; end if;
  select * into prof from public.profiles where id = m.user_id;

  n := public.bump_seq(o.id, 'doc');
  insert into public.documents (org_id, member_id, doc_type, doc_no, verify_code, title, body, issue_date,
                                signatory_name, signatory_designation, signature_url, holder, issued_by)
  values (o.id, m.id, p_doc_type, o.org_code || '/' || to_char(coalesce(p_issue_date, current_date), 'YYYY') || '/' || lpad(n::text, 4, '0'),
          public.new_verify_code(), trim(p_title), p_body, coalesce(p_issue_date, current_date),
          o.signatory_name, o.signatory_designation, o.signature_url,
          jsonb_build_object('full_name', prof.full_name, 'member_code', m.member_code, 'designation', m.designation,
                             'department', m.department, 'district', coalesce(m.district, prof.district),
                             'state', coalesce(m.state, prof.state), 'photo_url', prof.photo_url),
          auth.uid())
  returning * into d;

  perform public.notify(m.user_id, o.id, 'document_issued', d.title || ' · ' || d.doc_no, '/org/' || o.id);
  perform public.log_action(o.id, 'document.issued', 'document', d.id, jsonb_build_object('doc_no', d.doc_no, 'type', p_doc_type));
  return d;
end $$;

create or replace function public.revoke_document(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents;
begin
  select * into d from public.documents where id = p_id;
  if not found or not public.has_org_perm(d.org_id, 'documents') then raise exception 'FORBIDDEN'; end if;
  update public.documents set status = 'revoked', revoke_reason = nullif(trim(p_reason), ''), revoked_at = now() where id = p_id;
  perform public.log_action(d.org_id, 'document.revoked', 'document', d.id, jsonb_build_object('reason', p_reason));
end $$;

-- Public QR verification. Anyone can check an ID card or letter by its verification code.
create or replace function public.verify_record(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.id_cards; d public.documents; o public.organizations; st text; ms public.member_status;
begin
  select * into c from public.id_cards where verify_code = upper(trim(p_code));
  if found then
    select * into o from public.organizations where id = c.org_id;
    select status into ms from public.organization_members where id = c.member_id;
    st := case when c.status = 'revoked' then 'revoked'
               when c.expiry_date is not null and c.expiry_date < current_date then 'expired'
               when o.status = 'suspended' then 'org_suspended'
               when ms is distinct from 'active' then 'member_inactive'
               else 'valid' end;
    return jsonb_build_object('kind', 'id_card', 'state', st, 'number', c.card_no, 'card_type', c.card_type,
      'issue_date', c.issue_date, 'expiry_date', c.expiry_date,
      'holder', c.snapshot - 'mobile',
      'org', jsonb_build_object('name', o.name, 'org_code', o.org_code, 'status', o.status, 'logo_url', o.logo_url));
  end if;
  select * into d from public.documents where verify_code = upper(trim(p_code));
  if found then
    select * into o from public.organizations where id = d.org_id;
    select status into ms from public.organization_members where id = d.member_id;
    st := case when d.status = 'revoked' then 'revoked' when o.status = 'suspended' then 'org_suspended'
               when ms is distinct from 'active' then 'member_inactive' else 'valid' end;
    return jsonb_build_object('kind', 'document', 'state', st, 'number', d.doc_no, 'title', d.title,
      'doc_type', d.doc_type, 'issue_date', d.issue_date, 'holder', d.holder,
      'signatory', jsonb_build_object('name', d.signatory_name, 'designation', d.signatory_designation),
      'org', jsonb_build_object('name', o.name, 'org_code', o.org_code, 'status', o.status, 'logo_url', o.logo_url));
  end if;
  return jsonb_build_object('kind', null, 'state', 'not_found');
end $$;

-- Super Admin: review an organization.
create or replace function public.review_organization(p_org uuid, p_status public.org_status, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare o public.organizations;
begin
  if not public.is_super_admin() then raise exception 'FORBIDDEN'; end if;
  update public.organizations set status = p_status, review_note = nullif(trim(p_note), ''),
         reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_org returning * into o;
  if not found then raise exception 'NOT_FOUND'; end if;
  perform public.notify(o.created_by, o.id, 'org_' || p_status::text, o.name || ' · ' || o.org_code, '/org/' || o.id);
  perform public.log_action(o.id, 'org.reviewed', 'organization', o.id, jsonb_build_object('status', p_status, 'note', p_note));
end $$;

create or replace function public.super_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'FORBIDDEN'; end if;
  return jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'organizations', (select count(*) from public.organizations),
    'by_status', (select coalesce(jsonb_object_agg(status, c), '{}'::jsonb)
                  from (select status, count(*) c from public.organizations group by status) s),
    'members', (select count(*) from public.organization_members where status = 'active'),
    'id_cards', (select count(*) from public.id_cards where status = 'valid'),
    'documents', (select count(*) from public.documents where status = 'valid'));
end $$;

create or replace function public.claim_super_admin(p_code text) returns boolean
language plpgsql security definer set search_path = public as $$
declare h text := encode(extensions.digest(trim(p_code), 'sha256'), 'hex');
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
  update public.super_admin_claims set used_by = auth.uid(), used_at = now()
   where code_hash = h and used_at is null;
  if not found then raise exception 'INVALID_CODE'; end if;
  update public.profiles set is_super_admin = true where id = auth.uid();
  return true;
end $$;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.profiles                 enable row level security;
alter table public.organizations            enable row level security;
alter table public.organization_documents   enable row level security;
alter table public.organization_members     enable row level security;
alter table public.organization_invitations enable row level security;
alter table public.membership_applications  enable row level security;
alter table public.id_cards                 enable row level security;
alter table public.document_templates       enable row level security;
alter table public.documents                enable row level security;
alter table public.org_qr_codes             enable row level security;
alter table public.notifications            enable row level security;
alter table public.audit_logs               enable row level security;
alter table public.super_admin_claims       enable row level security;

create policy profiles_select on public.profiles for select to authenticated using (public.can_view_profile(id));
create policy profiles_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy orgs_select on public.organizations for select to authenticated
  using (public.is_org_member(id) or created_by = auth.uid() or public.is_super_admin());
create policy orgs_update on public.organizations for update to authenticated
  using (public.has_org_perm(id, 'settings')) with check (public.has_org_perm(id, 'settings'));

create policy orgdocs_select on public.organization_documents for select to authenticated
  using (public.has_org_perm(org_id, 'settings') or public.is_super_admin());
create policy orgdocs_insert on public.organization_documents for insert to authenticated
  with check (public.has_org_perm(org_id, 'settings') and uploaded_by = auth.uid());
create policy orgdocs_delete on public.organization_documents for delete to authenticated
  using (public.has_org_perm(org_id, 'settings'));

create policy members_select on public.organization_members for select to authenticated
  using (user_id = auth.uid() or public.has_org_perm(org_id, 'members') or public.is_super_admin());

create policy inv_select on public.organization_invitations for select to authenticated using (public.has_org_perm(org_id, 'members'));
create policy inv_insert on public.organization_invitations for insert to authenticated
  with check (public.has_org_perm(org_id, 'members') and created_by = auth.uid());
create policy inv_update on public.organization_invitations for update to authenticated
  using (public.has_org_perm(org_id, 'members')) with check (public.has_org_perm(org_id, 'members'));
create policy inv_delete on public.organization_invitations for delete to authenticated using (public.has_org_perm(org_id, 'members'));

create policy apps_select on public.membership_applications for select to authenticated
  using (user_id = auth.uid() or public.has_org_perm(org_id, 'members') or public.is_super_admin());

create policy cards_select on public.id_cards for select to authenticated
  using (public.has_org_perm(org_id, 'members') or public.is_super_admin()
         or exists (select 1 from public.organization_members m where m.id = member_id and m.user_id = auth.uid()));

create policy tpl_select on public.document_templates for select to authenticated using (public.has_org_perm(org_id, 'documents'));
create policy tpl_insert on public.document_templates for insert to authenticated with check (public.has_org_perm(org_id, 'documents'));
create policy tpl_update on public.document_templates for update to authenticated
  using (public.has_org_perm(org_id, 'documents')) with check (public.has_org_perm(org_id, 'documents'));
create policy tpl_delete on public.document_templates for delete to authenticated using (public.has_org_perm(org_id, 'documents'));

create policy docs_select on public.documents for select to authenticated
  using (public.has_org_perm(org_id, 'documents') or public.is_super_admin()
         or exists (select 1 from public.organization_members m where m.id = member_id and m.user_id = auth.uid()));

create policy qr_select on public.org_qr_codes for select to authenticated
  using (public.is_org_member(org_id) or public.is_super_admin());
create policy qr_insert on public.org_qr_codes for insert to authenticated with check (public.has_org_perm(org_id, 'settings'));
create policy qr_delete on public.org_qr_codes for delete to authenticated using (public.has_org_perm(org_id, 'settings'));

create policy notif_select on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notif_update on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy audit_select on public.audit_logs for select to authenticated
  using (public.has_org_perm(org_id, 'reports') or public.is_super_admin());

-- ---------------------------------------------------------------------
-- Privileges: clients change data only through the columns and RPCs allowed here.
-- ---------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;
revoke select on public.super_admin_claims from authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant update (full_name, mobile, photo_url, dob, gender, address, state, district, education, profession, language)
  on public.profiles to authenticated;
grant update (name, org_type, purpose, description, mission, vision, founder_name, contact_phone, contact_email,
              state, district, address, website, social_links, logo_url, cover_url,
              signatory_name, signatory_designation, signature_url, brand_color)
  on public.organizations to authenticated;
grant insert (org_id, doc_type, file_name, file_path, uploaded_by), delete on public.organization_documents to authenticated;
grant insert (org_id, label, expires_at, max_uses, created_by), update (label, expires_at, max_uses, is_active), delete
  on public.organization_invitations to authenticated;
grant insert (org_id, doc_type, title, body), update (title, body, updated_at), delete on public.document_templates to authenticated;
grant insert (org_id, qr_type, label, image_url), delete on public.org_qr_codes to authenticated;
grant update (is_read) on public.notifications to authenticated;

-- Functions: execute only where intended.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.is_super_admin(), public.is_org_member(uuid), public.has_org_perm(uuid, text),
                          public.can_view_profile(uuid), public.org_accepting(public.org_status)
  to authenticated;
grant execute on function public.create_organization(jsonb), public.submit_application(text, text, text, jsonb),
                          public.my_applications(), public.withdraw_application(uuid), public.respond_application(uuid, text),
                          public.review_application(uuid, text, text, text, text), public.update_member(uuid, jsonb),
                          public.set_member_role(uuid, public.member_role, text[]), public.rotate_invitation(uuid),
                          public.issue_id_card(uuid, text, date), public.revoke_id_card(uuid, text),
                          public.issue_document(uuid, text, text, text, date), public.revoke_document(uuid, text),
                          public.review_organization(uuid, public.org_status, text), public.super_stats(),
                          public.claim_super_admin(text)
  to authenticated;
grant execute on function public.org_public_info(text), public.invitation_info(text), public.verify_record(text)
  to anon, authenticated;
