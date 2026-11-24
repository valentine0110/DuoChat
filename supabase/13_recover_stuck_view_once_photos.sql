-- DuoChat 13: recover photos that an older view-once function marked opened before the file was removed.
-- This is safe: a message is restored only when its protected photo still has a storage reference.

update public.messages
set viewed_at = null
where is_view_once
  and viewed_at is not null
  and (image_path is not null or image_url is not null);
