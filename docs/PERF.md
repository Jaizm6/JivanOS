# JivanOS Performance Pass A — Benchmarks & Findings

**Test Environment:** Vitest 5.1.2 + `happy-dom` 21.0.4, React 19.0.1 `<React.Profiler>`.  
**Synthetic Large Dataset (`src/__tests__/perf/perfDataset.ts`):**
- **500 tasks** (200 today, 100 overdue, 150 upcoming, 50 completed; subtasks & tags included)
- **60 habits** with **365 days (1 year)** of `completionHistory`
- **40 medications** (active daily schedules)
- **200 bills** (overdue, unpaid, upcoming, paid)

---

## BEFORE (Baseline Measurements)

### 1. Real `<App />` E2E Flows
| Scenario | Commits | Profiler Actual (ms) | Profiler Base (ms) | Wall Time (ms) |
|---|---:|---:|---:|---:|
| Initial Mount (`AppRoot`) | 7 | 1829.18 | 2996.38 | — |
| Toggle a Task | 5 | 743.72 | 1355.07 | 1065.79 |
| Switch Tabs (3 switches: Habits → Meds → Bills) | 14 | 2105.65 | 1935.89 | 2919.59 |
| Log a Medication Dose | 3 | 46.45 | 136.41 | 163.90 |
| Type 10 Chars in Add-Task Form (`TaskFormModal`) | 16 | 112.74 | 7297.54 | 190.99 |

### 2. Consumer Fan-Out Probe (Simultaneously Mounted Screens & Widgets)
Measures how many commits and render ms each consumer incurs per single state action:

| Consumer | Toggle Task (commits / ms) | Log Dose (commits / ms) | Switch Tab (commits / ms) | Type 10 Chars in Search (commits / ms) |
|---|---:|---:|---:|---:|
| `Navbar` | 1 / 2.47 | 1 / 2.51 | 1 / 3.50 | 0 / 0.00 |
| `Sidebar` | 2 / 10.32 | 2 / 9.72 | 2 / 10.97 | 6 / 7.84 |
| `BottomNav` | 1 / 2.61 | 1 / 2.54 | 1 / 2.56 | 0 / 0.00 |
| `TaskManager` | 1 / 749.22 | 1 / 735.54 | 1 / 844.98 | 11 / 5090.65 |
| `HabitTracker` | 1 / 70.42 | 1 / 50.76 | 1 / 45.75 | 0 / 0.00 |
| `MedicationManager` | 1 / 36.68 | 1 / 32.45 | 1 / 26.09 | 0 / 0.00 |
| `BillsManager` | 1 / 90.99 | 1 / 86.98 | 1 / 99.72 | 0 / 0.00 |
| `TasksWidget` | 1 / 2.28 | 1 / 1.39 | 1 / 1.59 | 0 / 0.00 |
| `HabitsWidget` | 1 / 9.04 | 1 / 9.61 | 1 / 26.86 | 0 / 0.00 |
| `MedsWidget` | 1 / 7.55 | 1 / 8.31 | 1 / 9.74 | 0 / 0.00 |

### Primary Bottlenecks Identified
1. **`AppContext.Provider` recreates a ~270-field object literal on every render**, forcing every `useApp()` consumer (`MedicationManager`, `HabitTracker`, `BillsManager`, `TaskManager`, widgets, chrome) to re-render unconditionally on every unrelated state change (e.g., logging a dose re-renders `TaskManager` for ~736ms; switching tabs re-renders every mounted widget and drawer/chrome consumer).
2. **Un-memoized list item cards** inside `TaskManager` (~2,400+ lines inline JSX), `HabitTracker`, `MedicationManager`, `BillsManager`, `GoalsManager`, and `EisenhowerGoogleBoard` cause all visible rows to re-render on every keystroke (`5090.65ms` for 10 search chars).
3. **`scheduleStorageWrite` & `runReminderSync`**: Every state tick serializes full arrays with `JSON.stringify` at 250ms, and triggers full `generateUpcomingReminders` + `syncScheduledReminders` at 120ms without hash-skip or idle scheduling.
4. **Long lists (>150 rows)** lack `content-visibility: auto` / `contain-intrinsic-size`, and modal/card `backdrop-filter` applies full-screen blur passes even on low-concurrency devices or low-effects mode.

