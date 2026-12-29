# External Source Links & Intake Contract (`v1`)

JivanOS is the **single owner** of tasks, events, schedules, reminders, and notifications. External apps (starting with **JivanLekh**) never create notifications or maintain parallel reminders — they send a structured create/update request to JivanOS, which stores an additive `source` back-link on the task or event so users can jump back in one tap.

---

## Transport Decision (Step 0)

| Priority | Transport | Status | Reason |
| :--- | :--- | :--- | :--- |
| **(A)** | Same origin / shared storage | Unavailable | JivanLekh runs on a separate origin/app and cannot read JivanOS `localStorage` (`jivanos_state_v1`). |
| **(B)** | Shared backend / sync layer | Unavailable | JivanOS has no shared live task database or external API; cloud sync vaults are encrypted backup blobs owned by JivanOS. |
| **(C)** | **URL handoff** (`https://jaizm6.github.io/?create=<base64url JSON>&returnUrl=<url>`) | **Active** | Works identically on Web, installed PWA, Android APK, and Desktop with zero new backend auth/secrets. |

> **Status Feedback Limitation (Transport C):** Because URL handoff is one-way, JivanOS does **not** currently emit a live status feed back to JivanLekh when a linked task is completed, edited, rescheduled, or deleted. When a shared backend/storage layer (A/B) is introduced later, the same `src/utils/externalIntake.ts` contract will carry status events (`{ v: 1, idempotencyKey, taskId, status, due, updatedAt }`).

---

## Hosting (GitHub Pages PWA)

- **Hosting**: Free **GitHub Pages** from a **public repository** (`jaizm6.github.io`), deployed by `.github/workflows/pages.yml` after `scripts/scanDist.mjs` verifies `dist/` contains zero secret patterns.
- **Root Path**: Served strictly from `/` (`vite base: '/'`, manifest `id` / `start_url` / `scope` = `'/'`, service worker `/sw.js` with `scope: '/'`, plus `.nojekyll` and `404.html`).
- **Origins** (`src/config/appOrigins.ts`):
  - **JivanOS**: `https://jaizm6.github.io`
  - **JivanLekh**: `https://jivanlekh.github.io`
- **Install as PWA**: Open `https://jaizm6.github.io` in Chrome/Edge/Safari and install to Home Screen / Desktop for offline standalone launch and background notification routing.
- **Exact Cross-App Link Formats**:
  - Create / update from JivanLekh: `https://jaizm6.github.io/?create=<base64url-utf8-json>&returnUrl=<percent-encoded-url>`
  - Open linked item by `idempotencyKey`: `https://jaizm6.github.io/?open=source:<percent-encoded idempotencyKey>`
  - Return back to JivanLekh: `https://jivanlekh.github.io/...` (exact scheme + host + port match in `EXTERNAL_SOURCE_RETURN_URL_ALLOWLIST`)

---

## Data Model (`ExternalSourceV1`)

Stored as optional, additive fields on both `TaskItem` and `ScheduleItem`:

```json
{
  "source": {
    "v": 1,
    "app": "jivanlekh",
    "kind": "note",
    "refId": "note_abc123",
    "subRefId": "blk_42",
    "title": "Q2 Launch Checklist",
    "url": "https://jivanlekh.app/notes/note_abc123#blk_42"
  },
  "idempotencyKey": "jivanlekh:note_abc123:blk_42"
}
```

| Field | Type | Required | Constraints |
| :--- | :--- | :--- | :--- |
| `v` | `1` | Yes | Exact integer `1`. Other values fail with `UNSUPPORTED_VERSION`. |
| `app` | `string` | Yes | `1..48` chars, lowercase `[a-z0-9._-]+`. |
| `kind` | `string` | Yes | `1..32` chars, lowercase `[a-z0-9._-]+` (e.g. `"note"`, `"page"`). |
| `refId` | `string` | Yes | `1..128` chars, `[a-zA-Z0-9._:@/-]+`. |
| `subRefId` | `string` | No | `1..128` chars, `[a-zA-Z0-9._:@/-]+` (e.g. block/paragraph ID). |
| `title` | `string` | Yes | `1..160` chars, plain text (no HTML, scripts, or control chars). |
| `url` | `string` | Yes | `<= 1024` chars; `https:`, `http:`, or strict custom app scheme (`jivanlekh://...`). Blocks `javascript:`, `data:`, `vbscript:`, `file:`, `blob:`, `about:`, and embedded credentials. |

