-- DuoChat 10: activate all existing username/password accounts.
-- Run once after updating 07_secure_auth_voice.sql. This fixes accounts that were created while
-- Supabase email confirmation was enabled, including an account that showed “Account created”.

update auth.users
set email_confirmed_at = coalesce(email_confirmed_at, now()),
    updated_at = now()
where lower(email) like '%@users.duochat.app'
   or lower(email) like 'duochat.%@gmail.com';
