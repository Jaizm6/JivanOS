import React, { act, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider, useApp } from '../context/AppContext';
import { ActiveSessionProvider } from '../context/ActiveSessionContext';
import { SettingsManager } from '../components/settings/SettingsManager';
import {
  clearSampleRemovalUndoState,
  SAMPLE_REMOVAL_UNDO_BLOCKED_REASON,
} from '../components/settings/sampleRemovalUndoStore';
import {
  UnifiedSyncBackupCoordinator,
  isAutoSyncPushHeld,
} from '../sync/UnifiedSyncBackupCoordinator';
import {
  UNIFIED_SYNC_SETTINGS_KEY,
  getUnifiedSyncSettings,
  saveUnifiedSyncSettings,
} from '../sync/unifiedSyncBackupEngine';
import { SAMPLE_TASKS, SAMPLE_BILLS } from '../utils/sampleData';
import { installMockIndexedDb, MockIndexedDbControls } from './mockIndexedDb';

function ensureDomShims() {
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
}

function seedSampleLocalStorage() {
  localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify(SAMPLE_TASKS.slice(0, 2)));
  localStorage.setItem('jivanos_state_v1_bills', JSON.stringify(SAMPLE_BILLS.slice(0, 1)));
}

const TestHarness: React.FC<{ withCoordinator?: boolean }> = ({ withCoordinator = false }) => {
  const { addTask, tasks } = useApp();
  const [showSettings, setShowSettings] = useState(true);

  return (
    <div>
      {withCoordinator && <UnifiedSyncBackupCoordinator />}
      <div data-testid="task-count">{tasks.length}</div>
      <button type="button" onClick={() => setShowSettings(s => !s)}>
        Toggle Settings Mount
      </button>
      <button
        type="button"
        onClick={() =>
          addTask({
            title: 'Post-removal new task',
            completed: false,
            priority: 'medium',
            status: 'todo',
            quadrant: 'urgent_important',
            dueDate: '2026-05-10',
            tags: ['work'],
            subtasks: [],
            estimatedPomodoros: 1,
            recurring: 'none',
          })
        }
      >
        Create User Task
      </button>
      {showSettings && <SettingsManager />}
    </div>
  );
};

async function flushMicrotasks(ticks = 6) {
  for (let i = 0; i < ticks; i++) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

function findButton(container: HTMLElement, textMatch: string | RegExp): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll('button')).find(btn => {
    const txt = btn.textContent || '';
    return typeof textMatch === 'string' ? txt.includes(textMatch) : textMatch.test(txt);
  });
}