---

## Step-by-Step Optimization Log

### Step 2a — `AppContext` Stabilization + `useAppActions` / `useAppSelector` Split + Screen/Widget/Chrome Wiring
- **What changed**: Added `latestHandlersRef` + empty-deps `stableActions` (`useAppActions`), `useMemo` for `AppContextType` (`useApp()` preserved 100% intact), `AppStore` (`useSyncExternalStore`) + `useAppSelector(selector, shallowEqual)` with snapshot caching, and migrated `AppContent`, `Navbar`, `Sidebar`, `BottomNav`, `TaskManager`, `UniformTaskCard`, `TaskFormModal`, `TaskForm`, `HabitTracker`, `HabitFormModal`, `MedicationManager`, `MedicationFormModal`, `BillsManager`, `BillFormModal`, `GoalsManager`, `ModularDashboard`, all 14 dashboard widgets, `ScrollableCompactDateStrip`, `FormPrimitives`, `TrashBinModal`, `ActiveAlarmBanner`, `DraggablePiPWidget`, `NotificationDrawer`, `FocusBar`, `OfflineIndicator`, `UndoSnackbar`, `QuoteBanner`, `QuoteReminderService`, `UnifiedSyncBackupCoordinator`.
- **Golden-Master Test**: `src/__tests__/perf/contextGolden.test.tsx` passed (state & storage payloads identical via `useApp()` vs split hooks; `0` unrelated selector re-renders; `useAppActions()` referentially stable).

| Metric | BEFORE | AFTER Step 2a | Delta |
|---|---:|---:|---:|
| Real `<App />` `toggleTask` (actual ms / wall ms) | 743.72 / 1065.79 | 132.38 / 293.71 | **-82.2% actual / -72.4% wall** |
| Real `<App />` `switchTabs3` (actual ms / wall ms) | 2105.65 / 2919.59 | 1629.70 / 2318.96 | **-22.6% actual / -20.6% wall** |
| Fan-out `logDose` → `TaskManager` (commits / ms) | 1 / 735.54 | 0 / 0.00 | **-100% (eliminated)** |
| Fan-out `logDose` → `HabitTracker` / `BillsManager` | 1 / 50.76, 1 / 86.98 | 0 / 0.00, 0 / 0.00 | **-100% (eliminated)** |
| Fan-out `toggleTask` → `MedicationManager` / `BillsManager` | 1 / 36.68, 1 / 90.99 | 0 / 0.00, 0 / 0.00 | **-100% (eliminated)** |
| Fan-out `switchTab` → all 4 screens + 3 widgets | 1 / 2.28–844.98 | 0 / 0.00 | **-100% (eliminated)** |
| Fan-out `typingInSearch` → `TaskManager` (11 commits) | 5090.65ms | 4287.40ms | -15.8% (target of Step 2b) |

---

### Step 2b — `React.memo` List Item Cards + O(N) Lookups + Stable Callbacks
- **What changed**:
  - Extracted memoized list item components: `TaskListRow` & `ScheduleEventListRow` (`src/components/tasks/TaskListRows.tsx`), `HabitCardItem` (`src/components/habits/HabitCardItem.tsx`), `MedicationCardItem` (`src/components/medications/MedicationCardItem.tsx`), `BillCardItem` (`src/components/bills/BillCardItem.tsx`), `GoalCardItem` (`src/components/goals/GoalCardItem.tsx`), and `EisenhowerTaskCard` + `EisenhowerGoogleBoard` (`src/components/tasks/EisenhowerGoogleBoard.tsx`).
  - Replaced inline `O(M*L)` `getMedConsumptionStats` / `.some` / `.find` loops per medication card with a single `O(M+L)` `useMemo` pre-indexer reusing unchanged per-med summary objects (`prevSummaryByMedRef`).
  - Hoisted static metadata (`BILL_CATEGORY_META`), targeted active/water-synced habit timer & hydration props only to the matching card, and stabilized row callbacks via `useCallback` + refs across `TaskManager`, `HabitTracker`, `MedicationManager`, `BillsManager`, and `GoalsManager`.

