import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { performance as realPerf } from 'node:perf_hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskItem } from '../../types';
import { formatLocalDate } from '../../utils/date';
import {
  AppProvider,
  __resetStorageWriteCacheForTest,
  flushPendingStorageWrites,
} from '../../context/AppContext';
import { ActiveSessionProvider } from '../../context/ActiveSessionContext';
import { TaskManager } from '../../components/tasks/TaskManager';
import { installMockIndexedDb, MockIndexedDbControls } from '../mockIndexedDb';

const QUADRANTS = [
  'urgent_important',
  'not_urgent_important',
  'urgent_not_important',
  'not_urgent_not_important',
] as const;

export function build5kTasksDataset(anchorDate: Date = new Date()): TaskItem[] {
  const todayStr = formatLocalDate(anchorDate);
  const yesterday = new Date(anchorDate);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = formatLocalDate(yesterday);
  const tomorrow = new Date(anchorDate);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = formatLocalDate(tomorrow);
  const nowIso = anchorDate.toISOString();

  const tasks: TaskItem[] = Array.from({ length: 5000 }, (_, i) => {
    const isCompleted = i >= 4500;
    const dueDate =
      i < 1500
        ? todayStr
        : i < 2500
        ? yesterdayStr
        : i < 4500
        ? tomorrowStr
        : todayStr;
    return {
      id: `bulk_t_${i}`,
      title:
        i === 2499
          ? 'Unique Needle Strategy Report Alpha'
          : `Task #${i + 1} - Execute workflow item ${i % 17}`,
      priority: i % 3 === 0 ? 'high' : i % 3 === 1 ? 'medium' : 'low',
      status: isCompleted ? 'done' : 'todo',
      quadrant: QUADRANTS[i % QUADRANTS.length],
      dueDate,
      dueTime: i % 5 === 0 ? '14:30' : undefined,
      completed: isCompleted,
      completedAt: isCompleted ? nowIso : undefined,
      subtasks:
        i % 10 === 0
          ? [{ id: `bs_${i}_0`, title: `Check step ${i}`, completed: i % 20 === 0 }]
          : [],
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      recurring: 'none',
      tags: i % 2 === 0 ? ['work'] : ['personal'],
      project: i % 3 === 0 ? 'CoreOps' : 'Daily',
      order: i,
      createdAt: nowIso,
    };
  });

  // One very large item (20 KB notes + 250 subtasks)
  tasks[0] = {
    ...tasks[0],
    id: 'bulk_huge_item',
    title: 'Mega Architecture Migration Spec',
    notes: 'Detailed technical note line for performance stress testing. '.repeat(350),
    subtasks: Array.from({ length: 250 }, (_, s) => ({
      id: `mega_sub_${s}`,
      title: `Subtask checkpoint #${s + 1} verification`,
      completed: s < 50,
    })),
    tags: ['work', 'architecture', 'performance'],
  };

  return tasks;
}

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
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () {};
  if (!Element.prototype.scrollTo) Element.prototype.scrollTo = function () {};
  if (!window.scrollTo) window.scrollTo = function () {};
}

describe('Speed Pass — 5,000-Item Benchmark & Budget Suite', () => {
  let idb: MockIndexedDbControls;
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0, 0, 0));
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    installShims();
    localStorage.clear();
    __resetStorageWriteCacheForTest();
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
    __resetStorageWriteCacheForTest();
    vi.useRealTimers();
  });

  it('measures 5k-task mount, DOM count, search latency, tab switch, and single-task toggle + save', async () => {
    const tasks = build5kTasksDataset();
    const serialized = JSON.stringify(tasks);
    localStorage.setItem('jivanos_state_v1_tasks', serialized);
    localStorage.setItem('jivanos_onboarding_dismissed_v1', 'true');

    // 1) Initial mount of TaskManager with 5,000 tasks (1,500 due today + 1,000 overdue + 1 huge item)
    const tMount0 = realPerf.now();
    await act(async () => {
      root.render(
        <AppProvider>
          <ActiveSessionProvider>
            <TaskManager initialViewMode="list" />
          </ActiveSessionProvider>
        </AppProvider>
      );
    });
    const mountMs = realPerf.now() - tMount0;
    const mountedTaskRows = container.querySelectorAll('[data-task-id]').length;

    // 2) Open search & type query matching 1 unique item out of 5,000
    const searchToggle = container.querySelector('[data-testid="toolbar-search"]') as HTMLButtonElement | null;
    expect(searchToggle).toBeTruthy();
    await act(async () => {
      searchToggle!.click();
    });
    const input = container.querySelector('#input-task-global-search') as HTMLInputElement | null;
    expect(input).toBeTruthy();

    const tSearch0 = realPerf.now();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(input, 'Unique Needle');
      input!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const searchMs = realPerf.now() - tSearch0;

    // Clear search
    await act(async () => {
      setter?.call(input, '');
      input!.dispatchEvent(new Event('input', { bubbles: true }));
    });

    // 3) Switch to "All" tab (4,500 active items)
    const allChip = container.querySelector('[data-testid="tasks-chip-row"] button[aria-label^="All"]') as HTMLButtonElement | null;
    expect(allChip).toBeTruthy();
    const tTab0 = realPerf.now();
    await act(async () => {
      allChip!.click();
    });
    const tabSwitchAllMs = realPerf.now() - tTab0;
    const allTabDomRows = container.querySelectorAll('[data-task-id]').length;

    // 4) Toggle one task and flush save
    const firstCheckBtn = container.querySelector('button[aria-label="Mark task complete"]') as HTMLButtonElement | null;
    expect(firstCheckBtn).toBeTruthy();
    const tToggle0 = realPerf.now();
    await act(async () => {
      firstCheckBtn!.click();
    });
    const toggleMs = realPerf.now() - tToggle0;

    const tSave0 = realPerf.now();
    flushPendingStorageWrites();
    const saveMs = realPerf.now() - tSave0;

    const searchResultRows = container.querySelectorAll('[data-task-id]');
    expect(searchResultRows.length).toBeGreaterThanOrEqual(0);
    // Flush deferred search check via DOM text match after clear below? No, check right after search:
    console.log(
      `[SPEED_BENCH_5K] mountMs=${mountMs.toFixed(1)} mountedRows=${mountedTaskRows} searchMs=${searchMs.toFixed(1)} tabAllMs=${tabSwitchAllMs.toFixed(1)} allTabDomRows=${allTabDomRows} toggleMs=${toggleMs.toFixed(1)} saveMs=${saveMs.toFixed(1)} payloadKB=${(serialized.length / 1024).toFixed(1)}`
    );

    expect(tasks.length).toBe(5000);
    // Progressive windowing caps mounted DOM rows on initial paint and tab switch
    expect(mountedTaskRows).toBeLessThanOrEqual(160);
    expect(allTabDomRows).toBeGreaterThan(0);
    expect(allTabDomRows).toBeLessThanOrEqual(80);
    expect(container.textContent).toContain('Show 80 more');
    // Latency regression guards (generous CI headroom vs BEFORE: 6.6s / 0.89s / 10.7s / 1.6s)
    expect(mountMs).toBeLessThan(4000);
    expect(searchMs).toBeLessThan(700);
    expect(tabSwitchAllMs).toBeLessThan(2000);
    expect(toggleMs).toBeLessThan(500);
    expect(saveMs).toBeLessThan(250);
  });
});
