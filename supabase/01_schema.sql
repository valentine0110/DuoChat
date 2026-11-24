-- DuoChat Schema: Profiles (unique username & code), 1-on-1 Conversations, and Messages

create extension if not exists "pgcrypto";

-- 1. User Profiles with unique username and auto-generated 6-char friend code
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  username text unique not null,
  friend_code text unique not null default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
  created_at timestamptz not null default now()
);

create index if not exists idx_profiles_username on public.profiles (lower(username));
create index if not exists idx_profiles_friend_code on public.profiles (friend_code);

-- 2. One-to-one Conversations between two profiles
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user1_id uuid not null references public.profiles(id) on delete cascade,
  user2_id uuid not null references public.profiles(id) on delete cascade,
  pair_key text unique not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_conversations_users on public.conversations (user1_id, user2_id);

-- 3. Messages inside a Conversation
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  sender_name text not null,
  text text not null,
  reactions jsonb not null default '{}'::jsonb,
  is_edited boolean not null default false,
  edited_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_conversation_created
  on public.messages (conversation_id, created_at asc);
