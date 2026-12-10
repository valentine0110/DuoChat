import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { friendlyAuthError, legacyUsernameEmail, readFunctionError, usernameEmail } from '../src/lib/auth';
import { loadDraft, loadOutbox, saveDraft, saveOutbox } from '../src/lib/drafts';
import { formatChatExport } from '../src/lib/exportChat';
import { fileExtensionBadge, formatDuration, formatFileSize, formatLastSeen, isEmojiOnly, previewOf } from '../src/lib/format';
import {
  attachmentContentType,
  extensionFor,
  extensionForAudio,
  normalizeAudioMime,
  shouldDownloadAttachment,
  validateAttachment,
  validateImage,
} from '../src/lib/image';
import { escapeLike, isValidUsername, normalizeUsernameInput, sanitizeForOrFilter } from '../src/lib/query';
import type { Message } from '../src/types/chat';

function makeMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
}

function makeMessage(overrides: Partial<Message> = {}): Message {
  return {
    id: 'm1',
    conversation_id: 'c1',
    sender_id: 'u1',
    sender_name: 'alex',
    text: 'Hello',
    image_url: null,
    image_path: null,
    audio_url: null,
    audio_path: null,
    audio_duration_ms: null,
    file_url: null,
    file_path: null,
    file_name: null,
    file_type: null,
    file_size: null,
    reply_to_id: null,
    reply_to_text: null,
    reply_to_sender: null,
    is_view_once: false,
    viewed_at: null,
    reactions: {},
    is_edited: false,
    created_at: '2026-11-28T12:00:00.000Z',
    ...overrides,
  };
}

describe('query helpers', () => {
  it('validates and normalizes usernames strictly', () => {
    assert.equal(normalizeUsernameInput('  @@Alex.Dev  '), 'Alex.Dev');
    assert.equal(isValidUsername('al'), true);
    assert.equal(isValidUsername('alex.k'), true);
    assert.equal(isValidUsername('sam-01_test'), true);
    assert.equal(isValidUsername('a'), false);
    assert.equal(isValidUsername('a..b'), false);
    assert.equal(isValidUsername('.alex'), false);
    assert.equal(isValidUsername('alex.'), false);
    assert.equal(isValidUsername('bad name'), false);
  });

  it('escapes LIKE wildcards and PostgREST filter syntax', () => {
    assert.equal(escapeLike('100%_ok\\x'), '100\\%\\_ok\\\\x');
    assert.equal(sanitizeForOrFilter('alex,*(sam)\\'), 'alex sam');
  });
});

describe('auth helpers', () => {
  it('maps usernames deterministically to internal emails', () => {
    assert.equal(usernameEmail('@Alex.Dev'), 'duochat.alex.dev@gmail.com');
    assert.equal(legacyUsernameEmail('Sam'), 'sam@users.duochat.app');
  });

  it('translates Supabase errors and extracts edge function payloads', async () => {
    assert.match(friendlyAuthError('Email not confirmed', true), /01_setup\.sql/);
    assert.equal(friendlyAuthError('Invalid login credentials', false), 'Incorrect username or password.');
    assert.equal(
      await readFunctionError({
        message: 'Edge Function returned a non-2xx status code',
        context: new Response(JSON.stringify({ error: 'Username already taken' }), { status: 409 }),
      }),
      'Username already taken'
    );
    assert.equal(
      await readFunctionError({
        message: 'fallback',
        context: new Response('Plain error body', { status: 400 }),
      }),
      'Plain error body'
    );
  });
});

describe('format helpers', () => {
  it('detects short emoji-only messages and formats durations', () => {
    assert.equal(isEmojiOnly('💖🔥'), true);
    assert.equal(isEmojiOnly('hello 💖'), false);
    assert.equal(isEmojiOnly('🔥🔥🔥🔥🔥🔥🔥🔥🔥'), false);
    assert.equal(formatDuration(0), '0:00');
    assert.equal(formatDuration(65_400), '1:05');
    assert.equal(formatDuration(-10), '0:00');
  });

  it('formats last-seen timestamps, file sizes, extension badges, and message previews', () => {
    assert.equal(formatLastSeen(null), 'Offline');
    assert.equal(formatLastSeen(new Date(Date.now() - 10_000).toISOString()), 'last seen just now');
    assert.equal(formatLastSeen(new Date(Date.now() - 5 * 60_000).toISOString()), 'last seen 5m ago');
    assert.equal(formatFileSize(512), '512 B');
    assert.equal(formatFileSize(2048), '2.0 KB');
    assert.equal(formatFileSize(2 * 1024 * 1024), '2.0 MB');
    assert.equal(fileExtensionBadge('main.py'), 'PY');
    assert.equal(fileExtensionBadge('solver.cpp'), 'CPP');
    assert.equal(fileExtensionBadge('index.html'), 'HTML');
    assert.equal(fileExtensionBadge('README'), 'File');
    assert.equal(previewOf(makeMessage({ is_view_once: true, viewed_at: null })), '📷 View-once photo');
    assert.equal(previewOf(makeMessage({ audio_path: 'c1/a.webm', text: '' })), '🎙️ Voice message');
    assert.equal(previewOf(makeMessage({ audio_path: 'c1/a.webm', text: 'Note' })), '🎙️ Note');
    assert.equal(previewOf(makeMessage({ file_name: 'report.pdf', file_path: 'c1/report.pdf' })), '📎 report.pdf');
  });
});

