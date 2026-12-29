/**
 * Direct Google OAuth 2.0 Client for JivanOS
 *
 * Multi-runtime architecture (Zero Firebase / zero server-side secret dependency):
 * - Web: Google Identity Services (GIS) using VITE_GOOGLE_WEB_CLIENT_ID (in-memory tokens only).
 * - Tauri v2 Desktop: Installed App Authorization Code + PKCE (S256) loopback via Rust commands
 *   (`oauth_start_loopback`, `@tauri-apps/plugin-shell`, `oauth_wait_callback`, `oauth_cancel_loopback`)
 *   using VITE_GOOGLE_DESKTOP_CLIENT_ID and PKCE (S256) with OS keychain persistence.
 * - Android Capacitor: Native Google Sign-In SDK (`com.jaiz.jivanos`).
 * - Separates Google Drive (`drive.appdata`) from Profile Sign-In (`openid email profile`)
 *   so connecting Google Drive never auto-signs-in Profile or vice versa.
 */

import type { Auth } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { KeychainService } from '../desktop/KeychainService';
import {
  DesktopOAuthTokenBundle,
  getGoogleDesktopCredentials,
  getValidDesktopOAuthToken,
  runDesktopOAuthLoopback,
} from '../desktop/OAuthLoopback';

export interface GoogleProfileUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const GDRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const PROFILE_SCOPE = 'openid email profile';

let cachedServerClientId: string | null = null;
let gisLoadPromise: Promise<any> | null = null;
let cachedFirebaseAuth: Auth | null = null;
let firebaseAuthListenerRegistered = false;
let isFirebaseSigningIn = false;

// Strictly in-memory OAuth state (cleared on page unload/disconnect)
let inMemoryGDriveToken: string | null = null;
let inMemoryGDriveTokenExpiresAt = 0;
let inMemoryGDriveEmail: string | null = null;
let inMemoryGDriveDisplayName: string | null = null;

let inMemoryProfileToken: string | null = null;
let inMemoryProfileUser: GoogleProfileUser | null = null;

function getRuntimeFirebaseConfig(): Record<string, any> | undefined {
  if (typeof window === 'undefined') return undefined;
  const globalCfg = (window as any).__JIVANOS_FIREBASE_CONFIG__;
  if (globalCfg && typeof globalCfg === 'object') {
    return globalCfg as Record<string, any>;
  }
  const env = (import.meta as any).env || {};
  const apiKey = String(env.VITE_FIREBASE_API_KEY || '').trim();
  const authDomain = String(env.VITE_FIREBASE_AUTH_DOMAIN || '').trim();
  if (apiKey && authDomain) {
    return {
      apiKey,
      authDomain,
      projectId: String(env.VITE_FIREBASE_PROJECT_ID || '').trim() || undefined,
      appId: String(env.VITE_FIREBASE_APP_ID || '').trim() || undefined,
      oAuthClientId: String(env.VITE_GOOGLE_WEB_CLIENT_ID || '').trim() || undefined,
    };
  }
  return firebaseConfig as Record<string, any>;
}

type FirebaseAuthModule = typeof import('firebase/auth');

let cachedFirebaseAuthModule: FirebaseAuthModule | null = null;
let firebaseLoadPromise: Promise<{ auth: Auth; authMod: FirebaseAuthModule } | null> | null = null;

async function loadFirebaseAuth(): Promise<{ auth: Auth; authMod: FirebaseAuthModule } | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const cfg = getRuntimeFirebaseConfig();
  if (!cfg?.apiKey || !cfg?.authDomain) return null;

  if (cachedFirebaseAuth && cachedFirebaseAuthModule) {
    return { auth: cachedFirebaseAuth, authMod: cachedFirebaseAuthModule };
  }

  if (!firebaseLoadPromise) {
    firebaseLoadPromise = (async () => {
      const [appMod, authMod] = await Promise.all([
        import('firebase/app'),
        import('firebase/auth'),
      ]);
      const app = appMod.getApps().length > 0 ? appMod.getApp() : appMod.initializeApp(cfg);
      const auth = authMod.getAuth(app);
      cachedFirebaseAuth = auth;
      cachedFirebaseAuthModule = authMod;
      if (!firebaseAuthListenerRegistered) {
        firebaseAuthListenerRegistered = true;
        authMod.onAuthStateChanged(auth, (user) => {
          if (!user && !isFirebaseSigningIn) {
            inMemoryGDriveToken = null;
            inMemoryGDriveTokenExpiresAt = 0;
            inMemoryGDriveEmail = null;
            inMemoryGDriveDisplayName = null;
            inMemoryProfileToken = null;
            inMemoryProfileUser = null;
          }
        });
      }
      return { auth, authMod };
    })();
  }
  return firebaseLoadPromise;
}

