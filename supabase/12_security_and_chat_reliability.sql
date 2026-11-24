-- DuoChat 12: complete the secure message workflow.
-- Run after 11. It repairs delivery ticks, view-once claiming, chat deletion, and pending invites
-- without reopening broad table-update permissions.

create or replace function public.mark_messages_delivered(target_conversation_ids uuid[])
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  updated_count integer;
begin
  update public.messages m
  set delivered_at = coalesce(m.delivered_at, now())
  where m.conversation_id = any(target_conversation_ids)
    and m.sender_id <> auth.uid()
    and m.delivered_at is null
    and public.is_conversation_member(m.conversation_id);
  get diagnostics updated_count = row_count;
  return updated_count;
end;
$$;

-- Boolean avoids ambiguity when the update succeeds but an RPC client receives no timestamp value.
drop function if exists public.claim_view_once(uuid);
create function public.claim_view_once(target_id uuid)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  claimed boolean := false;
begin
  update public.messages m
  set viewed_at = now(), image_url = null, image_path = null
  where m.id = target_id
    and m.is_view_once
    and m.viewed_at is null
    and m.sender_id <> auth.uid()
    and public.is_conversation_member(m.conversation_id)
  returning true into claimed;
  return coalesce(claimed, false);
end;
$$;

-- The UI supports deleting selected messages or clearing a chat for both participants.
create or replace function public.delete_chat_messages(target_ids uuid[])
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  deleted_count integer;
begin
  delete from public.messages m
  where m.id = any(target_ids)
    and public.is_conversation_member(m.conversation_id);
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

create or replace function public.clear_conversation_messages(target_conversation_id uuid)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  deleted_count integer;
begin
  if not public.is_conversation_member(target_conversation_id) then
    raise exception 'Conversation not found';
  end if;
  delete from public.messages where conversation_id = target_conversation_id;
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

grant execute on function public.mark_messages_delivered(uuid[]) to authenticated;
grant execute on function public.claim_view_once(uuid) to authenticated;
grant execute on function public.delete_chat_messages(uuid[]) to authenticated;
grant execute on function public.clear_conversation_messages(uuid) to authenticated;
revoke all on function public.mark_messages_delivered(uuid[]) from public;
revoke all on function public.claim_view_once(uuid) from public;
revoke all on function public.delete_chat_messages(uuid[]) from public;
revoke all on function public.clear_conversation_messages(uuid) from public;

-- The older setup left pending invitations readable and writable by the public anon role.
drop policy if exists "Allow reading pending chats" on public.pending_chats;
drop policy if exists "Allow creating pending chats" on public.pending_chats;
drop policy if exists "Allow cancelling pending chats" on public.pending_chats;
create policy "Users can read their pending chats" on public.pending_chats for select to authenticated using (requester_id = auth.uid());
create policy "Users can create their pending chats" on public.pending_chats for insert to authenticated with check (requester_id = auth.uid());
create policy "Users can cancel their pending chats" on public.pending_chats for delete to authenticated using (requester_id = auth.uid());
