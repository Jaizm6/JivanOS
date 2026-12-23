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

// Inline helpers kept in sync with src/utils/notificationDeepLink.ts (SW runs standalone)
function normalizeSwType(rawType) {
  if (typeof rawType !== 'string') return 'system';
  const lower = rawType.trim().toLowerCase();
  if (lower === 'bills' || lower === 'finance' || lower === 'bill') return 'bill';
  if (lower === 'calendar' || lower === 'event' || lower === 'timeline' || lower === 'schedule') return 'schedule';
  if (lower === 'med' || lower === 'meds' || lower === 'medication') return 'medication';
  if (lower === 'tasks' || lower === 'task' || lower === 'subtask') return 'task';
  if (lower === 'habits' || lower === 'habit' || lower === 'routine') return 'habit';
  if (lower === 'goals' || lower === 'goal') return 'goal';
  if (lower === 'focus' || lower === 'pomodoro' || lower === 'timer') return 'focus';
  if (lower === 'water' || lower === 'hydration') return 'water';
  if (lower === 'quotes' || lower === 'quote') return 'quote';
  return 'system';
}

function resolveSwPayload(notifData, action) {
  const data = notifData && typeof notifData === 'object' ? notifData : {};
  const nested = data.payload && typeof data.payload === 'object' ? data.payload : null;
  const type = normalizeSwType(
    (nested && nested.type) || data.type || data.source || data.category || (data.taskId ? 'task' : 'system')
  );
  const rawId =
    (nested && nested.id !== undefined ? nested.id : undefined) ??
    data.entityId ??
    data.taskId ??
    '';
  const id = String(rawId || '').trim();
  const occurrenceDate =
    (nested && nested.occurrenceDate) || data.occurrenceDate || data.date || undefined;
  const subtaskId =
    (nested && nested.subtaskId) || data.subtaskId || data.subtask || undefined;
  const scheduledTime =
    (nested && nested.scheduledTime) || data.scheduledTime || data.time || undefined;

  const payload = { v: 1, type, id };
  if (typeof occurrenceDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(occurrenceDate.trim())) {
    payload.occurrenceDate = occurrenceDate.trim().slice(0, 10);
  }
  if (typeof subtaskId === 'string' && subtaskId.trim()) {
    payload.subtaskId = subtaskId.trim();
  }
  if (typeof scheduledTime === 'string' && /^\d{1,2}:\d{2}$/.test(scheduledTime.trim())) {
    const parts = scheduledTime.trim().split(':');
    payload.scheduledTime = parts[0].padStart(2, '0') + ':' + parts[1];
  }
  if (action && action !== 'open' && action !== 'tap') {
    payload.action = action;
  }
  return payload;
}

function buildSwDeepLinkUrl(payload, includeAction) {
  const params = new URLSearchParams();
  params.set('open', `${payload.type}:${payload.id || ''}`);
  if (payload.occurrenceDate) params.set('date', payload.occurrenceDate);
  if (payload.subtaskId) params.set('subtask', payload.subtaskId);
  if (payload.scheduledTime) params.set('time', payload.scheduledTime);
  if (includeAction && payload.action && payload.action !== 'open' && payload.action !== 'tap') {
    params.set('notifAction', payload.action);
  }
  return `/?${params.toString()}`;
}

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
        if (payload.data) data.data = payload.data;
      } else if (payload.title) {
        data = { ...data, ...payload };
      }
    } catch {
      data.body = event.data.text();
    }
  }

  const payloadData = { ...(data.data || {}) };
  const isAlarm = Boolean(data.isAlarm || payloadData.isAlarm);
  const category = String(payloadData.category || data.category || 'task').toLowerCase();
  if (!payloadData.payload) {
    payloadData.payload = resolveSwPayload({ ...payloadData, category });
  }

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

// Handle Notification Clicks (Focus app + post structured payload, or open deep-link URL on cold start)
self.addEventListener('notificationclick', event => {
  event.notification.close();

  const rawAction = typeof event.action === 'string' ? event.action.trim() : '';
  const isActionButton = Boolean(rawAction && rawAction !== 'open' && rawAction !== 'tap');
  const notifData = event.notification.data || {};
  const payload = resolveSwPayload(notifData, isActionButton ? rawAction : undefined);
  const entityId = payload.id || notifData.entityId || notifData.taskId || '';
  const taskId = notifData.taskId || (payload.type === 'task' ? entityId : entityId);
  const category = notifData.category || payload.type;
  const scheduledTime = payload.scheduledTime || notifData.scheduledTime || '';
  const tag = event.notification.tag || '';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          client.postMessage({
            type: isActionButton ? 'NOTIFICATION_ACTION' : 'NOTIFICATION_OPEN',
            action: isActionButton ? rawAction : 'open',
            payload,
            entityId,
            taskId,
            category,
            scheduledTime,
            occurrenceDate: payload.occurrenceDate,
            subtaskId: payload.subtaskId,
            tag,
          });
          return;
        }
      }
      if (self.clients.openWindow) {
        const url = buildSwDeepLinkUrl(payload, isActionButton);
        return self.clients.openWindow(url);
      }
    })
  );
});
