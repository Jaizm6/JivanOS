import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildIdempotencyKey,
  createTaskFromExternal,
  duplicateTaskKeepingSource,
  encodeExternalCreatePayload,
  MAX_CHECKLIST_ITEMS,
  MAX_EXTERNAL_CREATE_URL_LENGTH,
  openExternalSourceUrl,
  parseExternalCreateUrl,
  resolveTaskOrEventFromDue,
  unlink,
  updateFromExternal,
  validateExternalIntakePayload,
  validateExternalSource,
  type ExternalIntakeContext,
  type ExternalIntakePayloadV1,
} from '../utils/externalIntake';
import { SourceLinkChip } from '../components/common/SourceLinkChip';
import {
  ExternalCreateConfirmSheet,
  ExternalReturnBanner,
} from '../components/tasks/ExternalCreateConfirmSheet';
import { ExternalIntakeHost } from '../components/tasks/ExternalIntakeHost';
import { ScheduleEventListRow, TaskListRow } from '../components/tasks/TaskListRows';
import { AppProvider, useAppActions, useAppSelector } from '../context/AppContext';
import { matchesTaskSearch } from '../utils/taskSearch';
import type { ExternalSourceV1, ScheduleItem, TaskItem } from '../types';

// Note: Item 5 (live status feedback event emission back to JivanLekh) is intentionally
// skipped for Transport (C) URL handoff per HOTFIX N+18 spec and documented in docs/INTEGRATIONS.md.

const FIXED_NOW = new Date(2026, 4, 15, 9, 0, 0, 0);

const BASE_SOURCE: ExternalSourceV1 = {
  v: 1,
  app: 'jivanlekh',
  kind: 'note',
  refId: 'note-123',
  subRefId: 'block-4',
  title: 'Sprint planning notes',
  url: 'https://jivanlekh.app/notes/note-123#block-4',
};

const BASE_PAYLOAD: ExternalIntakePayloadV1 = {
  v: 1,
  idempotencyKey: buildIdempotencyKey(BASE_SOURCE),
  title: 'Share sprint agenda',
  notes: 'Include velocity chart',
  due: { date: '2026-05-16', time: '10:30' },
  priority: 'P1',
  checklist: ['Export metrics', 'Send draft to leads'],
  source: BASE_SOURCE,
};

function makeMemoryCtx() {
  let tasks: TaskItem[] = [];
  let scheduleItems: ScheduleItem[] = [];
  let taskSeq = 1;
  let schedSeq = 1;

  const ctx: ExternalIntakeContext = {
    get tasks() {
      return tasks;
    },
    get scheduleItems() {
      return scheduleItems;
    },
    addTask(input) {
      const created: TaskItem = {
        ...input,
        id: `t_${taskSeq++}`,
        createdAt: FIXED_NOW.toISOString(),
        completedPomodoros: 0,
      };
      tasks = [created, ...tasks];
      return created;
    },
    updateTask(updated) {
      tasks = tasks.map((t) => (t.id === updated.id ? updated : t));
    },
    addScheduleItem(input) {
      const created: ScheduleItem = {
        ...input,
        id: `s_${schedSeq++}`,
        createdAt: FIXED_NOW.toISOString(),
      };
      scheduleItems = [created, ...scheduleItems];
      return created;
    },
    updateScheduleItem(updated) {
      scheduleItems = scheduleItems.map((s) => (s.id === updated.id ? updated : s));
    },
    now: () => FIXED_NOW,
  };

  return ctx;
}

