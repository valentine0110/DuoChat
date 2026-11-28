import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Profile } from '../types/chat';

/**
 * Tracks global user online presence across HomeScreen, ChatScreen, and ProfileSheet,
 * and updates profiles.last_seen_at in Supabase while respecting privacy settings.
 */
export function usePresence(me: Profile | null, showOnlineStatus: boolean): Set<string> {
  const sb = supabase;
  const [onlineUsers, setOnlineUsers] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setOnlineUsers(new Set());
    if (!sb || !me) return;

    let alive = true;
    let subscribed = false;

    const pingSeen = () => {
      void sb.rpc('touch_last_seen', { online_visible: showOnlineStatus }).then(() => {}, () => {});
    };

    const channel = sb.channel('presence:global', {
      config: { presence: { key: me.id } },
    });

    channel
      .on('presence', { event: 'sync' }, () => {
        if (!alive) return;
        const state = channel.presenceState();
        const next = new Set<string>();
        for (const [id, entries] of Object.entries(state)) {
          if (entries.length > 0) next.add(id);
        }
        setOnlineUsers(next);
      })
      .subscribe((status) => {
        if (!alive) return;
        subscribed = status === 'SUBSCRIBED';
        if (subscribed && document.visibilityState === 'visible' && showOnlineStatus) {
          void channel.track({ at: Date.now() });
          pingSeen();
        }
      });

    pingSeen();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') pingSeen();
    }, 60_000);

    const onVisibility = () => {
      if (!subscribed) return;
      if (document.visibilityState === 'visible' && showOnlineStatus) {
        void channel.track({ at: Date.now() });
        pingSeen();
      } else {
        void channel.untrack();
        pingSeen();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      alive = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      pingSeen();
      void sb.removeChannel(channel);
    };
  }, [sb, me, showOnlineStatus]);

  return onlineUsers;
}
