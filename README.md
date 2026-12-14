# JivanOS v4.4.0 — Mobile-First Personal Life OS

**JivanOS** is a privacy-first, local-first personal life operating system engineered for **Android (120Hz Native Capacitor APK `com.jaiz.jivanos`)**, **iOS & Web (Installable Offline PWA)**, **Windows**, and **Linux (Tauri v2 Native Desktop)**. Powered by **Material 3 Expressive & Liquid Glass theming**, an offline **Rust + WebAssembly quote engine**, **46-tone Web Audio synthesizer**, **Structured 24h vertical pill timeline**, **4 phone-wide notification delivery types**, and **client-side AES-256-GCM end-to-end encrypted multi-cloud sync**, JivanOS keeps every task, timeline block, habit, medication, hydration log, bill, and goal on your device first.

---

## Screenshots (`v4.4.0`)

### 1. Mobile-First Command Hub, Structured 24h Vertical Pill Timeline & Full-Height Eisenhower Matrix
![JivanOS v4.4 Mobile-First Command Hub, Structured 24h Timeline & Eisenhower Matrix](docs/screenshots/dashboard.png)

### 2. 4 Phone-Wide Notification Delivery Types (`Phone Panel`, `Camera i-Land`, `Alert Banner`, `Pop-Up Card`) & Smart Bills Suite
![JivanOS v4.4 Phone-Wide Notification Types & Smart Bills Suite](docs/screenshots/notifications-and-structured.png)

### 3. Multi-Provider AES-256-GCM E2EE Synchronization
![JivanOS v4.4 Multi-Provider E2EE Sync](docs/screenshots/multi-drive-sync.png)

### 4. Settings, 10 Canonical Material 3 Expressive Shapes & 46-Tone Web Audio Studio
![JivanOS v4.4 Settings, Material 3 Expressive Shapes & 46-Tone Web Audio Studio](docs/screenshots/settings-ui.png)

---

## Complete Feature Suite (`v4.4.0`)

### 1. 4 Phone-Wide Notification Delivery Types & Category-Aware 1-Tap Actions
Configure how reminders appear both **globally in Settings** and **individually per Task, Habit, Medication, or Bill**:
1. **Normal Notification (`Phone Panel` — Default)**: Delivered quietly to your phone's notification panel/shade (`IMPORTANCE_DEFAULT`) without popping up an intrusive in-app card over your screen.
2. **Camera i-Land (`Dynamic Pill`)**: Pitch-black capsule anchored around your phone's top camera cutout with a live animated waveform that expands on tap into a rounded i-Land action card over any app.
3. **Notification Alert (`Alert Banner`)**: High-priority top heads-up alert banner with instant action buttons.
4. **Pop-Up Card (`Bottom Card` or `Draggable Floating PiP`)**: Interactive TickTick-style reminder card with schedule range, recurring loop badge (`🔁`), project tag, subtask checklist, and action buttons — pops up both in-app and over any phone screen via Android `WindowManager` (`SYSTEM_ALERT_WINDOW`) even when JivanOS is closed.
- **Category-Aware 1-Tap Actions Everywhere**:
  - **Tasks & Timeline**: `Done`, `Skip` (reschedules to tomorrow), and Snooze (`5m`, `10m`, `15m`, `30m`, `1h`).
  - **Medications**: `Taken`, `Skip Dose`, and Snooze (`5m`, `10m`, `15m`, `30m`).
  - **Habits**: `Done`, `Skip Today`, and Snooze (`5m`, `10m`, `15m`, `30m`, `1h`).
  - **Bills**: `Mark Paid`, `Skip`, and Snooze (`10m`, `30m`, `1h`).
  - **Hydration**: `+250 ml`, `Skip`, and Snooze (`10m`, `15m`, `30m`, `1h`).

