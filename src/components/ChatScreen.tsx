import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  CheckSquare,
  Eraser,
  Loader2,
  Settings as SettingsIcon,
  ShieldBan,
  Square,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import Avatar from './Avatar';
import Composer from './Composer';
import ConfirmModal from './ConfirmModal';
import Lightbox from './Lightbox';
import MessageBubble from './MessageBubble';
import ProfileSheet from './ProfileSheet';
import { useConversation } from '../hooks/useConversation';
import { useOnline } from '../hooks/useOnline';
import { GROUP_GAP_MS, dayLabel, isSameDay, timestampOf } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Conversation, Message, Profile } from '../types/chat';

interface Props {
  me: Profile;
  conversation: Conversation;
  onBack: () => void;
  onOpenSettings: () => void;
  showToast: (message: string) => void;
}

type Confirm = { kind: 'clear' } | { kind: 'selected' } | { kind: 'single'; id: string } | { kind: 'block' } | null;
interface LightboxState {
  url: string;
  viewOnce: boolean;
  message?: Message;
}

export default function ChatScreen({ me, conversation, onBack, onOpenSettings, showToast }: Props) {
  const chat = useConversation(conversation, me);
  const { messages } = chat;
  const online = useOnline();
  const partner = conversation.partner;
  const partnerName = partner?.username ?? 'Chat';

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
  const [flashId, setFlashId] = useState<string | null>(null);
  const [unseen, setUnseen] = useState(0);
  const [atBottom, setAtBottom] = useState(true);

  const listRef = useRef<HTMLElement | null>(null);
  const nearBottomRef = useRef(true);
  const prevIdsRef = useRef<{ first: string | null; last: string | null }>({ first: null, last: null });
  const anchorRef = useRef<{ height: number; top: number } | null>(null);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  // Keep the right part of the list in view as messages arrive, are loaded, or are removed
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const first = messages[0]?.id ?? null;
    const last = messages[messages.length - 1]?.id ?? null;
    const prev = prevIdsRef.current;

    if (prev.last === null && last !== null) {
      el.scrollTop = el.scrollHeight; // first load: start at the newest message
    } else if (anchorRef.current && first !== prev.first) {
      el.scrollTop = anchorRef.current.top + (el.scrollHeight - anchorRef.current.height);
      anchorRef.current = null; // older messages were added above: keep the view where it was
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

  // If nothing was added (error / end reached), don't leave a stale anchor behind
  useEffect(() => {
    if (!chat.loadingOlder) anchorRef.current = null;
  }, [chat.loadingOlder]);

  const closePopovers = () => {
    setActionsId(null);
    setPickerId(null);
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
    if (!msg.image_url) return;
    closePopovers();
    if (msg.is_view_once && msg.sender_id !== me.id) {
      if (!msg.viewed_at) {
        const url = await chat.openViewOnce(msg);
        if (url) setLightbox({ url, viewOnce: true, message: msg });
        return;
      }
      setLightbox({ url: msg.image_url, viewOnce: true, message: msg });
      return;
    }
    setLightbox({ url: msg.image_url, viewOnce: false });
  };

  const closeLightbox = () => {
    setLightbox((current) => {
      if (current?.viewOnce) URL.revokeObjectURL(current.url);
      if (current?.viewOnce && current.message) void chat.finishViewOnce(current.message);
      return null;
    });
  };

  const jumpToReply = (id: string) => {
    const el = document.getElementById(`msg-${id}`);
    if (!el) {
      showToast('That message is further back. Scroll up to load it.');
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setFlashId(null);
    window.setTimeout(() => setFlashId(id), 20);
    window.setTimeout(() => setFlashId((cur) => (cur === id ? null : cur)), 1600);
  };

  const saveEdit = async (id: string) => {
    if (await chat.saveEdit(id, editDraft)) {
      setEditingId(null);
      setEditDraft('');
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
      else { showToast('Contact blocked'); onBack(); }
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
    } else if (action.kind === 'single' && await chat.deleteMessages([action.id])) {
      if (replyTo?.id === action.id) setReplyTo(null);
      showToast('Message deleted');
    }
  };

  const confirmProps = (() => {
    if (!confirm) return null;
    if (confirm.kind === 'clear') {
      return {
        title: 'Clear entire chat?',
        body: `This permanently deletes all messages and photos for both you and @${partnerName}.`,
        confirmLabel: 'Clear chat',
      };
    }
    if (confirm.kind === 'block') return { title: `Block @${partnerName}?`, body: 'They will not be notified, and neither of you will be able to contact the other.', confirmLabel: 'Block' };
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

  const status = chat.partnerTyping
    ? { text: 'typing…', color: 'text-accent-300' }
    : chat.partnerOnline
      ? { text: 'Online', color: 'text-emerald-400' }
      : { text: 'Offline', color: 'text-slate-500' };

  const allSelected = messages.length > 0 && selectedIds.size === messages.length;
  const banner = !online
    ? { icon: <WifiOff className="w-3.5 h-3.5" />, text: 'You’re offline. Messages will send when you’re back.' }
    : !chat.live && !chat.loading
      ? { icon: <Loader2 className="w-3.5 h-3.5 animate-spin" />, text: 'Reconnecting…' }
      : null;

  return (
    <div className="h-[100dvh] text-slate-100 flex items-center justify-center sm:p-6 lg:p-8">
      <div className="app-surface w-full sm:max-w-4xl h-full sm:h-[90dvh] sm:max-h-[900px] sm:border border-slate-700/60 sm:rounded-[1.75rem] flex flex-col overflow-hidden relative">
        <header className="px-3 sm:px-5 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] bg-slate-900/90 backdrop-blur-xl border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to chats"
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 shrink-0 transition"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => partner && setShowProfile(true)}
              disabled={!partner}
              aria-label={`View @${partnerName}'s profile`}
              className="-ml-1 flex min-w-0 items-center gap-2.5 rounded-xl px-1 py-1 text-left transition hover:bg-slate-800/80 disabled:cursor-default"
            >
              <Avatar name={partnerName} url={partner?.avatar_url} online={chat.partnerOnline} />
              <div className="min-w-0">
                <h1 className="text-base font-semibold tracking-tight truncate">@{partnerName}</h1>
                <p className={`text-xs ${status.color}`} aria-live="polite">
                  {status.text}
                </p>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setConfirm({ kind: 'block' })}
              aria-label={`Block @${partnerName}`}
              title={`Block @${partnerName}`}
              className="inline-flex p-2.5 rounded-xl bg-slate-800 hover:bg-rose-950/70 border border-slate-700 text-slate-400 hover:text-rose-300 transition"
            >
              <ShieldBan className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => (selectionMode ? leaveSelection() : (closePopovers(), setSelectionMode(true)))}
              disabled={messages.length === 0}
              aria-label={selectionMode ? 'Done selecting' : 'Select messages'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-2.5 rounded-xl text-xs font-semibold border transition ${
                selectionMode
                  ? 'bg-accent-600 border-accent-500 text-white'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200 disabled:opacity-40'
              }`}
            >
              <CheckSquare className="w-4 h-4" />
              <span className="hidden sm:inline">{selectionMode ? 'Done' : 'Select'}</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirm({ kind: 'clear' })}
              disabled={messages.length === 0}
              aria-label="Clear chat"
              className="inline-flex items-center gap-1.5 px-2.5 py-2.5 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-rose-950/70 border border-slate-700 text-slate-300 disabled:opacity-40 transition"
            >
              <Eraser className="w-4 h-4" />
              <span className="hidden sm:inline">Clear</span>
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Settings"
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 transition"
            >
              <SettingsIcon className="w-4 h-4" />
            </button>
          </div>
        </header>

        {banner && (
          <div className="px-4 py-1.5 bg-amber-950/60 border-b border-amber-900/60 text-xs text-amber-200 flex items-center gap-2">
            {banner.icon}
            {banner.text}
          </div>
        )}

        {chat.error && (
          <div role="alert" className="px-4 py-2 bg-rose-950/80 border-b border-rose-800 text-xs text-rose-200 flex items-center justify-between gap-3">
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
          <div className="px-4 py-2.5 bg-accent-950/60 border-b border-accent-800/60 flex items-center justify-between text-xs">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(allSelected ? new Set() : new Set(messages.map((m) => m.id)))
                }
                className="inline-flex items-center gap-1.5 font-medium text-accent-200"
              >
                {allSelected ? <CheckSquare className="w-4 h-4 text-accent-400" /> : <Square className="w-4 h-4 text-accent-400" />}
                Select loaded
              </button>
              <span className="text-slate-300">{selectedIds.size} selected</span>
            </div>
            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={() => setConfirm({ kind: 'selected' })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white font-medium"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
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
              <p className="text-center text-xs text-slate-400 py-10">Loading messages…</p>
            ) : messages.length === 0 ? (
              <div className="text-center py-20 px-6">
                <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-3xl bg-accent-500/10 text-3xl">👋</div>
                <p className="text-sm font-semibold text-slate-200">Start the conversation</p>
                <p className="text-xs text-slate-500 mt-1">Send a message to @{partnerName}.</p>
              </div>
            ) : (
              <>
                {chat.hasMore && (
                  <div className="flex justify-center pb-2">
                    <button
                      type="button"
                      onClick={requestOlder}
                      disabled={chat.loadingOlder}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-800 border border-slate-700 text-xs text-slate-300 hover:bg-slate-700 disabled:opacity-60"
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
                  return (
                    <Fragment key={msg.id}>
                      {newDay && (
                        <div className="flex justify-center my-4">
                          <span className="px-3 py-1 rounded-full bg-slate-800/80 text-[11px] font-medium text-slate-400">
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
                        onJumpToReply={jumpToReply}
                        onImageLoad={() => nearBottomRef.current && scrollToBottom(false)}
                        onRetry={chat.retry}
                        onDiscard={chat.discardFailed}
                      />
                    </Fragment>
                  );
                })}
                {chat.partnerTyping && (
                  <div className="mt-3 flex items-center gap-2" aria-hidden="true">
                    <div className="px-3.5 py-3 rounded-2xl rounded-bl-md bg-slate-800 border border-slate-700 flex gap-1">
                      {[0, 150, 300].map((delay) => (
                        <span
                          key={delay}
                          className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce"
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
              className="absolute bottom-3 right-4 z-10 inline-flex items-center gap-1.5 h-10 px-3 rounded-full bg-slate-800 border border-slate-600 shadow-lg text-xs font-medium text-slate-100 hover:bg-slate-700 animate-pop"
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

        {lightbox && (
          <Lightbox
            url={lightbox.url}
            note={lightbox.viewOnce ? 'View-once photo. It disappears for good when you close it.' : undefined}
            onClose={closeLightbox}
          />
        )}

        {showProfile && partner && (
          <ProfileSheet profile={partner} online={chat.partnerOnline} onClose={() => setShowProfile(false)} />
        )}
      </div>
    </div>
  );
}
