-- DuoChat 16: attachments, profile photos, editable identities, and private blocking.
-- Run after 15.

alter table public.profiles add column if not exists avatar_url text, add column if not exists avatar_path text;
alter table public.messages
  add column if not exists file_url text,
  add column if not exists file_path text,
  add column if not exists file_name text,
  add column if not exists file_type text,
  add column if not exists file_size integer;
alter table public.messages drop constraint if exists messages_has_content;
alter table public.messages add constraint messages_has_content check (
  char_length(text) > 0 or image_path is not null or audio_path is not null or file_path is not null or is_view_once
);

create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.blocks enable row level security;

create or replace function public.can_contact_user(target uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select auth.uid() is not null and not exists (
  select 1 from public.blocks where (blocker_id = auth.uid() and blocked_id = target) or (blocker_id = target and blocked_id = auth.uid())
) $$;

create or replace function public.is_conversation_member(target uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select exists (
  select 1 from public.conversations c
  where c.id = target and (c.user1_id = auth.uid() or c.user2_id = auth.uid())
    and public.can_contact_user(case when c.user1_id = auth.uid() then c.user2_id else c.user1_id end)
) $$;

create or replace function public.block_user(target uuid)
returns void language plpgsql security definer set search_path = public
as $$ begin
  if target = auth.uid() or not exists (select 1 from public.profiles where id = target) then raise exception 'User not found'; end if;
  insert into public.blocks (blocker_id, blocked_id) values (auth.uid(), target) on conflict do nothing;
end $$;
create or replace function public.unblock_user(target uuid)
returns void language sql security definer set search_path = public
as $$ delete from public.blocks where blocker_id = auth.uid() and blocked_id = target $$;
create or replace function public.set_my_avatar(new_path text, new_url text)
returns void language sql security definer set search_path = public
as $$ update public.profiles set avatar_path = new_path, avatar_url = new_url where id = auth.uid() $$;
grant execute on function public.block_user(uuid), public.unblock_user(uuid), public.set_my_avatar(text,text) to authenticated;

drop policy if exists "Authenticated users can search profiles" on public.profiles;
create policy "Authenticated users can search profiles" on public.profiles for select to authenticated using (id = auth.uid() or public.can_contact_user(id));
drop policy if exists "Members can read conversations" on public.conversations;
create policy "Members can read conversations" on public.conversations for select to authenticated using (public.is_conversation_member(id));
drop policy if exists "Members can create conversations" on public.conversations;
create policy "Members can create conversations" on public.conversations for insert to authenticated with check (
  (user1_id = auth.uid() and public.can_contact_user(user2_id)) or (user2_id = auth.uid() and public.can_contact_user(user1_id))
);
drop policy if exists "Members can read messages" on public.messages;
create policy "Members can read messages" on public.messages for select to authenticated using (public.is_conversation_member(conversation_id));
drop policy if exists "Members can send their own messages" on public.messages;
create policy "Members can send their own messages" on public.messages for insert to authenticated with check (sender_id = auth.uid() and public.is_conversation_member(conversation_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-files','chat-files',false,26214400,array['application/pdf','text/plain','text/csv','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation','video/mp4','video/webm','video/quicktime','image/gif']),
       ('profile-avatars','profile-avatars',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists "chat files read" on storage.objects; drop policy if exists "chat files upload" on storage.objects; drop policy if exists "chat files delete" on storage.objects;
create policy "chat files read" on storage.objects for select to authenticated using (bucket_id='chat-files' and public.can_access_chat_media(name));
create policy "chat files upload" on storage.objects for insert to authenticated with check (bucket_id='chat-files' and public.can_access_chat_media(name));
create policy "chat files delete" on storage.objects for delete to authenticated using (bucket_id='chat-files' and public.can_access_chat_media(name));
drop policy if exists "avatar read" on storage.objects; drop policy if exists "avatar write" on storage.objects; drop policy if exists "avatar delete" on storage.objects;
create policy "avatar read" on storage.objects for select to authenticated using (bucket_id='profile-avatars');
create policy "avatar write" on storage.objects for insert to authenticated with check (bucket_id='profile-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatar delete" on storage.objects for delete to authenticated using (bucket_id='profile-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
