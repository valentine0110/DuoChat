/* DuoChat service worker.
 * - makes the app installable and precaches static shell icons
 * - handles background Web Push wake events and deep-links tapped notifications
 * Chat data is NEVER cached here; it always comes live from Supabase.
 */
const CACHE = 'duochat-shell-v2';
const PRECACHE = ['/favicon.svg', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key !== CACHE) await caches.delete(key);
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('/', copy));
          }
          return res;
        })
        .catch(() => caches.match('/').then((hit) => hit || Response.error()))
    );
    return;
  }

  if (url.pathname.startsWith('/assets/') || PRECACHE.includes(url.pathname)) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
          })
      )
    );
  }
});

self.addEventListener('push', (event) => {
  const data = event.data ? (() => { try { return event.data.json(); } catch { return {}; } })() : {};
  const title = data.title || 'DuoChat';
  const body = data.body || 'You have a new message';
  const conversationId = data.conversationId || '';
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: conversationId || 'duochat-msg',
      data: { conversationId },
      icon: '/icon-192.png',
      badge: '/icon-192.png',
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const conversationId = event.notification.data?.conversationId || event.notification.tag || '';
  const targetUrl = conversationId ? `/?chat=${encodeURIComponent(conversationId)}` : '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) {
          if (conversationId) client.postMessage({ type: 'OPEN_CHAT', conversationId });
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
