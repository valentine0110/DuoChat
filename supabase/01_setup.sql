-- ============================================================================
-- DuoChat 01: Complete, Unified Database Setup & Upgrade Script
-- ============================================================================
-- Safe to run on a brand-new Supabase project OR re-run on top of any existing
-- DuoChat database. Consolidates schema, voice, view-once, file attachments,
-- dedicated profiles, blocking, chat deletion, RLS policies, RPCs, and storage.
--
-- If section 2 fails with "could not create unique index", two usernames differ
-- only by case (e.g. "Alex" and "alex"). Rename or delete one, then re-run.
-- ============================================================================

create extension if not exists "pgcrypto";


-- ============================================================================
-- 1. TABLES & COLUMNS
-- ============================================================================

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  username text unique not null,
  friend_code text unique not null
    default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
  is_admin boolean not null default false,
  avatar_url text,
  avatar_path text,
  display_name text,
  bio text not null default '',
  status_text text not null default '',
  banner_color text not null default 'indigo',
  last_seen_at timestamptz,
  show_online_status boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists is_admin           boolean not null default false,
  add column if not exists avatar_url         text,
  add column if not exists avatar_path        text,
  add column if not exists display_name       text,
  add column if not exists bio                text not null default '',
  add column if not exists status_text        text not null default '',
  add column if not exists banner_color       text not null default 'indigo',
  add column if not exists last_seen_at       timestamptz,
  add column if not exists show_online_status boolean not null default true;

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user1_id uuid not null references public.profiles(id) on delete cascade,
  user2_id uuid not null references public.profiles(id) on delete cascade,
  pair_key text unique not null,
  created_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  sender_name text not null,
  text text not null default '',
  image_url text,
  image_path text,
  audio_url text,
  audio_path text,
  audio_duration_ms integer,
  file_url text,
  file_path text,
  file_name text,
  file_type text,
  file_size integer,
  reactions jsonb not null default '{}'::jsonb,
  is_edited boolean not null default false,
  edited_at timestamptz,
  reply_to_id uuid references public.messages(id) on delete set null,
  reply_to_text text,
  reply_to_sender text,
  delivered_at timestamptz,
  read_at timestamptz,
  is_view_once boolean not null default false,
  viewed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.messages
  add column if not exists image_url         text,
  add column if not exists image_path        text,
  add column if not exists audio_url         text,
  add column if not exists audio_path        text,
  add column if not exists audio_duration_ms integer,
  add column if not exists file_url          text,
  add column if not exists file_path         text,
  add column if not exists file_name         text,
  add column if not exists file_type         text,
  add column if not exists file_size         integer,
  add column if not exists reply_to_id       uuid references public.messages(id) on delete set null,
  add column if not exists reply_to_text     text,
  add column if not exists reply_to_sender   text,
  add column if not exists delivered_at      timestamptz,
  add column if not exists read_at           timestamptz,
  add column if not exists is_view_once      boolean not null default false,
  add column if not exists viewed_at         timestamptz;

alter table public.messages alter column text set default '';

alter table public.conversations
  add column if not exists pinned_message_id uuid references public.messages(id) on delete set null;

alter table public.messages drop constraint if exists messages_has_content;
alter table public.messages add constraint messages_has_content check (
  char_length(text) > 0
  or image_path is not null
  or audio_path is not null
  or file_path is not null
  or is_view_once
);

alter table public.messages drop constraint if exists messages_voice_duration;
alter table public.messages add constraint messages_voice_duration check (
  audio_duration_ms is null or audio_duration_ms between 1 and 600000
);

