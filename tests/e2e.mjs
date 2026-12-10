import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const rootDir = process.cwd();
const playwrightPath = process.env.PLAYWRIGHT_MODULE || '/usr/share/nodejs/playwright/index.js';
const { chromium } = require(playwrightPath);

const PORT = 4189;
const BASE_URL = `http://localhost:${PORT}`;
const HARNESS_HTML = path.join(rootDir, '_e2e_harness.html');
const HARNESS_ENTRY = path.join(rootDir, '_e2e_entry.tsx');

const htmlContent = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="icon" href="/favicon.svg" />
    <title>DuoChat E2E Harness</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/_e2e_entry.tsx"></script>
  </body>
</html>
`;

const entryContent = `import './src/index.css';
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import ChatSearchBar from './src/components/ChatSearchBar';
import Composer from './src/components/Composer';
import ForwardModal from './src/components/ForwardModal';
import HomeScreen from './src/components/HomeScreen';
import LoginScreen from './src/components/LoginScreen';
import ProfileSheet from './src/components/ProfileSheet';
import SettingsSheet from './src/components/SettingsSheet';
import VoicePlayer from './src/components/VoicePlayer';
import { useSettings } from './src/hooks/useSettings';
import * as authLib from './src/lib/auth';
import * as queryLib from './src/lib/query';
import type { ChatSummary, Message, Profile } from './src/types/chat';

Object.assign(window, { __authLib: authLib, __queryLib: queryLib, __sent: [], __removedChats: [], __loginSubmissions: [] });

const me: Profile = {
  id: 'u1',
  username: 'alex',
  display_name: 'Alex',
  bio: 'Bio text',
  status_text: 'Available',
  banner_color: 'indigo',
  avatar_url: null,
  avatar_path: null,
  friend_code: 'ALEX99',
  is_admin: false,
  last_seen_at: new Date().toISOString(),
  show_online_status: true,
  created_at: new Date().toISOString(),
};

const partner: Profile = {
  id: 'u2',
  username: 'sam_k',
  display_name: 'Sam Kim',
  bio: 'Designer',
  status_text: 'Online',
  banner_color: 'violet',
  avatar_url: null,
  avatar_path: null,
  friend_code: 'SAMK02',
  last_seen_at: new Date(Date.now() - 120_000).toISOString(),
  show_online_status: true,
  created_at: new Date().toISOString(),
};