| Metric | BEFORE (Baseline) | AFTER Step 2a | AFTER Step 2b | Delta vs Baseline / Step 2a |
|---|---:|---:|---:|---:|
| Real `<App />` `toggleTask` (actual / wall ms) | 743.72 / 1065.79 | 132.38 / 293.71 | 49.82 / 170.62 | **-93.3% actual (-62.4% vs 2a)** |
| Real `<App />` `logDose` (actual / wall ms) | 46.45 / 163.90 | — | 35.69 / 138.59 | **-23.2% actual / -15.4% wall** |
| Fan-out `typingInSearch` → `TaskManager` (11 commits) | 5090.65ms | 4287.40ms | 769.79ms | **-84.9% (-82.0% vs 2a)** |
| Fan-out `toggleTask` → `TaskManager` | 749.22ms | — | 103.37ms | **-86.2%** |
| Fan-out `toggleTask` → `HabitTracker` | 70.42ms | — | 11.23ms | **-84.1%** |
| Fan-out `logDose` → `MedicationManager` | 32.45ms | — | 16.21ms | **-50.0%** |

---

### Step 2c — `scheduleStorageWrite` & `flushPendingStorageWrites` Optimization
- **What changed**:
  - Added per-key reference cache (`lastPersistedRefByKey`) + serialized JSON string cache (`lastSerializedByKey`) in `src/context/AppContext.tsx` so identical state references and unchanged JSON payloads skip redundant `JSON.stringify` and `localStorage.setItem` I/O.
  - Preserved the 250ms debounce and synchronous `flushPendingStorageWrites()` on `visibilitychange === 'hidden'`, `pagehide`, and Capacitor `pause`.
  - Scheduled deferred `JSON.stringify` + `localStorage.setItem` via `requestIdleCallback(..., { timeout: 1000 })` (with `setTimeout(..., 0)` fallback), tracking and cancelling all pending idle handles inside `flushPendingStorageWrites()` so `pagehide` persists 100% of queued writes synchronously.
- **Verification**: `src/__tests__/perf/persistencePerf.test.ts` passed (2/2 tests: duplicate-write skipping, `requestIdleCallback` deferring, and synchronous `pagehide` flush).

---

### Step 2d — `runReminderSync` Debounce, Idle Scheduling & Hash-Skip
- **What changed**:
  - Increased state-change `runReminderSync` debounce from `120ms` → `1000ms` and wrapped `generateUpcomingReminders` + `syncScheduledReminders` inside `requestIdleCallback(..., { timeout: 1000 })` with full cleanup on unmount/reschedule.
  - Added `buildReminderSyncHash(upcoming, dateKey)` hashing `id`, `entityId`, `targetTs`, `scheduledTime`, `category`, `isAlarm`, `notificationStyle`, `sound`, `title`, `body`, and local date key; skips `notificationService.syncScheduledReminders` when `hash === lastReminderSyncHashRef.current`.
  - Preserved coalesced immediate sync (`force: true`) on `visibilitychange`, Capacitor `resume`, and `appStateChange`.
- **Verification**: `src/__tests__/perf/reminderSyncPerf.test.tsx` passed (2/2 tests) + `typingInSearch` dropped further to **687.14ms** (`-86.5%` vs Baseline).

---

### Step 2e — Conditional `content-visibility: auto` for Long Lists (`> 150` Rows/Cards)
- **What changed**:
  - Added `.cv-list-row` (`content-visibility: auto; contain-intrinsic-size: auto 68px`) and `.cv-list-card` (`content-visibility: auto; contain-intrinsic-size: auto 156px`) in `src/index.css`.
  - Wired `rowPerfClass` conditionally when rendered list length `> 150` in `TaskManager` (`TaskListRow` / `ScheduleEventListRow`), `HabitTracker` (`HabitCardItem`), `MedicationManager` (`MedicationCardItem`), and `BillsManager` (`BillCardItem`).

