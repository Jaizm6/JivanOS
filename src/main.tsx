import './utils/storageMigration';
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { runStartupDataSafety } from './utils/dataMigrations';
import { shouldEnableServiceWorker } from './utils/swRouting';

// Request persistent storage on startup (ignore unsupported or rejected environments)
if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
  navigator.storage.persist().catch(() => {});
}

function setupServiceWorker(didUpgradeVersion: boolean) {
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
          reg.unregister().catch(() => {});
        });
      })
      .catch(() => {});
    if ('caches' in window) {
      caches
        .keys()
        .then(keys => {
          keys.forEach(k => caches.delete(k).catch(() => {}));
        })
        .catch(() => {});
    }
  } else {
    if (didUpgradeVersion && 'caches' in window) {
      caches
        .keys()
        .then(keys => {
          keys.forEach(k => caches.delete(k).catch(() => {}));
        })
        .catch(() => {});
    }
    const registerSW = () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then(registration => {
          registration.update().catch(() => {});
        })
        .catch(() => {});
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
}

const STARTUP_SAFETY_TIMEOUT_MS = 3000;

async function bootApp() {
  let didUpgradeVersion = false;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | null = null;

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

    if (result.ok) {
      didUpgradeVersion = result.didUpgradeVersion;
    } else {
      console.warn('[DataSafety] Startup safety skipped; booting without version bump:', result.error || 'unknown error');
    }
  } catch (err) {
    controller?.abort();
    console.warn('[DataSafety] Startup safety timed out or failed; booting without version bump:', err);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }

  setupServiceWorker(didUpgradeVersion);

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void bootApp();