### 2. Structured 24h Vertical Pill Timeline, Full-Height Eisenhower Matrix & Streamlined Forms
- **Structured (`structured.app`-Inspired) 24h Timeline & Spine View**:
  - **7-Day Week Header** (`9. December 2026 ›`) with Monday–Sunday columns and mini overlapping colored icon circles beneath each date.
  - **All-Day & Anytime Circular Bubble Tray** (`Call Mum`, `Book Flight`, `+ Anytime`) with color-matched completion badges.
  - **Proportional Duration-Scaled Vertical Stadium Pills**: Live current-time indicator (`09:41`) with progressive fill and `"Xm remaining"` countdown, interactive free-time gap slots (`✨ 1h 30m free time — Tap + to schedule`), and 1-tap toggle to classic `24h Slots` or `Spine` views.
  - **9 Primary Structured Colors + 7-Category / 160+ Vector Icon Catalog**: Coral Rose (`#f39b93`), Sunset Peach (`#f5976c`), Golden Amber (`#e5a000`), Matcha Sage (`#8ab867`), Slate Blue (`#55789b`), Forest Teal (`#177e65`), Berry Plum (`#8b4058`), Midnight Navy (`#254b6e`), and Obsidian Black (`#09090b`) + extended palette and 160+ vector icons across `Weather`, `Lifestyle`, `Home`, `Study`, `Tech`, `Fitness`, and `Health/Food`.
- **Full-Height 4-Quadrant Eisenhower Matrix (`DO`, `PLAN`, `PASS`, `SKIP`), Kanban & List Views**:
  - Full-viewport flex-expanded 2×2 matrix with zero wasted bottom space.
  - **Sequence Rank (`#1`–`#99`) & `Used Ranks` Dropdowns**: Available ranks highlighted clearly while occupied ranks in that quadrant are faded and listed in the companion `Used Ranks` inspector.
  - **Optical Metadata Row**: Custom pixel-aligned 16×16 `SubtaskBranchIcon` (`ヒ: 1/3`) aligned to numeric cap-height/baseline, 2-arrow `Repeat` (`🔁`) recurring loop icon, and semantic date/time coloring (`rose-500` overdue, `indigo-600` today, `emerald-600` completed).
- **Streamlined v4.4 Form Architecture**:
  - Clean `Edit` / `New` header + entity badge (`Task`, `Habit`, `Bill`, `Medication`, `Goal`, `Quote`), top-bar `Star` (`☆`) toggle, full-width unobstructed title input with `[Full ^]`, `[Color & Icon]`, and `[Templates]` on a dedicated row directly below the title, single-row quick date/duration/reminder chips, and a single standardized bottom `Save` button.

### 3. 120Hz High-Refresh UI, Finger-Swipe Slide-Over Drawer & Daily Wisdom Quote Banner
- **120Hz / 120fps Adaptive Refresh Engine**:
  - Native Android `Display.Mode` unlocks 90Hz/120Hz/144Hz panels with hardware-accelerated layers (`FLAG_HARDWARE_ACCELERATED`), paired with a 12-frame `requestAnimationFrame` refresh detector (`--jivan-refresh-hz`) and GPU-composited `translate3d` drag physics.
- **JivanLekh-Grade Finger-Swipe Slide-Over Left Panel**:
  - Thumb-arc-forgiving directional hysteresis (`1.55×` edge / `1.2×` body), EMA-smoothed flick velocity, and left-edge capture priority that works smoothly even when swiping across buttons, checkboxes, or filter pills.
  - Built-in **Pomodoro Focus Circular Dial** and **Draggable Floating PiP Widget** (`extended`, `compact`, and `mini` orb modes).
- **Daily Wisdom Quote Banner (Rust + WebAssembly Engine)**:
  - Sub-millisecond offline quote engine (`rust-quotes/`) with a clubbed 2-in-1 expand/menu button, circular `< Prev` / `Next >` (`#index/total`) navigation, and a 2-column action grid (`[Edit] [Share]`, `[Copy] [Save]`, `Open View`, `All Quotes`).

