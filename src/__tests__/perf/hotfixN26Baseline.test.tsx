import { performance as realPerf } from 'node:perf_hooks';
import React, { act, Profiler, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../../context/AppContext';
import { FocusSessionProvider } from '../../context/FocusSessionContext';
import { TaskManager } from '../../components/tasks/TaskManager';
import { HabitTracker } from '../../components/habits/HabitTracker';
import { QuoteBanner } from '../../components/common/QuoteBanner';
import { BillCardItem } from '../../components/bills/BillCardItem';
import { SyncProviderRow } from '../../components/settings/SyncProviderRow';
import { SmoothCollapse } from '../../components/common/PetalExpressive';
import { buildHotfixN22Dataset, N22_FROZEN_ANCHOR } from './hotfixN22Dataset';
import type { Bill, Habit, TaskItem } from '../../types';
import { setAnimationModePref } from '../../ui/motion';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function makeLayoutSpy() {
  const counts = { getComputedStyle: 0, getBoundingClientRect: 0, scrollTopRead: 0 };
  const origGcs = window.getComputedStyle;
  const origGbcr = Element.prototype.getBoundingClientRect;
  const scrollTopDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');

  window.getComputedStyle = ((...args: Parameters<typeof window.getComputedStyle>) => {
    counts.getComputedStyle += 1;
    return origGcs.apply(window, args);
  }) as typeof window.getComputedStyle;

  Element.prototype.getBoundingClientRect = function (this: Element) {
    counts.getBoundingClientRect += 1;
    return origGbcr.apply(this);
  };

  if (scrollTopDesc?.get && scrollTopDesc?.set) {
    Object.defineProperty(Element.prototype, 'scrollTop', {
      configurable: true,
      get() {
        counts.scrollTopRead += 1;
        return scrollTopDesc.get!.call(this);
      },
      set(v: number) {
        scrollTopDesc.set!.call(this, v);
      },
    });
  }

  return {
    counts,
    reset() {
      counts.getComputedStyle = 0;
      counts.getBoundingClientRect = 0;
      counts.scrollTopRead = 0;
    },
    restore() {
      window.getComputedStyle = origGcs;
      Element.prototype.getBoundingClientRect = origGbcr;
      if (scrollTopDesc) {
        Object.defineProperty(Element.prototype, 'scrollTop', scrollTopDesc);
      }
    },
  };
}

function makeListenerSpy() {
  const active = new Map<string, number>();
  let totalAdded = 0;
  let totalRemoved = 0;
  const origAdd = EventTarget.prototype.addEventListener;
  const origRemove = EventTarget.prototype.removeEventListener;

  EventTarget.prototype.addEventListener = function (type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) {
    totalAdded += 1;
    active.set(type, (active.get(type) ?? 0) + 1);
    return origAdd.call(this, type, listener, options);
  };
  EventTarget.prototype.removeEventListener = function (type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) {
    totalRemoved += 1;
    const next = Math.max(0, (active.get(type) ?? 0) - 1);
    if (next === 0) active.delete(type);
    else active.set(type, next);
    return origRemove.call(this, type, listener, options);
  };

  return {
    snapshot() {
      let openCount = 0;
      active.forEach((v) => {
        openCount += v;
      });
      return { totalAdded, totalRemoved, net: totalAdded - totalRemoved, openCount };
    },
    reset() {
      active.clear();
      totalAdded = 0;
      totalRemoved = 0;
    },
    restore() {
      EventTarget.prototype.addEventListener = origAdd;
      EventTarget.prototype.removeEventListener = origRemove;
    },
  };
}

function seedLocalStorage(taskCount = 24, habitCount = 12) {
  const ds = buildHotfixN22Dataset(N22_FROZEN_ANCHOR);
  const todayStr = N22_FROZEN_ANCHOR.toISOString().slice(0, 10);
  const tasks: TaskItem[] = ds.tasks.slice(0, taskCount).map((t, idx) => ({
    ...t,
    archived: false,
    completed: false,
    status: 'todo',
    dueDate: todayStr,
    scheduledDate: todayStr,
    isSomeday: false,
    subtasks: idx < 8 ? [
      { id: `sub_${idx}_1`, title: `Subtask A for ${idx}`, completed: false },
      { id: `sub_${idx}_2`, title: `Subtask B for ${idx}`, completed: true },
    ] : [],
  }));
  const habits: Habit[] = ds.habits.slice(0, habitCount).map((h, idx) => ({
    ...h,
    archived: false,
    paused: false,
    targetDays: [0, 1, 2, 3, 4, 5, 6],
    subSteps: idx < 6 ? [
      { id: `step_${idx}_1`, text: `Step 1 for ${idx}`, completed: false },
      { id: `step_${idx}_2`, text: `Step 2 for ${idx}`, completed: false },
    ] : [],
  }));
  localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify(tasks));
  localStorage.setItem('jivanos_state_v1_habits', JSON.stringify(habits));
  localStorage.setItem('jivanos_state_v1_goals', JSON.stringify([
    { id: 'n22_goal_0', title: 'Ship v4.5', category: 'work', progress: 40, milestones: [], createdAt: N22_FROZEN_ANCHOR.toISOString() },
    { id: 'n22_goal_1', title: 'Daily Reading', category: 'personal', progress: 60, milestones: [], createdAt: N22_FROZEN_ANCHOR.toISOString() },
  ]));
  localStorage.setItem('jivanos_state_v1_bills', JSON.stringify(ds.bills.slice(0, 6)));
  localStorage.setItem('jivanos_state_v1_medications', JSON.stringify(ds.medications.slice(0, 4)));
  localStorage.setItem('jivanos_state_v1_schedule', JSON.stringify(ds.scheduleItems.slice(0, 4)));
  localStorage.setItem('jivanos_onboarding_done', 'true');
  return { tasks, habits, bills: ds.bills.slice(0, 6) };
}

