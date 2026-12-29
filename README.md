# JivanOS v4.5.0 — Mobile-First Personal Life OS

[![Android CI](../../actions/workflows/android.yml/badge.svg)](../../actions/workflows/android.yml)

**JivanOS** is a privacy-first, local-first personal life operating system engineered for **Android (Native Capacitor APK `com.jaiz.jivanos`)**, **iOS & Web (Installable Offline PWA)**, **Windows**, and **Linux (Tauri v2 Native Desktop)**. Powered by **Material 3 Expressive & stitched calm design tokens**, **Auto / Funky / Minimal UI modes**, an offline **Rust + WebAssembly quote engine**, **46-tone Web Audio synthesizer**, **Structured 24h vertical pill timeline**, **4 phone-wide notification delivery types**, and **client-side AES-256-GCM end-to-end encrypted multi-cloud sync**, JivanOS keeps every task, timeline block, habit, medication, hydration log, bill, and goal on your device first.

---

## Screenshots (`v4.5.0`)

### 1. Mobile-First Command Hub, Structured 24h Vertical Pill Timeline & Eisenhower Matrix
![JivanOS Mobile-First Command Hub, Structured 24h Timeline & Eisenhower Matrix](docs/screenshots/dashboard.png)

### 2. 4 Phone-Wide Notification Delivery Types & Smart Bills Suite
![JivanOS Phone-Wide Notification Types & Smart Bills Suite](docs/screenshots/notifications-and-structured.png)

### 3. Multi-Provider AES-256-GCM E2EE Synchronization
![JivanOS Multi-Provider E2EE Sync](docs/screenshots/multi-drive-sync.png)

### 4. Settings, Material 3 Expressive Shapes & 46-Tone Web Audio Studio
![JivanOS Settings, Material 3 Expressive Shapes & 46-Tone Web Audio Studio](docs/screenshots/settings-ui.png)

---

## Complete Feature Suite (`v4.5.0`)

### 1. UI Modes (Auto / Funky / Minimal), Design System & Haptics
- **3-Mode Visual Switch (`Auto` / `Funky` / `Minimal`)**: Choose in **Settings → Appearance**. `Auto` automatically falls back to `Minimal` when `prefers-reduced-motion: reduce`, low-end hardware, or repeated main-thread stalls (`>=3` tasks >110ms) are detected.
- **Cozy Mixed Design Tokens**: Light, Dark Slate, and **AMOLED Pure Black** themes blending lavender/indigo glass accents with plain-CSS stitched surfaces (`SoftCard`, `StitchChip`, `HeroNumber`, `DashedDivider`, `ScallopBackButton`, `PriorityChip`, `BottomActionBar`). Zero heavy full-screen blurs in Minimal/low-effects modes.
- **Shared Motion & Haptics**: Physics-calibrated springs via `<MotionConfig reducedMotion>` and throttled haptic cues (`tap`, `select`, `success`, `warning`, `heavy`) via Capacitor Haptics on native Android. Alarms remain strictly silent/zero-vibration (`0ms`).

### 2. Tasks, Unified Pointer-Event Eisenhower Matrix & Structured 24h Timeline
- **Tasks**: `HeroNumber` remaining count, `StitchChip` filters (`Today` / `Upcoming` / `All` / `Done` / `Archived` with live counts), `PriorityChip`, overdue badge, thin collapsed checklist progress bar, instant tap-to-complete commit, and friendly single-action empty states.
- **Eisenhower Matrix (Drag-and-Drop Restored on Touch & Mouse)**:
  - Unified Pointer Events drag engine across both **2×2 grid** and **4-column** views: 250ms card long-press (early `>8px` movement cancels for smooth scrolling), immediate drag from visible grip handles, `translate3d` drag ghost, edge auto-scroll, `Escape`/cancel safety, and an accessible **"Move to..."** quadrant menu on every card.
- **Structured 24h Vertical Pill Timeline**: 7-day week header with mini icon circles, All-Day/Anytime circular bubble tray, duration-scaled stadium pills with live progress & remaining countdown, free-time gap slots, and 9 primary Structured colors + 160+ vector icons.

### 3. Habits, Medications, Bills & Goals
- **Habits**: Weekday completion chips, `Normal` / `Quit` clarity labels, memoized streaks/last-logged dates, and **Week / Month / Year** activity heatmaps inside Habit Detail.
- **Medications**: Hero `"N doses due"` & next/missed time, doses grouped into **Morning / Afternoon / Evening / Night** with large `min-h-[48px]` **Take / Skip** buttons, half-interval dose-spacing guard, pills-left/days-left/refill chips, 14-day adherence dot strip (strictly from recorded `doseLogs`), **opt-in persistent repeat reminders** (`_again1..3`, cancelled automatically on Take/Skip), and a **6-step add/edit medication wizard**.
- **Bills & Goals**: Bills hero due-this-month (preserving separate currencies safely), 9-category filter ribbon, Smart Bill Splitter, Live Multi-Currency Converter (with card forex markup + 18% GST), and Goals progress cards with milestone haptics and completion pops.