### 4. Health, Habits, Smart Bills Suite & Unified Goals
- **Habits & Routines**: 1-to-1 interactive 24-icon & Structured 160+ icon picker that persists identically across the Habit Form, Habit Cards, Routine Cards, and Detail Modal; 1-tap templates (`💧`, `📖`, `🧘`, `🏋️`, `🚫`); interval presets (`Every 1h`, `Every 2h`, `Every 3h`, `3x Daily`); and checklist sub-steps.
- **Medications & Adaptive Hydration**: Flexible dose schedules (`Once/Twice/3x Daily`, `Every N Days`, `Specific Days`, `As Needed`), fixed-course deadline countdown vs. pill inventory & refill tracker, and pace-aware hydration reminders with 1-tap `+250 ml` logging.
- **Bills Ledger, Smart Bill Splitter & Live Multi-Currency Converter**:
  - Compact 9-category filter ribbon (`All`, `Card`, `Light`, `Water`, `Rent`, `WiFi`, `OTT`, `Insure`, `Other`) and centered 3-column metrics (`Unpaid`, `Paid`, `Urgent ≤ 3d`).
  - **Smart Bill Splitter**: Presets (`0%`, `5%`, `12%`, `18%`) + non-overlapping custom tax (`%`) input, readymade (`₹100`, `₹200`, `₹500`) + custom tip (`₹`) input, receipt copy (`Shared via JivanOS`), and 1-tap `+ Log My Share in Bills`.
  - **Live Currency Converter**: `Sync Live` exchange rates, custom rate override, **Card Forex Markup + 18% GST** calculator, Recurring Daily/Monthly/Yearly SaaS cost estimator, 4-column Live Cross-Rates matrix, and 1-tap `+ Create Bill`.
- **Unified Goals Manager**: Clean 2-column centered summary (`Total Goals` and `Achieved`) with live progress combining interactive Goal Milestones, linked Tasks, linked Timeline blocks, and linked Habits.

### 5. Material 3 Expressive 10 Shapes, 46-Tone Web Audio Studio & Multi-Cloud E2EE Sync
- **10 Canonical Normalized Material 3 Expressive Icon Shapes**:
  - Mathematically normalized `Flower`, `Sunny`, `VerySunny`, `Clover8Leaf`, `SoftBurst`, `Cookie6Sided`, `Cookie7Sided`, `Cookie9Sided`, `Cookie12Sided`, and `PixelCircle` shapes (`Mixed` mode or lock any shape globally), plus Light, Dark Slate, and **AMOLED Pure Black** themes.
- **46-Tone Offline Web Audio Synthesizer & Per-Event Matrix**:
  - **32 Synthesized Alarm Ringtones** (`Classic Phone Ring`, `Morning Birds`, `Rooster Alarm`, `Cuckoo Clock`, `Bugle Reveille`, `Kalimba`, `Marimba`, `Wind Chimes`, `Singing Bowl`, etc.) + **14 Notification/Win Chimes**.
  - **9 Independent Per-Event Sound Channels**: `Task Complete`, `Habit Complete`, `Win Streak`, `Notification`, `Water Log`, `Bill Paid`, `Alarm Ringtone`, `Medication Alarm`, and `Timer Complete`.
  - **Strict Zero-Vibration Alarm Policy**: Alarms never trigger device vibration (`0ms`), keeping alerts purely audible.
- **Multi-Provider AES-256-GCM E2EE Sync & Local Backups**:
  - Client-side **AES-256-GCM (PBKDF2 100,000 iterations)** encryption, 2.5-second debounced auto-sync on edit with pull-before-push last-write-wins merge, automatic token-expiry handling (`401`/`403` guard), and **Drive Account vs. Personal Profile Account isolation**.

