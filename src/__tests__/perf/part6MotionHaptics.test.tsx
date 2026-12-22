import React, { act, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { AppProvider, useAppActions } from '../../context/AppContext';
import { ActiveSessionProvider } from '../../context/ActiveSessionContext';
import { AmbientShaderCanvas } from '../../components/common/AmbientShaderCanvas';
import { GlobalMojsBurstOverlay } from '../../components/common/GlobalMojsBurstOverlay';
import { AppearanceSettingsSection } from '../../components/settings/AppearanceSettingsSection';
import { BottomNav } from '../../components/layout/BottomNav';
import { M3Switch } from '../../components/common/PetalExpressive';
import { UnifiedFormModal } from '../../components/common/FormPrimitives';
import { CountUp, SheetTransition } from '../../ui/MotionPrimitives';
import {
  MOTION_DURATIONS,
  MOTION_SPRINGS,
  getSpringTransition,
} from '../../ui/motion';
import {
  UI_MODE_STORAGE_KEY,
  reportJankDetected,
  resetJankDetection,
  resolveEffectiveUiMode,
  setUiModePreference,
  syncUiModeToDOM,
} from '../../ui/uiMode';
import { haptics } from '../../utils/haptics';
import { MOJS_BURST_EVENT, triggerMojsBurst } from '../../utils/visualEffects';
import { installMockIndexedDb, MockIndexedDbControls } from '../mockIndexedDb';

function setReducedMotionMock(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' ? matches : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function setHardwareSpecs(cores: number, mem: number) {
  Object.defineProperty(navigator, 'hardwareConcurrency', {
    configurable: true,
    value: cores,
  });
  Object.defineProperty(navigator, 'deviceMemory', {
    configurable: true,
    value: mem,
  });
}

function installTestShims() {
  setReducedMotionMock(false);
  setHardwareSpecs(8, 8);
  if (typeof globalThis.ResizeObserver === 'undefined') {
    (globalThis as any).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (typeof globalThis.IntersectionObserver === 'undefined') {
    (globalThis as any).IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    };
  }
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () {};
  if (!Element.prototype.scrollTo) Element.prototype.scrollTo = function () {};
  if (!window.scrollTo) window.scrollTo = function () {};
  const origAnimate = Element.prototype.animate;
  if (typeof origAnimate === 'function' && !(origAnimate as any).__jivanosPatched) {
    const wrapped = function (this: Element, ...args: Parameters<typeof Element.prototype.animate>) {
      const anim = origAnimate.apply(this, args);
      if (anim && anim.finished && typeof anim.finished.catch === 'function') {
        anim.finished.catch(() => {});
      }
      return anim;
    };
    (wrapped as any).__jivanosPatched = true;
    Element.prototype.animate = wrapped;
  }
}

describe('Part 6 — Motion Tokens, Minimal/Funky UI Mode & Semantic Haptics', () => {
  let root: Root;
  let container: HTMLDivElement;
  let idb: MockIndexedDbControls;
  let origVibrate: any;
  let vibrateSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    installTestShims();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0, 0, 0));
    idb = installMockIndexedDb();
    localStorage.clear();
    resetJankDetection();
    setUiModePreference('auto');
    syncUiModeToDOM();
    haptics.setEnabled(true);

    origVibrate = navigator.vibrate;
    vibrateSpy = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: vibrateSpy,
    });
    delete (window as any).Capacitor;

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    idb.uninstall();
    delete (window as any).Capacitor;
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: origVibrate,
    });
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('defines unified motion tokens and switches auto mode between Funky and Minimal across device/jank/reduced-motion', () => {
    expect(MOTION_SPRINGS.tap).toEqual({ type: 'spring', stiffness: 520, damping: 32 });
    expect(MOTION_SPRINGS.sheet).toEqual({ type: 'spring', stiffness: 380, damping: 34 });
    expect(MOTION_SPRINGS.list).toEqual({ type: 'spring', stiffness: 300, damping: 30 });
    expect(MOTION_SPRINGS.pop).toEqual({ type: 'spring', stiffness: 600, damping: 22 });
    expect(MOTION_DURATIONS.fastMs).toBe(120);
    expect(MOTION_DURATIONS.baseMs).toBe(200);
    expect(MOTION_DURATIONS.slowMs).toBe(320);

    // High-spec, no reduced-motion, no jank -> auto resolves to funky
    expect(resolveEffectiveUiMode('auto')).toBe('funky');
    expect(getSpringTransition('sheet')).toEqual(MOTION_SPRINGS.sheet);

    // Reduced motion -> minimal & instant transitions
    setReducedMotionMock(true);
    expect(resolveEffectiveUiMode('auto')).toBe('minimal');
    expect(getSpringTransition('sheet')).toEqual({ duration: 0 });
    setReducedMotionMock(false);

    // Low-end device -> minimal
    setHardwareSpecs(2, 2);
    expect(resolveEffectiveUiMode('auto')).toBe('minimal');
    setHardwareSpecs(8, 8);

    // Jank watchdog flag -> minimal
    reportJankDetected();
    expect(resolveEffectiveUiMode('auto')).toBe('minimal');
    expect(document.documentElement.dataset.uiMode).toBe('minimal');
    resetJankDetection();
    expect(resolveEffectiveUiMode('auto')).toBe('funky');
  });

  it('toggles Minimal / Funky / Auto in AppearanceSettingsSection, persists jivanos_ui_mode_v1, disables AmbientShaderCanvas, GlobalMojsBurstOverlay, bursts, and snaps CountUp', () => {
    const burstListener = vi.fn();
    window.addEventListener(MOJS_BURST_EVENT, burstListener);

    act(() => {
      root.render(
        <AppProvider>
          <AppearanceSettingsSection />
          <div data-testid="fx-host">
            <AmbientShaderCanvas />
            <GlobalMojsBurstOverlay />
          </div>
          <div data-testid="countup-host">
            <CountUp value={1250} formatter={v => String(Math.round(v))} />
          </div>
        </AppProvider>
      );
      vi.advanceTimersByTime(50);
    });

    const fxHost = container.querySelector('[data-testid="fx-host"]') as HTMLElement;
    expect(fxHost.querySelector('[data-ambient-shader="true"]')).toBeTruthy();

    // Trigger burst in Funky mode -> dispatches event
    vi.advanceTimersByTime(120);
    triggerMojsBurst({ variant: 'task' });
    expect(burstListener).toHaveBeenCalledTimes(1);

    // Switch to Minimal via AppearanceSettingsSection radio button
    const minimalRadio = Array.from(
      container.querySelectorAll('[role="radio"]')
    ).find(el => el.textContent?.trim() === 'Minimal') as HTMLButtonElement;
    expect(minimalRadio).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(120);
      minimalRadio.click();
    });

    expect(localStorage.getItem(UI_MODE_STORAGE_KEY)).toBe('minimal');
    expect(document.documentElement.dataset.uiMode).toBe('minimal');
    expect(document.documentElement.dataset.uiModePref).toBe('minimal');

    // Decorative ambient shader aura unmounts cleanly in Minimal mode
    expect(fxHost.querySelector('[data-ambient-shader="true"]')).toBeNull();
    vi.advanceTimersByTime(120);
    triggerMojsBurst({ variant: 'task' });
    expect(burstListener).toHaveBeenCalledTimes(1);

    // Switch CountUp target value in Minimal mode -> snaps synchronously without rAF delay
    act(() => {
      root.render(
        <AppProvider>
          <AppearanceSettingsSection />
          <div data-testid="fx-host">
            <AmbientShaderCanvas />
            <GlobalMojsBurstOverlay />
          </div>
          <div data-testid="countup-host">
            <CountUp value={2400} formatter={v => String(Math.round(v))} />
          </div>
        </AppProvider>
      );
    });
    expect(container.querySelector('[data-testid="countup-host"]')?.textContent).toBe('2400');

    // Switch to Funky mode
    const funkyRadio = Array.from(
      container.querySelectorAll('[role="radio"]')
    ).find(el => el.textContent?.trim() === 'Funky') as HTMLButtonElement;
    act(() => {
      vi.advanceTimersByTime(50);
      funkyRadio.click();
    });
    expect(localStorage.getItem(UI_MODE_STORAGE_KEY)).toBe('funky');
    expect(document.documentElement.dataset.uiMode).toBe('funky');
    expect(fxHost.querySelector('[data-ambient-shader="true"]')).toBeTruthy();

    window.removeEventListener(MOJS_BURST_EVENT, burstListener);
  });

  it('SheetTransition & UnifiedFormModal cleanly unmount exiting overlays and App smoke renders in minimal & funky modes', async () => {
    vi.useRealTimers();
    setUiModePreference('minimal');
    const SheetHarness: React.FC = () => {
      const [open, setOpen] = useState(true);
      return (
        <div>
          <button type="button" data-testid="close-sheet" onClick={() => setOpen(false)}>
            Close
          </button>
          <SheetTransition isOpen={open}>
            <div data-testid="sheet-content">Sheet Inner</div>
          </SheetTransition>
          <UnifiedFormModal title="Test Modal" isOpen={open} onClose={() => setOpen(false)}>
            <div data-testid="modal-content">Modal Inner</div>
          </UnifiedFormModal>
        </div>
      );
    };

    await act(async () => {
      root.render(<SheetHarness />);
      await new Promise(r => setTimeout(r, 30));
    });
    expect(container.querySelector('[data-testid="sheet-content"]')).toBeTruthy();
    expect(document.body.querySelector('[data-testid="modal-content"]')).toBeTruthy();

    await act(async () => {
      (container.querySelector('[data-testid="close-sheet"]') as HTMLButtonElement).click();
      await new Promise(r => setTimeout(r, 250));
    });

    expect(container.querySelector('[data-testid="sheet-content"]')).toBeNull();
    expect(document.body.querySelector('[data-testid="modal-content"]')).toBeNull();

    // Smoke test full <App /> render
    await act(async () => {
      root.render(
        <AppProvider>
          <ActiveSessionProvider>
            <App />
          </ActiveSessionProvider>
        </AppProvider>
      );
      await new Promise(r => setTimeout(r, 80));
    });
    expect(container.innerHTML.length).toBeGreaterThan(200);
    expect(document.documentElement.dataset.uiMode).toBe('minimal');
  });

  it('enforces 30ms haptic throttle, disables in Minimal mode, keeps alarm silent, and bridges Capacitor Haptics', () => {
    setUiModePreference('funky');
    syncUiModeToDOM();

    // First tap fires
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(haptics.tap()).toBe(true);
    expect(vibrateSpy).toHaveBeenCalledTimes(1);

    // Within 30ms -> throttled
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(haptics.select()).toBe(false);
    expect(vibrateSpy).toHaveBeenCalledTimes(1);

    // After 30ms -> fires again
    act(() => {
      vi.advanceTimersByTime(25);
    });
    expect(haptics.success()).toBe(true);
    expect(vibrateSpy).toHaveBeenCalledTimes(2);

    // alarm() stays completely silent
    act(() => {
      vi.advanceTimersByTime(50);
    });
    haptics.alarm();
    expect(vibrateSpy).toHaveBeenCalledTimes(2);

    // Minimal mode suppresses haptics completely
    setUiModePreference('minimal');
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(haptics.heavy()).toBe(false);
    expect(vibrateSpy).toHaveBeenCalledTimes(2);

    // Capacitor native bridge routing
    setUiModePreference('funky');
    const capSelect = vi.fn().mockResolvedValue(undefined);
    const capNotify = vi.fn().mockResolvedValue(undefined);
    const capImpact = vi.fn().mockResolvedValue(undefined);
    (window as any).Capacitor = {
      Plugins: {
        Haptics: {
          selectionChanged: capSelect,
          notification: capNotify,
          impact: capImpact,
        },
      },
    };

    act(() => {
      vi.advanceTimersByTime(50);
    });
    haptics.select();
    expect(capSelect).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(50);
    });
    haptics.warning();
    expect(capNotify).toHaveBeenCalledWith({ type: 'WARNING' });

    act(() => {
      vi.advanceTimersByTime(50);
    });
    haptics.heavy();
    expect(capImpact).toHaveBeenCalledWith({ style: 'HEAVY' });
  });

  it('wires semantic haptics across BottomNav tabs, M3Switch, meds, bills, goals, tasks, habits, and archive transitions', () => {
    setUiModePreference('funky');
    syncUiModeToDOM();

    const selectSpy = vi.spyOn(haptics, 'select');
    const successSpy = vi.spyOn(haptics, 'success');
    const warningSpy = vi.spyOn(haptics, 'warning');
    const heavySpy = vi.spyOn(haptics, 'heavy');

    let capturedActions!: ReturnType<typeof useAppActions>;
    const ActionsHarness: React.FC = () => {
      capturedActions = useAppActions();
      const [checked, setChecked] = useState(false);
      return (
        <div>
          <M3Switch checked={checked} onChange={setChecked} />
          <BottomNav />
        </div>
      );
    };

    // Seed entities in localStorage prior to mounting AppProvider so IDs are deterministic
    localStorage.setItem(
      'jivanos_state_v1_meds',
      JSON.stringify([
        {
          id: 'med-h1',
          name: 'Vitamin D',
          dosage: '1000 IU',
          frequency: 'daily',
          scheduledTimes: ['09:00', '21:00'],
          remainingPills: 20,
          totalPills: 30,
          refillThreshold: 5,
          createdAt: '2026-12-18T00:00:00.000Z',
        },
      ])
    );
    localStorage.setItem(
      'jivanos_state_v1_bills',
      JSON.stringify([
        {
          id: 'bill-h1',
          title: 'Fiber Internet',
          amount: 45,
          dueDate: '2026-12-20',
          category: 'utilities',
          recurring: 'monthly',
          isPaid: false,
          paymentHistory: [],
        },
      ])
    );
    localStorage.setItem(
      'jivanos_state_v1_goals',
      JSON.stringify([
        {
          id: 'goal-h1',
          title: 'Ship v2',
          description: '',
          targetDate: '2026-12-31',
          progress: 0,
          status: 'on_track',
          milestones: [{ id: 'm1', title: 'Alpha', completed: false }],
          createdAt: '2026-12-18T00:00:00.000Z',
        },
      ])
    );
    localStorage.setItem(
      'jivanos_state_v1_tasks',
      JSON.stringify([
        {
          id: 'task-h1',
          title: 'Archive/Delete Task',
          status: 'todo',
          completed: false,
          priority: 'medium',
          dueDate: '2026-12-18',
          quadrant: 'urgent_important',
          estimatedPomodoros: 1,
          completedPomodoros: 0,
          recurring: 'none',
          order: 0,
          tags: [],
          subtasks: [],
          createdAt: '2026-12-18T00:00:00.000Z',
        },
      ])
    );
    localStorage.setItem(
      'jivanos_state_v1_habits',
      JSON.stringify([
        {
          id: 'hab-h1',
          name: 'Read',
          category: 'mind',
          frequency: 'daily',
          targetDaysPerWeek: 7,
          completionHistory: {},
          currentStreak: 0,
          bestStreak: 0,
          createdAt: '2026-12-18T00:00:00.000Z',
        },
      ])
    );

    act(() => {
      root.render(
        <AppProvider>
          <ActionsHarness />
        </AppProvider>
      );
      vi.advanceTimersByTime(50);
    });

    // BottomNav tab tap -> select
    const habitsTabBtn = container.querySelector('#tab-mobile-habits') as HTMLButtonElement;
    expect(habitsTabBtn).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(50);
      habitsTabBtn.click();
    });
    expect(selectSpy).toHaveBeenCalled();

    // M3Switch toggle -> select
    const switchBtn = container.querySelector('button[role="switch"]') as HTMLButtonElement;
    const prevSelectCount = selectSpy.mock.calls.length;
    act(() => {
      vi.advanceTimersByTime(50);
      switchBtn.click();
    });
    expect(selectSpy.mock.calls.length).toBeGreaterThan(prevSelectCount);

    // Dose taken -> success; dose skipped -> select
    const successBeforeTake = successSpy.mock.calls.length;
    act(() => {
      vi.advanceTimersByTime(50);
      capturedActions.logDose('med-h1', '09:00', 'taken');
    });
    expect(successSpy.mock.calls.length).toBeGreaterThanOrEqual(successBeforeTake + 1);

    const selBeforeSkip = selectSpy.mock.calls.length;
    act(() => {
      vi.advanceTimersByTime(50);
      capturedActions.logDose('med-h1', '21:00', 'skipped');
    });
    expect(selectSpy.mock.calls.length).toBe(selBeforeSkip + 1);

    // Bill paid -> success
    const successBeforeBill = successSpy.mock.calls.length;
    act(() => {
      vi.advanceTimersByTime(50);
      capturedActions.markBillPaid('bill-h1');
    });
    expect(successSpy.mock.calls.length).toBeGreaterThanOrEqual(successBeforeBill + 1);

    // Goal milestone completion -> heavy
    const heavyBefore = heavySpy.mock.calls.length;
    act(() => {
      vi.advanceTimersByTime(50);
      capturedActions.toggleGoalMilestone('goal-h1', 'm1');
    });
    expect(heavySpy.mock.calls.length).toBeGreaterThanOrEqual(heavyBefore + 1);

    // Archive transition on task -> warning
    act(() => {
      vi.advanceTimersByTime(50);
      capturedActions.updateTask({
        id: 'task-h1',
        title: 'Archive/Delete Task',
        status: 'todo',
        completed: false,
        priority: 'medium',
        dueDate: '2026-12-18',
        quadrant: 'urgent_important',
        estimatedPomodoros: 1,
        completedPomodoros: 0,
        recurring: 'none',
        order: 0,
        tags: [],
        subtasks: [],
        createdAt: '2026-12-18T00:00:00.000Z',
        archived: true,
      });
    });
    expect(warningSpy).toHaveBeenCalledTimes(1);

    // Delete calls -> warning across all entity types
    for (const del of [
      () => capturedActions.deleteMedication('med-h1'),
      () => capturedActions.deleteBill('bill-h1'),
      () => capturedActions.deleteGoal('goal-h1'),
      () => capturedActions.deleteTask('task-h1'),
      () => capturedActions.deleteHabit('hab-h1'),
    ]) {
      act(() => {
        vi.advanceTimersByTime(50);
        del();
      });
    }
    expect(warningSpy).toHaveBeenCalledTimes(6);
  });
});
