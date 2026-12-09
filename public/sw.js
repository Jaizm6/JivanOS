// JivanOS Service Worker & Notification Handler
// Supports background notifications, FCM push payload delivery, and notification action clicks

const CACHE_NAME = 'jivanos-v4';
const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png'
];

const IS_TAURI_ORIGIN =
  self.location.hostname.includes('tauri') ||
  self.location.protocol === 'tauri:' ||
  self.location.protocol === 'asset:';

self.addEventListener('install', event => {
  if (IS_TAURI_ORIGIN) {
    self.skipWaiting();
    return;
  }
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(PRECACHE_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  if (IS_TAURI_ORIGIN) {
    event.waitUntil(
      caches
        .keys()
        .then(keys => Promise.all(keys.map(k => caches.delete(k))))
        .then(() => self.registration.unregister())
        .catch(() => {})
    );
    return;
  }
  event.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      );
    }).then(() => self.clients.claim())
  );
});

// Fast, non-blocking fetch handler that never intercepts Tauri desktop, Vite dev/HMR modules, or API calls
self.addEventListener('fetch', event => {
  if (IS_TAURI_ORIGIN) return;
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);

  // Skip cross-origin requests, API routes, websockets, and Vite module/dev requests
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/@') ||
    url.pathname.endsWith('.tsx') ||
    url.pathname.endsWith('.ts') ||
    url.searchParams.has('t') ||
    url.searchParams.has('v') ||
    url.protocol.startsWith('ws')
  ) {
    return;
  }

  // Navigation requests: network-first with cached index.html fallback (never returns a blank 503 Offline text page)
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then(networkResponse => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then(cache => cache.put('/index.html', copy)).catch(() => {});
          }
          return networkResponse;
        })
        .catch(async () => {
          const cached = (await caches.match('/index.html')) || (await caches.match('/'));
          if (cached) return cached;
          return fetch(event.request);
        })
    );
    return;
  }

  // Static production assets (icons, manifest, built assets): Stale-while-revalidate
  if (
    url.pathname.startsWith('/assets/') ||
    PRECACHE_ASSETS.includes(url.pathname)
  ) {
    event.respondWith(
      caches.match(event.request).then(cached => {
        const fetchPromise = fetch(event.request).then(networkResponse => {
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, responseToCache));
          }
          return networkResponse;
        }).catch(() => cached);

        return cached || fetchPromise;
      })
    );
  }
});

// Handle incoming Web Push / FCM notifications
self.addEventListener('push', event => {
  let data = {
    title: '⏰ Task Reminder',
    body: 'You have a scheduled task due now in JivanOS.',
    icon: '/icon.svg',
    badge: '/icon.svg',
    tag: 'jivanos-task-alert',
  };

  if (event.data) {
    try {
      const payload = event.data.json();
      if (payload.notification) {
        data.title = payload.notification.title || data.title;
        data.body = payload.notification.body || data.body;
        data.icon = payload.notification.icon || data.icon;
      } else if (payload.title) {
        data = { ...data, ...payload };
      }
    } catch {
      data.body = event.data.text();
    }
  }

  const payloadData = data.data || {};
  const isAlarm = Boolean(data.isAlarm || payloadData.isAlarm);
  const category = String(payloadData.category || data.category || 'task').toLowerCase();

  const defaultActions =
    category === 'medication'
      ? [
          { action: 'taken', title: '✓ Taken' },
          { action: 'snooze_10', title: '⏱ Snooze 10m' },
          { action: 'skip', title: 'Skip Dose' },
        ]
      : category === 'bill' || category === 'bills'
        ? [
            { action: 'paid', title: '✓ Mark Paid' },
            { action: 'snooze_30', title: '⏱ Snooze 30m' },
            { action: 'skip', title: 'Skip' },
          ]
        : category === 'water'
          ? [
              { action: 'drink', title: '💧 +250 ml' },
              { action: 'snooze_15', title: '⏱ Snooze 15m' },
              { action: 'skip', title: 'Skip' },
            ]
          : category === 'habit'
            ? [
                { action: 'done', title: '✓ Done' },
                { action: 'snooze_10', title: '⏱ Snooze 10m' },
                { action: 'skip', title: 'Skip Today' },
              ]
            : [
                { action: 'done', title: '✓ Done' },
                { action: 'snooze_5', title: '⏱ Snooze 5m' },
                { action: 'skip', title: 'Skip' },
              ];

  const options = {
    body: data.body,
    icon: data.icon || '/pwa-192x192.png',
    badge: data.badge || '/pwa-192x192.png',
    tag: data.tag || 'jivanos-task-alert',
    renotify: true,
    requireInteraction: true,
    vibrate: isAlarm ? undefined : [220, 100, 220],
    data: payloadData,
    actions: Array.isArray(data.actions) && data.actions.length > 0 ? data.actions : defaultActions,
  };

  event.waitUntil(self.registration.showNotification(data.title, options));
});

// Allow main app to delegate showing system OS notifications reliably through SW
self.addEventListener('message', event => {
  const msg = event.data || {};
  if (msg.type === 'SHOW_SYSTEM_NOTIFICATION' && msg.title) {
    event.waitUntil(
      self.registration.showNotification(msg.title, msg.options || {})
    );
  }
});

// Handle Notification Clicks (Focus app or open with category-aware action params)
self.addEventListener('notificationclick', event => {
  event.notification.close();

  const action = event.action || 'open';
  const notifData = event.notification.data || {};
  const entityId = notifData.entityId || notifData.taskId || '';
  const taskId = notifData.taskId || entityId;
  const category = notifData.category || 'task';
  const scheduledTime = notifData.scheduledTime || '';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          if (action && action !== 'open') {
            client.postMessage({
              type: 'NOTIFICATION_ACTION',
              action,
              entityId,
              taskId,
              category,
              scheduledTime,
            });
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        if (action && action !== 'open') {
          const params = new URLSearchParams();
          params.set('notifAction', action);
          if (entityId) params.set('entityId', entityId);
          if (taskId) params.set('taskId', taskId);
          if (category) params.set('category', category);
          if (scheduledTime) params.set('scheduledTime', scheduledTime);
          return self.clients.openWindow(`/?${params.toString()}`);
        }
        return self.clients.openWindow('/');
      }
    })
  );
});
