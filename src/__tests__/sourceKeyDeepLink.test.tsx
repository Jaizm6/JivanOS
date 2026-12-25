import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildDeepLinkUrl,
  buildNotificationTapKey,
  clearPendingDeepLink,
  DEEP_LINK_EVENT,
  NOTIFICATION_OPEN_EVENT,
  parseDeepLinkUrl,
  parseNotificationPayload,
  resetNotificationTapDedupe,
  resolveNotificationTarget,
  shouldHandleNotificationTap,
  SOURCE_KEY_NOT_FOUND_TOAST,
  type DeepLinkEventDetail,
  type NotificationRoutingData,
} from '../utils/notificationDeepLink';
import {
  isAllowedReturnUrl,
  isSafeExternalUrl,
  MAX_IDEMPOTENCY_KEY_LENGTH,
  encodeExternalCreatePayload,
  EXTERNAL_CREATE_SETTLED_EVENT,
  extractExternalCreateSearch,
  getExternalCreateDedupeKey,
  stripExternalCreateParams,
  type ExternalIntakePayloadV1,
} from '../utils/externalIntake';
import { AppProvider, useAppSelector } from '../context/AppContext';
import type { TaskItem } from '../types';

const FIXED_NOW = new Date(2026, 4, 15, 9, 0, 0, 0);

const LINKED_KEY = 'jivanlekh:note_abc123:lk_x1';
const SLASH_KEY = 'jivanlekh:folder/note_42:lk_y2';
const SCHED_KEY = 'jivanlekh:meeting_99:blk_1';
const ARCH_KEY = 'jivanlekh:arch_1';
const DONE_KEY = 'jivanlekh:done_1';
const REC_KEY = 'jivanlekh:rec_1';
const SHARED_KEY = 'jivanlekh:shared_both';

const ROUTING_DATA: NotificationRoutingData = {
  tasks: [
    {
      id: 't-linked',
      title: 'Linked active task',
      priority: 'high',
      status: 'todo',
      quadrant: 'urgent_important',
      dueDate: '2026-05-15',
      dueTime: '14:00',
      completed: false,
      subtasks: [{ id: 'sub-1', title: 'Step 1', completed: false }],
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      recurring: 'none',
      idempotencyKey: LINKED_KEY,
    },
    {
      id: 't-slash',
      title: 'Task with slash key',
      priority: 'medium',
      status: 'todo',
      quadrant: 'not_urgent_important',
      dueDate: '2026-05-16',
      completed: false,
      subtasks: [],
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      recurring: 'none',
      idempotencyKey: SLASH_KEY,
    },
    {
      id: 't-arch',
      title: 'Archived linked task',
      priority: 'low',
      status: 'todo',
      quadrant: 'neither',
      dueDate: '2026-05-10',
      completed: false,
      archived: true,
      subtasks: [],
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      recurring: 'none',
      idempotencyKey: ARCH_KEY,
    },
    {
      id: 't-done',
      title: 'Completed linked task',
      priority: 'medium',
      status: 'done',
      quadrant: 'not_urgent_important',
      dueDate: '2026-05-11',
      completed: true,
      subtasks: [],
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      recurring: 'none',
      idempotencyKey: DONE_KEY,
    },
    {
      id: 't-rec',
      title: 'Recurring linked task',
      priority: 'high',
      status: 'todo',
      quadrant: 'urgent_important',
      dueDate: '2026-05-15',
      dueTime: '09:30',
      completed: false,
      subtasks: [],
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      recurring: 'weekly',
      idempotencyKey: REC_KEY,
    },
    {
      id: 't-shared',
      title: 'Task wins over schedule',
      priority: 'high',
      status: 'todo',
      quadrant: 'urgent_important',
      dueDate: '2026-05-15',
      completed: false,
      subtasks: [],
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      recurring: 'none',
      idempotencyKey: SHARED_KEY,
    },
  ],
  scheduleItems: [
    {
      id: 's-linked',
      title: 'Linked event',
      date: '2026-05-20',
      startTime: '15:00',
      endTime: '16:00',
      category: 'work',
      priority: 'high',
      completed: false,
      createdAt: FIXED_NOW.toISOString(),
      idempotencyKey: SCHED_KEY,
    },
    {
      id: 's-shared',
      title: 'Schedule loses to task',
      date: '2026-05-20',
      startTime: '11:00',
      endTime: '12:00',
      category: 'work',
      priority: 'medium',
      completed: false,
      createdAt: FIXED_NOW.toISOString(),
      idempotencyKey: SHARED_KEY,
    },
  ],
  habits: [],
  routines: [],
  medications: [],
  bills: [],
  goals: [],
  quotes: [],
};

