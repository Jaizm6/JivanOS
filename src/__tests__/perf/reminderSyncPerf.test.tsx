import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider, useAppActions, buildReminderSyncHash } from '../../context/AppContext';
import { notificationService, ScheduledSystemReminder } from '../../utils/notifications';
import { installMockIndexedDb, MockIndexedDbControls } from '../mockIndexedDb';
import { formatLocalDate } from '../../utils/date';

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
  if (!window.scrollTo) {
    window.scrollTo = function () {};
  }
}

describe('Step 2d — Reminder Sync 1000ms Debounce, Hash-Skip & Resume Coalescing', () => {
  let mockIdb: MockIndexedDbControls;
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T08:00:00'));
    installShims();
    localStorage.clear();
    mockIdb = installMockIndexedDb();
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
    localStorage.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('produces identical reminder hash only when schedule fields and date match', () => {
    const base: ScheduledSystemReminder[] = [
      {
        id: 'task_1_2026-12-17',
        entityId: '1',
        scheduledTime: '09:00',
        title: 'Task due',
        body: 'Do it',
        targetTs: 1797498000000,
        category: 'task',
      },
    ];
    const h1 = buildReminderSyncHash(base, '2026-12-17');
    const h2 = buildReminderSyncHash([{ ...base[0] }], '2026-12-17');
    const hDiffDate = buildReminderSyncHash(base, '2026-12-18');
    const hDiffTime = buildReminderSyncHash(
      [{ ...base[0], targetTs: base[0].targetTs + 60000 }],
      '2026-12-17'
    );

    expect(h1).toBe(h2);
    expect(h1).not.toBe(hDiffDate);
    expect(h1).not.toBe(hDiffTime);
  });

  it('debounces sync to 1000ms, skips duplicate schedules, and syncs immediately on visibility resume', async () => {
    const syncSpy = vi.spyOn(notificationService, 'syncScheduledReminders').mockResolvedValue(undefined);
    let actionsRef: ReturnType<typeof useAppActions> | null = null;

    const Probe: React.FC = () => {
      actionsRef = useAppActions();
      return null;
    };

    await act(async () => {
      root.render(
        <AppProvider>
          <Probe />
        </AppProvider>
      );
    });

    // Wait 500ms -> old 120ms debounce would have fired; new 1000ms debounce must NOT have fired yet
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(syncSpy).not.toHaveBeenCalled();

    // Advance past 1000ms + idle tick -> initial reminder sync fires once
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(syncSpy).toHaveBeenCalledTimes(1);

    // Add an undated task (does NOT alter upcoming scheduled reminders) -> hash matches -> skipped!
    const today = formatLocalDate(new Date());
    await act(async () => {
      actionsRef!.addTask({
        title: 'Undated Task Without Reminder',
        completed: false,
        priority: 'medium',
        dueDate: today,
        status: 'todo',
        quadrant: 'not_urgent_important',
        recurring: 'none',
        subtasks: [],
        estimatedPomodoros: 1,
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(1200);
    });
    expect(syncSpy).toHaveBeenCalledTimes(1);

    // Add a task WITH a scheduled future reminder time -> hash changes -> syncs after 1000ms!
    await act(async () => {
      actionsRef!.addTask({
        title: 'Timed Reminder Task',
        completed: false,
        priority: 'high',
        dueDate: today,
        dueTime: '14:30',
        status: 'todo',
        quadrant: 'urgent_important',
        recurring: 'none',
        subtasks: [],
        estimatedPomodoros: 1,
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(syncSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(syncSpy).toHaveBeenCalledTimes(2);
    const lastCallArg = syncSpy.mock.calls[1][0];
    expect(lastCallArg.some(r => r.title.includes('Timed Reminder Task'))).toBe(true);

    // Visibility resume still triggers coalesced sync at 400ms even if hash is unchanged
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    await act(async () => {
      vi.advanceTimersByTime(450);
    });
    expect(syncSpy).toHaveBeenCalledTimes(3);
  });
});
