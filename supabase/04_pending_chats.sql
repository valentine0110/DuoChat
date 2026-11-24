-- DuoChat: allow someone to invite a username before that person has registered.
-- Run this after 01_schema.sql, 02_rls_and_realtime.sql and 03_images.sql.

create table if not exists public.pending_chats (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  recipient_username text not null,
  created_at timestamptz not null default now()
);

-- A user can have only one outstanding invitation for a given username.
create unique index if not exists uq_pending_chats_requester_recipient
  on public.pending_chats (requester_id, lower(recipient_username));

create index if not exists idx_pending_chats_recipient_username
  on public.pending_chats (lower(recipient_username));

alter table public.pending_chats enable row level security;
alter table public.pending_chats replica identity full;

drop policy if exists "Allow reading pending chats" on public.pending_chats;
create policy "Allow reading pending chats"
  on public.pending_chats for select using (true);

drop policy if exists "Allow creating pending chats" on public.pending_chats;
create policy "Allow creating pending chats"
  on public.pending_chats for insert with check (true);

drop policy if exists "Allow cancelling pending chats" on public.pending_chats;
create policy "Allow cancelling pending chats"
  on public.pending_chats for delete using (true);

-- When a profile is created, convert every matching username invitation into
-- a normal one-to-one conversation. This also handles the case where the
-- invitation was saved before the recipient ever opened DuoChat.
create or replace function public.create_conversations_for_pending_chats()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  invite record;
  first_user uuid;
  second_user uuid;
begin
  for invite in
    select id, requester_id
    from public.pending_chats
    where lower(recipient_username) = lower(new.username)
  loop
    first_user := least(invite.requester_id, new.id);
    second_user := greatest(invite.requester_id, new.id);

    if first_user <> second_user then
      insert into public.conversations (user1_id, user2_id, pair_key)
      values (
        first_user,
        second_user,
        first_user::text || '_' || second_user::text
      )
      on conflict (pair_key) do nothing;
    end if;
  end loop;

  delete from public.pending_chats
  where lower(recipient_username) = lower(new.username);

  return new;
end;
$$;

drop trigger if exists on_profile_created_match_pending_chats on public.profiles;
create trigger on_profile_created_match_pending_chats
after insert on public.profiles
for each row
execute function public.create_conversations_for_pending_chats();

-- Add pending invitations to Supabase Realtime so the sender's UI can refresh.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'pending_chats'
  ) then
    alter publication supabase_realtime add table public.pending_chats;
  end if;
end $$;