function mapFirebaseAuthError(error: any): Error {
  const code = String(error?.code || '');
  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    code === 'auth/user-cancelled'
  ) {
    return new Error('Google sign-in was cancelled.');
  }
  if (code === 'auth/popup-blocked') {
    return new Error('Popup blocked by browser. Please allow popups for this site and retry.');
  }
  if (code === 'auth/unauthorized-domain') {
    return new Error('This web domain is not authorized for Google Sign-In yet.');
  }
  if (code === 'auth/network-request-failed') {
    return new Error('Network error while contacting Google Sign-In. Please check your connection and try again.');
  }
  return new Error(error?.message || 'Google sign-in could not be completed.');
}

export function isTauriDesktop(): boolean {
  if (typeof window === 'undefined') return false;
  return '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
}

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const cap = (window as any).Capacitor;
    if (cap && typeof cap.isNativePlatform === 'function') {
      return Boolean(cap.isNativePlatform());
    }
    return Boolean(cap?.isNative);
  } catch {
    return false;
  }
}

export function isRunningInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function getGoogleDesktopClientId(): string {
  return getGoogleDesktopCredentials().clientId;
}

export function getGoogleDesktopClientSecret(): string {
  return getGoogleDesktopCredentials().clientSecret;
}

export function getGoogleWebClientId(): string {
  const envId = String((import.meta as any).env?.VITE_GOOGLE_WEB_CLIENT_ID || '').trim();
  if (envId && !envId.includes('PASTE_YOUR')) return envId;
  if (cachedServerClientId) return cachedServerClientId;
  const firebaseClientId = String(getRuntimeFirebaseConfig()?.oAuthClientId || '').trim();
  return firebaseClientId || '';
}

export async function resolveGoogleWebClientId(): Promise<string> {
  const direct = getGoogleWebClientId();
  if (direct) return direct;

  try {
    const res = await fetch('/api/sync/oauth-config');
    if (res.ok) {
      const data = await res.json();
      const candidate = String(data?.gdriveClientId || '').trim();
      if (candidate && !candidate.includes('PASTE_YOUR')) {
        cachedServerClientId = candidate;
        return candidate;
      }
    }
  } catch {
    // Offline or standalone SPA without backend proxy
  }

  return '';
}

export function getInMemoryGDriveToken(): string | null {
  if (!inMemoryGDriveToken) return null;
  if (inMemoryGDriveTokenExpiresAt > 0 && Date.now() > inMemoryGDriveTokenExpiresAt - 15_000) {
    inMemoryGDriveToken = null;
    inMemoryGDriveTokenExpiresAt = 0;
    return null;
  }
  return inMemoryGDriveToken;
}

export function setInMemoryGDriveToken(token: string | null, expiresInSec?: number): void {
  const clean = token ? token.trim() : '';
  inMemoryGDriveToken = clean || null;
  inMemoryGDriveTokenExpiresAt =
    clean && typeof expiresInSec === 'number' && expiresInSec > 0
      ? Date.now() + expiresInSec * 1000
      : 0;
}

export function clearInMemoryGDriveToken(): void {
  const tokenToRevoke = inMemoryGDriveToken;
  inMemoryGDriveToken = null;
  inMemoryGDriveTokenExpiresAt = 0;
  inMemoryGDriveEmail = null;
  inMemoryGDriveDisplayName = null;
  if (tokenToRevoke && typeof window !== 'undefined') {
    try {
      (window as any).google?.accounts?.oauth2?.revoke?.(tokenToRevoke, () => {});
    } catch {}
  }
  if (!inMemoryProfileUser && cachedFirebaseAuth?.currentUser && cachedFirebaseAuthModule) {
    cachedFirebaseAuthModule.signOut(cachedFirebaseAuth).catch(() => {});
  }
}

