# Supabase Setup

1. Create a new project at [supabase.com](https://supabase.com) and open **SQL Editor**.
2. In **Authentication → Providers → Email**, keep Email enabled. DuoChat uses usernames in the UI and maps them internally; `01_setup.sql` confirms internal accounts automatically before insert.
3. Run the SQL scripts in order (both are safe to re-run):
   1. `01_setup.sql` — complete schema, auth triggers, profile customization, chat/message RPCs, RLS policies, realtime publication, and private storage buckets.
   2. `02_legacy_repair.sql` — optional; only needed if migrating pre-password accounts or repairing manually inserted `auth.users` rows.
4. *(Optional)* Grant admin access and deploy Edge Functions for username updates and admin password resets:
   ```sql
   update public.profiles set is_admin = true where username = 'your_username';
   ```
   ```bash
   supabase functions deploy admin-reset-password --no-verify-jwt
   supabase functions deploy update-username --no-verify-jwt
   ```
5. Copy **Project URL** and **anon public key** from **Project Settings → API** into `.env`. Never expose the `service_role` key in the frontend.
