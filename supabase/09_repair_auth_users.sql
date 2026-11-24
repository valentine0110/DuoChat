-- DuoChat 09: repair legacy Auth rows created by 08.
-- Run this once if Supabase Auth reports “Database error finding user”.
-- Supabase Auth expects token fields to be empty strings, not NULL. Direct SQL imports can
-- leave them NULL, which prevents Auth from looking up any user.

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

-- Ensure Auth can also read the basic metadata it uses when loading a legacy user.
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{"provider":"email","providers":["email"]}'::jsonb),
    raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb),
    aud = coalesce(aud, 'authenticated'),
    role = coalesce(role, 'authenticated');
