// JivanOS Service Worker & Notification Handler
// Supports background notifications, FCM push payload delivery, and notification action clicks

const CACHE_NAME = 'jivanos-v5';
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

const SW_HOSTNAME = String(self.location.hostname || '').toLowerCase();
const SW_PROTOCOL = String(self.location.protocol || '').toLowerCase();
const IS_DISABLED_ORIGIN =
  SW_PROTOCOL === 'tauri:' ||
  SW_PROTOCOL === 'asset:' ||
  !SW_HOSTNAME ||
  SW_HOSTNAME === 'localhost' ||
  SW_HOSTNAME === '127.0.0.1' ||
  SW_HOSTNAME.includes('tauri') ||
  SW_HOSTNAME.startsWith('ais-dev-');

// Pure fetch-routing decision kept in sync with src/utils/swRouting.ts (SW runs standalone)
function decideFetchStrategy(method, requestUrl, requestMode) {
  if (method !== 'GET') return { action: 'bypass' };
  let url;
  try {
    url = new URL(requestUrl);
  } catch {
    return { action: 'bypass' };
  }
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/@') ||
    url.pathname.endsWith('.tsx') ||
    url.pathname.endsWith('.ts') ||
    url.protocol.startsWith('ws')
  ) {
    return { action: 'bypass' };
  }
  if (requestMode === 'navigate') {
    return { action: 'navigate', fallbackKey: '/index.html', ignoreSearch: true };
  }
  if (url.searchParams.has('t') || url.searchParams.has('v')) {
    return { action: 'bypass' };
  }
  if (url.pathname.startsWith('/assets/') || PRECACHE_ASSETS.includes(url.pathname)) {
    return { action: 'static', cacheKey: requestUrl };
  }
  return { action: 'bypass' };
}

self.addEventListener('install', event => {
  if (IS_DISABLED_ORIGIN) {
    self.skipWaiting();
    return;
  }
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(PRECACHE_ASSETS)).catch(() => {})
  );
  // Safe updates (HOTFIX N+25): wait for explicit SKIP_WAITING confirmation before activating
});

