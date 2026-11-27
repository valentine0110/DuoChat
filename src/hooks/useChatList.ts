import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { escapeLike, normalizeUsernameInput } from '../lib/query';
import { timestampOf } from '../lib/format';
import type { ChatSummary, Conversation, Message, PendingChat, Profile } from '../types/chat';

export interface InviteResult {
  profile?: Profile;
  message?: string;
  error?: string;
}

/**
 * Everything the home screen needs: conversations with their latest message and unread count,
 * pending invitations, and live updates. Also tells the sender "delivered" as soon as a message
 * reaches this device, and reports incoming messages so the app can ping / notify.
 */
export function useChatList(
  me: Profile | null,
  onIncoming: (msg: Message, fromName: string) => void
) {
  const sb = supabase;
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [pending, setPending] = useState<PendingChat[]>([]);
  const [loaded, setLoaded] = useState(false);

  const chatsRef = useRef<ChatSummary[]>([]);
  chatsRef.current = chats;
  const onIncomingRef = useRef(onIncoming);
  onIncomingRef.current = onIncoming;
  const reloadTimer = useRef<number | undefined>(undefined);

  const loadChats = useCallback(async () => {
    if (!sb || !me) return;
    const { data: convos, error } = await sb
      .from('conversations')
      .select('*')
      .or(`user1_id.eq.${me.id},user2_id.eq.${me.id}`);
    if (error || !convos) return;

    const list = convos as Conversation[];
    const partnerIds = Array.from(new Set(list.map((c) => (c.user1_id === me.id ? c.user2_id : c.user1_id))));
    let partnerMap: Record<string, Profile> = {};
    if (partnerIds.length > 0) {
      const { data: partners } = await sb.from('profiles').select('*').in('id', partnerIds);
      if (partners) partnerMap = Object.fromEntries((partners as Profile[]).map((p) => [p.id, p]));
    }

    const summaries: ChatSummary[] = await Promise.all(
      list.map(async (c) => {
        const [lastRes, unreadRes] = await Promise.all([
          sb
            .from('messages')
            .select('*')
            .eq('conversation_id', c.id)
            .order('created_at', { ascending: false })
            .limit(1),
          sb
            .from('messages')
            .select('id', { count: 'exact', head: true })
            .eq('conversation_id', c.id)
            .neq('sender_id', me.id)
            .is('read_at', null),
        ]);
        const partnerId = c.user1_id === me.id ? c.user2_id : c.user1_id;
        return {
          ...c,
          partner: partnerMap[partnerId],
          last: ((lastRes.data?.[0] as Message | undefined) ?? null),
          unread: unreadRes.count ?? 0,
        };
      })
    );

    const activity = (c: ChatSummary) => timestampOf(c.last ?? c);
    summaries.sort((a, b) => activity(b) - activity(a));
    setChats(summaries);
    setLoaded(true);

    if (list.length) {
      void sb.rpc('mark_messages_delivered', { target_conversation_ids: list.map((c) => c.id) });
    }
  }, [sb, me]);

  const loadPending = useCallback(async () => {
    if (!sb || !me) return;
    const { data, error } = await sb
      .from('pending_chats')
      .select('*')
      .eq('requester_id', me.id)
      .order('created_at', { ascending: false });
    if (!error && data) setPending(data as PendingChat[]);
  }, [sb, me]);

  const scheduleReload = useCallback(() => {
    window.clearTimeout(reloadTimer.current);
    reloadTimer.current = window.setTimeout(() => void loadChats(), 350);
  }, [loadChats]);

  // Initial load + structural changes (new/updated/deleted conversations, profile updates)
  useEffect(() => {
    setChats([]);
    setPending([]);
    setLoaded(false);
    if (!sb || !me) return;
    void loadChats();
    void loadPending();

    const channel = sb
      .channel(`profile-chats:${me.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'conversations', filter: `user1_id=eq.${me.id}` },
        () => void loadChats()
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'conversations', filter: `user2_id=eq.${me.id}` },
        () => void loadChats()
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'conversations', filter: `user1_id=eq.${me.id}` },
        () => scheduleReload()
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'conversations', filter: `user2_id=eq.${me.id}` },
        () => scheduleReload()
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'conversations' },
        (payload) => {
          const deletedId = (payload.old as { id?: string }).id;
          if (deletedId) {
            setChats((prev) => prev.filter((c) => c.id !== deletedId));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles' },
        (payload) => {
          const updated = payload.new as Profile;
          if (chatsRef.current.some((c) => c.partner?.id === updated.id)) {
            setChats((prev) => prev.map((c) => (c.partner?.id === updated.id ? { ...c, partner: updated } : c)));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pending_chats', filter: `requester_id=eq.${me.id}` },
        () => {
          void loadPending();
          void loadChats();
        }
      )
      .subscribe();

    const resync = () => {
      if (document.visibilityState === 'visible') void loadChats();
    };
    document.addEventListener('visibilitychange', resync);
    window.addEventListener('online', resync);

    return () => {
      document.removeEventListener('visibilitychange', resync);
      window.removeEventListener('online', resync);
      void sb.removeChannel(channel);
      window.clearTimeout(reloadTimer.current);
    };
  }, [sb, me, loadChats, loadPending, scheduleReload]);

  // Messages in any of my conversations: delivery receipts, unread counts, notifications
  const idsKey = chats
    .map((c) => c.id)
    .sort()
    .join(',');
  useEffect(() => {
    if (!sb || !me || !idsKey) return;
    const filter = `conversation_id=in.(${idsKey})`;
    const channel = sb
      .channel(`profile-messages:${me.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter }, (payload) => {
        const msg = payload.new as Message;
        if (msg.sender_id !== me.id) {
          void sb.rpc('mark_messages_delivered', { target_conversation_ids: [msg.conversation_id] });
          const chat = chatsRef.current.find((c) => c.id === msg.conversation_id);
          onIncomingRef.current(msg, chat?.partner?.display_name || chat?.partner?.username || 'your friend');
        }
        scheduleReload();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter }, scheduleReload)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, scheduleReload)
      .subscribe();
    return () => {
      void sb.removeChannel(channel);
    };
  }, [sb, me, idsKey, scheduleReload]);

  /** Looks the person up; if they haven't joined yet, saves an invitation for their username. */
  const invite = useCallback(
    async (raw: string): Promise<InviteResult> => {
      if (!sb || !me) return {};
      const name = normalizeUsernameInput(raw);
      if (!name) return {};
      if (name.toLowerCase() === me.username.toLowerCase()) {
        return { error: "That's your own username. Enter someone else's username." };
      }

      const lookup = () =>
        sb.from('profiles').select('*').ilike('username', escapeLike(name)).limit(1).maybeSingle();

      const { data: existing, error: lookupErr } = await lookup();
      if (lookupErr) return { error: lookupErr.message };
      if (existing) return { profile: existing as Profile };

      const { data, error } = await sb
        .from('pending_chats')
        .insert({ requester_id: me.id, recipient_username: name })
        .select()
        .single();
      if (error) {
        if (error.code === '23505') return { message: `Already waiting for @${name} to join` };
        return { error: error.message };
      }

      const { data: justJoined } = await lookup();
      if (justJoined) {
        await sb.from('pending_chats').delete().eq('id', (data as PendingChat).id);
        return { profile: justJoined as Profile };
      }

      setPending((prev) => [data as PendingChat, ...prev]);
      return { message: `Invite saved for @${name}` };
    },
    [sb, me]
  );

  const cancelInvite = useCallback(
    async (id: string): Promise<string | null> => {
      if (!sb || !me) return null;
      const { error } = await sb.from('pending_chats').delete().eq('id', id).eq('requester_id', me.id);
      if (error) return error.message;
      setPending((prev) => prev.filter((p) => p.id !== id));
      return null;
    },
    [sb, me]
  );

  /** Permanently removes a conversation and cleans up its media files in storage. */
  const removeChat = useCallback(
    async (conversationId: string): Promise<string | null> => {
      if (!sb || !me) return 'Not signed in';

      const { data: mediaRows } = await sb
        .from('messages')
        .select('image_path,audio_path,file_path')
        .eq('conversation_id', conversationId);

      const { error: rpcErr } = await sb.rpc('delete_conversation', {
        target_conversation_id: conversationId,
      });

      if (rpcErr) {
        if (/delete_conversation|PGRST202/i.test(rpcErr.message)) {
          const { error: delErr } = await sb.from('conversations').delete().eq('id', conversationId);
          if (delErr) {
            return 'Could not remove chat. Please run the updated supabase/01_setup.sql script first.';
          }
        } else {
          return rpcErr.message;
        }
      }

      const rows = (mediaRows ?? []) as { image_path: string | null; audio_path: string | null; file_path: string | null }[];
      const imgs = rows.map((r) => r.image_path).filter((p): p is string => Boolean(p));
      const voices = rows.map((r) => r.audio_path).filter((p): p is string => Boolean(p));
      const files = rows.map((r) => r.file_path).filter((p): p is string => Boolean(p));
      await Promise.all([
        imgs.length ? sb.storage.from('chat-images').remove(imgs) : Promise.resolve(),
        voices.length ? sb.storage.from('chat-voice').remove(voices) : Promise.resolve(),
        files.length ? sb.storage.from('chat-files').remove(files) : Promise.resolve(),
      ]);

      setChats((prev) => prev.filter((c) => c.id !== conversationId));
      return null;
    },
    [sb, me]
  );

  return { chats, pending, loaded, reload: loadChats, invite, cancelInvite, removeChat };
}
