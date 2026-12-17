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

