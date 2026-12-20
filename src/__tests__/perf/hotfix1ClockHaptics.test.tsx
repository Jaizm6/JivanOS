import React, { act, Profiler } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SidebarClockCard } from '../../components/layout/SidebarClockCard';
import { Sidebar } from '../../components/layout/Sidebar';
import { haptics, HapticFeedbackService } from '../../utils/haptics';
import { setUiModePreference } from '../../ui/uiMode';
import { runCoreCheck } from '../../utils/coreCheck';
import { installMockIndexedDb, MockIndexedDbControls } from '../mockIndexedDb';
import fs from 'fs';
import path from 'path';

const mockActions = {
  setActiveTab: vi.fn(),
  setTheme: vi.fn(),
  syncWithCloud: vi.fn(),
  startPomodoro: vi.fn(),
  pausePomodoro: vi.fn(),
  resetPomodoro: vi.fn(),
  switchPomodoroMode: vi.fn(),
  setPomodoroDuration: vi.fn(),
  setIsSidebarCollapsed: vi.fn(),
  setIsAuthModalOpen: vi.fn(),
  setIsNotificationDrawerOpen: vi.fn(),
  setIsAIChatOpen: vi.fn(),
};

let mockState: any = {};

vi.mock('../../context/AppContext', () => ({
  shallowEqual: (a: any, b: any) => a === b,
  useAppSelector: (selector: (s: any) => any) => selector(mockState),
  useAppActions: () => mockActions,
}));

vi.mock('../../components/common/TrashBinModal', () => ({
  TrashBinModal: () => null,
}));

vi.mock('../../components/common/JivanLogo', () => ({
  JivanLogoMark: () => <div data-testid="logo-mark" />,
  useAppLogo: () => ({ id: 'default', accent: '#4f46e5' }),
}));

function buildMockState(overrides: Partial<any> = {}) {
  const todayStr = new Date().toISOString().split('T')[0];
  return {
    activeTab: 'dashboard',
    theme: 'light',
    isOnline: true,
    syncStatus: 'idle',
    medications: [],
    tasks: [
      { id: 't1', title: 'Due task 1', completed: false, archived: false, dueDate: todayStr, dueTime: '09:00' },
      { id: 't2', title: 'Due task 2', completed: false, archived: false, dueDate: todayStr, dueTime: '11:00' },
    ],
    bills: [],
    notifications: [
      { id: 'n1', title: 'Unread alert', body: 'Check now', category: 'task', read: false, createdAt: new Date().toISOString() },
    ],
    pomodoro: {
      mode: 'work',
      isRunning: false,
      timeRemaining: 1500,
      initialDuration: 1500,
    },
    isSidebarCollapsed: false,
    unreadNotificationsCount: 1,
    profile: { name: 'Tester' },
    googleUser: null,
    joplinSyncSettings: { primaryTarget: 'none', drives: {} },
    trashBin: [],
    ...overrides,
  };
}

function fireTouch(el: Element, type: 'touchstart' | 'touchmove' | 'touchend', clientY: number) {
  const touch = { identifier: 1, clientX: 50, clientY, target: el };
  const ev = new Event(type, { bubbles: true, cancelable: true }) as any;
  ev.touches = type === 'touchend' ? [] : [touch];
  ev.changedTouches = [touch];
  el.dispatchEvent(ev);
}

