# JivanOS Engineering Progress

## DONE
- **Data Safety Net & Snapshots**: Added `src/utils/dataMigrations.ts` with pre-update `localStorage` snapshots (`savePreUpdateSnapshot`), automatic rollback on migration failure, and versioned migration guard (`runStartupDataSafety`).
- **Reminders v2**: Implemented boot receiver (`BootRescheduleReceiver`) + 30-day native sync window (`buildNativeSyncWindow` capped at `NATIVE_SYNC_MAX_ITEMS`) and multi-day recurrence generation (`reminderScheduler.ts`) with taken/skipped and completed habit suppression.
- **Sync Honesty & Gating**: Fixed `joplinSyncEngine` / `syncDriveNow` return contracts, verified `normalizeJoplinPrimaryTarget` whitelist, removed fake cloud/unbacked claims from `README.md`, and gated S3 (web-hosted server build) and Local Folder (desktop Chromium).
- **Removal Phase 1**: Removed dead `AnimationDemoModal`, unused demo images, and unbacked sync/vault claims while preserving VFX and toggles.
- **Sample-Data Removal Tool & Hydration**: Extracted deterministic hydration (`src/utils/appHydration.ts` preserving legacy shapes/currencies/empty arrays without re-seeding bills), plus `sampleDataDetector` and `RemoveSampleDataModal` with 60s sync hold.
- **Routine Tombstone Merge Fix**: Preserved routine-level and nested `routine.items` tombstones in `mergeSyncPayloads` / `mergeDriveData` and guarded Undo against immediate remote re-deletion.

