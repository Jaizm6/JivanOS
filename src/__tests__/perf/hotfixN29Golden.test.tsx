// @vitest-environment happy-dom
import React, { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MotionTabContent } from '../../utils/motion';
import { AnchoredPopover } from '../../components/common/AnchoredPopover';
import { SheetShell } from '../../components/common/SheetShell';
import { ArchiveConfirmModal } from '../../components/common/ArchiveConfirmModal';
import { AndroidToastContainer, showAndroidToast } from '../../components/common/AndroidToast';
import { AnimatedCheckIcon } from '../../components/common/CheckmarkCelebration';
import { CompletionPop } from '../../ui/MotionPrimitives';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FROZEN_NOW = new Date(2026, 11, 29, 9, 0, 0, 0);

describe('HOTFIX N+29 — Golden-Master Behaviour (Before Motion Kit Changes)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FROZEN_NOW);
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    localStorage.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('switches tab panels immediately while keeping inactive panels hidden', async () => {
    const Harness: React.FC = () => {
      const [tab, setTab] = useState<'tasks' | 'habits'>('tasks');
      return (
        <div>
          <button type="button" data-testid="btn-tasks" onClick={() => setTab('tasks')}>
            Tasks
          </button>
          <button type="button" data-testid="btn-habits" onClick={() => setTab('habits')}>
            Habits
          </button>
          <MotionTabContent active={tab === 'tasks'} direction="left">
            <div data-testid="panel-tasks">Tasks Panel</div>
          </MotionTabContent>
          <MotionTabContent active={tab === 'habits'} direction="right">
            <div data-testid="panel-habits">Habits Panel</div>
          </MotionTabContent>
        </div>
      );
    };

    await act(async () => {
      root.render(<Harness />);
    });

    const panelTasks = container.querySelector('[data-testid="panel-tasks"]')!.parentElement!;
    const panelHabits = container.querySelector('[data-testid="panel-habits"]')!.parentElement!;
    expect(panelTasks.getAttribute('aria-hidden')).toBeNull();
    expect(panelHabits.getAttribute('aria-hidden')).toBe('true');

    await act(async () => {
      (container.querySelector('[data-testid="btn-habits"]') as HTMLButtonElement).click();
    });
    expect(panelTasks.getAttribute('aria-hidden')).toBe('true');
    expect(panelHabits.getAttribute('aria-hidden')).toBeNull();
  });

  it('opens dropdown popover, selects an item, and updates state immediately', async () => {
    const onSelect = vi.fn();
    const Harness: React.FC = () => {
      const [open, setOpen] = useState(false);
      const [selected, setSelected] = useState('Alpha');
      const ref = useRef<HTMLButtonElement | null>(null);
      return (
        <div>
          <button ref={ref} type="button" data-testid="dd-trigger" onClick={() => setOpen((v) => !v)}>
            {selected}
          </button>
          <AnchoredPopover isOpen={open} anchorRef={ref} onClose={() => setOpen(false)} role="menu">
            <button
              type="button"
              role="menuitem"
              data-testid="dd-opt-b"
              onClick={() => {
                setSelected('Beta');
                onSelect('Beta');
                setOpen(false);
              }}
            >
              Beta
            </button>
          </AnchoredPopover>
        </div>
      );
    };

    await act(async () => {
      root.render(<Harness />);
    });

    const trigger = container.querySelector('[data-testid="dd-trigger"]') as HTMLButtonElement;
    expect(trigger.textContent).toBe('Alpha');

    await act(async () => {
      trigger.click();
    });
    const optB = document.body.querySelector('[data-testid="dd-opt-b"]') as HTMLButtonElement;
    expect(optB).not.toBeNull();

    await act(async () => {
      optB.click();
    });
    expect(onSelect).toHaveBeenCalledWith('Beta');
    expect(trigger.textContent).toBe('Beta');
  });

  it('opens and closes SheetShell and ArchiveConfirmModal with exact callbacks', async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    const Harness: React.FC = () => {
      const [sheetOpen, setSheetOpen] = useState(false);
      const [confirmOpen, setConfirmOpen] = useState(false);
      return (
        <>
          <button type="button" data-testid="open-sheet" onClick={() => setSheetOpen(true)}>
            Open Sheet
          </button>
          <button type="button" data-testid="open-confirm" onClick={() => setConfirmOpen(true)}>
            Open Confirm
          </button>
          <SheetShell isOpen={sheetOpen} onClose={() => setSheetOpen(false)} title="Edit Item">
            <div data-testid="sheet-body">Sheet content</div>
          </SheetShell>
          <ArchiveConfirmModal
            isOpen={confirmOpen}
            itemName="Weekly report"
            itemType="Task"
            onConfirm={() => {
              onConfirm();
              setConfirmOpen(false);
            }}
            onCancel={() => {
              onCancel();
              setConfirmOpen(false);
            }}
          />
        </>
      );
    };

    await act(async () => {
      root.render(<Harness />);
    });

    await act(async () => {
      (container.querySelector('[data-testid="open-sheet"]') as HTMLButtonElement).click();
    });
    expect(document.body.querySelector('[data-testid="sheet-body"]')).not.toBeNull();

    await act(async () => {
      (document.body.querySelector('button[aria-label="Close"]') as HTMLButtonElement).click();
      vi.advanceTimersByTime(400);
    });
    expect(document.body.querySelector('[data-testid="sheet-body"]')).toBeNull();

    await act(async () => {
      (container.querySelector('[data-testid="open-confirm"]') as HTMLButtonElement).click();
    });
    expect(document.body.textContent).toContain('Archive "Weekly report"?');
    const confirmBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirm Archive')
    ) as HTMLButtonElement;
    await act(async () => {
      confirmBtn.click();
    });
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain('Archive "Weekly report"?');
  });

  it('shows completion checkmark, pop wrapper, toast notification, and list add/remove/reorder identically', async () => {
    const Harness: React.FC = () => {
      const [done, setDone] = useState(false);
      const [items, setItems] = useState(['A', 'B', 'C']);
      return (
        <>
          <button
            type="button"
            data-testid="toggle-done"
            onClick={() => {
              setDone((v) => !v);
              showAndroidToast('Task updated', 1200, 'success');
            }}
          >
            <CompletionPop triggeredKey={done ? 1 : 0}>
              {done ? <AnimatedCheckIcon /> : <span>○</span>}
            </CompletionPop>
          </button>
          <button type="button" data-testid="add-item" onClick={() => setItems((p) => [...p, 'D'])}>
            Add
          </button>
          <button type="button" data-testid="remove-item" onClick={() => setItems((p) => p.filter((x) => x !== 'B'))}>
            Remove B
          </button>
          <button type="button" data-testid="reorder-item" onClick={() => setItems((p) => [...p].reverse())}>
            Reverse
          </button>
          <ul data-testid="list">
            {items.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
          <AndroidToastContainer />
        </>
      );
    };

    await act(async () => {
      root.render(<Harness />);
    });

    await act(async () => {
      (container.querySelector('[data-testid="toggle-done"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="toggle-done"] svg')).not.toBeNull();
    expect(container.textContent).toContain('Task updated');

    await act(async () => {
      vi.advanceTimersByTime(1800);
    });
    expect(container.textContent).not.toContain('Task updated');

    await act(async () => {
      (container.querySelector('[data-testid="add-item"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="list"]')?.textContent).toBe('ABCD');

    await act(async () => {
      (container.querySelector('[data-testid="remove-item"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="list"]')?.textContent).toBe('ACD');

    await act(async () => {
      (container.querySelector('[data-testid="reorder-item"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="list"]')?.textContent).toBe('DCA');
  });
});
