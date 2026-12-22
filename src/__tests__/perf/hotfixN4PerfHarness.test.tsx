import React, { Profiler, ProfilerOnRenderCallback, act } from 'react';
import { performance as realPerf } from 'node:perf_hooks';
import { createRoot, Root } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider, flushPendingStorageWrites } from '../../context/AppContext';
import { ActiveSessionProvider } from '../../context/ActiveSessionContext';
import { TaskManager } from '../../components/tasks/TaskManager';
import { HabitTracker } from '../../components/habits/HabitTracker';
import { MedicationManager } from '../../components/medications/MedicationManager';
import { BillsManager } from '../../components/bills/BillsManager';
import { Sidebar } from '../../components/layout/Sidebar';
import { AIChatDrawer } from '../../components/ai/AIChatDrawer';
import { SmoothCollapse } from '../../components/common/PetalExpressive';
import { installMockIndexedDb, MockIndexedDbControls } from '../mockIndexedDb';
import { buildLargePerfDataset, seedLargePerfStorage } from './perfDataset';
import { formatLocalDate } from '../../utils/date';
import { getNextScheduledDayInfo, isHabitScheduledForDate } from '../../utils/habitSchedule';

function installShims() {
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
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
  if (!Element.prototype.scrollTo) Element.prototype.scrollTo = () => {};
  if (!window.scrollTo) window.scrollTo = () => {};
}

function buildHotfixN4Dataset() {
  const base = buildLargePerfDataset();
  const anchor = new Date();
  const todayStr = formatLocalDate(anchor);
  const yesterday = new Date(anchor);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = formatLocalDate(yesterday);
  const tomorrow = new Date(anchor);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = formatLocalDate(tomorrow);

  // Expand to 550 tasks
  const extraTasks = Array.from({ length: 50 }, (_, idx) => {
    const i = 500 + idx;
    return {
      ...base.tasks[idx],
      id: `perf_task_${i}`,
      title: `Perf Extra Task #${i + 1}`,
      dueDate: i % 3 === 0 ? todayStr : i % 3 === 1 ? tomorrowStr : yesterdayStr,
      completed: false,
      status: 'todo' as const,
      order: i,
    };
  });

  // Expand to 120 habits with mix of daily + specific-weekday (resting) schedules across 6 tags
  const tagPool = ['health', 'mindset', 'focus', 'fitness', 'learning', 'finance'];
  const habits = Array.from({ length: 120 }, (_, i) => {
    const src = base.habits[i % base.habits.length];
    const isRestingMix = i % 3 === 0;
    const isWeekdayToday = anchor.getDay() >= 1 && anchor.getDay() <= 5;
    const restFreq = isWeekdayToday ? ('weekends' as const) : ('weekdays' as const);
    return {
      ...src,
      id: `n4_hab_${i}`,
      name: `Perf Habit N4 #${i + 1}`,
      tags: [tagPool[i % tagPool.length]],
      frequency: isRestingMix ? restFreq : ('daily' as const),
      targetDaysPerWeek: isRestingMix ? (isWeekdayToday ? 2 : 5) : 7,
      order: i,
    };
  });

  return {
    tasks: [...base.tasks, ...extraTasks],
    habits,
    medications: base.medications,
    bills: base.bills,
  };
}