function makeSampleBill(): Bill {
  return {
    id: 'bill_n26_1',
    title: 'Internet Fiber',
    amount: 799,
    currency: '₹',
    dueDate: '2026-12-30',
    category: 'internet',
    recurring: 'monthly',
    isPaid: false,
    status: 'unpaid',
    archived: false,
    autoPay: false,
    reminderDaysBefore: 3,
    reminderType: 'notification',
    paymentHistory: [],
    color: '#10b981',
  };
}

describe('HOTFIX N+26 — Baseline Measurements & Golden-Master Verification', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(N22_FROZEN_ANCHOR);
    localStorage.clear();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('measures SmoothCollapse collapsed mount forced layout reads (40 rows)', async () => {
    const spy = makeLayoutSpy();
    const gcsRuns: number[] = [];
    const gbcrRuns: number[] = [];
    const mountMsRuns: number[] = [];

    for (let run = 0; run < 5; run += 1) {
      const container = document.createElement('div');
      container.style.overflowY = 'auto';
      document.body.appendChild(container);
      const root = createRoot(container);

      spy.reset();
      const t0 = realPerf.now();
      await act(async () => {
        root.render(
          <div>
            {Array.from({ length: 40 }).map((_, i) => (
              <div key={i}>
                <button type="button">Row {i}</button>
                <SmoothCollapse isOpen={false}>
                  <div>Hidden content {i}</div>
                </SmoothCollapse>
              </div>
            ))}
          </div>
        );
      });
      mountMsRuns.push(realPerf.now() - t0);
      gcsRuns.push(spy.counts.getComputedStyle);
      gbcrRuns.push(spy.counts.getBoundingClientRect);

      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
    spy.restore();

    console.info(
      `[N26-MEASURE] SmoothCollapse x40 collapsed mount: gcs=${median(gcsRuns)}, gbcr=${median(gbcrRuns)}, ms=${median(mountMsRuns).toFixed(2)}`
    );
    expect(median(gcsRuns)).toBeGreaterThanOrEqual(0);
  });

  it('measures QuoteBanner dropdown open/close listeners, renders & layout reads', async () => {
    seedLocalStorage(6, 4);
    const layoutSpy = makeLayoutSpy();
    const listenerSpy = makeListenerSpy();
    const listenerAddedOpen: number[] = [];
    const listenerNetClose: number[] = [];
    const gcsOpen: number[] = [];
    const gbcrOpen: number[] = [];
    const openMs: number[] = [];
    let closedNodeCount = 0;
    let openNodeCount = 0;
    let renderCountOnOpen = 0;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <AppProvider>
          <Profiler
            id="quote-banner"
            onRender={() => {
              renderCountOnOpen += 1;
            }}
          >
            <QuoteBanner />
          </Profiler>
        </AppProvider>
      );
    });

    closedNodeCount = container.querySelectorAll('*').length;

    const toggleBtn = container.querySelector('button[title="Expand Quote & Open Actions Menu"]') as HTMLButtonElement | null;
    expect(toggleBtn).not.toBeNull();

    for (let i = 0; i < 5; i += 1) {
      layoutSpy.reset();
      listenerSpy.reset();
      renderCountOnOpen = 0;
      const t0 = realPerf.now();
      await act(async () => {
        toggleBtn!.click();
      });
      openMs.push(realPerf.now() - t0);
      listenerAddedOpen.push(listenerSpy.snapshot().totalAdded);
      gcsOpen.push(layoutSpy.counts.getComputedStyle);
      gbcrOpen.push(layoutSpy.counts.getBoundingClientRect);
      if (i === 0) {
        openNodeCount = container.querySelectorAll('*').length + (document.getElementById('jivanos-popover-root')?.querySelectorAll('*').length ?? 0);
      }

      // Close with Escape
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      listenerNetClose.push(listenerSpy.snapshot().net);
    }

    layoutSpy.restore();
    listenerSpy.restore();

    console.info(
      `[N26-MEASURE] QuoteBanner dropdown: closedNodes=${closedNodeCount}, openNodes=${openNodeCount}, addedOnOpen=${median(listenerAddedOpen)}, netAfterClose=${median(listenerNetClose)}, gcsOpen=${median(gcsOpen)}, gbcrOpen=${median(gbcrOpen)}, openMs=${median(openMs).toFixed(2)}, rendersOnOpen=${renderCountOnOpen}`
    );

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('measures BillCardItem & SyncProviderRow menu open/close + golden interactions', async () => {
    const bill = makeSampleBill();
    const onSelectDetail = vi.fn();
    const onDuplicate = vi.fn();
    const onToggleArchive = vi.fn();
    const onConfirmDelete = vi.fn();

    const listenerSpy = makeListenerSpy();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const Harness: React.FC = () => {
      const [openId, setOpenId] = useState<string | null>(null);
      return (
        <BillCardItem
          bill={bill}
          idx={0}
          colTotal={1}
          badgeLabel="Due Today"
          badgeTone="today"
          isMenuOpen={openId === bill.id}
          isConfirmingDelete={false}
          isDarkMode={false}
          currencySymbol="₹"
          uiMode="funky"
          onSelectDetail={onSelectDetail}
          onOpenSplitter={vi.fn()}
          onOpenEdit={vi.fn()}
          onToggleMenu={(id) => setOpenId((prev) => (prev === id ? null : id))}
          onCloseMenu={() => setOpenId(null)}
          onDuplicate={onDuplicate}
          onToggleArchive={onToggleArchive}
          onRequestConfirmDelete={vi.fn()}
          onCancelConfirmDelete={vi.fn()}
          onConfirmDelete={onConfirmDelete}
          onOpenPay={vi.fn()}
          onRevertPayment={vi.fn()}
        />
      );
    };

    setAnimationModePref('off');
    await act(async () => {
      root.render(<Harness />);
    });

    const billBtn = container.querySelector('button[title="More options"]') as HTMLButtonElement | null;
    expect(billBtn).not.toBeNull();

    // Closed state has 0 menu items
    expect(document.body.textContent).not.toContain('Full Details');

    listenerSpy.reset();
    await act(async () => {
      billBtn!.click();
    });
    expect(document.body.textContent).toContain('Full Details');
    expect(document.body.textContent).toContain('Duplicate');
    expect(document.body.textContent).toContain('Archive Bill');

    // Selecting Full Details closes menu & fires callback
    const fullDetailsBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Full Details')
    );
    expect(fullDetailsBtn).toBeDefined();
    await act(async () => {
      fullDetailsBtn!.click();
    });
    expect(onSelectDetail).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain('Full Details');
    const billNetListeners = listenerSpy.snapshot().net;
    setAnimationModePref('full');

    await act(async () => {
      root.unmount();
    });

    // SyncProviderRow menu golden test
    const onOpenSyncOptions = vi.fn();
    const syncContainer = document.createElement('div');
    document.body.appendChild(syncContainer);
    const syncRoot = createRoot(syncContainer);
    await act(async () => {
      syncRoot.render(
        <SyncProviderRow
          name="Test Provider"
          description="Test sync provider"
          logo={<span>I</span>}
          brandColor="#4f46e5"
          isConnected={true}
          status="connected"
          statusLabel="Connected"
          onConnect={vi.fn()}
          onDisconnect={vi.fn()}
          onOpenSyncOptions={onOpenSyncOptions}
        />
      );
    });
    const syncMenuBtn = syncContainer.querySelector('button[aria-haspopup="menu"]') as HTMLButtonElement | null;
    expect(syncMenuBtn).not.toBeNull();
    listenerSpy.reset();
    await act(async () => {
      syncMenuBtn!.click();
    });
    expect(document.body.querySelector('[role="menu"]')).not.toBeNull();
    const syncOpt = Array.from(document.body.querySelectorAll('[role="menuitem"]')).find((el) =>
      el.textContent?.includes('Sync rules')
    ) as HTMLElement | undefined;
    expect(syncOpt).toBeDefined();
    await act(async () => {
      syncOpt!.click();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(220);
    });
    expect(onOpenSyncOptions).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('[role="menu"][data-open="true"]')).toBeNull();
    expect(syncMenuBtn!.getAttribute('aria-expanded')).toBe('false');
    const syncNetListeners = listenerSpy.snapshot().net;

    listenerSpy.restore();
    console.info(
      `[N26-MEASURE] BillCardItem netListenersAfterClose=${billNetListeners}, SyncProviderRow netListenersAfterClose=${syncNetListeners}`
    );

    await act(async () => {
      syncRoot.unmount();
    });
    container.remove();
    syncContainer.remove();
  });

  it('measures TaskManager row expansion (renders, nodes, forced layout reads)', async () => {
    seedLocalStorage(18, 8);
    const spy = makeLayoutSpy();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    let profilerCommits = 0;
    await act(async () => {
      root.render(
        <AppProvider>
          <FocusSessionProvider>
            <Profiler
              id="task-manager"
              onRender={() => {
                profilerCommits += 1;
              }}
            >
              <TaskManager />
            </Profiler>
          </FocusSessionProvider>
        </AppProvider>
      );
    });

    const collapseNodes = container.querySelectorAll('[data-smooth-collapse="true"]');
    const rowCount = collapseNodes.length;
    const firstRow = collapseNodes[0]?.parentElement as HTMLElement | null;
    const collapsedRowNodes = firstRow ? firstRow.querySelectorAll('*').length : 0;

    // Count how many row headers mutate className or re-render via MutationObserver / click
    const targetBtn = collapseNodes[0]?.previousElementSibling?.querySelector('button[title*="subtask"], button[title*="Expand"], button[aria-expanded]') as HTMLButtonElement | null
      ?? (container.querySelector('button[title*="subtask"], button[title*="Expand"], button[title*="Collapse"], button[aria-expanded]') as HTMLButtonElement | null)
      ?? (collapseNodes[0]?.previousElementSibling as HTMLElement | null);
    let expandGcs = 0;
    let expandGbcr = 0;
    let expandMs = 0;
    let commitsOnExpand = 0;
    let mutatedRows = 0;

    if (targetBtn) {
      const rowEls = Array.from(collapseNodes).map((c) => c.parentElement).filter(Boolean) as HTMLElement[];
      const beforeClasses = rowEls.map((el) => el.className);
      spy.reset();
      profilerCommits = 0;
      const t0 = realPerf.now();
      await act(async () => {
        targetBtn.click();
      });
      expandMs = realPerf.now() - t0;
      expandGcs = spy.counts.getComputedStyle;
      expandGbcr = spy.counts.getBoundingClientRect;
      commitsOnExpand = profilerCommits;
      mutatedRows = rowEls.filter((el, idx) => el.className !== beforeClasses[idx]).length;

      // Collapse back
      await act(async () => {
        targetBtn.click();
      });
    }

    spy.restore();
    console.info(
      `[N26-MEASURE] TaskManager: rows=${rowCount}, collapsedRowNodes=${collapsedRowNodes}, commitsOnExpand=${commitsOnExpand}, mutatedRowClasses=${mutatedRows}, gcsOnExpand=${expandGcs}, gbcrOnExpand=${expandGbcr}, expandMs=${expandMs.toFixed(2)}`
    );

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('measures HabitTracker row expansion (commits & forced layout reads)', async () => {
    seedLocalStorage(8, 10);
    const spy = makeLayoutSpy();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    let profilerCommits = 0;
    await act(async () => {
      root.render(
        <AppProvider>
          <FocusSessionProvider>
            <Profiler
              id="habit-tracker"
              onRender={() => {
                profilerCommits += 1;
              }}
            >
              <HabitTracker />
            </Profiler>
          </FocusSessionProvider>
        </AppProvider>
      );
    });

    const expandBtns = Array.from(container.querySelectorAll('button')).filter((b) =>
      (b.getAttribute('title') || b.getAttribute('aria-label') || '').toLowerCase().includes('step') ||
      (b.getAttribute('title') || '').toLowerCase().includes('expand')
    );

    let expandGcs = 0;
    let expandGbcr = 0;
    let expandMs = 0;
    let commitsOnExpand = 0;

    if (expandBtns[0]) {
      spy.reset();
      profilerCommits = 0;
      const t0 = realPerf.now();
      await act(async () => {
        expandBtns[0].click();
      });
      expandMs = realPerf.now() - t0;
      expandGcs = spy.counts.getComputedStyle;
      expandGbcr = spy.counts.getBoundingClientRect;
      commitsOnExpand = profilerCommits;
    }

    spy.restore();
    console.info(
      `[N26-MEASURE] HabitTracker: expandBtnFound=${Boolean(expandBtns[0])}, commitsOnExpand=${commitsOnExpand}, gcsOnExpand=${expandGcs}, gbcrOnExpand=${expandGbcr}, expandMs=${expandMs.toFixed(2)}`
    );

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
