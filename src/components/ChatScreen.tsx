import { Fragment, Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  BellOff,
  CheckSquare,
  ChevronDown,
  Download,
  Eraser,
  EyeOff,
  Loader2,
  MoreVertical,
  Pin,
  Search,
  Settings as SettingsIcon,
  ShieldBan,
  Square,
  Trash2,
  User,
  WifiOff,
  X,
} from 'lucide-react';
import Avatar from './Avatar';
import ChatSearchBar from './ChatSearchBar';
import Composer from './Composer';
import ConfirmModal from './ConfirmModal';
import MessageBubble from './MessageBubble';
import { useConversation } from '../hooks/useConversation';
import { useOnline } from '../hooks/useOnline';
import { formatChatExport, triggerTextDownload } from '../lib/exportChat';
import { GROUP_GAP_MS, dayLabel, formatLastSeen, isSameDay, previewOf, timestampOf } from '../lib/format';
import { attachmentContentType, extensionFor, extensionForAudio, normalizeAudioMime } from '../lib/image';
import { supabase } from '../lib/supabase';
import type { ChatPrefPatch } from '../hooks/useChatList';
import type { ChatSummary, Conversation, Message, Profile } from '../types/chat';

const ForwardModal = lazy(() => import('./ForwardModal'));
const Lightbox = lazy(() => import('./Lightbox'));
const ProfileSheet = lazy(() => import('./ProfileSheet'));

interface Props {
  me: Profile;
  conversation: Conversation;
  chats?: ChatSummary[];
  onlineUsers?: Set<string>;
  clearedBeforeAt?: string | null;
  muted?: boolean;
  embedded?: boolean;
  onBack: () => void;
  onRemoveChat: (conversationId: string) => Promise<string | null>;
  onSetChatPref?: (conversationId: string, patch: ChatPrefPatch) => Promise<string | null>;
  onOpenSettings: () => void;
  showToast: (message: string) => void;
}

type Confirm =
  | { kind: 'clear' }
  | { kind: 'clear_for_me' }
  | { kind: 'delete_chat' }
  | { kind: 'selected' }
  | { kind: 'single'; id: string }
  | { kind: 'block' }
  | null;

interface LightboxState {
  url: string;
  viewOnce: boolean;
  message?: Message;
}

