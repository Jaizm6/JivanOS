import './utils/storageMigration';
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { runStartupDataSafety } from './utils/dataMigrations';
import { shouldEnableServiceWorker } from './utils/swRouting';
import { scheduleIdleTask } from './utils/sessionRestore';
import { syncAnimationModeToDOM } from './ui/motion';
import { syncLevelColorsToDOM } from './ui/levelScale';
import {
  appendSafetyLog,
  bindGlobalCrashLogging,
  checkStorageQuota,
  recordStartupAttempt,
  requestPersistentStorageOnce,
  runStartupIntegrityCheck,
  setPendingSwUpdate,
} from './utils/appSafety';

// Bind global sanitized error / rejection logging & quiet persistent storage request
bindGlobalCrashLogging();
syncAnimationModeToDOM();
syncLevelColorsToDOM();
void requestPersistentStorageOnce();

function setupServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const enableSw =
    typeof window !== 'undefined' &&
    shouldEnableServiceWorker({
      hostname: window.location.hostname,
      protocol: window.location.protocol,
      hasTauri: '__TAURI_INTERNALS__' in window || '__TAURI__' in window,
      isCapacitorNative: Boolean((window as any).Capacitor?.isNativePlatform?.()),
    });

  if (!enableSw) {
    // Unregister any stale service workers inside Tauri Desktop, Capacitor WebView,
    // localhost, or ais-dev-* previews so they never intercept local navigation.
    navigator.serviceWorker
      .getRegistrations()
      .then(registrations => {
        registrations.forEach(reg => {
          reg.unregister().catch(err => appendSafetyLog('warn', 'sw_unregister_failed', err));
        });
      })
      .catch(err => appendSafetyLog('warn', 'sw_get_registrations_failed', err));
    if ('caches' in window) {
      caches
        .keys()
        .then(keys => {
          keys.forEach(k =>
            caches.delete(k).catch(err => appendSafetyLog('warn', 'cache_delete_failed', err))
          );
        })
        .catch(err => appendSafetyLog('warn', 'cache_keys_failed', err));
    }
    return;
  }

  let hasReloadedForUpdate = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Reload only once after the user explicitly confirmed an update (SKIP_WAITING)
    if (!hasReloadedForUpdate && typeof window !== 'undefined') {
      hasReloadedForUpdate = true;
      window.location.reload();
    }
  });

  const monitorRegistration = (registration: ServiceWorkerRegistration) => {
    if (registration.waiting && navigator.serviceWorker.controller) {
      setPendingSwUpdate(registration);
    }
    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          setPendingSwUpdate(registration);
        }
      });
    });
  };

  const registerSW = () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then(registration => {
        monitorRegistration(registration);
        registration.update().catch(err => appendSafetyLog('warn', 'sw_update_check_failed', err));
      })
      .catch(err => appendSafetyLog('warn', 'sw_register_failed', err));
  };

  const scheduleRegister = () => {
    if ('requestIdleCallback' in window) {
      (window as any).requestIdleCallback(registerSW, { timeout: 3000 });
    } else {
      setTimeout(registerSW, 1500);
    }
  };

  if (document.readyState === 'complete') {
    scheduleRegister();
  } else {
    window.addEventListener('load', scheduleRegister, { once: true });
  }
}

const STARTUP_SAFETY_TIMEOUT_MS = 3000;

async function bootApp() {
  const { safeMode } = recordStartupAttempt();
  runStartupIntegrityCheck();

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  if (!safeMode) {
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller?.abort();
          reject(new Error(`Startup data safety timed out after ${STARTUP_SAFETY_TIMEOUT_MS}ms`));
        }, STARTUP_SAFETY_TIMEOUT_MS);
      });

      const result = await Promise.race([
        runStartupDataSafety({ signal: controller?.signal }),
        timeoutPromise,
      ]);

      if (!result.ok) {
        appendSafetyLog('warn', 'startup_safety_skipped', result.error || 'unknown');
      }
    } catch (err) {
      controller?.abort();
      appendSafetyLog('warn', 'startup_safety_timeout', err);
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
    }

  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );

  if (!safeMode) {
    scheduleIdleTask(() => {
      void checkStorageQuota();
      setupServiceWorker();
    }, 500);
  }
}

void bootApp();
