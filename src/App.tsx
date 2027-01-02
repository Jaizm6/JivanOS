import React, { useState, useEffect, useLayoutEffect, useRef, Suspense } from 'react';
import { AppProvider, shallowEqual, useAppActions, useAppSelector } from './context/AppContext';
import {
  MOTION_KIT_TOKENS,
  enter as motionEnter,
  exit as motionExit,
  getEffectiveAnimationMode,
  getExitEasing,
  getSpringEasing,
  scaleMotionDuration,
} from './ui/motion';
import { Presence } from './ui/MotionPrimitives';
import { startExitSafetyNet } from './ui/exitSafetyNet';
import { Navbar } from './components/layout/Navbar';
import { Sidebar } from './components/layout/Sidebar';
import { BottomNav } from './components/layout/BottomNav';
import { TaskManager } from './components/tasks/TaskManager';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ActiveAlarmBanner } from './components/notifications/ActiveAlarmBanner';
import { UndoSnackbar } from './components/common/UndoSnackbar';
import { DraggablePiPWidget } from './components/common/DraggablePiPWidget';
import { OfflineIndicator } from './components/common/OfflineIndicator';
import { AndroidToastContainer } from './components/common/AndroidToast';
import { QuoteReminderService } from './components/quotes/QuoteReminderService';

import { ActiveTab } from './types';
import {
  getSavedPetalColorStyle,
  getSavedAmoledBlack,
  getSavedExpressiveShapes,
} from './components/common/PetalExpressive';
import { getVisualPaletteMode } from './utils/activityStyles';
import {
  getInitialLiquidGlassConfig,
  getInitialMotionConfig,
  applyLiquidGlassAndMotionToCSS,
  detectDisplayRefreshHz,
} from './utils/liquidGlass';
import {
  applyVisualEffectsToDOM,
  getVisualEffectsState,
} from './utils/visualEffects';
import { syncLowEffectsAttribute } from './utils/effectCapabilities';
import { startJankWatchdog, syncUiModeToDOM } from './ui/uiMode';
import { syncPerfLiteToDOM } from './utils/motion';
import { AmbientShaderCanvas } from './components/common/AmbientShaderCanvas';
import { GlobalMojsBurstOverlay } from './components/common/GlobalMojsBurstOverlay';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { scheduleIdleTabPrefetch, tabImporters } from './utils/tabPrefetch';
import {
  getRealSyncOverview,
  requestOpenBackupSyncScreen,
} from './sync/syncConnectionState';
import { isDesktop } from './desktop/KeychainService';
import { TrayService } from './desktop/TrayService';
import { exportLocalBackup } from './utils/localBackupEngine';
import { showAndroidToast } from './components/common/AndroidToast';
import {
  DRIVE_SYNC_STATE_EVENT,
  formatRelativeSyncTime,
} from './utils/googleDriveSync';
import { DROPBOX_SYNC_STATE_EVENT } from './utils/dropboxSync';
import { MEGA_SYNC_STATE_EVENT } from './sync/syncEvents';
import { UnifiedSyncBackupCoordinator } from './sync/UnifiedSyncBackupCoordinator';
import { BACK_PRIORITY, useBackHandler } from './utils/backNavigation';
import { useDrawerSwipe } from './hooks/useDrawerSwipe';
import { useExternalCreateListener } from './hooks/useExternalCreateListener';
import { AppLockScreen } from './components/security/AppLockScreen';
import { SafetyBanners } from './components/common/SafetyBanners';
import { isSafeModeActive, markStartupHealthy } from './utils/appSafety';
import { centralScheduler } from './utils/centralScheduler';
import { loadSessionSnapshot, saveSessionSnapshot } from './utils/sessionRestore';

const DevPerfOverlay = import.meta.env.DEV
  ? React.lazy(() => import('./components/dev/DevPerfOverlay').then(m => ({ default: m.DevPerfOverlay })))
  : null;

// Lazy-loaded secondary tabs and modals with automatic network retry + shared prefetch importers
const MedicationManager = lazyWithRetry(tabImporters.medications);
const HabitTracker = lazyWithRetry(tabImporters.habits);
const GoalsManager = lazyWithRetry(tabImporters.goals);
const BillsManager = lazyWithRetry(tabImporters.bills);
const AnalyticsView = lazyWithRetry(tabImporters.analytics);
const QuotesManager = lazyWithRetry(tabImporters.quotes);
const SettingsManager = lazyWithRetry(tabImporters.settings);
const FocusPage = lazyWithRetry(tabImporters.focus);

const WidgetCustomizerModal = lazyWithRetry(() => import('./components/dashboard/WidgetCustomizerModal').then(m => ({ default: m.WidgetCustomizerModal })));
const ProfileModal = lazyWithRetry(() => import('./components/common/ProfileModal').then(m => ({ default: m.ProfileModal })));
const AIChatDrawer = lazyWithRetry(() => import('./components/ai/AIChatDrawer').then(m => ({ default: m.AIChatDrawer })));
const NotificationDrawer = lazyWithRetry(() => import('./components/notifications/NotificationDrawer').then(m => ({ default: m.NotificationDrawer })));
const TagsManager = lazyWithRetry(tabImporters.tags);
const ActivityManager = lazyWithRetry(() => import('./components/common/ActivityManager').then(m => ({ default: m.ActivityManager })));
const InstallAppModal = lazyWithRetry(() => import('./components/pwa/InstallAppModal').then(m => ({ default: m.InstallAppModal })));
const ExternalIntakeHost = lazyWithRetry(() => import('./components/tasks/ExternalIntakeHost').then(m => ({ default: m.ExternalIntakeHost })));

