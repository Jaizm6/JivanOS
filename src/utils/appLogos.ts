import type { AppLogoId } from '../types';

export interface AppLogoTheme {
  id: AppLogoId;
  name: string;
  label: string;
  accent: string;
  isDefault?: boolean;
  bgStops: [string, string, string];
  ambientColor: string;
  ambientOpacity: number;
  borderColor: string;
  borderOpacity: number;
  stemStops: [string, string];
  orbStops: [string, string, string];
  ringColor: string;
}

export type AppLogoOption = AppLogoTheme;

export const DEFAULT_APP_LOGO_ID: AppLogoId = 'midnight';
export const APP_LOGO_STORAGE_KEY = 'jivanos_app_logo';
export const APP_LOGO_CHANGE_EVENT = 'jivanos:app-logo-updated';

export const APP_LOGO_OPTIONS: AppLogoTheme[] = [
  {
    id: 'midnight',
    name: 'Midnight',
    label: 'Midnight',
    accent: '#38bdf8',
    isDefault: true,
    bgStops: ['#161F36', '#0B101D', '#070A12'],
    ambientColor: '#6366F1',
    ambientOpacity: 0.22,
    borderColor: '#FFFFFF',
    borderOpacity: 0.1,
    stemStops: ['#FFFFFF', '#E2E8F0'],
    orbStops: ['#818CF8', '#38BDF8', '#34D399'],
    ringColor: '#38BDF8',
  },
  {
    id: 'saffron',
    name: 'Saffron',
    label: 'Saffron',
    accent: '#f27f29',
    bgStops: ['#181F34', '#0B101D', '#070A12'],
    ambientColor: '#F59E0B',
    ambientOpacity: 0.16,
    borderColor: '#FFFFFF',
    borderOpacity: 0.1,
    stemStops: ['#FBBF24', '#F59E0B'],
    orbStops: ['#FFFBEB', '#FEF08A', '#FDE68A'],
    ringColor: '#F59E0B',
  },
  {
    id: 'emerald',
    name: 'Emerald',
    label: 'Emerald',
    accent: '#059669',
    bgStops: ['#149664', '#0B6F4A', '#064B33'],
    ambientColor: '#34D399',
    ambientOpacity: 0.26,
    borderColor: '#FFFFFF',
    borderOpacity: 0.14,
    stemStops: ['#FFFFFF', '#DCFCE7'],
    orbStops: ['#FDE047', '#FBBF24', '#F59E0B'],
    ringColor: '#10B981',
  },
  {
    id: 'indigo',
    name: 'Indigo',
    label: 'Indigo',
    accent: '#6366f1',
    bgStops: ['#4338CA', '#312E81', '#1E1B4B'],
    ambientColor: '#818CF8',
    ambientOpacity: 0.3,
    borderColor: '#FFFFFF',
    borderOpacity: 0.14,
    stemStops: ['#FFFFFF', '#E0E7FF'],
    orbStops: ['#F5D0FE', '#E879F9', '#A78BFA'],
    ringColor: '#6366F1',
  },
  {
    id: 'crimson',
    name: 'Crimson',
    label: 'Crimson',
    accent: '#e11d48',
    bgStops: ['#DB1B4B', '#A31238', '#5E0B22'],
    ambientColor: '#FB7185',
    ambientOpacity: 0.28,
    borderColor: '#FFFFFF',
    borderOpacity: 0.14,
    stemStops: ['#FFFFFF', '#FFE4E6'],
    orbStops: ['#FDE047', '#FBBF24', '#F59E0B'],
    ringColor: '#E11D48',
  },
  {
    id: 'ocean',
    name: 'Ocean',
    label: 'Ocean',
    accent: '#0d9488',
    bgStops: ['#0F9E91', '#0B6F6C', '#064247'],
    ambientColor: '#2DD4BF',
    ambientOpacity: 0.26,
    borderColor: '#FFFFFF',
    borderOpacity: 0.14,
    stemStops: ['#FFFFFF', '#CCFBF1'],
    orbStops: ['#FFA08C', '#FF7668', '#F43F5E'],
    ringColor: '#0D9488',
  },
  {
    id: 'violet',
    name: 'Violet',
    label: 'Violet',
    accent: '#8b5cf6',
    bgStops: ['#8238F5', '#6824D8', '#471594'],
    ambientColor: '#C084FC',
    ambientOpacity: 0.3,
    borderColor: '#FFFFFF',
    borderOpacity: 0.14,
    stemStops: ['#FFFFFF', '#EDE9FE'],
    orbStops: ['#67E8F9', '#2DD4BF', '#34D399'],
    ringColor: '#8B5CF6',
  },
  {
    id: 'light',
    name: 'Light',
    label: 'Light',
    accent: '#2563eb',
    bgStops: ['#FFFFFF', '#F3F6FB', '#E7EDF6'],
    ambientColor: '#93C5FD',
    ambientOpacity: 0.14,
    borderColor: '#CBD5E1',
    borderOpacity: 0.9,
    stemStops: ['#1E293B', '#0F172A'],
    orbStops: ['#3B82F6', '#06B6D4', '#14B8A6'],
    ringColor: '#64748B',
  },
  {
    id: 'graphite',
    name: 'Graphite',
    label: 'Graphite',
    accent: '#64748b',
    bgStops: ['#2A2E37', '#1B1E25', '#111318'],
    ambientColor: '#94A3B8',
    ambientOpacity: 0.16,
    borderColor: '#FFFFFF',
    borderOpacity: 0.11,
    stemStops: ['#F8FAFC', '#CBD5E1'],
    orbStops: ['#FFFFFF', '#E2E8F0', '#94A3B8'],
    ringColor: '#475569',
  },
];