describe('HOTFIX 1 — Digital Clock Fill & Stacked Card Haptics', () => {
  let container: HTMLDivElement;
  let root: Root;
  let mockIdb: MockIndexedDbControls;
  let vibrateSpy: ReturnType<typeof vi.fn>;
  let debugSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-19T04:54:09.000Z'));
    localStorage.clear();
    mockIdb = installMockIndexedDb();
    mockState = buildMockState();
    setUiModePreference('funky');
    haptics.setEnabled(true);

    vibrateSpy = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: vibrateSpy,
    });
    debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    mockIdb.uninstall();
    delete (window as any).Capacitor;
    delete (window as any).JivanAndroidHaptics;
    setUiModePreference('auto');
    debugSpy.mockRestore();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('uses pure-CSS container queries, fixed tabular slots, 9px gap, and untouched colors on SidebarClockCard', async () => {
    const css = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
    expect(css).toContain('container-type: inline-size');
    expect(css).toContain('cqw');
    expect(css).toContain('clamp(');

    await act(async () => {
      root.render(<SidebarClockCard />);
    });

    const row = container.querySelector('[data-clock-part="digital-row"]');
    const hmSlot = container.querySelector('[data-clock-part="hm-slot"]');
    const hm = container.querySelector('[data-clock-part="hm"]');
    const hours = container.querySelector('[data-clock-part="hours"]');
    const minutes = container.querySelector('[data-clock-part="minutes"]');
    const sideStack = container.querySelector('[data-clock-part="side-stack"]');

    expect(row?.className).toContain('gap-[9px]');
    expect(hmSlot?.className).toContain('clock-hm-slot');
    expect(hm?.className).toContain('clock-hm-digits');
    expect(hm?.className).toContain('tabular-nums');
    expect(hours?.className).toContain('w-[1.2em]');
    expect(hours?.className).toContain('text-[#c8102e]');
    expect(minutes?.className).toContain('w-[1.2em]');
    expect(minutes?.className).toContain('text-[#0f172a]');
    expect(sideStack?.className).toContain('w-[42px]');
    expect(sideStack?.className).toContain('min-w-[42px]');
    expect(sideStack?.className).toContain('bg-[#f0fdf4]');
    // Analog clock well size unchanged
    expect(container.innerHTML).toContain('w-[76px] h-[76px] sm:w-[82px] sm:h-[82px]');
  });

  it('isolates clock ticks so only SidebarClockCard re-renders (parent stays at 1 render)', async () => {
    let parentRenderCount = 0;
    let clockCommitCount = 0;

    const Parent: React.FC = () => {
      parentRenderCount++;
      return (
        <div data-testid="parent">
          <Profiler
            id="clock"
            onRender={() => {
              clockCommitCount++;
            }}
          >
            <SidebarClockCard />
          </Profiler>
        </div>
      );
    };

    await act(async () => {
      root.render(<Parent />);
    });

    expect(parentRenderCount).toBe(1);
    const initialClockCommits = clockCommitCount;

    // Advance 5 seconds — only the clock should update
    for (let i = 0; i < 5; i++) {
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
    }

    expect(parentRenderCount).toBe(1);
    expect(clockCommitCount).toBeGreaterThanOrEqual(initialClockCommits + 4);
  });

  it('fires perceptible haptics on stacked-card chevron, swipe, tap, and single-card swipe bounce, and never on mount', async () => {
    await act(async () => {
      root.render(<Sidebar />);
    });

    // Zero haptic pulses on mount
    expect(vibrateSpy).not.toHaveBeenCalled();

    const nextBtn = container.querySelector('button[title="Next notification"]') as HTMLButtonElement;
    const prevBtn = container.querySelector('button[title="Previous notification"]') as HTMLButtonElement;
    expect(nextBtn).toBeTruthy();
    expect(prevBtn).toBeTruthy();

    // Chevron down -> page changes 1/2 -> 2/2, fires once (28ms)
    await act(async () => {
      nextBtn.click();
    });
    expect(vibrateSpy).toHaveBeenCalledTimes(1);
    expect(vibrateSpy).toHaveBeenLastCalledWith(28);
    expect(container.textContent).toContain('2/2');

    // Advance past 30ms throttle, chevron up -> 2/2 -> 1/2, fires once (28ms)
    vi.advanceTimersByTime(50);
    await act(async () => {
      prevBtn.click();
    });
    expect(vibrateSpy).toHaveBeenCalledTimes(2);
    expect(vibrateSpy).toHaveBeenLastCalledWith(28);
    expect(container.textContent).toContain('1/2');

    // Drag across 18px threshold in touchmove -> changes page & fires once; touchend + click must NOT double-fire
    vi.advanceTimersByTime(50);
    const stackCard = container.querySelector('[title="Swipe up/down or tap arrows to cycle notifications"]') as HTMLElement;
    expect(stackCard).toBeTruthy();
    await act(async () => {
      fireTouch(stackCard, 'touchstart', 200);
      fireTouch(stackCard, 'touchmove', 175);
      fireTouch(stackCard, 'touchend', 165);
      stackCard.click();
    });
    expect(vibrateSpy).toHaveBeenCalledTimes(3);
    expect(vibrateSpy).toHaveBeenLastCalledWith(28);
    expect(mockActions.setActiveTab).not.toHaveBeenCalled();
    expect(container.textContent).toContain('2/2');

    // Release retry: if touchmove vibrate returns false (browser blocks mid-drag), touchend retries once
    vi.advanceTimersByTime(400);
    vibrateSpy.mockReturnValueOnce(false).mockReturnValueOnce(true);
    await act(async () => {
      fireTouch(stackCard, 'touchstart', 200);
      fireTouch(stackCard, 'touchmove', 225);
      fireTouch(stackCard, 'touchend', 235);
    });
    expect(vibrateSpy).toHaveBeenCalledTimes(5);
    expect(vibrateSpy).toHaveBeenLastCalledWith(28);
    expect(container.textContent).toContain('1/2');

    // After swipe guard expires, tap-to-review fires once (22ms) and opens Notification Center (card 1/2)
    vi.advanceTimersByTime(400);
    await act(async () => {
      stackCard.click();
    });
    expect(vibrateSpy).toHaveBeenCalledTimes(6);
    expect(vibrateSpy).toHaveBeenLastCalledWith(22);
    expect(mockActions.setIsNotificationDrawerOpen).toHaveBeenCalledWith(true);

    // Single-card stack: swipe still gives elastic bounce + 22ms haptic bump without opening card
    vi.advanceTimersByTime(100);
    vibrateSpy.mockClear();
    mockState = buildMockState({ notifications: [] });
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await act(async () => {
      root.render(<Sidebar />);
    });
    const singleCard = container.querySelector('[title="Swipe up/down or tap arrows to cycle notifications"]') as HTMLElement;
    expect(singleCard).toBeTruthy();
    mockActions.setActiveTab.mockClear();
    await act(async () => {
      fireTouch(singleCard, 'touchstart', 200);
      fireTouch(singleCard, 'touchend', 120);
      singleCard.click();
    });
    expect(vibrateSpy).toHaveBeenCalledTimes(1);
    expect(vibrateSpy).toHaveBeenLastCalledWith(22);
    expect(mockActions.setActiveTab).not.toHaveBeenCalled();
  });

  it('restores tiny haptics on home panel controls (collapse, Trash, Focus Start/Reset) and keeps alarms silent', async () => {
    await act(async () => {
      root.render(<Sidebar />);
    });

    const clickWithGap = async (selector: string) => {
      const el = container.querySelector(selector) as HTMLButtonElement;
      expect(el).toBeTruthy();
      vi.advanceTimersByTime(50);
      await act(async () => {
        el.click();
      });
    };

    await clickWithGap('#btn-close-sidebar');
    await clickWithGap('#btn-sidebar-bin');
    await clickWithGap('#btn-sidebar-focus-timer');
    await clickWithGap('button[title="Reset Focus Clock"]');

    expect(vibrateSpy).toHaveBeenCalledTimes(4);
    haptics.alarm();
    expect(vibrateSpy).toHaveBeenCalledTimes(4); // Strictly zero vibration on alarms
  });

  it('enforces throttle, disabled/minimal gating, rate-limited haptic_skipped logging, Capacitor light impact, and Core Check reporting', async () => {
    const svc = new HapticFeedbackService();

    // 1. Throttle (<30ms) skips and logs once
    expect(svc.select()).toBe(true);
    expect(svc.select()).toBe(false);
    expect(svc.select()).toBe(false);
    expect(svc.getDiagnostics().lastSkipReason).toBe('throttled');
    const throttledLogs = debugSpy.mock.calls.filter(c => c[0] === '[ui] haptic_skipped' && c[1]?.reason === 'throttled');
    expect(throttledLogs).toHaveLength(1);

    // 2. Disabled skips and logs category ui / code haptic_skipped
    vi.advanceTimersByTime(100);
    svc.setEnabled(false);
    expect(svc.tap()).toBe(false);
    expect(svc.getDiagnostics().lastSkipReason).toBe('disabled');
    expect(debugSpy).toHaveBeenCalledWith(
      '[ui] haptic_skipped',
      expect.objectContaining({ category: 'ui', code: 'haptic_skipped', reason: 'disabled' })
    );

    // 3. Minimal mode skips
    svc.setEnabled(true);
    setUiModePreference('minimal');
    expect(svc.tap()).toBe(false);
    expect(svc.getDiagnostics().lastSkipReason).toBe('minimal_mode');
    setUiModePreference('funky');

    // 4. Native Android WebView bridge fallback when Capacitor Haptics is absent
    vi.advanceTimersByTime(100);
    const pulseMock = vi.fn(() => true);
    const patternMock = vi.fn(() => true);
    (window as any).JivanAndroidHaptics = {
      isSupported: () => true,
      pulse: pulseMock,
      pattern: patternMock,
    };
    expect(svc.trigger(28)).toBe(true);
    expect(pulseMock).toHaveBeenCalledWith(28, 'tap');
    expect(svc.getDiagnostics().backend).toBe('android');

    // 5. Capacitor Haptics plugin uses light impact for tap()
    vi.advanceTimersByTime(100);
    const impactMock = vi.fn(async () => {});
    (window as any).Capacitor = {
      isNativePlatform: () => false,
      Plugins: {
        Haptics: {
          impact: impactMock,
          selectionChanged: vi.fn(async () => {}),
          notification: vi.fn(async () => {}),
        },
      },
    };
    expect(svc.tap()).toBe(true);
    expect(impactMock).toHaveBeenCalledWith({ style: 'LIGHT' });
    expect(svc.getDiagnostics().backend).toBe('capacitor');

    // 6. Core Check includes Haptics diagnostics line
    const report = await runCoreCheck();
    expect(report.text).toMatch(/Haptics: enabled=(true|false), supported=(true|false)/);
    expect(report.hapticsDiagnostics).toBeDefined();
  });
});