describe('HOTFIX N+18 external intake contract', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('payload & source validation', () => {
    it('accepts a valid v1 payload', () => {
      const res = validateExternalIntakePayload(BASE_PAYLOAD);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.source.app).toBe('jivanlekh');
        expect(res.value.checklist).toEqual(['Export metrics', 'Send draft to leads']);
      }
    });

    it('rejects bad versions, missing/long titles, and unsafe HTML/scripts/control chars', () => {
      expect(validateExternalIntakePayload({ ...BASE_PAYLOAD, v: 2 })).toMatchObject({
        ok: false,
        error: { code: 'UNSUPPORTED_VERSION' },
      });
      expect(
        validateExternalIntakePayload({
          ...BASE_PAYLOAD,
          source: { ...BASE_SOURCE, v: 99 },
        })
      ).toMatchObject({ ok: false, error: { code: 'UNSUPPORTED_VERSION' } });
      expect(validateExternalIntakePayload({ ...BASE_PAYLOAD, title: '   ' })).toMatchObject({
        ok: false,
        error: { code: 'MISSING_TITLE' },
      });
      expect(
        validateExternalIntakePayload({ ...BASE_PAYLOAD, title: 'a'.repeat(201) })
      ).toMatchObject({ ok: false, error: { code: 'INVALID_PAYLOAD' } });
      expect(
        validateExternalIntakePayload({ ...BASE_PAYLOAD, title: '<script>alert(1)</script>' })
      ).toMatchObject({ ok: false, error: { code: 'UNSAFE_CONTENT' } });
      expect(
        validateExternalIntakePayload({ ...BASE_PAYLOAD, notes: 'Click <img onerror=alert(1)>' })
      ).toMatchObject({ ok: false, error: { code: 'UNSAFE_CONTENT' } });
      expect(
        validateExternalIntakePayload({ ...BASE_PAYLOAD, title: 'Bad\u0000Title' })
      ).toMatchObject({ ok: false, error: { code: 'UNSAFE_CONTENT' } });
      expect(
        validateExternalIntakePayload({
          ...BASE_PAYLOAD,
          source: { ...BASE_SOURCE, title: '<svg onload=alert(1)>' },
        })
      ).toMatchObject({ ok: false, error: { code: 'UNSAFE_CONTENT' } });
      expect(
        validateExternalIntakePayload({
          ...BASE_PAYLOAD,
          checklist: ['ok', 'javascript:alert(1)'],
        })
      ).toMatchObject({ ok: false, error: { code: 'UNSAFE_CONTENT' } });
    });

    it('rejects bad source fields and unsafe URLs', () => {
      for (const badUrl of [
        'javascript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'vbscript:msgbox(1)',
        'file:///etc/passwd',
        'https://user:pass@jivanlekh.app/note',
        'not-a-url',
      ]) {
        expect(validateExternalSource({ ...BASE_SOURCE, url: badUrl })).toMatchObject({
          ok: false,
          error: { code: 'INVALID_URL' },
        });
      }
      expect(validateExternalSource({ ...BASE_SOURCE, app: 'bad app!' })).toMatchObject({
        ok: false,
        error: { code: 'INVALID_SOURCE' },
      });
      expect(validateExternalSource({ ...BASE_SOURCE, kind: '' })).toMatchObject({
        ok: false,
        error: { code: 'INVALID_SOURCE' },
      });
      expect(validateExternalSource({ ...BASE_SOURCE, refId: '' })).toMatchObject({
        ok: false,
        error: { code: 'INVALID_SOURCE' },
      });
      expect(validateExternalSource({ ...BASE_SOURCE, subRefId: 'bad id with spaces' })).toMatchObject({
        ok: false,
        error: { code: 'INVALID_SOURCE' },
      });
      expect(validateExternalSource({ ...BASE_SOURCE, title: '  ' })).toMatchObject({
        ok: false,
        error: { code: 'INVALID_SOURCE' },
      });
    });

    it('rejects invalid idempotencyKey, due, priority, quadrant, reminders, and checklist', () => {
      expect(validateExternalIntakePayload({ ...BASE_PAYLOAD, idempotencyKey: '' })).toMatchObject({
        ok: false,
        error: { code: 'INVALID_IDEMPOTENCY_KEY' },
      });
      expect(
        validateExternalIntakePayload({ ...BASE_PAYLOAD, due: { date: '2026-02-30' } })
      ).toMatchObject({ ok: false, error: { code: 'INVALID_DUE' } });
      expect(
        validateExternalIntakePayload({ ...BASE_PAYLOAD, due: { date: '2026-05-16', time: '25:00' } })
      ).toMatchObject({ ok: false, error: { code: 'INVALID_DUE' } });
      expect(
        validateExternalIntakePayload({ ...BASE_PAYLOAD, due: { date: '2026-05-16', end: '12:00' } })
      ).toMatchObject({ ok: false, error: { code: 'INVALID_DUE' } });
      expect(
        validateExternalIntakePayload({
          ...BASE_PAYLOAD,
          due: { date: '2026-05-16', start: '14:00', end: '13:00' },
        })
      ).toMatchObject({ ok: false, error: { code: 'INVALID_DUE' } });
      expect(
        validateExternalIntakePayload({ ...BASE_PAYLOAD, priority: 'URGENT' as 'high' })
      ).toMatchObject({ ok: false, error: { code: 'INVALID_PAYLOAD' } });
      expect(
        validateExternalIntakePayload({ ...BASE_PAYLOAD, quadrant: 'invalid' as 'neither' })
      ).toMatchObject({ ok: false, error: { code: 'INVALID_PAYLOAD' } });
      expect(
        validateExternalIntakePayload({
          ...BASE_PAYLOAD,
          reminders: { type: 'sms' as 'none' },
        })
      ).toMatchObject({ ok: false, error: { code: 'INVALID_PAYLOAD' } });
      expect(
        validateExternalIntakePayload({
          ...BASE_PAYLOAD,
          checklist: Array.from({ length: MAX_CHECKLIST_ITEMS + 1 }, (_, i) => `Item ${i}`),
        })
      ).toMatchObject({ ok: false, error: { code: 'INVALID_CHECKLIST' } });
      expect(
        validateExternalIntakePayload({
          ...BASE_PAYLOAD,
          checklist: [123 as unknown as string],
        })
      ).toMatchObject({ ok: false, error: { code: 'INVALID_CHECKLIST' } });
      expect(
        validateExternalIntakePayload({
          ...BASE_PAYLOAD,
          checklist: ['x'.repeat(301)],
        })
      ).toMatchObject({ ok: false, error: { code: 'INVALID_CHECKLIST' } });
    });
  });

  describe('task vs event rule, idempotency, update, unlink, checklist', () => {
    it('applies exact task vs event rule from due', () => {
      expect(resolveTaskOrEventFromDue({ date: '2026-05-16' }, '2026-05-15')).toEqual({
        entityType: 'task',
        dueDate: '2026-05-16',
        dueTime: undefined,
        isAllDay: true,
      });
      expect(resolveTaskOrEventFromDue({ date: '2026-05-16', time: '09:30' }, '2026-05-15')).toEqual({
        entityType: 'task',
        dueDate: '2026-05-16',
        dueTime: '09:30',
        isAllDay: false,
      });
      expect(
        resolveTaskOrEventFromDue(
          { date: '2026-05-16', start: '09:00', end: '10:30' },
          '2026-05-15'
        )
      ).toEqual({
        entityType: 'event',
        date: '2026-05-16',
        startTime: '09:00',
        endTime: '10:30',
        isAllDay: false,
      });
    });

    it('creates once and idempotently updates task while preserving id, createdAt, and completed subtasks', () => {
      const ctx = makeMemoryCtx();
      const first = createTaskFromExternal(BASE_PAYLOAD, ctx);
      expect(first).toMatchObject({ ok: true, entityType: 'task', action: 'created' });
      expect(ctx.tasks).toHaveLength(1);
      const original = ctx.tasks[0];
      expect(original.subtasks).toHaveLength(2);
      expect(original.priority).toBe('high');
      expect(original.quadrant).toBe('urgent_important');

      // Mark first subtask completed
      ctx.updateTask({
        ...original,
        subtasks: original.subtasks.map((s, i) => (i === 0 ? { ...s, completed: true } : s)),
      });

      const second = createTaskFromExternal(
        {
          ...BASE_PAYLOAD,
          title: 'Share final sprint agenda',
          due: { date: '2026-05-18', time: '11:00' },
          checklist: ['Export metrics', 'Send draft to leads', 'Book room'],
        },
        ctx
      );
      expect(second).toMatchObject({
        ok: true,
        taskId: original.id,
        entityType: 'task',
        action: 'updated',
      });
      expect(ctx.tasks).toHaveLength(1);
      const updated = ctx.tasks[0];
      expect(updated.id).toBe(original.id);
      expect(updated.createdAt).toBe(original.createdAt);
      expect(updated.title).toBe('Share final sprint agenda');
      expect(updated.dueDate).toBe('2026-05-18');
      expect(updated.dueTime).toBe('11:00');
      expect(updated.subtasks.map((s) => [s.title, s.completed])).toEqual([
        ['Export metrics', true],
        ['Send draft to leads', false],
        ['Book room', false],
      ]);
    });

    it('creates and idempotently updates schedule events with checklist in notes', () => {
      const ctx = makeMemoryCtx();
      const eventPayload: ExternalIntakePayloadV1 = {
        ...BASE_PAYLOAD,
        idempotencyKey: 'jivanlekh:meeting-1',
        due: { date: '2026-05-20', start: '14:00', end: '15:00' },
        checklist: ['Prepare slides', 'Share link'],
      };
      const first = createTaskFromExternal(eventPayload, ctx);
      expect(first).toMatchObject({ ok: true, entityType: 'event', action: 'created' });
      expect(ctx.scheduleItems).toHaveLength(1);
      expect(ctx.tasks).toHaveLength(0);
      expect(ctx.scheduleItems[0].notes).toContain('☐ Prepare slides');
      expect(ctx.scheduleItems[0].notes).toContain('☐ Share link');

      const second = createTaskFromExternal(
        { ...eventPayload, title: 'Updated meeting', due: { date: '2026-05-20', start: '15:00', end: '16:00' } },
        ctx
      );
      expect(second).toMatchObject({
        ok: true,
        taskId: ctx.scheduleItems[0].id,
        entityType: 'event',
        action: 'updated',
      });
      expect(ctx.scheduleItems).toHaveLength(1);
      expect(ctx.scheduleItems[0].title).toBe('Updated meeting');
      expect(ctx.scheduleItems[0].startTime).toBe('15:00');
      expect(ctx.scheduleItems[0].endTime).toBe('16:00');
    });

    it('supports updateFromExternal (NOT_FOUND on unknown key) and unlink without deleting item', () => {
      const ctx = makeMemoryCtx();
      expect(updateFromExternal(BASE_PAYLOAD, ctx)).toMatchObject({
        ok: false,
        error: { code: 'NOT_FOUND' },
      });

      createTaskFromExternal(BASE_PAYLOAD, ctx);
      const updated = updateFromExternal({ ...BASE_PAYLOAD, title: 'Revised title' }, ctx);
      expect(updated).toMatchObject({ ok: true, action: 'updated' });
      expect(ctx.tasks[0].title).toBe('Revised title');

      const unlinked = unlink(BASE_PAYLOAD.idempotencyKey, ctx);
      expect(unlinked).toMatchObject({ ok: true, unlinked: true, entityType: 'task' });
      expect(ctx.tasks).toHaveLength(1);
      expect(ctx.tasks[0].source).toBeUndefined();
      expect(ctx.tasks[0].idempotencyKey).toBeUndefined();

      expect(unlink('missing:key', ctx)).toEqual({ ok: true, unlinked: false });
    });

    it('duplicates a task keeping source while clearing idempotencyKey', () => {
      const ctx = makeMemoryCtx();
      createTaskFromExternal(BASE_PAYLOAD, ctx);
      const dupInput = duplicateTaskKeepingSource(ctx.tasks[0]);
      expect(dupInput.source).toEqual(BASE_SOURCE);
      expect(dupInput.idempotencyKey).toBeUndefined();
      expect(dupInput.completed).toBe(false);
    });
  });

  describe('URL handoff parsing & safe opener', () => {
    it('round-trips UTF-8/emoji payload and allow-listed returnUrl', () => {
      const payload: ExternalIntakePayloadV1 = {
        ...BASE_PAYLOAD,
        title: 'Review हिंदी notes 📝',
        source: { ...BASE_SOURCE, title: 'Daily log ✨' },
      };
      const encoded = encodeExternalCreatePayload(payload);
      const search = `?create=${encodeURIComponent(encoded)}&returnUrl=${encodeURIComponent('https://jivanlekh.app/notes/note-123')}`;
      const res = parseExternalCreateUrl(search);
      expect(res).not.toBeNull();
      expect(res!.ok).toBe(true);
      if (res!.ok) {
        expect(res!.value.payload.title).toBe('Review हिंदी notes 📝');
        expect(res!.value.returnUrl).toBe('https://jivanlekh.app/notes/note-123');
      }
    });

    it('allows custom jivanlekh:// returnUrl and rejects non-allow-listed origins', () => {
      const encoded = encodeExternalCreatePayload(BASE_PAYLOAD);
      const customOk = parseExternalCreateUrl(
        `?create=${encoded}&returnUrl=${encodeURIComponent('jivanlekh://note/123')}`
      );
      expect(customOk).toMatchObject({ ok: true, value: { returnUrl: 'jivanlekh://note/123' } });

      const evil = parseExternalCreateUrl(
        `?create=${encoded}&returnUrl=${encodeURIComponent('https://evil.example/steal')}`
      );
      expect(evil).toMatchObject({ ok: false, error: { code: 'INVALID_RETURN_URL' } });
    });

    it('rejects oversize URL, malformed base64, invalid JSON, and hostile payloads', () => {
      const big = `?create=${'A'.repeat(MAX_EXTERNAL_CREATE_URL_LENGTH + 10)}`;
      expect(parseExternalCreateUrl(big)).toMatchObject({
        ok: false,
        error: { code: 'URL_TOO_LONG' },
      });
      expect(parseExternalCreateUrl('?create=!!!notbase64!!!')).toMatchObject({
        ok: false,
        error: { code: 'MALFORMED_ENCODING' },
      });
      const notJson = btoa('{broken').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      expect(parseExternalCreateUrl(`?create=${notJson}`)).toMatchObject({
        ok: false,
        error: { code: 'MALFORMED_ENCODING' },
      });
      const hostile = encodeExternalCreatePayload({
        ...BASE_PAYLOAD,
        title: '<script>evil()</script>',
      });
      expect(parseExternalCreateUrl(`?create=${hostile}`)).toMatchObject({
        ok: false,
        error: { code: 'UNSAFE_CONTENT' },
      });
    });

    it('openExternalSourceUrl invokes opener safely and fails gracefully on error/unsafe URL', () => {
      const opener = vi.fn();
      expect(openExternalSourceUrl(BASE_SOURCE, { opener })).toEqual({ ok: true });
      expect(opener).toHaveBeenCalledWith(BASE_SOURCE.url);

      const throwing = vi.fn(() => {
        throw new Error('blocked');
      });
      expect(openExternalSourceUrl(BASE_SOURCE, { opener: throwing })).toEqual({
        ok: false,
        message: "Can't open JivanLekh",
      });
      expect(
        openExternalSourceUrl({ app: 'jivanlekh', url: 'javascript:alert(1)' }, { opener })
      ).toEqual({
        ok: false,
        message: "Can't open JivanLekh",
      });
    });
  });

  describe('UI, search, and AppProvider integration', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
      localStorage.clear();
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
    });

    afterEach(() => {
      act(() => {
        root.unmount();
      });
      container.remove();
    });

    it('renders SourceLinkChip, stops propagation, and notifies on open failure', () => {
      const parentClick = vi.fn();
      const onOpenUrl = vi.fn(() => {
        throw new Error('cannot open');
      });
      const onNotify = vi.fn();

      act(() => {
        root.render(
          <div onClick={parentClick}>
            <SourceLinkChip
              source={BASE_SOURCE}
              onOpenUrl={onOpenUrl}
              onNotify={onNotify}
              showExternalIcon
            />
          </div>
        );
      });

      const chip = container.querySelector('[data-testid="source-link-chip"]') as HTMLButtonElement;
      expect(chip).not.toBeNull();
      expect(chip.textContent).toContain('From note: Sprint planning notes');

      act(() => {
        chip.click();
      });
      expect(parentClick).not.toHaveBeenCalled();
      expect(onOpenUrl).toHaveBeenCalledWith(BASE_SOURCE.url);
      expect(onNotify).toHaveBeenCalledWith("Can't open JivanLekh", 'error');
    });

    it('renders SourceLinkChip on collapsed & expanded TaskListRow and ScheduleEventListRow', () => {
      const task: TaskItem = {
        id: 'linked-task-1',
        title: 'Linked task',
        priority: 'high',
        status: 'todo',
        quadrant: 'urgent_important',
        dueDate: '2026-05-15',
        dueTime: '14:00',
        completed: false,
        subtasks: [],
        estimatedPomodoros: 1,
        completedPomodoros: 0,
        recurring: 'none',
        createdAt: FIXED_NOW.toISOString(),
        source: BASE_SOURCE,
      };
      const noop = vi.fn();

      for (const expanded of [false, true]) {
        act(() => {
          root.render(
            <TaskListRow
              task={task}
              todayStr="2026-05-15"
              groupRadiusClass="rounded-2xl"
              isExpanded={expanded}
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
              onRowClick={noop}
              onRowPointerDown={noop}
              onToggleBulkId={noop}
              onToggleTaskWithAnim={noop}
              onToggleExpand={noop}
              onToggleArchiveTask={noop}
              onToggleSubtask={noop}
              onInlineSubtaskChange={noop}
              onAddInlineSubtask={noop}
              onCycleEisenhower={noop}
              onTagFilterClick={noop}
              onUpdateTaskGoal={noop}
              onOpenEditTask={noop}
              onFocusAction={noop}
            />
          );
        });
        expect(container.querySelector('[data-testid="source-link-chip"]')).not.toBeNull();
      }

      const sched: ScheduleItem = {
        id: 'linked-ev-1',
        title: 'Linked event',
        date: '2026-05-15',
        startTime: '10:00',
        endTime: '11:00',
        category: 'personal',
        priority: 'medium',
        completed: false,
        createdAt: FIXED_NOW.toISOString(),
        source: BASE_SOURCE,
      };

      for (const expanded of [false, true]) {
        act(() => {
          root.render(
            <ScheduleEventListRow
              sched={sched}
              todayStr="2026-05-15"
              groupRadiusClass="rounded-2xl"
              isExpanded={expanded}
              isCompletingSched={false}
              isFadingSched={false}
              isAnimating={false}
              isCelebrating={false}
              celebrationKey={0}
              onOpenEditEvent={noop}
              onToggleScheduleWithAnim={noop}
              onToggleExpand={noop}
              onDeleteScheduleItem={noop}
            />
          );
        });
        expect(container.querySelector('[data-testid="source-link-chip"]')).not.toBeNull();
      }

      expect(matchesTaskSearch(task, 'sprint planning')).toBe(true);
    });

    it('renders ExternalCreateConfirmSheet and ExternalReturnBanner', () => {
      const onConfirm = vi.fn();
      const onCancel = vi.fn();
      act(() => {
        root.render(
          <ExternalCreateConfirmSheet
            payload={BASE_PAYLOAD}
            onConfirm={onConfirm}
            onCancel={onCancel}
          />
        );
      });
      expect(container.textContent).toContain('Add task from JivanLekh?');
      act(() => {
        (container.querySelector('[data-testid="external-create-confirm"]') as HTMLButtonElement).click();
      });
      expect(onConfirm).toHaveBeenCalledTimes(1);

      act(() => {
        root.render(
          <ExternalCreateConfirmSheet
            payload={{ ...BASE_PAYLOAD, due: { date: '2026-05-16', start: '10:00', end: '11:00' } }}
            onConfirm={onConfirm}
            onCancel={onCancel}
          />
        );
      });
      expect(container.textContent).toContain('Add event from JivanLekh?');

      const onDismiss = vi.fn();
      act(() => {
        root.render(
          <ExternalReturnBanner
            appName="JivanLekh"
            returnUrl="https://jivanlekh.app/notes/note-123"
            message="Added from JivanLekh"
            onDismiss={onDismiss}
          />
        );
      });
      const anchor = container.querySelector('a[href="https://jivanlekh.app/notes/note-123"]');
      expect(anchor?.textContent).toContain('Back to JivanLekh');
    });

    it('preserves source across AppProvider create, edit, recurring advance, archive/restore, JSON round-trip, and reminders', () => {
      let ctxRef: {
        tasks: TaskItem[];
        scheduleItems: ScheduleItem[];
        addTask: ReturnType<typeof useAppActions>['addTask'];
        updateTask: ReturnType<typeof useAppActions>['updateTask'];
        toggleTask: ReturnType<typeof useAppActions>['toggleTask'];
        addScheduleItem: ReturnType<typeof useAppActions>['addScheduleItem'];
        updateScheduleItem: ReturnType<typeof useAppActions>['updateScheduleItem'];
      } | null = null;

      const Harness = () => {
        const tasks = useAppSelector((s) => s.tasks);
        const scheduleItems = useAppSelector((s) => s.scheduleItems);
        const { addTask, updateTask, toggleTask, addScheduleItem, updateScheduleItem } =
          useAppActions();
        ctxRef = {
          tasks,
          scheduleItems,
          addTask,
          updateTask,
          toggleTask,
          addScheduleItem,
          updateScheduleItem,
        };
        return null;
      };

      act(() => {
        root.render(
          <AppProvider>
            <Harness />
          </AppProvider>
        );
      });

      let result!: ReturnType<typeof createTaskFromExternal>;
      act(() => {
        result = createTaskFromExternal(BASE_PAYLOAD, ctxRef!);
      });
      expect(result.ok).toBe(true);
      const created = ctxRef!.tasks[0];
      expect(created.source).toEqual(BASE_SOURCE);
      expect(created.idempotencyKey).toBe(BASE_PAYLOAD.idempotencyKey);
      // Existing reminder logic automatically sets notification for timed tasks
      expect(created.reminderType).toBe('notification');

      // Edit + recurring advance preserves source
      act(() => {
        ctxRef!.updateTask({ ...created, title: 'Edited linked task', recurring: 'weekly' });
      });
      act(() => {
        ctxRef!.toggleTask(created.id, { skipUndoSnackbar: true, skipSound: true });
      });
      const advanced = ctxRef!.tasks.find((t) => t.id === created.id)!;
      expect(advanced.source).toEqual(BASE_SOURCE);
      expect(advanced.dueDate).toBe('2026-05-23');

      // Archive & restore preserves source
      act(() => {
        ctxRef!.updateTask({ ...advanced, archived: true });
      });
      act(() => {
        ctxRef!.updateTask({ ...ctxRef!.tasks.find((t) => t.id === created.id)!, archived: false });
      });
      expect(ctxRef!.tasks.find((t) => t.id === created.id)!.source).toEqual(BASE_SOURCE);

      // JSON export/import validation preserves source
      const exported = JSON.parse(JSON.stringify(ctxRef!.tasks.find((t) => t.id === created.id)!));
      expect(validateExternalSource(exported.source)).toEqual({ ok: true, value: BASE_SOURCE });
    });

    it('ExternalIntakeHost creates task via URL handoff and shows ExternalReturnBanner', () => {
      const encoded = encodeExternalCreatePayload(BASE_PAYLOAD);
      const search = `?create=${encodeURIComponent(encoded)}&returnUrl=${encodeURIComponent('https://jivanlekh.app/notes/note-123')}`;
      const onDone = vi.fn();
      let tasksRef: TaskItem[] = [];

      const Spy = () => {
        tasksRef = useAppSelector((s) => s.tasks);
        return null;
      };

      act(() => {
        root.render(
          <AppProvider>
            <Spy />
            <ExternalIntakeHost search={search} onDone={onDone} />
          </AppProvider>
        );
      });

      expect(container.querySelector('[data-testid="external-create-sheet"]')).not.toBeNull();
      act(() => {
        (container.querySelector('[data-testid="external-create-confirm"]') as HTMLButtonElement).click();
      });

      expect(tasksRef.some((t) => t.idempotencyKey === BASE_PAYLOAD.idempotencyKey)).toBe(true);
      expect(container.querySelector('[data-testid="external-return-banner"]')).not.toBeNull();
      expect(onDone).not.toHaveBeenCalled();

      act(() => {
        (container.querySelector('[aria-label="Dismiss"]') as HTMLButtonElement).click();
      });
      expect(onDone).toHaveBeenCalledTimes(1);
    });
  });
});
