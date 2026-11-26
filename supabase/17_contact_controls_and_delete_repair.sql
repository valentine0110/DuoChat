-- DuoChat 17: unblock management and reliable chat deletion.
-- Run once after 16. This is safe to run again.

create or replace function public.my_blocked_profiles()
returns table (id uuid, username text, friend_code text, avatar_url text, avatar_path text)
language sql stable security definer set search_path = public
as $$
  select p.id, p.username, p.friend_code, p.avatar_url, p.avatar_path
  from public.blocks b join public.profiles p on p.id = b.blocked_id
  where b.blocker_id = auth.uid()
  order by p.username
$$;

-- Keep bulk delete and clear-chat actions available only to a conversation member.
create or replace function public.delete_chat_messages(target_ids uuid[])
returns integer language plpgsql security definer set search_path = public
as $$
declare deleted_count integer;
begin
  delete from public.messages m
  where m.id = any(target_ids)
    and public.is_conversation_member(m.conversation_id);
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

create or replace function public.clear_conversation_messages(target_conversation_id uuid)
returns integer language plpgsql security definer set search_path = public
as $$
declare deleted_count integer;
begin
  if not public.is_conversation_member(target_conversation_id) then raise exception 'Conversation not found'; end if;
  delete from public.messages where conversation_id = target_conversation_id;
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke all on function public.my_blocked_profiles() from public, anon;
revoke all on function public.delete_chat_messages(uuid[]) from public, anon;
revoke all on function public.clear_conversation_messages(uuid) from public, anon;
grant execute on function public.my_blocked_profiles() to authenticated;
grant execute on function public.delete_chat_messages(uuid[]) to authenticated;
grant execute on function public.clear_conversation_messages(uuid) to authenticated;
