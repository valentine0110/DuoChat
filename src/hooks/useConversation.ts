import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { loadOutbox, saveOutbox, type PersistedOutboxItem } from '../lib/drafts';
import { previewOf, timestampOf } from '../lib/format';
import {
  attachmentContentType,
  extensionFor,
  extensionForAudio,
  normalizeAudioMime,
  shouldDownloadAttachment,
} from '../lib/image';
import { getSignedUrl, invalidateSignedUrl } from '../lib/storage';
import { supabase } from '../lib/supabase';
import type { Conversation, Message, Profile, ReactionMap } from '../types/chat';

const PAGE_SIZE = 40;
const IMAGE_BUCKET = 'chat-images';
const VOICE_BUCKET = 'chat-voice';
const FILE_BUCKET = 'chat-files';

export interface OutgoingMessage {
  text: string;
  file: File | null;
  voice: { file: File; durationMs: number } | null;
  attachment: File | null;
  viewOnce: boolean;
  replyTo: Message | null;
}

interface OutboxEntry extends OutgoingMessage {
  /** Set once the photo is in storage, so a retry never uploads it twice. */
  uploaded?: { path: string; url: string };
  uploadedVoice?: { path: string; url: string };
  uploadedAttachment?: { path: string; url: string };
}

const byTime = (a: Message, b: Message) => timestampOf(a) - timestampOf(b) || a.id.localeCompare(b.id);

/** Replace a message with the same id, or insert it in the right place. */
function upsertMessage(list: Message[], msg: Message): Message[] {
  const i = list.findIndex((m) => m.id === msg.id);
  if (i === -1) return [...list, msg].sort(byTime);
  const next = list.slice();
  next[i] = msg;
  return next;
}

/**
 * Combine the newest page from the server with what is already on screen.
 * Anything the server no longer has inside the fetched window was deleted, so it is dropped.
 * Older pages the user loaded, and messages that are still being sent, are kept.
 */
function mergeLatest(prev: Message[], fetched: Message[], pageFull: boolean): Message[] {
  if (fetched.length === 0) return prev.filter((m) => m.status);
  const ids = new Set(fetched.map((m) => m.id));
  const oldest = timestampOf(fetched[0]);
  const newest = timestampOf(fetched[fetched.length - 1]);
  const kept = prev.filter((m) => {
    if (ids.has(m.id)) return false;
    if (m.status) return true;
    const t = timestampOf(m);
    return t > newest || (pageFull && t < oldest);
  });
  return [...kept, ...fetched].sort(byTime);
}

async function removeImages(paths: (string | null | undefined)[]) {
  if (!supabase) return;
  const clean = paths.filter((p): p is string => Boolean(p));
  if (clean.length === 0) return;
  const { error } = await supabase.storage.from(IMAGE_BUCKET).remove(clean);
  if (error) console.warn('Could not remove image files from storage:', error.message);
}

async function removeVoice(paths: (string | null | undefined)[]) {
  if (!supabase) return;
  const clean = paths.filter((p): p is string => Boolean(p));
  if (clean.length) await supabase.storage.from(VOICE_BUCKET).remove(clean);
}

async function signedUrl(
  bucket: string,
  path: string | null | undefined,
  download?: string | boolean
): Promise<string | null> {
  return getSignedUrl(bucket, path, 3600, download);
}

async function hydrateMedia(msg: Message): Promise<Message> {
  const dlFile = shouldDownloadAttachment(msg.file_type) ? msg.file_name || true : undefined;
  const [imageUrl, audioUrl, fileUrl] = await Promise.all([
    signedUrl(IMAGE_BUCKET, msg.image_path),
    signedUrl(VOICE_BUCKET, msg.audio_path),
    signedUrl(FILE_BUCKET, msg.file_path, dlFile),
  ]);
  return {
    ...msg,
    image_url: imageUrl ?? msg.image_url,
    audio_url: audioUrl ?? msg.audio_url,
    file_url: fileUrl ?? msg.file_url,
  };
}