export function getInMemoryGDriveEmail(): string | null {
  return inMemoryGDriveEmail;
}

export function getInMemoryGDriveDisplayName(): string | null {
  return inMemoryGDriveDisplayName;
}

export function setInMemoryGDriveProfile(email?: string | null, displayName?: string | null): void {
  inMemoryGDriveEmail = email || null;
  inMemoryGDriveDisplayName = displayName || null;
}

export function getInMemoryGoogleProfileUser(): GoogleProfileUser | null {
  return inMemoryProfileUser;
}

export function loadGoogleIdentityServices(): Promise<any> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Sign-In requires a browser environment.'));
  }

  const existing = (window as any).google?.accounts?.oauth2;
  if (existing) return Promise.resolve((window as any).google);

  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SCRIPT_URL}"]`
    );

    const onReady = () => {
      if ((window as any).google?.accounts?.oauth2) {
        resolve((window as any).google);
      } else {
        gisLoadPromise = null;
        reject(new Error('Google Identity Services loaded without OAuth2 support.'));
      }
    };

    const onError = () => {
      gisLoadPromise = null;
      reject(new Error('Could not load Google Sign-In script. Please check your internet connection.'));
    };

    if (existingScript) {
      existingScript.addEventListener('load', onReady, { once: true });
      existingScript.addEventListener('error', onError, { once: true });
      setTimeout(() => {
        if ((window as any).google?.accounts?.oauth2) onReady();
      }, 250);
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = onReady;
    script.onerror = onError;
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

async function requestGisAccessToken(clientId: string, scope: string, prompt: string = 'select_account'): Promise<{
  accessToken: string;
  expiresIn: number;
}> {
  const google = await loadGoogleIdentityServices();
  return new Promise((resolve, reject) => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('Google OAuth consent timed out. Please try again.'));
      }
    }, 120_000);

    try {
      const tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope,
        callback: (response: any) => {
          window.clearTimeout(timeout);
          if (settled) return;
          settled = true;

          if (!response || response.error) {
            const errCode = response?.error || 'access_denied';
            if (errCode === 'popup_closed_by_user' || errCode === 'access_denied') {
              reject(new Error('Google sign-in was cancelled.'));
            } else {
              reject(new Error(response?.error_description || `Google OAuth error: ${errCode}`));
            }
            return;
          }

          if (!response.access_token) {
            reject(new Error('Google did not return an OAuth access token.'));
            return;
          }

          resolve({
            accessToken: String(response.access_token),
            expiresIn: Number(response.expires_in || 3500),
          });
        },
        error_callback: (err: any) => {
          window.clearTimeout(timeout);
          if (settled) return;
          settled = true;
          const errType = err?.type || '';
          if (errType === 'popup_closed') {
            reject(new Error('Google sign-in popup was closed before completing.'));
          } else if (errType === 'popup_failed_to_open') {
            reject(new Error('Popup blocked by browser. Please allow popups for this site and retry.'));
          } else {
            reject(new Error(err?.message || 'Google sign-in popup could not open.'));
          }
        },
      });

      tokenClient.requestAccessToken({ prompt });
    } catch (e: any) {
      window.clearTimeout(timeout);
      if (!settled) {
        settled = true;
        reject(new Error(e?.message || 'Failed to launch Google sign-in.'));
      }
    }
  });
}

function syncDriveMemoryFromBundle(bundle: DesktopOAuthTokenBundle): void {
  const expiresInSec = Math.max(60, Math.floor((bundle.expiresAt - Date.now()) / 1000));
  setInMemoryGDriveToken(bundle.accessToken, expiresInSec);
  setInMemoryGDriveProfile(bundle.email || null, bundle.name || null);
}

