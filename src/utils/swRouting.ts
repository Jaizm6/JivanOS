export interface SwEnvInfo {
  hostname: string;
  protocol: string;
  hasTauri?: boolean;
  isCapacitorNative?: boolean;
}

export interface SwFetchDecisionInput {
  method: string;
  requestUrl: string;
  requestMode?: string;
  selfOrigin: string;
  precacheAssets: readonly string[];
}

export type SwFetchStrategy =
  | { action: 'bypass' }
  | { action: 'navigate'; fallbackKey: '/index.html'; ignoreSearch: true }
  | { action: 'static'; cacheKey: string };

/**
 * Pure helper controlling where /sw.js is registered.
 * Enabled on github.io and normal HTTPS origins; disabled on Tauri, Capacitor,
 * localhost, 127.0.0.1, and AI Studio dev previews (ais-dev-*).
 */
export function shouldEnableServiceWorker(env: SwEnvInfo): boolean {
  if (env.hasTauri || env.isCapacitorNative) return false;
  const protocol = String(env.protocol || '').toLowerCase();
  if (protocol === 'tauri:' || protocol === 'asset:') return false;
  const hostname = String(env.hostname || '').toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname.includes('tauri') ||
    hostname.startsWith('ais-dev-')
  ) {
    return false;
  }
  return true;
}

/**
 * Pure fetch-routing decision shared in contract with public/sw.js.
 * Navigation requests (including /?create=..., /?open=task:..., /?open=source:...)
 * always resolve to the root app shell fallback with ignoreSearch: true.
 */
export function decideSwFetchStrategy(input: SwFetchDecisionInput): SwFetchStrategy {
  if (input.method !== 'GET') {
    return { action: 'bypass' };
  }

  let url: URL;
  try {
    url = new URL(input.requestUrl);
  } catch {
    return { action: 'bypass' };
  }

  if (
    url.origin !== input.selfOrigin ||
    url.pathname.startsWith('/api') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/@') ||
    url.pathname.endsWith('.tsx') ||
    url.pathname.endsWith('.ts') ||
    url.protocol.startsWith('ws')
  ) {
    return { action: 'bypass' };
  }

  // Navigation requests (even with query strings like /?create=... or /?open=source:...)
  // always use network-first with ignoreSearch app-shell fallback.
  if (input.requestMode === 'navigate') {
    return {
      action: 'navigate',
      fallbackKey: '/index.html',
      ignoreSearch: true,
    };
  }

  // Skip Vite HMR cache-busting asset params on non-navigation requests
  if (url.searchParams.has('t') || url.searchParams.has('v')) {
    return { action: 'bypass' };
  }

  if (url.pathname.startsWith('/assets/') || input.precacheAssets.includes(url.pathname)) {
    return {
      action: 'static',
      cacheKey: input.requestUrl,
    };
  }

  return { action: 'bypass' };
}
