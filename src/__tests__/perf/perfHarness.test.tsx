import React, { Profiler, ProfilerOnRenderCallback, Suspense, act, useEffect } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { AppProvider, flushPendingStorageWrites, useApp } from '../../context/AppContext';
import { ActiveSessionProvider } from '../../context/ActiveSessionContext';
import { Navbar } from '../../components/layout/Navbar';
import { Sidebar } from '../../components/layout/Sidebar';
import { BottomNav } from '../../components/layout/BottomNav';
import { TaskManager } from '../../components/tasks/TaskManager';
import { HabitTracker } from '../../components/habits/HabitTracker';
import { MedicationManager } from '../../components/medications/MedicationManager';
import { BillsManager } from '../../components/bills/BillsManager';
import { MedsWidget } from '../../components/dashboard/widgets/MedsWidget';
import { HabitsWidget } from '../../components/dashboard/widgets/HabitsWidget';
import { TasksWidget } from '../../components/dashboard/widgets/TasksWidget';
import { installMockIndexedDb, MockIndexedDbControls } from '../mockIndexedDb';
import { buildLargePerfDataset, seedLargePerfStorage } from './perfDataset';

interface ProfilerMetric {
  commits: number;
  actualDurationMs: number;
  baseDurationMs: number;
}

class PerfTracker {
  private stats = new Map<string, ProfilerMetric>();

  reset() {
    this.stats.clear();
  }

  onRender: ProfilerOnRenderCallback = (id, _phase, actualDuration, baseDuration) => {
    const prev = this.stats.get(id) ?? { commits: 0, actualDurationMs: 0, baseDurationMs: 0 };
    prev.commits += 1;
    prev.actualDurationMs += actualDuration;
    prev.baseDurationMs += baseDuration;
    this.stats.set(id, prev);
  };

  snapshot(): Record<string, ProfilerMetric> {
    const out: Record<string, ProfilerMetric> = {};
    for (const [k, v] of this.stats.entries()) {
      out[k] = {
        commits: v.commits,
        actualDurationMs: Math.round(v.actualDurationMs * 100) / 100,
        baseDurationMs: Math.round(v.baseDurationMs * 100) / 100,
      };
    }
    return out;
  }
}

function installPerfEnvironmentShims() {
  if (typeof window.matchMedia !== 'function') {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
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
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = function () {};
  }
  if (!Element.prototype.scrollTo) {
    Element.prototype.scrollTo = function () {};
  }
  if (!window.scrollTo) {
    window.scrollTo = function () {};
  }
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

async function flushTicks(ticks = 5, delayMs = 20) {
  for (let i = 0; i < ticks; i++) {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, delayMs));
    });
  }
}

function setNativeInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    input instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Performance Pass A Harness (500 tasks, 60 habits x 365d, 40 meds, 200 bills)', () => {
  let idb: MockIndexedDbControls;
  let container: HTMLDivElement;
  let activeRoot: Root | null = null;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    installPerfEnvironmentShims();
    localStorage.clear();
    idb = installMockIndexedDb();
    seedLargePerfStorage(buildLargePerfDataset());
    container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { configurable: true, value: 1280 });
    Object.defineProperty(container, 'clientHeight', { configurable: true, value: 800 });
    document.body.appendChild(container);
  });

  afterEach(async () => {
    if (activeRoot) {
      await act(async () => {
        activeRoot!.unmount();
      });
      activeRoot = null;
    }
    flushPendingStorageWrites();
    container.remove();
    idb.uninstall();
    localStorage.clear();
  });

  it('measures real App commits/renders across toggleTask, logDose, tab switching, and form typing', async () => {
    const tracker = new PerfTracker();
    activeRoot = createRoot(container);

    await act(async () => {
      activeRoot!.render(
        <Profiler id="AppRoot" onRender={tracker.onRender}>
          <App />
        </Profiler>
      );
    });
    await flushTicks(8, 25);

    const mountMetrics = tracker.snapshot();

    // 1. Toggle a task
    tracker.reset();
    const toggleBtn = container.querySelector(
      'button[aria-label="Mark task complete"], button[aria-label="Mark complete"]'
    ) as HTMLButtonElement | null;
    expect(toggleBtn).not.toBeNull();
    const t0 = performance.now();
    await act(async () => {
      toggleBtn!.click();
    });
    await flushTicks(4, 20);
    const toggleDuration = Math.round((performance.now() - t0) * 100) / 100;
    const toggleMetrics = tracker.snapshot();

    // 2. Switch tabs (Tasks -> Habits -> Meds -> Bills)
    tracker.reset();
    const tTab = performance.now();
    for (const tabId of ['habits', 'medications', 'bills'] as const) {
      const btn = container.querySelector(`#tab-mobile-${tabId}`) as HTMLButtonElement | null;
      expect(btn, `Expected #tab-mobile-${tabId}`).not.toBeNull();
      await act(async () => {
        btn!.click();
      });
      await flushTicks(5, 25);
    }
    const tabDuration = Math.round((performance.now() - tTab) * 100) / 100;
    const tabMetrics = tracker.snapshot();

    // 3. Log a dose (switch back to Meds, click squircle Take button)
    const medsTabBtn = container.querySelector('#tab-mobile-medications') as HTMLButtonElement | null;
    expect(medsTabBtn).not.toBeNull();
    await act(async () => {
      medsTabBtn!.click();
    });
    await flushTicks(5, 25);
    tracker.reset();
    const takeBtn = Array.from(container.querySelectorAll('button')).find(
      b => b.textContent?.trim() === 'Take' || (b.getAttribute('title') || '').startsWith('Take ')
    ) as HTMLButtonElement | undefined;
    expect(takeBtn).toBeDefined();
    const tDose = performance.now();
    await act(async () => {
      takeBtn!.click();
    });
    await flushTicks(4, 20);
    const doseDuration = Math.round((performance.now() - tDose) * 100) / 100;
    const doseMetrics = tracker.snapshot();

    // 4. Typing in a form (open Add New Task modal and type 10 chars into title input)
    const tasksTabBtn = container.querySelector('#tab-mobile-tasks') as HTMLButtonElement | null;
    expect(tasksTabBtn).not.toBeNull();
    await act(async () => {
      tasksTabBtn!.click();
    });
    await flushTicks(4, 20);
    const addTaskBtn = container.querySelector(
      '#btn-open-add-task, button[aria-label="Add task"]'
    ) as HTMLButtonElement | null;
    expect(addTaskBtn).not.toBeNull();
    await act(async () => {
      addTaskBtn!.click();
    });
    await flushTicks(6, 25);
    const titleInput = document.body.querySelector(
      'input[placeholder="What needs to be done?"]'
    ) as HTMLInputElement | null;
    expect(titleInput).not.toBeNull();

    tracker.reset();
    const tType = performance.now();
    const text = 'Perf Task!';
    for (let i = 1; i <= text.length; i++) {
      await act(async () => {
        setNativeInputValue(titleInput!, text.slice(0, i));
      });
    }
    await flushTicks(2, 15);
    const typingDuration = Math.round((performance.now() - tType) * 100) / 100;
    const typingMetrics = tracker.snapshot();

    const report = {
      mount: mountMetrics,
      toggleTask: { wallMs: toggleDuration, profiler: toggleMetrics },
      switchTabs3: { wallMs: tabDuration, profiler: tabMetrics },
      logDose: { wallMs: doseDuration, profiler: doseMetrics },
      typing10CharsInForm: { wallMs: typingDuration, profiler: typingMetrics },
    };
    console.log('[PERF_E2E_REPORT]', JSON.stringify(report));
    expect(mountMetrics.AppRoot.commits).toBeGreaterThanOrEqual(1);
  }, 45000);

  it('measures per-screen and chrome Profiler fan-out across AppContext consumers', async () => {
    const tracker = new PerfTracker();
    let appActions!: ReturnType<typeof useApp>;

    const Bridge: React.FC = () => {
      const ctx = useApp();
      useEffect(() => {
        appActions = ctx;
      }, [ctx]);
      return null;
    };

    activeRoot = createRoot(container);
    await act(async () => {
      activeRoot!.render(
        <MotionConfig reducedMotion="user">
          <AppProvider>
            <ActiveSessionProvider>
              <Bridge />
              <Suspense fallback={null}>
                <Profiler id="Navbar" onRender={tracker.onRender}>
                  <Navbar />
                </Profiler>
                <Profiler id="Sidebar" onRender={tracker.onRender}>
                  <Sidebar />
                </Profiler>
                <Profiler id="BottomNav" onRender={tracker.onRender}>
                  <BottomNav />
                </Profiler>
                <Profiler id="TaskManager" onRender={tracker.onRender}>
                  <TaskManager initialViewMode="list" />
                </Profiler>
                <Profiler id="HabitTracker" onRender={tracker.onRender}>
                  <HabitTracker />
                </Profiler>
                <Profiler id="MedicationManager" onRender={tracker.onRender}>
                  <MedicationManager />
                </Profiler>
                <Profiler id="BillsManager" onRender={tracker.onRender}>
                  <BillsManager />
                </Profiler>
                <Profiler id="TasksWidget" onRender={tracker.onRender}>
                  <TasksWidget />
                </Profiler>
                <Profiler id="HabitsWidget" onRender={tracker.onRender}>
                  <HabitsWidget />
                </Profiler>
                <Profiler id="MedsWidget" onRender={tracker.onRender}>
                  <MedsWidget />
                </Profiler>
              </Suspense>
            </ActiveSessionProvider>
          </AppProvider>
        </MotionConfig>
      );
    });
    await flushTicks(8, 25);

    // 1. Toggle a task via context
    tracker.reset();
    await act(async () => {
      appActions.toggleTask('perf_task_0');
    });
    await flushTicks(3, 15);
    const fanoutToggleTask = tracker.snapshot();

    // 2. Log a medication dose via context
    tracker.reset();
    await act(async () => {
      appActions.logDose('perf_med_0', '07:00', 'taken');
    });
    await flushTicks(3, 15);
    const fanoutLogDose = tracker.snapshot();

    // 3. Switch active tab via context
    tracker.reset();
    await act(async () => {
      appActions.setActiveTab('habits');
    });
    await flushTicks(3, 15);
    const fanoutSwitchTab = tracker.snapshot();

    // 4. Type 10 chars in TaskManager's search input
    const searchTrigger = Array.from(container.querySelectorAll('button')).find(b =>
      (b.getAttribute('title') || '').toLowerCase().includes('search')
    ) as HTMLButtonElement | undefined;
    if (searchTrigger) {
      await act(async () => {
        searchTrigger.click();
      });
      await flushTicks(2, 15);
    }
    const searchInput = container.querySelector(
      'input[placeholder="Search tasks by title or #tag..."]'
    ) as HTMLInputElement | null;
    tracker.reset();
    if (searchInput) {
      const q = 'Perf Task1';
      for (let i = 1; i <= q.length; i++) {
        await act(async () => {
          setNativeInputValue(searchInput, q.slice(0, i));
        });
      }
      await flushTicks(2, 15);
    }
    const fanoutSearchTyping = tracker.snapshot();

    console.log(
      '[PERF_FANOUT_REPORT]',
      JSON.stringify({
        toggleTask: fanoutToggleTask,
        logDose: fanoutLogDose,
        switchTab: fanoutSwitchTab,
        typingInSearch: fanoutSearchTyping,
      })
    );

    expect(fanoutToggleTask.TaskManager.commits).toBeGreaterThanOrEqual(1);
  }, 45000);
});