function Harness() {
  const [settings, updateSettings] = useSettings();
  const [view, setView] = useState<'composer' | 'home' | 'login'>('composer');
  const [convId, setConvId] = useState('c1');
  const [messages, setMessages] = useState<Message[]>([]);
  const [chats, setChats] = useState<ChatSummary[]>([
    { id: 'c1', user1_id: 'u1', user2_id: 'u2', created_at: new Date().toISOString(), partner, last: null, unread: 1 },
    { id: 'c2', user1_id: 'u1', user2_id: 'u3', created_at: new Date().toISOString(), partner: { ...partner, id: 'u3', username: 'maya' , display_name: 'Maya' }, last: null, unread: 0 },
  ]);
  const [profileOpen, setProfileOpen] = useState(false);
  const [myProfileOpen, setMyProfileOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [openPw, setOpenPw] = useState(false);
  const [forwardOpen, setForwardOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');

  Object.assign(window, {
    __setView: setView,
    __setConvId: setConvId,
    __openFriendProfile: () => setProfileOpen(true),
    __openForward: () => setForwardOpen(true),
    __openSearch: () => setSearchOpen(true),
  });

  return (
    <div className="min-h-[100dvh] bg-backdrop text-ink flex flex-col">
      {view === 'composer' && (
        <div className="flex-1 flex flex-col justify-between bg-surface">
          {searchOpen && (
            <ChatSearchBar
              loadedMatches={[]}
              matchPos={0}
              query={searchQ}
              onQueryChange={setSearchQ}
              onStepMatch={() => {}}
              onSearchHistory={async () => [
                {
                  id: 'old1',
                  conversation_id: 'c1',
                  sender_id: 'u2',
                  sender_name: 'sam_k',
                  text: 'Older server match',
                  image_url: null,
                  image_path: null,
                  audio_url: null,
                  audio_path: null,
                  file_url: null,
                  file_path: null,
                  reply_to_id: null,
                  reply_to_text: null,
                  reply_to_sender: null,
                  reactions: {},
                  is_edited: false,
                  created_at: new Date().toISOString(),
                },
              ]}
              onJumpToMessage={() => {}}
              onClose={() => setSearchOpen(false)}
            />
          )}
          <div className="p-4 space-y-2">
            {messages.map((m) => (
              <div key={m.id} className="p-2 rounded-xl bg-elevated border border-line text-xs">
                {m.audio_url ? (
                  <VoicePlayer src={m.audio_url} durationMs={m.audio_duration_ms} variant="own" />
                ) : (
                  <span>{m.text || m.file_name || 'media'}</span>
                )}
              </div>
            ))}
          </div>
          <Composer
            conversationId={convId}
            placeholder="Write a message"
            replyTo={null}
            onCancelReply={() => {}}
            onSend={(outgoing) => {
              const record = {
                text: outgoing.text,
                fileName: outgoing.file?.name ?? null,
                fileType: outgoing.file?.type ?? null,
                attachmentName: outgoing.attachment?.name ?? null,
                voiceType: outgoing.voice?.file.type ?? null,
              };
              (window as unknown as { __sent: unknown[] }).__sent.push(record);
              setMessages((prev) => [
                ...prev,
                {
                  id: 'm-' + (prev.length + 1),
                  conversation_id: convId,
                  sender_id: 'u1',
                  sender_name: 'alex',
                  text: outgoing.text,
                  image_url: outgoing.file ? URL.createObjectURL(outgoing.file) : null,
                  image_path: outgoing.file ? 'mock/' + outgoing.file.name : null,
                  audio_url: outgoing.voice ? URL.createObjectURL(outgoing.voice.file) : null,
                  audio_path: outgoing.voice ? 'mock/voice.webm' : null,
                  audio_duration_ms: outgoing.voice?.durationMs ?? null,
                  file_url: outgoing.attachment ? URL.createObjectURL(outgoing.attachment) : null,
                  file_path: outgoing.attachment ? 'mock/' + outgoing.attachment.name : null,
                  file_name: outgoing.attachment?.name ?? null,
                  file_type: outgoing.attachment?.type ?? null,
                  file_size: outgoing.attachment?.size ?? null,
                  reply_to_id: null,
                  reply_to_text: null,
                  reply_to_sender: null,
                  reactions: {},
                  is_edited: false,
                  created_at: new Date().toISOString(),
                },
              ]);
            }}
            onTyping={() => {}}
            onError={() => {}}
          />
        </div>
      )}

      {view === 'home' && (
        <HomeScreen
          me={me}
          chats={chats}
          pending={[]}
          loaded
          onlineUsers={new Set(['u2'])}
          onOpen={() => {}}
          onStartWith={() => {}}
          onInvite={async () => ({ message: 'Invited' })}
          onCancelInvite={async () => null}
          onRemoveChat={async (id) => {
            (window as unknown as { __removedChats: string[] }).__removedChats.push(id);
            setChats((prev) => prev.filter((c) => c.id !== id));
            return null;
          }}
          onSetChatPref={async (id, patch) => {
            setChats((prev) =>
              prev.map((c) =>
                c.id === id
                  ? {
                      ...c,
                      pinnedAt: patch.pinned === undefined ? c.pinnedAt : patch.pinned ? new Date().toISOString() : null,
                      archived: patch.archived ?? c.archived,
                      muted: patch.muted ?? c.muted,
                    }
                  : c
              )
            );
            return null;
          }}
          onOpenMyProfile={() => setMyProfileOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          showToast={() => {}}
        />
      )}

      {view === 'login' && (
        <LoginScreen
          loading={false}
          error={null}
          onClearError={() => {}}
          onSubmit={(u, _p, c) => (window as unknown as { __loginSubmissions: unknown[] }).__loginSubmissions.push({ u, c })}
        />
      )}

      {profileOpen && (
        <ProfileSheet
          profile={partner}
          online={false}
          messages={messages}
          onClose={() => setProfileOpen(false)}
          onLoadMediaHistory={async () => []}
          showToast={() => {}}
        />
      )}

      {myProfileOpen && (
        <ProfileSheet
          profile={me}
          isSelf
          online
          onChangePassword={() => {
            setOpenPw(true);
            setSettingsOpen(true);
          }}
          onClose={() => setMyProfileOpen(false)}
          showToast={() => {}}
        />
      )}

      {settingsOpen && (
        <SettingsSheet
          me={me}
          settings={settings}
          initialOpenPassword={openPw}
          onChange={updateSettings}
          onOpenMyProfile={() => setMyProfileOpen(true)}
          onSignOut={() => {}}
          onClose={() => {
            setSettingsOpen(false);
            setOpenPw(false);
          }}
          showToast={() => {}}
        />
      )}

      {forwardOpen && (
        <ForwardModal chats={chats} forwardingToId={null} onSelect={() => setForwardOpen(false)} onClose={() => setForwardOpen(false)} />
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);
`;

function startVite() {
  return new Promise((resolve, reject) => {
    const proc = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {
      cwd: rootDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    let output = '';
    const onData = (chunk) => {
      output += chunk.toString();
      if (output.includes(`localhost:${PORT}`)) resolve(proc);
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.on('exit', (code) => reject(new Error(`Vite exited early (${code}): ${output}`)));
    setTimeout(() => reject(new Error(`Vite timeout: ${output}`)), 20000);
  });
}

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

await fs.writeFile(HARNESS_HTML, htmlContent, 'utf8');
await fs.writeFile(HARNESS_ENTRY, entryContent, 'utf8');

const vite = await startVite();
let browser;
try {
  const launchOpts = {
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--no-sandbox'],
  };
  try {
    await fs.access('/usr/bin/google-chrome');
    launchOpts.executablePath = '/usr/bin/google-chrome';
  } catch {
    // Use Playwright's default browser if system Chrome is unavailable (e.g., CI)
  }
  browser = await chromium.launch(launchOpts);

  // 1. Mobile light-mode suite: Composer drafts, Stickers/GIFs drawer, Voice recording/waveform, SearchBar, ProfileSheet, HomeScreen prefs, Settings, Login
  const lightCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme: 'light',
    hasTouch: true,
    permissions: ['microphone'],
  });
  const page = await lightCtx.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') pageErrors.push(m.text());
  });

  const pwChanges = [];
  await page.route('**/rest/v1/rpc/change_my_password', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS' },
      });
      return;
    }
    const body = req.postDataJSON?.() ?? {};
    pwChanges.push(body);
    await route.fulfill({ status: 200, contentType: 'application/json', body: 'true' });
  });
  await page.route('**/rest/v1/rpc/my_blocked_profiles', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });

  await page.route('**/functions/v1/gif-search', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
          'access-control-allow-methods': 'POST,OPTIONS',
        },
      });
      return;
    }
    const body = req.postDataJSON?.() ?? {};
    if (body.downloadUrl) {
      const gifBytes = Buffer.from([
        0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0, 0x3b,
      ]);
      await route.fulfill({ status: 200, contentType: 'image/gif', body: gifBytes });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        configured: true,
        results: [{ id: 'demo-gif', title: 'Happy Wave', previewUrl: '/favicon.svg', gifUrl: 'https://media.tenor.com/demo.gif' }],
      }),
    });
  });

  await page.goto(`${BASE_URL}/_e2e_harness.html`);
  await page.waitForSelector('[role="textbox"][contenteditable="true"]');

  // Auto light mode
  const lightClasses = await page.evaluate(() => ({
    hasLight: document.documentElement.classList.contains('light'),
    hasDark: document.documentElement.classList.contains('dark'),
    bodyBg: getComputedStyle(document.body).backgroundColor,
  }));
  assert(lightClasses.hasLight && !lightClasses.hasDark, `Expected light mode, got ${JSON.stringify(lightClasses)}`);
  assert(lightClasses.bodyBg === 'rgb(241, 245, 249)', `Expected light backdrop, got ${lightClasses.bodyBg}`);

  // Persisted draft survives switching conversations
  await page.locator('[role="textbox"]').click();
  await page.keyboard.type('Unsent draft note');
  await page.evaluate(() => window.__setConvId('c2'));
  await page.waitForFunction(() => document.querySelector('[role="textbox"]')?.textContent === '');
  await page.evaluate(() => window.__setConvId('c1'));
  await page.waitForFunction(() => document.querySelector('[role="textbox"]')?.textContent === 'Unsent draft note');
  // Clear draft for clean media tests, leave another draft on c2 to test HomeScreen draft badge
  await page.evaluate(() => window.__setConvId('c2'));
  await page.locator('[role="textbox"]').click();
  await page.keyboard.type('Later!');
  await page.evaluate(() => window.__setConvId('c1'));
  await page.locator('[role="textbox"]').fill('');

  // Built-in Stickers & GIFs tabs
  await page.click('button[aria-label="More message options"]');
  await page.click('button:has-text("Stickers")');
  await page.click('button:has-text("GIFs")');
  await page.waitForSelector('input[aria-label="Search GIFs"]');
  await page.waitForSelector('img[alt="Happy Wave"]');
  await page.click('button:has-text("Stickers")');
  await page.click('button[aria-label="Sticker Love"]');
  await page.waitForSelector('img[alt="Selected media preview"]');
  await page.click('button[aria-label="Send"]');
  await page.waitForFunction(() => window.__sent.length === 1);
  const stickerSent = await page.evaluate(() => window.__sent[0]);
  assert(stickerSent.fileName?.startsWith('sticker-love') && /^image\/(png|webp)$/.test(stickerSent.fileType));

  // Voice recording -> Waveform VoicePlayer
  await page.locator('button[aria-label="Record a voice message"]:visible').click();
  await page.waitForSelector('div[role="status"]:has-text("Recording")');
  await page.waitForTimeout(450);
  await page.click('button[aria-label="Send voice message"]');
  await page.waitForFunction(() => window.__sent.length === 2);
  await page.waitForSelector('button[aria-label="Play voice message"]');

  // GIF beforeinput paste
  await page.evaluate(() => {
    const tb = document.querySelector('[role="textbox"]');
    tb.focus();
    const dt = new DataTransfer();
    const gifBytes = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0, 0x3b]);
    dt.items.add(new File([gifBytes], 'tenor.gif', { type: 'image/gif' }));
    tb.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertFromPaste', dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForSelector('img[alt="Selected media preview"]');
  await page.click('button[aria-label="Send"]');
  await page.waitForFunction(() => window.__sent.length === 3);

  // Code / arbitrary file attachment (.py, .cpp, .html, .css, etc.)
  await page.locator('input[type="file"]:not([accept])').setInputFiles({
    name: 'main.py',
    mimeType: 'text/x-python',
    buffer: Buffer.from('print("hello from duochat")\n'),
  });
  await page.waitForSelector('text=main.py');
  await page.click('button[aria-label="Send"]');
  await page.waitForFunction(() => window.__sent.length === 4);
  const pySent = await page.evaluate(() => window.__sent[3]);
  assert(pySent.attachmentName === 'main.py', `Expected main.py attachment, got ${JSON.stringify(pySent)}`);

  // ChatSearchBar full-history server search mock
  await page.evaluate(() => window.__openSearch());
  await page.fill('input[aria-label="Search in chat"]', 'Older');
  await page.waitForSelector('text=Older server match');
  await page.click('button[aria-label="Close search"]');

  // ForwardModal
  await page.evaluate(() => window.__openForward());
  await page.waitForSelector('[role="dialog"][aria-label="Forward message"]');
  await page.click('button:has-text("Maya")');

  // ProfileSheet last seen + Media/Files tabs
  await page.evaluate(() => window.__openFriendProfile());
  await page.waitForSelector('[role="dialog"][aria-label="sam_k\'s profile"]');
  await page.waitForSelector('text=last seen 2m ago');
  await page.click('button:has-text("Media (2)")');
  await page.waitForSelector('[role="dialog"] img');
  await page.click('button:has-text("Files (2)")');
  await page.waitForSelector('text=Voice message');
  await page.waitForSelector('text=main.py');
  await page.click('button[aria-label="Close profile"]');

  // HomeScreen Draft preview, Online dot, Archive/Mute prefs & Remove chat
  await page.evaluate(() => window.__setView('home'));
  await page.waitForSelector('text=Sam Kim');
  await page.waitForSelector('text=Draft:');
  await page.click('button[aria-label="Chat options for Sam Kim"]');
  await page.click('button:has-text("Archive chat")');
  await page.waitForSelector('button:has-text("Archived (1)")');
  await page.click('button:has-text("Archived (1)")');
  await page.click('button[aria-label="Chat options for Sam Kim"]');
  await page.click('button:has-text("Remove chat")');
  await page.waitForSelector('[role="alertdialog"]');
  await page.click('[role="alertdialog"] button:has-text("Remove chat")');
  await page.waitForFunction(() => window.__removedChats.includes('c1'));

  // Own profile -> Edit view & direct Change password shortcut -> Settings online toggle + password RPC + dark mode
  await page.click('button[aria-label="Open your profile"]');
  await page.click('button:has-text("Edit")');
  await page.waitForSelector('button:has-text("Save profile")');
  await page.click('button:has-text("Cancel")');
  await page.click('button:has-text("Change password")');

  await page.waitForSelector('text=Show online & last seen');
  await page.waitForSelector('input[placeholder="Current password"]');
  await page.fill('input[placeholder="Current password"]', 'oldpass1');
  await page.fill('input[placeholder="New password (6+ characters)"]', 'newpass2');
  await page.fill('input[placeholder="Confirm new password"]', 'mismatch');
  await page.waitForSelector('text=Passwords do not match.');
  await page.click('button[aria-label="Show passwords"]');
  assert(
    (await page.locator('input[placeholder="Current password"]').getAttribute('type')) === 'text',
    'Password visibility toggle failed'
  );
  await page.fill('input[placeholder="Confirm new password"]', 'newpass2');
  await page.click('button:has-text("Update password")');
  await page.waitForSelector('input[placeholder="Current password"]', { state: 'detached' });
  assert(
    pwChanges.length === 1 && pwChanges[0].current_password === 'oldpass1' && pwChanges[0].new_password === 'newpass2',
    `Expected password change RPC call, got ${JSON.stringify(pwChanges)}`
  );

  await page.click('button[role="radio"]:has-text("Dark")');
  assert(await page.evaluate(() => document.documentElement.classList.contains('dark')), 'Dark toggle failed');
  await page.click('button[aria-label="Close settings"]');

  // LoginScreen validation & Forgot password help
  await page.evaluate(() => window.__setView('login'));
  await page.click('button:has-text("Forgot your password?")');
  await page.waitForSelector('text=Admin password reset');
  await page.click('button:has-text("Create account")');
  await page.fill('#username', 'bad..name');
  await page.waitForSelector('text=Usernames must be 2–24 characters');
  await page.fill('#username', '@alex.dev');
  await page.fill('#password', 'secret123');
  await page.click('button[type="submit"]');
  const loginSub = await page.evaluate(() => window.__loginSubmissions[0]);
  assert(loginSub?.u === 'alex.dev' && loginSub?.c === true);

  await lightCtx.close();

  // 2. Desktop auto Dark mode check
  const darkCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', hasTouch: false });
  const dPage = await darkCtx.newPage();
  await dPage.goto(`${BASE_URL}/_e2e_harness.html`);
  await dPage.waitForSelector('[role="textbox"][contenteditable="true"]');
  const darkAuto = await dPage.evaluate(() => ({
    hasDark: document.documentElement.classList.contains('dark'),
    bodyBg: getComputedStyle(document.body).backgroundColor,
  }));
  assert(darkAuto.hasDark && darkAuto.bodyBg === 'rgb(6, 10, 20)', `Device Dark mode failed: ${JSON.stringify(darkAuto)}`);
  await darkCtx.close();

  assert(pageErrors.length === 0, `Page/console errors: ${pageErrors.join('; ')}`);
  console.log('ALL E2E BROWSER CHECKS PASSED!');
} finally {
  if (browser) await browser.close();
  try {
    process.kill(-vite.pid, 'SIGTERM');
  } catch {
    vite.kill('SIGTERM');
  }
  await fs.rm(HARNESS_HTML, { force: true });
  await fs.rm(HARNESS_ENTRY, { force: true });
}