self.addEventListener('activate', event => {
  if (IS_DISABLED_ORIGIN) {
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

// Fast, non-blocking fetch handler that never intercepts disabled origins, Vite dev/HMR modules, or API calls
self.addEventListener('fetch', event => {
  if (IS_DISABLED_ORIGIN) return;
  const strategy = decideFetchStrategy(event.request.method, event.request.url, event.request.mode);
  if (strategy.action === 'bypass') return;

  // Navigation requests (incl. /?create=..., /?open=task:..., /?open=source:...):
  // network-first with cached app shell fallback using ignoreSearch: true (never returns blank 503/404 page)
  if (strategy.action === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then(async networkResponse => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then(cache => cache.put('/index.html', copy)).catch(() => {});
            return networkResponse;
          }
          const cached =
            (await caches.match(strategy.fallbackKey, { ignoreSearch: strategy.ignoreSearch })) ||
            (await caches.match('/', { ignoreSearch: true }));
          return cached || networkResponse;
        })
        .catch(async () => {
          const cached =
            (await caches.match(strategy.fallbackKey, { ignoreSearch: strategy.ignoreSearch })) ||
            (await caches.match('/', { ignoreSearch: true }));
          if (cached) return cached;
          return fetch(event.request);
        })
    );
    return;
  }

  // Static production assets (icons, manifest, built assets): Stale-while-revalidate
  if (strategy.action === 'static') {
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
  if (msg.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (msg.type === 'SHOW_SYSTEM_NOTIFICATION' && msg.title) {
    event.waitUntil(
      self.registration.showNotification(msg.title, msg.options || {})
    );
  }
});

// Inline checklist & durable IndexedDB outbox helpers (kept in sync with src/utils/notificationChecklist*.ts)
const SW_CHECKLIST_DB = 'jivanos_notif_checklist_v1';
const SW_OUTBOX_STORE = 'outbox';
const SW_SNAPSHOTS_STORE = 'snapshots';
const SW_META_STORE = 'meta';
const SW_MAX_CHECKLIST_ROWS = 5;
const SW_MAX_TEXT_LEN = 60;
const SW_RTL_RE = /[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/;

function buildSwSnapshotKey(type, id, occurrenceDate) {
  return `${type}:${id || ''}:${occurrenceDate || ''}`;
}

function getSwMaxActions() {
  try {
    if (typeof Notification !== 'undefined' && typeof Notification.maxActions === 'number' && Number.isFinite(Notification.maxActions) && Notification.maxActions >= 0) {
      return Math.floor(Notification.maxActions);
    }
  } catch {}
  return 2;
}

function truncateSwText(rawText) {
  const collapsed = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  const cps = Array.from(collapsed);
  if (cps.length <= SW_MAX_TEXT_LEN) return collapsed;
  return `${cps.slice(0, SW_MAX_TEXT_LEN - 1).join('').trimEnd()}…`;
}

function formatSwChecklistRow(row) {
  const marker = row.completed ? '☑' : '☐';
  const safe = truncateSwText(row.text);
  if (SW_RTL_RE.test(safe)) return `${marker} \u2068${safe}\u2069`;
  return `${marker} ${safe}`;
}

function resolveSwChecklistActions(category, allDone) {
  const maxActions = getSwMaxActions();
  if (maxActions === 0) return [];
  const cat = String(category || 'task').toLowerCase();
  const doneAction = cat === 'medication' ? 'taken' : 'done';
  const snoozeAction = cat === 'medication' || cat === 'habit' ? 'snooze_10' : 'snooze_5';
  const snoozeTitle = cat === 'medication' || cat === 'habit' ? 'Snooze 10m' : 'Snooze 5m';
  const list = [];
  if (!allDone) list.push({ action: 'tick_next', title: 'Tick next ✓' });
  list.push({ action: doneAction, title: 'Done' });
  list.push({ action: snoozeAction, title: snoozeTitle });
  return list.slice(0, maxActions);
}

function buildSwChecklistBody(baseBody, rows) {
  const total = rows.length;
  const done = rows.filter(r => r.completed).length;
  const progress = `${done}/${total} done`;
  const visible = rows.slice(0, SW_MAX_CHECKLIST_ROWS);
  const hidden = Math.max(0, total - visible.length);
  const lines = [baseBody ? `${baseBody} • ${progress}` : progress, ...visible.map(formatSwChecklistRow)];
  if (hidden > 0) lines.push(`+${hidden} more`);
  return lines.join('\n');
}

function openSwChecklistDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(SW_CHECKLIST_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SW_OUTBOX_STORE)) db.createObjectStore(SW_OUTBOX_STORE);
        if (!db.objectStoreNames.contains(SW_SNAPSHOTS_STORE)) db.createObjectStore(SW_SNAPSHOTS_STORE);
        if (!db.objectStoreNames.contains(SW_META_STORE)) db.createObjectStore(SW_META_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function swIdbGet(db, storeName, key) {
  return new Promise(resolve => {
    try {
      const req = db.transaction(storeName, 'readonly').objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

function swIdbPut(db, storeName, key, value) {
  return new Promise(resolve => {
    try {
      const req = db.transaction(storeName, 'readwrite').objectStore(storeName).put(value, key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function swIdbDelete(db, storeName, key) {
  return new Promise(resolve => {
    try {
      const req = db.transaction(storeName, 'readwrite').objectStore(storeName).delete(key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function swEnqueueOutbox(entry) {
  const db = await openSwChecklistDb();
  if (!db) return null;
  try {
    const seq = ((await swIdbGet(db, SW_META_STORE, 'seq')) || 0) + 1;
    await swIdbPut(db, SW_META_STORE, 'seq', seq);
    const full = { ...entry, seq };
    await swIdbPut(db, SW_OUTBOX_STORE, full.opId, full);
    return full;
  } finally {
    try { db.close(); } catch {}
  }
}

async function swGetSnapshot(key) {
  const db = await openSwChecklistDb();
  if (!db) return null;
  try {
    return (await swIdbGet(db, SW_SNAPSHOTS_STORE, key)) || null;
  } finally {
    try { db.close(); } catch {}
  }
}

async function swPutSnapshot(snap) {
  const db = await openSwChecklistDb();
  if (!db || !snap || !snap.key) return;
  try {
    await swIdbPut(db, SW_SNAPSHOTS_STORE, snap.key, snap);
  } finally {
    try { db.close(); } catch {}
  }
}

async function swDeleteSnapshot(key) {
  const db = await openSwChecklistDb();
  if (!db || !key) return;
  try {
    await swIdbDelete(db, SW_SNAPSHOTS_STORE, key);
  } finally {
    try { db.close(); } catch {}
  }
}

// Handle Notification Clicks:
// - Body tap: focus app + post NOTIFICATION_OPEN, or open deep-link URL on cold start.
// - Action buttons: NEVER focus or open the app; post to open client or queue offline to IndexedDB + update in place silently.
self.addEventListener('notificationclick', event => {
  const rawAction = typeof event.action === 'string' ? event.action.trim() : '';
  const isActionButton = Boolean(rawAction && rawAction !== 'open' && rawAction !== 'tap');
  const isChecklistAction = rawAction === 'tick_next' || rawAction === 'tick_item';
  const notifData = event.notification.data || {};
  const payload = resolveSwPayload(notifData, isActionButton ? rawAction : undefined);
  const entityId = payload.id || notifData.entityId || notifData.taskId || '';
  const taskId = notifData.taskId || (payload.type === 'task' ? entityId : entityId);
  const category = notifData.category || payload.type;
  const scheduledTime = payload.scheduledTime || notifData.scheduledTime || '';
  const tag = event.notification.tag || '';
  const subItemId = typeof notifData.subItemId === 'string' ? notifData.subItemId : undefined;
  const opId = `sw_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  if (!isChecklistAction) {
    event.notification.close();
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async clientList => {
      if (isActionButton) {
        if (clientList && clientList.length > 0) {
          // App is open: forward action silently WITHOUT focusing the window
          const client = clientList[0];
          client.postMessage({
            type: 'NOTIFICATION_ACTION',
            action: rawAction,
            payload,
            opId,
            subItemId,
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

        // App is closed: queue checklist/completion actions in durable IndexedDB outbox without opening the app
        if (isChecklistAction || rawAction === 'done' || rawAction === 'taken') {
          const snapKey = buildSwSnapshotKey(payload.type, payload.id, payload.occurrenceDate);
          const snap = await swGetSnapshot(snapKey);

          if (isChecklistAction && snap && Array.isArray(snap.rows) && snap.rows.length > 0) {
            const idx = subItemId
              ? snap.rows.findIndex(r => r.id === subItemId)
              : snap.rows.findIndex(r => !r.completed);
            if (idx >= 0 && !snap.rows[idx].completed) {
              const targetRow = snap.rows[idx];
              const nextRows = snap.rows.map((r, i) => (i === idx ? { ...r, completed: true } : r));
              const allDone = nextRows.every(r => r.completed);
              await swEnqueueOutbox({
                opId,
                createdAt: Date.now(),
                action: 'tick_item',
                payload: { ...payload, action: 'tick_item' },
                subItemId: targetRow.id,
                expectedUpdatedAt: snap.parentUpdatedAt,
                tag,
              });
              if (allDone) {
                event.notification.close();
                await swDeleteSnapshot(snapKey);
              } else {
                const updatedSnap = { ...snap, rows: nextRows, updatedAt: Date.now() };
                await swPutSnapshot(updatedSnap);
                await self.registration.showNotification(snap.title, {
                  body: buildSwChecklistBody(snap.baseBody, nextRows),
                  icon: '/pwa-192x192.png',
                  badge: '/pwa-192x192.png',
                  tag: tag || snap.tag,
                  renotify: false,
                  silent: true,
                  vibrate: undefined,
                  requireInteraction: false,
                  actions: resolveSwChecklistActions(category, false),
                  data: { ...notifData, payload: { ...payload, action: undefined } },
                });
              }
            } else if (snap.rows.every(r => r.completed)) {
              event.notification.close();
              await swDeleteSnapshot(snapKey);
            }
          } else {
            await swEnqueueOutbox({
              opId,
              createdAt: Date.now(),
              action: rawAction === 'tick_item' ? 'tick_item' : isChecklistAction ? 'tick_next' : rawAction,
              payload,
              subItemId,
              expectedUpdatedAt: snap ? snap.parentUpdatedAt : undefined,
              tag,
            });
            if (rawAction === 'done' || rawAction === 'taken') {
              await swDeleteSnapshot(snapKey);
            }
          }
        }
        return;
      }

      // Body tap: focus existing client + NOTIFICATION_OPEN, or cold-start deep-link URL
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          client.postMessage({
            type: 'NOTIFICATION_OPEN',
            action: 'open',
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
        const url = buildSwDeepLinkUrl(payload, false);
        return self.clients.openWindow(url);
      }
    })
  );
});