type KeepAliveTabKey =
  | 'tasks'
  | 'planner'
  | 'medications'
  | 'habits'
  | 'goals'
  | 'bills'
  | 'quotes'
  | 'tags'
  | 'analytics'
  | 'settings'
  | 'focus';

function resolveKeepAliveTabKey(tab: ActiveTab): KeepAliveTabKey {
  switch (tab) {
    case 'planner':
    case 'timeline':
    case 'calendar':
    case 'schedule':
      return 'planner';
    case 'medications':
    case 'habits':
    case 'goals':
    case 'bills':
    case 'quotes':
    case 'tags':
    case 'analytics':
    case 'settings':
    case 'focus':
      return tab;
    default:
      return 'tasks';
  }
}

const ViewSkeleton: React.FC = () => (
  <div
    data-testid="view-skeleton"
    className="flex-1 flex flex-col gap-2.5 p-2 min-h-[420px] animate-pulse"
  >
    <div className="h-[112px] rounded-3xl bg-slate-200/70 dark:bg-slate-800/60 w-full shrink-0" />
    <div className="h-[72px] rounded-2xl bg-slate-200/50 dark:bg-slate-800/40 w-full shrink-0" />
    <div className="h-[96px] rounded-2xl bg-slate-200/50 dark:bg-slate-800/40 w-full shrink-0" />
    <div className="h-[96px] rounded-2xl bg-slate-200/50 dark:bg-slate-800/40 w-full shrink-0" />
  </div>
);

const renderTabContent = (tabKey: KeepAliveTabKey) => {
  switch (tabKey) {
    case 'tasks':
      return <TaskManager initialViewMode="list" />;
    case 'planner':
      return <TaskManager initialViewMode="events" />;
    case 'medications':
      return <MedicationManager />;
    case 'habits':
      return <HabitTracker />;
    case 'goals':
      return <GoalsManager />;
    case 'bills':
      return <BillsManager />;
    case 'quotes':
      return <QuotesManager />;
    case 'tags':
      return <TagsManager />;
    case 'analytics':
      return <AnalyticsView />;
    case 'settings':
      return <SettingsManager />;
    case 'focus':
      return <FocusPage />;
    default:
      return <TaskManager initialViewMode="list" />;
  }
};

const TAB_ORDER: KeepAliveTabKey[] = [
  'tasks',
  'planner',
  'habits',
  'goals',
  'medications',
  'bills',
  'quotes',
  'tags',
  'analytics',
  'focus',
  'settings',
];

const ActiveViewCanvas: React.FC<{
  activeTab: ActiveTab;
  navigationDirection?: 'forward' | 'back' | 'none';
}> = React.memo(({ activeTab, navigationDirection }) => {
  const activeKey = resolveKeepAliveTabKey(activeTab);
  const [visitedKeys, setVisitedKeys] = useState<KeepAliveTabKey[]>(() => [activeKey]);
  const [exitingKey, setExitingKey] = useState<KeepAliveTabKey | null>(null);
  const prevActiveRef = useRef<KeepAliveTabKey>(activeKey);
  const panelRefs = useRef<Partial<Record<KeepAliveTabKey, HTMLDivElement | null>>>({});
  const transitionTokenRef = useRef(0);

  useEffect(() => {
    setVisitedKeys(prev => (prev.includes(activeKey) ? prev : [...prev, activeKey]));
  }, [activeKey]);

  useLayoutEffect(() => {
    const prevKey = prevActiveRef.current;
    if (prevKey === activeKey) return;
    prevActiveRef.current = activeKey;

    const mode = getEffectiveAnimationMode();
    if (mode === 'off') {
      setExitingKey(null);
      return;
    }

    const fromIdx = TAB_ORDER.indexOf(prevKey);
    const toIdx = TAB_ORDER.indexOf(activeKey);
    const dir: 'left' | 'right' =
      navigationDirection === 'back' || (fromIdx >= 0 && toIdx >= 0 && toIdx < fromIdx)
        ? 'left'
        : 'right';

    const token = ++transitionTokenRef.current;
    const enterMs = scaleMotionDuration(MOTION_KIT_TOKENS.tabEnter, 'enter');
    const exitMs = scaleMotionDuration(MOTION_KIT_TOKENS.tabExit, 'exit');
    const incomingEl = panelRefs.current[activeKey];
    const outgoingEl = panelRefs.current[prevKey];

    setExitingKey(prevKey);

    if (incomingEl) {
      incomingEl.removeAttribute('inert');
      incomingEl.style.pointerEvents = '';
      motionEnter(incomingEl, 'slideTab', {
        direction: dir,
        duration: enterMs,
        easing: getSpringEasing('tab'),
        path: 'tab:switch',
      });
    }

    if (outgoingEl) {
      outgoingEl.setAttribute('inert', '');
      outgoingEl.style.pointerEvents = 'none';
      void motionExit(outgoingEl, 'slideTab', {
        direction: dir,
        duration: exitMs,
        easing: getExitEasing(),
        path: 'tab:switch',
      }).then(() => {
        if (transitionTokenRef.current === token) {
          setExitingKey(null);
        }
      });
    } else {
      setExitingKey(null);
    }
  }, [activeKey, navigationDirection]);

  const keysToRender = visitedKeys.includes(activeKey) ? visitedKeys : [...visitedKeys, activeKey];

  return (
    <div className="relative flex-1 flex flex-col min-w-0 w-full max-w-full">
      {keysToRender.map(tabKey => {
        const isActive = tabKey === activeKey;
        const isExiting = tabKey === exitingKey && !isActive;
        const isVisible = isActive || isExiting;
        return (
          <div
            key={tabKey}
            ref={el => {
              panelRefs.current[tabKey] = el;
            }}
            data-view-tab={tabKey}
            data-nav-dir={isActive ? navigationDirection : undefined}
            data-tab-exiting={isExiting ? 'true' : undefined}
            aria-hidden={!isActive ? 'true' : undefined}
            className={
              isExiting
                ? 'absolute inset-0 z-0 pointer-events-none flex flex-col min-w-0 w-full max-w-full overflow-x-clip [&>*]:w-full [&>*]:min-w-0 [&>*]:max-w-full'
                : isVisible
                ? 'relative z-10 flex-1 flex flex-col min-w-0 w-full max-w-full overflow-x-clip [&>*]:w-full [&>*]:min-w-0 [&>*]:max-w-full'
                : 'hidden'
            }
          >
            <Suspense fallback={<ViewSkeleton />}>{renderTabContent(tabKey)}</Suspense>
          </div>
        );
      })}
    </div>
  );
});

