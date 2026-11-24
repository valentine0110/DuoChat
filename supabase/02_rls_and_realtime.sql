-- DuoChat Row Level Security & Supabase Realtime Setup
-- Run this after 01_schema.sql. Safe to re-run.

-- Enable full replica identity so Realtime DELETE/UPDATE payloads include row IDs
alter table public.conversations replica identity full;
alter table public.messages replica identity full;

-- Enable Row Level Security
alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;

-- Profiles policies
drop policy if exists "Allow reading profiles for search" on public.profiles;
create policy "Allow reading profiles for search"
  on public.profiles for select using (true);

drop policy if exists "Allow creating profiles" on public.profiles;
create policy "Allow creating profiles"
  on public.profiles for insert with check (true);

-- Conversations policies
drop policy if exists "Allow reading conversations" on public.conversations;
create policy "Allow reading conversations"
  on public.conversations for select using (true);

drop policy if exists "Allow creating conversations" on public.conversations;
create policy "Allow creating conversations"
  on public.conversations for insert with check (true);

drop policy if exists "Allow updating conversations" on public.conversations;
create policy "Allow updating conversations"
  on public.conversations for update using (true);

-- Messages policies
drop policy if exists "Allow reading messages" on public.messages;
create policy "Allow reading messages"
  on public.messages for select using (true);

drop policy if exists "Allow inserting messages" on public.messages;
create policy "Allow inserting messages"
  on public.messages for insert with check (true);

drop policy if exists "Allow updating messages" on public.messages;
create policy "Allow updating messages"
  on public.messages for update using (true);

drop policy if exists "Allow deleting messages" on public.messages;
create policy "Allow deleting messages"
  on public.messages for delete using (true);

-- Add tables to Supabase Realtime publication (skips tables already added)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversations'
  ) then
    alter publication supabase_realtime add table public.conversations;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;
