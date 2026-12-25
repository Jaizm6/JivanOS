export const EXTERNAL_CREATE_SETTLED_EVENT = 'jivanos_external_create_settled';

const MAX_DEDUPE_KEYS = 50;

let externalCreateActive = false;

export function setExternalCreateActive(active: boolean): void {
  externalCreateActive = active;
}

export function isExternalCreateActive(): boolean {
  return externalCreateActive;
}

/**
 * Extracts a query string (starting with `?`) containing `create=` from either
 * a query string or a full http(s)/custom-scheme URL.
 */
export function extractExternalCreateSearch(urlOrSearch: string): string | null {
  if (!urlOrSearch || typeof urlOrSearch !== 'string') return null;
  let search = '';
  if (urlOrSearch.startsWith('?')) {
    search = urlOrSearch;
  } else if (urlOrSearch.includes('://') || urlOrSearch.startsWith('/')) {
    try {
      const parsed = new URL(urlOrSearch, 'https://jivanos.local');
      search = parsed.search;
    } catch {
      const qIdx = urlOrSearch.indexOf('?');
      if (qIdx < 0) return null;
      const hashIdx = urlOrSearch.indexOf('#', qIdx);
      search = hashIdx >= 0 ? urlOrSearch.slice(qIdx, hashIdx) : urlOrSearch.slice(qIdx);
    }
  } else if (urlOrSearch.includes('create=')) {
    search = `?${urlOrSearch}`;
  }
  if (!search || !search.includes('create=')) return null;
  try {
    const params = new URLSearchParams(search);
    if (!params.has('create')) return null;
  } catch {
    return null;
  }
  return search;
}

/**
 * Returns the trimmed `create` payload parameter as a dedupe key.
 */
export function getExternalCreateDedupeKey(urlOrSearch: string): string | null {
  const search = extractExternalCreateSearch(urlOrSearch);
  if (!search) return null;
  try {
    const raw = new URLSearchParams(search).get('create');
    if (raw === null) return null;
    const trimmed = raw.trim();
    return trimmed || search;
  } catch {
    return search;
  }
}

/**
 * Removes `create` and `returnUrl` while preserving all other query params (e.g. `?open=`).
 */
export function stripExternalCreateParams(search: string): string {
  if (!search) return '';
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
    params.delete('create');
    params.delete('returnUrl');
    const rest = params.toString();
    return rest ? `?${rest}` : '';
  } catch {
    return '';
  }
}

/**
 * Adds a key to a bounded Set so repeated lifecycle events never open the confirm sheet twice.
 */
export function rememberExternalCreateKey(seen: Set<string>, key: string): boolean {
  if (!key || seen.has(key)) return false;
  seen.add(key);
  if (seen.size > MAX_DEDUPE_KEYS) {
    const oldest = seen.values().next().value;
    if (oldest !== undefined) seen.delete(oldest);
  }
  return true;
}
