-- DuoChat 07: password accounts, private media and voice messages.
-- Run after 06_improvements.sql. Read supabase/README.md before applying to an existing app.

-- New profiles are made only by the Auth trigger. Their profile id is the Auth user id.
alter table public.profiles add column if not exists is_admin boolean not null default false;

create or replace function public.create_profile_for_auth_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  requested_name text := trim(coalesce(new.raw_user_meta_data ->> 'username', ''));
begin
  -- Legacy profiles keep their existing names. The Auth record is being attached to them,
  -- not creating a new profile, so the current signup naming rule must not block it.
  if exists (select 1 from public.profiles where id = new.id) then
    return new;
  end if;
  if requested_name !~ '^[A-Za-z0-9_]{3,24}$' then
    raise exception 'A username must be 3–24 letters, numbers, or underscores.';
  end if;
  insert into public.profiles (id, username)
  values (new.id, requested_name)
  on conflict (id) do nothing;
  -- DuoChat's address is an internal Auth identifier, never a user's mailbox.
  -- Confirm it here so Supabase's optional email-confirmation setting cannot block username/password accounts.
  update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = new.id;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute procedure public.create_profile_for_auth_user();

-- Voice fields and content rule.
alter table public.messages
  add column if not exists audio_url text,
  add column if not exists audio_path text,
  add column if not exists audio_duration_ms integer;
alter table public.messages drop constraint if exists messages_has_content;
alter table public.messages add constraint messages_has_content
  check (char_length(text) > 0 or image_path is not null or audio_path is not null or is_view_once);
alter table public.messages drop constraint if exists messages_voice_duration;
alter table public.messages add constraint messages_voice_duration
  check (audio_duration_ms is null or audio_duration_ms between 1 and 600000);

-- Private media buckets. The app creates short-lived signed URLs after confirming chat membership.
update storage.buckets set public = false where id = 'chat-images';
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-voice', 'chat-voice', false, 10485760,
  array['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- An account can only access files under a conversation it belongs to.
create or replace function public.is_conversation_member(target uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.conversations where id = target and (user1_id = auth.uid() or user2_id = auth.uid())) $$;

drop policy if exists "chat-images read" on storage.objects;
drop policy if exists "chat-images upload" on storage.objects;
drop policy if exists "chat-images delete" on storage.objects;
drop policy if exists "chat media read" on storage.objects;
drop policy if exists "chat media upload" on storage.objects;
drop policy if exists "chat media delete" on storage.objects;
create policy "chat media read" on storage.objects for select to authenticated
  using (bucket_id in ('chat-images', 'chat-voice') and public.is_conversation_member((storage.foldername(name))[1]::uuid));
create policy "chat media upload" on storage.objects for insert to authenticated
  with check (bucket_id in ('chat-images', 'chat-voice') and public.is_conversation_member((storage.foldername(name))[1]::uuid));
create policy "chat media delete" on storage.objects for delete to authenticated
  using (bucket_id in ('chat-images', 'chat-voice') and public.is_conversation_member((storage.foldername(name))[1]::uuid));

-- Replace the open anon policies with membership-based policies.
drop policy if exists "Allow reading profiles for search" on public.profiles;
drop policy if exists "Allow creating profiles" on public.profiles;
drop policy if exists "Allow reading conversations" on public.conversations;
drop policy if exists "Allow creating conversations" on public.conversations;
drop policy if exists "Allow updating conversations" on public.conversations;
drop policy if exists "Allow reading messages" on public.messages;
drop policy if exists "Allow inserting messages" on public.messages;
drop policy if exists "Allow updating messages" on public.messages;
drop policy if exists "Allow deleting messages" on public.messages;

create policy "Authenticated users can search profiles" on public.profiles for select to authenticated using (true);
create policy "Members can read conversations" on public.conversations for select to authenticated using (user1_id = auth.uid() or user2_id = auth.uid());
create policy "Members can create conversations" on public.conversations for insert to authenticated with check (user1_id = auth.uid() or user2_id = auth.uid());
create policy "Members can read messages" on public.messages for select to authenticated using (public.is_conversation_member(conversation_id));
create policy "Members can send their own messages" on public.messages for insert to authenticated with check (public.is_conversation_member(conversation_id) and sender_id = auth.uid());
create policy "Senders can edit their messages" on public.messages for update to authenticated using (sender_id = auth.uid()) with check (sender_id = auth.uid());
create policy "Senders can delete their messages" on public.messages for delete to authenticated using (sender_id = auth.uid());

-- Reactions are changed through a locked server-side function, so a friend cannot overwrite another
-- person's reactions or edit a message just to react to it.
create or replace function public.toggle_message_reaction(target_message_id uuid, target_emoji text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  current_reactions jsonb;
  actor_name text;
  values_for_emoji jsonb;
begin
  if char_length(target_emoji) < 1 or char_length(target_emoji) > 32 then raise exception 'Invalid reaction'; end if;
  select username into actor_name from public.profiles where id = auth.uid();
  select reactions into current_reactions from public.messages where id = target_message_id and public.is_conversation_member(conversation_id) for update;
  if current_reactions is null then raise exception 'Message not found'; end if;
  values_for_emoji := coalesce(current_reactions -> target_emoji, '[]'::jsonb);
  if values_for_emoji ? actor_name then
    values_for_emoji := (select coalesce(jsonb_agg(value), '[]'::jsonb) from jsonb_array_elements_text(values_for_emoji) value where value <> actor_name);
  else
    values_for_emoji := values_for_emoji || jsonb_build_array(actor_name);
  end if;
  if jsonb_array_length(values_for_emoji) = 0 then current_reactions := current_reactions - target_emoji;
  else current_reactions := jsonb_set(current_reactions, array[target_emoji], values_for_emoji, true); end if;
  update public.messages set reactions = current_reactions where id = target_message_id;
  return current_reactions;
end;
$$;
grant execute on function public.toggle_message_reaction(uuid, text) to authenticated;
revoke all on function public.toggle_message_reaction(uuid, text) from public;

-- The first administrator is set manually after you create your own account:
-- update public.profiles set is_admin = true where username = 'your_username';