export function useConversation(conversation: Conversation, me: Profile, clearedBeforeAt?: string | null) {
  const sb = supabase;
  const convId = conversation.id;
  const partnerId = conversation.user1_id === me.id ? conversation.user2_id : conversation.user1_id;

  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [live, setLive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [partnerOnline, setPartnerOnline] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [pinnedMessageId, setPinnedMessageId] = useState<string | null>(conversation.pinned_message_id ?? null);
  const [pinnedRemote, setPinnedRemote] = useState<Message | null>(null);

  const messagesRef = useRef<Message[]>([]);
  messagesRef.current = messages;
  const channelRef = useRef<RealtimeChannel | null>(null);
  const subscribedRef = useRef(false);
  const typingTimer = useRef<number | undefined>(undefined);
  const lastTypingSent = useRef(0);
  const loadingOlderRef = useRef(false);
  const markingRef = useRef(new Set<string>());
  const outbox = useRef(new Map<string, OutboxEntry>());
  const previews = useRef(new Map<string, string>());
  const voicePreviews = useRef(new Map<string, string>());
  const filePreviews = useRef(new Map<string, string>());
  const hiddenSinceRef = useRef<number | null>(null);

  const syncPersistedOutbox = useCallback(() => {
    const items: PersistedOutboxItem[] = [];
    for (const [localId, entry] of outbox.current.entries()) {
      if (!entry.file && !entry.voice && !entry.attachment && entry.text) {
        const msg = messagesRef.current.find((m) => m.id === localId);
        if (msg?.status === 'failed') {
          items.push({
            localId,
            text: entry.text,
            replyToId: entry.replyTo?.id ?? null,
            replyToText: entry.replyTo?.text ?? null,
            replyToSender: entry.replyTo?.sender_name ?? null,
            createdAt: msg.created_at,
          });
        }
      }
    }
    saveOutbox(convId, items);
  }, [convId]);

  useEffect(() => {
    setPinnedMessageId(conversation.pinned_message_id ?? null);
  }, [conversation.id, conversation.pinned_message_id]);

  // Resolve pinned message if it is older than the currently loaded page
  const pinnedInList = pinnedMessageId ? messages.find((m) => m.id === pinnedMessageId) ?? null : null;
  useEffect(() => {
    if (!sb || !pinnedMessageId || pinnedInList) {
      setPinnedRemote(null);
      return;
    }
    let alive = true;
    void sb
      .from('messages')
      .select('*')
      .eq('id', pinnedMessageId)
      .maybeSingle()
      .then(({ data }) => {
        if (alive) setPinnedRemote((data as Message | null) ?? null);
      });
    return () => {
      alive = false;
    };
  }, [sb, pinnedMessageId, pinnedInList]);

  const pinnedMessage = pinnedInList ?? pinnedRemote;

  // ---- load, subscribe, presence -------------------------------------------------------------
  useEffect(() => {
    if (!sb) return;
    let active = true;
    let firstFetch = true;

    const savedFailed = loadOutbox(convId);
    const restoredMsgs: Message[] = savedFailed.map((item) => {
      outbox.current.set(item.localId, {
        text: item.text,
        file: null,
        voice: null,
        attachment: null,
        viewOnce: false,
        replyTo: item.replyToId
          ? ({ id: item.replyToId, text: item.replyToText ?? '', sender_name: item.replyToSender ?? '' } as Message)
          : null,
      });
      return {
        id: item.localId,
        conversation_id: convId,
        sender_id: me.id,
        sender_name: me.username,
        text: item.text,
        image_url: null,
        image_path: null,
        reactions: {},
        is_edited: false,
        edited_at: null,
        created_at: item.createdAt,
        reply_to_id: item.replyToId,
        reply_to_text: item.replyToText,
        reply_to_sender: item.replyToSender,
        status: 'failed',
      };
    });

    setMessages(restoredMsgs);
    setLoading(true);
    setHasMore(false);
    setError(null);
    setLive(false);
    setPartnerOnline(false);
    setPartnerTyping(false);
    markingRef.current.clear();
    loadingOlderRef.current = false;

    const fetchLatest = async (initial: boolean) => {
      let msgQuery = sb
        .from('messages')
        .select('*')
        .eq('conversation_id', convId)
        .order('created_at', { ascending: false })
        .limit(PAGE_SIZE);
      if (clearedBeforeAt) {
        msgQuery = msgQuery.gt('created_at', clearedBeforeAt);
      }
      const [msgRes, convoRes] = await Promise.all([
        msgQuery,
        sb.from('conversations').select('pinned_message_id').eq('id', convId).maybeSingle(),
      ]);
      if (!active) return;
      if (msgRes.error) {
        setError(msgRes.error.message);
        setLoading(false);
        return;
      }
      if (!convoRes.error && convoRes.data && 'pinned_message_id' in convoRes.data) {
        setPinnedMessageId((convoRes.data as { pinned_message_id?: string | null }).pinned_message_id ?? null);
      }
      const rows = await Promise.all(((msgRes.data ?? []) as Message[]).slice().reverse().map(hydrateMedia));
      const full = rows.length === PAGE_SIZE;
      if (initial || !full) setHasMore(full);
      setMessages((prev) => mergeLatest(prev, rows, full));
      setLoading(false);
    };

    const channel = sb.channel(`conversation:${convId}`, {
      config: { presence: { key: me.id }, broadcast: { self: false } },
    });
    channelRef.current = channel;

    channel
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${convId}` },
        (payload) => {
          const inserted = payload.new as Message;
          if (clearedBeforeAt && inserted.created_at <= clearedBeforeAt) return;
          if (inserted.sender_id !== me.id) setPartnerTyping(false);
          void hydrateMedia(inserted).then((message) => setMessages((prev) => upsertMessage(prev, message)));
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `conversation_id=eq.${convId}` },
        (payload) => {
          const updated = payload.new as Message;
          if (clearedBeforeAt && updated.created_at <= clearedBeforeAt) return;
          void hydrateMedia(updated).then((message) =>
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== message.id) return m;
                return {
                  ...message,
                  image_url: message.image_url ?? (message.image_path && message.image_path === m.image_path ? m.image_url : null),
                  audio_url: message.audio_url ?? (message.audio_path && message.audio_path === m.audio_path ? m.audio_url : null),
                  file_url: message.file_url ?? (message.file_path && message.file_path === m.file_path ? m.file_url : null),
                };
              })
            )
          );
        }
      )
      // Realtime cannot filter DELETE events, so listen to all of them and match by id.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, (payload) => {
        const deletedId = (payload.old as { id?: string }).id;
        if (deletedId) {
          setMessages((prev) => prev.filter((m) => m.id !== deletedId));
          setPinnedMessageId((cur) => (cur === deletedId ? null : cur));
        }
      })
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'conversations', filter: `id=eq.${convId}` },
        (payload) => {
          const nextPin = (payload.new as { pinned_message_id?: string | null }).pinned_message_id ?? null;
          setPinnedMessageId(nextPin);
        }
      )
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState();
        setPartnerOnline(Boolean(state[partnerId]?.length));
      })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if ((payload as { from?: string } | null)?.from !== partnerId) return;
        setPartnerTyping(true);
        window.clearTimeout(typingTimer.current);
        typingTimer.current = window.setTimeout(() => setPartnerTyping(false), 3500);
      })
      .subscribe((status) => {
        if (!active) return;
        if (status === 'SUBSCRIBED') {
          subscribedRef.current = true;
          setLive(true);
          if (document.visibilityState === 'visible') void channel.track({ at: Date.now() });
          void fetchLatest(firstFetch);
          firstFetch = false;
        } else {
          subscribedRef.current = false;
          setLive(false);
          if (firstFetch) {
            firstFetch = false;
            void fetchLatest(true);
          }
        }
      });

    // Coming back to the tab or the network: refresh media if idle > 45m, catch up, and retry queued offline texts.
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (subscribedRef.current) void channel.track({ at: Date.now() });
        const hiddenFor = hiddenSinceRef.current ? Date.now() - hiddenSinceRef.current : 0;
        hiddenSinceRef.current = null;
        if (hiddenFor > 45 * 60_000) {
          void Promise.all(messagesRef.current.filter((m) => !m.status).map(hydrateMedia)).then((refreshed) => {
            if (active) setMessages(refreshed);
          });
        }
        void fetchLatest(false);
      } else {
        hiddenSinceRef.current = Date.now();
        if (subscribedRef.current) void channel.untrack();
      }
    };
    const onOnline = () => {
      void fetchLatest(false);
      for (const m of messagesRef.current) {
        if (m.status === 'failed' && outbox.current.has(m.id)) {
          const entry = outbox.current.get(m.id);
          if (entry && !entry.file && !entry.voice && !entry.attachment) {
            void sendRef.current(entry, m.id);
          }
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);

    return () => {
      active = false;
      subscribedRef.current = false;
      window.clearTimeout(typingTimer.current);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      channelRef.current = null;
      void sb.removeChannel(channel);
    };
  }, [sb, convId, me.id, me.username, partnerId, clearedBeforeAt]);

  // Free any preview URLs still held for unsent photos, voice notes, or attachments
  useEffect(() => {
    const held = previews.current;
    const heldVoice = voicePreviews.current;
    const heldFiles = filePreviews.current;
    return () => {
      held.forEach((url) => URL.revokeObjectURL(url));
      heldVoice.forEach((url) => URL.revokeObjectURL(url));
      heldFiles.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  // ---- read receipts: only while the tab is actually visible ------------------------------------
  useEffect(() => {
    if (!sb) return;
    const mark = () => {
      if (document.visibilityState !== 'visible') return;
      const ids = messagesRef.current
        .filter((m) => m.sender_id !== me.id && !m.read_at && !markingRef.current.has(m.id))
        .map((m) => m.id);
      if (ids.length === 0) return;
      ids.forEach((id) => markingRef.current.add(id));
      void sb
        .rpc('mark_messages_read', { target_ids: ids })
        .then(({ error: markErr }) => {
          if (markErr) ids.forEach((id) => markingRef.current.delete(id));
        });
    };
    mark();
    document.addEventListener('visibilitychange', mark);
    window.addEventListener('focus', mark);
    return () => {
      document.removeEventListener('visibilitychange', mark);
      window.removeEventListener('focus', mark);
    };
  }, [sb, me.id, messages]);

  // ---- actions --------------------------------------------------------------------------------
  const loadOlder = useCallback(async () => {
    if (!sb || loadingOlderRef.current || !hasMore) return;
    const first = messagesRef.current.find((m) => !m.status);
    if (!first) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    let q = sb
      .from('messages')
      .select('*')
      .eq('conversation_id', convId)
      .lt('created_at', first.created_at)
      .order('created_at', { ascending: false })
      .limit(PAGE_SIZE);
    if (clearedBeforeAt) q = q.gt('created_at', clearedBeforeAt);
    const { data, error: olderErr } = await q;
    if (olderErr) {
      setError(olderErr.message);
    } else {
      const rows = await Promise.all(((data ?? []) as Message[]).slice().reverse().map(hydrateMedia));
      setHasMore(rows.length === PAGE_SIZE);
      setMessages((prev) => {
        const known = new Set(prev.map((m) => m.id));
        return [...rows.filter((m) => !known.has(m.id)), ...prev].sort(byTime);
      });
    }
    loadingOlderRef.current = false;
    setLoadingOlder(false);
  }, [sb, convId, hasMore, clearedBeforeAt]);

  const sendTyping = useCallback(() => {
    const channel = channelRef.current;
    if (!channel || !subscribedRef.current) return;
    const now = Date.now();
    if (now - lastTypingSent.current < 2500) return;
    lastTypingSent.current = now;
    void channel.send({ type: 'broadcast', event: 'typing', payload: { from: me.id } });
  }, [me.id]);

  const finish = (id: string) => {
    outbox.current.delete(id);
    for (const map of [previews.current, voicePreviews.current, filePreviews.current]) {
      const url = map.get(id);
      if (url) {
        URL.revokeObjectURL(url);
        map.delete(id);
      }
    }
  };

  /** Optimistic send: the bubble appears immediately and is confirmed (or marked failed) afterwards. */
  const send = useCallback(
    async (input: OutgoingMessage, retryId?: string) => {
      if (!sb) return;
      const id = retryId ?? crypto.randomUUID();
      const entry: OutboxEntry = outbox.current.get(id) ?? { ...input };
      outbox.current.set(id, entry);

      if (entry.file && !previews.current.has(id)) {
        previews.current.set(id, URL.createObjectURL(entry.file));
      }
      if (entry.voice && !voicePreviews.current.has(id)) {
        voicePreviews.current.set(id, URL.createObjectURL(entry.voice.file));
      }
      if (entry.attachment && !filePreviews.current.has(id)) {
        filePreviews.current.set(id, URL.createObjectURL(entry.attachment));
      }

      const clampedDurationMs = entry.voice
        ? Math.min(600_000, Math.max(1, Math.round(entry.voice.durationMs)))
        : null;

      const existing = retryId ? messagesRef.current.find((m) => m.id === retryId) : undefined;
      const replySnippet = entry.replyTo ? entry.replyTo.text.slice(0, 200) : null;
      const optimistic: Message = existing
        ? { ...existing, status: 'sending' }
        : {
            id,
            conversation_id: convId,
            sender_id: me.id,
            sender_name: me.username,
            text: entry.text,
            image_url: entry.uploaded?.url ?? previews.current.get(id) ?? null,
            image_path: entry.uploaded?.path ?? null,
            audio_url: entry.uploadedVoice?.url ?? voicePreviews.current.get(id) ?? null,
            audio_path: entry.uploadedVoice?.path ?? null,
            audio_duration_ms: clampedDurationMs,
            file_url: entry.uploadedAttachment?.url ?? filePreviews.current.get(id) ?? null,
            file_path: entry.uploadedAttachment?.path ?? null,
            file_name: entry.attachment?.name ?? null,
            file_type: entry.attachment?.type ?? null,
            file_size: entry.attachment?.size ?? null,
            reactions: {},
            is_edited: false,
            edited_at: null,
            created_at: new Date().toISOString(),
            reply_to_id: entry.replyTo?.id ?? null,
            reply_to_text: replySnippet,
            reply_to_sender: entry.replyTo?.sender_name ?? null,
            delivered_at: null,
            read_at: null,
            is_view_once: Boolean(entry.file && entry.viewOnce),
            viewed_at: null,
            status: 'sending',
          };
      setMessages((prev) => upsertMessage(prev, optimistic));
      setError(null);

      try {
        if (entry.file && !entry.uploaded) {
          const path = `${convId}/${crypto.randomUUID()}.${extensionFor(entry.file.type)}`;
          const { error: uploadErr } = await sb.storage.from(IMAGE_BUCKET).upload(path, entry.file, {
            contentType: entry.file.type,
            cacheControl: '31536000',
            upsert: false,
          });
          if (uploadErr) throw new Error(`Image upload failed: ${uploadErr.message}`);
          entry.uploaded = {
            path,
            url: (await signedUrl(IMAGE_BUCKET, path)) ?? '',
          };
        }
        if (entry.voice && !entry.uploadedVoice) {
          const audioMime = normalizeAudioMime(entry.voice.file.type);
          const path = `${convId}/${crypto.randomUUID()}.${extensionForAudio(audioMime)}`;
          const { error: uploadErr } = await sb.storage.from(VOICE_BUCKET).upload(path, entry.voice.file, {
            contentType: audioMime,
            cacheControl: '31536000',
            upsert: false,
          });
          if (uploadErr) throw new Error(`Voice upload failed: ${uploadErr.message}`);
          entry.uploadedVoice = { path, url: (await signedUrl(VOICE_BUCKET, path)) ?? '' };
        }
        if (entry.attachment && !entry.uploadedAttachment) {
          const path = `${convId}/${crypto.randomUUID()}-${entry.attachment.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
          const uploadMime = attachmentContentType(entry.attachment);
          const { error: uploadErr } = await sb.storage.from(FILE_BUCKET).upload(path, entry.attachment, {
            contentType: uploadMime,
            cacheControl: '31536000',
            upsert: false,
          });
          if (uploadErr) throw new Error(`File upload failed: ${uploadErr.message}`);
          const dlFile = shouldDownloadAttachment(entry.attachment.type) ? entry.attachment.name : undefined;
          entry.uploadedAttachment = { path, url: (await signedUrl(FILE_BUCKET, path, dlFile)) ?? '' };
        }

        const { data, error: insertErr } = await sb
          .from('messages')
          .insert({
            id,
            conversation_id: convId,
            sender_id: me.id,
            sender_name: me.username,
            text: entry.text,
            image_url: null,
            image_path: entry.uploaded?.path ?? null,
            audio_url: null,
            audio_path: entry.uploadedVoice?.path ?? null,
            audio_duration_ms: clampedDurationMs,
            file_url: null,
            file_path: entry.uploadedAttachment?.path ?? null,
            file_name: entry.attachment?.name ?? null,
            file_type: entry.attachment ? entry.attachment.type || attachmentContentType(entry.attachment) : null,
            file_size: entry.attachment?.size ?? null,
            reactions: {},
            is_edited: false,
            reply_to_id: optimistic.reply_to_id ?? null,
            reply_to_text: optimistic.reply_to_text ?? null,
            reply_to_sender: optimistic.reply_to_sender ?? null,
            is_view_once: Boolean(optimistic.is_view_once),
          })
          .select()
          .single();

        // 23505 = this id already exists, i.e. an earlier attempt actually went through
        if (insertErr && insertErr.code !== '23505') throw new Error(insertErr.message);

        if (data) {
          const hydrated = await hydrateMedia(data as Message);
          setMessages((prev) => upsertMessage(prev, hydrated));
          void sb.functions
            .invoke('send-push', {
              body: { conversationId: convId, preview: previewOf(hydrated) },
            })
            .catch(() => {});
        } else {
          setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, status: undefined } : m)));
        }
        finish(id);
        syncPersistedOutbox();
      } catch (e) {
        setMessages((prev) => {
          const next = prev.map((m) => (m.id === id ? { ...m, status: 'failed' as const } : m));
          messagesRef.current = next;
          return next;
        });
        syncPersistedOutbox();
        setError(e instanceof Error ? e.message : 'Message failed to send');
      }
    },
    [sb, convId, me.id, me.username, syncPersistedOutbox]
  );

  const sendRef = useRef(send);
  sendRef.current = send;

  const retry = useCallback(
    (id: string) => {
      const entry = outbox.current.get(id);
      if (entry) void send(entry, id);
    },
    [send]
  );

  const discardFailed = useCallback(
    (id: string) => {
      const entry = outbox.current.get(id);
      setMessages((prev) => {
        const next = prev.filter((m) => m.id !== id);
        messagesRef.current = next;
        return next;
      });
      if (entry?.uploaded) void removeImages([entry.uploaded.path]);
      if (entry?.uploadedVoice) void removeVoice([entry.uploadedVoice.path]);
      if (entry?.uploadedAttachment) void sb?.storage.from(FILE_BUCKET).remove([entry.uploadedAttachment.path]);
      finish(id);
      syncPersistedOutbox();
    },
    [sb, syncPersistedOutbox]
  );

  const refreshMediaUrl = useCallback(async (msgId: string) => {
    const target = messagesRef.current.find((m) => m.id === msgId);
    if (!target || target.status) return;
    invalidateSignedUrl(IMAGE_BUCKET, target.image_path);
    invalidateSignedUrl(VOICE_BUCKET, target.audio_path);
    invalidateSignedUrl(FILE_BUCKET, target.file_path);
    const refreshed = await hydrateMedia(target);
    setMessages((prev) => prev.map((m) => (m.id === msgId ? refreshed : m)));
  }, []);

  const searchHistory = useCallback(
    async (query: string): Promise<Message[]> => {
      const q = query.trim();
      if (!q) return [];
      if (sb) {
        const { data, error: rpcErr } = await sb.rpc('search_conversation_messages', {
          target_conversation_id: convId,
          query: q,
          max_results: 40,
        });
        if (!rpcErr && data) {
          return await Promise.all((data as Message[]).map(hydrateMedia));
        }
      }
      const lower = q.toLowerCase();
      return messagesRef.current
        .filter(
          (m) =>
            m.text.toLowerCase().includes(lower) ||
            (m.file_name?.toLowerCase().includes(lower) ?? false) ||
            m.sender_name.toLowerCase().includes(lower)
        )
        .slice()
        .reverse();
    },
    [sb, convId]
  );

  const loadMediaHistory = useCallback(
    async (kind: 'media' | 'files'): Promise<Message[]> => {
      if (sb) {
        const { data, error: rpcErr } = await sb.rpc('list_conversation_media', {
          target_conversation_id: convId,
          media_kind: kind,
          max_results: 60,
        });
        if (!rpcErr && data) {
          return await Promise.all((data as Message[]).map(hydrateMedia));
        }
      }
      return messagesRef.current
        .filter((m) =>
          kind === 'media'
            ? !m.is_view_once && (Boolean(m.image_url) || (Boolean(m.file_url) && m.file_type === 'image/gif'))
            : (Boolean(m.file_url) && m.file_type !== 'image/gif') || Boolean(m.audio_url)
        )
        .slice()
        .reverse();
    },
    [sb, convId]
  );

  const exportAllMessages = useCallback(async (): Promise<Message[]> => {
    if (!sb) return messagesRef.current;
    let q = sb
      .from('messages')
      .select('*')
      .eq('conversation_id', convId)
      .order('created_at', { ascending: true })
      .limit(2000);
    if (clearedBeforeAt) q = q.gt('created_at', clearedBeforeAt);
    const { data, error: exportErr } = await q;
    if (exportErr || !data) return messagesRef.current;
    return data as Message[];
  }, [sb, convId, clearedBeforeAt]);

  const toggleReaction = useCallback(
    async (msgId: string, emoji: string) => {
      if (!sb) return;
      const msg = messagesRef.current.find((m) => m.id === msgId);
      if (!msg || msg.status) return;
      const before: ReactionMap = msg.reactions || {};
      const next: ReactionMap = { ...before };
      const users = next[emoji] ?? [];
      const updated = users.includes(me.username) ? users.filter((u) => u !== me.username) : [...users, me.username];
      if (updated.length) next[emoji] = updated;
      else delete next[emoji];

      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, reactions: next } : m)));
      const { error: reactErr } = await sb.rpc('toggle_message_reaction', { target_message_id: msgId, target_emoji: emoji });
      if (reactErr) {
        setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, reactions: before } : m)));
        setError(reactErr.message);
      }
    },
    [sb, me.username]
  );

  const saveEdit = useCallback(
    async (id: string, text: string): Promise<boolean> => {
      if (!sb) return false;
      const trimmed = text.trim();
      const target = messagesRef.current.find((m) => m.id === id);
      if (!target) return false;
      if (!trimmed && !target.image_path && !target.audio_path && !target.file_path) return false; // a text message can't be emptied
      if (trimmed === target.text) return true;
      const editedAt = new Date().toISOString();
      const { error: editErr } = await sb
        .from('messages')
        .update({ text: trimmed, is_edited: true, edited_at: editedAt })
        .eq('id', id);
      if (editErr) {
        setError(editErr.message);
        return false;
      }
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, text: trimmed, is_edited: true, edited_at: editedAt } : m))
      );
      return true;
    },
    [sb]
  );

  const deleteMessages = useCallback(
    async (ids: string[]): Promise<boolean> => {
      if (!sb || ids.length === 0) return false;
      const targets = messagesRef.current.filter((m) => ids.includes(m.id));
      const localOnly = new Set(targets.filter((m) => m.status).map((m) => m.id));
      const remote = ids.filter((id) => !localOnly.has(id));
      if (remote.length) {
        const { error: delErr } = await sb.rpc('delete_chat_messages', { target_ids: remote });
        if (delErr) {
          setError(delErr.message);
          return false;
        }
      }
      localOnly.forEach((id) => finish(id));
      setMessages((prev) => {
        const next = prev.filter((m) => !ids.includes(m.id));
        messagesRef.current = next;
        return next;
      });
      syncPersistedOutbox();
      await removeImages(targets.map((m) => m.image_path));
      await removeVoice(targets.map((m) => m.audio_path));
      await sb.storage.from(FILE_BUCKET).remove(targets.map((m) => m.file_path).filter((p): p is string => Boolean(p)));
      return true;
    },
    [sb, syncPersistedOutbox]
  );

  const clearAll = useCallback(async (): Promise<boolean> => {
    if (!sb) return false;
    const { data: withImages } = await sb
      .from('messages')
      .select('image_path,audio_path,file_path')
      .eq('conversation_id', convId);
    const { error: clearErr } = await sb.rpc('clear_conversation_messages', { target_conversation_id: convId });
    if (clearErr) {
      setError(clearErr.message);
      return false;
    }
    setMessages([]);
    setHasMore(false);
    setPinnedMessageId(null);
    setPinnedRemote(null);
    await removeImages((withImages ?? []).map((r: { image_path: string | null }) => r.image_path));
    await removeVoice((withImages ?? []).map((r: { audio_path: string | null }) => r.audio_path));
    await sb.storage.from(FILE_BUCKET).remove((withImages ?? []).map((r: { file_path: string | null }) => r.file_path).filter((p): p is string => Boolean(p)));
    return true;
  }, [sb, convId]);

  const pinMessage = useCallback(
    async (msgId: string | null): Promise<boolean> => {
      if (!sb) return false;
      const before = pinnedMessageId;
      setPinnedMessageId(msgId);
      const { error: pinErr } = await sb.rpc('pin_conversation_message', {
        target_conversation_id: convId,
        target_message_id: msgId,
      });
      if (pinErr) {
        setPinnedMessageId(before);
        setError(
          /pin_conversation_message|PGRST202/i.test(pinErr.message)
            ? 'Run supabase/01_setup.sql to enable pinned messages.'
            : pinErr.message
        );
        return false;
      }
      return true;
    },
    [sb, convId, pinnedMessageId]
  );

  /**
   * Opens a view-once photo. The server grants a brief recovery window, so a tap or connection
   * hiccup cannot destroy the photo before the recipient gets to see it.
   */
  const openViewOnce = useCallback(
    async (msg: Message): Promise<string | null> => {
      if (!sb || !msg.image_url || !msg.image_path) return null;
      let blob: Blob;
      try {
        const res = await fetch(msg.image_url);
        if (!res.ok) throw new Error('bad response');
        blob = await res.blob();
      } catch {
        setError('Could not load the photo. Check your connection and try again.');
        return null;
      }
      const { data: claimed, error: claimErr } = await sb.rpc('claim_view_once', { target_id: msg.id });
      if (claimErr) {
        setError(claimErr.message);
        return null;
      }
      if (!claimed) {
        setError('This photo was already opened.');
        return null;
      }
      const viewedAt = new Date().toISOString();
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, viewed_at: viewedAt } : m)));
      return URL.createObjectURL(blob);
    },
    [sb]
  );

  /** Permanently consumes a view-once photo after its lightbox is closed. */
  const finishViewOnce = useCallback(
    async (msg: Message): Promise<void> => {
      if (!sb || !msg.image_path) return;
      const { data: path, error: finishErr } = await sb.rpc('finish_view_once', { target_id: msg.id });
      if (finishErr) {
        setError(finishErr.message);
        return;
      }
      if (!path) return;
      void removeImages([path]);
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, image_url: null, image_path: null } : m))
      );
    },
    [sb]
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    messages,
    loading,
    loadingOlder,
    hasMore,
    live,
    error,
    clearError,
    partnerOnline,
    partnerTyping,
    pinnedMessage,
    loadOlder,
    sendTyping,
    send,
    retry,
    discardFailed,
    refreshMediaUrl,
    searchHistory,
    loadMediaHistory,
    exportAllMessages,
    toggleReaction,
    saveEdit,
    deleteMessages,
    clearAll,
    pinMessage,
    openViewOnce,
    finishViewOnce,
  };
}