describe('image and media validators', () => {
  it('normalizes browser MIME aliases to bucket-supported extensions', () => {
    assert.equal(normalizeAudioMime('audio/webm;codecs=opus'), 'audio/webm');
    assert.equal(normalizeAudioMime('audio/x-m4a'), 'audio/mp4');
    assert.equal(extensionForAudio('audio/mp4;codecs=mp4a.40.2'), 'm4a');
    assert.equal(extensionFor('image/png'), 'png');
    assert.equal(extensionFor('image/webp'), 'webp');
  });

  it('validates image and arbitrary safe code/doc attachments cleanly', () => {
    const okImg = new File([new Uint8Array([1, 2, 3])], 'pic.png', { type: 'image/png' });
    const exeFile = new File([new Uint8Array([1, 2, 3])], 'doc.exe', { type: 'application/x-msdownload' });
    const batFile = new File([new Uint8Array([1, 2, 3])], 'run.bat', { type: 'text/plain' });
    const pyFile = new File(['print(1)'], 'main.py', { type: '' });
    const cppFile = new File(['int main(){}'], 'main.cpp', { type: 'text/x-c++src' });
    const htmlFile = new File(['<h1>hi</h1>'], 'index.html', { type: 'text/html' });
    const cssFile = new File(['body{}'], 'style.css', { type: 'text/css' });
    const zipFile = new File([new Uint8Array([80, 75])], 'bundle.zip', { type: 'application/zip' });
    const okPdf = new File([new Uint8Array([1, 2, 3])], 'spec.pdf', { type: 'application/pdf' });

    assert.equal(validateImage(okImg), null);
    assert.match(validateImage(exeFile) ?? '', /Only JPEG, PNG, GIF or WebP/);
    assert.equal(validateAttachment(okPdf), null);
    assert.equal(validateAttachment(pyFile), null);
    assert.equal(validateAttachment(cppFile), null);
    assert.equal(validateAttachment(htmlFile), null);
    assert.equal(validateAttachment(cssFile), null);
    assert.equal(validateAttachment(zipFile), null);
    assert.match(validateAttachment(exeFile) ?? '', /Executable or installer files/);
    assert.match(validateAttachment(batFile) ?? '', /Executable or installer files/);

    assert.equal(attachmentContentType(pyFile), 'text/plain');
    assert.equal(attachmentContentType(cppFile), 'text/plain');
    assert.equal(attachmentContentType(htmlFile), 'text/plain');
    assert.equal(attachmentContentType(cssFile), 'text/plain');
    assert.equal(attachmentContentType(zipFile), 'application/zip');
    assert.equal(shouldDownloadAttachment('text/plain'), true);
    assert.equal(shouldDownloadAttachment('text/html'), true);
    assert.equal(shouldDownloadAttachment('image/gif'), false);
    assert.equal(shouldDownloadAttachment('video/mp4'), false);
  });
});

describe('drafts and outbox storage', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: makeMemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  it('persists, trims, clears, and bounds chat drafts and offline outbox', () => {
    saveDraft('c1', 'Hello offline draft');
    assert.equal(loadDraft('c1'), 'Hello offline draft');
    saveDraft('c1', '   ');
    assert.equal(loadDraft('c1'), '');

    const many = Array.from({ length: 30 }, (_, i) => ({
      localId: `local-${i}`,
      text: `msg-${i}`,
      replyToId: null,
      replyToText: null,
      replyToSender: null,
      createdAt: '2026-11-28T12:00:00.000Z',
    }));
    saveOutbox('c1', many);
    const loaded = loadOutbox('c1');
    assert.equal(loaded.length, 25);
    assert.equal(loaded[0].text, 'msg-0');
  });
});

describe('chat export formatter', () => {
  it('formats plain text and JSON exports cleanly', () => {
    const sample = [
      makeMessage({ text: 'Hey!', is_edited: true }),
      makeMessage({ id: 'm2', audio_path: 'c1/v.webm', audio_duration_ms: 12_000, text: '' }),
      makeMessage({ id: 'm3', image_path: 'c1/i.jpg', is_view_once: true, text: 'Secret' }),
    ];

    const txt = formatChatExport(sample, 'sam/dev', 'txt');
    assert.match(txt.filename, /^duochat-sam_dev-\d{4}-\d{2}-\d{2}\.txt$/);
    assert.match(txt.content, /Hey! \(edited\)/);
    assert.match(txt.content, /\[Voice 0:12\]/);
    assert.match(txt.content, /\[Photo \(view once\)\] Secret/);

    const json = formatChatExport(sample, 'sam_dev', 'json');
    const parsed = JSON.parse(json.content) as { partner: string; messages: Array<{ has_voice: boolean }> };
    assert.equal(parsed.partner, 'sam_dev');
    assert.equal(parsed.messages.length, 3);
    assert.equal(parsed.messages[1].has_voice, true);
  });
});
