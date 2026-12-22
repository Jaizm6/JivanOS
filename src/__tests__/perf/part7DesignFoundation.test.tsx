import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BottomActionBar,
  DashedDivider,
  HeroNumber,
  PriorityChip,
  ScallopBackButton,
  SoftCard,
  StitchButton,
  StitchChip,
} from '../../ui';
import {
  resetJankDetection,
  setUiModePreference,
  syncUiModeToDOM,
} from '../../ui/uiMode';
import { SidebarClockCard } from '../../components/layout/SidebarClockCard';
import { NotificationDrawer } from '../../components/notifications/NotificationDrawer';
import type {
  AlarmHistoryItem,
  AppNotification,
  Bill,
  HydrationState,
  Medication,
  TaskItem,
} from '../../types';

const mockActions = {
  clearNotificationHistory: vi.fn(),
  clearAlarmHistory: vi.fn(),
  dismissNotification: vi.fn(),
  markNotificationRead: vi.fn(),
  addWater: vi.fn(),
  setActiveTab: vi.fn(),
};

let mockState: {
  notifications: AppNotification[];
  unreadNotificationsCount: number;
  notificationHistory: AppNotification[];
  alarmHistory: AlarmHistoryItem[];
  medications: Medication[];
  tasks: TaskItem[];
  bills: Bill[];
  hydration: HydrationState;
};

vi.mock('../../context/AppContext', async () => {
  const actual = await vi.importActual<typeof import('../../context/AppContext')>(
    '../../context/AppContext'
  );
  return {
    ...actual,
    useAppSelector: (selector: (s: typeof mockState) => unknown) => selector(mockState),
    useAppActions: () => mockActions,
  };
});

vi.mock('../../components/notifications/NotificationSettingsModal', () => ({
  NotificationSettingsModal: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div data-testid="notif-settings-modal">Settings Open</div> : null,
}));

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