### 4. Honest, Real-Data Analytics
- All 6 Analytics cards (**Tasks**, **Habits**, **Medications**, **Focus**, **Bills**, **Hydration**) and the Dashboard Analytics Snapshot widget compute strictly from real recorded records (zero fabricated trend formulas or modulo fallbacks).
- Hydration starts recording daily totals locally in `jivanos_state_v1_hydration_history` (local-only, never backfilling invented zeros). Days without prior history display **"Not enough data yet"**.
- Calm full-width single-metric cards with plain SVG charts (`vendor-charts` chunk reduced to `0.10 kB`), `Week` / `Month` / `Year` selector, and tap-to-open daily breakdown sheet.

### 5. App Lock Security (Honest PIN-Only Protection)
- **Salted PBKDF2-SHA256 PIN Hashing**: PINs are hashed on-device with PBKDF2 (`120,000` iterations, random per-install salt) in `pinHash`/`pinSalt` — legacy plaintext PINs migrate automatically on first successful unlock and are removed.
- **Persisted Exponential Backoff**: 5 wrong attempts trigger a persisted lockout (30s doubling up to 15m under `jivanos_state_v1_applock_throttle`, excluded from backups/snapshots).
- **Biometrics Honest Gate**: Biometric unlock is hidden until a real native biometric plugin is present (no simulated/timer bypass). Existing biometric-enabled configs fall back safely to PIN.
- **Zero-Leak Backups & Cold-Start Safety**: App lock credentials and throttle keys are excluded from backups/sync and pre-update snapshots. Cold-start/background lock hides the underlying workspace immediately when locked.
- *Disclosure*: App lock is a **device-level PIN screen** stored hashed on this device (it does not encrypt the underlying browser `localStorage` payload). If you forget your PIN, recovery requires clearing app data / reinstalling and restoring from a saved backup.

### 6. 4 Phone-Wide Notification Delivery Types, 14-Day Window & Diagnostics / Recovery Center
- **4 Delivery Modes (Global & Per-Item)**: **Phone Panel (Default)**, **Camera i-Land**, **Alert Banner**, and **Pop-Up Card** (with Android `SYSTEM_ALERT_WINDOW` overlays via `JivanNotificationReceiver` + `JivanReminderBootReceiver`).
- **14-Day Multi-Day Reminder Horizon & 12h Missed Catch-Up**: Generates upcoming reminders across 14 days (suppressed when doses/habits are already logged), plus a quiet `"Missed"` section in the cleaned-up Notification Drawer (no alarm re-fire).
- **Diagnostics & Recovery Center (`Settings → System Check`)**:
  - Read-only diagnostic report covering app version/build ID, schema version, storage key counts, corrupt key scan, pre-update IndexedDB snapshots, storage persistence, exact-alarm & battery-optimization permissions, registered vs. stored native reminders, next 5 reminders, and last 20 fire delays.
  - Pre-update localStorage snapshots with automatic rollback on migration failure, restore tooling, sample-data removal tool (with safe Undo), and a **"Send test reminder in 1 minute"** verifier.

### 7. Truthful Multi-Cloud Sync & Local Backups
Client-side **AES-256-GCM (PBKDF2 100,000 iterations)** encryption with pull-before-push merge and tombstone preservation (including routine & routine-item tombstones).

| Sync / Backup Target | Availability & Details |
| :--- | :--- |
| **Google Drive** | Hidden `appDataFolder` (`jivanos-sync.enc`): Android native plugin, Tauri desktop loopback PKCE (requires `VITE_GOOGLE_DESKTOP_CLIENT_ID`), and Web GIS |
| **Dropbox** | OAuth 2.0 PKCE sandboxed app folder: Android native plugin, Tauri desktop loopback PKCE, and Web PKCE |
| **MEGA** | Client-side `megajs` E2EE storage across Android APK, Tauri desktop, and Web (session-scoped; re-enter password after restart) |
| **WebDAV / Nextcloud** | Nextcloud, OwnCloud, Synology, or generic WebDAV: direct via `CapacitorHttp` on Android APK; direct `fetch` (CORS-enabled server required) on Tauri desktop; direct `fetch` with `/api/backup/webdav-proxy` fallback on the web-hosted build |
| **Local device backup** | Offline `.json` export/restore and rotating local pre-update snapshots (Android `MediaStore`/app storage, IndexedDB + browser download on Desktop/Web) |
| **S3-compatible** | AWS S3, Cloudflare R2, MinIO, Backblaze B2 — **web-hosted build only (requires bundled server `/api/backup/s3-proxy`)** |
| **Local / Syncthing folder** | File System Access API (`showDirectoryPicker`) folder sync — **desktop Chromium & Windows Tauri (WebView2) only; not available on Android APK** |

