# Supabase Setup Instructions

1. Create a new project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** in your Supabase dashboard.
3. In **Authentication → Providers → Email**, keep Email enabled. DuoChat presents only a username and password; it uses a valid private internal address behind the scenes because Supabase's email/password provider requires one. No email field is shown or used. The DuoChat Auth trigger confirms this internal alias automatically.
4. Run these files **in order** (all are safe to re-run):
   1. `01_schema.sql` — `profiles`, `conversations`, `messages` tables
   2. `02_rls_and_realtime.sql` — Row Level Security policies and Realtime
   3. `03_images.sql` — image columns, the `chat-images` storage bucket (5 MB limit, images only), and a case-insensitive unique username index
   4. `04_pending_chats.sql` — pending username invitations; creates a conversation automatically when the invited person registers
   5. `05_chat_features.sql` — reply references, delivered/read timestamps, view-once photo columns
   6. `06_improvements.sql` — fixes uncaptioned view-once photos and adds an index for unread counts
   7. `07_secure_auth_voice.sql` — password accounts, secure policies, private photos, voice messages and secure reactions
   8. `08_migrate_existing_accounts.sql` — gives every existing username-only account a login; its first password is the username
   9. `09_repair_auth_users.sql` — run if Auth shows “Database error finding user” after the legacy-account migration
   10. `10_confirm_username_accounts.sql` — activates accounts made while email confirmation was enabled (run it after creating any account that shows “not activated yet”)
   11. `11_fix_receipts_and_view_once.sql` — restores secure read receipts and view-once photos
   12. `12_security_and_chat_reliability.sql` — completes secure delivery ticks, view-once photos, deletion, and pending-chat protection
   13. `13_recover_stuck_view_once_photos.sql` — restores any photo incorrectly marked opened while its file is still present
   14. `14_view_once_recovery_window.sql` — makes view-once photos resilient to interrupted first opens; run this instead of the downloaded all-in-one setup script on an existing database
   15. `15_delete_view_once_on_close.sql` — removes a view-once photo from chat and storage when its viewer is closed
5. Create your own account in DuoChat, then make it the admin in the SQL editor:
   ```sql
   update public.profiles set is_admin = true where username = 'your_username';
   ```
   Deploy the reset function so the admin control is available:
   ```bash
   supabase functions deploy admin-reset-password --no-verify-jwt
   ```
6. Go to **Project Settings -> API** and copy your **Project URL** and **anon public key** into `.env` in the root folder.

## Upgrading an existing project
Run whichever of the files above you haven't run yet (for this version: `06_improvements.sql`). Everything is safe to re-run.
If `03_images.sql` fails on the unique username index, you have two usernames that differ only by case — rename or delete one and re-run.

## Security and upgrade note
`07_secure_auth_voice.sql` is the security boundary for this version: it enables password-backed Supabase Auth, restricts
messages and conversations to members, makes media buckets private, and processes reactions server-side. Then run
`08_migrate_existing_accounts.sql` once to preserve existing accounts and chats; each user signs in with their username
as their first password. Do not expose a service-role key in the frontend. It belongs only in the deployed reset function’s
environment.