const SAMPLE_CREATE_PAYLOAD: ExternalIntakePayloadV1 = {
  v: 1,
  idempotencyKey: 'jivanlekh:live_1',
  title: 'Live link task',
  due: { date: '2026-05-16', time: '10:00' },
  source: {
    v: 1,
    app: 'jivanlekh',
    kind: 'note',
    refId: 'live_1',
    title: 'Live Note',
    url: 'jivanlekh://open?note=note_1&block=lk_a',
  },
};

describe('HOTFIX N+19: source-key deep links, running confirm sheet, and custom schemes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    resetNotificationTapDedupe();
    clearPendingDeepLink();
    localStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    vi.useRealTimers();
    resetNotificationTapDedupe();
    clearPendingDeepLink();
    window.history.replaceState({}, '', '/');
  });

  describe('buildDeepLinkUrl / parseDeepLinkUrl for type="source"', () => {
    it('round-trips source keys containing ":" and "/" using canonical format', () => {
      const urlColon = buildDeepLinkUrl({ v: 1, type: 'source', id: LINKED_KEY });
      expect(urlColon).toBe('/?open=source:jivanlekh%3Anote_abc123%3Alk_x1');
      expect(parseDeepLinkUrl(urlColon)).toEqual({
        v: 1,
        type: 'source',
        id: LINKED_KEY,
      });

      const urlSlash = buildDeepLinkUrl({
        v: 1,
        type: 'source',
        id: SLASH_KEY,
        occurrenceDate: '2026-05-16',
      });
      expect(urlSlash).toBe('/?open=source:jivanlekh%3Afolder%2Fnote_42%3Alk_y2&date=2026-05-16');
      expect(parseDeepLinkUrl(urlSlash)).toEqual({
        v: 1,
        type: 'source',
        id: SLASH_KEY,
        occurrenceDate: '2026-05-16',
      });
    });

    it('rejects empty, invalid-charset, and oversize source keys safely', () => {
      expect(parseDeepLinkUrl('/?open=source:')).toBeNull();
      expect(parseDeepLinkUrl('/?open=source:bad%20key!')).toBeNull();
      expect(parseDeepLinkUrl('/?open=source:%3Cscript%3E')).toBeNull();
      expect(parseDeepLinkUrl(`/?open=source:${'a'.repeat(MAX_IDEMPOTENCY_KEY_LENGTH + 1)}`)).toBeNull();
      expect(parseNotificationPayload({ v: 1, type: 'source', id: 'bad key!' })).toBeNull();
      expect(parseNotificationPayload({ v: 1, type: 'source', id: 'x'.repeat(MAX_IDEMPOTENCY_KEY_LENGTH + 1) })).toBeNull();
      expect(resolveNotificationTarget({ v: 1, type: 'source', id: 'invalid key' }, ROUTING_DATA)).toBeNull();
    });
  });

  describe('resolveNotificationTarget for type="source"', () => {
    it('resolves active task identically to open=task:<id> and prioritizes task over schedule', () => {
      const viaSource = resolveNotificationTarget({ v: 1, type: 'source', id: LINKED_KEY }, ROUTING_DATA);
      const viaTask = resolveNotificationTarget({ v: 1, type: 'task', id: 't-linked' }, ROUTING_DATA);
      expect(viaSource).toEqual(viaTask);

      const shared = resolveNotificationTarget({ v: 1, type: 'source', id: SHARED_KEY }, ROUTING_DATA);
      expect(shared).toMatchObject({ tab: 'tasks', itemType: 'task', itemId: 't-shared', status: 'found' });
    });

    it('resolves schedule item identically to open=schedule:<id>', () => {
      const viaSource = resolveNotificationTarget({ v: 1, type: 'source', id: SCHED_KEY }, ROUTING_DATA);
      const viaSched = resolveNotificationTarget({ v: 1, type: 'schedule', id: 's-linked' }, ROUTING_DATA);
      expect(viaSource).toEqual(viaSched);
    });

    it('handles archived, completed, and recurring tasks identically to N+13', () => {
      expect(resolveNotificationTarget({ v: 1, type: 'source', id: ARCH_KEY }, ROUTING_DATA)).toEqual(
        resolveNotificationTarget({ v: 1, type: 'task', id: 't-arch' }, ROUTING_DATA)
      );
      expect(resolveNotificationTarget({ v: 1, type: 'source', id: DONE_KEY }, ROUTING_DATA)).toEqual(
        resolveNotificationTarget({ v: 1, type: 'task', id: 't-done' }, ROUTING_DATA)
      );
      expect(
        resolveNotificationTarget(
          { v: 1, type: 'source', id: REC_KEY, occurrenceDate: '2026-05-22', scheduledTime: '09:30' },
          ROUTING_DATA
        )
      ).toEqual(
        resolveNotificationTarget(
          { v: 1, type: 'task', id: 't-rec', occurrenceDate: '2026-05-22', scheduledTime: '09:30' },
          ROUTING_DATA
        )
      );
    });

    it('returns Tasks list + exact not-found toast when key is missing', () => {
      expect(resolveNotificationTarget({ v: 1, type: 'source', id: 'jivanlekh:missing:1' }, ROUTING_DATA)).toEqual({
        tab: 'tasks',
        itemType: 'source',
        itemId: 'jivanlekh:missing:1',
        occurrenceDate: undefined,
        action: undefined,
        status: 'missing',
        highlight: false,
        toastMessage: SOURCE_KEY_NOT_FOUND_TOAST,
      });
      expect(SOURCE_KEY_NOT_FOUND_TOAST).toBe(
        "That linked item isn't in JivanOS (it may have been deleted or never added)"
      );
    });
  });

  describe('custom-scheme & returnUrl allow-list verification (Item 4)', () => {
    it('accepts jivanlekh://open?note=note_1&block=lk_a for both source.url and returnUrl', () => {
      const url = 'jivanlekh://open?note=note_1&block=lk_a';
      expect(isSafeExternalUrl(url)).toBe(true);
      expect(isAllowedReturnUrl(url)).toBe(true);
    });

    it('rejects https://localhost (Capacitor origin) for returnUrl', () => {
      expect(isAllowedReturnUrl('https://localhost')).toBe(false);
      expect(isAllowedReturnUrl('https://localhost/')).toBe(false);
      expect(isAllowedReturnUrl('https://localhost/?ok=1')).toBe(false);
    });

    it('rejects javascript:, data:, and URLs with embedded credentials', () => {
      for (const bad of [
        'javascript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'https://user:pass@jivanlekh.app/notes/1',
        'jivanlekh://user:pass@open?note=note_1',
      ]) {
        expect(isSafeExternalUrl(bad)).toBe(false);
        expect(isAllowedReturnUrl(bad)).toBe(false);
      }
    });
  });

  describe('URL helpers & dedupe for running ?create= links', () => {
    it('extracts search, dedupes by create payload, and strips only create/returnUrl', () => {
      const encoded = encodeExternalCreatePayload(SAMPLE_CREATE_PAYLOAD);
      const combined = `?create=${encodeURIComponent(encoded)}&returnUrl=${encodeURIComponent('jivanlekh://open?note=note_1')}&open=source:jivanlekh%3Anote_abc123%3Alk_x1`;
      expect(extractExternalCreateSearch(combined)).toBe(combined);
      expect(extractExternalCreateSearch(`com.jaiz.jivanos://open${combined}`)).toBe(combined);
      expect(extractExternalCreateSearch('?open=task:123')).toBeNull();

      expect(getExternalCreateDedupeKey(combined)).toBe(encoded);
      expect(stripExternalCreateParams(combined)).toBe('?open=source%3Ajivanlekh%3Anote_abc123%3Alk_x1');
    });

    it('dedupes double-taps within tap window', () => {
      const key = buildNotificationTapKey({ v: 1, type: 'source', id: LINKED_KEY });
      expect(shouldHandleNotificationTap(key, FIXED_NOW.getTime())).toBe(true);
      expect(shouldHandleNotificationTap(key, FIXED_NOW.getTime() + 400)).toBe(false);
      expect(shouldHandleNotificationTap(key, FIXED_NOW.getTime() + 1500)).toBe(true);
    });
  });

  describe('AppProvider integration: cold start, background/foreground, and ?create + ?open order', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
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

    it('navigates on cold start, ignores duplicate tap, and handles foreground NOTIFICATION_OPEN_EVENT', () => {
      const events: DeepLinkEventDetail[] = [];
      const onDeepLink = (e: Event) => {
        events.push((e as CustomEvent<DeepLinkEventDetail>).detail);
      };
      window.addEventListener(DEEP_LINK_EVENT, onDeepLink);

      // Seed localStorage with linked task
      const seededTask: TaskItem = {
        ...ROUTING_DATA.tasks[0],
        createdAt: FIXED_NOW.toISOString(),
      };
      localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify([seededTask]));
      window.history.replaceState({}, '', `/?open=source:${encodeURIComponent(LINKED_KEY)}`);

      act(() => {
        root.render(
          <AppProvider>
            <div />
          </AppProvider>
        );
      });

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ type: 'task', id: 't-linked', status: 'found' });
      expect(window.location.search).toBe('');

      // Foreground duplicate within dedupe window is ignored
      act(() => {
        window.dispatchEvent(
          new CustomEvent(NOTIFICATION_OPEN_EVENT, {
            detail: { payload: { v: 1, type: 'source', id: LINKED_KEY } },
          })
        );
      });
      expect(events).toHaveLength(1);

      // After dedupe window expires, background/visibilitychange navigates again
      vi.advanceTimersByTime(1500);
      window.history.replaceState({}, '', `/?open=source:${encodeURIComponent(LINKED_KEY)}`);
      act(() => {
        window.dispatchEvent(new Event('pageshow'));
      });
      expect(events).toHaveLength(2);
      expect(window.location.search).toBe('');

      window.removeEventListener(DEEP_LINK_EVENT, onDeepLink);
    });

    it('defers ?open= when ?create= is in the same URL until EXTERNAL_CREATE_SETTLED_EVENT fires', () => {
      const events: DeepLinkEventDetail[] = [];
      const onDeepLink = (e: Event) => {
        events.push((e as CustomEvent<DeepLinkEventDetail>).detail);
      };
      window.addEventListener(DEEP_LINK_EVENT, onDeepLink);

      const seededTask: TaskItem = {
        ...ROUTING_DATA.tasks[0],
        createdAt: FIXED_NOW.toISOString(),
      };
      localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify([seededTask]));

      const encoded = encodeExternalCreatePayload(SAMPLE_CREATE_PAYLOAD);
      window.history.replaceState(
        {},
        '',
        `/?create=${encodeURIComponent(encoded)}&open=source:${encodeURIComponent(LINKED_KEY)}`
      );

      let activeTab = '';
      const Spy = () => {
        activeTab = useAppSelector((s) => s.activeTab);
        return null;
      };

      act(() => {
        root.render(
          <AppProvider>
            <Spy />
          </AppProvider>
        );
      });

      // Deferred while ?create= is active
      expect(events).toHaveLength(0);

      // Once ?create= finishes, deferred ?open= runs
      act(() => {
        window.dispatchEvent(new CustomEvent(EXTERNAL_CREATE_SETTLED_EVENT));
      });
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ type: 'task', id: 't-linked', status: 'found' });
      expect(activeTab).toBe('tasks');

      window.removeEventListener(DEEP_LINK_EVENT, onDeepLink);
    });

    it('routes missing source key to Tasks tab without dispatching item deep link', () => {
      const events: DeepLinkEventDetail[] = [];
      const onDeepLink = (e: Event) => {
        events.push((e as CustomEvent<DeepLinkEventDetail>).detail);
      };
      window.addEventListener(DEEP_LINK_EVENT, onDeepLink);

      let activeTab = '';
      const Spy = () => {
        activeTab = useAppSelector((s) => s.activeTab);
        return null;
      };

      window.history.replaceState({}, '', '/?open=source:jivanlekh%3Amissing_999');
      act(() => {
        root.render(
          <AppProvider>
            <Spy />
          </AppProvider>
        );
      });

      expect(activeTab).toBe('tasks');
      expect(events).toHaveLength(0);
      window.removeEventListener(DEEP_LINK_EVENT, onDeepLink);
    });
  });
});