## DECISIONS
- Hydrators treat `[]` (all-deleted) cleanly and never overwrite user bills or reset USD/normalized currencies back to seeded defaults.
- Release APK CI requires explicit signing secrets (`KEYSTORE_FILE`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`) with zero fallback to debug keystores.
- Vitest + `happy-dom` used strictly as `devDependencies` so runtime bundle size and dependencies stay unchanged.

## BLOCKED
- (None currently)

## DEVICE-ONLY UNVERIFIED
- Android exact/reminder alarms firing after device reboot and app APK update (`BootRescheduleReceiver` on physical OEM devices).
- Android battery optimization exemption prompts and aggressive OEM background kills (Xiaomi/MIUI, Samsung, OnePlus).
- WebDAV and MEGA sync behavior end-to-end inside Android Capacitor APK WebView.
- Android WebView IndexedDB / `localStorage` flush timing under OS process termination.

## BACKLOG
- Android local folder sync via Storage Access Framework (SAF).
- Per-module CSV export (parity with legacy `BackupModal` per-module export).
- Recurring-task missed-day rollover vs auto-skip behavior options.

### 2026-12-17 Run Summary
- **Done**: Added `docs/DEV_RULES.md`, `docs/PROGRESS.md`, `vitest` + `happy-dom` harness with `npm run selfcheck` (10 suites, 48 passing tests), synced `package-lock.json` & `bun.lock` (`canvas-confetti` absent), added non-blocking CI test steps, enforced fail-fast Android signing secrets in `build-android-apk.yml`, and fixed all 3 sample-removal Undo hazards.
- **Decisions**: Used a shared `sampleRemovalUndoStore` + 10-slice FNV-1a fingerprint (post-removal) so closing/navigating keeps Undo valid while post-removal edits disable Undo cleanly; Undo dispatches `markUnsynced: true` so connected providers reconcile instead of forcing clean sync state.
- **Device-Only Unverified**: Physical Android reboot/APK-update alarms, battery optimization prompts/OEM kills, WebDAV/MEGA on APK, and Android WebView IDB flush timing remain device-only checks.

### Reminder Reliability Round 3 Summary
- **Done**: Extracted shared UI/scheduler due helpers (`medicationSchedule.ts`, `isRoutineItemDueOnDate` in `habitSchedule.ts`), aligned `today` vs future in `reminderScheduler.ts` + `AppContext.tsx`, added 12h missed catch-up (`missedReminders.ts` + `NotificationDrawer` `"Missed"` section, no alarm re-fire), logged past-due recurring tasks without mutation, added per-med persistent repeats (`_again1..3` + native `cancelMedicationAgainAlarms` in `JivanNotificationReceiver.java`), inline half-interval dose spacing guard (`MedicationManager`/`MedicationDetailModal`/`MedsWidget`), and `"Send test reminder in 1 minute"` diagnostics in Settings. Verified via `npm run selfcheck` (11 files, 53 tests passed).
- **Decisions**: Kept `repeatUntilTaken` opt-in (default off) and cap at 3 follow-ups within existing 600/150 native caps; stored missed alert dedup keys in additive `jivanos_shown_missed_reminders_v1` and test fire metrics in `jivanos_web_test_fire_v1`; pre-populated `remindedScheduleKeysRef`/`remindedTaskKeysRef` on open so missed alerts never re-fire alarms.
- **Device-Only Unverified**: Native Android lockscreen `"Taken"`/`"Skip"` cancelling `_again1..3` via `AlarmManager`, and physical device +60s `scheduleOneMinuteTestReminder` firing latency via `JivanSystemNotifications`.

| Java Symbol / Line | Type / Import Verification | API Level / Safety |
|---|---|---|
| `SimpleDateFormat`, `Calendar`, `Locale` (L41,43,48) | Standard `java.text.*` / `java.util.*`, matched at L485-489 | API 1+; locale-safe `Locale.US` for `"yyyy-MM-dd"` |
| `hashReminderIdToInt32(String)` (L467-475) | `int`/`long` 32-bit shift + `Math.abs((long) hash) % 2000000000L` | API 1+; null-guarded, matches JS `hashToInt32` |
| `cancelMedicationAgainAlarms(...)` (L416-420, L477-558) | `STORE_LOCK`, `SharedPreferences`, `JSONArray`, `JSONObject`, `cancelNativeReminder`, `nm.cancel` | API 1+; entire body in `try/catch (Throwable)`, zero UI thread blocking |

### Performance Pass A Summary
- **Done**: Added perf harness & golden tests (`src/__tests__/perf/`), `docs/PERF.md`, `useAppSelector`/`useAppActions` store split in `AppContext` (`useApp()` preserved), `React.memo` list cards (`TaskListRows`, `HabitCardItem`, `MedicationCardItem`, `BillCardItem`, `GoalCardItem`, `EisenhowerGoogleBoard`) + `O(M+L)` med indexer, `scheduleStorageWrite` ref/JSON cache + `requestIdleCallback` with synchronous `pagehide` flush, 1000ms hash-skipped `runReminderSync`, conditional `>150` `content-visibility: auto` (`.cv-list-row`/`.cv-list-card`), and `effectCapabilities.ts` (`data-low-fx`) blur guards.
- **Measured Gains**: `toggleTask` real flow `-92.7%` actual / `-83.8%` wall, `typingInSearch` `-86.1%`, `logDose` `-31.5%`, cross-screen/widget context fan-out eliminated (`0` unrelated renders); `npm run selfcheck` passed (`16` suites, `64` tests).
- **Decisions**: Reused `useSyncExternalStore` + `shallowEqual` for selectors while keeping full `AppContext` API intact; applied `.cv-list-*` strictly above 150 items and scoped `backdrop-filter` away from full-screen overlays & low-fx devices without altering protected Timeline/Chrome colors.
- **Device-Only Unverified**: Browser/Android GPU compositor frame pacing from `content-visibility: auto` and low-fx `backdrop-filter` stripping requires runtime WebView profiling (`happy-dom` only measures React commit cost).

## PART 4 — TAPS, SCROLL, FULL-HEIGHT PANELS, NAVIGATION — COMPLETE
- **Done**: Eliminated 680ms/760ms artificial toggle delays (`EisenhowerGoogleBoard`, `TaskManager`) for instant tap commit; added `touch-action: manipulation` + 16ms press feedback and `rAF` scroll guards (`KanbanGoogleBoard`, `ScrollableCompactDateStrip`); upgraded `useDrawerSwipe` to passive-first `touchmove`, vertical scroll yielding, and 120ms `>10px` click guard; unmounted closed drawer scrim & AIChatDrawer; added `SheetShell` (`dvh`/`svh`, safe-area insets, `min-h-[48px]` sticky footer) across modals, CSS grid title reveal in `FormPrimitives`, `visualViewport` `--app-height` sync, per-tab scroll restore, and directional transform-only nav transitions (`navigationDirection`). Fixed missing `useEffect` import in `EisenhowerGoogleBoard.tsx`.
- **Measured Gains**: Eisenhower tap commit `41.61ms` (was `680ms`), TaskManager tap commit `35.21ms` (was `760ms`); verified via `src/__tests__/perf/part4Interactions.test.tsx` and `npm run selfcheck`.
- **Decisions**: Left Timeline/Calendar, Settings, Notification logic, Tags/Work sections, and Chrome colors completely untouched; scoped dynamic `.fixed` height sizing strictly to non-protected dialogs and converted `FormHeroTitleCard` to CSS Grid transitions instead of animating height.
- **Device-Only Unverified**: Physical Android WebView on-screen keyboard (`visualViewport`), safe-area cutouts, and real finger drawer edge-swipe feel require hardware verification.

## PART 5 — RESTORE EISENHOWER DRAG-AND-DROP — COMPLETE
- **Done**: Replaced split HTML5/touch drag with unified Pointer Events in `useTaskDragAndDrop` (250ms card long-press, >8px early scroll cancel, <250ms tap opens detail, immediate `[data-drag-grip="true"]` handle, `setPointerCapture`, `document.body` portal `translate3d` ghost, `rAF` edge auto-scroll, `Escape`/`pointercancel` clean cancel, `latestRef` avoiding stale drop state, `resetDragState` clearing `dragOverQuadrantId`, `haptics.select`/`success`); rendered grip handles & accessible `"Move to..."` `role="menu"` across `grid2x2` and 4-`columns` Eisenhower views (`EisenhowerGoogleBoard.tsx`); removed duplicate HTML5 drag handlers (`TaskListRows.tsx`, `UniformTaskCard.tsx`, `KanbanGoogleBoard.tsx`, `TaskManager.tsx`). Verified via `src/__tests__/perf/part5EisenhowerDnd.test.tsx` (6 tests) and `npm run selfcheck`.
- **Decisions**: Used unified Pointer Events with a single `PointerSession` state machine instead of mixing HTML5 `draggable` and raw touch listeners; provided a 4-quadrant `"Move to..."` menu on every card for screen-reader and non-drag access.
- **Device-Only Unverified**: Physical finger drag-and-drop smoothness, viewport edge auto-scroll feel, and palm rejection on touchscreens require real-device verification.

## PART 6 — MOTION, HAPTICS, MINIMAL/FUNKY SWITCH — COMPLETE
- **Done**: Added `src/ui/motion.ts` (`tap`, `sheet`, `list`, `pop` springs; `fast`/`base`/`slow` durations; `standard`/`enter`/`exit` easings) and `src/ui/MotionPrimitives.tsx` (`PressableScale`, `SheetTransition`, `ListItemTransition`, `CompletionPop`, `CountUp`); wrapped `<App />` in reactive `<MotionConfig reducedMotion>`, added `jivanos_ui_mode_v1` (`minimal` | `funky` | `auto` with long-task watchdog) + **Auto / Funky / Minimal** switcher in `AppearanceSettingsSection`, suppressed `AmbientShaderCanvas`, `GlobalMojsBurstOverlay`, bursts, and heavy CSS blurs in Minimal mode, updated `haptics.ts` (`tap`/`select`/`success`/`warning`/`heavy`, 30ms throttle, Capacitor bridge, silent `alarm()`) and wired missing navigation/entity/delete/archive haptics, and documented tokens in `docs/DESIGN.md`. Verified via `src/__tests__/perf/part6MotionHaptics.test.tsx` (5 tests) and `npm run selfcheck`.
- **Decisions**: Kept Minimal/Funky plumbing strictly isolated from protected Timeline/Calendar, Tags/Work sections, Notification channels/actions, and Chrome/Clock colors; resolved `auto` to `minimal` automatically under `prefers-reduced-motion: reduce`, low-end hardware, or `>=3` >110ms long-task stalls.
- **Device-Only Unverified**: Physical Android Capacitor Haptics motor waveforms (`selectionChanged`, `notification`, `impact`) and runtime 60/120fps WebView frame pacing require device testing.

## PART 7 — DESIGN FOUNDATION, HOME CLOCK, NOTIFICATION CLEANUP — COMPLETE
- **Done**: Added plain-CSS light/dark/AMOLED design tokens (`--ui-surface`, `--ui-surface-2`, `--ui-ink`, `--ui-muted`, `--ui-brand` delegating to `--primary-accent`, soft stitched accents, `12`/`16`/`24`/`pill` radii, spacing scale, system rounded `--ui-font-display`) in `src/index.css` and documented in `docs/DESIGN.md`; added `src/ui/` primitives (`StitchChip`, `StitchButton`, `HeroNumber`, `DashedDivider`, `ScallopBackButton`, `BottomActionBar`, `PriorityChip`, `SoftCard`, barrel `src/ui/index.ts`) supporting Funky (dashed stitch + paper tint) and Minimal (plain); reflowed `SidebarClockCard` digital readout (bold tabular `HH:MM`, seconds in the right slot, `AM/PM` stacked directly below, zero new colors); cleaned up `NotificationDrawer` & `ActiveAlarmBanner` (removed junk blue/sky/ping dots, unified icon/title/body/time rows, grouped headers, `StitchChip` tabs/filters, clear empty states, `min-h-[48px]` actions, preserved all logic/payloads/data). Verified via `src/__tests__/perf/part7DesignFoundation.test.tsx` (8 tests) and `npm run selfcheck` (20 files / 87 tests passing).
- **Decisions**: Used plain CSS dot-gradient paper tint and inline-SVG scallop outline (zero images, zero network fonts, zero heavy blurs); kept `src/ui/motion.ts` pure (no barrel re-export of `MotionPrimitives.tsx`) to avoid circular chunks; left Timeline/Calendar, Tags/Work sections, analog clock, date row, Focus/Backup/tiles, and notification logic/payloads untouched.
- **Device-Only Unverified**: Visual balance of the stacked seconds/`AM/PM` digital clock and `48px` notification actions under real Android WebView font scaling, dark/AMOLED contrast, and safe-area insets require device inspection.

## PART 8 — TASKS AND HABITS — COMPLETE
- **Done**: Applied the Part 6/7 design system to Tasks (`TaskManager.tsx`, `TaskListRows.tsx`) and Habits (`HabitTracker.tsx`, `HabitCardItem.tsx`, `HabitDetailModal.tsx`) with zero data-model changes: added `HeroNumber` headers, `StitchChip` task filter tabs preserving exact `countForFilter` values, `SoftCard` rows/empty states (one primary action), `DashedDivider`, restrained `PriorityChip` + `mapTaskPriorityLevel`, overdue chip, thin collapsed checklist progress bar, and fixed-height Suspense skeletons (`h-64`/`h-48`); added `src/utils/habitStats.ts` computing memoized `lastLoggedDate`, `weekStrip`, `yearHeatmapWeeks`, `perfectDays`, and 30d completion rate from real `completionHistory`; labeled `Normal`/`Quit` clearly on habit cards with `CompletionPop` `"+N"` burst; enhanced `HabitDetailModal` with `Last logged`, `Week`/`Month`/`Year` activity grid tabs, fixed calendar memoization (`todayStr`), and `min-h-[48px]` safe-area footer actions. Converted `useUiMode` to `useSyncExternalStore` (single global listener) and set `TaskManager` `HeroNumber` `durationMs={0}` so task taps commit synchronously. Verified via `src/__tests__/perf/part8TasksHabits.test.tsx` (8 tests) and `npm run selfcheck` (21 files / 95 tests passing).
- **Decisions**: Passed `uiMode` once from `TaskManager`/`HabitTracker` into memoized row/card items and `PriorityChip` to avoid per-row subscriptions; did not add per-day habit notes because `Habit.completionHistory` only stores booleans; left Timeline/Calendar, Tags/Work sections, Kanban/Matrix/Reports, routines, reminders, and sync untouched.
- **Device-Only Unverified**: Physical Android WebView touch targets, safe-area footer insets inside `HabitDetailModal`, horizontal scrolling of the 52-week heatmap, and Funky/Minimal contrast on device require hardware verification.
