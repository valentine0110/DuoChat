-- DuoChat 01: complete database setup.
-- Replaces the old scripts 01, 02, 03, 04, 05, 06, 07, 11 and 12.
--
-- Run this on a brand-new Supabase project OR on top of any older DuoChat database.
-- It is safe to re-run as many times as you like.
--
-- If section 2 fails with "could not create unique index", two usernames differ only by
-- case (e.g. "Alex" and "alex"). Rename or delete one of them, then re-run.

create extension if not exists "pgcrypto";


-- ============================================================================
-- 1. TABLES
-- ============================================================================

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  username text unique not null,
  friend_code text unique not null
    default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
  created_at timestamptz not null default now()
);
alter table public.profiles add column if not exists is_admin boolean not null default false;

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
  reactions jsonb not null default '{}'::jsonb,
  is_edited boolean not null default false,
  edited_at timestamptz,
  created_at timestamptz not null default now()
);

-- Everything added after the first version (images, voice, replies, receipts, view-once).
-- "add column if not exists" makes this a no-op on databases that already have them.
alter table public.messages
  add column if not exists image_url         text,
  add column if not exists image_path        text,
  add column if not exists audio_url         text,
  add column if not exists audio_path        text,
  add column if not exists audio_duration_ms integer,
  add column if not exists reply_to_id       uuid references public.messages(id) on delete set null,
  add column if not exists reply_to_text     text,
  add column if not exists reply_to_sender   text,
  add column if not exists delivered_at      timestamptz,
  add column if not exists read_at           timestamptz,
  add column if not exists is_view_once      boolean not null default false,
  add column if not exists viewed_at         timestamptz;

alter table public.messages alter column text set default '';

-- A message needs text, an image, a voice clip, or be a view-once photo
-- (a view-once row legitimately has nothing left after it has been opened).
alter table public.messages drop constraint if exists messages_has_content;
alter table public.messages add constraint messages_has_content
  check (char_length(text) > 0 or image_path is not null or audio_path is not null or is_view_once);

alter table public.messages drop constraint if exists messages_voice_duration;
alter table public.messages add constraint messages_voice_duration
  check (audio_duration_ms is null or audio_duration_ms between 1 and 600000);

-- Invitations to a username that has not registered yet.
create table if not exists public.pending_chats (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  recipient_username text not null,
  created_at timestamptz not null default now()
);


-- ============================================================================
-- 2. INDEXES
-- ============================================================================

-- Case-insensitive unique usernames (this also serves case-insensitive lookups).
create unique index if not exists uq_profiles_username_lower on public.profiles (lower(username));
-- The two indexes below duplicated the unique constraints / index above.
drop index if exists public.idx_profiles_username;
drop index if exists public.idx_profiles_friend_code;

create index if not exists idx_conversations_users on public.conversations (user1_id, user2_id);
-- RLS checks "user1_id = me OR user2_id = me"; this makes the user2 side fast too.
create index if not exists idx_conversations_user2 on public.conversations (user2_id);

create index if not exists idx_messages_conversation_created on public.messages (conversation_id, created_at asc);
create index if not exists idx_messages_reply_to on public.messages (reply_to_id);
create index if not exists idx_messages_unread on public.messages (conversation_id, sender_id) where read_at is null;

create unique index if not exists uq_pending_chats_requester_recipient
  on public.pending_chats (requester_id, lower(recipient_username));
create index if not exists idx_pending_chats_recipient_username
  on public.pending_chats (lower(recipient_username));


-- ============================================================================
-- 3. HELPER FUNCTIONS
-- ============================================================================

create or replace function public.is_conversation_member(target uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.conversations
    where id = target and (user1_id = auth.uid() or user2_id = auth.uid())
  )
$$;

-- Storage paths look like "<conversation_id>/<file>". The old policy cast the first folder to uuid
-- directly, which can throw an error if Postgres evaluates it for a file that is not a uuid path.
-- CASE guarantees the format is checked before the cast happens.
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

revoke all on function public.is_conversation_member(uuid) from public, anon;
revoke all on function public.can_access_chat_media(text) from public, anon;
grant execute on function public.is_conversation_member(uuid) to authenticated;
grant execute on function public.can_access_chat_media(text) to authenticated;


-- ============================================================================
-- 4. AUTH -> PROFILE TRIGGER (profiles are only created from Auth sign-ups)
-- ============================================================================

create or replace function public.create_profile_for_auth_user()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  requested_name text := trim(coalesce(new.raw_user_meta_data ->> 'username', ''));
begin
  -- Legacy profiles keep their existing names; the Auth row is being attached to them.
  if exists (select 1 from public.profiles where id = new.id) then
    return new;
  end if;
  if requested_name !~ '^[A-Za-z0-9_]{3,24}$' then
    raise exception 'A username must be 3–24 letters, numbers, or underscores.';
  end if;
  insert into public.profiles (id, username)
  values (new.id, requested_name)
  on conflict (id) do nothing;
  -- The address is an internal identifier, never a real mailbox: confirm it so Supabase's
  -- email-confirmation setting cannot block username/password accounts.
  update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = new.id;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute procedure public.create_profile_for_auth_user();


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
-- Clients cannot fake another sender name, pre-set read/delivered/viewed stamps, or pre-fill
-- reactions on a new message. (Inserts made from the SQL editor / service role are untouched.)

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
-- 7. RPC FUNCTIONS (the only way to change receipts, reactions, view-once, deletes)
-- ============================================================================