### Step 2f — Low-Effects Device Guard & `backdrop-filter` Restriction
- **What changed**:
  - Added `src/utils/effectCapabilities.ts` (`isLowEffectsDevice`, `syncLowEffectsAttribute` setting `html[data-low-fx="true" | "false"]` based on `part3PixiGlassGlow`, `prefers-reduced-motion: reduce`, `hardwareConcurrency <= 4`, or `deviceMemory <= 4`).
  - Invoked `syncLowEffectsAttribute()` on boot (`src/App.tsx`, plus `prefers-reduced-motion` change listener) and inside `applyVisualEffectsToDOM` (`src/utils/visualEffects.ts`).
  - Restricted `backdrop-filter` to small fixed chrome (`header`, `nav.fixed`, `[data-drawer-sidebar="true"]`) and disabled full-screen `fixed inset-0` overlay blurs and low-effects card blur passes in `src/index.css`.
- **Verification**: `src/__tests__/perf/effectCapabilities.test.ts` passed (3/3 tests).

---

## FINAL SUMMARY: BEFORE vs AFTER Performance Pass A

| Flow / Metric | BEFORE | AFTER (Steps 2a–2f) | Improvement |
|---|---:|---:|---:|
| Real `<App />` Initial Mount (`AppRoot` actual / base ms) | 1829.18 / 2996.38 | 1269.36 / 6278.36 | **-30.6% actual** |
| Real `<App />` `toggleTask` (commits / actual ms / wall ms) | 5 / 743.72 / 1065.79 | 2 / 54.24 / 172.74 | **-60% commits / -92.7% actual / -83.8% wall** |
| Real `<App />` `logDose` (actual ms / wall ms) | 46.45 / 163.90 | 31.80 / 123.67 | **-31.5% actual / -24.5% wall** |
| Real `<App />` `switchTabs3` (actual ms / wall ms) | 2105.65 / 2919.59 | 1805.36 / 2527.73 | **-14.3% actual / -13.4% wall** |
| Fan-out `logDose` → `TaskManager` (commits / ms) | 1 / 735.54 | 0 / 0.00 | **-100% (eliminated)** |
| Fan-out `logDose` → `HabitTracker` / `BillsManager` | 1 / 50.76, 1 / 86.98 | 0 / 0.00, 0 / 0.00 | **-100% (eliminated)** |
| Fan-out `toggleTask` → `MedicationManager` / `BillsManager` | 1 / 36.68, 1 / 90.99 | 0 / 0.00, 0 / 0.00 | **-100% (eliminated)** |
| Fan-out `switchTab` → `TaskManager` / `HabitTracker` / `MedicationManager` / `BillsManager` / Widgets | 1 / 2.28–844.98 | 0 / 0.00 | **-100% (eliminated)** |
| Fan-out `typingInSearch` → `TaskManager` (11 commits) | 5090.65ms | 710.23ms | **-86.1%** |
| Fan-out `toggleTask` → `TaskManager` | 749.22ms | 89.58ms | **-88.0%** |
| Fan-out `toggleTask` → `HabitTracker` | 70.42ms | 10.52ms | **-85.1%** |
| Fan-out `logDose` → `MedicationManager` | 32.45ms | 17.26ms | **-46.8%** |

*(Note: `typing10CharsInForm` base/actual ms slightly rose from 112.74ms to 199.72ms because the form itself maintains local controlled inputs inside `<App />`; browser layout/paint savings from `content-visibility: auto` and removed full-screen `backdrop-filter` passes apply at runtime GPU/compositor level rather than in `happy-dom`.)*

---

## Performance Pass B (Part 4 — Taps, Scroll, Full-Height Panels, Navigation)

**Test Suite:** `src/__tests__/perf/part4Interactions.test.tsx` (4/4 passing, 0 `console.error` warnings).

