# JivanOS v4.5.0 — Release Safety & Device Checklist

## 1. Automated CI & Manifest Checks (Verified in Repo)
- [x] **Application ID pinned**: `com.jaiz.jivanos` in `capacitor.config.ts`, `capacitor.config.json`, and `.github/workflows/build-android-apk.yml` (`namespace` & `applicationId`).
- [x] **Fail-fast release signing**: `.github/workflows/build-android-apk.yml` exits non-zero if any of `KEYSTORE_FILE`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, or `KEY_PASSWORD` is missing (zero debug keystore fallback).
- [x] **Monotonic `versionCode`**: Computed as `30000 + ${GITHUB_RUN_NUMBER:-1}` with `versionName="3.0.${GITHUB_RUN_NUMBER:-1}"` (left untouched by Part 12).
- [x] **Backup disabled in manifest**: `android:allowBackup="false"` and `android:fullBackupContent="false"` enforced in CI manifest patch.
- [x] **Notification & boot receivers present**:
  - `com.jaiz.jivanos.JivanNotificationReceiver` registered (`exported="false"`).
  - `com.jaiz.jivanos.JivanReminderBootReceiver` registered for `BOOT_COMPLETED`, `MY_PACKAGE_REPLACED`, `TIME_SET`, and `TIMEZONE_CHANGED`.
- [x] **Automated selfcheck**: `npm run selfcheck` (`tsc --noEmit`, 25 Vitest files / 124 tests including `part12CoreFlows.test.tsx`, and `vite build`) passing with 0 errors.
- [x] **Version consistency**: `4.5.0` aligned across `package.json`, `src/utils/appVersion.ts`, `src/utils/dataMigrations.ts`, `src/utils/coreCheck.ts`, and `About JivanOS` (shows version + build ID).

## 2. Device-Only Checks (Cannot Be Automated — Verify on Physical Hardware)
- [ ] **Reboot alarm rescheduling**: Schedule a medication/task alarm 5 minutes out, reboot a physical Android device, and confirm `JivanReminderBootReceiver` fires the alarm on time.
- [ ] **In-place APK update**: Install the new signed APK directly over the previous release build (do not uninstall). Confirm all tasks, habits, meds, bills, goals, and hydration totals remain intact, and verify **System Check** reports a pre-update snapshot.
- [ ] **Lock-screen repeat cancellation**: Trigger a medication dose with `repeatUntilTaken` enabled, tap **Taken** or **Skip** on the Android notification, and verify `_again1..3` follow-up alarms do not fire.
- [ ] **1-minute test reminder latency**: Run **Settings → System Check → Send test reminder in 1 minute** and confirm fire delay is within a few seconds.
- [ ] **Battery optimization prompt & OEM autostart**: Test background survival and alarm delivery on aggressive OEM ROMs (Xiaomi/MIUI, Samsung OneUI, OnePlus OxygenOS).
- [ ] **WebDAV & MEGA sync on APK WebView**: Connect, push, edit on another device, pull, and verify merge + tombstone behavior end-to-end inside Android Capacitor WebView (and check `CapacitorHttp` TLS/CORS behavior).
- [ ] **App Lock app-switcher masking & lifecycle**: Enable PIN lock, background the app, inspect Android Recents switcher screenshot masking, resume after auto-lock delay, and verify zero flash of private content. Also confirm `"Forgot PIN?"` clear-data + backup restore flow works cleanly.
- [ ] **120Hz feel, touch DnD & edge swipe**: Verify Eisenhower Pointer-Event long-press drag & edge auto-scroll, palm rejection, drawer edge-swipe over buttons, and haptic waveforms (`selectionChanged`, `notification`, `impact`).
- [ ] **Safe-area insets, keyboard & contrast**: Check `SheetShell` sticky footers, 6-step medication wizard scrolling, sidebar stacked clock (`HH:MM` + seconds + `AM/PM`), 52-week habit heatmap scrolling, and Dark/AMOLED contrast under Android font scaling.
- [ ] **WebView storage flush**: Rapidly edit items, immediately swipe the app away from Recents, reopen, and confirm `localStorage` / IndexedDB writes persisted cleanly.
