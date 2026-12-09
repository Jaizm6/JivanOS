# Changelog

All notable changes to **JivanOS** (`https://github.com/Jaizm6/JivanOS`) are documented in this file.

---

## [4.4.0] — 2026-12-09

### 4 Phone-Wide Notification Delivery Types & Native Android Overlays
- **Default Normal Phone Panel Notification (`normal_panel`)**: Standard reminders now deliver quietly to the phone's notification panel/shade (`jivanos_channel_normal_panel`, `IMPORTANCE_DEFAULT`) without automatically popping up an intrusive in-app card.
- **User-Selectable Phone Notification Display Types (Global & Per-Item)**: Added a 4-mode selector in Settings and across every reminder form (**Tasks**, **Timeline**, **Habits**, **Medications**, and **Bills**):
  1. **Phone Panel (Default — `normal_panel`)**: System notification shade only.
  2. **Pop-Up Card (`popup_card`)**: Interactive reminder card (Bottom Card or Draggable Floating PiP) that pops up over any phone screen and in-app.
  3. **Notification Alert (`notification_alert`)**: Top heads-up floating notification banner with 1-tap actions.
  4. **Camera i-Land (`dynamic_island`)**: Expandable pitch-black Dynamic Pill capsule anchored at the phone's top camera cutout with live animated waveform and quick actions.
- **Native Android Background Receiver & System Overlay (`JivanNotificationReceiver.java` & `JivanSystemNotificationsPlugin.java`)**: Scheduled via `AlarmManager.setExactAndAllowWhileIdle` and rendered phone-wide via `WindowManager` (`TYPE_APPLICATION_OVERLAY`) even when JivanOS is closed, syncing completed/skipped/snoozed actions back into `AppContext` on resume.
- **Category-Aware 1-Tap Actions & Missed Reminder Catch-Up**: Added 1-tap `Done` / `Taken` / `Mark Paid` / `+250 ml`, `Skip` (reschedules task to tomorrow or logs skipped dose/habit), and Snooze chips (`5m`, `10m`, `15m`, `30m`, `1h`) across all notification surfaces, with a 30-minute catch-up window and local-date default reminder persistence.

### 120Hz Adaptive High-Refresh UI & JivanLekh-Grade Finger-Swipe Drawer
- **120Hz / 120fps Display Engine**: Added native Android `Display.Mode` high-refresh uncap (`MainActivity.java`), 12-frame `requestAnimationFrame` refresh-rate detection (`--jivan-refresh-hz`), and GPU-composited `translate3d` drag physics.
- **JivanLekh-Smooth Left Panel Swipe (`useDrawerSwipe.ts`)**: Thumb-arc-forgiving directional hysteresis (`1.55×` edge / `1.2×` body), EMA-smoothed flick velocity, and left-edge capture priority that works reliably over buttons, checkboxes, and cards.

### Structured 24h Vertical Pill Timeline, Eisenhower Matrix & Streamlined v4.4 Forms
- **Structured (`structured.app`-Style) 24h Timeline**: Added 7-day week header with mini overlapping colored icon circles, All-Day / Anytime Circular Bubble Tray, proportional duration-scaled vertical stadium pills with live elapsed fill & `"Xm remaining"` countdown, free-time gap slots, and the **9 Primary Structured Colors + 7-Category / 160+ Vector Icon Catalog**.
- **Full-Height Eisenhower Matrix & Task Cards**: Flex-expanded 4-quadrant matrix (`DO`, `PLAN`, `PASS`, `SKIP`), `#1–#99` Sequence Rank & `Used Ranks` dropdowns, custom pixel-aligned 16×16 `SubtaskBranchIcon` (`ヒ: 1/3`), and 2-arrow `Repeat` (`🔁`) recurring loop icon.
- **Streamlined v4.4 Entity Forms**: Unified `Edit` / `New` headers with entity badges, shifted `[Full ^]`, `[Color & Icon]`, and `[Templates]` onto a dedicated row directly below the full-width title input, aligned quick date/duration/reminder chips onto single non-wrapping rows, and standardized all bottom primary buttons to `Save`.

### Smart Bills Suite, Unified Goals, Daily Wisdom Banner & 46-Tone Audio Studio
- **Bills Manager, Splitter & Currency Converter**: Compact 9-category filter ribbon (`All`, `Card`, `Light`, `Water`, `Rent`, `WiFi`, `OTT`, `Insure`, `Other`), centered 3-column metrics (`Unpaid`, `Paid`, `Urgent ≤ 3d`), non-overlapping custom tax (`%`) & tip (`₹`) inputs in Bill Splitter, and Live Multi-Currency Converter with Card Forex Markup + 18% GST and 1-tap `Create Bill`.
- **10 Canonical Material 3 Expressive Shapes**: Mathematically normalized `Flower`, `Sunny`, `VerySunny`, `Clover8Leaf`, `SoftBurst`, `Cookie6Sided`, `Cookie7Sided`, `Cookie9Sided`, `Cookie12Sided`, and `PixelCircle` shapes (`w-9 h-9`, radius `46.5` in `100×100` viewBox).
- **46-Tone Web Audio Studio**: 32 synthesized alarm ringtones (including `Classic Phone Ring`) + 14 notification/win chimes, 9 independent per-event sound channels, and **strict zero vibration on all alarms**.
- **Google Drive (`appDataFolder`) E2EE Sync & GitHub Release Automation**: Hardened AES-256-GCM E2EE sync with Firebase popup OAuth on Web, token-expiry parking, and updated `.github/workflows/build-android-apk.yml` & `.github/workflows/build.yml` so `latest-apk` recreates its GitHub release timestamp and tag pointer on every build.

---

## [3.0.0] — 2026-11-18
- Deterministic Android APK keystore signing (`com.jaiz.jivanos`), Multi-Drive Sync foundation, Tauri v2 desktop wrapper (`Windows` & `Linux`), and Personal Profile sync.

## [2.1.7] — Legacy Signed Build Lineage
- Material 3 Expressive themes, Sound Synthesizer channels, Eisenhower Matrix, Medication dose logs, Hydration adaptive reminders, and Universal Export Hub.