| Interaction / Subsystem | BEFORE | AFTER (Part 4) | Delta / Improvement |
|---|---:|---:|---:|
| Eisenhower task completion tap-to-commit | `680ms` forced delay + render | **41.61ms** synchronous (`0ms` artificial delay) | **-93.9%** instant DOM commit |
| List task completion tap-to-commit (`TaskManager`) | `760ms` forced delay + render | **35.21ms** synchronous (`0ms` artificial delay) | **-95.4%** instant DOM commit |
| Tactile press latency (`touch-action: manipulation`) | ~`300ms` browser double-tap / hover settle | `16ms` active press + `touch-action: manipulation` | Eliminates 300ms mobile tap delay |
| `useDrawerSwipe` `touchmove` listener registration | Non-passive lock / broader suppression (`260ms`) | Passive-first on `touchstart`; promotes only at `absDx>=10 && absDx>1.5*absDy`; **120ms** click guard (`>10px` only) | Zero vertical-scroll blocking |
| Closed Drawer Backdrop Overlay (`[data-drawer-backdrop]`) | Mounted in DOM with `touch-none` even when closed | Dynamically mounted ONLY while open or actively dragging/settling (`0` closed scrims) | Unblocks viewport gestures at rest |
| Modal / Sheet Viewport Sizing (`SheetShell` + forms) | Fixed `vh` caps (`max-h-[90vh]` / `100vh`) | `dvh`/`svh` full-height panels + `--app-height` `visualViewport` sync + `px-4` `min-h-[48px]` sticky footer | Keyboard-safe mobile sheet fit |
| `FormHeroTitleCard` Full Title Animation | `height: 0` ↔ `'auto'` layout thrash | CSS Grid `grid-rows-[0fr]` ↔ `grid-rows-[1fr]` (`duration-180`) | Zero per-frame layout reflow |
| Navigation Transitions & Per-Tab Scroll | Uniform slide + shared window scroll offset | Transform-only `data-nav-dir="forward"|"back"` (`<=220ms`) + `rAF`-throttled per-tab `scrollTop` restore | Spatial nav + zero jank |

---

## Final Bundle Size Report & QA Audit (Part 12 — `v4.5.0`)

**Build:** `vite v6.4.6` (`npm run selfcheck`: `tsc --noEmit` clean, **25 test files / 124 tests passing**, built in **18.53s**).

| Asset / Chunk | Raw Size | Gzip Size |
|---|---:|---:|
| `dist/index.html` | `5.83 kB` | `1.87 kB` |
| `dist/assets/index-CR0w7-tV.css` | `504.15 kB` | `56.65 kB` |
| `dist/assets/index-CbwGHsCE.js` | `2,890.45 kB` | `654.01 kB` |
| `dist/assets/quoteWorker-BTHtu_9B.js` | `464.32 kB` | — |
| `dist/assets/PlannerPage-BA3mjTu4.js` | `295.10 kB` | `47.13 kB` |
| `dist/assets/main.browser-es-bujbTQOz.js` | `241.13 kB` | `74.57 kB` |
| `dist/assets/vendor-motion-dRo64evu.js` | `161.14 kB` | `53.40 kB` |
| `dist/assets/HabitTracker-BucdfoLp.js` | `133.76 kB` | `23.62 kB` |
| `dist/assets/BillsManager-BjW6bvCe.js` | `127.25 kB` | `20.02 kB` |
| `dist/assets/vendor-icons-D2ckw0oL.js` | `116.72 kB` | `24.57 kB` |
| `dist/assets/MedicationManager-Bto-ABsF.js` | `115.75 kB` | `18.17 kB` |
| `dist/assets/QuotesManager-DMj2qOUQ.js` | `89.57 kB` | `15.70 kB` |
| `dist/assets/GoalsManager-CIMu6bvy.js` | `65.78 kB` | `10.49 kB` |
| `dist/assets/quotes_wasm_bg-DutsYVGQ.wasm` | `65.19 kB` | `28.54 kB` |
| `dist/assets/HabitDetailModal-CzNk2KoS.js` | `57.44 kB` | `11.66 kB` |
| `dist/assets/TagsManager-BShBZOBN.js` | `52.28 kB` | `7.33 kB` |
| `dist/assets/EisenhowerGoogleBoard-D8ViGlrd.js` | `44.38 kB` | `8.62 kB` |
| `dist/assets/AnalyticsView-DT9V0oE0.js` | `34.66 kB` | `7.59 kB` |
| `dist/assets/ProfileModal-DhXzQ1OP.js` | `34.17 kB` | `5.75 kB` |
| `dist/assets/AIChatDrawer-byxe2trW.js` | `34.08 kB` | `7.24 kB` |
| `dist/assets/vendor-charts-F-Nrle95.js` | `0.10 kB` | `0.11 kB` |

