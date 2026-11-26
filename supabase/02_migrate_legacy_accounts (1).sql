-- DuoChat 02: migrate and repair accounts that pre-date password login.
-- Replaces the old scripts 08, 09 and 10. (Old 13, "recover stuck view-once photos", is gone:
-- view-once is now handled inside 01_setup.sql, and re-running old 13 would bring back
-- photos that were really opened.)
--
-- Run AFTER 01_setup.sql. You only need this if your database already had users/chats from the
-- time before password login, or if Auth reports "Database error finding user" or shows
-- "Account created" but won't sign in. On a brand-new project you can skip it.
-- Safe to re-run: every step only touches rows that still need fixing.
--
-- !! Each migrated account starts with its USERNAME as its password. Tell people to change it
--    (or reset it with your admin tool) straight away.


-- 1. Give every profile that has no login an Auth user. Profile ids, friend codes, conversations
--    and messages are kept; only the matching Auth records are created.
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select
  p.id,
  '00000000-0000-0000-0000-000000000000'::uuid,
  'authenticated',
  'authenticated',
  lower(p.username) || '@users.duochat.app',
  crypt(p.username, gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('username', p.username),
  now(),
  now()
from public.profiles p
where not exists (select 1 from auth.users u where u.id = p.id)
  and not exists (select 1 from auth.users u where lower(u.email) = lower(p.username) || '@users.duochat.app');

insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
select
  p.id,
  p.id,
  jsonb_build_object('sub', p.id::text, 'email', lower(p.username) || '@users.duochat.app', 'email_verified', true),
  'email',
  lower(p.username) || '@users.duochat.app',
  now(), now(), now()
from public.profiles p
where exists (select 1 from auth.users u where u.id = p.id)
  and not exists (select 1 from auth.identities i where i.provider = 'email' and i.user_id = p.id);


-- 2. Repair Auth rows created by direct SQL. Supabase Auth needs its token fields to be empty
--    strings, not NULL, otherwise it cannot look any user up ("Database error finding user").
--    The loop skips columns your Auth version does not have.
do $$
declare
  token_column text;
begin
  foreach token_column in array array[
    'confirmation_token', 'recovery_token', 'email_change_token_new',
    'email_change_token_current', 'phone_change_token', 'reauthentication_token',
    'email_change', 'phone_change'
  ] loop
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'auth' and table_name = 'users' and column_name = token_column
    ) then
      execute format('update auth.users set %1$I = '''' where %1$I is null', token_column);
    end if;
  end loop;
end $$;

-- Make sure the metadata Auth reads when loading a user is present (only rows that are missing it).
update auth.users
set raw_app_meta_data  = coalesce(raw_app_meta_data, '{"provider":"email","providers":["email"]}'::jsonb),
    raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb),
    aud  = coalesce(aud, 'authenticated'),
    role = coalesce(role, 'authenticated')
where raw_app_meta_data is null or raw_user_meta_data is null or aud is null or role is null;


-- 3. Activate username/password accounts that were created while email confirmation was on.
update auth.users
set email_confirmed_at = coalesce(email_confirmed_at, now()),
    updated_at = now()
where email_confirmed_at is null
  and (lower(email) like '%@users.duochat.app'
       or lower(email) like 'duochat.%@gmail.com');


-- 4. Check: this should return ZERO rows. Any row listed is a profile that still has no login,
--    usually because a different account already uses the same internal email address.
select p.id, p.username as profile_without_login
from public.profiles p
where not exists (select 1 from auth.users u where u.id = p.id);