create or replace function public.toggle_message_reaction(target_message_id uuid, target_emoji text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  current_reactions jsonb;
  actor_name text;
  values_for_emoji jsonb;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if char_length(target_emoji) < 1 or char_length(target_emoji) > 32 then raise exception 'Invalid reaction'; end if;

  select username into actor_name from public.profiles where id = auth.uid();
  if actor_name is null then raise exception 'Profile not found'; end if;

  select reactions into current_reactions
  from public.messages
  where id = target_message_id and public.is_conversation_member(conversation_id)
  for update;
  if current_reactions is null then raise exception 'Message not found'; end if;

  values_for_emoji := coalesce(current_reactions -> target_emoji, '[]'::jsonb);
  if values_for_emoji ? actor_name then
    values_for_emoji := (
      select coalesce(jsonb_agg(value), '[]'::jsonb)
      from jsonb_array_elements_text(values_for_emoji) value
      where value <> actor_name
    );
  else
    values_for_emoji := values_for_emoji || jsonb_build_array(actor_name);
  end if;

  if jsonb_array_length(values_for_emoji) = 0 then
    current_reactions := current_reactions - target_emoji;
  else
    current_reactions := jsonb_set(current_reactions, array[target_emoji], values_for_emoji, true);
  end if;

  update public.messages set reactions = current_reactions where id = target_message_id;
  return current_reactions;
end;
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
    and m.sender_id <> auth.uid()
    and m.delivered_at is null
    and public.is_conversation_member(m.conversation_id);
  get diagnostics updated_count = row_count;
  return updated_count;
end;
$$;

-- Only touches rows that still need a stamp, so repeated calls do not rewrite rows
-- and flood Realtime with pointless UPDATE events.
create or replace function public.mark_messages_read(target_ids uuid[])
returns integer language plpgsql security definer set search_path = public
as $$
declare
  updated_count integer;
begin
  update public.messages m
  set delivered_at = coalesce(m.delivered_at, now()),
      read_at = coalesce(m.read_at, now())
  where m.id = any(target_ids)
    and m.sender_id <> auth.uid()
    and (m.read_at is null or m.delivered_at is null)
    and public.is_conversation_member(m.conversation_id);
  get diagnostics updated_count = row_count;
  return updated_count;
end;
$$;

-- VIEW-ONCE PHOTOS
-- The old version cleared image_path in the same statement that marked the photo as opened.
-- If anything went wrong right after that (double tap / double call, a Realtime update replacing
-- the message in the app, a failed signed-URL request), the photo was lost and the recipient only
-- ever saw "This photo was already opened" even though they never saw it.
--
-- Now: the first claim stamps viewed_at but KEEPS the photo pointer, and the same recipient can
-- claim again for a short grace window (2 minutes) to recover from those failures. Once the window
-- has passed, the pointer is cleared for good by purge_expired_view_once().
create or replace function public.purge_expired_view_once(target_conversation_ids uuid[])
returns void language sql security definer set search_path = public
as $$
  update public.messages m
  set image_url = null, image_path = null
  where m.conversation_id = any(target_conversation_ids)
    and m.is_view_once
    and m.viewed_at is not null
    and m.viewed_at <= now() - interval '2 minutes'
    and (m.image_path is not null or m.image_url is not null)
    and public.is_conversation_member(m.conversation_id)
$$;

-- Returns boolean on purpose (see old 12): true = the caller may show the photo now.
drop function if exists public.claim_view_once(uuid);
create function public.claim_view_once(target_id uuid)
returns boolean language plpgsql security definer set search_path = public
as $$
declare
  claimed boolean := false;
  conv uuid;
begin
  select conversation_id into conv from public.messages where id = target_id;
  if conv is null then
    return false;
  end if;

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

-- Signed-in users only. (revoke from public alone does not remove Supabase's explicit anon grant.)
revoke all on function public.toggle_message_reaction(uuid, text)    from public, anon;
revoke all on function public.mark_messages_delivered(uuid[])        from public, anon;
revoke all on function public.mark_messages_read(uuid[])             from public, anon;
revoke all on function public.claim_view_once(uuid)                  from public, anon;
revoke all on function public.delete_chat_messages(uuid[])           from public, anon;
revoke all on function public.clear_conversation_messages(uuid)      from public, anon;
-- Internal helper: only the functions above call it, clients never do.
revoke all on function public.purge_expired_view_once(uuid[])        from public, anon, authenticated;
grant execute on function public.toggle_message_reaction(uuid, text)  to authenticated;
grant execute on function public.mark_messages_delivered(uuid[])      to authenticated;
grant execute on function public.mark_messages_read(uuid[])           to authenticated;
grant execute on function public.claim_view_once(uuid)                to authenticated;
grant execute on function public.delete_chat_messages(uuid[])         to authenticated;
grant execute on function public.clear_conversation_messages(uuid)    to authenticated;


-- ============================================================================
-- 8. ROW LEVEL SECURITY
-- ============================================================================

alter table public.profiles      enable row level security;
alter table public.conversations enable row level security;
alter table public.messages      enable row level security;
alter table public.pending_chats enable row level security;

-- Remove every old policy name (the original open "anon" ones and the secure ones) so re-runs work.
drop policy if exists "Allow reading profiles for search"      on public.profiles;
drop policy if exists "Allow creating profiles"                on public.profiles;
drop policy if exists "Authenticated users can search profiles" on public.profiles;

drop policy if exists "Allow reading conversations"  on public.conversations;
drop policy if exists "Allow creating conversations" on public.conversations;
drop policy if exists "Allow updating conversations" on public.conversations;
drop policy if exists "Members can read conversations"   on public.conversations;
drop policy if exists "Members can create conversations" on public.conversations;

drop policy if exists "Allow reading messages"   on public.messages;
drop policy if exists "Allow inserting messages" on public.messages;
drop policy if exists "Allow updating messages"  on public.messages;
drop policy if exists "Allow deleting messages"  on public.messages;
drop policy if exists "Members can read messages"            on public.messages;
drop policy if exists "Members can send their own messages"  on public.messages;
drop policy if exists "Senders can edit their messages"      on public.messages;
drop policy if exists "Senders can delete their messages"    on public.messages;

drop policy if exists "Allow reading pending chats"   on public.pending_chats;
drop policy if exists "Allow creating pending chats"  on public.pending_chats;
drop policy if exists "Allow cancelling pending chats" on public.pending_chats;
drop policy if exists "Users can read their pending chats"   on public.pending_chats;
drop policy if exists "Users can create their pending chats" on public.pending_chats;
drop policy if exists "Users can cancel their pending chats" on public.pending_chats;

-- No insert/update/delete policy on profiles: profiles are created by the Auth trigger only,
-- and nobody can edit their own row (so nobody can make themselves an admin).
create policy "Authenticated users can search profiles"
  on public.profiles for select to authenticated using (true);

create policy "Members can read conversations"
  on public.conversations for select to authenticated
  using (user1_id = auth.uid() or user2_id = auth.uid());
create policy "Members can create conversations"
  on public.conversations for insert to authenticated
  with check (user1_id = auth.uid() or user2_id = auth.uid());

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

create policy "Users can read their pending chats"
  on public.pending_chats for select to authenticated using (requester_id = auth.uid());
create policy "Users can create their pending chats"
  on public.pending_chats for insert to authenticated with check (requester_id = auth.uid());
create policy "Users can cancel their pending chats"
  on public.pending_chats for delete to authenticated using (requester_id = auth.uid());

-- Direct edits are limited to the three columns an "edit message" action needs. Without this, a
-- sender could directly rewrite their own message's read/viewed stamps, reactions or media
-- paths. Receipts, reactions and view-once go through the functions in section 7, which run
-- with owner rights and are not affected.
revoke update on public.messages from authenticated;
grant update (text, is_edited, edited_at) on public.messages to authenticated;


-- ============================================================================
-- 9. PRIVATE STORAGE (images + voice)
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('chat-images', 'chat-images', false, 5242880,
    array['image/jpeg', 'image/png', 'image/gif', 'image/webp']),
  ('chat-voice', 'chat-voice', false, 10485760,
    array['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav'])
on conflict (id) do update
  set public             = false,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "chat-images read"   on storage.objects;
drop policy if exists "chat-images upload" on storage.objects;
drop policy if exists "chat-images delete" on storage.objects;
drop policy if exists "chat media read"    on storage.objects;
drop policy if exists "chat media upload"  on storage.objects;
drop policy if exists "chat media delete"  on storage.objects;

create policy "chat media read" on storage.objects for select to authenticated
  using (bucket_id in ('chat-images', 'chat-voice') and public.can_access_chat_media(name));
create policy "chat media upload" on storage.objects for insert to authenticated
  with check (bucket_id in ('chat-images', 'chat-voice') and public.can_access_chat_media(name));
create policy "chat media delete" on storage.objects for delete to authenticated
  using (bucket_id in ('chat-images', 'chat-voice') and public.can_access_chat_media(name));


-- ============================================================================
-- 10. REALTIME
-- ============================================================================

-- Full replica identity so DELETE/UPDATE payloads include the row data.
alter table public.conversations replica identity full;
alter table public.messages      replica identity full;
alter table public.pending_chats replica identity full;

do $$
declare
  t text;
begin
  foreach t in array array['conversations', 'messages', 'pending_chats'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;


-- ============================================================================
-- FIRST ADMIN (run by hand once, after creating your own account)
-- ============================================================================
-- update public.profiles set is_admin = true where username = 'your_username';