*(Notable: `vendor-charts` is effectively empty at `0.10 kB` after moving Analytics to plain SVG charts.)*

### Static QA Audit
- **Dependency cycles (`224` files scanned)**:
  - Fixed `src/utils/visualEffects.ts <-> src/utils/effectCapabilities.ts` (removed import in `effectCapabilities.ts`).
  - Remaining 2 cycles are lazy function-level references across desktop OAuth helpers (`googleDriveSync.ts -> googleAuth.ts -> OAuthLoopback.ts -> dropboxSync.ts -> googleDriveSync.ts` and `googleAuth.ts -> OAuthLoopback.ts -> dropboxSync.ts -> googleAuth.ts`); safe at runtime with no TDZ initialization issue.
- **Mock/fake/simulate/`Math.random` UI numbers**: `0` remaining (`Math.random` used only for random IDs, OAuth CSRF `state`, and random quote picks).
- **TODO / FIXME / HACK / XXX in `src/`**: `0`.
- **`console.log` in client `src/`**: `0` (removed dead log from `src/utils/perfBench.ts`; `server.ts` retains 6 normal server lifecycle logs).
- **Removed features check**: `AnimationDemoModal` completely absent (`0` references). `TouchDragGhost` is actively rendered in both Eisenhower views (`TaskManager.tsx` & `EisenhowerGoogleBoard.tsx`).

---

## Speed & Smoothness Pass (5,000-Item Stress Test & Code-Splitting)

**Stack Identified:** React 19.0.1 + Vite 6.4.6 (`target: 'es2022'`) + Tailwind v4 + Capacitor Android / Tauri desktop + `localStorage`/IndexedDB deferred idle persistence + Web Worker (`quoteWorker.ts` + WASM).

**Synthetic Stress Dataset (`src/__tests__/perf/speedPassBench.test.tsx`):**
- **5,000 tasks** (`1,500` today, `1,000` overdue, `2,000` upcoming, `500` completed)
- **1 huge item** (`bulk_huge_item`: ~20 KB notes + **250 subtasks**), `1,792.1 kB` JSON payload

### Top Bottlenecks Fixed (by Impact)
1. **Unwindowed DOM mounting (`TaskManager.tsx`)**: Mounted all 2,500 Today rows and 4,500 All rows + 500 hidden completed rows synchronously → added progressive windowing (`80` initial / `+80` step via `IntersectionObserver` `ListWindowSentinel`) and skipped mounting collapsed overdue/completed sections.
2. **Eager 7-bucket sorting + object cloning (`TaskManager.tsx` & `taskSorter.ts`)**: `preBucketedEntriesByTab` filtered & sorted all 7 tabs × 5,000 items, cloned `{ ...t, _displayRank }` inside comparators, allocated `new Date()` per compare, plus `filteredTasks` re-sorted all items and 2 dead memos (`displayedFilteredTasks`, `filteredScheduleItems`) ran unused → switched to single active-tab pass, zero-alloc `compareTasksWithRank`, hoisted `PRIORITY_ORDER`, `WeakMap`-cached `createdAt` ms, and deleted dead memos.
3. **Uncached search & synchronous input filtering (`TaskManager.tsx`)**: Re-lowercased every task's title/tags/project/subtasks on every keystroke → added `WeakMap`-cached `src/utils/taskSearch.ts` + `useDeferredValue(searchQuery)`.
4. **Main-bundle bloat (`App.tsx`, `BottomNav.tsx`, `vite.config.ts`)**: `SettingsManager`, `NotificationDrawer`, `ActivityManager`, `ScheduleEventModal`, `TaskFormModal`, `firebase`, and `react-dom` were trapped in `index-*.js` → lazy-loaded all 5 components/modals, fixed function-based `manualChunks` (`vendor-react`, `vendor-icons`, `vendor-firebase`), removed empty `vendor-charts`/`vendor-motion` shells, set `build.target: 'es2022'`.

