// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  CURATED_LEVEL_SWATCHES,
  DEFAULT_LEVEL_COLOR_IDS,
  LEVEL_COLORS_STORAGE_KEY,
  LEVEL_META,
  LEVEL_SLOTS,
  getContrastRatio,
  getLevelLabel,
  getSavedLevelColors,
  resetLevelColors,
  resolveLevelSlot,
  setSavedLevelColor,
  syncLevelColorsToDOM,
} from '../../ui/levelScale';
import { CardProgressBar } from '../../ui/CardSharedBlocks';
import { TaskListRow } from '../../components/tasks/TaskListRows';
import { TaskDetailModal } from '../../components/tasks/TaskDetailModal';
import { AppearanceSettingsSection } from '../../components/settings/AppearanceSettingsSection';
import { exportPlannerCsv, exportTasksMarkdown } from '../../utils/universalExporters';
import { getQuadrantLabel } from '../../utils/taskSorter';
import { EISENHOWER_MATRIX } from '../../utils/eisenhower';
import type { ScheduleItem, TaskItem } from '../../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../../context/AppContext', () => ({
  useApp: () => ({
    bills: [],
    goals: [],
    tags: [],
    theme: 'light',
    setTheme: vi.fn(),
    fontSize: 'medium',
    setFontSize: vi.fn(),
    fontFamily: 'system',
    setFontFamily: vi.fn(),
    accentColor: 'indigo',
    setAccentColor: vi.fn(),
    uiMode: 'minimal',
    setUiMode: vi.fn(),
    markBillPaid: vi.fn(),
    unmarkBillPaid: vi.fn(),
    updateBill: vi.fn(),
    pushNotification: vi.fn(),
    currencySymbol: '₹',
  }),
  useAppSelector: () => ({}),
  useAppActions: () => ({}),
  shallowEqual: (a: unknown, b: unknown) => a === b,
}));

vi.mock('../../context/FocusSessionContext', () => ({
  DEFAULT_FOCUS_MINUTES: 25,
  resolveHabitFocusMinutes: () => 25,
  useFocusSession: () => ({
    session: { itemType: null, itemId: null, status: 'idle', remainingSec: 0 },
    openFocus: vi.fn(),
  }),
  FocusSessionContext: React.createContext(null),
}));

const FROZEN_NOW = new Date('2026-12-29T10:00:00.000Z');
const TODAY_STR = '2026-12-29';

const SAMPLE_TASK: TaskItem = {
  id: 'n34_task_1',
  title: 'Ship priority scale',
  priority: 'high',
  status: 'todo',
  quadrant: 'urgent_important',
  dueDate: '2026-12-20', // overdue
  dueTime: '09:00',
  completed: false,
  estimatedPomodoros: 1,
  completedPomodoros: 0,
  recurring: 'daily',
  tags: ['work'],
  isStarred: false,
  notes: 'Shared card note content',
  subtasks: [
    { id: 's1', title: 'Update tokens', completed: true },
    { id: 's2', title: 'Verify contrast', completed: false },
  ],
  source: {
    v: 1,
    app: 'jivanlekh',
    kind: 'note',
    refId: 'note_1',
    title: 'Spec',
    url: 'https://example.com/spec',
  },
  order: 0,
  createdAt: '2026-12-01T00:00:00.000Z',
};

