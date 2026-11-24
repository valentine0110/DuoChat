-- DuoChat 11: restore read receipts and view-once photos under the secure message policy.
-- Run after 07_secure_auth_voice.sql. These functions only allow the recipient to perform the
-- specific state changes they need; they do not grant permission to edit message content.

create or replace function public.mark_messages_read(target_ids uuid[])
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  updated_count integer;
begin
  update public.messages m
  set delivered_at = coalesce(m.delivered_at, now()),
      read_at = coalesce(m.read_at, now())
  where m.id = any(target_ids)
    and m.sender_id <> auth.uid()
    and public.is_conversation_member(m.conversation_id);
  get diagnostics updated_count = row_count;
  return updated_count;
end;
$$;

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

grant execute on function public.mark_messages_read(uuid[]) to authenticated;
grant execute on function public.claim_view_once(uuid) to authenticated;
revoke all on function public.mark_messages_read(uuid[]) from public;
revoke all on function public.claim_view_once(uuid) from public;