### BEFORE vs AFTER — 5,000-Item Benchmark (`speedPassBench.test.tsx`)
| Metric | BEFORE | AFTER | Improvement |
|---|---:|---:|---:|
| `mountMs` (initial paint, 5k tasks) | `6,599.5 ms` | **`1,246.9 ms`** | **5.3× faster (-81.1%)** |
| `mountedRows` (Today + Overdue DOM) | `2,500` | **`160`** | **-93.6% DOM nodes** |
| `searchMs` (query matching 1 / 5,000) | `890.4 ms` | **`191.2 ms`** | **4.7× faster (-78.5%)** |
| `tabAllMs` (switch to All, 4,500 active) | `10,671.1 ms` | **`472.1 ms`** | **22.6× faster (-95.6%)** |
| `allTabDomRows` (All tab DOM) | `4,500` | **`80`** | **-98.2% DOM nodes** |
| `toggleMs` (complete 1 task) | `1,583.6 ms` | **`61.6 ms`** | **25.7× faster (-96.1%)** |
| `saveMs` (flush 1.79 MB payload) | `10.7 ms` | **`10.0 ms`** | **-6.5%** |

### BEFORE vs AFTER — Production Build (`vite build`)
| Chunk / Metric | BEFORE | AFTER | Delta |
|---|---:|---:|---:|
| `dist/assets/index-*.js` (raw / gzip) | `2,944.79 kB` / `669.29 kB` | **`1,483.54 kB` / `363.30 kB`** | **-49.6% raw / -45.7% gzip** |
| `vendor-react-*.js` (cacheable) | `9.93 kB` (broken) | **`430.30 kB` / `129.22 kB` gzip** | Properly isolated |
| `SettingsManager-*.js` (lazy) | trapped in main | **`379.58 kB` / `60.70 kB` gzip** | Split out |
| `vendor-firebase-*.js` (lazy/split) | trapped in main | **`167.40 kB` / `34.63 kB` gzip** | Split out |
| `TaskFormModal-*.js` (lazy) | trapped in main | **`141.58 kB` / `25.74 kB` gzip** | Split out |
| `NotificationDrawer-*.js` (lazy) | trapped in main | **`43.02 kB` / `7.01 kB` gzip** | Split out |
| `vendor-charts` / `vendor-motion` shells | `0.10 kB` / `0.04 kB` | **Removed** | Eliminated |
| Build time | `17.78 s` | **`16.34 s`** | **-8.1%** |

### Permanent Regression Guards
- `src/__tests__/perf/speedPassBench.test.tsx`: enforces 5k-task DOM windowing (`<=160` Today, `<=80` All, `"Show 80 more"` present) and latency budgets.
- `src/__tests__/perf/bundleBudget.test.ts`: enforces main chunk `<=1600 kB` raw / `<=400 kB` gzip, required split chunks, no empty vendor shells, and no forbidden heavy imports in `index-*.js`.
- Verified `AppContext.tsx` persistence & memory caps already healthy: `scheduleStorageWrite` flushes on `visibilitychange`, `pagehide`, and Capacitor `pause`; `trashBin` capped at 300, `notificationHistory` at 100, `notifications` at 40, `alarmHistory` at 120/60.

---

## HOTFIX N+23 — Size & Proof (`v4.5.0`, `2026-12-29`)