async function fetchGoogleUserInfo(accessToken: string): Promise<{
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}> {
  try {
    const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (infoRes.ok) {
      const info = await infoRes.json();
      return {
        uid: String(info?.sub || info?.email || `google_${Date.now()}`),
        email: info?.email ? String(info.email) : null,
        displayName: info?.name ? String(info.name) : null,
        photoURL: info?.picture ? String(info.picture) : null,
      };
    }
  } catch {}
  return {
    uid: `google_${Date.now()}`,
    email: null,
    displayName: null,
    photoURL: null,
  };
}

/**
 * Tauri v2 Desktop Google Drive connection via Authorization Code + PKCE loopback.
 */
export async function connectGoogleDriveTauri(): Promise<{
  accessToken: string;
  email: string | null;
  displayName: string | null;
}> {
  const bundle = await runDesktopOAuthLoopback('gdrive');
  let email = bundle.email || null;
  let displayName = bundle.name || null;

  const info = await fetchGoogleUserInfo(bundle.accessToken);
  if (info.email) email = info.email;
  if (info.displayName) displayName = info.displayName;

  if (!email) {
    try {
      const aboutRes = await fetch(
        'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress)',
        { headers: { Authorization: `Bearer ${bundle.accessToken}` } }
      );
      if (aboutRes.ok) {
        const aboutData = await aboutRes.json();
        email = aboutData?.user?.emailAddress || email;
        displayName = aboutData?.user?.displayName || displayName;
      }
    } catch {}
  }

  const enriched: DesktopOAuthTokenBundle = {
    ...bundle,
    email: email || undefined,
    name: displayName || email || 'Google Drive',
    accountId: info.uid || bundle.accountId,
  };
  await KeychainService.setToken('gdrive', JSON.stringify(enriched));
  syncDriveMemoryFromBundle(enriched);

  return {
    accessToken: enriched.accessToken,
    email,
    displayName,
  };
}

/**
 * Loads or silently refreshes the Tauri Desktop Google Drive OAuth token from OS keychain.
 */
export async function getValidTauriDriveToken(): Promise<DesktopOAuthTokenBundle | null> {
  if (!isTauriDesktop()) return null;
  const bundle = await getValidDesktopOAuthToken('gdrive');
  if (!bundle?.accessToken) {
    inMemoryGDriveToken = null;
    inMemoryGDriveTokenExpiresAt = 0;
    return null;
  }
  syncDriveMemoryFromBundle(bundle);
  return bundle;
}

