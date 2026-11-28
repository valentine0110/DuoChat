import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, MessageSquare } from 'lucide-react';
import HomeScreen from './components/HomeScreen';
import LoginScreen from './components/LoginScreen';
import Toast from './components/Toast';
import { useChatList } from './hooks/useChatList';
import { usePresence } from './hooks/usePresence';
import { useSettings } from './hooks/useSettings';
import { useToast } from './hooks/useToast';
import { friendlyAuthError, legacyUsernameEmail, usernameEmail } from './lib/auth';
import { previewOf } from './lib/format';
import { playPing, setAppBadge, showNotification, syncPushSubscription } from './lib/notify';
import { USERNAME_HELP, isValidUsername, normalizeUsernameInput } from './lib/query';
import { resolveProfileAvatar } from './lib/storage';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import type { Conversation, Message, Profile } from './types/chat';

const ChatScreen = lazy(() => import('./components/ChatScreen'));
const ProfileSheet = lazy(() => import('./components/ProfileSheet'));
const SettingsSheet = lazy(() => import('./components/SettingsSheet'));

const LAST_CHAT_KEY = 'duochat_last_chat';

const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* ignore */
    }
  },
  remove(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  },
};

const DESKTOP_MEDIA = '(min-width: 1024px)';

function useIsDesktop() {
  const [desktop, setDesktop] = useState(
    () => typeof window !== 'undefined' && (window.matchMedia?.(DESKTOP_MEDIA).matches ?? false)
  );
  useEffect(() => {
    const mq = window.matchMedia?.(DESKTOP_MEDIA);
    if (!mq) return;
    const onChange = () => setDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return desktop;
}

export default function App() {
  const { toast, showToast } = useToast();
  const [settings, updateSettings] = useSettings();
  const isDesktop = useIsDesktop();

  const [me, setMe] = useState<Profile | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [active, setActive] = useState<Conversation | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [openSettingsPassword, setOpenSettingsPassword] = useState(false);
  const [showMyProfile, setShowMyProfile] = useState(false);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = active?.id ?? null;
  const autoOpenRef = useRef(true);
  const deepLinkChatRef = useRef<string | null>(
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('chat') : null
  );

  // Clean ?chat= deep-link query param cleanly after capturing it
  useEffect(() => {
    if (deepLinkChatRef.current && window.history.replaceState) {
      const url = new URL(window.location.href);
      url.searchParams.delete('chat');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);

  // A message arrived for a chat we're not looking at: ping, notify, or toast (unless muted)
  const handleIncoming = useCallback(
    (msg: Message, fromName: string, muted = false) => {
      const viewingNow = activeIdRef.current === msg.conversation_id && !document.hidden;
      if (viewingNow || muted) return;
      if (settingsRef.current.sound) playPing();
      if (document.hidden) {
        if (settingsRef.current.notifications) {
          void showNotification(`@${fromName}`, previewOf(msg) || 'New message', msg.conversation_id);
        }
      } else {
        showToast(`New message from ${fromName}`);
      }
    },
    [showToast]
  );

  const chatList = useChatList(me, handleIncoming);
  const onlineUsers = usePresence(me, settings.showOnlineStatus);

  // Supabase owns the session: load or automatically heal the profile row when signed in.
  useEffect(() => {
    const sb = supabase;
    if (!sb) return;
    let alive = true;
    const load = async (id: string | undefined) => {
      if (!id) {
        if (alive) setMe(null);
        return;
      }
      const { data, error } = await sb.from('profiles').select('*').eq('id', id).maybeSingle();
      if (!alive) return;
      if (data) {
        const hydrated = await resolveProfileAvatar(data as Profile);
        if (!alive) return;
        setMe(hydrated ?? (data as Profile));
        setAuthError(null);
        return;
      }
      // Self-heal missing profile rows cleanly (e.g. if an older signup lost sync)
      const { data: repaired, error: repairErr } = await sb.rpc('ensure_my_profile');
      if (!alive) return;
      if (repaired) {
        const hydrated = await resolveProfileAvatar(repaired as Profile);
        if (!alive) return;
        setMe(hydrated ?? (repaired as Profile));
        setAuthError(null);
      } else {
        setAuthError(
          error?.message ?? repairErr?.message ?? 'Your account profile is not ready. Please try again.'
        );
      }
    };
    void sb.auth
      .getSession()
      .then(({ data }) => load(data.session?.user.id).finally(() => alive && setRestoring(false)));
    const { data: listener } = sb.auth.onAuthStateChange((_event, session) => {
      void load(session?.user.id);
    });
    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // Re-sync push subscription on login if user already opted in
  useEffect(() => {
    if (me && settings.notifications && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      void syncPushSubscription(me.id, true);
    }
  }, [me, settings.notifications]);

  // Reopen the chat that was deep-linked or open last time, and clear active if removed
  useEffect(() => {
    if (!chatList.loaded) return;
    const linked = deepLinkChatRef.current;
    if (linked) {
      deepLinkChatRef.current = null;
      autoOpenRef.current = false;
      const match = chatList.chats.find((c) => c.id === linked);
      if (match) {
        store.set(LAST_CHAT_KEY, match.id);
        setActive(match);
        return;
      }
    }
    if (autoOpenRef.current) {
      autoOpenRef.current = false;
      const lastId = store.get(LAST_CHAT_KEY);
      const match = lastId ? chatList.chats.find((c) => c.id === lastId) : undefined;
      if (match) setActive(match);
      return;
    }
    if (active) {
      const updated = chatList.chats.find((c) => c.id === active.id);
      if (!updated) {
        store.remove(LAST_CHAT_KEY);
        setActive(null);
      } else if (updated.partner && updated.partner !== active.partner) {
        setActive((cur) => (cur ? { ...cur, partner: updated.partner } : null));
      }
    }
  }, [chatList.loaded, chatList.chats, active]);

  // Handle notification click events forwarded from service worker
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; conversationId?: string } | null;
      if (data?.type !== 'OPEN_CHAT' || !data.conversationId) return;
      const match = chatList.chats.find((c) => c.id === data.conversationId);
      if (match) {
        store.set(LAST_CHAT_KEY, match.id);
        setActive(match);
      } else {
        deepLinkChatRef.current = data.conversationId;
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [chatList.chats]);

  // Unread count in the tab title and on the installed app icon
  const totalUnread = chatList.chats.reduce((n, c) => n + c.unread, 0);
  useEffect(() => {
    document.title = totalUnread > 0 ? `(${totalUnread}) DuoChat` : 'DuoChat';
    setAppBadge(totalUnread);
  }, [totalUnread]);

  // Coming back from a chat on mobile: refresh the list
  const wasActive = useRef(false);
  useEffect(() => {
    if (wasActive.current && !active) void chatList.reload();
    wasActive.current = Boolean(active);
  }, [active, chatList]);

  const handleLogin = async (rawName: string, password: string, create: boolean) => {
    if (!supabase) return;
    const name = normalizeUsernameInput(rawName);
    setAuthLoading(true);
    setAuthError(null);

    if (create && !isValidUsername(name)) {
      setAuthError(USERNAME_HELP);
      setAuthLoading(false);
      return;
    }
    if (!name) {
      setAuthError('Enter your username.');
      setAuthLoading(false);
      return;
    }
    if (password.length < 6) {
      setAuthError(create ? 'Choose a password with at least 6 characters.' : 'Enter your password.');
      setAuthLoading(false);
      return;
    }

    const email = usernameEmail(name);

    if (create) {
      const { data: available, error: availErr } = await supabase.rpc('username_available', {
        candidate: name,
      });
      if (!availErr && available === false) {
        setAuthError('That username is already taken. Try signing in instead.');
        setAuthLoading(false);
        return;
      }
    }

    let result = create
      ? await supabase.auth.signUp({ email, password, options: { data: { username: name } } })
      : await supabase.auth.signInWithPassword({ email, password });

    if (!create && result.error && /invalid login credentials/i.test(result.error.message)) {
      result = await supabase.auth.signInWithPassword({ email: legacyUsernameEmail(name), password });
    }

    if (result.error) {
      setAuthError(friendlyAuthError(result.error.message, create));
      setAuthLoading(false);
      return;
    }

    if (create && !result.data.session) {
      const retry = await supabase.auth.signInWithPassword({ email, password });
      if (retry.error) {
        setAuthError(friendlyAuthError(retry.error.message, true));
      }
    }
    setAuthLoading(false);
  };

  const handleSignOut = async () => {
    if (me) void syncPushSubscription(me.id, false);
    await supabase?.auth.signOut();
    store.remove(LAST_CHAT_KEY);
    autoOpenRef.current = true;
    setShowSettings(false);
    setShowMyProfile(false);
    setActive(null);
    setMe(null);
    setAuthError(null);
  };

  const openChat = (chat: Conversation) => {
    store.set(LAST_CHAT_KEY, chat.id);
    setActive(chat);
  };

  const closeChat = () => {
    store.remove(LAST_CHAT_KEY);
    setActive(null);
  };

  const handleRemoveChat = async (conversationId: string): Promise<string | null> => {
    const err = await chatList.removeChat(conversationId);
    if (!err && active?.id === conversationId) {
      closeChat();
    }
    return err;
  };

  const startConversationWith = async (target: Profile) => {
    if (!supabase || !me) return;

    // Prefer secure RPC so blocked pairs / membership checks give clean user messages
    const { data: rpcConvo, error: rpcErr } = await supabase.rpc('open_conversation', {
      target_user_id: target.id,
    });

    let convoData = rpcConvo as Conversation | null;
    if (rpcErr) {
      if (/open_conversation|PGRST202/i.test(rpcErr.message)) {
        const [u1, u2] = [me.id, target.id].sort();
        const pairKey = `${u1}_${u2}`;
        const { data: created, error: insertError } = await supabase
          .from('conversations')
          .insert({ user1_id: u1, user2_id: u2, pair_key: pairKey })
          .select()
          .maybeSingle();
        if (insertError?.code === '23505') {
          const { data: existing, error: findError } = await supabase
            .from('conversations')
            .select()
            .eq('pair_key', pairKey)
            .single();
          if (findError) {
            showToast(findError.message);
            return;
          }
          convoData = existing as Conversation;
        } else if (insertError) {
          showToast(
            /row-level security/i.test(insertError.message)
              ? 'Cannot start a chat with this user because one of you has blocked the other.'
              : insertError.message
          );
          return;
        } else {
          convoData = created as Conversation;
        }
      } else {
        showToast(rpcErr.message);
        return;
      }
    }

    if (!convoData) return;
    openChat({ ...convoData, partner: target });
    void chatList.reload();
  };

  const activeChatSummary = active ? chatList.chats.find((c) => c.id === active.id) : undefined;

  if (!isSupabaseConfigured) {
    return (
      <div className="min-h-[100dvh] bg-backdrop text-ink flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-surface border border-rose-500/40 rounded-2xl p-6 shadow-xl">
          <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400 font-semibold text-base mb-2">
            <AlertCircle className="w-5 h-5" />
            <span>Supabase configuration missing</span>
          </div>
          <p className="text-sm text-secondary leading-relaxed">
            Copy <code className="px-1.5 py-0.5 rounded bg-elevated">.env.example</code> to{' '}
            <code className="px-1.5 py-0.5 rounded bg-elevated">.env</code> and set{' '}
            <code className="px-1.5 py-0.5 rounded bg-elevated">VITE_SUPABASE_URL</code> and{' '}
            <code className="px-1.5 py-0.5 rounded bg-elevated">VITE_SUPABASE_ANON_KEY</code>. On Cloudflare Pages,
            add them under Settings → Environment variables, then redeploy.
          </p>
        </div>
      </div>
    );
  }

  if (restoring) {
    return (
      <div className="min-h-[100dvh] bg-backdrop flex items-center justify-center text-muted">
        <Loader2 className="w-6 h-6 animate-spin" aria-label="Loading" />
      </div>
    );
  }

  const chatFallback = (
    <div className="flex h-full items-center justify-center chat-canvas text-muted">
      <Loader2 className="w-6 h-6 animate-spin" aria-label="Loading conversation" />
    </div>
  );

  let screen: React.ReactNode;
  if (!me) {
    screen = (
      <LoginScreen
        loading={authLoading}
        error={authError}
        onClearError={() => setAuthError(null)}
        onSubmit={(n, pw, create) => void handleLogin(n, pw, create)}
      />
    );
  } else if (isDesktop) {
    screen = (
      <div className="flex h-[100dvh] bg-backdrop text-ink items-center justify-center p-5 xl:p-7">
        <div className="app-surface w-full max-w-6xl h-[92dvh] max-h-[920px] rounded-[1.75rem] border border-line-strong overflow-hidden grid grid-cols-[360px_minmax(0,1fr)]">
          <HomeScreen
            me={me}
            chats={chatList.chats}
            pending={chatList.pending}
            loaded={chatList.loaded}
            activeChatId={active?.id ?? null}
            onlineUsers={onlineUsers}
            embedded
            onOpen={openChat}
            onStartWith={(profile) => void startConversationWith(profile)}
            onInvite={chatList.invite}
            onCancelInvite={chatList.cancelInvite}
            onRemoveChat={handleRemoveChat}
            onSetChatPref={chatList.setChatPref}
            onOpenMyProfile={() => setShowMyProfile(true)}
            onOpenSettings={() => setShowSettings(true)}
            showToast={showToast}
          />
          {active ? (
            <Suspense fallback={chatFallback}>
              <ChatScreen
                key={active.id}
                me={me}
                conversation={active}
                chats={chatList.chats}
                onlineUsers={onlineUsers}
                clearedBeforeAt={activeChatSummary?.clearedBeforeAt ?? null}
                muted={activeChatSummary?.muted ?? false}
                embedded
                onBack={closeChat}
                onRemoveChat={handleRemoveChat}
                onSetChatPref={chatList.setChatPref}
                onOpenSettings={() => setShowSettings(true)}
                showToast={showToast}
              />
            </Suspense>
          ) : (
            <div className="flex flex-col items-center justify-center chat-canvas p-8 text-center">
              <div className="w-16 h-16 rounded-3xl bg-accent-soft text-accent-fg flex items-center justify-center mb-4">
                <MessageSquare className="w-7 h-7" />
              </div>
              <h2 className="text-lg font-bold text-ink">Select a conversation</h2>
              <p className="text-sm text-muted mt-1 max-w-xs">
                Pick a chat on the left or search by username or friend code to start messaging.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  } else if (active) {
    screen = (
      <Suspense fallback={<div className="h-[100dvh] bg-backdrop flex items-center justify-center text-muted"><Loader2 className="w-6 h-6 animate-spin" /></div>}>
        <ChatScreen
          key={active.id}
          me={me}
          conversation={active}
          chats={chatList.chats}
          onlineUsers={onlineUsers}
          clearedBeforeAt={activeChatSummary?.clearedBeforeAt ?? null}
          muted={activeChatSummary?.muted ?? false}
          onBack={closeChat}
          onRemoveChat={handleRemoveChat}
          onSetChatPref={chatList.setChatPref}
          onOpenSettings={() => setShowSettings(true)}
          showToast={showToast}
        />
      </Suspense>
    );
  } else {
    screen = (
      <HomeScreen
        me={me}
        chats={chatList.chats}
        pending={chatList.pending}
        loaded={chatList.loaded}
        onlineUsers={onlineUsers}
        onOpen={openChat}
        onStartWith={(profile) => void startConversationWith(profile)}
        onInvite={chatList.invite}
        onCancelInvite={chatList.cancelInvite}
        onRemoveChat={handleRemoveChat}
        onSetChatPref={chatList.setChatPref}
        onOpenMyProfile={() => setShowMyProfile(true)}
        onOpenSettings={() => setShowSettings(true)}
        showToast={showToast}
      />
    );
  }

  return (
    <>
      {screen}
      {me && showSettings && (
        <Suspense fallback={null}>
          <SettingsSheet
            me={me}
            settings={settings}
            initialOpenPassword={openSettingsPassword}
            onChange={updateSettings}
            onOpenMyProfile={() => setShowMyProfile(true)}
            onSignOut={() => void handleSignOut()}
            onClose={() => {
              setShowSettings(false);
              setOpenSettingsPassword(false);
            }}
            showToast={showToast}
          />
        </Suspense>
      )}
      {me && showMyProfile && (
        <Suspense fallback={null}>
          <ProfileSheet
            profile={me}
            isSelf
            online
            onProfileUpdated={setMe}
            onChangePassword={() => {
              setOpenSettingsPassword(true);
              setShowSettings(true);
            }}
            onClose={() => setShowMyProfile(false)}
            showToast={showToast}
          />
        </Suspense>
      )}
      <Toast message={toast} />
    </>
  );
}