describe('HOTFIX N+34 — Level scale, contrast, shared cards & tap regions', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FROZEN_NOW);
    localStorage.clear();
    document.documentElement.className = '';
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('style');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
    localStorage.clear();
    document.documentElement.removeAttribute('style');
  });

  it('defines canonical P1..P4 labels and Eisenhower words with zero leftover "Critical" strings', () => {
    expect(LEVEL_SLOTS).toEqual(['P1', 'P2', 'P3', 'P4']);
    expect(LEVEL_SLOTS.map(s => getLevelLabel(s, 'long'))).toEqual(['High', 'Medium', 'Low', 'Very low']);
    expect(LEVEL_SLOTS.map(s => getLevelLabel(s, 'short'))).toEqual(['High', 'Med', 'Low', 'V. low']);
    expect(LEVEL_SLOTS.map(s => getLevelLabel(s, 'eisenhower'))).toEqual(['DO', 'PLAN', 'PASS', 'SKIP']);

    const taskFormSrc = fs.readFileSync(path.resolve('src/components/tasks/TaskForm.tsx'), 'utf8');
    const schedViewSrc = fs.readFileSync(path.resolve('src/components/schedule/PriorityScheduleView.tsx'), 'utf8');
    expect(taskFormSrc).not.toMatch(/\bCritical\b/);
    expect(schedViewSrc).not.toMatch(/\bCritical\b/);
  });

  it('maintains >= 4.5:1 contrast in light and dark mode with 4 distinct default colours', () => {
    const lightDots = new Set<string>();
    const darkDots = new Set<string>();

    for (const slot of LEVEL_SLOTS) {
      const meta = LEVEL_META[slot];
      lightDots.add(meta.light.dot.toUpperCase());
      darkDots.add(meta.dark.dot.toUpperCase());
      expect(getContrastRatio(meta.light.ink, meta.light.tint)).toBeGreaterThanOrEqual(4.5);
      expect(getContrastRatio(meta.dark.ink, meta.dark.tint)).toBeGreaterThanOrEqual(4.5);
    }

    expect(lightDots.size).toBe(4);
    expect(darkDots.size).toBe(4);
    expect(LEVEL_META.P1.defaultSwatchId).toBe('dark_red');
    expect(LEVEL_META.P1.light.ink.toUpperCase()).toBe('#B42318');
    expect(LEVEL_META.P2.defaultSwatchId).toBe('amber');
    expect(LEVEL_META.P3.defaultSwatchId).toBe('violet');
    expect(LEVEL_META.P4.defaultSwatchId).toBe('neutral');
  });

  it('maps legacy named priority and quadrant values cleanly and shares colors with Eisenhower', () => {
    const cases: Array<[string, string]> = [
      ['high', 'P1'],
      ['p1', 'P1'],
      ['urgent_important', 'P1'],
      ['medium', 'P2'],
      ['p2', 'P2'],
      ['not_urgent_important', 'P2'],
      ['p3', 'P3'],
      ['urgent_not_important', 'P3'],
      ['low', 'P4'],
      ['p4', 'P4'],
      ['not_urgent_not_important', 'P4'],
      ['neither', 'P4'],
    ];
    for (const [input, expected] of cases) {
      expect(resolveLevelSlot(input)).toBe(expected);
    }

    expect(getQuadrantLabel('urgent_important').badgeBg).toContain('--level-1-dot');
    expect(getQuadrantLabel('not_urgent_important').badgeBg).toContain('--level-2-dot');
    expect(getQuadrantLabel('urgent_not_important').badgeBg).toContain('--level-3-dot');
    expect(getQuadrantLabel('not_urgent_not_important').badgeBg).toContain('--level-4-dot');
    expect(getQuadrantLabel('urgent_important').textCol).toContain('--level-1-ink');
    expect(getQuadrantLabel('not_urgent_important').textCol).toContain('--level-2-ink');
    expect(getQuadrantLabel('urgent_not_important').textCol).toContain('--level-3-ink');
    expect(getQuadrantLabel('not_urgent_not_important').textCol).toContain('--level-4-ink');
    expect(EISENHOWER_MATRIX.P1.color).toBe(LEVEL_META.P1.light.dot);
    expect(EISENHOWER_MATRIX.P2.color).toBe(LEVEL_META.P2.light.dot);
    expect(EISENHOWER_MATRIX.P3.color).toBe(LEVEL_META.P3.light.dot);
    expect(EISENHOWER_MATRIX.P4.color).toBe(LEVEL_META.P4.light.dot);
    expect(EISENHOWER_MATRIX.P1.badgeClass).toContain('--level-1-');
    expect(EISENHOWER_MATRIX.P2.badgeClass).toContain('--level-2-');
    expect(EISENHOWER_MATRIX.P3.badgeClass).toContain('--level-3-');
    expect(EISENHOWER_MATRIX.P4.badgeClass).toContain('--level-4-');
  });

  it('uses shared levelScale labels in Markdown and CSV word-based exports', () => {
    const tasks: TaskItem[] = [
      { ...SAMPLE_TASK, id: 'e1', priority: 'high', quadrant: 'urgent_important' },
      { ...SAMPLE_TASK, id: 'e2', priority: 'medium', quadrant: 'not_urgent_important' },
      { ...SAMPLE_TASK, id: 'e3', priority: 'low', quadrant: 'urgent_not_important' },
      { ...SAMPLE_TASK, id: 'e4', priority: 'low', quadrant: 'not_urgent_not_important' },
    ];
    const md = exportTasksMarkdown(tasks);
    expect(md).toContain('High');
    expect(md).toContain('Medium');
    expect(md).toContain('Low');
    expect(md).toContain('Very low');

    const schedItems: ScheduleItem[] = [
      { id: 's1', title: 'S1', date: TODAY_STR, startTime: '09:00', endTime: '10:00', category: 'work', priority: 'P1', completed: false, createdAt: '' },
      { id: 's2', title: 'S2', date: TODAY_STR, startTime: '10:00', endTime: '11:00', category: 'work', priority: 'P2', completed: false, createdAt: '' },
      { id: 's3', title: 'S3', date: TODAY_STR, startTime: '11:00', endTime: '12:00', category: 'work', priority: 'P3', completed: false, createdAt: '' },
      { id: 's4', title: 'S4', date: TODAY_STR, startTime: '12:00', endTime: '13:00', category: 'work', priority: 'P4', completed: false, createdAt: '' },
    ];
    const csv = exportPlannerCsv(schedItems);
    expect(csv).toContain('High');
    expect(csv).toContain('Medium');
    expect(csv).toContain('Low');
    expect(csv).toContain('Very low');
  });

  it('keeps tap regions intact on TaskListRow (title opens popup once; LevelChip, OverdueMark, progress bar, date, chevron, empty space toggle dropdown)', () => {
    const onRowClick = vi.fn();
    const onOpenEditTask = vi.fn();
    const onToggleExpand = vi.fn();
    const onToggleTaskWithAnim = vi.fn();
    const noop = vi.fn();

    act(() => {
      root.render(
        <TaskListRow
          task={SAMPLE_TASK}
          todayStr={TODAY_STR}
          groupRadiusClass="rounded-2xl"
          isExpanded={false}
          inlineSubtaskDraft=""
          isCompleting={false}
          isFading={false}
          isAnimating={false}
          isCelebrating={false}
          celebrationKey={0}
          isBulkSelectMode={false}
          isBulkSelected={false}
          isDraggingThis={false}
          dropPositionOnThis={null}
          isRecentlyCreated={false}
          isTaskRunningInPiP={false}
          isThisTaskFocused={false}
          isPomRunning={false}
          focusTimeRemaining={0}
          isArchived={false}
          activeTagFilterLower=""
          goals={[]}
          tags={[]}
          onRowPointerDown={noop}
          onRowContextMenu={noop}
          onRowClick={onRowClick}
          onToggleBulkId={noop}
          onToggleExpand={onToggleExpand}
          onToggleTaskWithAnim={onToggleTaskWithAnim}
          onToggleSubtask={noop}
          onInlineSubtaskChange={noop}
          onAddInlineSubtask={noop}
          onCycleEisenhower={noop}
          onTagFilterClick={noop}
          onUpdateTaskGoal={noop}
          onToggleArchiveTask={noop}
          onOpenEditTask={onOpenEditTask}
          onFocusAction={noop}
        />
      );
    });

    const row = container.querySelector('[data-task-id="n34_task_1"]') as HTMLElement;
    const titleEl = row.querySelector('h4') as HTMLElement;
    const levelChip = row.querySelector('[data-ui-primitive="level-chip"]') as HTMLElement;
    const overdueMark = row.querySelector('[data-ui-primitive="overdue-mark"]') as HTMLElement;
    const progressBar = row.querySelector('[data-ui-primitive="card-progress-bar"]') as HTMLElement;
    const chevron = row.querySelector('button[aria-expanded]') as HTMLButtonElement;
    const checkbox = row.querySelector('button[aria-label="Mark task complete"]') as HTMLButtonElement;

    expect(levelChip.className).toContain('pointer-events-none');
    expect(overdueMark.className).toContain('pointer-events-none');
    expect(progressBar.className).toContain('pointer-events-none');
    expect(progressBar.className).toContain('progress-track-sm');

    // Title opens popup ONCE, never toggles dropdown
    act(() => titleEl.click());
    expect(onRowClick).toHaveBeenCalledTimes(1);
    expect(onToggleExpand).toHaveBeenCalledTimes(0);

    // Non-interactive elements bubble to toggle dropdown, never open popup
    act(() => {
      levelChip.click();
      overdueMark.click();
      progressBar.click();
      row.click();
    });
    expect(onToggleExpand).toHaveBeenCalledTimes(4);
    expect(onRowClick).toHaveBeenCalledTimes(1);

    // Chevron toggles dropdown, never opens popup
    act(() => chevron.click());
    expect(onToggleExpand).toHaveBeenCalledTimes(5);
    expect(onRowClick).toHaveBeenCalledTimes(1);

    // Checkbox completes task, triggers neither popup nor dropdown
    act(() => checkbox.click());
    expect(onToggleTaskWithAnim).toHaveBeenCalledTimes(1);
    expect(onToggleExpand).toHaveBeenCalledTimes(5);
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });

  it('renders TaskDetailModal popup with shared CardExpandedContent order and plain non-tappable title', () => {
    const onClose = vi.fn();
    const onEdit = vi.fn();

    act(() => {
      root.render(
        <TaskDetailModal
          task={SAMPLE_TASK}
          isOpen={true}
          onClose={onClose}
          onEdit={onEdit}
          onUpdateTask={vi.fn()}
          onDelete={vi.fn()}
          onToggleComplete={vi.fn()}
          onStartPomodoro={vi.fn()}
        />
      );
    });

    const popup = document.body.querySelector('[data-testid="task-hero-popup"]') as HTMLElement;
    expect(popup).toBeTruthy();

    const sections = Array.from(popup.querySelectorAll('[data-expanded-section]'))
      .map(el => el.getAttribute('data-expanded-section'))
      .filter(s => s && s !== 'root');
    expect(sections).toEqual(['checklist', 'notes', 'chips', 'actions']);

    const title = popup.querySelector('[data-testid="hero-popup-title"]') as HTMLElement;
    expect(title.tagName).toBe('H3');
    expect(title.onclick).toBeNull();
    act(() => title.click());
    expect(onEdit).not.toHaveBeenCalled();

    const bar = popup.querySelector('[data-ui-primitive="card-progress-bar"]') as HTMLElement;
    expect(bar.className).toContain('progress-track-md');
  });

  it('renders fixed-size CardProgressBar token classes and supports Level colours Reset in Appearance settings', () => {
    act(() => {
      root.render(
        <div>
          <CardProgressBar pct={50} size="sm" />
          <CardProgressBar pct={75} size="md" />
        </div>
      );
    });
    const bars = Array.from(container.querySelectorAll('[data-ui-primitive="card-progress-bar"]'));
    expect(bars[0].className).toContain('progress-track-sm');
    expect(bars[1].className).toContain('progress-track-md');

    const indexCss = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
    expect(indexCss).toContain('--progress-w-sm: 24px');
    expect(indexCss).toContain('--progress-w-md: 48px');

    setSavedLevelColor('P1', 'blue');
    expect(getSavedLevelColors().P1).toBe('blue');
    expect(localStorage.getItem(LEVEL_COLORS_STORAGE_KEY)).toContain('"blue"');
    syncLevelColorsToDOM(false);
    expect(document.documentElement.style.getPropertyValue('--level-1-dot')).toBe('#2563EB');

    act(() => {
      root.render(<AppearanceSettingsSection />);
    });

    const card = container.querySelector('[data-testid="level-colors-card"]') as HTMLElement;
    expect(card).toBeTruthy();
    expect(container.querySelector('[data-testid="level-swatch-P1"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="level-swatch-P2"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="level-swatch-P3"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="level-swatch-P4"]')).toBeTruthy();

    const resetBtn = container.querySelector('[data-testid="level-colors-reset"]') as HTMLButtonElement;
    expect(resetBtn).toBeTruthy();
    act(() => resetBtn.click());
    expect(getSavedLevelColors()).toEqual(DEFAULT_LEVEL_COLOR_IDS);
    expect(document.documentElement.style.getPropertyValue('--level-1-dot')).toBe('#B42318');
    resetLevelColors();
    expect(CURATED_LEVEL_SWATCHES.length).toBeGreaterThanOrEqual(4);
  });
});
