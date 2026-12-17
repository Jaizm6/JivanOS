import React, { Suspense, act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../context/AppContext';
import { ActiveSessionProvider } from '../context/ActiveSessionContext';
import { TaskManager } from '../components/tasks/TaskManager';
import { SettingsManager } from '../components/settings/SettingsManager';
import {
  SAMPLE_BILLS,
  SAMPLE_DOSE_LOGS,
  SAMPLE_GOALS,
  SAMPLE_HABITS,
  SAMPLE_HYDRATION_LOGS,
  SAMPLE_INBOX_ITEMS,
  SAMPLE_MEDICATIONS,
  SAMPLE_ROUTINES,
  SAMPLE_SCHEDULE_ITEMS,
  SAMPLE_TASKS,
} from '../utils/sampleData';
import { initialHydration } from '../utils/initialData';
import { installMockIndexedDb, MockIndexedDbControls } from './mockIndexedDb';

function installSmokeEnvironmentShims() {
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

function seedFullLocalStorage() {
  localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify(SAMPLE_TASKS));
  localStorage.setItem('jivanos_state_v1_habits', JSON.stringify(SAMPLE_HABITS));
  localStorage.setItem('jivanos_state_v1_routines', JSON.stringify(SAMPLE_ROUTINES));
  localStorage.setItem('jivanos_state_v1_meds', JSON.stringify(SAMPLE_MEDICATIONS));
  localStorage.setItem('jivanos_state_v1_doselogs', JSON.stringify(SAMPLE_DOSE_LOGS));
  localStorage.setItem(
    'jivanos_state_v1_hydration',
    JSON.stringify({ ...initialHydration, todayLogs: SAMPLE_HYDRATION_LOGS })
  );
  localStorage.setItem('jivanos_state_v1_goals', JSON.stringify(SAMPLE_GOALS));
  localStorage.setItem('jivanos_state_v1_bills', JSON.stringify(SAMPLE_BILLS));
  localStorage.setItem('jivanos_state_v1_inbox', JSON.stringify(SAMPLE_INBOX_ITEMS));
  localStorage.setItem('jivanos_state_v1_schedule', JSON.stringify(SAMPLE_SCHEDULE_ITEMS));
}

async function flushAsyncRender(ticks = 6) {
  for (let i = 0; i < ticks; i++) {
    await act(async () => {
      await new Promise(r => setTimeout(r, 15));
    });
  }
}

async function renderScreen(
  container: HTMLElement,
  node: React.ReactNode
): Promise<Root> {
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <MotionConfig reducedMotion="user">
        <AppProvider>
          <ActiveSessionProvider>
            <Suspense fallback={<div data-testid="suspense-loading">Loading</div>}>
              {node}
            </Suspense>
          </ActiveSessionProvider>
        </AppProvider>
      </MotionConfig>
    );
  });
  await flushAsyncRender(4);
  return root;
}

describe('Render smoke: all main screens (empty & seeded, including real lazy Timeline/Planner)', () => {
  let idb: MockIndexedDbControls;
  let container: HTMLDivElement;
  let activeRoot: Root | null = null;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    installSmokeEnvironmentShims();
    localStorage.clear();
    idb = installMockIndexedDb();
    container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { configurable: true, value: 1024 });
    Object.defineProperty(container, 'clientHeight', { configurable: true, value: 768 });
    document.body.appendChild(container);
  });

  afterEach(async () => {
    if (activeRoot) {
      await act(async () => {
        activeRoot!.unmount();
      });
      activeRoot = null;
    }
    container.remove();
    idb.uninstall();
    localStorage.clear();
  });

  for (const stateLabel of ['empty', 'seeded'] as const) {
    it(`renders every main screen cleanly in ${stateLabel} state`, async () => {
      if (stateLabel === 'seeded') {
        seedFullLocalStorage();
      }

      // Eager + lazy screens imported directly so every real component mounts cleanly
      const [
        { PlannerPage },
        { VisualTimeBlockingGrid },
        { MedicationManager },
        { HabitTracker },
        { GoalsManager },
        { BillsManager },
        { QuotesManager },
        { TagsManager },
        { AnalyticsView },
      ] = await Promise.all([
        import('../components/planner/PlannerPage'),
        import('../components/planner/VisualTimeBlockingGrid'),
        import('../components/medications/MedicationManager'),
        import('../components/habits/HabitTracker'),
        import('../components/goals/GoalsManager'),
        import('../components/bills/BillsManager'),
        import('../components/quotes/QuotesManager'),
        import('../components/tags/TagsManager'),
        import('../components/analytics/AnalyticsView'),
      ]);

      const screens: Array<{ name: string; element: React.ReactNode }> = [
        { name: 'tasks-list', element: <TaskManager initialViewMode="list" /> },
        { name: 'tasks-events-shell', element: <TaskManager initialViewMode="events" /> },
        { name: 'planner-page', element: <PlannerPage /> },
        {
          name: 'visual-timeline-grid',
          element: (
            <VisualTimeBlockingGrid
              selectedDate="2026-05-10"
              items={stateLabel === 'seeded' ? SAMPLE_SCHEDULE_ITEMS : []}
              timelineItems={[]}
              onAddAtTime={() => {}}
              onEditItem={() => {}}
              onEditTask={() => {}}
              onEditHabit={() => {}}
              handleToggleWithCelebration={() => {}}
              filterHabits={false}
              onToggleFilterHabits={() => {}}
            />
          ),
        },
        { name: 'medications', element: <MedicationManager /> },
        { name: 'habits', element: <HabitTracker /> },
        { name: 'goals', element: <GoalsManager /> },
        { name: 'bills', element: <BillsManager /> },
        { name: 'quotes', element: <QuotesManager /> },
        { name: 'tags', element: <TagsManager /> },
        { name: 'analytics', element: <AnalyticsView /> },
        { name: 'settings', element: <SettingsManager /> },
      ];

      for (const screen of screens) {
        activeRoot = await renderScreen(container, screen.element);
        expect(container.querySelector('[data-testid="suspense-loading"]')).toBeNull();
        expect(container.innerHTML.trim().length, `${screen.name} (${stateLabel}) rendered empty`).toBeGreaterThan(20);

        await act(async () => {
          activeRoot!.unmount();
        });
        activeRoot = null;
        container.innerHTML = '';
      }
    });
  }
});
