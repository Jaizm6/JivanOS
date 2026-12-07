import React, { createContext, useContext, useEffect, useId, useState } from 'react';
import type { AppLogoId } from '../../types';
import {
  APP_LOGO_CHANGE_EVENT,
  type AppLogoOption,
  DEFAULT_APP_LOGO_ID,
  getAppLogoOption,
  getAppLogoTheme,
  getSavedAppLogo,
  isValidAppLogoId,
} from '../../utils/appLogos';

const AppLogoContext = createContext<AppLogoId | undefined>(undefined);

export function AppLogoProvider({
  logoId,
  children,
}: {
  logoId?: AppLogoId;
  children: React.ReactNode;
}) {
  return (
    <AppLogoContext.Provider value={logoId ?? DEFAULT_APP_LOGO_ID}>
      {children}
    </AppLogoContext.Provider>
  );
}

interface JivanLogoMarkProps {
  className?: string;
  /** When true, renders the icon inside its themed squircle container */
  withFrame?: boolean;
  /** Optional explicit logo theme override (used in logo picker previews) */
  variant?: AppLogoId;
}

function useActiveAppLogo(override?: AppLogoId): AppLogoId {
  const contextLogoId = useContext(AppLogoContext);
  const [savedLogo, setSavedLogo] = useState<AppLogoId>(() => getSavedAppLogo());

  useEffect(() => {
    if (override) return;
    const handleChange = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (isValidAppLogoId(detail)) {
        setSavedLogo(detail);
      } else {
        setSavedLogo(getSavedAppLogo());
      }
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'jivanos_app_logo') {
        setSavedLogo(getSavedAppLogo());
      }
    };
    window.addEventListener(APP_LOGO_CHANGE_EVENT, handleChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(APP_LOGO_CHANGE_EVENT, handleChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, [override]);

  return override || contextLogoId || savedLogo;
}

export function useAppLogo(override?: AppLogoId): AppLogoOption {
  const activeId = useActiveAppLogo(override);
  return getAppLogoOption(activeId);
}

/**
 * Minimalist geometric JivanOS emblem:
 * A single sculptural "J" cradle paired with a luminous vitality orb,
 * dynamically styled using the user's selected AppLogoId variant.
 */
export const JivanLogoMark: React.FC<JivanLogoMarkProps> = ({
  className = 'w-6 h-6',
  withFrame = false,
  variant,
}) => {
  const activeId = useActiveAppLogo(variant);
  const logoTheme = getAppLogoTheme(activeId);

  const uid = useId().replace(/:/g, '');
  const bgGradId = `jivan-bg-${uid}`;
  const ambientGradId = `jivan-amb-${uid}`;
  const stemGradId = `jivan-stem-${uid}`;
  const orbGradId = `jivan-orb-${uid}`;

  if (withFrame) {
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
        <defs>
          <linearGradient id={bgGradId} x1="6" y1="3" x2="58" y2="61" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={logoTheme.bgStops[0]} />
            <stop offset="55%" stopColor={logoTheme.bgStops[1]} />
            <stop offset="100%" stopColor={logoTheme.bgStops[2]} />
          </linearGradient>
          <radialGradient id={ambientGradId} cx="38%" cy="32%" r="58%">
            <stop
              offset="0%"
              stopColor={logoTheme.ambientColor}
              stopOpacity={logoTheme.ambientOpacity}
            />
            <stop offset="100%" stopColor={logoTheme.bgStops[2]} stopOpacity="0" />
          </radialGradient>
          <linearGradient id={stemGradId} x1="40.75" y1="18.75" x2="23.5" y2="45.5" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={logoTheme.stemStops[0]} />
            <stop offset="100%" stopColor={logoTheme.stemStops[1]} />
          </linearGradient>
          <linearGradient id={orbGradId} x1="21.25" y1="18.5" x2="29.75" y2="27" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={logoTheme.orbStops[0]} />
            <stop offset="52%" stopColor={logoTheme.orbStops[1]} />
            <stop offset="100%" stopColor={logoTheme.orbStops[2]} />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="15" fill={`url(#${bgGradId})`} />
        <rect width="64" height="64" rx="15" fill={`url(#${ambientGradId})`} />
        <rect
          x="0.75"
          y="0.75"
          width="62.5"
          height="62.5"
          rx="14.25"
          stroke={logoTheme.borderColor}
          strokeOpacity={logoTheme.borderOpacity}
          strokeWidth="1.25"
        />
        <path
          d="M40.75 19.25 V34.5 A9.25 9.25 0 0 1 23 38.4"
          stroke={`url(#${stemGradId})`}
          strokeWidth="5.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="25.5" cy="22.75" r="4.35" fill={`url(#${orbGradId})`} />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={orbGradId} x1="17" y1="14" x2="30" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={logoTheme.orbStops[0]} />
          <stop offset="52%" stopColor={logoTheme.orbStops[1]} />
          <stop offset="100%" stopColor={logoTheme.orbStops[2]} />
        </linearGradient>
      </defs>
      <path
        d="M42.5 14.5 V34.5 A11.75 11.75 0 0 1 20 39.4"
        stroke="currentColor"
        strokeWidth="6.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="23.25" cy="19" r="5.25" fill={`url(#${orbGradId})`} />
    </svg>
  );
};

interface JivanLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  showText?: boolean;
  subtitle?: string;
  className?: string;
  variant?: AppLogoId;
  onClick?: () => void;
}

export const JivanLogo: React.FC<JivanLogoProps> = ({
  size = 'md',
  showText = true,
  subtitle,
  className = '',
  variant,
  onClick,
}) => {
  const activeLogo = useAppLogo(variant);

  const iconDimensions = {
    xs: 'w-6 h-6',
    sm: 'w-8 h-8',
    md: 'w-10 h-10',
    lg: 'w-12 h-12',
    xl: 'w-16 h-16',
  }[size];

  const titleSizes = {
    xs: 'text-xs',
    sm: 'text-sm',
    md: 'text-base',
    lg: 'text-xl',
    xl: 'text-2xl',
  }[size];

  const subtitleSizes = {
    xs: 'text-[9px]',
    sm: 'text-[10px]',
    md: 'text-[11px]',
    lg: 'text-xs',
    xl: 'text-xs',
  }[size];

  return (
    <div
      onClick={onClick}
      className={`inline-flex items-center gap-2.5 select-none ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      <JivanLogoMark
        withFrame
        variant={variant}
        className={`${iconDimensions} shrink-0 drop-shadow-xs transition-transform duration-150 hover:scale-[1.03]`}
      />

      {showText && (
        <div className="flex flex-col min-w-0 justify-center">
          <span className={`${titleSizes} font-bold tracking-tight leading-none whitespace-nowrap`}>
            <span className="text-slate-900 dark:text-white">Jivan</span>
            <span
              className="transition-colors duration-200"
              style={{ color: activeLogo.accent }}
            >
              OS
            </span>
          </span>
          {subtitle && (
            <span
              className={`${subtitleSizes} font-medium text-slate-500 dark:text-slate-400 leading-tight truncate mt-0.5`}
            >
              {subtitle}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
