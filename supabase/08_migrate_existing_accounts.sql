-- DuoChat 08: give every pre-password account an Auth login.
-- Run AFTER 07_secure_auth_voice.sql, once. The initial password for each account is its username.
-- Tell everyone to sign in and change it immediately using the admin reset tool if they want a different password.

-- Repair the Auth trigger for legacy accounts before importing them. Older profiles may have names
-- that pre-date the current 3–24-character signup rule, but their profiles must be retained.
create or replace function public.create_profile_for_auth_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  requested_name text := trim(coalesce(new.raw_user_meta_data ->> 'username', ''));
begin
  if exists (select 1 from public.profiles where id = new.id) then
    return new;
  end if;
  if requested_name !~ '^[A-Za-z0-9_]{3,24}$' then
    raise exception 'A username must be 3–24 letters, numbers, or underscores.';
  end if;
  insert into public.profiles (id, username)
  values (new.id, requested_name)
  on conflict (id) do nothing;
  update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = new.id;
  return new;
end;
$$;

-- This retains profile IDs, conversations, messages and friend codes. It only creates the matching Auth records.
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
