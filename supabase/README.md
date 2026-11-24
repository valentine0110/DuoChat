# Supabase Setup Instructions

1. Create a new project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** in your Supabase dashboard.
3. Run these files **in order** (all are safe to re-run):
   1. `01_schema.sql` — `profiles`, `conversations`, `messages` tables
   2. `02_rls_and_realtime.sql` — Row Level Security policies and Realtime
   3. `03_images.sql` — image columns, the `chat-images` storage bucket (5 MB limit, images only), and a case-insensitive unique username index
   4. `04_pending_chats.sql` — pending username invitations; creates a conversation automatically when the invited person registers
   5. `05_chat_features.sql` — reply references, delivered/read timestamps, view-once photo columns
   6. `06_improvements.sql` — fixes uncaptioned view-once photos and adds an index for unread counts
4. Go to **Project Settings -> API** and copy your **Project URL** and **anon public key** into `.env` in the root folder.

## Upgrading an existing project
Run whichever of the files above you haven't run yet (for this version: `06_improvements.sql`). Everything is safe to re-run.
If `03_images.sql` fails on the unique username index, you have two usernames that differ only by case — rename or delete one and re-run.

## Security note
This app identifies users by username only (no passwords / Supabase Auth), and the policies allow the anon key to read and
write everything. Anyone who has your anon key (it is visible in the site's JavaScript) can read every chat, and anyone can
sign in as any existing username. Image URLs are public (but unguessable). That is fine for a casual chat between two
friends; before storing anything sensitive, move to Supabase Auth and tighten the RLS policies to `auth.uid()`.
