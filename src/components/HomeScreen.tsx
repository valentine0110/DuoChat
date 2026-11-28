import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  BellOff,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Hash,
  Loader2,
  MoreVertical,
  Pin,
  Plus,
  Search,
  Settings as SettingsIcon,
  Trash2,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import Avatar from './Avatar';
import ConfirmModal from './ConfirmModal';
import { loadDraft } from '../lib/drafts';
import { listTime, previewOf } from '../lib/format';
import { escapeLike, sanitizeForOrFilter } from '../lib/query';
import { supabase } from '../lib/supabase';
import type { ChatPrefPatch, InviteResult } from '../hooks/useChatList';
import type { ChatSummary, PendingChat, Profile } from '../types/chat';

const ProfileSheet = lazy(() => import('./ProfileSheet'));

interface Props {
  me: Profile;
  chats: ChatSummary[];
  pending: PendingChat[];
  loaded: boolean;
  activeChatId?: string | null;
  onlineUsers?: Set<string>;
  embedded?: boolean;
  onOpen: (chat: ChatSummary) => void;
  onStartWith: (profile: Profile) => void;
  onInvite: (username: string) => Promise<InviteResult>;
  onCancelInvite: (id: string) => Promise<string | null>;
  onRemoveChat: (conversationId: string) => Promise<string | null>;
  onSetChatPref?: (conversationId: string, patch: ChatPrefPatch) => Promise<string | null>;
  onOpenMyProfile: () => void;
  onOpenSettings: () => void;
  showToast: (message: string) => void;
}