export async function disconnectGoogleDriveTauri(): Promise<void> {
  const cachedRaw = KeychainService.getCachedTokenSync('gdrive');
  let tokenToRevoke = inMemoryGDriveToken;
  if (!tokenToRevoke && cachedRaw) {
    try {
      const parsed = JSON.parse(cachedRaw) as DesktopOAuthTokenBundle;
      tokenToRevoke = parsed.refreshToken || parsed.accessToken || null;
    } catch {}
  }
  clearInMemoryGDriveToken();
  await KeychainService.deleteToken('gdrive');
  if (tokenToRevoke) {
    fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tokenToRevoke)}`, {
      method: 'POST',
    }).catch(() => {});
  }
}

export async function silentReAuthGoogleProfileTauri(): Promise<GoogleProfileUser | null> {
  if (!isTauriDesktop()) return null;
  const bundle = await getValidDesktopOAuthToken('gdrive_profile');
  if (!bundle?.accessToken) return null;
  inMemoryProfileToken = bundle.accessToken;
  const info = await fetchGoogleUserInfo(bundle.accessToken);
  const user: GoogleProfileUser = {
    uid: info.uid || bundle.accountId || `google_${Date.now()}`,
    email: info.email || bundle.email || null,
    displayName: info.displayName || bundle.name || null,
    photoURL: info.photoURL || null,
  };
  inMemoryProfileUser = user;
  return user;
}

/**
 * Connect Google Drive AppData (`drive.appdata` scope).
 * - On Tauri Desktop: runs Installed App Authorization Code + PKCE loopback via system browser.
 * - On Web: uses Firebase Authentication GoogleAuthProvider popup when runtime Firebase config is supplied,
 *   or Google Identity Services (GIS) with VITE_GOOGLE_WEB_CLIENT_ID.
 */
export async function connectGoogleDriveWithGIS(overrideClientId?: string): Promise<{
  accessToken: string;
  email: string | null;
  displayName: string | null;
}> {
  if (isTauriDesktop()) {
    return connectGoogleDriveTauri();
  }

  const customClientId = (overrideClientId || '').trim();
  const configuredClientId = String(getRuntimeFirebaseConfig()?.oAuthClientId || '').trim();

  if (!customClientId || customClientId === configuredClientId) {
    const fb = await loadFirebaseAuth();
    if (fb) {
      const { auth, authMod } = fb;
      const provider = new authMod.GoogleAuthProvider();
      provider.addScope(GDRIVE_SCOPE);
      provider.addScope('https://www.googleapis.com/auth/userinfo.email');
      provider.addScope('https://www.googleapis.com/auth/userinfo.profile');
      provider.setCustomParameters({ prompt: 'select_account' });

      isFirebaseSigningIn = true;
      try {
        const result = await authMod.signInWithPopup(auth, provider);
        const credential = authMod.GoogleAuthProvider.credentialFromResult(result);
        const accessToken = credential?.accessToken;
        if (!accessToken) {
          throw new Error(
            'Google sign-in did not return a Drive access token. Please allow Google Drive access and try again.'
          );
        }

        setInMemoryGDriveToken(accessToken, 3500);
        let email: string | null = result.user?.email || null;
        let displayName: string | null = result.user?.displayName || null;
        setInMemoryGDriveProfile(email, displayName);

        if (!email || !displayName) {
          try {
            const aboutRes = await fetch(
              'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress)',
              {
                headers: { Authorization: `Bearer ${accessToken}` },
              }
            );
            if (aboutRes.ok) {
              const aboutData = await aboutRes.json();
              email = aboutData?.user?.emailAddress || email;
              displayName = aboutData?.user?.displayName || displayName;
              setInMemoryGDriveProfile(email, displayName);
            }
          } catch {
            // Drive badge lookup is optional; token itself is already ready
          }
        }

        return { accessToken, email, displayName };
      } catch (err: any) {
        if (err instanceof Error && !('code' in err)) {
          throw err;
        }
        throw mapFirebaseAuthError(err);
      } finally {
        isFirebaseSigningIn = false;
      }
    }
  }

  const clientId = customClientId || (await resolveGoogleWebClientId());
  if (!clientId) {
    throw new Error(
      'Google OAuth Web Client ID is not configured. Add VITE_GOOGLE_WEB_CLIENT_ID in environment settings.'
    );
  }

  const { accessToken, expiresIn } = await requestGisAccessToken(clientId, GDRIVE_SCOPE, 'select_account');
  setInMemoryGDriveToken(accessToken, expiresIn);

  let email: string | null = null;
  let displayName: string | null = null;
  try {
    const aboutRes = await fetch(
      'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress)',
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (aboutRes.ok) {
      const aboutData = await aboutRes.json();
      email = aboutData?.user?.emailAddress || null;
      displayName = aboutData?.user?.displayName || null;
      setInMemoryGDriveProfile(email, displayName);
    }
  } catch {
    // Drive badge lookup is optional; token itself is already ready
  }

  return { accessToken, email, displayName };
}

/**
 * Explicit Google Sign-In for Profile (`userinfo.email` / `userinfo.profile` ONLY).
 * Populates local user profile without touching Google Drive sync state.
 */
export async function signInWithGoogleProfileGIS(): Promise<GoogleProfileUser> {
  // On Tauri v2 Desktop, bypass browser popups and run Installed App Authorization Code + PKCE loopback
  if (isTauriDesktop()) {
    const bundle = await runDesktopOAuthLoopback('gdrive_profile');
    inMemoryProfileToken = bundle.accessToken;
    const info = await fetchGoogleUserInfo(bundle.accessToken);
    const enriched: DesktopOAuthTokenBundle = {
      ...bundle,
      email: info.email || undefined,
      name: info.displayName || info.email || undefined,
      accountId: info.uid,
    };
    await KeychainService.setToken('gdrive_profile', JSON.stringify(enriched));
    const user: GoogleProfileUser = {
      uid: info.uid,
      email: info.email,
      displayName: info.displayName,
      photoURL: info.photoURL,
    };
    inMemoryProfileUser = user;
    return user;
  }

  // On Android APK, native Google Sign-In can be delegated if GoogleAuth plugin exists
  if (isCapacitorNative()) {
    const capPlugins = (window as any).Capacitor?.Plugins;
    if (capPlugins?.GoogleAuth?.signIn) {
      const res = await capPlugins.GoogleAuth.signIn();
      const user: GoogleProfileUser = {
        uid: String(res?.id || res?.email || `google_${Date.now()}`),
        email: res?.email || null,
        displayName: res?.name || res?.displayName || null,
        photoURL: res?.imageUrl || null,
      };
      inMemoryProfileUser = user;
      return user;
    }
  }

  const fb = await loadFirebaseAuth();
  if (fb) {
    const { auth, authMod } = fb;
    const provider = new authMod.GoogleAuthProvider();
    provider.addScope('https://www.googleapis.com/auth/userinfo.email');
    provider.addScope('https://www.googleapis.com/auth/userinfo.profile');
    provider.setCustomParameters({ prompt: 'select_account' });

    isFirebaseSigningIn = true;
    try {
      const result = await authMod.signInWithPopup(auth, provider);
      const credential = authMod.GoogleAuthProvider.credentialFromResult(result);
      inMemoryProfileToken = credential?.accessToken || null;
      const user: GoogleProfileUser = {
        uid: String(result.user?.uid || result.user?.email || `google_${Date.now()}`),
        email: result.user?.email || null,
        displayName: result.user?.displayName || null,
        photoURL: result.user?.photoURL || null,
      };
      inMemoryProfileUser = user;
      return user;
    } catch (err: any) {
      if (err instanceof Error && !('code' in err)) {
        throw err;
      }
      throw mapFirebaseAuthError(err);
    } finally {
      isFirebaseSigningIn = false;
    }
  }

  const clientId = await resolveGoogleWebClientId();
  if (!clientId) {
    throw new Error(
      'Google OAuth Web Client ID is not configured. Add VITE_GOOGLE_WEB_CLIENT_ID in environment settings.'
    );
  }

  const { accessToken } = await requestGisAccessToken(clientId, PROFILE_SCOPE, 'select_account');
  inMemoryProfileToken = accessToken;

  const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!infoRes.ok) {
    throw new Error('Could not load Google profile information after sign-in.');
  }

  const info = await infoRes.json();
  const user: GoogleProfileUser = {
    uid: String(info?.sub || info?.email || `google_${Date.now()}`),
    email: info?.email ? String(info.email) : null,
    displayName: info?.name ? String(info.name) : null,
    photoURL: info?.picture ? String(info.picture) : null,
  };
  inMemoryProfileUser = user;
  return user;
}

export async function signOutGoogleProfileGIS(): Promise<void> {
  const tokenToRevoke = inMemoryProfileToken;
  inMemoryProfileToken = null;
  inMemoryProfileUser = null;

  if (isTauriDesktop()) {
    await KeychainService.deleteToken('gdrive_profile').catch(() => {});
    if (tokenToRevoke) {
      fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tokenToRevoke)}`, {
        method: 'POST',
      }).catch(() => {});
    }
    return;
  }

  if (tokenToRevoke && typeof window !== 'undefined') {
    try {
      (window as any).google?.accounts?.oauth2?.revoke?.(tokenToRevoke, () => {});
    } catch {}
  }

  if (!getInMemoryGDriveToken() && cachedFirebaseAuth?.currentUser && cachedFirebaseAuthModule) {
    await cachedFirebaseAuthModule.signOut(cachedFirebaseAuth).catch(() => {});
  }

  if (isCapacitorNative()) {
    try {
      const capPlugins = (window as any).Capacitor?.Plugins;
      if (capPlugins?.GoogleAuth?.signOut) {
        await capPlugins.GoogleAuth.signOut();
      }
    } catch {}
  }
}
