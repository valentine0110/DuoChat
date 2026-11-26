# Supabase Setup Instructions

1. Create a new project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** in your Supabase dashboard.
3. In **Authentication → Providers → Email**, keep Email enabled. DuoChat presents only a username and password; it uses a valid private internal address behind the scenes because Supabase's email/password provider requires one. No email field is shown or used. The DuoChat Auth trigger confirms this internal alias automatically.
4. Run these files **in order** (all are safe to re-run):
   1. `01_setup (1).sql` — the complete secure DuoChat setup: conversations, media, voice, view-once, reactions, and policies
   2. `02_migrate_legacy_accounts (1).sql` — only needed for accounts/chats created before password login
   3. `16_attachments_profiles_and_blocks.sql` — files, videos/GIFs, profile photos, username changes, and private blocking
   4. `17_contact_controls_and_delete_repair.sql` — unblock list and reliable selected-message/clear-chat deletion
5. Create your own account in DuoChat, then make it the admin in the SQL editor:
   ```sql
   update public.profiles set is_admin = true where username = 'your_username';
   ```
   Deploy the reset function so the admin control is available:
   ```bash
   supabase functions deploy admin-reset-password --no-verify-jwt
   supabase functions deploy update-username --no-verify-jwt
   ```
6. Go to **Project Settings -> API** and copy your **Project URL** and **anon public key** into `.env` in the root folder.

## Upgrading an existing project
Run the consolidated setup file, then the legacy migration only if you have older accounts. Everything is safe to re-run.

## Security and upgrade note
`01_setup (1).sql` is the security boundary for this version: it enables password-backed Supabase Auth, restricts
messages and conversations to members, makes media buckets private, and processes reactions server-side. Then run
`02_migrate_legacy_accounts (1).sql` once to preserve existing accounts and chats; each user signs in with their username
as their first password. Do not expose a service-role key in the frontend. It belongs only in the deployed reset function’s
environment.
