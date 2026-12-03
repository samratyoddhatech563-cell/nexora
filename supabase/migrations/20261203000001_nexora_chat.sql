-- =====================================================================
-- NEXORA · Phase 2 · Groups and chat (WhatsApp-style)
--   official_group : created and managed only by org admins with 'groups' permission
--   private_group  : any member creates; others join by accepting an invitation
--   direct         : one-to-one chat between two active members of the same org
-- Message content is visible only to the chat's own members (no org admin,
-- no super admin access through the API).
-- =====================================================================

create type public.conv_kind as enum ('official_group','private_group','direct');
create type public.conv_member_status as enum ('invited','active','left','removed');

alter table public.profiles add column if not exists last_seen_at timestamptz;

create table public.conversations (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references public.organizations(id) on delete cascade,
  kind                 public.conv_kind not null,
  name                 text check (name is null or length(trim(name)) between 1 and 80),
  description          text check (description is null or length(description) <= 1000),
  photo_url            text,
  admin_only           boolean not null default false,
  direct_key           text unique,
  pinned_message_id    uuid,
  created_by           uuid references public.profiles(id) on delete set null,
  last_message_at      timestamptz,
  last_message_preview text,
  last_sender_id       uuid,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index on public.conversations(org_id, kind);

create table public.conversation_members (
  conversation_id   uuid not null references public.conversations(id) on delete cascade,
  user_id           uuid not null references public.profiles(id) on delete cascade,
  role              text not null default 'member' check (role in ('admin','member')),
  status            public.conv_member_status not null default 'active',
  invited_by        uuid references public.profiles(id) on delete set null,
  joined_at         timestamptz not null default now(),
  last_read_at      timestamptz not null default now(),
  last_delivered_at timestamptz not null default now(),
  muted             boolean not null default false,
  archived          boolean not null default false,
  primary key (conversation_id, user_id)
);
create index on public.conversation_members(user_id, status);

create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id       uuid references public.profiles(id) on delete set null,
  kind            text not null default 'text' check (kind in ('text','image','video','file','voice','poll','system')),
  body            text check (body is null or length(body) <= 4000),
  attachment      jsonb,
  poll            jsonb,
  reply_to        uuid references public.messages(id) on delete set null,
  forwarded       boolean not null default false,
  edited_at       timestamptz,
  deleted_at      timestamptz,
  created_at      timestamptz not null default now()
);
create index on public.messages(conversation_id, created_at desc);

alter table public.conversations
  add constraint conversations_pinned_fk foreign key (pinned_message_id) references public.messages(id) on delete set null;