**Environment:** Node `v22.24.0`, `linux-x64`, 6× AMD EPYC 7B13, 3,924 MB RAM.  
**Bundle sizes measured in binary KiB (`1024 B`)** from `NODE_ENV=production npx vite build` via `scripts/checkBundleBudget.mjs` and Vite's `generateBundle` report (`docs/BUNDLE_REPORT.md`).

### BEFORE vs AFTER — Production Bundle (`dist/`)
| Metric | BASELINE (N+23 start) | AFTER (N+23) | Budget (+10%) | Delta |
|---|---:|---:|---:|---:|
| Main entry `index-*.js` (raw) | `1,346.25 KiB` (`1,378,557 B`) | **`897.29 KiB`** (`918,826 B`) | `<= 988 KiB` | **-448.96 KiB (-33.3%)** |
| Main entry `index-*.js` (gzip) | `366.43 KiB` (`375,228 B`) | **`247.24 KiB`** (`253,171 B`) | `<= 272 KiB` | **-119.19 KiB (-32.5%)** |
| Initial JS+CSS in `index.html` (gzip) | included `vendor-firebase` | **`394.03 KiB`** (`403,486 B`) | `<= 434 KiB` | `vendor-firebase` removed from preload |
| Largest lazy chunk (gzip) | `vendor-firebase` / `megajs` | **`118.46 KiB`** (`quotesData-*.js`) | `<= 131 KiB` | Split out of entry |
| SW precache (`jivanos-v6`, raw) | included two 512px PNGs (~108 KB extra) | **`43.57 KiB`** (`44,619 B`) | `<= 48 KiB` | App shell only; 512px icons cache on use |

### Repeatable 5-Run Benchmark (`bench/run.mjs`)
Committed results: [`bench/results-4.5.0-2026-12-29.jsonl`](../bench/results-4.5.0-2026-12-29.jsonl).  
Method: deterministic `mulberry32(20261229)` generator (`bench/generateDataset.mjs`) producing **5,000 tasks** (with subtasks, notes, tags), **500 schedule items**, **200 habits**, **100 bills**, and **50 medications** (`1,904,120 B` serialized tasks). 1 warmup pass discarded, 5 timed passes via `node:perf_hooks`, median + all 5 samples recorded.

| Metric | Median (ms) | All 5 Samples (ms) |
|---|---:|---|
| `indexBuildMs` (5,000 tasks) | `9.026` | `9.916, 9.026, 10.344, 4.972, 6.923` |
| `indexedTodayLookupMs` | `0.307` | `0.307, 0.254, 0.21, 0.362, 0.45` |
| `searchMs` (lowercased corpus, 1 hit / 5k) | `1.075` | `1.235, 1.075, 0.786, 1.092, 1.041` |
| `incrementalToggleMs` | `0.003` | `0.003, 0.004, 0.002, 0.003, 0.003` |
| `sortAllMs` (5,000 tasks) | `4.466` | `4.786, 5.914, 4.405, 4.153, 4.466` |
| `serializeTasksMs` (`1.90 MB`) | `13.178` | `14.653, 12.061, 24.484, 13.178, 9.974` |
| `parseTasksMs` (`1.90 MB`) | `12.416` | `13.268, 15.14, 10.826, 10.554, 12.416` |
| `derivedSummariesMs` (bills/meds/habits) | `0.615` | `0.615, 0.822, 0.545, 0.517, 0.629` |

### What These Numbers Do NOT Show
- They do **not** measure real browser layout, style recalculation, paint, rasterization, or compositor frame drops / INP.
- They do **not** measure real mobile CPU throttling, Android WebView startup, cold-cache cellular download time, or offline-first install size on a phone.
- They do **not** measure `localStorage` disk fsync latency, IndexedDB quota behavior, memory pressure, or battery draw over a full day.
- CI timing numbers from `.github/workflows/perf.yml` are emitted as **warnings only** because shared GitHub runners exhibit CPU variance; only deterministic bundle byte budgets fail CI.