describe('Part 7 — Design Foundation, Home Clock & Notification Cleanup', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0, 0, 0));
    setReducedMotionMock(false);
    setHardwareSpecs(8, 8);
    localStorage.clear();
    resetJankDetection();
    document.documentElement.classList.remove('dark');
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-amoled');
    setUiModePreference('funky');
    syncUiModeToDOM();

    Object.values(mockActions).forEach(fn => fn.mockReset());

    mockState = {
      notifications: [
        {
          id: 'missed_med_1',
          title: 'Take Vitamin D',
          body: '2000 IU after lunch',
          timestamp: '2026-12-18T13:00:00.000Z',
          category: 'medication',
          source: 'medication',
          entityId: 'med_1',
          scheduledTime: '13:00',
          read: false,
          isMissed: true,
        },
        {
          id: 'unread_task_1',
          title: 'Submit tax receipt',
          body: 'Attach PDF invoice',
          timestamp: '2026-12-18T13:30:00.000Z',
          category: 'task',
          source: 'task',
          entityId: 'task_1',
          taskId: 'task_1',
          read: false,
        },
        {
          id: 'read_old_1',
          title: 'Already read alert',
          body: 'Should not show under unread',
          timestamp: '2026-12-18T10:00:00.000Z',
          category: 'system',
          read: true,
        },
      ],
      unreadNotificationsCount: 2,
      notificationHistory: [
        {
          id: 'hist_1',
          title: 'Morning Quote',
          body: 'Focus on the next right step.',
          timestamp: '2026-12-18T07:00:00.000Z',
          category: 'quote',
          read: true,
        },
        {
          id: 'hist_2',
          title: 'Task Reminder',
          body: 'Review weekly plan',
          timestamp: '2026-12-18T09:00:00.000Z',
          category: 'task',
          read: true,
        },
        {
          id: 'hist_3',
          title: 'Evening Pill',
          body: 'Magnesium 400mg',
          timestamp: '2026-12-18T12:00:00.000Z',
          category: 'medication',
          read: true,
        },
      ],
      alarmHistory: [
        {
          id: 'alm_1',
          alarmId: 'a1',
          title: 'Wake up stretch',
          subtitle: '5 min mobility',
          category: 'habit',
          status: 'completed',
          triggeredAt: '2026-12-18T06:30:00.000Z',
        },
        {
          id: 'alm_2',
          alarmId: 'a2',
          title: 'Standup meeting',
          category: 'task',
          status: 'snoozed',
          triggeredAt: '2026-12-18T09:55:00.000Z',
        },
        {
          id: 'alm_3',
          alarmId: 'a3',
          title: 'Afternoon tea',
          category: 'water',
          status: 'skipped',
          triggeredAt: '2026-12-18T11:30:00.000Z',
        },
        {
          id: 'alm_4',
          alarmId: 'a4',
          title: 'Old bill ping',
          category: 'bill',
          status: 'dismissed',
          triggeredAt: '2026-12-18T12:15:00.000Z',
        },
      ],
      medications: [
        {
          id: 'med_1',
          name: 'Vitamin D3',
          dosage: '2000 IU',
          form: 'capsule',
          color: '#f59e0b',
          schedules: [{ id: 'sch_1', time: '09:00', amount: '1 capsule' }],
          stock: 30,
          active: true,
          archived: false,
          history: {},
        } as unknown as Medication,
        {
          id: 'med_archived',
          name: 'Archived Med',
          dosage: '50mg',
          form: 'tablet',
          color: '#64748b',
          schedules: [{ id: 'sch_2', time: '20:00', amount: '1 tablet' }],
          stock: 0,
          active: false,
          archived: true,
          history: {},
        } as unknown as Medication,
      ],
      tasks: [
        {
          id: 'task_high',
          title: 'Ship release notes',
          notes: 'Verify changelog',
          priority: 'high',
          completed: false,
          archived: false,
          dueDate: '2026-12-18',
        } as unknown as TaskItem,
        {
          id: 'task_med',
          title: 'Order filters',
          priority: 'medium',
          completed: false,
          archived: false,
          dueDate: '2026-12-19',
        } as unknown as TaskItem,
        {
          id: 'task_low',
          title: 'Low priority idea',
          priority: 'low',
          completed: false,
          archived: false,
        } as unknown as TaskItem,
        {
          id: 'task_done',
          title: 'Completed high task',
          priority: 'high',
          completed: true,
          archived: false,
        } as unknown as TaskItem,
      ],
      bills: [
        {
          id: 'bill_unpaid',
          title: 'Internet Fiber',
          amount: 1199,
          dueDate: '2026-12-22',
          isPaid: false,
          archived: false,
        } as unknown as Bill,
        {
          id: 'bill_paid',
          title: 'Already Paid Bill',
          amount: 500,
          dueDate: '2026-12-10',
          isPaid: true,
          archived: false,
        } as unknown as Bill,
      ],
      hydration: {
        targetMl: 2000,
        todayLogs: [{ id: 'w1', amountMl: 750, timestamp: '2026-12-18T10:00:00.000Z' }],
      } as unknown as HydrationState,
    };

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
  });

  describe('CSS-variable tokens', () => {
    it('defines light, dark slate, and AMOLED tokens with brand accent delegation and no network fonts', () => {
      const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

      expect(css).toContain('--ui-surface:');
      expect(css).toContain('--ui-surface-2:');
      expect(css).toContain('--ui-ink:');
      expect(css).toContain('--ui-muted:');
      expect(css).toContain('--ui-brand: var(--primary-accent');
      expect(css).toContain('--ui-cream:');
      expect(css).toContain('--ui-dusty-pink:');
      expect(css).toContain('--ui-sage:');
      expect(css).toContain('--ui-butter:');
      expect(css).toContain('--ui-lavender:');
      expect(css).toContain('--ui-peach:');
      expect(css).toContain('--ui-radius-sm: 12px;');
      expect(css).toContain('--ui-radius-md: 16px;');
      expect(css).toContain('--ui-radius-lg: 24px;');
      expect(css).toContain('--ui-radius-pill: 9999px;');
      expect(css).toContain('--ui-font-display:');
      expect(css).toContain('html.dark[data-amoled="false"]');
      expect(css).toContain('html.dark[data-amoled="true"]');
      expect(css).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/);
    });
  });

  describe('UI primitives across funky/minimal modes and light/dark themes', () => {
    const combos: Array<{ mode: 'funky' | 'minimal'; theme: 'light' | 'dark' }> = [
      { mode: 'funky', theme: 'light' },
      { mode: 'funky', theme: 'dark' },
      { mode: 'minimal', theme: 'light' },
      { mode: 'minimal', theme: 'dark' },
    ];

    for (const { mode, theme } of combos) {
      it(`renders all primitives deterministically in ${mode} + ${theme}`, () => {
        act(() => {
          if (theme === 'dark') {
            document.documentElement.classList.add('dark');
            document.documentElement.setAttribute('data-theme', 'dark');
          } else {
            document.documentElement.classList.remove('dark');
            document.documentElement.setAttribute('data-theme', 'light');
          }
          setUiModePreference(mode);
          syncUiModeToDOM();

          root.render(
            <div data-snapshot-root={`${mode}-${theme}`}>
              <SoftCard tone="cream">
                <HeroNumber label="Completed" value={42} sublabel="this week" suffix="%" />
                <DashedDivider label="today" />
                <div className="flex gap-2">
                  <StitchChip active count={3}>
                    Focus
                  </StitchChip>
                  <StitchChip tone="sage">Calm</StitchChip>
                  <PriorityChip priority="high" />
                  <PriorityChip priority="medium" />
                  <PriorityChip priority="low" />
                  <PriorityChip priority="none" />
                </div>
                <ScallopBackButton onClick={() => {}} />
                <StitchButton variant="primary">Save</StitchButton>
                <StitchButton variant="secondary">Cancel</StitchButton>
              </SoftCard>
              <BottomActionBar position="static">
                <StitchButton variant="primary">Done</StitchButton>
              </BottomActionBar>
            </div>
          );
        });

        const snapshotRoot = container.querySelector(`[data-snapshot-root="${mode}-${theme}"]`)!;
        expect(snapshotRoot).toBeTruthy();

        const softCard = container.querySelector('[data-ui-primitive="soft-card"]')!;
        expect(softCard.getAttribute('data-ui-mode')).toBe(mode);
        expect(softCard.className).toContain(
          mode === 'funky' ? 'ui-soft-card--funky' : 'ui-soft-card--minimal'
        );
        expect(softCard.className).toContain(
          mode === 'funky' ? 'bg-[var(--ui-cream)]' : 'bg-[var(--ui-surface)]'
        );

        const chips = Array.from(container.querySelectorAll('[data-ui-primitive="stitch-chip"]'));
        expect(chips).toHaveLength(2);
        expect(chips[0].getAttribute('data-active')).toBe('true');
        expect(chips[0].textContent).toContain('Focus');
        expect(chips[0].textContent).toContain('3');

        const buttons = Array.from(container.querySelectorAll('[data-ui-primitive="stitch-button"]'));
        expect(buttons).toHaveLength(3);
        buttons.forEach(btn => {
          expect(btn.className).toContain('min-h-[48px]');
          expect(btn.getAttribute('data-ui-mode')).toBe(mode);
          expect(btn.className).toContain(
            mode === 'funky' ? 'ui-stitch-btn--funky' : 'ui-stitch-btn--minimal'
          );
        });

        const hero = container.querySelector('[data-ui-primitive="hero-number"]')!;
        expect(hero.textContent).toContain('Completed');
        expect(hero.textContent).toContain('42%');
        expect(hero.textContent).toContain('this week');
        expect(hero.getAttribute('data-ui-variant')).toBe('compact');
        expect(hero.innerHTML).toContain('text-[28px]');

        const divider = container.querySelector('[data-ui-primitive="dashed-divider"]')!;
        expect(divider.getAttribute('role')).toBe('separator');
        expect(divider.querySelector('hr')?.className).toContain(
          mode === 'funky' ? 'ui-dashed-divider--funky' : 'ui-dashed-divider--minimal'
        );

        const backBtn = container.querySelector('[data-ui-primitive="scallop-back-button"]')!;
        expect(backBtn.className).toContain('min-h-[48px]');
        expect(backBtn.className).toContain('min-w-[48px]');
        const scallopPaths = backBtn.querySelectorAll('svg path');
        // Funky renders scallop SVG path + chevron path; minimal renders chevron path only
        if (mode === 'funky') {
          expect(scallopPaths.length).toBeGreaterThanOrEqual(2);
        } else {
          expect(scallopPaths.length).toBe(1);
        }

        const actionBar = container.querySelector('[data-ui-primitive="bottom-action-bar"]')!;
        expect(actionBar.className).toContain('env(safe-area-inset-bottom)');
        expect(actionBar.className).toContain(
          mode === 'funky' ? 'ui-bottom-action-bar--funky' : 'ui-bottom-action-bar--minimal'
        );

        const priorityChips = Array.from(container.querySelectorAll('[data-ui-primitive="priority-chip"]'));
        expect(priorityChips.map(el => el.textContent?.trim())).toEqual([
          'High',
          'Med',
          'Low',
          'None',
        ]);
        priorityChips.forEach(el => {
          expect(el.querySelector('span[aria-hidden="true"]')?.className).toContain('rounded-full');
        });
      });
    }
  });

  describe('SidebarClockCard digital layout', () => {
    it('places bold tabular HH:MM on the left, seconds in the PM slot, and PM directly below seconds with no new colors', () => {
      vi.setSystemTime(new Date(2026, 11, 18, 14, 7, 39)); // Dec 18, 2026 02:07:39 PM

      act(() => {
        root.render(<SidebarClockCard />);
      });

      const hm = container.querySelector('[data-clock-part="hm"]')!;
      const sideStack = container.querySelector('[data-clock-part="side-stack"]')!;
      const seconds = container.querySelector('[data-clock-part="seconds"]')!;
      const ampm = container.querySelector('[data-clock-part="ampm"]')!;

      expect(hm).toBeTruthy();
      expect(hm.className).toContain('font-black');
      expect(hm.className).toContain('tabular-nums');
      expect(hm.textContent).toBe('02:07');
      expect(hm.textContent).not.toContain('39');

      // Exact DOM order: seconds first, AM/PM directly underneath inside vertical stack
      expect(sideStack.className).toContain('flex-col');
      expect(sideStack.children[0]).toBe(seconds);
      expect(sideStack.children[1]).toBe(ampm);
      expect(seconds.textContent).toBe('39');
      expect(ampm.textContent).toBe('PM');

      // Hour uses requested OnePlus dark red; minutes and side stack remain unchanged
      expect(hm.innerHTML).toContain('text-[#b3001b]');
      expect(hm.innerHTML).toContain('dark:text-[#d9142f]');
      expect(hm.innerHTML).toContain('text-[#0f172a]');
      expect(hm.innerHTML).toContain('dark:text-white');
      expect(seconds.className).toContain('text-[#16a34a]');
      expect(seconds.className).toContain('dark:text-emerald-400');
      expect(sideStack.className).toContain('bg-[#f0fdf4]');
      expect(sideStack.className).toContain('border-[#dcefe2]');

      // Verify date row remains intact
      const dateRow = container.querySelector('[aria-label="Current date"]')!;
      expect(dateRow.textContent).toContain('FRI');
      expect(dateRow.textContent).toContain('18');
      expect(dateRow.textContent).toContain('DECEMBER');
      expect(dateRow.textContent).toContain('2026');
    });
  });

  describe('NotificationDrawer cleanup & data equality', () => {
    it('renders the exact same entries across Alerts, History, and Alarms tabs with 48px actions and no junk blue dots', () => {
      const dispatched: Array<CustomEventDetail> = [];
      type CustomEventDetail = Record<string, unknown>;
      const listener = (e: Event) => {
        dispatched.push((e as CustomEvent<CustomEventDetail>).detail);
      };
      window.addEventListener('jivanos_notification_action', listener);

      const onClose = vi.fn();
      act(() => {
        root.render(<NotificationDrawer isOpen={true} onClose={onClose} />);
      });

      const dialog = container.querySelector('[role="dialog"]')!;
      expect(dialog).toBeTruthy();

      // Exact Alerts entries present
      expect(dialog.textContent).toContain('Take Vitamin D');
      expect(dialog.textContent).toContain('Submit tax receipt');
      expect(dialog.textContent).not.toContain('Already read alert');
      expect(dialog.textContent).toContain('750 / 2000 ml today');
      expect(dialog.textContent).toContain('Vitamin D3');
      expect(dialog.textContent).not.toContain('Archived Med');
      expect(dialog.textContent).toContain('Ship release notes');
      expect(dialog.textContent).toContain('Order filters');
      expect(dialog.textContent).not.toContain('Low priority idea');
      expect(dialog.textContent).not.toContain('Completed high task');
      expect(dialog.textContent).toContain('Internet Fiber');
      expect(dialog.textContent).not.toContain('Already Paid Bill');

      // No stray blue/sky dots or ping animations
      expect(dialog.innerHTML).not.toMatch(/bg-blue-|bg-sky-|animate-ping/);

      // All actionable primary buttons are 48px tall
      const primaryLabels = ['Taken', 'Skip Dose', 'Done', 'Skip', '5m', '10m', '+250 ml', 'Read all', 'Close'];
      primaryLabels.forEach(label => {
        const btn = Array.from(dialog.querySelectorAll('button')).find(
          b => b.textContent?.trim() === label
        );
        expect(btn, `Missing button "${label}"`).toBeTruthy();
        expect(btn!.className).toContain('min-h-[48px]');
      });

      // Exact notification action payload unchanged
      const takenBtn = Array.from(dialog.querySelectorAll('button')).find(
        b => b.textContent?.trim() === 'Taken'
      )!;
      act(() => {
        takenBtn.click();
      });
      expect(dispatched[0]).toEqual({
        action: 'taken',
        entityId: 'med_1',
        taskId: 'med_1',
        scheduledTime: '13:00',
        category: 'medication',
      });
      expect(mockActions.markNotificationRead).toHaveBeenCalledWith('missed_med_1');
      expect(mockActions.dismissNotification).toHaveBeenCalledWith('missed_med_1');

      // Switch to History tab via StitchChip
      const historyTab = Array.from(
        dialog.querySelectorAll<HTMLButtonElement>('[role="tablist"] button')
      ).find(b => b.textContent?.includes('History'))!;
      act(() => {
        historyTab.click();
      });
      expect(dialog.textContent).toContain('Morning Quote');
      expect(dialog.textContent).toContain('Task Reminder');
      expect(dialog.textContent).toContain('Evening Pill');

      const medsFilter = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find(
        b => b.textContent?.trim() === 'Meds'
      )!;
      act(() => {
        medsFilter.click();
      });
      expect(dialog.textContent).toContain('Evening Pill');
      expect(dialog.textContent).not.toContain('Morning Quote');

      // Switch to Alarms tab via StitchChip
      const alarmsTab = Array.from(
        dialog.querySelectorAll<HTMLButtonElement>('[role="tablist"] button')
      ).find(b => b.textContent?.includes('Alarms'))!;
      act(() => {
        alarmsTab.click();
      });
      expect(dialog.textContent).toContain('Wake up stretch');
      expect(dialog.textContent).toContain('Standup meeting');
      expect(dialog.textContent).toContain('Afternoon tea');
      expect(dialog.textContent).toContain('Old bill ping');

      const skippedFilter = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find(
        b => b.textContent?.trim().toLowerCase() === 'skipped'
      )!;
      act(() => {
        skippedFilter.click();
      });
      expect(dialog.textContent).toContain('Afternoon tea');
      expect(dialog.textContent).not.toContain('Wake up stretch');

      window.removeEventListener('jivanos_notification_action', listener);
    });

    it('renders clear empty states when history and alarm logs are empty', () => {
      mockState = {
        ...mockState,
        notificationHistory: [],
        alarmHistory: [],
      };

      act(() => {
        root.render(<NotificationDrawer isOpen={true} onClose={vi.fn()} />);
      });

      const dialog = container.querySelector('[role="dialog"]')!;
      const historyTab = Array.from(
        dialog.querySelectorAll<HTMLButtonElement>('[role="tablist"] button')
      ).find(b => b.textContent?.includes('History'))!;
      act(() => {
        historyTab.click();
      });
      expect(dialog.textContent).toContain('No Notifications Yet');

      const alarmsTab = Array.from(
        dialog.querySelectorAll<HTMLButtonElement>('[role="tablist"] button')
      ).find(b => b.textContent?.includes('Alarms'))!;
      act(() => {
        alarmsTab.click();
      });
      expect(dialog.textContent).toContain('No Alarm History');
    });
  });
});