export default function HomeScreen(p: Props) {
  const { me, chats, pending, embedded = false } = p;
  const [adding, setAdding] = useState(false);
  const [chatFilter, setChatFilter] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Profile[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);

  const [menuChatId, setMenuChatId] = useState<string | null>(null);
  const [removingChat, setRemovingChat] = useState<ChatSummary | null>(null);
  const [inspectProfile, setInspectProfile] = useState<{ profile: Profile; chat?: ChatSummary } | null>(null);
  const listAreaRef = useRef<HTMLDivElement | null>(null);
  const filterRef = useRef<HTMLInputElement | null>(null);

  const showAdd = adding || (p.loaded && chats.length === 0);
  const cleanQuery = query.trim().replace(/^@/, '');
  const cleanFilter = chatFilter.trim().toLowerCase();
  const visibleChats = cleanFilter
    ? chats.filter((c) => {
        const u = c.partner?.username.toLowerCase() ?? '';
        const d = c.partner?.display_name?.toLowerCase() ?? '';
        const l = c.last?.text.toLowerCase() ?? '';
        return u.includes(cleanFilter) || d.includes(cleanFilter) || l.includes(cleanFilter);
      })
    : chats;
  const activeChats = visibleChats.filter((c) => !c.archived);
  const archivedChats = visibleChats.filter((c) => c.archived);

  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && chats.length >= 4) {
        e.preventDefault();
        filterRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [chats.length]);

  useEffect(() => {
    if (!menuChatId) return;
    const onDown = (e: PointerEvent) => {
      if (listAreaRef.current && !listAreaRef.current.contains(e.target as Node)) {
        setMenuChatId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuChatId(null);
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuChatId]);

  const copyCode = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!navigator.clipboard) {
      p.showToast('Copy is not available in this browser');
      return;
    }
    navigator.clipboard.writeText(me.friend_code).then(
      () => {
        setCodeCopied(true);
        window.setTimeout(() => setCodeCopied(false), 1800);
      },
      () => p.showToast('Could not copy')
    );
  };

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    const q = sanitizeForOrFilter(query.replace(/^@/, ''));
    if (!q) {
      setResults([]);
      return;
    }
    setSearching(true);
    setError(null);
    setSearched(true);
    setResults([]);
    const { data, error: searchErr } = await supabase
      .from('profiles')
      .select('*')
      .or(`username.ilike.%${escapeLike(q)}%,display_name.ilike.%${escapeLike(q)}%,friend_code.eq.${q.toUpperCase()}`)
      .neq('id', me.id)
      .limit(10);
    if (searchErr) setError(searchErr.message);
    else setResults((data as Profile[]) || []);
    setSearching(false);
  };

  const invite = async () => {
    setSearching(true);
    setError(null);
    const result = await p.onInvite(query);
    setSearching(false);
    if (result.error) setError(result.error);
    else if (result.profile) p.onStartWith(result.profile);
    else if (result.message) {
      p.showToast(result.message);
      setQuery('');
      setResults([]);
      setSearched(false);
    }
  };

  const confirmRemoveChat = async () => {
    const target = removingChat;
    setRemovingChat(null);
    if (!target) return;
    const err = await p.onRemoveChat(target.id);
    if (err) p.showToast(err);
    else p.showToast(`Removed chat with @${target.partner?.username ?? 'contact'}`);
  };

  const renderChatRow = (c: ChatSummary) => {
    const partner = c.partner;
    const username = partner?.username ?? 'Unknown';
    const display = partner?.display_name?.trim() || `@${username}`;
    const last = c.last;
    const draft = loadDraft(c.id).trim();
    const isSelected = embedded && p.activeChatId === c.id;
    const menuOpen = menuChatId === c.id;
    const partnerOnline = Boolean(partner && p.onlineUsers?.has(partner.id) && partner.show_online_status !== false);

    return (
      <li key={c.id} className="relative">
        <div
          className={`group flex items-center gap-1 rounded-2xl border transition-all duration-150 ${
            isSelected
              ? 'bg-accent-soft border-accent-500/40 shadow-sm'
              : 'bg-elevated/60 hover:bg-elevated border-line hover:border-line-strong'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setMenuChatId(null);
              p.onOpen(c);
            }}
            className="flex-1 min-w-0 flex items-center gap-3 p-3.5 text-left"
          >
            <Avatar name={username} url={partner?.avatar_url} size="lg" online={partnerOnline} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {c.pinnedAt && <Pin className="w-3 h-3 text-accent-fg shrink-0" aria-label="Pinned" />}
                  <p className="text-sm font-semibold tracking-tight text-ink truncate">{display}</p>
                  {c.muted && <BellOff className="w-3 h-3 text-muted shrink-0" aria-label="Muted" />}
                </div>
                {last && (
                  <span className={`text-[11px] font-medium shrink-0 ${c.unread ? 'text-accent-fg' : 'text-muted'}`}>
                    {listTime(last.created_at)}
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 mt-0.5">
                <p className={`text-xs truncate ${c.unread ? 'text-ink font-medium' : 'text-muted'}`}>
                  {draft ? (
                    <>
                      <span className="text-rose-600 dark:text-rose-400 font-medium">Draft: </span>
                      {draft}
                    </>
                  ) : last ? (
                    `${last.sender_id === me.id ? 'You: ' : ''}${previewOf(last) || 'Message'}`
                  ) : (
                    'No messages yet'
                  )}
                </p>
                {c.unread > 0 && (
                  <span
                    className="min-w-5 h-5 px-1.5 rounded-full bg-accent-600 text-white text-[11px] font-semibold inline-flex items-center justify-center shrink-0"
                    aria-label={`${c.unread} unread`}
                  >
                    {c.unread > 99 ? '99+' : c.unread}
                  </span>
                )}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMenuChatId((cur) => (cur === c.id ? null : c.id));
            }}
            aria-label={`Chat options for ${display}`}
            aria-expanded={menuOpen}
            className="mr-2 p-2 rounded-xl text-muted hover:text-ink hover:bg-surface border border-transparent hover:border-line transition shrink-0"
          >
            <MoreVertical className="w-4 h-4" />
          </button>
        </div>

        {menuOpen && (
          <div
            className="absolute right-2 top-14 z-30 w-48 rounded-xl border border-line-strong bg-surface p-1 shadow-xl animate-pop"
            onClick={(e) => e.stopPropagation()}
          >
            {partner && (
              <button
                type="button"
                onClick={() => {
                  setMenuChatId(null);
                  setInspectProfile({ profile: partner, chat: c });
                }}
                className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-ink hover:bg-elevated text-left"
              >
                <User className="w-3.5 h-3.5 text-muted" />
                View profile
              </button>
            )}
            {p.onSetChatPref && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMenuChatId(null);
                    void p.onSetChatPref?.(c.id, { pinned: !c.pinnedAt });
                  }}
                  className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-ink hover:bg-elevated text-left"
                >
                  <Pin className="w-3.5 h-3.5 text-muted" />
                  {c.pinnedAt ? 'Unpin chat' : 'Pin to top'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuChatId(null);
                    void p.onSetChatPref?.(c.id, { muted: !c.muted });
                  }}
                  className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-ink hover:bg-elevated text-left"
                >
                  <BellOff className="w-3.5 h-3.5 text-muted" />
                  {c.muted ? 'Unmute alerts' : 'Mute alerts'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuChatId(null);
                    void p.onSetChatPref?.(c.id, { archived: !c.archived });
                  }}
                  className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-ink hover:bg-elevated text-left"
                >
                  {c.archived ? (
                    <ArchiveRestore className="w-3.5 h-3.5 text-muted" />
                  ) : (
                    <Archive className="w-3.5 h-3.5 text-muted" />
                  )}
                  {c.archived ? 'Unarchive chat' : 'Archive chat'}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setMenuChatId(null);
                setRemovingChat(c);
              }}
              className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-left"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remove chat
            </button>
          </div>
        )}
      </li>
    );
  };

  const inner = (
    <div
      className={
        embedded
          ? 'h-full w-full flex flex-col bg-surface border-r border-line overflow-hidden'
          : 'app-surface w-full sm:max-w-xl min-h-[100dvh] sm:min-h-0 sm:max-h-[88dvh] sm:border border-line-strong sm:rounded-[1.75rem] overflow-hidden flex flex-col'
      }
    >
      <header className="px-5 pb-4 pt-[max(1rem,env(safe-area-inset-top))] border-b border-line bg-surface/90 backdrop-blur-xl flex items-center gap-3">
        <button
          type="button"
          onClick={p.onOpenMyProfile}
          aria-label="Open your profile"
          className="flex items-center gap-3 min-w-0 flex-1 text-left rounded-2xl -m-1.5 p-1.5 hover:bg-elevated transition"
        >
          <Avatar name={me.username} url={me.avatar_url} size="lg" />
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-bold tracking-tight text-ink truncate">
              {me.display_name || `@${me.username}`}
            </h1>
            <div className="mt-0.5 flex items-center gap-2 flex-wrap">
              {me.display_name && <span className="text-xs text-muted truncate">@{me.username}</span>}
              <span
                role="button"
                tabIndex={0}
                onClick={copyCode}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    copyCode(e as unknown as React.MouseEvent);
                  }
                }}
                aria-label="Copy your friend code"
                className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink"
              >
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-accent-soft text-accent-fg border border-accent-500/25 font-mono font-semibold">
                  <Hash className="w-3 h-3" />
                  {me.friend_code}
                </span>
                {codeCopied ? (
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                    <Check className="w-3 h-3" /> Copied
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <Copy className="w-3 h-3" /> Copy
                  </span>
                )}
              </span>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={p.onOpenSettings}
          aria-label="Settings"
          className="p-2.5 rounded-xl bg-elevated hover:bg-elevated-hover border border-line-strong text-secondary hover:text-ink shadow-sm transition shrink-0"
        >
          <SettingsIcon className="w-4 h-4" />
        </button>
      </header>

      <div ref={listAreaRef} className="soft-scroll flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
        <section className="space-y-2.5" aria-label="Chats">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-bold text-muted uppercase tracking-[0.14em]">Chats</h2>
            {!showAdd && (
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 -mr-1 rounded-lg text-xs font-semibold text-accent-fg hover:bg-accent-soft transition"
              >
                <Plus className="w-3.5 h-3.5" /> New chat
              </button>
            )}
          </div>

          {chats.length >= 4 && (
            <div className="relative">
              <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                ref={filterRef}
                type="search"
                value={chatFilter}
                onChange={(e) => setChatFilter(e.target.value)}
                placeholder="Filter chats… (Ctrl+K)"
                aria-label="Filter chats"
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-elevated border border-line text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
              />
            </div>
          )}

          {!p.loaded ? (
            <div className="flex justify-center py-8 text-muted">
              <Loader2 className="w-5 h-5 animate-spin" aria-label="Loading chats" />
            </div>
          ) : chats.length === 0 ? (
            <div className="text-center border border-dashed border-line-strong bg-elevated/50 rounded-2xl px-6 py-9">
              <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-2xl bg-accent-soft text-2xl">💬</div>
              <p className="text-sm font-semibold text-ink">No conversations yet</p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Find a friend by username or code to start a private chat.
              </p>
            </div>
          ) : visibleChats.length === 0 ? (
            <p className="text-center text-xs text-muted py-6">No chats match “{chatFilter}”.</p>
          ) : (
            <div className="space-y-3">
              {activeChats.length > 0 && <ul className="space-y-1.5">{activeChats.map(renderChatRow)}</ul>}
              {archivedChats.length > 0 && (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => setShowArchived((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-ink transition py-1"
                  >
                    {showArchived || cleanFilter ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    Archived ({archivedChats.length})
                  </button>
                  {(showArchived || cleanFilter) && (
                    <ul className="space-y-1.5">{archivedChats.map(renderChatRow)}</ul>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {pending.length > 0 && (
          <section className="space-y-2" aria-label="Waiting for friends to join">
            <h2 className="text-[11px] font-bold text-muted uppercase tracking-[0.14em]">
              Waiting for them to join
            </h2>
            <ul className="space-y-1.5">
              {pending.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/25 border border-amber-300/70 dark:border-amber-800/50"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink truncate">@{item.recipient_username}</p>
                    <p className="text-xs text-amber-800 dark:text-amber-300">Chat opens when they join</p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const err = await p.onCancelInvite(item.id);
                      p.showToast(err ?? 'Invite cancelled');
                    }}
                    className="text-xs font-semibold text-secondary hover:text-rose-600 dark:hover:text-rose-300 px-2.5 py-1.5 rounded-lg hover:bg-surface transition"
                  >
                    Cancel
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {showAdd && (
          <section className="space-y-3" aria-label="Find someone">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-bold text-muted uppercase tracking-[0.14em]">Find someone</h2>
              {adding && chats.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAdding(false);
                    setQuery('');
                    setResults([]);
                    setSearched(false);
                    setError(null);
                  }}
                  aria-label="Close search"
                  className="p-1 text-muted hover:text-ink"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="flex gap-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/70 border border-rose-300 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={search} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setSearched(false);
                    setResults([]);
                    setError(null);
                  }}
                  placeholder="Username or code, e.g. sam or A7F92C"
                  aria-label="Username or friend code"
                  className="w-full pl-9 pr-3.5 py-3 rounded-xl bg-input text-ink border border-line-strong text-base sm:text-sm placeholder:text-muted/80 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent transition"
                />
              </div>
              <button
                type="submit"
                disabled={searching || !cleanQuery}
                className="px-4 py-2.5 rounded-xl bg-accent-600 hover:bg-accent-700 disabled:opacity-50 text-white text-sm font-semibold shadow-sm transition"
              >
                {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Search'}
              </button>
            </form>

            {results.length > 0 && (
              <ul className="space-y-1.5">
                {results.map((user) => (
                  <li
                    key={user.id}
                    className="flex items-center gap-3 p-3 rounded-xl bg-elevated border border-line-strong"
                  >
                    <button
                      type="button"
                      onClick={() => setInspectProfile({ profile: user })}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left"
                    >
                      <Avatar name={user.username} url={user.avatar_url} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-ink truncate">
                          {user.display_name || `@${user.username}`}
                        </p>
                        <p className="text-xs text-muted font-mono truncate">
                          @{user.username} · {user.friend_code}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => p.onStartWith(user)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent-600 hover:bg-accent-700 text-white text-xs font-semibold shrink-0"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Message
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {searched && cleanQuery && results.length === 0 && !searching && !error && (
              <div className="p-3.5 rounded-xl bg-elevated border border-line-strong space-y-2">
                <p className="text-sm text-ink">
                  No account found for <span className="font-semibold">@{cleanQuery}</span>.
                </p>
                <p className="text-xs text-muted">
                  Save an invitation now. When they join with this username, your chat is created automatically.
                </p>
                <button
                  type="button"
                  onClick={() => void invite()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-accent-600 hover:bg-accent-700 text-white text-xs font-semibold"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Invite by username
                </button>
              </div>
            )}
          </section>
        )}
      </div>

      {removingChat && (
        <ConfirmModal
          title={`Remove chat with @${removingChat.partner?.username ?? 'contact'}?`}
          body={`This removes the conversation and permanently deletes its messages and media for both of you.`}
          confirmLabel="Remove chat"
          onConfirm={() => void confirmRemoveChat()}
          onCancel={() => setRemovingChat(null)}
        />
      )}

      {inspectProfile && (
        <Suspense fallback={null}>
          <ProfileSheet
            profile={inspectProfile.profile}
            online={
              p.onlineUsers
                ? Boolean(
                    p.onlineUsers.has(inspectProfile.profile.id) && inspectProfile.profile.show_online_status !== false
                  )
                : undefined
            }
            onClose={() => setInspectProfile(null)}
            onMessage={() => {
              const target = inspectProfile.profile;
              const chat = inspectProfile.chat;
              setInspectProfile(null);
              if (chat) p.onOpen(chat);
              else p.onStartWith(target);
            }}
            onDeleteChat={
              inspectProfile.chat
                ? () => {
                    const target = inspectProfile.chat!;
                    setInspectProfile(null);
                    setRemovingChat(target);
                  }
                : undefined
            }
            showToast={p.showToast}
          />
        </Suspense>
      )}
    </div>
  );

  if (embedded) return inner;

  return (
    <div className="min-h-[100dvh] bg-backdrop text-ink flex items-start sm:items-center justify-center sm:p-6 lg:p-8">
      {inner}
    </div>
  );
}
