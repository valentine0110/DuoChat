# DuoChat — private 2-person chat (React + TypeScript + Supabase)

## Features
- **Chats**: real-time messages, reply to a message (tap the quote to jump to the original), emoji reactions
  (double-click / double-tap a message for ❤️), edit, delete, multi-select delete, clear chat
- **Photos**: send from the button, paste, or drag & drop; big photos are resized in the browser;
  tap to view full size; **view-once** photos (hidden until tapped, destroyed after viewing)
- **Presence**: online status and a typing indicator
- **Receipts**: ✓ sent · ✓✓ delivered (as soon as it reaches their device) · blue ✓✓ read (only while their tab is visible)
- **Instant feel**: messages appear immediately; if one fails it is marked *Not sent* with Retry / Discard
- **Long history**: loads the latest 40 messages and fetches older ones as you scroll up
- **Chat list**: last message, time and unread badge; the tab title and app icon show the unread count
- **Notifications & sound** (optional, in Settings) when a message arrives while you're away
- **Installable**: add it to your phone's home screen (PWA) and it opens like a normal app
- **Accent colour** picker, works well on phones (full-screen, safe-area aware, tap a message for its actions)
- Friend code + username search, and invitations for usernames that haven't joined yet

## Quick start
1. Follow `supabase/README.md` and run every SQL file, in order, in the Supabase SQL Editor.
2. Copy `.env.example` to `.env` and add your `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
3. ```bash
   npm install
   npm run dev
   ```

## Deploying to Cloudflare Pages
Build command `npm run build`, output directory `dist`. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as
environment variables in the Pages project, then redeploy. Or from your computer, after `npx wrangler login`:
```bash
npm run deploy
```
(deploys to the Pages project named `duochat`; change `--project-name` in `package.json` to use another).
Never put a Supabase service-role key in frontend environment variables.

`public/_headers` sets security headers, including a Content-Security-Policy that allows `*.supabase.co`.
If you use a custom Supabase domain, add it to `connect-src` and `img-src` there.

## Project layout
```
src/App.tsx                     sign-in, navigation, notifications
src/components/                 LoginScreen, HomeScreen, ChatScreen, MessageBubble, Composer, SettingsSheet, ...
src/hooks/useConversation.ts    messages, paging, realtime, presence/typing, sending, reactions, view-once
src/hooks/useChatList.ts        chat list, unread counts, invitations, delivery receipts
src/lib/                        helpers (image resizing, formatting, notifications)
public/                         PWA manifest, service worker, icons, Cloudflare headers
supabase/                       numbered SQL setup scripts
```

## Important security note
This is still a username-only app: there are no passwords and no Supabase Auth, and the database policies let anyone
with the site's anon key read and write everything. That's fine for you and a friend, but anyone who finds the site could
sign in as either of you. See `supabase/README.md`.
# DuoChat