Preservation rules:
- Existing tasks/events without `source` behave identically.
- `source` is preserved on **edit**, **duplicate** (`duplicateTaskKeepingSource` keeps `source` and clears `idempotencyKey` so the clone won't collide), **recurring advance**, **archive/restore**, **task ↔ event conversion**, and **JSON backup/import**.

---

## Intake Payload (`ExternalIntakePayloadV1`)

Single source of truth: `src/utils/externalIntake.ts`

```json
{
  "v": 1,
  "idempotencyKey": "jivanlekh:note_abc123:blk_42",
  "title": "Send Q2 launch deck",
  "notes": "Include updated timeline and KPI slide.",
  "due": {
    "date": "2026-05-20",
    "time": "14:30"
  },
  "priority": "high",
  "reminders": {
    "type": "notification",
    "timing": "10m"
  },
  "checklist": ["Verify figures", "Export PDF"],
  "source": {
    "v": 1,
    "app": "jivanlekh",
    "kind": "note",
    "refId": "note_abc123",
    "subRefId": "blk_42",
    "title": "Q2 Launch Checklist",
    "url": "https://jivanlekh.app/notes/note_abc123#blk_42"
  }
}
```

### Field Table

| Field | Type | Required | Constraints |
| :--- | :--- | :--- | :--- |
| `v` | `1` | Yes | Exact integer `1`. |
| `idempotencyKey` | `string` | Yes | `1..320` chars, `[a-zA-Z0-9._:@/-]+`. Recommended format: `<app>:<refId>` or `<app>:<refId>:<subRefId>`. Same key updates the existing item instead of creating a duplicate. |
| `title` | `string` | Yes | `1..200` chars, plain text (no HTML/scripts/control chars). |
| `notes` | `string` | No | `<= 5000` chars, plain text (newlines/tabs allowed; no HTML/scripts). |
| `due.date` | `string` | No | Strict calendar `YYYY-MM-DD`. Defaults to today (local date). |
| `due.time` | `string` | No | `HH:mm` (24-hour). |
| `due.start` / `due.end` | `string` | No | `HH:mm` (24-hour); `end` requires `start` and `end > start`. |
| `due.isAllDay` | `boolean` | No | Explicit all-day flag. |
| `priority` | `string` | No | `high` \| `medium` \| `low` \| `P1` \| `P2` \| `P3` \| `P4`. |
| `quadrant` | `string` | No | `urgent_important` \| `not_urgent_important` \| `urgent_not_important` \| `not_urgent_not_important` \| `neither`. |
| `reminders.type` | `string` | No | `none` \| `notification` \| `alarm`. |
| `reminders.timing` | `string` | No | `on_time` \| `5m` \| `10m` \| `15m` \| `30m` \| `1h` \| `1d`. |
| `checklist` | `string[]` | No | Max **50** items; each `<= 300` chars, plain text. Imported as subtasks on tasks (or appended as `☐` lines on event notes). |
| `source` | `ExternalSourceV1` | Yes | See table above. |

### Task vs. Event Rule
Mirrors `src/components/tasks/TaskForm.tsx` (`isTimelineBlock = Boolean(startTime && endTime)`):
- **`due` has both `start` and `end`** → creates/updates a **Schedule Event** (`addScheduleItem` / `updateScheduleItem`).
- **Otherwise** (`date` only, `date + time`, or omitted) → creates/updates a **Task** (`addTask` / `updateTask`).

---

## URL Handoff Format (Transport C)

```text
https://jaizm6.github.io/?create=<base64url-utf8-json>&returnUrl=<percent-encoded-url>
```

- **Max query length**: `4096` chars (`MAX_EXTERNAL_CREATE_URL_LENGTH`). Oversize URLs are rejected with `URL_TOO_LONG`.
- **Encoding**: UTF-8 JSON encoded as unpadded base64url (`+` → `-`, `/` → `_`, strip `=`).
- **`returnUrl` allow-list** (single config constant `EXTERNAL_SOURCE_RETURN_URL_ALLOWLIST` in `src/utils/externalIntake.ts`):
  - `https://jivanlekh.github.io`
  - `https://jivanlekh.app`
  - `https://www.jivanlekh.app`
  - `https://jivanlekh.web.app`
  - `https://jivanlekh.firebaseapp.com`
  - `http://localhost:3001`
  - `http://localhost:5173`
  - `http://localhost:5174`
  - `jivanlekh://`
- **Confirmation UX**: JivanOS strips `?create=` / `?returnUrl=` from the address bar on load, displays a confirmation sheet (`"Add task from <app>?"` / `"Add event from <app>?"`) with a one-tap **Add** button, then shows a toast and (when `returnUrl` matched the allow-list) a **"Back to <app>"** link button.
- Nothing in the payload is ever executed as code or injected as HTML.

### JavaScript Example (JivanLekh Sender)

```ts
function encodeCreatePayload(payload: object): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const create = encodeCreatePayload({
  v: 1,
  idempotencyKey: 'jivanlekh:note_abc123:blk_42',
  title: 'Send Q2 launch deck',
  due: { date: '2026-05-20', time: '14:30' },
  priority: 'high',
  checklist: ['Verify figures', 'Export PDF'],
  source: {
    v: 1,
    app: 'jivanlekh',
    kind: 'note',
    refId: 'note_abc123',
    subRefId: 'blk_42',
    title: 'Q2 Launch Checklist',
    url: 'https://jivanlekh.app/notes/note_abc123#blk_42',
  },
});

const returnUrl = encodeURIComponent('https://jivanlekh.github.io/notes/note_abc123');
const handoffUrl = `https://jaizm6.github.io/?create=${create}&returnUrl=${returnUrl}`;
```

---

## Error Codes

| Code | Meaning |
| :--- | :--- |
| `UNSUPPORTED_VERSION` | `v` or `source.v` is not `1`. |
| `INVALID_PAYLOAD` | Payload is not an object or a scalar field (title/notes/priority/quadrant/reminders) has an invalid type or length. |
| `MISSING_TITLE` | `title` is missing or whitespace-only. |
| `INVALID_SOURCE` | `source` object or one of `app`, `kind`, `refId`, `subRefId`, `title` is invalid. |
| `INVALID_URL` | `source.url` is malformed or uses a disallowed scheme. |
| `INVALID_RETURN_URL` | `returnUrl` origin/scheme is not in `EXTERNAL_SOURCE_RETURN_URL_ALLOWLIST`. |
| `INVALID_IDEMPOTENCY_KEY` | `idempotencyKey` is missing, too long, or has disallowed characters. |
| `INVALID_DUE` | Invalid date (`YYYY-MM-DD`), invalid time (`HH:mm`), `end` without `start`, or `end <= start`. |
| `INVALID_CHECKLIST` | Not a string array, > 50 items, or an item exceeds 300 chars. |
| `UNSAFE_CONTENT` | HTML tags, `<script>`, inline event handlers, dangerous URI schemes, or control characters detected. |
| `URL_TOO_LONG` | Query string exceeds `4096` chars. |
| `MALFORMED_ENCODING` | `create` parameter is empty, invalid base64url/UTF-8, or invalid JSON. |
| `NOT_FOUND` | `updateFromExternal` called for an `idempotencyKey` with no existing item. |

---

## Opening a linked item from the source app

Because Transport (C) is one-way, the source app already knows the `idempotencyKey` it sent and can deep-link back into JivanOS without needing JivanOS's internal task/event `id`.

```text
https://jaizm6.github.io/?open=source:<percent-encoded idempotencyKey>
```

Example:

```text
https://jaizm6.github.io/?open=source:jivanlekh%3Anote_abc123%3Alk_x1
```

Behaviour:
- **Validation**: `idempotencyKey` must match the intake rule (`1..320` chars, `[a-zA-Z0-9._:@/-]+`). Invalid or oversize keys are safely ignored.
- **Resolution order**: Searches `TaskItem.idempotencyKey` first, then `ScheduleItem.idempotencyKey`.
- **When found**: Behaves identically to `open=task:<id>` or `open=schedule:<id>` (switches tab, clears hiding filters, expands/opens item, scrolls into view with a brief highlight respecting `prefers-reduced-motion`, handles archived/completed items and recurring `date` occurrences).
- **When not found** (deleted or never confirmed): Opens the **Tasks** list and shows the toast `"That linked item isn't in JivanOS (it may have been deleted or never added)"`.
- **Lifecycle & ordering**: Handled on cold start, foreground, and background resume (`pageshow`, `popstate`, `visibilitychange`, optional Capacitor `appUrlOpen`), deduplicated so a single tap navigates once only. When `?create=` and `?open=` appear in the same URL, `?create=` is always handled first and `?open=` runs after the confirm sheet settles.
- **Android shell note (device-only)**: Receiving `https://jaizm6.github.io/?open=...` links directly inside the Capacitor Android app requires verified Android App Links (`assetlinks.json` hosted on the JivanOS origin + matching `autoVerify` intent-filter); this cannot be verified in a headless sandbox and is listed as device-only unverified in `docs/PROGRESS.md`.

---

## Versioning Rules

- Always set `"v": 1` on both the intake payload and `source`.
- Backward-compatible additions (new optional fields) remain on `v: 1`.
- Breaking changes (renamed/removed required fields or changed semantics) must bump to `v: 2` while retaining `v: 1` validation until all senders migrate.
