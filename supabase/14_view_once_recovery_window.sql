-- DuoChat 14: reliable view-once photos.
-- Run once after 12. It replaces the instant-delete behavior with a two-minute recovery window.
-- A photo is removed only after the recipient has had a fair chance to see it.

create or replace function public.purge_expired_view_once(target_conversation_ids uuid[])
returns void language sql security definer set search_path = public
as $$
  update public.messages m
  set image_url = null, image_path = null
  where m.conversation_id = any(target_conversation_ids)
    and m.is_view_once
    and m.viewed_at is not null
    and m.viewed_at <= now() - interval '2 minutes'
    and (m.image_path is not null or m.image_url is not null)
    and public.is_conversation_member(m.conversation_id)
$$;

drop function if exists public.claim_view_once(uuid);
create function public.claim_view_once(target_id uuid)
returns boolean language plpgsql security definer set search_path = public
as $$
declare
  claimed boolean := false;
  conv uuid;
begin
  select conversation_id into conv from public.messages where id = target_id;
  if conv is null then return false; end if;
  perform public.purge_expired_view_once(array[conv]);
  update public.messages m
  set viewed_at = coalesce(m.viewed_at, now())
  where m.id = target_id
    and m.is_view_once
    and m.sender_id <> auth.uid()
    and (m.image_path is not null or m.image_url is not null)
    and (m.viewed_at is null or m.viewed_at > now() - interval '2 minutes')
    and public.is_conversation_member(m.conversation_id)
  returning true into claimed;
  return coalesce(claimed, false);
end;
$$;

-- Expire old opened photos whenever a conversation is delivered to a device.
create or replace function public.mark_messages_delivered(target_conversation_ids uuid[])
returns integer language plpgsql security definer set search_path = public
as $$
declare updated_count integer;
begin
  perform public.purge_expired_view_once(target_conversation_ids);
  update public.messages m
  set delivered_at = now()
  where m.conversation_id = any(target_conversation_ids)
    and m.sender_id <> auth.uid()
    and m.delivered_at is null
    and public.is_conversation_member(m.conversation_id);
  get diagnostics updated_count = row_count;
  return updated_count;
end;
$$;

revoke all on function public.purge_expired_view_once(uuid[]) from public, anon, authenticated;
revoke all on function public.claim_view_once(uuid) from public, anon;
grant execute on function public.claim_view_once(uuid) to authenticated;
