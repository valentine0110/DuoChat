-- ============================================================================
-- DuoChat 02: Legacy Account Migration & Auth Repair (Optional)
-- ============================================================================
-- Run AFTER 01_setup.sql only if migrating accounts created before password
-- login or repairing manually inserted auth.users rows.
-- Safe to re-run: only touches rows that still need repair.
--
-- Migrated pre-password accounts start with their USERNAME as their password;
-- ask users to change or reset it right away.
-- ============================================================================

-- 1. Create auth.users + auth.identities for any orphaned pre-password profiles.
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select
  p.id,
  '00000000-0000-0000-0000-000000000000'::uuid,
  'authenticated',
  'authenticated',
  'duochat.' || lower(p.username) || '@gmail.com',
  crypt(p.username, gen_salt('bf', 10)),
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('username', p.username),
  now(),
  now()
from public.profiles p
where not exists (select 1 from auth.users u where u.id = p.id)
  and not exists (
    select 1 from auth.users u
    where lower(u.email) in (
      'duochat.' || lower(p.username) || '@gmail.com',
      lower(p.username) || '@users.duochat.app'
    )
  );

-- Modern GoTrue stores provider_id = user_id::text for email identities.
insert into auth.identities (
  id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
)
select
  gen_random_uuid(),
  u.id,
  jsonb_build_object(
    'sub', u.id::text,
    'email', u.email,
    'username', p.username,
    'email_verified', true,
    'phone_verified', false
  ),
  'email',
  u.id::text,
  now(), now(), now()
from auth.users u
join public.profiles p on p.id = u.id
where not exists (
  select 1 from auth.identities i where i.provider = 'email' and i.user_id = u.id
);

-- Remove duplicate legacy email identities where a native UUID-keyed identity also exists.
delete from auth.identities legacy
where legacy.provider = 'email'
  and position('@' in legacy.provider_id) > 0
  and exists (
    select 1 from auth.identities modern
    where modern.user_id = legacy.user_id
      and modern.provider = 'email'
      and modern.id <> legacy.id
  );


-- 2. Repair GoTrue token columns on manually created auth.users rows
--    (NULL tokens cause "Database error finding user" during sign-in).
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

update auth.users
set raw_app_meta_data  = coalesce(raw_app_meta_data, '{"provider":"email","providers":["email"]}'::jsonb),
    raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb),
    aud  = coalesce(aud, 'authenticated'),
    role = coalesce(role, 'authenticated'),
    email_confirmed_at = coalesce(email_confirmed_at, now()),
    updated_at = now()
where raw_app_meta_data is null
   or raw_user_meta_data is null
   or aud is null
   or role is null
   or (email_confirmed_at is null and (lower(email) like '%@users.duochat.app' or lower(email) like 'duochat.%@gmail.com'));


-- 3. Verification query (should return 0 rows).
select p.id, p.username as profile_without_login
from public.profiles p
where not exists (select 1 from auth.users u where u.id = p.id);
