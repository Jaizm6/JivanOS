# Changelog

All notable changes to **JivanOS** (`https://github.com/Jaizm6/JivanOS`) are documented in this file.

---

## [4.5.0] — 2026-12-29

### Stability & Data Safety (HOTFIX N+25)
- **Startup Integrity Check**: Validates persisted `jivanos_state_v1_*` keys and schema version before writes; never overwrites corrupt data; copies raw entries to `<key>_recovery_<timestamp>` and shows recovery actions (**Restore latest backup**, **Export what's recoverable**, **Start fresh**).
- **Automatic Safety Snapshots**: Saves daily and pre-update snapshots (newest 7 kept in IndexedDB) with **Restore from automatic backup** in **Settings → Backup & Sync**.
- **Crash Containment & Safe Mode**: Top-level and per-tab `ErrorBoundary` screens with **Reload** and **Export my data**, sanitized local crash log (`jivanos_safety_log_v1`), and safe mode after 3 consecutive startup crashes.
- **Storage Health & Safe Updates**: Visible quota-exceeded / write-failure alerts with **Retry** (keeping edits in memory), 80% quota warning, one-time `navigator.storage.persist()` request, non-disruptive SW `SKIP_WAITING` update banner, and build date + **Check for update** in Settings.
- **Cross-App Safety & Tests**: Graceful handling for missing/offline/malformed external source links, golden-master persistence lock, smoke-flow & 3 legacy schema upgrade fixtures, and `README.md` safety/limits sections.

### Final QA, Release Hardening & Version Alignment (Part 12)
- Aligned version string consistently to **`4.5.0`** across `package.json`, `src/utils/appVersion.ts`, `src/utils/dataMigrations.ts` (`APP_BASE_BUILD_VERSION`), `src/utils/coreCheck.ts`, and the **About JivanOS** card (now showing both version and build ID). CI Android `versionCode`/`versionName` logic remains untouched.
- Added committed core-flows integration test suite (`src/__tests__/perf/part12CoreFlows.test.tsx`) covering task CRUD, Eisenhower move, 3-day habit streak, medication taken/skipped logs, bill paid, goal creation, Timeline item, backup export/import round-trip (verifying stripped `appLock` credentials), mocked WebDAV sync (push/pull/conflict/tombstone), old-version update migration snapshot, and 14-day reminder generation (**25 suites / 124 tests passing**).
- Broke the `visualEffects.ts <-> effectCapabilities.ts` circular import, removed the dead `console.log`/`console.table` calls from `src/utils/perfBench.ts`, updated `README.md`, appended the final bundle size report & static QA audit to `docs/PERF.md`, and added `docs/RELEASE_CHECKLIST.md`.

### Security & Honest App Lock (Part 11)
- Replaced plaintext PIN storage with salted **PBKDF2-SHA256 (`120,000` iterations)** hashes (`pinHash`/`pinSalt`) with automatic migration and removal of legacy plaintext PINs on first successful unlock.
- Removed the simulated biometric bypass; biometric unlock is hidden until a real native biometric plugin is installed.
- Added persisted exponential backoff (`jivanos_state_v1_applock_throttle`, 5 wrong attempts → 30s doubling up to 15m), cold-start/background auto-lock hiding the underlying workspace immediately, backup/snapshot exclusion for all credential/throttle keys, and honest PIN-only wording with a `"Forgot PIN?"` recovery disclosure.

### Honest Real-Data Analytics (Part 10)
- Removed all modulo/synthetic trend calculations from Analytics and `AnalyticsSnapshotWidget`.
- Added local-only daily hydration history (`jivanos_state_v1_hydration_history`) showing `"Not enough data yet"` when no prior days exist.
- Redesigned Analytics into 6 calm full-width single-metric `SoftCard`s using plain SVG charts (`vendor-charts` chunk dropped to `0.10 kB`), `Week`/`Month`/`Year` switching, and daily breakdown detail sheets.

### Design System, Motion, Haptics & Core Modules (Parts 4–9)
- **Performance & Interactions (Part 4)**: Stabilized `AppContext` via `useAppSelector`/`useAppActions`, memoized list cards, deferred idle storage writes & 1000ms hash-skipped reminder sync, eliminated artificial 680ms/760ms toggle delays, upgraded `useDrawerSwipe`, added `SheetShell` (`dvh`/`svh` + safe-area insets), and per-tab scroll restore.
- **Eisenhower Drag-and-Drop (Part 5)**: Replaced split HTML5/touch drag with unified Pointer Events (250ms long-press, `>8px` scroll cancel, grip handles, `translate3d` ghost, edge auto-scroll, and accessible `"Move to..."` menus) across both 2×2 grid and 4-column views.
- **Motion, Haptics & UI Modes (Part 6)**: Added `Auto` / `Funky` / `Minimal` switcher (`jivanos_ui_mode_v1`) with long-task watchdog, `<MotionConfig reducedMotion>`, and throttled Capacitor haptics (silent zero-vibration alarms preserved).
- **Design Foundation, Home Clock & Notifications (Part 7)**: Added light/dark/AMOLED stitched design tokens and `src/ui/` primitives, reflowed the sidebar digital clock readout, and cleaned up `NotificationDrawer` & `ActiveAlarmBanner`.
- **Tasks & Habits (Part 8)**: Applied design tokens, `HeroNumber`, `StitchChip` filters, `PriorityChip`, overdue/checklist indicators, memoized habit stats, and Week/Month/Year heatmaps.
- **Meds, Bills & Goals (Part 9)**: Added Morning/Afternoon/Evening/Night dose grouping, large Take/Skip buttons, 14-day dose log strip, 6-step medication wizard with opt-in persistent repeat reminders (`_again1..3`), currency-safe Bills hero, and Goal milestone pops.

### Data Safety, Reminders & Sync Honesty (Parts 0–3)
- Added pre-update `localStorage` snapshots with automatic migration rollback (`src/utils/dataMigrations.ts`), `System Check` diagnostics, 14-day reminder horizon with `JivanReminderBootReceiver`, 12h missed reminder catch-up, routine tombstone merge preservation, deterministic hydration & sample-data removal with Undo, and truthful platform gating for S3 & Local/Syncthing folder sync.

---

## [4.4.0] — 2026-12-09
- 4 phone-wide notification delivery types (`normal_panel`, `popup_card`, `notification_alert`, `dynamic_island`), native Android `AlarmManager` & `WindowManager` overlays, 120Hz adaptive display support, Structured 24h vertical pill timeline, Smart Bills Splitter & Currency Converter, 10 canonical M3 Expressive shapes, 46-tone Web Audio Studio, and Google Drive E2EE sync.

## [3.0.0] — 2026-11-18
- Deterministic Android APK keystore signing (`com.jaiz.jivanos`), Multi-Drive Sync foundation, Tauri v2 desktop wrapper (`Windows` & `Linux`), and Personal Profile sync.

## [2.1.7] — Legacy Signed Build Lineage
- Material 3 Expressive themes, Sound Synthesizer channels, Eisenhower Matrix, Medication dose logs, Hydration adaptive reminders, and Universal Export Hub.