export default function ChatScreen({
  me,
  conversation,
  chats = [],
  onlineUsers,
  clearedBeforeAt = null,
  muted = false,
  embedded = false,
  onBack,
  onRemoveChat,
  onSetChatPref,
  onOpenSettings,
  showToast,
}: Props) {
  const chat = useConversation(conversation, me, clearedBeforeAt);
  const { messages } = chat;
  const online = useOnline();
  const partner = conversation.partner;
  const partnerName = partner?.username ?? 'Chat';
  const partnerDisplay = partner?.display_name?.trim() || `@${partnerName}`;
  const effectiveOnline = Boolean(
    (chat.partnerOnline || (partner && onlineUsers?.has(partner.id))) && partner?.show_online_status !== false
  );

  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [actionsId, setActionsId] = useState<string | null>(null);
  const [pickerId, setPickerId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const [showProfile, setShowProfile] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [matchPos, setMatchPos] = useState(0);
  const [forwardingMsg, setForwardingMsg] = useState<Message | null>(null);
  const [forwardingToId, setForwardingToId] = useState<string | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [unseen, setUnseen] = useState(0);
  const [atBottom, setAtBottom] = useState(true);

  const listRef = useRef<HTMLElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const nearBottomRef = useRef(true);
  const prevIdsRef = useRef<{ first: string | null; last: string | null }>({ first: null, last: null });
  const anchorRef = useRef<{ height: number; top: number } | null>(null);

  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, []);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const first = messages[0]?.id ?? null;
    const last = messages[messages.length - 1]?.id ?? null;
    const prev = prevIdsRef.current;

    if (prev.last === null && last !== null) {
      el.scrollTop = el.scrollHeight;
    } else if (anchorRef.current && first !== prev.first) {
      el.scrollTop = anchorRef.current.top + (el.scrollHeight - anchorRef.current.height);
      anchorRef.current = null;
    } else if (last !== prev.last && last !== null) {
      const newest = messages[messages.length - 1];
      if (newest.sender_id === me.id || nearBottomRef.current) scrollToBottom(true);
      else setUnseen((n) => n + 1);
    }
    prevIdsRef.current = { first, last };
  }, [messages, me.id, scrollToBottom]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    nearBottomRef.current = near;
    setAtBottom(near);
    if (near) setUnseen(0);
    if (el.scrollTop < 120 && chat.hasMore && !chat.loadingOlder) requestOlder();
  };

  const requestOlder = () => {
    const el = listRef.current;
    if (!el || chat.loadingOlder || !chat.hasMore) return;
    anchorRef.current = { height: el.scrollHeight, top: el.scrollTop };
    void chat.loadOlder();
  };

  useEffect(() => {
    if (!chat.loadingOlder) anchorRef.current = null;
  }, [chat.loadingOlder]);

  const closePopovers = () => {
    setActionsId(null);
    setPickerId(null);
    setMenuOpen(false);
  };

  const copyText = (text: string) => {
    if (!navigator.clipboard) {
      showToast('Copy is not available in this browser');
      return;
    }
    navigator.clipboard.writeText(text).then(
      () => showToast('Copied'),
      () => showToast('Could not copy')
    );
  };

  const leaveSelection = () => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  };

  const toggleSelect = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const openImage = async (msg: Message) => {
    const imageUrl = msg.image_url || (msg.file_type === 'image/gif' ? msg.file_url : null);
    if (!imageUrl) return;
    closePopovers();
    if (msg.is_view_once && msg.sender_id !== me.id && msg.image_url) {
      if (!msg.viewed_at) {
        const url = await chat.openViewOnce(msg);
        if (url) setLightbox({ url, viewOnce: true, message: msg });
        return;
      }
      setLightbox({ url: msg.image_url, viewOnce: true, message: msg });
      return;
    }
    setLightbox({ url: imageUrl, viewOnce: false });
  };

  const closeLightbox = () => {
    setLightbox((current) => {
      if (current?.viewOnce) URL.revokeObjectURL(current.url);
      if (current?.viewOnce && current.message) void chat.finishViewOnce(current.message);
      return null;
    });
  };

  const jumpToMessage = useCallback(
    (id: string) => {
      const el = document.getElementById(`msg-${id}`);
      if (!el) {
        showToast('That message is further back. Scroll up to load earlier messages.');
        return;
      }
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setFlashId(null);
      window.setTimeout(() => setFlashId(id), 20);
      window.setTimeout(() => setFlashId((cur) => (cur === id ? null : cur)), 1600);
    },
    [showToast]
  );

  // In-chat search across loaded messages
  const cleanSearch = searchQuery.trim().toLowerCase();
  const searchMatches = useMemo(() => {
    if (!cleanSearch) return [];
    return messages
      .filter(
        (m) =>
          m.text.toLowerCase().includes(cleanSearch) ||
          (m.file_name?.toLowerCase().includes(cleanSearch) ?? false) ||
          m.sender_name.toLowerCase().includes(cleanSearch)
      )
      .map((m) => m.id)
      .reverse();
  }, [messages, cleanSearch]);

  useEffect(() => {
    setMatchPos(0);
    if (searchMatches.length > 0) jumpToMessage(searchMatches[0]);
  }, [searchMatches, jumpToMessage]);

  const stepMatch = (delta: number) => {
    if (searchMatches.length === 0) return;
    const next = (matchPos + delta + searchMatches.length) % searchMatches.length;
    setMatchPos(next);
    jumpToMessage(searchMatches[next]);
  };

  const activeMatchId = searchMatches[matchPos] ?? null;

  const saveEdit = async (id: string) => {
    if (await chat.saveEdit(id, editDraft)) {
      setEditingId(null);
      setEditDraft('');
    }
  };

  const forwardToChat = async (target: ChatSummary) => {
    if (!supabase || !forwardingMsg) return;
    setForwardingToId(target.id);
    const msg = forwardingMsg;
    try {
      let imagePath: string | null = null;
      let audioPath: string | null = null;
      let filePath: string | null = null;

      if (msg.image_url) {
        const res = await fetch(msg.image_url);
        const blob = await res.blob();
        const mime = blob.type || 'image/jpeg';
        imagePath = `${target.id}/${crypto.randomUUID()}.${extensionFor(mime)}`;
        const { error } = await supabase.storage.from('chat-images').upload(imagePath, blob, { contentType: mime });
        if (error) throw error;
      }
      if (msg.audio_url) {
        const res = await fetch(msg.audio_url);
        const blob = await res.blob();
        const mime = normalizeAudioMime(blob.type || 'audio/webm');
        audioPath = `${target.id}/${crypto.randomUUID()}.${extensionForAudio(mime)}`;
        const { error } = await supabase.storage.from('chat-voice').upload(audioPath, blob, { contentType: mime });
        if (error) throw error;
      }
      if (msg.file_url) {
        const res = await fetch(msg.file_url);
        const blob = await res.blob();
        const cleanName = (msg.file_name || 'attachment').replace(/[^a-zA-Z0-9._-]/g, '_');
        filePath = `${target.id}/${crypto.randomUUID()}-${cleanName}`;
        const safeContentType = attachmentContentType(
          new File([blob], cleanName, { type: msg.file_type || blob.type || '' })
        );
        const { error } = await supabase.storage
          .from('chat-files')
          .upload(filePath, blob, { contentType: safeContentType });
        if (error) throw error;
      }

      const { error: insertErr } = await supabase.from('messages').insert({
        conversation_id: target.id,
        sender_id: me.id,
        sender_name: me.username,
        text: msg.text,
        image_url: null,
        image_path: imagePath,
        audio_url: null,
        audio_path: audioPath,
        audio_duration_ms: msg.audio_duration_ms ?? null,
        file_url: null,
        file_path: filePath,
        file_name: msg.file_name ?? null,
        file_type: msg.file_type ?? null,
        file_size: msg.file_size ?? null,
        reactions: {},
        is_edited: false,
      });
      if (insertErr) throw insertErr;

      setForwardingMsg(null);
      showToast(`Forwarded to @${target.partner?.username ?? 'chat'}`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not forward message');
    } finally {
      setForwardingToId(null);
    }
  };

  const runConfirm = async () => {
    const action = confirm;
    setConfirm(null);
    if (!action) return;
    if (action.kind === 'block' && partner) {
      if (!supabase) return;
      const { error } = await supabase.rpc('block_user', { target: partner.id });
      if (error) showToast(error.message);
      else {
        showToast('Contact blocked');
        onBack();
      }
      return;
    }
    if (action.kind === 'delete_chat') {
      const err = await onRemoveChat(conversation.id);
      if (err) showToast(err);
      else showToast(`Removed chat with @${partnerName}`);
      return;
    }
    if (action.kind === 'clear_for_me') {
      if (!onSetChatPref) return;
      const err = await onSetChatPref(conversation.id, { clearedBeforeAt: new Date().toISOString() });
      if (err) showToast(err);
      else {
        leaveSelection();
        setEditingId(null);
        setReplyTo(null);
        showToast('Cleared older messages for you');
      }
      return;
    }
    if (action.kind === 'clear') {
      if (await chat.clearAll()) {
        leaveSelection();
        setEditingId(null);
        setReplyTo(null);
        showToast('Chat cleared');
      }
    } else if (action.kind === 'selected') {
      const ids = Array.from(selectedIds);
      if (await chat.deleteMessages(ids)) {
        leaveSelection();
        showToast(`Deleted ${ids.length} message${ids.length === 1 ? '' : 's'}`);
      }
    } else if (action.kind === 'single' && (await chat.deleteMessages([action.id]))) {
      if (replyTo?.id === action.id) setReplyTo(null);
      showToast('Message deleted');
    }
  };

  const handleExport = async (format: 'txt' | 'json') => {
    setMenuOpen(false);
    showToast('Preparing export…');
    const rows = await chat.exportAllMessages();
    const { content, mime, filename } = formatChatExport(rows, partnerName, format);
    triggerTextDownload(content, mime, filename);
    showToast(`Exported ${rows.length} message${rows.length === 1 ? '' : 's'}`);
  };

  const confirmProps = (() => {
    if (!confirm) return null;
    if (confirm.kind === 'clear_for_me') {
      return {
        title: 'Clear older messages for you?',
        body: `Hides older messages across your devices without deleting them for @${partnerName}.`,
        confirmLabel: 'Clear for me',
      };
    }
    if (confirm.kind === 'clear') {
      return {
        title: 'Clear entire chat?',
        body: `This permanently deletes all messages and media for both you and @${partnerName}.`,
        confirmLabel: 'Clear chat',
      };
    }
    if (confirm.kind === 'delete_chat') {
      return {
        title: `Remove chat with @${partnerName}?`,
        body: 'This removes the conversation from your chat list and deletes its messages and media for both of you.',
        confirmLabel: 'Remove chat',
      };
    }
    if (confirm.kind === 'block') {
      return {
        title: `Block @${partnerName}?`,
        body: 'They will not be notified, and neither of you will be able to contact the other.',
        confirmLabel: 'Block',
      };
    }
    if (confirm.kind === 'selected') {
      const n = selectedIds.size;
      return {
        title: `Delete ${n} message${n === 1 ? '' : 's'}?`,
        body: 'They will be deleted for both of you.',
        confirmLabel: 'Delete',
      };
    }
    return { title: 'Delete this message?', body: 'It will be deleted for both of you.', confirmLabel: 'Delete' };
  })();

  const offlineLabel =
    partner?.status_text ||
    (partner?.show_online_status === false ? 'Offline' : formatLastSeen(partner?.last_seen_at)) ||
    'Offline';
  const status = chat.partnerTyping
    ? { text: 'typing…', color: 'text-accent-fg font-medium' }
    : effectiveOnline
      ? {
          text: partner?.status_text ? `Online · ${partner.status_text}` : 'Online',
          color: 'text-emerald-600 dark:text-emerald-400 font-medium',
        }
      : {
          text: offlineLabel,
          color: 'text-muted',
        };

  const allSelected = messages.length > 0 && selectedIds.size === messages.length;
  const banner = !online
    ? { icon: <WifiOff className="w-3.5 h-3.5" />, text: 'You’re offline. Messages will send when you’re back.' }
    : !chat.live && !chat.loading
      ? { icon: <Loader2 className="w-3.5 h-3.5 animate-spin" />, text: 'Reconnecting…' }
      : null;

  const shell = (
    <div
      className={
        embedded
          ? 'h-full w-full flex flex-col bg-surface overflow-hidden relative'
          : 'app-surface w-full sm:max-w-4xl h-full sm:h-[90dvh] sm:max-h-[900px] sm:border border-line-strong sm:rounded-[1.75rem] flex flex-col overflow-hidden relative'
      }
    >
      <header className="px-3 sm:px-5 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] bg-surface/95 backdrop-blur-xl border-b border-line flex items-center justify-between gap-2 z-20">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to chats"
            className={`${embedded ? 'lg:hidden' : ''} p-2.5 rounded-xl bg-elevated hover:bg-elevated-hover border border-line text-secondary hover:text-ink shrink-0 transition`}
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => partner && setShowProfile(true)}
            disabled={!partner}
            aria-label={`View @${partnerName}'s profile`}
            className="flex min-w-0 items-center gap-2.5 rounded-xl px-1.5 py-1 text-left transition hover:bg-elevated disabled:cursor-default"
          >
            <Avatar name={partnerName} url={partner?.avatar_url} online={effectiveOnline} />
            <div className="min-w-0">
              <h1 className="text-base font-bold tracking-tight text-ink truncate">{partnerDisplay}</h1>
              <p className={`text-xs truncate ${status.color}`} aria-live="polite">
                {status.text}
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setSearchOpen((v) => !v);
            }}
            aria-label="Search messages"
            title="Search messages (Ctrl+F)"
            className={`p-2.5 rounded-xl border transition ${
              searchOpen
                ? 'bg-accent-600 border-accent-600 text-white'
                : 'bg-elevated hover:bg-elevated-hover border-line text-secondary hover:text-ink'
            }`}
          >
            <Search className="w-4 h-4" />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Chat options"
              aria-expanded={menuOpen}
              className="p-2.5 rounded-xl bg-elevated hover:bg-elevated-hover border border-line text-secondary hover:text-ink transition"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
            {menuOpen && (
              <div className="absolute right-0 top-12 z-30 w-56 rounded-2xl border border-line-strong bg-surface p-1.5 shadow-2xl animate-pop">
                {partner && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setShowProfile(true);
                    }}
                    className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-ink hover:bg-elevated text-left"
                  >
                    <User className="w-4 h-4 text-muted" />
                    View profile & media
                  </button>
                )}
                <button
                  type="button"
                  disabled={messages.length === 0}
                  onClick={() => {
                    closePopovers();
                    setSelectionMode((s) => !s);
                  }}
                  className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-ink hover:bg-elevated disabled:opacity-40 text-left"
                >
                  <CheckSquare className="w-4 h-4 text-muted" />
                  {selectionMode ? 'Done selecting' : 'Select messages'}
                </button>
                {onSetChatPref && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void onSetChatPref(conversation.id, { muted: !muted });
                    }}
                    className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-ink hover:bg-elevated text-left"
                  >
                    {muted ? <Bell className="w-4 h-4 text-muted" /> : <BellOff className="w-4 h-4 text-muted" />}
                    {muted ? 'Unmute alerts' : 'Mute alerts'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={messages.length === 0}
                  onClick={() => void handleExport('txt')}
                  className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-ink hover:bg-elevated disabled:opacity-40 text-left"
                >
                  <Download className="w-4 h-4 text-muted" />
                  Export chat (.txt)
                </button>
                <button
                  type="button"
                  disabled={messages.length === 0}
                  onClick={() => void handleExport('json')}
                  className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-ink hover:bg-elevated disabled:opacity-40 text-left"
                >
                  <Download className="w-4 h-4 text-muted" />
                  Export chat (.json)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenSettings();
                  }}
                  className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-ink hover:bg-elevated text-left"
                >
                  <SettingsIcon className="w-4 h-4 text-muted" />
                  Settings & theme
                </button>
                <div className="my-1 border-t border-line" />
                {onSetChatPref && (
                  <button
                    type="button"
                    disabled={messages.length === 0}
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirm({ kind: 'clear_for_me' });
                    }}
                    className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-secondary hover:bg-elevated disabled:opacity-40 text-left"
                  >
                    <EyeOff className="w-4 h-4 text-muted" />
                    Clear for me
                  </button>
                )}
                <button
                  type="button"
                  disabled={messages.length === 0}
                  onClick={() => {
                    setMenuOpen(false);
                    setConfirm({ kind: 'clear' });
                  }}
                  className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-secondary hover:bg-elevated disabled:opacity-40 text-left"
                >
                  <Eraser className="w-4 h-4 text-muted" />
                  Clear for both
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setConfirm({ kind: 'delete_chat' });
                  }}
                  className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-left"
                >
                  <Trash2 className="w-4 h-4" />
                  Remove chat
                </button>
                {partner && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirm({ kind: 'block' });
                    }}
                    className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-left"
                  >
                    <ShieldBan className="w-4 h-4" />
                    Block @{partnerName}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {searchOpen && (
        <ChatSearchBar
          loadedMatches={searchMatches}
          matchPos={matchPos}
          query={searchQuery}
          onQueryChange={setSearchQuery}
          onStepMatch={stepMatch}
          onSearchHistory={chat.searchHistory}
          onJumpToMessage={jumpToMessage}
          onClose={() => {
            setSearchOpen(false);
            setSearchQuery('');
          }}
        />
      )}

      {chat.pinnedMessage && (
        <div className="px-3 sm:px-5 py-2 bg-accent-soft/75 border-b border-line flex items-center gap-2.5 text-xs">
          <Pin className="w-3.5 h-3.5 text-accent-fg shrink-0" />
          <button
            type="button"
            onClick={() => jumpToMessage(chat.pinnedMessage!.id)}
            className="min-w-0 flex-1 text-left"
          >
            <span className="font-semibold text-accent-fg mr-1.5">Pinned</span>
            <span className="text-ink truncate">{previewOf(chat.pinnedMessage) || 'Message'}</span>
          </button>
          <button
            type="button"
            onClick={() => void chat.pinMessage(null)}
            aria-label="Unpin message"
            className="p-1 rounded-lg text-muted hover:text-ink hover:bg-surface/60"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {banner && (
        <div className="px-4 py-1.5 bg-amber-50 dark:bg-amber-950/60 border-b border-amber-300 dark:border-amber-900/60 text-xs font-medium text-amber-900 dark:text-amber-200 flex items-center gap-2">
          {banner.icon}
          {banner.text}
        </div>
      )}

      {chat.error && (
        <div
          role="alert"
          className="px-4 py-2 bg-rose-50 dark:bg-rose-950/80 border-b border-rose-300 dark:border-rose-800 text-xs font-medium text-rose-800 dark:text-rose-200 flex items-center justify-between gap-3"
        >
          <span className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="break-words">{chat.error}</span>
          </span>
          <button type="button" onClick={chat.clearError} aria-label="Dismiss">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {selectionMode && (
        <div className="px-4 py-2.5 bg-accent-soft border-b border-line flex items-center justify-between text-xs">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSelectedIds(allSelected ? new Set() : new Set(messages.map((m) => m.id)))}
              className="inline-flex items-center gap-1.5 font-semibold text-accent-fg"
            >
              {allSelected ? (
                <CheckSquare className="w-4 h-4" />
              ) : (
                <Square className="w-4 h-4" />
              )}
              Select loaded
            </button>
            <span className="font-medium text-secondary">{selectedIds.size} selected</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={leaveSelection}
              className="px-2.5 py-1.5 rounded-lg bg-surface border border-line text-secondary font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={() => setConfirm({ kind: 'selected' })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white font-semibold"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          </div>
        </div>
      )}

      <div className="relative flex-1 min-h-0">
        <main
          ref={listRef}
          onClick={closePopovers}
          onScroll={handleScroll}
          className="chat-canvas soft-scroll absolute inset-0 overflow-y-auto px-3 sm:px-6 pt-8 pb-5"
        >
          {chat.loading ? (
            <p className="text-center text-xs font-medium text-muted py-10">Loading messages…</p>
          ) : messages.length === 0 ? (
            <div className="text-center py-20 px-6">
              <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-3xl bg-accent-soft text-3xl">👋</div>
              <p className="text-sm font-semibold text-ink">Start the conversation</p>
              <p className="text-xs text-muted mt-1">Send a message, voice note, photo, or sticker to @{partnerName}.</p>
            </div>
          ) : (
            <>
              {chat.hasMore && (
                <div className="flex justify-center pb-2">
                  <button
                    type="button"
                    onClick={requestOlder}
                    disabled={chat.loadingOlder}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-surface border border-line-strong text-xs font-medium text-secondary hover:bg-elevated disabled:opacity-60 shadow-sm"
                  >
                    {chat.loadingOlder && <Loader2 className="w-3 h-3 animate-spin" />}
                    {chat.loadingOlder ? 'Loading…' : 'Load earlier messages'}
                  </button>
                </div>
              )}
              {messages.map((msg, i) => {
                const prev = messages[i - 1];
                const next = messages[i + 1];
                const newDay = !prev || !isSameDay(prev.created_at, msg.created_at);
                const joinsPrev =
                  !!prev &&
                  !newDay &&
                  prev.sender_id === msg.sender_id &&
                  timestampOf(msg) - timestampOf(prev) < GROUP_GAP_MS;
                const joinsNext =
                  !!next &&
                  isSameDay(next.created_at, msg.created_at) &&
                  next.sender_id === msg.sender_id &&
                  timestampOf(next) - timestampOf(msg) < GROUP_GAP_MS;
                const isPinned = chat.pinnedMessage?.id === msg.id;
                return (
                  <Fragment key={msg.id}>
                    {newDay && (
                      <div className="flex justify-center my-4">
                        <span className="px-3 py-1 rounded-full bg-surface border border-line text-[11px] font-semibold text-muted shadow-sm">
                          {dayLabel(msg.created_at)}
                        </span>
                      </div>
                    )}
                    <MessageBubble
                      msg={msg}
                      isOwn={msg.sender_id === me.id}
                      myUsername={me.username}
                      joinsPrev={joinsPrev}
                      joinsNext={joinsNext}
                      selectionMode={selectionMode}
                      selected={selectedIds.has(msg.id)}
                      editing={editingId === msg.id}
                      editDraft={editDraft}
                      actionsOpen={actionsId === msg.id}
                      pickerOpen={pickerId === msg.id}
                      flash={flashId === msg.id}
                      pinned={isPinned}
                      searchMatch={activeMatchId === msg.id}
                      onTap={(id) => {
                        setPickerId(null);
                        setActionsId((cur) => (cur === id ? null : id));
                      }}
                      onToggleSelect={toggleSelect}
                      onReact={(id, emoji) => {
                        closePopovers();
                        void chat.toggleReaction(id, emoji);
                      }}
                      onTogglePicker={(id) => setPickerId((cur) => (cur === id ? null : id))}
                      onReply={(m) => {
                        closePopovers();
                        setReplyTo(m);
                      }}
                      onForward={
                        chats.length > 0
                          ? (m) => {
                              closePopovers();
                              setForwardingMsg(m);
                            }
                          : undefined
                      }
                      onPin={(id) => {
                        closePopovers();
                        void chat.pinMessage(isPinned ? null : id);
                      }}
                      onCopy={(text) => {
                        closePopovers();
                        copyText(text);
                      }}
                      onStartEdit={(m) => {
                        closePopovers();
                        setEditingId(m.id);
                        setEditDraft(m.text);
                      }}
                      onEditChange={setEditDraft}
                      onEditSave={(id) => void saveEdit(id)}
                      onEditCancel={() => setEditingId(null)}
                      onDelete={(id) => {
                        closePopovers();
                        setConfirm({ kind: 'single', id });
                      }}
                      onOpenImage={(m) => void openImage(m)}
                      onJumpToReply={jumpToMessage}
                      onImageLoad={() => nearBottomRef.current && scrollToBottom(false)}
                      onRetry={chat.retry}
                      onDiscard={chat.discardFailed}
                      onRefreshMedia={chat.refreshMediaUrl}
                    />
                  </Fragment>
                );
              })}
              {chat.partnerTyping && (
                <div className="mt-3 flex items-center gap-2" aria-hidden="true">
                  <div className="px-3.5 py-3 rounded-2xl rounded-bl-md bg-surface border border-line-strong flex gap-1 shadow-sm">
                    {[0, 150, 300].map((delay) => (
                      <span
                        key={delay}
                        className="w-1.5 h-1.5 rounded-full bg-muted animate-bounce"
                        style={{ animationDelay: `${delay}ms` }}
                      />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </main>

        {!atBottom && messages.length > 0 && (
          <button
            type="button"
            onClick={() => {
              scrollToBottom(true);
              setUnseen(0);
            }}
            aria-label={unseen ? `${unseen} new messages, jump to latest` : 'Jump to latest'}
            className="absolute bottom-3 right-4 z-10 inline-flex items-center gap-1.5 h-10 px-3.5 rounded-full bg-surface border border-line-strong shadow-lg text-xs font-semibold text-ink hover:bg-elevated animate-pop"
          >
            {unseen > 0 && (
              <span className="min-w-5 h-5 px-1 rounded-full bg-accent-600 text-white text-[11px] inline-flex items-center justify-center">
                {unseen}
              </span>
            )}
            <ChevronDown className="w-4 h-4" />
          </button>
        )}
      </div>

      <Composer
        conversationId={conversation.id}
        placeholder={`Message @${partnerName}…`}
        replyTo={replyTo}
        onCancelReply={() => setReplyTo(null)}
        onSend={(m) => {
          void chat.send(m);
          nearBottomRef.current = true;
        }}
        onTyping={chat.sendTyping}
        onError={(message) => showToast(message)}
      />

      {confirm && confirmProps && (
        <ConfirmModal {...confirmProps} onConfirm={() => void runConfirm()} onCancel={() => setConfirm(null)} />
      )}

      {forwardingMsg && (
        <Suspense fallback={null}>
          <ForwardModal
            chats={chats}
            forwardingToId={forwardingToId}
            onSelect={(c) => void forwardToChat(c)}
            onClose={() => setForwardingMsg(null)}
          />
        </Suspense>
      )}

      {lightbox && (
        <Suspense fallback={null}>
          <Lightbox
            url={lightbox.url}
            note={lightbox.viewOnce ? 'View-once photo. It disappears for good when you close it.' : undefined}
            onClose={closeLightbox}
          />
        </Suspense>
      )}

      {showProfile && partner && (
        <Suspense fallback={null}>
          <ProfileSheet
            profile={partner}
            online={effectiveOnline}
            messages={messages}
            onClose={() => setShowProfile(false)}
            onSearch={() => setSearchOpen(true)}
            onClearChat={messages.length > 0 ? () => setConfirm({ kind: 'clear' }) : undefined}
            onDeleteChat={() => setConfirm({ kind: 'delete_chat' })}
            onBlock={() => setConfirm({ kind: 'block' })}
            onOpenMedia={(m) => void openImage(m)}
            onLoadMediaHistory={chat.loadMediaHistory}
            showToast={showToast}
          />
        </Suspense>
      )}
    </div>
  );

  if (embedded) return shell;

  return (
    <div className="h-[100dvh] bg-backdrop text-ink flex items-center justify-center sm:p-6 lg:p-8">
      {shell}
    </div>
  );
}