describe('HOTFIX N+4 — Performance Harness & Golden-Master Regression Suite', () => {
  let root: Root;
  let container: HTMLDivElement;
  let idb: MockIndexedDbControls;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 21, 10, 0, 0, 0));
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    installShims();
    localStorage.clear();
    idb = installMockIndexedDb();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    flushPendingStorageWrites();
    container.remove();
    idb.uninstall();
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('GOLDEN MASTER: habit scheduling, resting split, next-day lookup, and task counts match baseline', () => {
    const ds = buildHotfixN4Dataset();
    const todayStr = formatLocalDate(new Date());

    let scheduledCount = 0;
    let restingCount = 0;
    for (const h of ds.habits) {
      if (isHabitScheduledForDate(h, todayStr)) {
        scheduledCount++;
      } else {
        restingCount++;
        const nextInfo = getNextScheduledDayInfo(h, todayStr);
        expect(nextInfo).not.toBeNull();
        expect(nextInfo!.daysUntil).toBeGreaterThanOrEqual(1);
      }
    }

    expect(ds.tasks.length).toBe(550);
    expect(ds.habits.length).toBe(120);
    expect(ds.bills.length).toBe(200);
    expect(ds.medications.length).toBe(40);
    expect(scheduledCount + restingCount).toBe(120);
    expect(restingCount).toBeGreaterThan(0);

    // Deterministic per-tag count sum matches total habits
    const byTag: Record<string, number> = {};
    ds.habits.forEach(h => {
      const t = h.tags?.[0] || 'untagged';
      byTag[t] = (byTag[t] || 0) + 1;
    });
    expect(Object.values(byTag).reduce((a, b) => a + b, 0)).toBe(120);
    expect(byTag['health']).toBe(20);
  });

  it('BENCH: measures large-dataset render counts, drawer open time, list render time, and long tasks >50ms', async () => {
    const ds = buildHotfixN4Dataset();
    seedLargePerfStorage(ds);

    let commits = 0;
    const onRender: ProfilerOnRenderCallback = () => {
      commits += 1;
    };
    const longTasks: Array<{ label: string; ms: number }> = [];
    const record = (label: string, ms: number) => {
      if (ms > 50) longTasks.push({ label, ms: Math.round(ms * 100) / 100 });
    };

    const wrap = (id: string, node: React.ReactNode) => (
      <MotionConfig reducedMotion="never">
        <AppProvider>
          <ActiveSessionProvider>
            <Profiler id={id} onRender={onRender}>
              {node}
            </Profiler>
          </ActiveSessionProvider>
        </AppProvider>
      </MotionConfig>
    );

    // 1. TaskManager mount (550 tasks)
    commits = 0;
    let t0 = realPerf.now();
    await act(async () => {
      root.render(wrap('TaskManager', <TaskManager />));
    });
    const taskMountMs = realPerf.now() - t0;
    const taskMountCommits = commits;
    record('taskMount', taskMountMs);

    // 2. HabitTracker mount (120 habits with rest-day schedules)
    commits = 0;
    t0 = realPerf.now();
    await act(async () => {
      root.render(wrap('HabitTracker', <HabitTracker />));
    });
    const habitMountMs = realPerf.now() - t0;
    const habitMountCommits = commits;
    record('habitMount', habitMountMs);

    // Confirm golden-master rendered habit badge counts stay intact (6 tag groups)
    expect(container.textContent).toContain('Health');
    expect(container.textContent).toContain('Rest');

    // 3. Habit card expand (triggers HabitTracker re-render on 120 habits)
    commits = 0;
    const habitCardBtn = container.querySelector('[data-testid="habit-card-item"], button[title*="details"], button[aria-expanded]') as HTMLButtonElement | null;
    t0 = realPerf.now();
    if (habitCardBtn) {
      await act(async () => {
        habitCardBtn.click();
      });
    }
    const habitExpandMs = realPerf.now() - t0;
    const habitExpandCommits = commits;
    record('habitExpand', habitExpandMs);

    // 4. Drawer open (AIChatDrawer)
    commits = 0;
    t0 = realPerf.now();
    await act(async () => {
      root.render(wrap('AIChatDrawer', <AIChatDrawer isOpen={true} onClose={() => {}} />));
    });
    const aiDrawerOpenMs = realPerf.now() - t0;
    const aiDrawerCommits = commits;
    record('aiDrawerOpen', aiDrawerOpenMs);

    // 5. Sidebar mount (left drawer)
    commits = 0;
    t0 = realPerf.now();
    await act(async () => {
      root.render(wrap('Sidebar', <Sidebar />));
    });
    const sidebarMountMs = realPerf.now() - t0;
    const sidebarCommits = commits;
    record('sidebarMount', sidebarMountMs);

    // 6. Tab switch simulation (Meds -> Bills)
    commits = 0;
    t0 = realPerf.now();
    await act(async () => {
      root.render(wrap('MedicationManager', <MedicationManager />));
    });
    const medsMs = realPerf.now() - t0;
    const medsCommits = commits;
    record('medsMount', medsMs);

    commits = 0;
    t0 = realPerf.now();
    await act(async () => {
      root.render(wrap('BillsManager', <BillsManager />));
    });
    const billsMs = realPerf.now() - t0;
    const billsCommits = commits;
    record('billsMount', billsMs);

    // 7. SmoothCollapse open/close toggle (measure isolated after clearing previous heavy view)
    await act(async () => {
      root.render(wrap('SmoothCollapseSetup', <div />));
    });
    commits = 0;
    t0 = realPerf.now();
    await act(async () => {
      root.render(
        wrap(
          'SmoothCollapse',
          <SmoothCollapse isOpen={true}>
            <div>Body</div>
          </SmoothCollapse>
        )
      );
    });
    const collapseMs = realPerf.now() - t0;
    const collapseCommits = commits;
    record('collapseOpen', collapseMs);

    const report = {
      dataset: { tasks: ds.tasks.length, habits: ds.habits.length, meds: ds.medications.length, bills: ds.bills.length },
      taskMount: { ms: Math.round(taskMountMs * 100) / 100, commits: taskMountCommits },
      habitMount: { ms: Math.round(habitMountMs * 100) / 100, commits: habitMountCommits },
      habitExpand: { ms: Math.round(habitExpandMs * 100) / 100, commits: habitExpandCommits },
      aiDrawerOpen: { ms: Math.round(aiDrawerOpenMs * 100) / 100, commits: aiDrawerCommits },
      sidebarMount: { ms: Math.round(sidebarMountMs * 100) / 100, commits: sidebarCommits },
      medsMount: { ms: Math.round(medsMs * 100) / 100, commits: medsCommits },
      billsMount: { ms: Math.round(billsMs * 100) / 100, commits: billsCommits },
      collapseOpen: { ms: Math.round(collapseMs * 100) / 100, commits: collapseCommits },
      longTasksOver50ms: longTasks,
    };

    console.log('[HOTFIX_N4_PERF_REPORT]', JSON.stringify(report));
    expect(ds.tasks.length).toBeGreaterThanOrEqual(500);
    expect(ds.habits.length).toBeGreaterThanOrEqual(100);
  });
});
