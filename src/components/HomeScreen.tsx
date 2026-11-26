import { useState } from 'react';
import { AlertCircle, Check, Copy, Hash, Loader2, Plus, Search, Settings as SettingsIcon, UserPlus, X } from 'lucide-react';
import Avatar from './Avatar';
import { listTime, previewOf } from '../lib/format';
import { escapeLike, sanitizeForOrFilter } from '../lib/query';
import { supabase } from '../lib/supabase';
import type { InviteResult } from '../hooks/useChatList';
import type { ChatSummary, PendingChat, Profile } from '../types/chat';

interface Props {
  me: Profile;
  chats: ChatSummary[];
  pending: PendingChat[];
  loaded: boolean;
  onOpen: (chat: ChatSummary) => void;
  onStartWith: (profile: Profile) => void;
  onInvite: (username: string) => Promise<InviteResult>;
  onCancelInvite: (id: string) => Promise<string | null>;
  onOpenSettings: () => void;
  showToast: (message: string) => void;
}

export default function HomeScreen(p: Props) {
  const { me, chats, pending } = p;
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Profile[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);

  const showAdd = adding || (p.loaded && chats.length === 0);
  const cleanQuery = query.trim().replace(/^@/, '');

  const copyCode = () => {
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
      .or(`username.ilike.%${escapeLike(q)}%,friend_code.eq.${q.toUpperCase()}`)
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

  return (
    <div className="min-h-[100dvh] text-slate-100 flex items-start sm:items-center justify-center sm:p-4">
      <div className="app-surface w-full sm:max-w-lg min-h-[100dvh] sm:min-h-0 bg-slate-900/95 sm:border border-slate-700/60 sm:rounded-[1.75rem] overflow-hidden">
        <header className="px-5 pb-4 pt-[max(1rem,env(safe-area-inset-top))] border-b border-slate-800/80 bg-slate-900/70 flex items-center gap-3">
          <Avatar name={me.username} url={me.avatar_url} size="lg" />
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-bold tracking-tight truncate">@{me.username}</h1>
            <button
              type="button"
              onClick={copyCode}
              className="mt-0.5 inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200"
              aria-label="Copy your friend code"
            >
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-accent-950 text-accent-300 border border-accent-800/70 font-mono">
                <Hash className="w-3 h-3" />
                {me.friend_code}
              </span>
              {codeCopied ? (
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <Check className="w-3 h-3" /> Copied
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <Copy className="w-3 h-3" /> Copy code
                </span>
              )}
            </button>
          </div>
          <button
            type="button"
            onClick={p.onOpenSettings}
            aria-label="Settings"
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 shadow-sm transition"
          >
            <SettingsIcon className="w-4 h-4" />
          </button>
        </header>

        <div className="p-5 sm:p-6 space-y-7">
          <section className="space-y-2" aria-label="Chats">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-medium text-slate-400 uppercase tracking-wider">Chats</h2>
              {!showAdd && (
                <button
                  type="button"
                  onClick={() => setAdding(true)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent-300 hover:text-accent-200"
                >
                  <Plus className="w-3.5 h-3.5" /> New chat
                </button>
              )}
            </div>

            {!p.loaded ? (
              <div className="flex justify-center py-8 text-slate-500">
                <Loader2 className="w-5 h-5 animate-spin" aria-label="Loading chats" />
              </div>
            ) : chats.length === 0 ? (
              <p className="text-xs text-slate-500 py-5 text-center border border-dashed border-slate-800 rounded-xl px-4">
                No chats yet. Find your friend by username or code below, or save an invitation for a username that
                hasn’t joined yet.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {chats.map((c) => {
                  const name = c.partner?.username ?? 'Unknown';
                  const last = c.last;
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => p.onOpen(c)}
                        className="w-full flex items-center gap-3 p-3.5 rounded-2xl bg-slate-800/45 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-left transition-all hover:-translate-y-px"
                      >
                      <Avatar name={name} url={c.partner?.avatar_url} size="lg" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="text-sm font-medium truncate">@{name}</p>
                            {last && (
                              <span className={`text-[11px] shrink-0 ${c.unread ? 'text-accent-300' : 'text-slate-500'}`}>
                                {listTime(last.created_at)}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-0.5">
                            <p className={`text-xs truncate ${c.unread ? 'text-slate-200' : 'text-slate-400'}`}>
                              {last
                                ? `${last.sender_id === me.id ? 'You: ' : ''}${previewOf(last) || 'Message'}`
                                : 'No messages yet'}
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
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {pending.length > 0 && (
            <section className="space-y-2" aria-label="Waiting for friends to join">
              <h2 className="text-xs font-medium text-slate-400 uppercase tracking-wider">Waiting for them to join</h2>
              <ul className="space-y-1.5">
                {pending.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-amber-950/20 border border-amber-900/50"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">@{item.recipient_username}</p>
                      <p className="text-xs text-amber-300/80">Chat opens when they join</p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const err = await p.onCancelInvite(item.id);
                        p.showToast(err ?? 'Invite cancelled');
                      }}
                      className="text-xs text-slate-400 hover:text-rose-300 px-2 py-1"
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
                <h2 className="text-xs font-medium text-slate-400 uppercase tracking-wider">Find someone</h2>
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
                    className="p-1 text-slate-400 hover:text-slate-200"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {error && (
                <div role="alert" className="flex gap-2 p-2.5 rounded-lg bg-rose-950/70 border border-rose-800 text-xs text-rose-200">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={search} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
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
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-accent-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searching || !cleanQuery}
                  className="px-4 py-2.5 rounded-xl bg-accent-600 hover:bg-accent-500 disabled:opacity-50 text-white text-sm font-medium"
                >
                  {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Search'}
                </button>
              </form>

              {results.length > 0 && (
                <ul className="space-y-1.5">
                  {results.map((user) => (
                    <li
                      key={user.id}
                      className="flex items-center gap-3 p-3 rounded-xl bg-slate-800/70 border border-slate-700/70"
                    >
                      <Avatar name={user.username} url={user.avatar_url} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">@{user.username}</p>
                        <p className="text-xs text-slate-400 font-mono">Code: {user.friend_code}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => p.onStartWith(user)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent-600 hover:bg-accent-500 text-white text-xs font-medium"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Message
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {searched && cleanQuery && results.length === 0 && !searching && !error && (
                <div className="p-3 rounded-xl bg-slate-800/60 border border-slate-700 space-y-2">
                  <p className="text-sm text-slate-200">
                    No account found for <span className="font-semibold">@{cleanQuery}</span>.
                  </p>
                  <p className="text-xs text-slate-400">
                    Save an invitation now. When they join with this username, your chat is created automatically.
                  </p>
                  <button
                    type="button"
                    onClick={() => void invite()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-accent-600 hover:bg-accent-500 text-white text-xs font-medium"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Invite by username
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