create table if not exists public.pending_chats (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  recipient_username text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table if not exists public.conversation_prefs (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  pinned_at timestamptz,
  archived boolean not null default false,
  muted boolean not null default false,
  cleared_before_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  unique (user_id, endpoint)
);


-- ============================================================================
-- 2. INDEXES
-- ============================================================================

create unique index if not exists uq_profiles_username_lower on public.profiles (lower(username));
drop index if exists public.idx_profiles_username;
drop index if exists public.idx_profiles_friend_code;

create index if not exists idx_conversations_users on public.conversations (user1_id, user2_id);
create index if not exists idx_conversations_user2 on public.conversations (user2_id);

create index if not exists idx_messages_conversation_created on public.messages (conversation_id, created_at asc);
create index if not exists idx_messages_reply_to on public.messages (reply_to_id);
create index if not exists idx_messages_unread on public.messages (conversation_id, sender_id) where read_at is null;
create index if not exists idx_messages_conv_media on public.messages (conversation_id, created_at desc)
  where image_path is not null or file_path is not null or audio_path is not null;
create index if not exists idx_messages_search_fts on public.messages
  using gin (to_tsvector('simple', coalesce(text, '')));

create unique index if not exists uq_pending_chats_requester_recipient
  on public.pending_chats (requester_id, lower(recipient_username));
create index if not exists idx_pending_chats_recipient_username
  on public.pending_chats (lower(recipient_username));



-- ============================================================================
-- 3. HELPER & VALIDATION FUNCTIONS
-- ============================================================================

-- Matches frontend USERNAME_RULE and ensures internal email aliases never contain ".." or leading/trailing dots.
create or replace function public.is_valid_username(candidate text)
returns boolean language sql immutable
as $$
  select candidate ~ '^[A-Za-z0-9_][A-Za-z0-9_.-]{0,22}[A-Za-z0-9_]$'
     and position('..' in candidate) = 0
$$;

create or replace function public.can_contact_user(target uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null
    and not exists (
      select 1 from public.blocks
      where (blocker_id = auth.uid() and blocked_id = target)
         or (blocker_id = target and blocked_id = auth.uid())
    )
$$;

create or replace function public.is_conversation_member(target uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.conversations c
    where c.id = target
      and (c.user1_id = auth.uid() or c.user2_id = auth.uid())
      and public.can_contact_user(
        case when c.user1_id = auth.uid() then c.user2_id else c.user1_id end
      )
  )
$$;

create or replace function public.can_access_chat_media(object_name text)
returns boolean language sql stable set search_path = public
as $$
  select case
    when (storage.foldername(object_name))[1]
         ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_conversation_member(((storage.foldername(object_name))[1])::uuid)
    else false
  end
$$;

revoke all on function public.can_contact_user(uuid) from public, anon;
revoke all on function public.is_conversation_member(uuid) from public, anon;
revoke all on function public.can_access_chat_media(text) from public, anon;
grant execute on function public.can_contact_user(uuid) to authenticated;
grant execute on function public.is_conversation_member(uuid) to authenticated;
grant execute on function public.can_access_chat_media(text) to authenticated;


-- ============================================================================
-- 4. AUTH TRIGGERS (auto-confirm internal username accounts + create profiles)
-- ============================================================================

-- Confirm DuoChat's internal email aliases BEFORE INSERT so Supabase Auth returns
-- a live session right away even when "Confirm email" is enabled on the project.
create or replace function public.confirm_internal_auth_user()
returns trigger language plpgsql security definer set search_path = public, auth
as $$
declare
  raw_meta text := regexp_replace(trim(coalesce(new.raw_user_meta_data ->> 'username', '')), '^@+', '');
  email_local text := regexp_replace(split_part(lower(coalesce(new.email, '')), '@', 1), '^duochat\.', '');
  requested_name text := coalesce(nullif(raw_meta, ''), email_local);
begin
  if lower(coalesce(new.email, '')) like 'duochat.%@gmail.com'
     or lower(coalesce(new.email, '')) like '%@users.duochat.app' then
    if not exists (select 1 from public.profiles where id = new.id) then
      if not public.is_valid_username(requested_name) then
        raise exception 'Usernames must be 2-24 characters using letters, numbers, dots, dashes, or underscores (no "..", leading/trailing dots, or spaces).';
      end if;
      if exists (select 1 from public.profiles where lower(username) = lower(requested_name)) then
        raise exception 'That username is already taken.';
      end if;
    end if;
    new.email_confirmed_at := coalesce(new.email_confirmed_at, now());
    new.confirmation_token := coalesce(new.confirmation_token, '');
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_before_insert on auth.users;
create trigger on_auth_user_before_insert
  before insert on auth.users
  for each row execute procedure public.confirm_internal_auth_user();

create or replace function public.create_profile_for_auth_user()
returns trigger language plpgsql security definer set search_path = public, auth
as $$
declare
  raw_meta text := regexp_replace(trim(coalesce(new.raw_user_meta_data ->> 'username', '')), '^@+', '');
  email_local text := regexp_replace(split_part(lower(coalesce(new.email, '')), '@', 1), '^duochat\.', '');
  requested_name text := coalesce(nullif(raw_meta, ''), email_local);
begin
  if exists (select 1 from public.profiles where id = new.id) then
    return new;
  end if;
  if not public.is_valid_username(requested_name) then
    raise exception 'Usernames must be 2-24 characters using letters, numbers, dots, dashes, or underscores.';
  end if;
  insert into public.profiles (id, username)
  values (new.id, requested_name)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute procedure public.create_profile_for_auth_user();

-- Activate any previously stuck unconfirmed DuoChat internal accounts safely.
update auth.users
set email_confirmed_at = coalesce(email_confirmed_at, now()),
    updated_at = now()
where email_confirmed_at is null
  and (lower(email) like '%@users.duochat.app' or lower(email) like 'duochat.%@gmail.com');


-- ============================================================================
-- 5. PENDING INVITES -> CONVERSATION WHEN THE USERNAME REGISTERS
-- ============================================================================

create or replace function public.create_conversations_for_pending_chats()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  invite record;
  first_user uuid;
  second_user uuid;
begin
  for invite in
    select id, requester_id from public.pending_chats
    where lower(recipient_username) = lower(new.username)
  loop
    first_user  := least(invite.requester_id, new.id);
    second_user := greatest(invite.requester_id, new.id);
    if first_user <> second_user then
      insert into public.conversations (user1_id, user2_id, pair_key)
      values (first_user, second_user, first_user::text || '_' || second_user::text)
      on conflict (pair_key) do nothing;
    end if;
  end loop;

  delete from public.pending_chats where lower(recipient_username) = lower(new.username);
  return new;
end;
$$;

drop trigger if exists on_profile_created_match_pending_chats on public.profiles;
create trigger on_profile_created_match_pending_chats
  after insert on public.profiles
  for each row execute function public.create_conversations_for_pending_chats();


-- ============================================================================
-- 6. MESSAGE INSERT GUARD
-- ============================================================================

create or replace function public.prepare_new_message()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  real_name text;
begin
  if auth.uid() is null then
    return new;
  end if;
  select username into real_name from public.profiles where id = new.sender_id;
  if real_name is not null then
    new.sender_name := real_name;
  end if;
  new.reactions    := '{}'::jsonb;
  new.is_edited    := false;
  new.edited_at    := null;
  new.delivered_at := null;
  new.read_at      := null;
  new.viewed_at    := null;
  return new;
end;
$$;

drop trigger if exists messages_prepare_insert on public.messages;
create trigger messages_prepare_insert
  before insert on public.messages
  for each row execute function public.prepare_new_message();


-- ============================================================================
-- 7. RPC FUNCTIONS
-- ============================================================================

create or replace function public.username_available(candidate text)
returns boolean language sql stable security definer set search_path = public
as $$
  select not exists (
    select 1 from public.profiles
    where lower(username) = lower(regexp_replace(trim(coalesce(candidate, '')), '^@+', ''))
  )
$$;

-- Repairs a signed-in user whose Auth record exists without a profile row.
create or replace function public.ensure_my_profile()
returns public.profiles language plpgsql security definer set search_path = public, auth
as $$
declare
  me_row public.profiles;
  u_rec record;
  fallback_name text;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select * into me_row from public.profiles where id = auth.uid();
  if found then
    return me_row;
  end if;

  select id, email, raw_user_meta_data into u_rec from auth.users where id = auth.uid();
  fallback_name := regexp_replace(trim(coalesce(u_rec.raw_user_meta_data ->> 'username', '')), '^@+', '');
  if not public.is_valid_username(fallback_name) then
    fallback_name := regexp_replace(split_part(coalesce(u_rec.email, ''), '@', 1), '^duochat\.', '');
  end if;
  if not public.is_valid_username(fallback_name) then
    fallback_name := 'user_' || substr(replace(auth.uid()::text, '-', ''), 1, 6);
  end if;

  if exists (select 1 from public.profiles where lower(username) = lower(fallback_name)) then
    fallback_name := left(fallback_name, 17) || '_' || substr(replace(auth.uid()::text, '-', ''), 1, 5);
  end if;

  insert into public.profiles (id, username)
  values (auth.uid(), fallback_name)
  on conflict (id) do nothing;

  select * into me_row from public.profiles where id = auth.uid();
  return me_row;
end;
$$;

create or replace function public.update_my_profile(
  new_display_name text,
  new_bio text,
  new_status text,
  new_banner text
)
returns public.profiles language plpgsql security definer set search_path = public
as $$
declare
  clean_display text := nullif(left(trim(coalesce(new_display_name, '')), 40), '');
  clean_bio text := left(trim(coalesce(new_bio, '')), 240);
  clean_status text := left(trim(coalesce(new_status, '')), 60);
  clean_banner text := case
    when new_banner in ('indigo', 'violet', 'rose', 'emerald', 'sky', 'amber', 'slate') then new_banner
    else 'indigo'
  end;
  updated public.profiles;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  update public.profiles
  set display_name = clean_display,
      bio = clean_bio,
      status_text = clean_status,
      banner_color = clean_banner
  where id = auth.uid()
  returning * into updated;
  return updated;
end;
$$;

create or replace function public.set_my_avatar(new_path text, new_url text)
returns void language sql security definer set search_path = public
as $$
  update public.profiles
  set avatar_path = new_path, avatar_url = new_url
  where id = auth.uid()
$$;

-- Updates username on profiles, auth.users email/metadata, and auth.identities directly in Postgres.
create or replace function public.change_my_username(new_username text)
returns public.profiles language plpgsql security definer set search_path = public, auth
as $$
declare
  me_id uuid := auth.uid();
  clean_name text := regexp_replace(trim(coalesce(new_username, '')), '^@+', '');
  new_email text;
  updated public.profiles;
begin
  if me_id is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_valid_username(clean_name) then
    raise exception 'Usernames must be 2-24 characters using letters, numbers, dots, dashes, or underscores (no "..", leading/trailing dots, or spaces).';
  end if;
  if exists (
    select 1 from public.profiles
    where lower(username) = lower(clean_name) and id <> me_id
  ) then
    raise exception 'That username is already taken.';
  end if;

  new_email := 'duochat.' || lower(clean_name) || '@gmail.com';
  if exists (
    select 1 from auth.users
    where lower(email) = new_email and id <> me_id
  ) then
    raise exception 'That username is already taken.';
  end if;

  update auth.users
  set email = new_email,
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      raw_user_meta_data = jsonb_set(coalesce(raw_user_meta_data, '{}'::jsonb), '{username}', to_jsonb(clean_name), true),
      updated_at = now()
  where id = me_id;

  update auth.identities
  set identity_data = jsonb_set(
        jsonb_set(coalesce(identity_data, '{}'::jsonb), '{email}', to_jsonb(new_email), true),
        '{email_verified}',
        'true'::jsonb,
        true
      ),
      provider_id = case
        when provider = 'email' and position('@' in provider_id) > 0 then new_email
        else provider_id
      end,
      updated_at = now()
  where user_id = me_id and provider = 'email';

  update public.profiles
  set username = clean_name
  where id = me_id
  returning * into updated;

  return updated;
end;
$$;

-- Allows any signed-in user to change their own password directly after verifying current_password.
create or replace function public.change_my_password(current_password text, new_password text)
returns boolean language plpgsql security definer set search_path = public, auth, extensions
as $$
declare
  me_id uuid := auth.uid();
  stored_hash text;
begin
  if me_id is null then
    raise exception 'Please sign in first.';
  end if;
  if length(coalesce(new_password, '')) < 6 then
    raise exception 'New password must be at least 6 characters.';
  end if;
  if length(new_password) > 128 then
    raise exception 'New password must be 128 characters or shorter.';
  end if;

  select encrypted_password into stored_hash
  from auth.users
  where id = me_id;

  if stored_hash is null or stored_hash <> crypt(coalesce(current_password, ''), stored_hash) then
    raise exception 'Current password is incorrect.';
  end if;

  update auth.users
  set encrypted_password = crypt(new_password, gen_salt('bf', 10)),
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      updated_at = now()
  where id = me_id;

  return true;
end;
$$;

-- Admin fallback for password resets without needing an Edge Function deployed.
create or replace function public.admin_reset_user_password(target_username text, new_password text)
returns boolean language plpgsql security definer set search_path = public, auth, extensions
as $$
declare
  me_id uuid := auth.uid();
  caller_is_admin boolean := false;
  clean_name text := regexp_replace(trim(coalesce(target_username, '')), '^@+', '');
  target_id uuid;
begin
  if me_id is null then
    raise exception 'Please sign in first.';
  end if;
  select is_admin into caller_is_admin from public.profiles where id = me_id;
  if coalesce(caller_is_admin, false) = false then
    raise exception 'Only admins can reset another account''s password.';
  end if;
  if clean_name = '' or length(coalesce(new_password, '')) < 6 then
    raise exception 'Provide a username and a password of at least 6 characters.';
  end if;

  select id into target_id from public.profiles where lower(username) = lower(clean_name);
  if target_id is null then
    raise exception 'Account @% was not found.', clean_name;
  end if;

  update auth.users
  set encrypted_password = crypt(new_password, gen_salt('bf', 10)),
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      updated_at = now()
  where id = target_id;

  return true;
end;
$$;

create or replace function public.open_conversation(target_user_id uuid)
returns public.conversations language plpgsql security definer set search_path = public
as $$
declare
  me_id uuid := auth.uid();
  u1 uuid;
  u2 uuid;
  p_key text;
  convo public.conversations;
begin
  if me_id is null then
    raise exception 'Please sign in first.';
  end if;
  if target_user_id is null or target_user_id = me_id then
    raise exception 'Choose another user to message.';
  end if;
  if not exists (select 1 from public.profiles where id = target_user_id) then
    raise exception 'That user account was not found.';
  end if;
  if not public.can_contact_user(target_user_id) then
    raise exception 'You cannot start a chat with this user because one of you has blocked the other.';
  end if;

  if not exists (select 1 from public.profiles where id = me_id) then
    perform public.ensure_my_profile();
  end if;

  u1 := least(me_id, target_user_id);
  u2 := greatest(me_id, target_user_id);
  p_key := u1::text || '_' || u2::text;

  insert into public.conversations (user1_id, user2_id, pair_key)
  values (u1, u2, p_key)
  on conflict (pair_key) do update set pair_key = excluded.pair_key
  returning * into convo;

  return convo;
end;
$$;

create or replace function public.delete_conversation(target_conversation_id uuid)
returns integer language plpgsql security definer set search_path = public
as $$
declare
  deleted_count integer;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  delete from public.conversations
  where id = target_conversation_id
    and (user1_id = auth.uid() or user2_id = auth.uid());
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

create or replace function public.pin_conversation_message(
  target_conversation_id uuid,
  target_message_id uuid
)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_conversation_member(target_conversation_id) then
    raise exception 'Conversation not found';
  end if;
  if target_message_id is not null and not exists (
    select 1 from public.messages
    where id = target_message_id and conversation_id = target_conversation_id
  ) then
    raise exception 'Message not found in this conversation';
  end if;
  update public.conversations
  set pinned_message_id = target_message_id
  where id = target_conversation_id;
end;
$$;

create or replace function public.block_user(target uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if target = auth.uid() or not exists (select 1 from public.profiles where id = target) then
    raise exception 'User not found';
  end if;
  insert into public.blocks (blocker_id, blocked_id)
  values (auth.uid(), target)
  on conflict do nothing;
end;
$$;

create or replace function public.unblock_user(target uuid)
returns void language sql security definer set search_path = public
as $$
  delete from public.blocks where blocker_id = auth.uid() and blocked_id = target
$$;

create or replace function public.my_blocked_profiles()
returns table (id uuid, username text, friend_code text, avatar_url text, avatar_path text)
language sql stable security definer set search_path = public
as $$
  select p.id, p.username, p.friend_code, p.avatar_url, p.avatar_path
  from public.blocks b join public.profiles p on p.id = b.blocked_id
  where b.blocker_id = auth.uid()
  order by p.username
$$;

create or replace function public.toggle_message_reaction(target_message_id uuid, target_emoji text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  msg record;
  reactor text;
  updated jsonb;
  current_users jsonb;
  next_users jsonb;
begin
  if target_emoji is null or char_length(trim(target_emoji)) = 0 or char_length(target_emoji) > 16 then
    raise exception 'Invalid emoji';
  end if;

  select m.id, m.conversation_id, m.reactions into msg
  from public.messages m
  where m.id = target_message_id;

  if not found or not public.is_conversation_member(msg.conversation_id) then
    raise exception 'Message not found';
  end if;

  select username into reactor from public.profiles where id = auth.uid();
  if reactor is null then
    raise exception 'Profile not found';
  end if;

  updated := coalesce(msg.reactions, '{}'::jsonb);
  current_users := coalesce(updated -> target_emoji, '[]'::jsonb);

  if exists (select 1 from jsonb_array_elements_text(current_users) u where u = reactor) then
    select coalesce(jsonb_agg(u), '[]'::jsonb) into next_users
    from jsonb_array_elements_text(current_users) u where u <> reactor;
  else
    next_users := current_users || jsonb_build_array(reactor);
  end if;

  if jsonb_array_length(next_users) = 0 then
    updated := updated - target_emoji;
  else
    updated := jsonb_set(updated, array[target_emoji], next_users, true);
  end if;

  update public.messages set reactions = updated where id = target_message_id;
  return updated;
end;
$$;

create or replace function public.purge_expired_view_once(target_conversation_ids uuid[])
returns void language sql security definer set search_path = public
as $$
  update public.messages m
  set image_url = null, image_path = null
  where m.conversation_id = any(target_conversation_ids)
    and m.is_view_once = true
    and m.viewed_at is not null
    and m.viewed_at <= now() - interval '2 minutes'
    and (m.image_path is not null or m.image_url is not null)
    and public.is_conversation_member(m.conversation_id);
$$;

create or replace function public.mark_messages_delivered(target_conversation_ids uuid[])
returns integer language plpgsql security definer set search_path = public
as $$
declare
  updated_count integer;
begin
  perform public.purge_expired_view_once(target_conversation_ids);
  update public.messages m
  set delivered_at = now()
  where m.conversation_id = any(target_conversation_ids)
    and public.is_conversation_member(m.conversation_id)
    and m.sender_id <> auth.uid()
    and m.delivered_at is null;
  get diagnostics updated_count = row_count;
  return updated_count;
end;
$$;

drop function if exists public.mark_messages_read(uuid[]);
create function public.mark_messages_read(target_ids uuid[])
returns integer language plpgsql security definer set search_path = public
as $$
declare
  updated_count integer;
  stamp timestamptz := now();
begin
  update public.messages m
  set delivered_at = coalesce(m.delivered_at, stamp),
      read_at      = stamp
  where m.id = any(target_ids)
    and public.is_conversation_member(m.conversation_id)
    and m.sender_id <> auth.uid()
    and m.read_at is null;
  get diagnostics updated_count = row_count;
  return updated_count;
end;
$$;

drop function if exists public.claim_view_once(uuid);
create function public.claim_view_once(target_id uuid)
returns boolean language plpgsql security definer set search_path = public
as $$
declare
  claimed boolean := false;
  conv uuid;
begin
  select conversation_id into conv from public.messages where id = target_id;
  if conv is null then return false; end if;
  perform public.purge_expired_view_once(array[conv]);
  update public.messages m
  set viewed_at = coalesce(m.viewed_at, now())
  where m.id = target_id
    and m.is_view_once
    and m.sender_id <> auth.uid()
    and (m.image_path is not null or m.image_url is not null)
    and (m.viewed_at is null or m.viewed_at > now() - interval '2 minutes')
    and public.is_conversation_member(m.conversation_id)
  returning true into claimed;
  return coalesce(claimed, false);
end;
$$;

create or replace function public.finish_view_once(target_id uuid)
returns text language plpgsql security definer set search_path = public
as $$
declare
  removed_path text;
begin
  select image_path into removed_path
  from public.messages
  where id = target_id
    and is_view_once
    and viewed_at is not null
    and sender_id <> auth.uid()
    and public.is_conversation_member(conversation_id)
    and image_path is not null
  for update;

  if removed_path is null then return null; end if;

  update public.messages m
  set image_url = null, image_path = null
  where m.id = target_id
    and m.image_path = removed_path;
  return removed_path;
end;
$$;

create or replace function public.delete_chat_messages(target_ids uuid[])
returns integer language plpgsql security definer set search_path = public
as $$
declare
  deleted_count integer;
begin
  delete from public.messages m
  where m.id = any(target_ids)
    and public.is_conversation_member(m.conversation_id);
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

create or replace function public.clear_conversation_messages(target_conversation_id uuid)
returns integer language plpgsql security definer set search_path = public
as $$
declare
  deleted_count integer;
begin
  if not public.is_conversation_member(target_conversation_id) then
    raise exception 'Conversation not found';
  end if;
  delete from public.messages where conversation_id = target_conversation_id;
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

create or replace function public.touch_last_seen(online_visible boolean default true)
returns void language sql security definer set search_path = public
as $$
  update public.profiles
  set last_seen_at = now(),
      show_online_status = coalesce(online_visible, true)
  where id = auth.uid()
$$;

create or replace function public.set_conversation_pref(
  target_conversation_id uuid,
  p_pinned boolean default null,
  p_archived boolean default null,
  p_muted boolean default null,
  p_cleared_before_at timestamptz default null
)
returns public.conversation_prefs language plpgsql security definer set search_path = public
as $$
declare
  me_id uuid := auth.uid();
  pref public.conversation_prefs;
begin
  if me_id is null or not public.is_conversation_member(target_conversation_id) then
    raise exception 'Conversation not found';
  end if;

  insert into public.conversation_prefs (
    conversation_id, user_id, pinned_at, archived, muted, cleared_before_at, updated_at
  )
  values (
    target_conversation_id,
    me_id,
    case when p_pinned is true then now() else null end,
    coalesce(p_archived, false),
    coalesce(p_muted, false),
    p_cleared_before_at,
    now()
  )
  on conflict (conversation_id, user_id) do update
  set pinned_at = case
        when p_pinned is true then coalesce(conversation_prefs.pinned_at, now())
        when p_pinned is false then null
        else conversation_prefs.pinned_at
      end,
      archived = coalesce(p_archived, conversation_prefs.archived),
      muted = coalesce(p_muted, conversation_prefs.muted),
      cleared_before_at = coalesce(p_cleared_before_at, conversation_prefs.cleared_before_at),
      updated_at = now()
  returning * into pref;

  return pref;
end;
$$;

create or replace function public.search_conversation_messages(
  target_conversation_id uuid,
  query text,
  max_results integer default 40
)
returns setof public.messages language plpgsql stable security definer set search_path = public
as $$
declare
  clean text := regexp_replace(trim(coalesce(query, '')), '([\\%_])', '\\\1', 'g');
  cutoff timestamptz;
  capped integer := least(greatest(coalesce(max_results, 40), 1), 100);
begin
  if not public.is_conversation_member(target_conversation_id) then
    raise exception 'Conversation not found';
  end if;
  if char_length(clean) = 0 then
    return;
  end if;

  select cp.cleared_before_at into cutoff
  from public.conversation_prefs cp
  where cp.conversation_id = target_conversation_id and cp.user_id = auth.uid();

  return query
  select m.*
  from public.messages m
  where m.conversation_id = target_conversation_id
    and (cutoff is null or m.created_at > cutoff)
    and (
      m.text ilike '%' || clean || '%' escape '\'
      or coalesce(m.file_name, '') ilike '%' || clean || '%' escape '\'
      or m.sender_name ilike '%' || clean || '%' escape '\'
    )
  order by m.created_at desc
  limit capped;
end;
$$;

create or replace function public.list_conversation_media(
  target_conversation_id uuid,
  media_kind text default 'all',
  max_results integer default 60
)
returns setof public.messages language plpgsql stable security definer set search_path = public
as $$
declare
  cutoff timestamptz;
  capped integer := least(greatest(coalesce(max_results, 60), 1), 120);
begin
  if not public.is_conversation_member(target_conversation_id) then
    raise exception 'Conversation not found';
  end if;

  select cp.cleared_before_at into cutoff
  from public.conversation_prefs cp
  where cp.conversation_id = target_conversation_id and cp.user_id = auth.uid();

  return query
  select m.*
  from public.messages m
  where m.conversation_id = target_conversation_id
    and (cutoff is null or m.created_at > cutoff)
    and m.is_view_once = false
    and (
      case media_kind
        when 'media' then m.image_path is not null or m.file_type = 'image/gif'
        when 'files' then (m.file_path is not null and coalesce(m.file_type, '') <> 'image/gif') or m.audio_path is not null
        else m.image_path is not null or m.file_path is not null or m.audio_path is not null
      end
    )
  order by m.created_at desc
  limit capped;
end;
$$;

revoke all on function public.username_available(text)                 from public;
grant execute on function public.username_available(text)             to anon, authenticated;

revoke all on function public.ensure_my_profile()                     from public, anon;
revoke all on function public.update_my_profile(text, text, text, text) from public, anon;
revoke all on function public.set_my_avatar(text, text)               from public, anon;
revoke all on function public.change_my_username(text)                 from public, anon;
revoke all on function public.change_my_password(text, text)           from public, anon;
revoke all on function public.admin_reset_user_password(text, text)    from public, anon;
revoke all on function public.touch_last_seen(boolean)                 from public, anon;
revoke all on function public.open_conversation(uuid)                 from public, anon;
revoke all on function public.delete_conversation(uuid)               from public, anon;
revoke all on function public.pin_conversation_message(uuid, uuid)    from public, anon;
revoke all on function public.set_conversation_pref(uuid, boolean, boolean, boolean, timestamptz) from public, anon;
revoke all on function public.search_conversation_messages(uuid, text, integer) from public, anon;
revoke all on function public.list_conversation_media(uuid, text, integer) from public, anon;
revoke all on function public.block_user(uuid)                        from public, anon;
revoke all on function public.unblock_user(uuid)                      from public, anon;
revoke all on function public.my_blocked_profiles()                   from public, anon;
revoke all on function public.toggle_message_reaction(uuid, text)     from public, anon;
revoke all on function public.mark_messages_delivered(uuid[])         from public, anon;
revoke all on function public.mark_messages_read(uuid[])              from public, anon;
revoke all on function public.claim_view_once(uuid)                   from public, anon;
revoke all on function public.finish_view_once(uuid)                  from public, anon;
revoke all on function public.delete_chat_messages(uuid[])            from public, anon;
revoke all on function public.clear_conversation_messages(uuid)       from public, anon;
revoke all on function public.purge_expired_view_once(uuid[])         from public, anon, authenticated;

grant execute on function public.ensure_my_profile()                  to authenticated;
grant execute on function public.update_my_profile(text, text, text, text) to authenticated;
grant execute on function public.set_my_avatar(text, text)            to authenticated;
grant execute on function public.change_my_username(text)             to authenticated;
grant execute on function public.change_my_password(text, text)       to authenticated;
grant execute on function public.admin_reset_user_password(text, text) to authenticated;
grant execute on function public.touch_last_seen(boolean)             to authenticated;
grant execute on function public.open_conversation(uuid)              to authenticated;
grant execute on function public.delete_conversation(uuid)            to authenticated;
grant execute on function public.pin_conversation_message(uuid, uuid) to authenticated;
grant execute on function public.set_conversation_pref(uuid, boolean, boolean, boolean, timestamptz) to authenticated;
grant execute on function public.search_conversation_messages(uuid, text, integer) to authenticated;
grant execute on function public.list_conversation_media(uuid, text, integer) to authenticated;
grant execute on function public.block_user(uuid)                     to authenticated;
grant execute on function public.unblock_user(uuid)                   to authenticated;
grant execute on function public.my_blocked_profiles()                to authenticated;
grant execute on function public.toggle_message_reaction(uuid, text)  to authenticated;
grant execute on function public.mark_messages_delivered(uuid[])      to authenticated;
grant execute on function public.mark_messages_read(uuid[])           to authenticated;
grant execute on function public.claim_view_once(uuid)                to authenticated;
grant execute on function public.finish_view_once(uuid)               to authenticated;
grant execute on function public.delete_chat_messages(uuid[])         to authenticated;
grant execute on function public.clear_conversation_messages(uuid)    to authenticated;


-- ============================================================================
-- 8. ROW LEVEL SECURITY
-- ============================================================================

alter table public.profiles           enable row level security;
alter table public.conversations      enable row level security;
alter table public.messages           enable row level security;
alter table public.pending_chats      enable row level security;
alter table public.blocks             enable row level security;
alter table public.conversation_prefs enable row level security;
alter table public.push_subscriptions enable row level security;

drop policy if exists "Allow reading profiles for search"       on public.profiles;
drop policy if exists "Allow creating profiles"                 on public.profiles;
drop policy if exists "Authenticated users can search profiles" on public.profiles;
create policy "Authenticated users can search profiles"
  on public.profiles for select to authenticated
  using (id = auth.uid() or public.can_contact_user(id));

drop policy if exists "Allow reading conversations"   on public.conversations;
drop policy if exists "Allow creating conversations"  on public.conversations;
drop policy if exists "Allow updating conversations"  on public.conversations;
drop policy if exists "Members can read conversations"    on public.conversations;
drop policy if exists "Members can create conversations"  on public.conversations;
drop policy if exists "Members can delete conversations"  on public.conversations;
create policy "Members can read conversations"
  on public.conversations for select to authenticated
  using (public.is_conversation_member(id));
create policy "Members can create conversations"
  on public.conversations for insert to authenticated
  with check (
    (user1_id = auth.uid() and public.can_contact_user(user2_id))
    or (user2_id = auth.uid() and public.can_contact_user(user1_id))
  );
create policy "Members can delete conversations"
  on public.conversations for delete to authenticated
  using (user1_id = auth.uid() or user2_id = auth.uid());

drop policy if exists "Allow reading messages"    on public.messages;
drop policy if exists "Allow inserting messages"  on public.messages;
drop policy if exists "Allow updating messages"   on public.messages;
drop policy if exists "Allow deleting messages"   on public.messages;
drop policy if exists "Members can read messages"             on public.messages;
drop policy if exists "Members can send their own messages"   on public.messages;
drop policy if exists "Senders can edit their messages"       on public.messages;
drop policy if exists "Senders can delete their messages"     on public.messages;
create policy "Members can read messages"
  on public.messages for select to authenticated
  using (public.is_conversation_member(conversation_id));
create policy "Members can send their own messages"
  on public.messages for insert to authenticated
  with check (public.is_conversation_member(conversation_id) and sender_id = auth.uid());
create policy "Senders can edit their messages"
  on public.messages for update to authenticated
  using (sender_id = auth.uid()) with check (sender_id = auth.uid());
create policy "Senders can delete their messages"
  on public.messages for delete to authenticated
  using (sender_id = auth.uid());

drop policy if exists "Allow reading pending chats"    on public.pending_chats;
drop policy if exists "Allow creating pending chats"   on public.pending_chats;
drop policy if exists "Allow cancelling pending chats" on public.pending_chats;
drop policy if exists "Users can read their pending chats"    on public.pending_chats;
drop policy if exists "Users can create their pending chats"  on public.pending_chats;
drop policy if exists "Users can cancel their pending chats"  on public.pending_chats;
create policy "Users can read their pending chats"
  on public.pending_chats for select to authenticated using (requester_id = auth.uid());
create policy "Users can create their pending chats"
  on public.pending_chats for insert to authenticated with check (requester_id = auth.uid());
create policy "Users can cancel their pending chats"
  on public.pending_chats for delete to authenticated using (requester_id = auth.uid());

drop policy if exists "Users can view their own blocks" on public.blocks;
create policy "Users can view their own blocks"
  on public.blocks for select to authenticated using (blocker_id = auth.uid());

drop policy if exists "Users manage own conversation prefs" on public.conversation_prefs;
create policy "Users manage own conversation prefs"
  on public.conversation_prefs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Users manage own push subscriptions" on public.push_subscriptions;
create policy "Users manage own push subscriptions"
  on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke update on public.messages from authenticated;
grant update (text, is_edited, edited_at) on public.messages to authenticated;


-- ============================================================================
-- 9. REALTIME
-- ============================================================================

alter table public.conversations replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.conversations;
exception when duplicate_object or sqlstate '55000' then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object or sqlstate '55000' then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.pending_chats;
exception when duplicate_object or sqlstate '55000' then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.profiles;
exception when duplicate_object or sqlstate '55000' then null;
end $$;


-- ============================================================================
-- 10. PRIVATE STORAGE (images, voice, files, profile avatars)
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('chat-images', 'chat-images', false, 5242880,
    array['image/jpeg', 'image/png', 'image/gif', 'image/webp']),
  ('chat-voice', 'chat-voice', false, 10485760,
    array['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav']),
  ('chat-files', 'chat-files', false, 26214400,
    array[
      'application/pdf', 'text/plain', 'text/csv',
      'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'video/mp4', 'video/webm', 'video/quicktime', 'image/gif'
    ]),
  ('profile-avatars', 'profile-avatars', false, 5242880,
    array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public             = false,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "chat media read"   on storage.objects;
drop policy if exists "chat media upload" on storage.objects;
drop policy if exists "chat media delete" on storage.objects;
drop policy if exists "chat files read"   on storage.objects;
drop policy if exists "chat files upload" on storage.objects;
drop policy if exists "chat files delete" on storage.objects;
drop policy if exists "avatar read"       on storage.objects;
drop policy if exists "avatar write"      on storage.objects;
drop policy if exists "avatar delete"     on storage.objects;

create policy "chat media read" on storage.objects for select to authenticated
  using (bucket_id in ('chat-images', 'chat-voice', 'chat-files') and public.can_access_chat_media(name));
create policy "chat media upload" on storage.objects for insert to authenticated
  with check (bucket_id in ('chat-images', 'chat-voice', 'chat-files') and public.can_access_chat_media(name));
create policy "chat media delete" on storage.objects for delete to authenticated
  using (bucket_id in ('chat-images', 'chat-voice', 'chat-files') and public.can_access_chat_media(name));

create policy "avatar read" on storage.objects for select to authenticated
  using (bucket_id = 'profile-avatars');
create policy "avatar write" on storage.objects for insert to authenticated
  with check (bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatar delete" on storage.objects for delete to authenticated
  using (bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