const APP_LOGO_MAP: Record<AppLogoId, AppLogoTheme> = APP_LOGO_OPTIONS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<AppLogoId, AppLogoTheme>
);

export function isValidAppLogoId(value: unknown): value is AppLogoId {
  return typeof value === 'string' && value in APP_LOGO_MAP;
}

export function getAppLogoTheme(logoId?: AppLogoId | string | null): AppLogoTheme {
  if (logoId && isValidAppLogoId(logoId)) {
    return APP_LOGO_MAP[logoId];
  }
  return APP_LOGO_MAP[DEFAULT_APP_LOGO_ID];
}

export function getAppLogoOption(id?: AppLogoId | string | null): AppLogoOption {
  return getAppLogoTheme(id);
}

export function getSavedAppLogo(): AppLogoId {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(APP_LOGO_STORAGE_KEY);
      if (isValidAppLogoId(saved)) {
        return saved;
      }
    }
  } catch {}
  return DEFAULT_APP_LOGO_ID;
}

export function setSavedAppLogo(logoId: AppLogoId): void {
  const safeId: AppLogoId = isValidAppLogoId(logoId) ? logoId : DEFAULT_APP_LOGO_ID;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(APP_LOGO_STORAGE_KEY, safeId);
    }
  } catch {}
  applyAppLogoFavicon(safeId);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(APP_LOGO_CHANGE_EVENT, { detail: safeId }));
  }
}

export function buildAppLogoSvgMarkup(logoId: AppLogoId): string {
  const t = getAppLogoTheme(logoId);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <defs>
    <linearGradient id="jivanCanvas" x1="48" y1="24" x2="464" y2="488" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${t.bgStops[0]}" />
      <stop offset="55%" stop-color="${t.bgStops[1]}" />
      <stop offset="100%" stop-color="${t.bgStops[2]}" />
    </linearGradient>
    <radialGradient id="jivanAmbient" cx="38%" cy="32%" r="58%">
      <stop offset="0%" stop-color="${t.ambientColor}" stop-opacity="${t.ambientOpacity}" />
      <stop offset="100%" stop-color="${t.bgStops[2]}" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="jivanOrb" x1="170" y1="148" x2="238" y2="216" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${t.orbStops[0]}" />
      <stop offset="52%" stop-color="${t.orbStops[1]}" />
      <stop offset="100%" stop-color="${t.orbStops[2]}" />
    </linearGradient>
    <linearGradient id="jivanStem" x1="326" y1="150" x2="188" y2="364" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${t.stemStops[0]}" />
      <stop offset="100%" stop-color="${t.stemStops[1]}" />
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="120" fill="url(#jivanCanvas)" />
  <rect width="512" height="512" rx="120" fill="url(#jivanAmbient)" />
  <rect x="2" y="2" width="508" height="508" rx="118" stroke="${t.borderColor}" stroke-opacity="${t.borderOpacity}" stroke-width="4" />
  <path d="M326 154 V276 A74 74 0 0 1 184 307" stroke="url(#jivanStem)" stroke-width="46" stroke-linecap="round" stroke-linejoin="round" />
  <circle cx="204" cy="182" r="35" fill="url(#jivanOrb)" />
</svg>`;
}

/**
 * Updates --app-logo-accent and live browser/PWA favicon & apple-touch-icon links
 * to match the user's selected JivanOS app logo.
 */
export function applyAppLogoFavicon(logoId?: AppLogoId | string): void {
  if (typeof document === 'undefined') return;
  try {
    const option = getAppLogoOption(logoId);
    document.documentElement.style.setProperty('--app-logo-accent', option.accent);

    const svg = buildAppLogoSvgMarkup(option.id);
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

    let iconLinks = document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]');
    if (iconLinks.length === 0) {
      const svgLink = document.createElement('link');
      svgLink.rel = 'icon';
      svgLink.type = 'image/svg+xml';
      svgLink.href = dataUrl;
      document.head.appendChild(svgLink);
    } else {
      iconLinks.forEach((link) => {
        link.type = 'image/svg+xml';
        link.href = dataUrl;
      });
    }

    const appleLink = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (appleLink) {
      appleLink.href = dataUrl;
    }
  } catch {
    // Ignore restricted DOM contexts
  }
}
