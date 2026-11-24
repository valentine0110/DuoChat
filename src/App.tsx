import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import ChatScreen from './components/ChatScreen';
import HomeScreen from './components/HomeScreen';
import LoginScreen from './components/LoginScreen';
import SettingsSheet from './components/SettingsSheet';
import Toast from './components/Toast';
import { useChatList } from './hooks/useChatList';
import { useSettings } from './hooks/useSettings';
import { useToast } from './hooks/useToast';
import { previewOf } from './lib/format';
import { playPing, setAppBadge, showNotification } from './lib/notify';
import { USERNAME_HELP, USERNAME_RULE, escapeLike } from './lib/query';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import type { Conversation, Message, Profile } from './types/chat';

const PROFILE_KEY = 'duochat_profile_id';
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

export default function App() {
  const { toast, showToast } = useToast();
  const [settings, updateSettings] = useSettings();

  const [me, setMe] = useState<Profile | null>(null);
  const [restoring, setRestoring] = useState(() => Boolean(store.get(PROFILE_KEY)));
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [active, setActive] = useState<Conversation | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = active?.id ?? null;
  const autoOpenRef = useRef(true);

  // A message arrived for a chat we're not looking at: ping, notify, or toast
  const handleIncoming = useCallback(
    (msg: Message, fromName: string) => {
      const viewingNow = activeIdRef.current === msg.conversation_id && !document.hidden;
      if (viewingNow) return;
      if (settingsRef.current.sound) playPing();
      if (document.hidden) {
        if (settingsRef.current.notifications) {
          void showNotification(`@${fromName}`, previewOf(msg) || 'New message', msg.conversation_id);
        }
      } else {
        showToast(`New message from @${fromName}`);
      }
    },
    [showToast]
  );

  const chatList = useChatList(me, handleIncoming);

  // Restore the saved session
  useEffect(() => {
    if (!supabase) return;
    const savedId = store.get(PROFILE_KEY);
    if (!savedId) return;
    supabase
      .from('profiles')
      .select('*')
      .eq('id', savedId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (data) setMe(data as Profile);
        else if (error) setAuthError('Could not reach the server. Check your connection and reload.');
        else store.remove(PROFILE_KEY); // that account no longer exists
        setRestoring(false);
      });
  }, []);

  // Reopen the chat that was open last time
  useEffect(() => {
    if (!chatList.loaded || !autoOpenRef.current) return;
    autoOpenRef.current = false;
    const lastId = store.get(LAST_CHAT_KEY);
    const match = lastId ? chatList.chats.find((c) => c.id === lastId) : undefined;
    if (match) setActive(match);
  }, [chatList.loaded, chatList.chats]);

  // Unread count in the tab title and on the installed app icon
  const totalUnread = chatList.chats.reduce((n, c) => n + c.unread, 0);
  useEffect(() => {
    document.title = totalUnread > 0 ? `(${totalUnread}) DuoChat` : 'DuoChat';
    setAppBadge(totalUnread);
  }, [totalUnread]);

  // Coming back from a chat: refresh the list (unread counts, last message)
  const wasActive = useRef(false);
  useEffect(() => {
    if (wasActive.current && !active) void chatList.reload();
    wasActive.current = Boolean(active);
  }, [active, chatList]);

  const handleLogin = async (rawName: string) => {
    if (!supabase) return;
    const name = rawName.trim();
    setAuthLoading(true);
    setAuthError(null);

    const { data: existing, error: lookupErr } = await supabase
      .from('profiles')
      .select('*')
      .ilike('username', escapeLike(name))
      .limit(1)
      .maybeSingle();
    if (lookupErr) {
      setAuthError(lookupErr.message);
      setAuthLoading(false);
      return;
    }

    let profile = existing as Profile | null;
    if (!profile) {
      if (!USERNAME_RULE.test(name)) {
        setAuthError(USERNAME_HELP);
        setAuthLoading(false);
        return;
      }
      const { data: created, error: createErr } = await supabase
        .from('profiles')
        .insert({ username: name })
        .select()
        .single();
      if (createErr) {
        setAuthError(
          createErr.code === '23505' ? 'That username was just taken. Try again to sign in.' : createErr.message
        );
        setAuthLoading(false);
        return;
      }
      profile = created as Profile;
    }

    store.set(PROFILE_KEY, profile.id);
    setMe(profile);
    setAuthLoading(false);
  };

  const handleSignOut = () => {
    store.remove(PROFILE_KEY);
    store.remove(LAST_CHAT_KEY);
    autoOpenRef.current = true;
    setShowSettings(false);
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

  const startConversationWith = async (target: Profile) => {
    if (!supabase || !me) return;
    const [u1, u2] = [me.id, target.id].sort();
    const { data, error } = await supabase
      .from('conversations')
      .upsert({ user1_id: u1, user2_id: u2, pair_key: `${u1}_${u2}` }, { onConflict: 'pair_key' })
      .select()
      .single();
    if (error) {
      showToast(error.message);
      return;
    }
    openChat({ ...(data as Conversation), partner: target });
    void chatList.reload();
  };

  if (!isSupabaseConfigured) {
    return (
      <div className="min-h-[100dvh] bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-rose-800/60 rounded-2xl p-6 shadow-xl">
          <div className="flex items-center gap-2 text-rose-400 font-semibold text-base mb-2">
            <AlertCircle className="w-5 h-5" />
            <span>Supabase configuration missing</span>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">
            Copy <code className="px-1.5 py-0.5 rounded bg-slate-800">.env.example</code> to{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-800">.env</code> and set{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-800">VITE_SUPABASE_URL</code> and{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-800">VITE_SUPABASE_ANON_KEY</code>. On Cloudflare Pages,
            add them under Settings → Environment variables, then redeploy.
          </p>
        </div>
      </div>
    );
  }

  if (restoring) {
    return (
      <div className="min-h-[100dvh] bg-slate-950 flex items-center justify-center text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin" aria-label="Loading" />
      </div>
    );
  }

  let screen: React.ReactNode;
  if (!me) {
    screen = <LoginScreen loading={authLoading} error={authError} onSubmit={(n) => void handleLogin(n)} />;
  } else if (active) {
    screen = (
      <ChatScreen
        key={active.id}
        me={me}
        conversation={active}
        onBack={closeChat}
        onOpenSettings={() => setShowSettings(true)}
        showToast={showToast}
      />
    );
  } else {
    screen = (
      <HomeScreen
        me={me}
        chats={chatList.chats}
        pending={chatList.pending}
        loaded={chatList.loaded}
        onOpen={openChat}
        onStartWith={(profile) => void startConversationWith(profile)}
        onInvite={chatList.invite}
        onCancelInvite={chatList.cancelInvite}
        onOpenSettings={() => setShowSettings(true)}
        showToast={showToast}
      />
    );
  }

  return (
    <>
      {screen}
      {me && showSettings && (
        <SettingsSheet
          me={me}
          settings={settings}
          onChange={updateSettings}
          onSignOut={handleSignOut}
          onClose={() => setShowSettings(false)}
          showToast={showToast}
        />
      )}
      <Toast message={toast} />
    </>
  );
}