create table public.message_reactions (
  message_id      uuid not null references public.messages(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  emoji           text not null check (char_length(emoji) between 1 and 16),
  created_at      timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index on public.message_reactions(conversation_id);

create table public.message_hidden (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  primary key (message_id, user_id)
);

create table public.message_stars (
  message_id      uuid not null references public.messages(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  created_at      timestamptz not null default now(),
  primary key (message_id, user_id)
);

create table public.poll_votes (
  message_id      uuid not null references public.messages(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  option_index    int not null check (option_index between 0 and 11),
  primary key (message_id, user_id, option_index)
);
create index on public.poll_votes(conversation_id);

create table public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table public.message_reports (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  message_id      uuid references public.messages(id) on delete set null,
  reporter_id     uuid references public.profiles(id) on delete set null,
  reported_user   uuid references public.profiles(id) on delete set null,
  snapshot        text,
  reason          text,
  status          text not null default 'open' check (status in ('open','resolved')),
  resolved_by     uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index on public.message_reports(org_id, status);

create trigger t_conv_touch before update on public.conversations for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function public.is_conv_member(p_conv uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.conversation_members cm
                 join public.conversations c on c.id = cm.conversation_id
                 where cm.conversation_id = p_conv and cm.user_id = auth.uid() and cm.status = 'active'
                   and public.is_org_member(c.org_id));
$$;

create or replace function public.conv_seen_from(p_conv uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select case when c.kind = 'direct' then '-infinity'::timestamptz else cm.joined_at end
  from public.conversation_members cm join public.conversations c on c.id = cm.conversation_id
  where cm.conversation_id = p_conv and cm.user_id = auth.uid() and cm.status = 'active';
$$;

-- Group managers: org admins with 'groups' permission for official groups,
-- group admins for private groups, either person in a direct chat.
create or replace function public.is_conv_manager(p_conv uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case c.kind
      when 'official_group' then public.has_org_perm(c.org_id, 'groups')
      when 'private_group'  then exists (select 1 from public.conversation_members cm where cm.conversation_id = c.id
                                         and cm.user_id = auth.uid() and cm.status = 'active' and cm.role = 'admin')
                                 and public.is_org_member(c.org_id)
      else public.is_conv_member(c.id) end
    from public.conversations c where c.id = p_conv), false);
$$;

create or replace function public.is_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;

create or replace function public.is_conv_invited(p_conv uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.conversation_members where conversation_id = p_conv and user_id = auth.uid() and status = 'invited');
$$;

create or replace function public.manages_official(p_conv uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.conversations c where c.id = p_conv and c.kind = 'official_group' and public.has_org_perm(c.org_id, 'groups'));
$$;

create or replace function public.can_see_message(p_message uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.messages m where m.id = p_message and public.is_conv_member(m.conversation_id)
                 and m.created_at >= public.conv_seen_from(m.conversation_id));
$$;

create or replace function public.hidden_for_me(p_message uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.message_hidden h where h.message_id = p_message and h.user_id = auth.uid());
$$;

create or replace function public.storage_conv_member(p_folder text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return public.is_conv_member(p_folder::uuid);
exception when others then
  return false;
end $$;

create or replace function public.message_preview(p_kind text, p_body text, p_attachment jsonb, p_poll jsonb) returns text
language sql immutable as $$
  select left(case p_kind
    when 'text'  then coalesce(p_body, '')
    when 'image' then '📷 ' || coalesce(nullif(p_body, ''), 'Photo')
    when 'video' then '🎬 ' || coalesce(nullif(p_body, ''), 'Video')
    when 'voice' then '🎤 Voice message'
    when 'file'  then '📄 ' || coalesce(p_attachment->>'name', 'File')
    when 'poll'  then '📊 ' || coalesce(p_poll->>'question', 'Poll')
    else coalesce(p_body, '') end, 120);
$$;

create or replace function public.post_system(p_conv uuid, p_text text) returns void
language sql security definer set search_path = public as $$
  insert into public.messages (conversation_id, sender_id, kind, body) values (p_conv, auth.uid(), 'system', p_text);
  update public.conversations set last_message_at = now(), last_message_preview = left(p_text, 120), last_sender_id = auth.uid() where id = p_conv;
$$;

-- ---------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------

-- Active members of an organization, for starting chats and adding to groups.
create or replace function public.org_directory(p_org uuid) returns table (
  user_id uuid, full_name text, photo_url text, designation text, department text, district text, member_code text, last_seen_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.user_id, p.full_name, p.photo_url, m.designation, m.department, m.district, m.member_code, p.last_seen_at
  from public.organization_members m join public.profiles p on p.id = m.user_id
  where m.org_id = p_org and m.status = 'active' and public.is_org_member(p_org)
  order by p.full_name;
$$;

create or replace function public.touch_presence() returns void
language sql security definer set search_path = public as $$
  update public.profiles set last_seen_at = now() where id = auth.uid();
$$;

-- Open (or create) the one-to-one chat with another member of the same org.
create or replace function public.open_direct(p_org uuid, p_user uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); k text; cid uuid;
begin
  if me is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if p_user = me then raise exception 'NOT_ALLOWED'; end if;
  if not public.is_org_member(p_org) then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from public.organization_members where org_id = p_org and user_id = p_user and status = 'active') then
    raise exception 'MEMBER_NOT_ACTIVE';
  end if;
  k := p_org::text || ':' || least(me, p_user)::text || ':' || greatest(me, p_user)::text;
  select id into cid from public.conversations where direct_key = k;
  if cid is null then
    insert into public.conversations (org_id, kind, direct_key, created_by) values (p_org, 'direct', k, me) returning id into cid;
    insert into public.conversation_members (conversation_id, user_id, role) values (cid, me, 'admin'), (cid, p_user, 'admin');
  end if;
  return cid;
end $$;

create or replace function public.create_group(p_org uuid, p_kind public.conv_kind, p_name text, p_description text,
                                               p_photo text, p_members uuid[], p_admin_only boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); cid uuid;
begin
  if me is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if p_kind = 'direct' then raise exception 'NOT_ALLOWED'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'NAME_REQUIRED'; end if;
  if not public.is_org_member(p_org) then raise exception 'FORBIDDEN'; end if;
  if p_kind = 'official_group' and not public.has_org_perm(p_org, 'groups') then raise exception 'FORBIDDEN'; end if;

  insert into public.conversations (org_id, kind, name, description, photo_url, admin_only, created_by)
  values (p_org, p_kind, trim(p_name), nullif(trim(p_description), ''), p_photo,
          case when p_kind = 'official_group' then coalesce(p_admin_only, false) else false end, me)
  returning id into cid;

  insert into public.conversation_members (conversation_id, user_id, role) values (cid, me, 'admin');
  insert into public.conversation_members (conversation_id, user_id, role, status, invited_by)
  select cid, m.user_id, 'member', case when p_kind = 'official_group' then 'active' else 'invited' end::public.conv_member_status, me
  from public.organization_members m
  where m.org_id = p_org and m.status = 'active' and m.user_id = any(coalesce(p_members, '{}')) and m.user_id <> me
  on conflict do nothing;

  perform public.post_system(cid, 'group_created');
  perform public.log_action(p_org, 'group.created', 'conversation', cid, jsonb_build_object('name', p_name, 'kind', p_kind));
  return cid;
end $$;

create or replace function public.add_group_members(p_conv uuid, p_users uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare c public.conversations; n int;
begin
  select * into c from public.conversations where id = p_conv;
  if not found or c.kind = 'direct' then raise exception 'NOT_ALLOWED'; end if;
  if not public.is_conv_manager(p_conv) then raise exception 'FORBIDDEN'; end if;
  insert into public.conversation_members as cm (conversation_id, user_id, role, status, invited_by, joined_at)
  select p_conv, m.user_id, 'member', case when c.kind = 'official_group' then 'active' else 'invited' end::public.conv_member_status, auth.uid(), now()
  from public.organization_members m
  where m.org_id = c.org_id and m.status = 'active' and m.user_id = any(coalesce(p_users, '{}'))
  on conflict (conversation_id, user_id) do update
    set status = excluded.status, role = 'member', invited_by = excluded.invited_by, joined_at = now()
    where cm.status in ('left','removed');
  get diagnostics n = row_count;
  if n > 0 and c.kind = 'official_group' then perform public.post_system(p_conv, 'members_added:' || n); end if;
  return n;
end $$;

create or replace function public.remove_group_member(p_conv uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c public.conversations;
begin
  select * into c from public.conversations where id = p_conv;
  if not found or c.kind = 'direct' then raise exception 'NOT_ALLOWED'; end if;
  if not public.is_conv_manager(p_conv) then raise exception 'FORBIDDEN'; end if;
  if p_user = auth.uid() then raise exception 'NOT_ALLOWED'; end if;
  update public.conversation_members set status = 'removed', role = 'member'
   where conversation_id = p_conv and user_id = p_user and status in ('active','invited');
end $$;

create or replace function public.set_group_admin(p_conv uuid, p_user uuid, p_admin boolean) returns void
language plpgsql security definer set search_path = public as $$
declare c public.conversations;
begin
  select * into c from public.conversations where id = p_conv;
  if not found or c.kind = 'direct' then raise exception 'NOT_ALLOWED'; end if;
  if not public.is_conv_manager(p_conv) then raise exception 'FORBIDDEN'; end if;
  update public.conversation_members set role = case when p_admin then 'admin' else 'member' end
   where conversation_id = p_conv and user_id = p_user and status = 'active';
end $$;

create or replace function public.update_group(p_conv uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare c public.conversations;
begin
  select * into c from public.conversations where id = p_conv;
  if not found or c.kind = 'direct' then raise exception 'NOT_ALLOWED'; end if;
  if not public.is_conv_manager(p_conv) then raise exception 'FORBIDDEN'; end if;
  update public.conversations set
    name        = case when p ? 'name' and coalesce(trim(p->>'name'), '') <> '' then trim(p->>'name') else name end,
    description = case when p ? 'description' then nullif(trim(p->>'description'), '') else description end,
    photo_url   = case when p ? 'photo_url' then nullif(p->>'photo_url', '') else photo_url end,
    admin_only  = case when p ? 'admin_only' then (p->>'admin_only')::boolean else admin_only end
  where id = p_conv;
end $$;

create or replace function public.respond_group_invite(p_conv uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.conversation_members
     set status = case when p_accept then 'active' else 'left' end::public.conv_member_status,
         joined_at = now(), last_read_at = now()
   where conversation_id = p_conv and user_id = auth.uid() and status = 'invited';
  if not found then raise exception 'NOT_ALLOWED'; end if;
  if p_accept then perform public.post_system(p_conv, 'member_joined'); end if;
end $$;

-- Leave a private group. Official groups are managed only by org admins.
create or replace function public.leave_group(p_conv uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c public.conversations;
begin
  select * into c from public.conversations where id = p_conv;
  if not found or c.kind <> 'private_group' then raise exception 'NOT_ALLOWED'; end if;
  update public.conversation_members set status = 'left', role = 'member'
   where conversation_id = p_conv and user_id = auth.uid() and status = 'active';
  if not found then raise exception 'NOT_ALLOWED'; end if;
  perform public.post_system(p_conv, 'member_left');
  if not exists (select 1 from public.conversation_members where conversation_id = p_conv and status = 'active' and role = 'admin') then
    update public.conversation_members set role = 'admin'
     where conversation_id = p_conv and user_id = (select user_id from public.conversation_members
                                                   where conversation_id = p_conv and status = 'active' order by joined_at limit 1);
  end if;
end $$;

create or replace function public.send_message(p_conv uuid, p_kind text, p_body text, p_attachment jsonb default null,
                                               p_reply_to uuid default null, p_poll jsonb default null, p_forwarded boolean default false)
returns public.messages language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c public.conversations; cm public.conversation_members; other uuid; msg public.messages;
begin
  select * into c from public.conversations where id = p_conv;
  if not found or not public.is_conv_member(p_conv) then raise exception 'FORBIDDEN'; end if;
  select * into cm from public.conversation_members where conversation_id = p_conv and user_id = me;
  if p_kind not in ('text','image','video','file','voice','poll') then raise exception 'BAD_KIND'; end if;
  if p_kind = 'text' and coalesce(trim(p_body), '') = '' then raise exception 'EMPTY_MESSAGE'; end if;
  if p_kind in ('image','video','file','voice') and (p_attachment is null or coalesce(p_attachment->>'path', '') not like p_conv::text || '/%') then
    raise exception 'BAD_ATTACHMENT';
  end if;
  if p_kind = 'poll' then
    if c.kind = 'direct' then raise exception 'NOT_ALLOWED'; end if;
    if coalesce(trim(p_poll->>'question'), '') = '' or jsonb_typeof(p_poll->'options') <> 'array'
       or jsonb_array_length(p_poll->'options') not between 2 and 12 then raise exception 'BAD_POLL'; end if;
  end if;
  if c.admin_only and cm.role <> 'admin' and not public.is_conv_manager(p_conv) then raise exception 'ADMINS_ONLY'; end if;
  if c.kind = 'direct' then
    select user_id into other from public.conversation_members where conversation_id = p_conv and user_id <> me;
    if public.is_blocked_between(me, other) then raise exception 'BLOCKED'; end if;
    if not exists (select 1 from public.organization_members where org_id = c.org_id and user_id = other and status = 'active') then
      raise exception 'MEMBER_NOT_ACTIVE';
    end if;
  end if;
  if p_reply_to is not null and not exists (select 1 from public.messages where id = p_reply_to and conversation_id = p_conv) then
    p_reply_to := null;
  end if;

  insert into public.messages (conversation_id, sender_id, kind, body, attachment, poll, reply_to, forwarded)
  values (p_conv, me, p_kind, nullif(trim(p_body), ''), p_attachment,
          case when p_kind = 'poll' then jsonb_build_object('question', trim(p_poll->>'question'), 'options', p_poll->'options',
                                                            'multiple', coalesce((p_poll->>'multiple')::boolean, false)) end,
          p_reply_to, coalesce(p_forwarded, false))
  returning * into msg;

  update public.conversations set last_message_at = msg.created_at, last_sender_id = me,
         last_message_preview = public.message_preview(msg.kind, msg.body, msg.attachment, msg.poll)
   where id = p_conv;
  update public.conversation_members set last_read_at = msg.created_at, last_delivered_at = msg.created_at, archived = false
   where conversation_id = p_conv and user_id = me;
  update public.conversation_members set archived = false where conversation_id = p_conv and archived and not muted;
  return msg;
end $$;

create or replace function public.edit_message(p_id uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.messages;
begin
  select * into m from public.messages where id = p_id;
  if not found or m.sender_id <> auth.uid() or m.kind <> 'text' or m.deleted_at is not null then raise exception 'NOT_ALLOWED'; end if;
  if m.created_at < now() - interval '15 minutes' then raise exception 'EDIT_TIME_OVER'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'EMPTY_MESSAGE'; end if;
  if not public.is_conv_member(m.conversation_id) then raise exception 'FORBIDDEN'; end if;
  update public.messages set body = trim(p_body), edited_at = now() where id = p_id;
end $$;

-- Delete for everyone: own message within 1 hour; group managers and chat moderators any time.
create or replace function public.delete_message_for_all(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m public.messages; c public.conversations; ok boolean;
begin
  select * into m from public.messages where id = p_id;
  if not found or m.deleted_at is not null or m.kind = 'system' then raise exception 'NOT_ALLOWED'; end if;
  select * into c from public.conversations where id = m.conversation_id;
  ok := (m.sender_id = auth.uid() and m.created_at > now() - interval '1 hour' and public.is_conv_member(c.id))
     or (c.kind <> 'direct' and public.is_conv_manager(c.id))
     or (c.kind = 'official_group' and public.has_org_perm(c.org_id, 'chat') and public.is_conv_member(c.id));
  if not ok then raise exception 'NOT_ALLOWED'; end if;
  update public.messages set body = null, attachment = null, poll = null, deleted_at = now() where id = p_id;
  delete from public.message_reactions where message_id = p_id;
  update public.conversations set pinned_message_id = null where pinned_message_id = p_id;
  if m.sender_id <> auth.uid() then
    perform public.log_action(c.org_id, 'chat.message_removed', 'message', m.id, jsonb_build_object('conversation', c.id));
  end if;
end $$;

create or replace function public.toggle_reaction(p_id uuid, p_emoji text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.messages; cur text;
begin
  select * into m from public.messages where id = p_id;
  if not found or m.deleted_at is not null or not public.is_conv_member(m.conversation_id) then raise exception 'FORBIDDEN'; end if;
  select emoji into cur from public.message_reactions where message_id = p_id and user_id = auth.uid();
  if cur = p_emoji then
    delete from public.message_reactions where message_id = p_id and user_id = auth.uid();
  else
    insert into public.message_reactions (message_id, conversation_id, user_id, emoji) values (p_id, m.conversation_id, auth.uid(), p_emoji)
    on conflict (message_id, user_id) do update set emoji = excluded.emoji, created_at = now();
  end if;
end $$;

create or replace function public.vote_poll(p_id uuid, p_options int[]) returns void
language plpgsql security definer set search_path = public as $$
declare m public.messages; n int;
begin
  select * into m from public.messages where id = p_id;
  if not found or m.kind <> 'poll' or m.deleted_at is not null or not public.is_conv_member(m.conversation_id) then raise exception 'FORBIDDEN'; end if;
  n := jsonb_array_length(m.poll->'options');
  if exists (select 1 from unnest(coalesce(p_options, '{}')) o where o < 0 or o >= n) then raise exception 'BAD_POLL'; end if;
  if not coalesce((m.poll->>'multiple')::boolean, false) and coalesce(array_length(p_options, 1), 0) > 1 then raise exception 'BAD_POLL'; end if;
  delete from public.poll_votes where message_id = p_id and user_id = auth.uid();
  insert into public.poll_votes (message_id, conversation_id, user_id, option_index)
  select p_id, m.conversation_id, auth.uid(), o from unnest(coalesce(p_options, '{}')) o on conflict do nothing;
end $$;

create or replace function public.pin_message(p_conv uuid, p_message uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_conv_member(p_conv) or not public.is_conv_manager(p_conv) then raise exception 'FORBIDDEN'; end if;
  if p_message is not null and not exists (select 1 from public.messages where id = p_message and conversation_id = p_conv and deleted_at is null) then
    raise exception 'NOT_FOUND';
  end if;
  update public.conversations set pinned_message_id = p_message where id = p_conv;
end $$;

create or replace function public.mark_read(p_conv uuid) returns void
language sql security definer set search_path = public as $$
  update public.conversation_members set last_read_at = now(), last_delivered_at = now()
   where conversation_id = p_conv and user_id = auth.uid() and status = 'active';
$$;

create or replace function public.mark_delivered() returns void
language sql security definer set search_path = public as $$
  update public.conversation_members set last_delivered_at = now() where user_id = auth.uid() and status = 'active';
  update public.profiles set last_seen_at = now() where id = auth.uid();
$$;

-- Chat list for one organization, with unread counts.
create or replace function public.my_conversations(p_org uuid) returns table (
  id uuid, kind public.conv_kind, name text, photo_url text, description text, admin_only boolean,
  my_status public.conv_member_status, my_role text, muted boolean, archived boolean,
  last_message_at timestamptz, last_message_preview text, last_sender_id uuid, last_sender_name text,
  unread int, member_count int, other_user_id uuid, other_last_seen timestamptz, other_designation text, invited_by_name text)
language sql stable security definer set search_path = public as $$
  select c.id, c.kind,
         case when c.kind = 'direct' then op.full_name else c.name end,
         case when c.kind = 'direct' then op.photo_url else c.photo_url end,
         c.description, c.admin_only, cm.status, cm.role, cm.muted, cm.archived,
         c.last_message_at, c.last_message_preview, c.last_sender_id, sp.full_name,
         (select count(*)::int from public.messages m where m.conversation_id = c.id and m.created_at > cm.last_read_at
            and m.sender_id is distinct from auth.uid() and m.kind <> 'system' and m.created_at >= cm.joined_at
            and not exists (select 1 from public.message_hidden h where h.message_id = m.id and h.user_id = auth.uid())),
         (select count(*)::int from public.conversation_members x where x.conversation_id = c.id and x.status = 'active'),
         o.user_id, op.last_seen_at, om.designation, ip.full_name
  from public.conversation_members cm
  join public.conversations c on c.id = cm.conversation_id
  left join public.conversation_members o on c.kind = 'direct' and o.conversation_id = c.id and o.user_id <> auth.uid()
  left join public.profiles op on op.id = o.user_id
  left join public.organization_members om on om.org_id = c.org_id and om.user_id = o.user_id
  left join public.profiles sp on sp.id = c.last_sender_id
  left join public.profiles ip on ip.id = cm.invited_by
  where cm.user_id = auth.uid() and c.org_id = p_org and cm.status in ('active','invited') and public.is_org_member(p_org)
    and (c.kind <> 'direct' or c.last_message_at is not null or c.created_by = auth.uid())
  order by coalesce(c.last_message_at, c.created_at) desc;
$$;

-- Official groups an org admin manages (including ones the admin is not a member of).
create or replace function public.official_groups(p_org uuid) returns table (id uuid, name text, photo_url text, description text,
  admin_only boolean, member_count int, i_am_member boolean, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.photo_url, c.description, c.admin_only,
         (select count(*)::int from public.conversation_members x where x.conversation_id = c.id and x.status = 'active'),
         exists (select 1 from public.conversation_members x where x.conversation_id = c.id and x.user_id = auth.uid() and x.status = 'active'),
         c.created_at
  from public.conversations c
  where c.org_id = p_org and c.kind = 'official_group' and public.has_org_perm(p_org, 'groups')
  order by c.name;
$$;

create or replace function public.join_official_group_as_admin(p_conv uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c public.conversations;
begin
  select * into c from public.conversations where id = p_conv;
  if not found or c.kind <> 'official_group' or not public.has_org_perm(c.org_id, 'groups') then raise exception 'FORBIDDEN'; end if;
  insert into public.conversation_members (conversation_id, user_id, role) values (p_conv, auth.uid(), 'admin')
  on conflict (conversation_id, user_id) do update set status = 'active', role = 'admin', joined_at = now();
end $$;

create or replace function public.org_unread_total(p_org uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when cm.status = 'invited' then 1 else
           (select count(*) from public.messages m where m.conversation_id = cm.conversation_id and m.created_at > cm.last_read_at
              and m.sender_id is distinct from auth.uid() and m.kind <> 'system' and m.created_at >= cm.joined_at) end), 0)::int
  from public.conversation_members cm join public.conversations c on c.id = cm.conversation_id
  where cm.user_id = auth.uid() and c.org_id = p_org and cm.status in ('active','invited') and not cm.muted and public.is_org_member(p_org);
$$;

create or replace function public.report_message(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.messages; c public.conversations;
begin
  select * into m from public.messages where id = p_id;
  if not found or not public.is_conv_member(m.conversation_id) or m.sender_id = auth.uid() then raise exception 'NOT_ALLOWED'; end if;
  select * into c from public.conversations where id = m.conversation_id;
  insert into public.message_reports (org_id, conversation_id, message_id, reporter_id, reported_user, snapshot, reason)
  values (c.org_id, c.id, m.id, auth.uid(), m.sender_id,
          left(coalesce(m.body, public.message_preview(m.kind, m.body, m.attachment, m.poll)), 1000), nullif(trim(p_reason), ''));
  perform public.notify_org_admins(c.org_id, 'chat', 'message_reported', left(coalesce(p_reason, ''), 120), '/org/' || c.org_id);
end $$;

create or replace function public.resolve_report(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.message_reports;
begin
  select * into r from public.message_reports where id = p_id;
  if not found or not public.has_org_perm(r.org_id, 'chat') then raise exception 'FORBIDDEN'; end if;
  update public.message_reports set status = 'resolved', resolved_by = auth.uid() where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.conversations        enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages             enable row level security;
alter table public.message_reactions    enable row level security;
alter table public.message_hidden       enable row level security;
alter table public.message_stars        enable row level security;
alter table public.poll_votes           enable row level security;
alter table public.user_blocks          enable row level security;
alter table public.message_reports      enable row level security;

create policy conv_select on public.conversations for select to authenticated
  using (public.is_conv_member(id) or public.is_conv_invited(id) or public.manages_official(id));

create policy convm_select on public.conversation_members for select to authenticated
  using (user_id = auth.uid() or public.is_conv_member(conversation_id) or public.manages_official(conversation_id));
create policy convm_update on public.conversation_members for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy msg_select on public.messages for select to authenticated
  using (public.is_conv_member(conversation_id) and created_at >= public.conv_seen_from(conversation_id)
         and not public.hidden_for_me(id));

create policy react_select on public.message_reactions for select to authenticated using (public.is_conv_member(conversation_id));
create policy votes_select on public.poll_votes for select to authenticated using (public.is_conv_member(conversation_id));

create policy hidden_all on public.message_hidden for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.can_see_message(message_id));
create policy stars_all on public.message_stars for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.can_see_message(message_id));
create policy blocks_all on public.user_blocks for all to authenticated
  using (blocker_id = auth.uid()) with check (blocker_id = auth.uid());

create policy reports_select on public.message_reports for select to authenticated
  using (reporter_id = auth.uid() or public.has_org_perm(org_id, 'chat'));

revoke all on public.conversations, public.conversation_members, public.messages, public.message_reactions, public.message_hidden,
              public.message_stars, public.poll_votes, public.user_blocks, public.message_reports from anon;
revoke insert, update, delete, truncate, references, trigger on public.conversations, public.conversation_members, public.messages,
       public.message_reactions, public.poll_votes, public.message_reports from authenticated;
grant select on public.conversations, public.conversation_members, public.messages, public.message_reactions, public.poll_votes,
                public.message_reports, public.message_hidden, public.message_stars, public.user_blocks to authenticated;
grant update (muted, archived) on public.conversation_members to authenticated;
grant insert (message_id, user_id), delete on public.message_hidden to authenticated;
grant insert (message_id, user_id), delete on public.message_stars to authenticated;
grant insert (blocker_id, blocked_id), delete on public.user_blocks to authenticated;

revoke execute on function public.can_see_message(uuid), public.hidden_for_me(uuid), public.is_conv_invited(uuid), public.manages_official(uuid), public.is_conv_member(uuid), public.conv_seen_from(uuid), public.is_conv_manager(uuid),
  public.is_blocked_between(uuid, uuid), public.storage_conv_member(text), public.message_preview(text, text, jsonb, jsonb),
  public.post_system(uuid, text), public.org_directory(uuid), public.touch_presence(), public.open_direct(uuid, uuid),
  public.create_group(uuid, public.conv_kind, text, text, text, uuid[], boolean), public.add_group_members(uuid, uuid[]),
  public.remove_group_member(uuid, uuid), public.set_group_admin(uuid, uuid, boolean), public.update_group(uuid, jsonb),
  public.respond_group_invite(uuid, boolean), public.leave_group(uuid),
  public.send_message(uuid, text, text, jsonb, uuid, jsonb, boolean), public.edit_message(uuid, text),
  public.delete_message_for_all(uuid), public.toggle_reaction(uuid, text), public.vote_poll(uuid, int[]),
  public.pin_message(uuid, uuid), public.mark_read(uuid), public.mark_delivered(), public.my_conversations(uuid),
  public.official_groups(uuid), public.join_official_group_as_admin(uuid), public.org_unread_total(uuid),
  public.report_message(uuid, text), public.resolve_report(uuid)
  from public, anon;
revoke execute on function public.post_system(uuid, text), public.message_preview(text, text, jsonb, jsonb) from authenticated;
grant execute on function public.can_see_message(uuid), public.hidden_for_me(uuid), public.is_conv_invited(uuid), public.manages_official(uuid), public.is_conv_member(uuid), public.conv_seen_from(uuid), public.is_conv_manager(uuid),
  public.is_blocked_between(uuid, uuid), public.storage_conv_member(text), public.org_directory(uuid), public.touch_presence(),
  public.open_direct(uuid, uuid), public.create_group(uuid, public.conv_kind, text, text, text, uuid[], boolean),
  public.add_group_members(uuid, uuid[]), public.remove_group_member(uuid, uuid), public.set_group_admin(uuid, uuid, boolean),
  public.update_group(uuid, jsonb), public.respond_group_invite(uuid, boolean), public.leave_group(uuid),
  public.send_message(uuid, text, text, jsonb, uuid, jsonb, boolean), public.edit_message(uuid, text),
  public.delete_message_for_all(uuid), public.toggle_reaction(uuid, text), public.vote_poll(uuid, int[]),
  public.pin_message(uuid, uuid), public.mark_read(uuid), public.mark_delivered(), public.my_conversations(uuid),
  public.official_groups(uuid), public.join_official_group_as_admin(uuid), public.org_unread_total(uuid),
  public.report_message(uuid, text), public.resolve_report(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- Media storage: chat-media/<conversation_id>/<file>
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-media', 'chat-media', false, 26214400,
        array['image/png','image/jpeg','image/webp','image/gif','video/mp4','video/webm','video/quicktime',
              'audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/aac','audio/wav',
              'application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
              'text/plain','application/zip'])
on conflict (id) do nothing;

create policy nexora_chat_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-media' and public.storage_conv_member((storage.foldername(name))[1]));
create policy nexora_chat_select on storage.objects for select to authenticated
  using (bucket_id = 'chat-media' and public.storage_conv_member((storage.foldername(name))[1]));

-- ---------------------------------------------------------------------
-- Live updates (Supabase Realtime). Each client only receives rows its RLS allows.
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages, public.conversation_members, public.message_reactions,
                                                  public.poll_votes, public.conversations;
  end if;
end $$;
