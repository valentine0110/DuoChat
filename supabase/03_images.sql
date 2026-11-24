-- DuoChat: image messages
-- Run this after 02_rls_and_realtime.sql. Safe to re-run, and safe on an existing database.

-- 1. Case-insensitive unique usernames (the app looks usernames up case-insensitively).
--    If this fails with "could not create unique index", you already have two usernames that
--    differ only by case (e.g. "Alex" and "alex"). Rename or delete one, then re-run.
create unique index if not exists uq_profiles_username_lower
  on public.profiles (lower(username));

-- 2. Image columns on messages. Text becomes optional for image-only messages.
alter table public.messages
  add column if not exists image_url  text,
  add column if not exists image_path text;

alter table public.messages
  alter column text set default '';

alter table public.messages
  drop constraint if exists messages_has_content;
alter table public.messages
  add constraint messages_has_content
  check (char_length(text) > 0 or image_path is not null);

-- 3. Storage bucket for chat images (public URLs, 5 MB limit, images only)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-images',
  'chat-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/gif', 'image/webp']
)
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 4. Storage policies (anon key may upload / read / delete inside this bucket only)
drop policy if exists "chat-images read" on storage.objects;
create policy "chat-images read"
  on storage.objects for select
  using (bucket_id = 'chat-images');

drop policy if exists "chat-images upload" on storage.objects;
create policy "chat-images upload"
  on storage.objects for insert
  with check (bucket_id = 'chat-images');

drop policy if exists "chat-images delete" on storage.objects;
create policy "chat-images delete"
  on storage.objects for delete
  using (bucket_id = 'chat-images');