---

## Multi-OS Compatibility

| Platform | Runtime | UI & Refresh | Key Native Capabilities |
| :--- | :--- | :--- | :--- |
| **Android** | Native Capacitor APK (`com.jaiz.jivanos`) | 120Hz / 144Hz Native `Display.Mode` | Exact `AlarmManager` + `JivanReminderBootReceiver` (`BOOT_COMPLETED`, `MY_PACKAGE_REPLACED`, `TIME_SET`, `TIMEZONE_CHANGED`), `SYSTEM_ALERT_WINDOW` overlays, Google Drive / Dropbox / MEGA / WebDAV / Local backup |
| **Windows / Linux** | Native Tauri v2 Desktop (`com.jaiz.jivanos`) | WebView2 / WebKitGTK | OS Keychain, Loopback OAuth PKCE, MEGA, WebDAV (CORS required), Local backup, System Tray, Global Shortcuts (`Ctrl+S`, `Ctrl+E`, `Ctrl+,`) |
| **iOS / macOS / Web** | Installable Offline PWA + Rust WASM | Adaptive RAF | Service Worker actions, Google Drive GIS, Dropbox PKCE, MEGA, WebDAV, Local backup, S3 (web-hosted only), Local/Syncthing folder (desktop Chromium only) |

---

## Local Development, Verification & Release

```bash
# Install dependencies
npm install

# Run full-stack development server (Express API + Vite on port 3000)
npm run dev

# Full quality gate: TypeScript check + Vitest suite + production Vite build
npm run selfcheck

# Individual commands
npm run lint
npm run test
npm run build
npm start
```

## Android Build (`native/android-overlay/`)

`android/` stays gitignored and is generated deterministically from the Capacitor 6 template plus the committed native overlay in **`native/android-overlay/`** (Java/Kotlin plugins, broadcast receivers, notification checklist layouts/resources, `lint.xml`, and JVM unit tests).

```bash
# Generate android/ locally (builds web bundle, adds/syncs Capacitor 6, applies overlay & patches)
node scripts/android/assemble.mjs && cd android && ./gradlew assembleDebug
```

- **Download CI debug APK**: Open GitHub **Actions** → select an **Android CI** run → **Artifacts** → download `app-debug.apk` (plus `android-unit-test-reports` and `android-lint-report`).
- **Sideload**: Copy `app-debug.apk` to your Android device, enable **Install from unknown sources** for your file manager/browser, open the APK, and tap **Install**.

## Free Hosting on GitHub Pages (PWA)

JivanOS is built as a static, secret-free PWA served at **`https://jaizm6.github.io/`** via `.github/workflows/pages.yml` (with `node scripts/scanDist.mjs` guarding `dist/`).

### ONE-TIME GITHUB SETTINGS
1. Name the repository `jaizm6.github.io` (`<owner>.github.io`).
2. Keep the repository visibility **Public**.
3. Open **Settings → Pages → Source** and choose **GitHub Actions**.
4. Run the **Deploy JivanOS to GitHub Pages** workflow once (or push to `main`).

## Back up before updating

Before installing a new app update or switching devices, open **Settings → Backup & Sync → Export File** to save a local JSON backup outside browser storage. JivanOS also takes automatic daily and pre-update snapshots (keeping the newest 7) in device IndexedDB.

## If something looks wrong

- **Screen error**: Tap **Reload** or **Export my data** on the recovery screen; other tabs stay usable.
- **Damaged stored data**: JivanOS never overwrites corrupt entries. It copies the raw entry to a `<key>_recovery_<timestamp>` key and offers **Restore latest backup**, **Export what's recoverable**, or **Start fresh** (keeping the recovery copy).
- **Safe mode**: After 3 consecutive startup crashes, JivanOS starts with sync and background tasks paused until you confirm **Exit safe mode**.
- **Automatic backup restore**: Open **Settings → Backup & Sync** and tap **Restore from automatic backup** to roll back to any of the newest 7 saved snapshots.

## Known limits

- **One-way JivanLekh tasks**: Links from JivanLekh create or update tasks in JivanOS via URL handoff; JivanOS does not push task edits back to JivanLekh automatically.
- **Cloud sync needs your own account**: Optional Google Drive, Dropbox, MEGA, and WebDAV sync require connecting your own account or server; local-only mode needs no account.
- **Browser storage limits**: On web/PWA installs, clearing browser site data removes local storage unless you exported a JSON backup or connected sync.

See [CHANGELOG.md](CHANGELOG.md), [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md), [docs/PERF.md](docs/PERF.md), and [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md) for release notes, link contracts, benchmarks, and device verification steps.