const AppContent: React.FC = () => {
  const {
    activeTab,
    canGoBack,
    navigationDirection,
    isNotificationDrawerOpen,
    isAIChatOpen,
    isInstallModalOpen,
    isWidgetModalOpen,
    isBackupModalOpen,
    isAuthModalOpen,
    isSidebarCollapsed,
    isAppLocked,
    joplinSyncSettings,
    pendingDeepLinkConfirm,
  } = useAppSelector(
    s => ({
      activeTab: s.activeTab,
      canGoBack: s.canGoBack,
      navigationDirection: s.navigationDirection,
      isNotificationDrawerOpen: s.isNotificationDrawerOpen,
      isAIChatOpen: s.isAIChatOpen,
      isInstallModalOpen: s.isInstallModalOpen,
      isWidgetModalOpen: s.isWidgetModalOpen,
      isBackupModalOpen: s.isBackupModalOpen,
      isAuthModalOpen: s.isAuthModalOpen,
      isSidebarCollapsed: s.isSidebarCollapsed,
      isAppLocked: Boolean(s.appLock?.isLocked),
      joplinSyncSettings: s.joplinSyncSettings,
      pendingDeepLinkConfirm: s.pendingDeepLinkConfirm,
    }),
    shallowEqual
  );
  const {
    setActiveTab,
    goBack,
    setIsNotificationDrawerOpen,
    setIsAIChatOpen,
    setIsInstallModalOpen,
    setIsBackupModalOpen,
    setIsSidebarCollapsed,
    exportEncryptedJSON,
    syncDriveNow,
    confirmPendingDeepLink,
    cancelPendingDeepLink,
    flushStorageWritesNow,
    reloadStateFromLocalStorage,
  } = useAppActions();
  const safeModeActive = isSafeModeActive();

  useEffect(() => {
    if (!safeModeActive) {
      markStartupHealthy();
    }
  }, [safeModeActive]);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const { externalCreateSearch, clearExternalCreate } = useExternalCreateListener();

  useBackHandler(isQuickAddOpen, () => setIsQuickAddOpen(false), {
    priority: BACK_PRIORITY.MODAL,
  });

  // Systematic Back Navigation Bridge: Browser History API (popstate), Capacitor Android Hardware Back,
  // Keyboard (Alt+ArrowLeft), and Mouse Back Button (button 3).
  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;
  const isLockedRef = useRef(isAppLocked);
  isLockedRef.current = isAppLocked;
  const hasHistoryGuardRef = useRef(false);
  const lastRootBackPressRef = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (canGoBack && !hasHistoryGuardRef.current) {
      try {
        window.history.pushState({ jivanosBackGuard: true }, '');
        hasHistoryGuardRef.current = true;
      } catch {
        // Ignore restricted history environments
      }
    }
  }, [canGoBack]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handlePopState = () => {
      hasHistoryGuardRef.current = false;
      if (isLockedRef.current) {
        try {
          window.history.pushState({ jivanosBackGuard: true }, '');
          hasHistoryGuardRef.current = true;
        } catch {}
        return;
      }
      goBackRef.current();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isLockedRef.current) return;
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key === 'ArrowLeft') {
        if (goBackRef.current()) {
          e.preventDefault();
        }
      }
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (isLockedRef.current) return;
      if (e.button === 3) {
        if (goBackRef.current()) {
          e.preventDefault();
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mouseup', handleMouseUp);

    // Capacitor Android hardware back button support
    let removeCapacitorBackListener: (() => void) | null = null;
    const capApp = (window as any)?.Capacitor?.Plugins?.App;
    if (capApp && typeof capApp.addListener === 'function') {
      try {
        const listenerMaybePromise = capApp.addListener('backButton', () => {
          if (isLockedRef.current) return;
          if (goBackRef.current()) return;
          const now = Date.now();
          if (now - lastRootBackPressRef.current < 2000) {
            capApp.exitApp?.();
          } else {
            lastRootBackPressRef.current = now;
            showAndroidToast('Press back again to exit', 2000, 'default');
          }
        });
        if (listenerMaybePromise && typeof listenerMaybePromise.then === 'function') {
          listenerMaybePromise
            .then((handle: { remove?: () => void }) => {
              removeCapacitorBackListener = () => handle?.remove?.();
            })
            .catch(() => {});
        } else if (listenerMaybePromise && typeof listenerMaybePromise.remove === 'function') {
          removeCapacitorBackListener = () => listenerMaybePromise.remove();
        }
      } catch {
        // Ignore if Capacitor App plugin is unavailable
      }
    }

    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mouseup', handleMouseUp);
      removeCapacitorBackListener?.();
    };
  }, []);

  const isDrawerSwipeDisabled = Boolean(
    isAppLocked ||
      isAuthModalOpen ||
      isAIChatOpen ||
      isNotificationDrawerOpen ||
      isWidgetModalOpen ||
      isInstallModalOpen ||
      isQuickAddOpen
  );

  const isDrawerOpen = !isSidebarCollapsed;
  const [isSwipeDraggingDrawer, setIsSwipeDraggingDrawer] = useState(false);
  const [shouldRenderBackdrop, setShouldRenderBackdrop] = useState(() => isDrawerOpen);
  const [shouldMountAIChat, setShouldMountAIChat] = useState(() => isAIChatOpen);
  const [shouldMountNotifications, setShouldMountNotifications] = useState(() => isNotificationDrawerOpen);
  const [shouldMountInstall, setShouldMountInstall] = useState(() => isInstallModalOpen);
  const [shouldMountQuickAdd, setShouldMountQuickAdd] = useState(() => isQuickAddOpen);

  useEffect(() => {
    if (!import.meta.env.PROD) {
      return startExitSafetyNet(document.body);
    }
    return undefined;
  }, []);

  useEffect(() => {
    if (isDrawerOpen || isSwipeDraggingDrawer) {
      setShouldRenderBackdrop(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setShouldRenderBackdrop(false);
    }, scaleMotionDuration(MOTION_KIT_TOKENS.sheetExit, 'exit') + 80);
    return () => window.clearTimeout(timer);
  }, [isDrawerOpen, isSwipeDraggingDrawer]);

  useEffect(() => {
    if (isAIChatOpen) {
      setShouldMountAIChat(true);
      return;
    }
    if (!shouldMountAIChat) return;
    const timer = window.setTimeout(() => {
      setShouldMountAIChat(false);
    }, scaleMotionDuration(MOTION_KIT_TOKENS.sheetExit, 'exit') + 80);
    return () => window.clearTimeout(timer);
  }, [isAIChatOpen, shouldMountAIChat]);

  useEffect(() => {
    if (isNotificationDrawerOpen) {
      setShouldMountNotifications(true);
      return;
    }
    if (!shouldMountNotifications) return;
    const timer = window.setTimeout(() => {
      setShouldMountNotifications(false);
    }, scaleMotionDuration(MOTION_KIT_TOKENS.sheetExit, 'exit') + 80);
    return () => window.clearTimeout(timer);
  }, [isNotificationDrawerOpen, shouldMountNotifications]);

  useEffect(() => {
    if (isInstallModalOpen) {
      setShouldMountInstall(true);
      return;
    }
    if (!shouldMountInstall) return;
    const timer = window.setTimeout(() => {
      setShouldMountInstall(false);
    }, scaleMotionDuration(MOTION_KIT_TOKENS.dialogExit, 'exit') + 80);
    return () => window.clearTimeout(timer);
  }, [isInstallModalOpen, shouldMountInstall]);

  useEffect(() => {
    if (isQuickAddOpen) {
      setShouldMountQuickAdd(true);
      return;
    }
    if (!shouldMountQuickAdd) return;
    const timer = window.setTimeout(() => {
      setShouldMountQuickAdd(false);
    }, scaleMotionDuration(MOTION_KIT_TOKENS.sheetExit, 'exit') + 80);
    return () => window.clearTimeout(timer);
  }, [isQuickAddOpen, shouldMountQuickAdd]);

  useDrawerSwipe({
    isOpen: isDrawerOpen,
    setIsOpen: (next) => setIsSidebarCollapsed(!next),
    disabled: isDrawerSwipeDisabled,
    onSwipeStateChange: setIsSwipeDraggingDrawer,
  });

  useEffect(() => {
    let rafId: number | null = null;
    const applyViewportMetrics = () => {
      rafId = null;
      const doc = document.documentElement;
      const vv = window.visualViewport;
      const viewportHeight = vv?.height || window.innerHeight;
      const viewportOffsetTop = vv?.offsetTop || 0;
      doc.style.setProperty('--app-height', `${viewportHeight}px`);
      doc.style.setProperty('--app-offset-top', `${viewportOffsetTop}px`);

      const isKeyboardActive = Boolean(vv && vv.height < window.innerHeight * 0.85);
      if (isKeyboardActive) {
        doc.classList.add('keyboard-active');
        const active = document.activeElement as HTMLElement | null;
        if (
          active &&
          (active.tagName === 'INPUT' ||
            active.tagName === 'TEXTAREA' ||
            active.isContentEditable)
        ) {
          const rect = active.getBoundingClientRect();
          const safeBottom = viewportHeight - 16;
          if (rect.bottom > safeBottom || rect.top < 16) {
            const scrollParent = active.closest('.overflow-y-auto, .overflow-y-scroll') as HTMLElement | null;
            if (scrollParent) {
              active.scrollIntoView({ behavior: 'auto', block: 'nearest' });
            }
          }
        }
      } else {
        doc.classList.remove('keyboard-active');
      }
    };

    const scheduleViewportMetrics = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(applyViewportMetrics);
    };

    window.visualViewport?.addEventListener('resize', scheduleViewportMetrics, { passive: true });
    window.visualViewport?.addEventListener('scroll', scheduleViewportMetrics, { passive: true });
    window.addEventListener('resize', scheduleViewportMetrics, { passive: true });
    applyViewportMetrics();

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.visualViewport?.removeEventListener('resize', scheduleViewportMetrics);
      window.visualViewport?.removeEventListener('scroll', scheduleViewportMetrics);
      window.removeEventListener('resize', scheduleViewportMetrics);
    };
  }, []);

  // Initialize saved Petal Material You color style, visual palette mode, AMOLED Pure Black mode, Motion config, and 120Hz detection
  useEffect(() => {
    let cancelRefreshProbe: (() => void) | undefined;
    try {
      const root = document.documentElement;
      const savedPalette = getVisualPaletteMode();
      const savedStyle = getSavedPetalColorStyle();
      root.setAttribute('data-visual-palette', savedPalette);
      document.body?.setAttribute('data-visual-palette', savedPalette);
      root.setAttribute('data-color-style', savedStyle);
      root.setAttribute('data-amoled', String(getSavedAmoledBlack()));
      root.setAttribute('data-expressive-shapes', String(getSavedExpressiveShapes()));
      applyLiquidGlassAndMotionToCSS(getInitialLiquidGlassConfig(), getInitialMotionConfig());
      applyVisualEffectsToDOM(getVisualEffectsState());
      syncLowEffectsAttribute();
      syncUiModeToDOM();
      syncPerfLiteToDOM();
      cancelRefreshProbe = detectDisplayRefreshHz();
    } catch {
      // Ignore initialization errors
    }
    const stopJankWatchdog = startJankWatchdog();
    const cancelIdlePrefetch = scheduleIdleTabPrefetch();
    let mq: MediaQueryList | null = null;
    const handleMotionChange = () => {
      syncLowEffectsAttribute();
      syncUiModeToDOM();
      syncPerfLiteToDOM();
    };
    try {
      if (typeof window.matchMedia === 'function') {
        mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        if (typeof mq.addEventListener === 'function') {
          mq.addEventListener('change', handleMotionChange);
        }
      }
    } catch {}
    return () => {
      cancelRefreshProbe?.();
      cancelIdlePrefetch();
      stopJankWatchdog();
      try {
        if (mq && typeof mq.removeEventListener === 'function') {
          mq.removeEventListener('change', handleMotionChange);
        }
      } catch {}
    };
  }, []);

  // Bind horizontal wheel scrolling directly to hovered overflow-x containers so window has zero scroll-blocking wheel listeners
  React.useEffect(() => {
    const boundStrips = new WeakSet<HTMLElement>();

    const onStripWheel = function (this: HTMLElement, e: WheelEvent) {
      if (e.shiftKey || e.deltaY === 0 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const canScrollLeft = e.deltaY < 0 && this.scrollLeft > 0;
      const canScrollRight = e.deltaY > 0 && this.scrollLeft < this.scrollWidth - this.clientWidth - 1;
      if (canScrollLeft || canScrollRight) {
        this.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    };

    const handlePointerOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const target = e.target as HTMLElement | null;
      const scrollable = target?.closest(
        '.overflow-x-auto, .overflow-x-scroll, [class*="overflow-x-auto"], [class*="overflow-x-scroll"], .custom-scrollbar'
      ) as HTMLElement | null;

      if (scrollable && !boundStrips.has(scrollable)) {
        boundStrips.add(scrollable);
        scrollable.addEventListener('wheel', onStripWheel, { passive: false });
      }
    };

    document.addEventListener('pointerover', handlePointerOver, { passive: true });
    return () => document.removeEventListener('pointerover', handlePointerOver);
  }, []);

  // Safeguard: AI is a full-length popup card, not a dedicated page view
  React.useEffect(() => {
    if ((activeTab as string) === 'ai') {
      setIsAIChatOpen(true);
      setActiveTab('tasks');
    }
  }, [activeTab, setActiveTab, setIsAIChatOpen]);

  // Unified Backup & Sync flow: redirect any legacy BackupModal trigger straight to Settings -> Backup & Sync
  React.useEffect(() => {
    if (isBackupModalOpen) {
      setIsBackupModalOpen(false);
      setActiveTab('settings');
      requestOpenBackupSyncScreen();
    }
  }, [isBackupModalOpen, setIsBackupModalOpen, setActiveTab]);

  // Phase 9 Desktop Shell: hydrate OS keychain tokens, register Tray menu & global shortcuts (Ctrl+S, Ctrl+E, Ctrl+,)
  const desktopContextRef = useRef({
    joplinSyncSettings,
    exportEncryptedJSON,
    syncDriveNow,
    setActiveTab,
  });
  desktopContextRef.current = {
    joplinSyncSettings,
    exportEncryptedJSON,
    syncDriveNow,
    setActiveTab,
  };

  React.useEffect(() => {
    if (!isDesktop()) return;

    const refreshTrayTooltip = () => {
      const ctx = desktopContextRef.current;
      const overview = getRealSyncOverview(ctx.joplinSyncSettings);
      if (overview.latestSyncedAt) {
        void TrayService.updateTraySyncTooltip(
          `Synced ${formatRelativeSyncTime(overview.latestSyncedAt)}`
        );
      } else if (overview.hasAnyConnected) {
        void TrayService.updateTraySyncTooltip(
          `JivanOS — ${overview.connectedCount} sync target${overview.connectedCount === 1 ? '' : 's'} ready`
        );
      } else {
        void TrayService.updateTraySyncTooltip('JivanOS — Local only');
      }
    };

    // Hydrate OS keychain cache silently on desktop startup
    void Promise.allSettled([
      import('./sync/providers/GoogleDriveProvider').then((m) => m.googleDriveSyncProvider.silentReAuth()),
      import('./sync/providers/DropboxProvider').then((m) => m.dropboxSyncProvider.silentReAuth()),
    ]).then(() => refreshTrayTooltip());

    const handleDesktopSyncNow = async () => {
      const ctx = desktopContextRef.current;
      const overview = getRealSyncOverview(ctx.joplinSyncSettings);
      if (!overview.hasAnyConnected) {
        showAndroidToast('Connect a sync provider in Settings → Backup & Sync', 2800, 'default');
        ctx.setActiveTab('settings');
        requestOpenBackupSyncScreen();
        return;
      }

      const preferredId = ctx.joplinSyncSettings.primaryTarget;
      const normalized = preferredId === 'nextcloud' ? 'webdav' : preferredId;
      const target =
        overview.connectedProviders.find((p) => p.id === normalized) ||
        overview.connectedProviders[0];

      if (!target) return;
      await TrayService.updateTraySyncTooltip(`Syncing ${target.label}…`);

      try {
        const localPayload = JSON.parse(ctx.exportEncryptedJSON()) as Record<string, unknown>;
        if (target.id === 'gdrive') {
          const { googleDriveSyncProvider } = await import('./sync/providers/GoogleDriveProvider');
          await googleDriveSyncProvider.backup(localPayload);
        } else if (target.id === 'dropbox') {
          const { dropboxSyncProvider } = await import('./sync/providers/DropboxProvider');
          await dropboxSyncProvider.backup(localPayload);
        } else if (target.id === 'mega') {
          const { megaSyncProvider } = await import('./sync/providers/MEGASyncProvider');
          await megaSyncProvider.backup(localPayload);
        } else {
          await ctx.syncDriveNow(target.id);
          await TrayService.sendDesktopSyncNotification(true);
        }
        await TrayService.updateTraySyncTooltip('Synced just now');
        showAndroidToast(`Synced to ${target.label}`, 2400, 'success');
      } catch (err: any) {
        const message = err?.message || 'Desktop sync failed';
        await TrayService.updateTraySyncTooltip('JivanOS — Sync failed');
        await TrayService.sendDesktopSyncNotification(false);
        showAndroidToast(message, 3200, 'error');
      }
    };

    const handleDesktopExport = async () => {
      try {
        const ctx = desktopContextRef.current;
        await exportLocalBackup(ctx.exportEncryptedJSON());
        showAndroidToast('Exported JivanOS local backup', 2400, 'success');
      } catch (err: any) {
        showAndroidToast(err?.message || 'Backup export failed', 3000, 'error');
      }
    };

    const cleanupTray = TrayService.initDesktopTrayAndShortcuts({
      onSyncNow: handleDesktopSyncNow,
      onExportBackup: handleDesktopExport,
      onOpenSettings: () => {
        desktopContextRef.current.setActiveTab('settings');
      },
    });

    const syncEvents = [
      DRIVE_SYNC_STATE_EVENT,
      DROPBOX_SYNC_STATE_EVENT,
      MEGA_SYNC_STATE_EVENT,
    ];
    syncEvents.forEach((ev) => window.addEventListener(ev, refreshTrayTooltip));
    const cancelTooltipTimer = centralScheduler.scheduleInterval(
      'desktop_tray_tooltip_refresh',
      refreshTrayTooltip,
      60000
    );

    return () => {
      cleanupTray();
      cancelTooltipTimer();
      syncEvents.forEach((ev) => window.removeEventListener(ev, refreshTrayTooltip));
    };
  }, []);

  const activeViewKey =
    activeTab === 'planner' ||
    activeTab === 'calendar' ||
    activeTab === 'timeline' ||
    activeTab === 'schedule'
      ? 'tasks'
      : activeTab;
  const scrollTopByTabRef = useRef<Record<string, number>>(loadSessionSnapshot().scrollByTab || {});
  const currentViewKeyRef = useRef<string>(activeViewKey);

  useEffect(() => {
    currentViewKeyRef.current = activeViewKey;
    const savedTop = scrollTopByTabRef.current[activeViewKey] ?? 0;
    const rafId = window.requestAnimationFrame(() => {
      if (typeof window.scrollTo === 'function') {
        try {
          window.scrollTo({ top: savedTop, behavior: 'auto' });
        } catch {
          window.scrollTo(0, savedTop);
        }
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [activeViewKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId: number | null = null;
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    const handleWindowScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        const y = window.scrollY || document.documentElement.scrollTop || 0;
        scrollTopByTabRef.current[currentViewKeyRef.current] = y;
        if (saveTimer !== null) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
          saveSessionSnapshot({
            scrollByTab: { [currentViewKeyRef.current]: y },
          });
        }, 400);
      });
    };
    window.addEventListener('scroll', handleWindowScroll, { passive: true });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (saveTimer !== null) clearTimeout(saveTimer);
      window.removeEventListener('scroll', handleWindowScroll);
    };
  }, []);

  // Prevent background page scrolling when Left Panel drawer is open
  React.useEffect(() => {
    if (typeof document === 'undefined') return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverscroll = document.documentElement.style.overscrollBehavior;
    if (isDrawerOpen) {
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overscrollBehavior = 'none';
    } else {
      document.body.style.overflow = '';
      document.documentElement.style.overscrollBehavior = '';
    }
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overscrollBehavior = prevHtmlOverscroll;
    };
  }, [isDrawerOpen]);

  return (
    <div
      className="relative min-h-[var(--app-height)] w-full max-w-full overflow-x-clip flex flex-col transition-colors selection:bg-indigo-500 selection:text-white bg-slate-50 dark:bg-black"
    >
      {/* Part 3: PixiJS-Inspired Ambient Aurora Shader Canvas (renders behind frosted glass cards) */}
      <AmbientShaderCanvas />

      {/* Smooth GPU-Composited Left Panel Drawer */}
      <Sidebar />

      {/* Mounted ONLY while drawer is open or actively swiped/animating out so closed viewports never keep a touch-none overlay */}
      {shouldRenderBackdrop && (
        <div
          data-drawer-backdrop="true"
          data-open={isDrawerOpen ? 'true' : 'false'}
          onClick={() => setIsSidebarCollapsed(true)}
          onTouchMove={e => {
            if (isDrawerOpen && e.cancelable) e.preventDefault();
          }}
          aria-hidden="true"
          className="fixed inset-0 z-[70] bg-slate-950/45 cursor-pointer touch-none overscroll-none"
        />
      )}

      {/* Main Viewport Container */}
      <div
        data-drawer-viewport="true"
        aria-hidden={isAppLocked ? 'true' : undefined}
        className={`relative z-10 min-h-[var(--app-height)] w-full max-w-full flex flex-col flex-1 touch-pan-y ${
          isAppLocked ? 'invisible pointer-events-none select-none' : ''
        }`}
      >
        {/* Top Navigation */}
        {activeTab !== 'focus' && <Navbar />}

        <SafetyBanners
          onFlushUnsaved={flushStorageWritesNow}
          onReloadState={reloadStateFromLocalStorage}
        />

        <div className="flex-1 flex max-w-7xl w-full mx-auto min-w-0 items-stretch">
          {/* Main Application Canvas */}
          <main className={`flex-1 flex-grow min-h-full min-w-0 w-full max-w-full overflow-x-clip ${activeTab === 'focus' ? 'px-0 pt-0 pb-20' : `pt-0.5 sm:pt-1 pb-16 sm:pb-18 pb-nav-clearance ${activeTab === 'tasks' || activeTab === 'planner' || activeTab === 'calendar' || activeTab === 'timeline' || activeTab === 'schedule' ? 'px-1 sm:px-2.5 flex flex-col' : 'p-1.5 sm:p-3 lg:p-3.5'}`}`}>
            <ErrorBoundary key={activeTab} fallbackTitle="Something went wrong on this screen">
              <ActiveViewCanvas activeTab={activeTab} navigationDirection={navigationDirection} />
            </ErrorBoundary>
          </main>
        </div>
      </div>

      {/* Unified Bottom Navigation across PC, Tablet, and Phone (Placed outside transformed content wrapper so it stays strictly fixed at bottom on scroll) */}
      <BottomNav />

      {/* Lazy-Loaded Modals & Drawers */}
      <Suspense fallback={null}>
        <Presence show={isWidgetModalOpen} preset="fadeScale" path="dialog:widget" duration={MOTION_KIT_TOKENS.dialogEnter}>
          <WidgetCustomizerModal />
        </Presence>
        <Presence show={isAuthModalOpen} preset="fadeScale" path="dialog:auth" duration={MOTION_KIT_TOKENS.dialogEnter}>
          <ProfileModal />
        </Presence>
        {shouldMountAIChat && (
          <AIChatDrawer isOpen={isAIChatOpen} onClose={() => setIsAIChatOpen(false)} />
        )}
        {shouldMountNotifications && (
          <NotificationDrawer
            isOpen={isNotificationDrawerOpen}
            onClose={() => setIsNotificationDrawerOpen(false)}
          />
        )}
        {shouldMountInstall && (
          <InstallAppModal
            isOpen={isInstallModalOpen}
            onClose={() => setIsInstallModalOpen(false)}
          />
        )}
        {shouldMountQuickAdd && (
          <ActivityManager
            isOpen={isQuickAddOpen}
            onClose={() => setIsQuickAddOpen(false)}
            type={
              activeTab === 'planner' || (activeTab as string) === 'calendar' || (activeTab as string) === 'timeline' || (activeTab as string) === 'schedule'
                ? 'event'
                : activeTab === 'habits'
                ? 'habit'
                : 'task'
            }
          />
        )}
        <Presence
          show={Boolean(externalCreateSearch && !isAppLocked)}
          preset="sheetUp"
          path="sheet:external-create"
          duration={MOTION_KIT_TOKENS.sheetEnter}
        >
          <ExternalIntakeHost
            search={externalCreateSearch || ''}
            onDone={clearExternalCreate}
          />
        </Presence>
      </Suspense>

      {/* Immediate Lock Screen Overlay (outside Suspense for zero flash on resume) */}
      <Presence show={isAppLocked} preset="fadeScale" path="dialog:lock" duration={MOTION_KIT_TOKENS.dialogEnter}>
        <AppLockScreen />
      </Presence>

      {/* Global Interactive Alarm & Action Banner (Audible chime, Snooze & Mark Done) */}
      <ActiveAlarmBanner />

      {/* Real-time Offline Connectivity Toast */}
      <OfflineIndicator />

      {/* Global Undo Completion Snackbar (Appears for 3s upon task or habit completion) */}
      <UndoSnackbar />

      {/* Minimal Android-style Bottom Micro-Toast (Theme switch, lightweight confirmations) */}
      <AndroidToastContainer />

      {/* Always-mounted Daily Quote Reminder Service (paused in safe mode) */}
      {!safeModeActive && <QuoteReminderService />}

      {/* Always-mounted Unified Sync & Multi-Destination Scheduled Backup Coordinator (paused in safe mode) */}
      {!safeModeActive && <UnifiedSyncBackupCoordinator />}

      {/* Draggable Floating PiP Stopwatch / Timer Widget */}
      <DraggablePiPWidget />

      {/* Part 1: Global Viewport-Fixed Mo.js Particle & Ray Burst Overlay */}
      <GlobalMojsBurstOverlay />

      {/* In-app unsaved-changes guard for foreground notification deep links */}
      <Presence
        show={Boolean(pendingDeepLinkConfirm)}
        preset="fadeScale"
        path="dialog:confirm"
        duration={MOTION_KIT_TOKENS.dialogEnter}
        className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/50 p-4"
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="deeplink-unsaved-title"
          data-testid="deeplink-unsaved-dialog"
          className="w-full max-w-sm rounded-3xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-5 shadow-2xl space-y-4"
        >
          <div className="space-y-1.5">
            <h2
              id="deeplink-unsaved-title"
              className="text-base font-extrabold text-slate-900 dark:text-zinc-100"
            >
              Unsaved changes
            </h2>
            <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
              Leave your current edits and open{' '}
              <span className="font-bold text-slate-900 dark:text-zinc-100">
                {pendingDeepLinkConfirm?.title}
              </span>
              ?
            </p>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={cancelPendingDeepLink}
              className="min-h-[48px] px-5 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-800 dark:text-zinc-200 text-sm font-bold hover:opacity-90 transition cursor-pointer"
            >
              Stay
            </button>
            <button
              type="button"
              onClick={confirmPendingDeepLink}
              className="min-h-[48px] px-5 rounded-full bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-500 transition cursor-pointer"
            >
              Leave &amp; Open
            </button>
          </div>
        </div>
      </Presence>
      {/* Dev-only perf readout (excluded from production bundle) */}
      {DevPerfOverlay && (
        <Suspense fallback={null}>
          <DevPerfOverlay />
        </Suspense>
      )}
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary fallbackTitle="JivanOS Recovery">
      <AppProvider>
        <ErrorBoundary fallbackTitle="JivanOS Workspace Recovery">
          <AppContent />
        </ErrorBoundary>
      </AppProvider>
    </ErrorBoundary>
  );
}
