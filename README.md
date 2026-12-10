# DuoChat
# This project is a reminder of a bad memory, an event I wish I could forget but can't. The only thing I learned from that experience is that "Only foolish people fall in love, and I was one of them."  
A lightweight, private 1-on-1 messaging web app (PWA) built with **React 18**, **TypeScript**, **Tailwind CSS**, **Vite**, and **Supabase** (Auth, Postgres, Realtime, Private Storage, and Edge Functions), ready to deploy on **Cloudflare Pages**.

---

## Intent of Build (Design Philosophy)

DuoChat was intentionally designed for **zero-friction, private personal messaging** (e.g., for two people, close friends, or small private deployments) rather than as a public enterprise social network:

- **No email, phone number, or SMTP required:** Users sign up with only a `@username` and a password.
- **No complex key-exchange UX:** Any browser or installed phone PWA works immediately without managing E2EE device keys or recovery phrases.
- **Simple private sharing:** Users find each other by exact `@username` or a 6-character `friend_code` and chat in real time with photos, GIFs, stickers, voice notes, and files.
- **Self-hosted simplicity:** The entire backend lives inside one idempotent SQL script ([`supabase/01_setup.sql`](supabase/01_setup.sql)) plus optional Supabase Edge Functions.

Because the primary goal is **ease of onboarding and zero external dependencies**, DuoChat purposefully adopts a **basic security model** (database RLS + private storage + strict CSP + password auth) instead of full zero-knowledge cryptography or multi-factor identity verification. Those trade-offs are documented in detail under [Security Model & Known Limitations](#security-model--known-limitations).

---

## Features

- **Accounts & Profiles:** Username + password accounts, auto-confirmed internal auth triggers, in-app self-service password change (`change_my_password` RPC + fallback), optional admin password resets, customizable display name, bio, status badge, banner gradient, uploaded avatars, and private friend codes.
- **Real-Time 1-on-1 Chat:** Live message streaming, replies with jump-to-original, Unicode emoji reactions, edit/delete/multi-select delete, message pinning, forwarding across chats, and per-chat `.txt` / `.json` export.
- **Rich Media & Voice:**
  - Client-side photo compression/resizing preserving transparency & animated GIF/WebP frames.
  - **View-once** photos deleted after viewing (with brief network recovery window).
  - **Voice messages** with live microphone level meter, 24-bar audio waveform scrubber, and single-shot expired signed-URL refresh.
  - Built-in **Emoji, Stickers, and GIF search** drawer (`gif-search` Edge Function proxy for Tenor/Giphy) + mobile keyboard (`beforeinput` / paste / drag-and-drop) support.
  - File attachments up to 25 MB (code & markup like `.py`, `.cpp`, `.html`, `.css`, `.js`, `.json`, `.md`, plus PDF, docs, slides, archives, video, and GIF; executable binaries are blocked and text/HTML/SVG files upload cleanly as `text/plain` with forced download filenames).
- **Presence, Push & Reliability:**
  - Global online presence, typing indicators, delivery/read receipts (`✓` sent, `✓✓` delivered, blue `✓✓` read), and privacy-controllable `last_seen_at`.
  - Background **Web Push** notifications via Service Worker (`public/sw.js`) and `send-push` Edge Function with deep-linking (`?chat=`) and per-chat mute support.
  - Persistent per-chat unsent **drafts** and automatic offline text **outbox** retries.
  - Per-chat **Pin**, **Archive**, **Mute**, and **Clear for me** preferences (`Ctrl/Cmd+K` chat filter, `Ctrl/Cmd+F` in-chat & server history search).
- **Responsive PWA & UI:** Light/Dark/System themes, accent colors, desktop two-pane layout (`1024px+`) and mobile single-pane layout.

---

## Quick Start

### 1. Configure Supabase
Follow [`supabase/README.md`](supabase/README.md):
1. Create a Supabase project and run [`supabase/01_setup.sql`](supabase/01_setup.sql) in the **SQL Editor**.
2. *(Optional)* Run [`supabase/02_legacy_repair.sql`](supabase/02_legacy_repair.sql) only if migrating older pre-password accounts.
3. *(Optional)* Deploy the Edge Functions in `supabase/functions/` (`gif-search`, `send-push`, `admin-reset-password`, `update-username`).

### 2. Environment Variables
Create a `.env` file in the project root:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=your_public_anon_key
# Optional: enable background Web Push notifications
# VITE_VAPID_PUBLIC_KEY=your_vapid_public_key
```

> Never place your Supabase `service_role` key in `.env` or any frontend environment variable.

### 3. Install & Run Locally

```bash
npm install
npm run dev
```

Open `http://localhost:5173/`.

### 4. Verify & Test

```bash
npm run typecheck   # TypeScript strict check
npm test            # Node unit tests (tests/lib.test.ts)
npm run test:e2e    # Unit tests + headless Chromium Playwright harness (tests/e2e.mjs)
npm run build       # Production TypeScript + Vite bundle into dist/
```

---

## Deploying to Cloudflare Pages

- **Build command:** `npm run build`
- **Output directory:** `dist`
- **Environment variables:** Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (and optional `VITE_VAPID_PUBLIC_KEY`) in Cloudflare Pages Settings.
- Or deploy from CLI after `npx wrangler login`:

```bash
npm run deploy
```

[`public/_headers`](public/_headers) configures security headers and Content Security Policy allowing `*.supabase.co`, `*.tenor.com`, and `*.giphy.com`. If you use a custom Supabase domain, add it to `img-src`, `media-src`, and `connect-src` in `public/_headers`.

---

## Project Layout

```text
src/
  App.tsx                  Auth lifecycle, responsive panes, lazy sheets, deep-links, push/badge sync
  components/              LoginScreen, HomeScreen, ChatScreen, Composer, MessageBubble, VoicePlayer,
                           StickerDrawer, ChatSearchBar, ForwardModal, ProfileSheet, SettingsSheet, ...
  hooks/                   useChatList, useConversation, usePresence, useVoiceRecorder, useSettings, ...
  lib/                     auth, query, format, image, drafts, storage (signed URL cache), exportChat, notify, stickers
  types/chat.ts            Shared TypeScript domain models
public/                    PWA manifest, sw.js (offline shell + Web Push), icons, Cloudflare _headers
supabase/
  01_setup.sql             Schema, indexes, triggers, RPCs, RLS policies, realtime publication, private storage buckets
  02_legacy_repair.sql     Optional legacy auth migration/repair script
  functions/               gif-search, send-push, admin-reset-password, update-username Edge Functions
tests/
  lib.test.ts              Unit tests for helpers, formatting, validation, drafts, and chat export
  e2e.mjs                  Playwright E2E UI & regression suite
scripts/run-tests.mjs      Bundles tests with esbuild and executes Node test runner / Playwright
.github/workflows/ci.yml   CI pipeline (typecheck, unit tests, production build)
```

---

## Security Model & Known Limitations

### What Protections Are Built In ("Basic Security")

DuoChat implements practical standard web-app protections suitable for trusted private groups:

1. **Row-Level Security (RLS) Everywhere:** All public tables (`profiles`, `conversations`, `messages`, `pending_chats`, `blocks`, `conversation_prefs`, `push_subscriptions`) enable RLS and restrict access using `auth.uid()` and membership/block checks (`is_conversation_member`, `can_contact_user`).
2. **Private Storage + Signed URLs:** Storage buckets (`chat-images`, `chat-voice`, `chat-files`, `profile-avatars`) have `public = false` and enforce membership/block checks via `can_access_chat_media(name)` before issuing time-limited signed URLs.
3. **Server-Enforced RPC & Column Guards:** Direct client `UPDATE` on `messages` is restricted to `text`, `is_edited`, and `edited_at`; sensitive mutations (reactions, pins, view-once claiming/deletion, username/password changes, admin resets, blocking) run inside Postgres `security definer` functions checking `auth.uid()`.
4. **Hardened HTTP Headers ([`public/_headers`](public/_headers)):** Sets `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, restrictive `Permissions-Policy`, and a `Content-Security-Policy` disabling inline scripts (`script-src 'self'`), plugins (`object-src 'none'`), and framing (`frame-ancestors 'none'`).
5. **Input Sanitization & SSRF Checks:** React escapes rendered text (`Linkified` / `textContent`), LIKE wildcards and PostgREST `.or(...)` syntax are escaped (`src/lib/query.ts`), and `gif-search` Edge Function downloads only from allowlisted `tenor.com` / `giphy.com` HTTPS CDN hosts with file-size limits.

### Intentional Security Trade-offs & Issues Remaining

Because DuoChat deliberately skips email verification, phone numbers, CAPTCHAs, and device-side cryptographic keys, you should understand these limitations before opening a deployment to untrusted users:

1. **No End-to-End Encryption (E2EE):**
   - Traffic is encrypted in transit (HTTPS/WSS), and Supabase encrypts disks at rest, **not** end-to-end encrypted between client devices.
   - Anyone with Supabase Dashboard access or the `service_role` key can query `messages`, read media buckets, or view metadata (`profiles`, timestamps, blocks).
2. **Synthetic Emails & Auto-Confirmed Signups:**
   - Usernames map deterministically to synthetic addresses (`duochat.<username>@gmail.com`) and `confirm_internal_auth_user` marks them confirmed immediately without inbox verification.
   - **No self-service recovery when logged out:** Because there is no real email or phone number, "Forgot password?" on the login screen cannot send reset links. Users who forget their password completely must rely on an admin reset.
   - **No recovery without old password while signed in:** `change_my_password` requires verifying the current password, so even a user still signed in on an old device cannot set a new password if they forgot the old one (unless an admin resets it or backup recovery keys/PINs are added).
   - **Username squatting / spam signups:** Because signups do not verify an external identity or solve a CAPTCHA, someone who discovers your site URL and public anon key can register usernames up to Supabase's default Auth rate limits.
3. **`is_admin` Single-Point Account Privilege:**
   - Any profile flagged `is_admin = true` can call `admin_reset_user_password` / `admin-reset-password` to overwrite **any user's** password directly. Protect admin credentials carefully and keep `is_admin = false` for regular users.
4. **View-Once Media Is Not Copy-Proof:**
   - `claim_view_once` and `finish_view_once` delete the underlying database path and storage file once closed, with a short recovery window for network interruptions. However, a browser recipient can always screenshot, screen-record, or capture the image from browser memory/network tools while viewing it.
5. **Browser `localStorage` Persistence:**
   - Supabase JS stores session JWTs in `localStorage`, and DuoChat persists drafts (`duochat_draft:*`), failed offline text messages (`duochat_outbox:*`), and UI preferences there too. Anyone with physical access to an unlocked browser profile—or any future XSS bug—can read active sessions and unsent drafts until the user explicitly signs out (**Settings → Switch account**).
6. **Profile Discoverability & Metadata Leakage:**
   - RLS on `profiles` allows any signed-in non-blocked user to search `profiles` (`username`, `display_name`, `friend_code`, `bio`, `last_seen_at`, `avatar_url`), meaning user enumeration by authenticated accounts is possible on a public instance.
   - Users can hide online presence via **Settings → Show online & last seen**, which sets `show_online_status = false` and stops presence broadcasts, though server `created_at` timestamps remain visible to members of shared chats.
7. **Schema & Operational Sharp Edges:**
   - `public.profiles` intentionally has no `ON DELETE CASCADE` back to `auth.users`; deleting users directly from `auth.users` alone leaves orphaned profile/conversation rows unless `public.conversations`, `public.profiles`, and `auth.users` are deleted together.
   - CSP keeps `'unsafe-inline'` for `style-src` (used for dynamic accent/waveform/gradient styles) rather than strict style nonces.
   - Public-facing Edge Functions (`gif-search`, `send-push`) verify `auth.getUser(jwt)` inside the handler (`--no-verify-jwt`), so per-user rate limiting relies on Supabase's platform limits unless custom throttling is added.

---

## When Should You *Not* Use DuoChat As-Is?

Avoid deploying DuoChat as a public internet platform for strangers without first adding:
- **Email/OAuth verification or invite-only signup codes** (to stop bots/squatting and enable password resets),
- **Backup recovery codes or passkeys** (for self-service account recovery),
- **CAPTCHA / per-user rate limiting**, and
- **Client-side E2EE** if you require zero-knowledge server privacy.

For a **private two-person or trusted-friends chat**, the existing setup provides clean authentication, private RLS-isolated conversations/storage, and full host control with minimal complexity.
