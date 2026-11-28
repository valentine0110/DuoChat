import { supabase } from './supabase';

let audioCtx: AudioContext | null = null;

/** A soft two-note "ping", generated in the browser so no audio file is needed. */
export function playPing() {
  try {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = audioCtx ?? (audioCtx = new AC());
    if (ctx.state === 'suspended') void ctx.resume();
    const start = ctx.currentTime;
    [660, 880].forEach((freq, i) => {
      const at = start + i * 0.11;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.12, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.25);
    });
  } catch {
    /* sound is a nicety, never fatal */
  }
}

export const notificationsSupported = () => typeof Notification !== 'undefined';

export async function askNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!notificationsSupported()) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

/** Uses the service worker when there is one (required on Android), otherwise a plain Notification. */
export async function showNotification(title: string, body: string, conversationId: string) {
  if (!notificationsSupported() || Notification.permission !== 'granted') return;
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
    if (reg) {
      await reg.showNotification(title, {
        body,
        tag: conversationId,
        data: { conversationId },
        icon: '/icon-192.png',
        badge: '/icon-192.png',
      });
      return;
    }
    const n = new Notification(title, { body, tag: conversationId, icon: '/icon-192.png' });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    /* ignore */
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/** Registers Web Push subscription in Supabase when VITE_VAPID_PUBLIC_KEY is configured. */
export async function syncPushSubscription(userId: string, enable: boolean): Promise<void> {
  if (!supabase || !('serviceWorker' in navigator) || !('PushManager' in window)) return;
  const vapidPublic = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return;
    const existing = await reg.pushManager.getSubscription();

    if (!enable) {
      if (existing) {
        await supabase.from('push_subscriptions').delete().eq('user_id', userId).eq('endpoint', existing.endpoint);
        await existing.unsubscribe();
      }
      return;
    }

    if (!vapidPublic) return;
    const sub =
      existing ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublic),
      }));
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return;
    await supabase.from('push_subscriptions').upsert(
      {
        user_id: userId,
        endpoint: json.endpoint,
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
      },
      { onConflict: 'user_id,endpoint' }
    );
  } catch {
    /* push subscription is optional when VAPID keys are omitted */
  }
}

/** Unread count on the installed app's icon, where the browser supports it. */
export function setAppBadge(count: number) {
  const nav = navigator as Navigator & {
    setAppBadge?: (n?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (count > 0) void nav.setAppBadge?.(count);
    else void nav.clearAppBadge?.();
  } catch {
    /* ignore */
  }
}
