import { useCallback, useEffect, useRef, useState } from 'react';
import {
  EXTERNAL_CREATE_SETTLED_EVENT,
  extractExternalCreateSearch,
  getExternalCreateDedupeKey,
  rememberExternalCreateKey,
  setExternalCreateActive,
  stripExternalCreateParams,
} from '../utils/externalCreateUrl';

interface CapacitorAppPluginLike {
  addListener?: (
    eventName: 'appUrlOpen',
    listenerFunc: (data: { url?: string }) => void
  ) => Promise<{ remove?: () => void }> | { remove?: () => void };
}

interface WindowWithCapacitor {
  Capacitor?: {
    Plugins?: {
      App?: CapacitorAppPluginLike;
    };
  };
}

/**
 * Watches initial URL, pageshow, popstate, visibilitychange, and optional runtime
 * Capacitor `appUrlOpen` for incoming `?create=` links. Deduplicates by payload
 * and strips only `create` / `returnUrl` so sibling `?open=` links remain intact.
 */
export function useExternalCreateListener() {
  const [externalCreateSearch, setExternalCreateSearch] = useState<string | null>(null);
  const handledKeysRef = useRef<Set<string>>(new Set());

  const tryConsume = useCallback((urlOrSearch: string, stripFromLocation: boolean) => {
    const candidate = extractExternalCreateSearch(urlOrSearch);
    if (!candidate) return false;
    const key = getExternalCreateDedupeKey(candidate) ?? candidate;
    if (!rememberExternalCreateKey(handledKeysRef.current, key)) return false;

    if (stripFromLocation && typeof window !== 'undefined') {
      try {
        const remaining = stripExternalCreateParams(window.location.search);
        const cleanUrl = `${window.location.pathname}${remaining}${window.location.hash || ''}`;
        window.history.replaceState({}, '', cleanUrl);
      } catch {
        // ignore history errors in restricted environments
      }
    }

    setExternalCreateActive(true);
    setExternalCreateSearch(candidate);
    return true;
  }, []);

  const clearExternalCreate = useCallback(() => {
    setExternalCreateActive(false);
    setExternalCreateSearch(null);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(EXTERNAL_CREATE_SETTLED_EVENT));
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Initial mount (cold start)
    tryConsume(window.location.search, true);

    const onLocationCheck = () => {
      tryConsume(window.location.search, true);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        tryConsume(window.location.search, true);
      }
    };

    window.addEventListener('pageshow', onLocationCheck);
    window.addEventListener('popstate', onLocationCheck);
    document.addEventListener('visibilitychange', onVisibilityChange);

    // Optional runtime Capacitor App plugin hook (no new dependency added)
    let disposed = false;
    let removeCapListener: (() => void) | undefined;
    try {
      const capApp = (window as WindowWithCapacitor).Capacitor?.Plugins?.App;
      if (capApp && typeof capApp.addListener === 'function') {
        const handleOrPromise = capApp.addListener('appUrlOpen', (data) => {
          if (data?.url) {
            tryConsume(data.url, false);
          }
        });
        if (handleOrPromise && typeof (handleOrPromise as Promise<{ remove?: () => void }>).then === 'function') {
          void (handleOrPromise as Promise<{ remove?: () => void }>).then((handle) => {
            if (disposed) {
              handle?.remove?.();
            } else {
              removeCapListener = handle?.remove;
            }
          });
        } else if (handleOrPromise && typeof (handleOrPromise as { remove?: () => void }).remove === 'function') {
          removeCapListener = (handleOrPromise as { remove?: () => void }).remove;
        }
      }
    } catch {
      // Non-Capacitor environment or plugin unavailable
    }

    return () => {
      disposed = true;
      window.removeEventListener('pageshow', onLocationCheck);
      window.removeEventListener('popstate', onLocationCheck);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      try {
        removeCapListener?.();
      } catch {
        // ignore cleanup errors
      }
    };
  }, [tryConsume]);

  return { externalCreateSearch, clearExternalCreate };
}
