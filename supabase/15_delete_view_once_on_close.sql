-- DuoChat 15: remove a view-once photo as soon as its viewer closes.
-- Run after 14. The client calls this only after it has downloaded and displayed the photo.

create or replace function public.finish_view_once(target_id uuid)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  removed_path text;
begin
  select image_path into removed_path
  from public.messages
  where id = target_id
    and is_view_once
    and viewed_at is not null
    and sender_id <> auth.uid()
    and public.is_conversation_member(conversation_id)
    and image_path is not null
  for update;

  if removed_path is null then return null; end if;

  update public.messages m
  set image_url = null, image_path = null
  where m.id = target_id
    and m.image_path = removed_path;
  return removed_path;
end;
$$;

revoke all on function public.finish_view_once(uuid) from public, anon;
grant execute on function public.finish_view_once(uuid) to authenticated;
