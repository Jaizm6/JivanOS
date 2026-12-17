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