describe('Sample-Data Removal Undo Hazards', () => {
  let idb: MockIndexedDbControls;
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    ensureDomShims();
    localStorage.clear();
    clearSampleRemovalUndoState();
    idb = installMockIndexedDb();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(async () => {
    await act(async () => {
      root?.unmount();
    });
    root = null;
    clearSampleRemovalUndoState();
    container.remove();
    idb.uninstall();
    localStorage.clear();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('Hazard (c): closing modal and navigating away from Settings keeps "Undo available" active and sync hold intact until 60s expires', async () => {
    seedSampleLocalStorage();
    await act(async () => {
      root = createRoot(container);
      root.render(
        <AppProvider>
          <ActiveSessionProvider>
            <TestHarness />
          </ActiveSessionProvider>
        </AppProvider>
      );
    });

    // Open Remove Sample Data modal
    const openRow = findButton(container, 'Remove sample data');
    expect(openRow).toBeDefined();
    await act(async () => {
      openRow!.click();
    });

    // Confirm removal (creates snapshot + engages sync hold + captures postRemovalFingerprint)
    const removeBtn = findButton(container, /^Remove \d+ item/);
    expect(removeBtn).toBeDefined();
    await act(async () => {
      removeBtn!.click();
    });
    await flushMicrotasks();

    expect(container.textContent).toContain('Removed 3 items');
    expect(isAutoSyncPushHeld()).toBe(true);

    // Close modal via Done
    const doneBtn = findButton(container, 'Done');
    expect(doneBtn).toBeDefined();
    await act(async () => {
      doneBtn!.click();
    });

    // Still on Settings -> shows "Undo available" and hold remains true
    expect(container.textContent).toContain('Undo available');
    expect(isAutoSyncPushHeld()).toBe(true);

    // Navigate away from Settings (unmount SettingsManager) and come back (remount)
    const toggleBtn = findButton(container, 'Toggle Settings Mount')!;
    await act(async () => {
      toggleBtn.click(); // unmount SettingsManager
    });
    expect(isAutoSyncPushHeld()).toBe(true);

    await act(async () => {
      toggleBtn.click(); // remount SettingsManager
    });
    expect(container.textContent).toContain('Undo available');
    expect(isAutoSyncPushHeld()).toBe(true);
  });

  it('Hazard (a): disables Undo and shows exact blocked message if user edits any affected slice after removal', async () => {
    seedSampleLocalStorage();
    await act(async () => {
      root = createRoot(container);
      root.render(
        <AppProvider>
          <ActiveSessionProvider>
            <TestHarness />
          </ActiveSessionProvider>
        </AppProvider>
      );
    });

    await act(async () => {
      findButton(container, 'Remove sample data')!.click();
    });
    await act(async () => {
      findButton(container, /^Remove \d+ item/)!.click();
    });
    await flushMicrotasks();

    const undoBtnBeforeEdit = findButton(container, /^Undo \(/);
    expect(undoBtnBeforeEdit).toBeDefined();
    expect(undoBtnBeforeEdit!.disabled).toBe(false);

    // Close modal, simulate post-removal user edit in another screen (adding a task)
    await act(async () => {
      findButton(container, 'Done')!.click();
    });
    await act(async () => {
      findButton(container, 'Create User Task')!.click();
    });

    // Reopen Remove sample data modal -> Undo must be disabled with exact explanation
    await act(async () => {
      findButton(container, 'Remove sample data')!.click();
    });

    const undoBtnAfterEdit = findButton(container, /^Undo \(/);
    expect(undoBtnAfterEdit).toBeDefined();
    expect(undoBtnAfterEdit!.disabled).toBe(true);
    expect(container.textContent).toContain(SAMPLE_REMOVAL_UNDO_BLOCKED_REASON);
  });

  it('Hazard (b): Undo never forces clearUnsynced=true and marks connected sync state as waiting/unsynced so next sync reconciles', async () => {
    seedSampleLocalStorage();
    saveUnifiedSyncSettings({
      activeProvider: 'gdrive',
      status: 'synced',
      lastSyncedAt: '2026-05-10T07:00:00.000Z',
    });
    localStorage.setItem(
      'jivanos_gdrive_oauth_v1',
      JSON.stringify({ email: 'u@example.com', connected: true })
    );

    const dispatchedEvents: Array<any> = [];
    const onApplied = (e: Event) => {
      dispatchedEvents.push((e as CustomEvent).detail);
    };
    window.addEventListener('jivanos:remote-data-applied', onApplied);

    try {
      await act(async () => {
        root = createRoot(container);
        root.render(
          <AppProvider>
            <ActiveSessionProvider>
              <TestHarness withCoordinator />
            </ActiveSessionProvider>
          </AppProvider>
        );
      });

      await act(async () => {
        findButton(container, 'Remove sample data')!.click();
      });
      await act(async () => {
        findButton(container, /^Remove \d+ item/)!.click();
      });
      await flushMicrotasks();

      expect(container.querySelector('[data-testid="task-count"]')?.textContent).toBe('0');

      const undoBtn = findButton(container, /^Undo \(/);
      expect(undoBtn?.disabled).toBe(false);
      await act(async () => {
        undoBtn!.click();
      });
      await flushMicrotasks();

      // Restored tasks
      expect(container.querySelector('[data-testid="task-count"]')?.textContent).toBe('2');

      // Dispatched event MUST mark unsynced and MUST NOT pass clearUnsynced: true
      expect(dispatchedEvents.length).toBeGreaterThan(0);
      const lastDetail = dispatchedEvents[dispatchedEvents.length - 1];
      expect(lastDetail?.clearUnsynced).toBeUndefined();
      expect(lastDetail?.markUnsynced).toBe(true);

      // Connected sync status transitioned to waiting so next sync reconciles
      const rawSync = JSON.parse(localStorage.getItem(UNIFIED_SYNC_SETTINGS_KEY) || '{}');
      expect(rawSync.status || getUnifiedSyncSettings().status).toBe('waiting');
    } finally {
      window.removeEventListener('jivanos:remote-data-applied', onApplied);
    }
  });
});
