-- DuoChat 06: view-once fix + faster chat list. Run after 05_chat_features.sql. Safe to re-run.

-- 1. View-once photos
--    When the recipient opens a view-once photo, the app clears image_path. If the photo had no
--    caption, the row then had empty text AND no image_path, which the old rule rejected, so
--    uncaptioned view-once photos could never be opened. Rows flagged is_view_once are now allowed
--    to have neither.
alter table public.messages drop constraint if exists messages_has_content;
alter table public.messages
  add constraint messages_has_content
  check (char_length(text) > 0 or image_path is not null or is_view_once);

-- 2. Unread counts on the chat list ("how many messages from them haven't I read?")
create index if not exists idx_messages_unread
  on public.messages (conversation_id, sender_id)
  where read_at is null;