| Sync / Backup Target | Availability & Details |
| :--- | :--- |
| **Google Drive** | Hidden `appDataFolder` (`jivanos-sync.enc`): Android native plugin, Tauri desktop loopback PKCE (requires `VITE_GOOGLE_DESKTOP_CLIENT_ID`), and Web GIS |
| **Dropbox** | OAuth 2.0 PKCE sandboxed app folder: Android native plugin, Tauri desktop loopback PKCE, and Web PKCE |
| **MEGA** | Client-side `megajs` E2EE storage across Android APK, Tauri desktop, and Web (session-scoped; re-enter password after restart) |
| **WebDAV / Nextcloud** | Nextcloud, OwnCloud, Synology, or generic WebDAV: direct via `CapacitorHttp` on Android APK; direct `fetch` (CORS-enabled server required) on Tauri desktop; direct `fetch` with `/api/backup/webdav-proxy` fallback on the web-hosted build |
| **Local device backup** | Offline `.json` export/restore and 3 rotating local auto-snapshots (Android `MediaStore`/app storage, IndexedDB + browser download on Desktop/Web) |
| **S3-compatible** | AWS S3, Cloudflare R2, MinIO, Backblaze B2 — **web-hosted build only (needs the bundled server `/api/backup/s3-proxy`)** |
| **Local / Syncthing folder** | File System Access API (`showDirectoryPicker`) folder sync — **desktop Chromium & Windows Tauri (WebView2) only; not available on Android APK** |

---

## Multi-OS Compatibility

| Platform | Runtime | Refresh Rate & UI | Sync & Native Capabilities |
| :--- | :--- | :--- | :--- |
| **Android** | Native Capacitor APK (`com.jaiz.jivanos`) | 120Hz / 144Hz Native `Display.Mode` | Exact `AlarmManager` + Phone-Wide `SYSTEM_ALERT_WINDOW` Overlays (`Pop-Up Card`, `Alert Banner`, `Camera i-Land`), Google Drive (native), Dropbox (native), MEGA (`megajs`), WebDAV/Nextcloud (direct via `CapacitorHttp`), Local device backup (`MediaStore`); S3 & Local/Syncthing folder not available |
| **Windows / Linux** | Native Tauri v2 Desktop (`com.jaiz.jivanos`, ~10 MB) | 120Hz WebView2 / WebKitGTK (`420×820`) | OS Keychain (`Credential Manager` / `libsecret`), Loopback OAuth PKCE (Google Drive with build Client ID, Dropbox), MEGA (`megajs`), WebDAV/Nextcloud (CORS-enabled server required), Local device backup, Local/Syncthing folder (Windows WebView2 only), System Tray, Global Shortcuts (`Ctrl+S`, `Ctrl+E`, `Ctrl+,`); S3 not available |
| **iOS / macOS / Web** | Installable Offline PWA + Rust WASM | 120Hz ProMotion / Adaptive RAF | Service Worker interactive notification actions, Google Drive GIS, Dropbox PKCE, MEGA (`megajs`), WebDAV/Nextcloud (direct + `/api/backup/webdav-proxy` on web-hosted build), Local device backup, S3-compatible (web-hosted build only), Local/Syncthing folder (desktop Chromium only) |

---

## Android APK & Desktop Releases (`latest-apk`)

- **Live GitHub Releases (`latest-apk`)**: Both `.github/workflows/build-android-apk.yml` and `.github/workflows/build.yml` publish directly to the `latest-apk` release on every push to `main`, automatically refreshing the GitHub release `published_at` timestamp and git tag pointer (`$GITHUB_SHA`) while preserving sibling Android (`.apk`) and Desktop (`.exe`, `.msi`, `.AppImage`, `.deb`) binaries.
- **Deterministic In-Place Android Upgrades**: Every APK is signed with the pinned `com.jaiz.jivanos` release keystore so new builds install cleanly over existing installations without uninstalling or losing local data.

---

## Local Development & Build

```bash
# Install dependencies
npm install

# Run full-stack development server (Express API + Vite on port 3000)
npm run dev

# Type-check & validate
npm run lint

# Build production bundle
npm run build

# Start production server
npm start
```

See [CHANGELOG.md](CHANGELOG.md) for detailed release notes.
