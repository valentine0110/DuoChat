-- DuoChat message enhancements. Run after 04_pending_chats.sql.
-- Adds reply previews, delivery/read receipts and view-once photo metadata.

alter table public.messages
  add column if not exists reply_to_id uuid references public.messages(id) on delete set null,
  add column if not exists reply_to_text text,
  add column if not exists reply_to_sender text,
  add column if not exists delivered_at timestamptz,
  add column if not exists read_at timestamptz,
  add column if not exists is_view_once boolean not null default false,
  add column if not exists viewed_at timestamptz;

create index if not exists idx_messages_reply_to on public.messages(reply_to_id);

-- View-once photo rows lose their storage pointer after the recipient opens them.
-- The client removes the associated object from the chat-images bucket at that time.
