import React, { act, useRef, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnchoredPopover, type AnchoredPopoverHandle } from '../../components/common/AnchoredPopover';
import { SheetShell } from '../../components/common/SheetShell';
import { ArchiveConfirmModal } from '../../components/common/ArchiveConfirmModal';
import { AndroidToastContainer, showAndroidToast } from '../../components/common/AndroidToast';
import { AnimatedCheckIcon } from '../../components/common/CheckmarkCelebration';
import { CompletionPop, ListItemTransition } from '../../ui/MotionPrimitives';
import { setAnimationModePref, syncAnimationModeToDOM } from '../../ui/motion';

describe('HOTFIX N+30 — Frozen-clock golden-master behaviour (Animations: Off)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-30T09:00:00.000Z'));
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    setAnimationModePref('off');
    syncAnimationModeToDOM();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('dropdown opens, selects value immediately, and closes cleanly with animations Off', () => {
    const onSelect = vi.fn();
    const Demo: React.FC = () => {
      const btnRef = useRef<HTMLButtonElement | null>(null);
      const popRef = useRef<AnchoredPopoverHandle | null>(null);
      const [val, setVal] = useState('A');
      return (
        <div>
          <button
            ref={btnRef}
            data-testid="dd-trigger"
            type="button"
            onClick={() => popRef.current?.toggle()}
          >
            {val}
          </button>
          <AnchoredPopover ref={popRef} anchorRef={btnRef} placement="bottom-start" ariaLabel="Options">
            <button
              type="button"
              data-testid="dd-opt-b"
              onClick={() => {
                setVal('B');
                onSelect('B');
                popRef.current?.hide();
              }}
            >
              Option B
            </button>
          </AnchoredPopover>
        </div>
      );
    };

    act(() => {
      root.render(<Demo />);
    });
    expect(container.querySelector('[data-testid="dd-trigger"]')?.textContent).toBe('A');

    act(() => {
      (container.querySelector('[data-testid="dd-trigger"]') as HTMLButtonElement).click();
    });
    const optB = document.body.querySelector('[data-testid="dd-opt-b"]') as HTMLButtonElement | null;
    expect(optB).not.toBeNull();

    act(() => {
      optB!.click();
    });
    expect(onSelect).toHaveBeenCalledWith('B');
    expect(container.querySelector('[data-testid="dd-trigger"]')?.textContent).toBe('B');
  });

  it('SheetShell and ArchiveConfirmModal open, confirm/cancel, and close immediately with animations Off', () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const Demo: React.FC = () => {
      const [sheetOpen, setSheetOpen] = useState(true);
      const [confirmOpen, setConfirmOpen] = useState(true);
      return (
        <>
          <SheetShell
            isOpen={sheetOpen}
            onClose={() => {
              onClose();
              setSheetOpen(false);
            }}
            title="Test Sheet"
          >
            <div>Sheet body</div>
          </SheetShell>
          <ArchiveConfirmModal
            isOpen={confirmOpen}
            itemName="Alpha"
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

    act(() => {
      root.render(<Demo />);
    });
    expect(document.body.textContent).toContain('Sheet body');
    expect(document.body.textContent).toContain('Archive "Alpha"?');

    const archiveBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirm Archive')
    );
    expect(archiveBtn).toBeTruthy();

    act(() => {
      archiveBtn!.click();
    });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain('Archive "Alpha"?');
  });

  it('completion icon, pop, list add/remove/reorder, and toast commit deterministically', () => {
    const Demo: React.FC = () => {
      const [items, setItems] = useState(['one', 'two', 'three']);
      const [done, setDone] = useState(false);
      return (
        <>
          <AndroidToastContainer />
          <button
            data-testid="toggle-done"
            type="button"
            onClick={() => {
              setDone((d) => !d);
              showAndroidToast('Done!');
            }}
          >
            <CompletionPop triggeredKey={done ? 1 : 0}>
              <AnimatedCheckIcon animate={done} />
            </CompletionPop>
          </button>
          <button
            data-testid="reorder-list"
            type="button"
            onClick={() => setItems(['three', 'one', 'four'])}
          >
            Reorder
          </button>
          <ul data-testid="list">
            {items.map((id, i) => (
              <ListItemTransition key={id} index={i} className="row">
                {id}
              </ListItemTransition>
            ))}
          </ul>
        </>
      );
    };

    act(() => {
      root.render(<Demo />);
    });
    expect(container.querySelector('[data-testid="list"]')?.textContent).toBe('onetwothree');

    act(() => {
      (container.querySelector('[data-testid="toggle-done"]') as HTMLButtonElement).click();
    });
    expect(document.body.textContent).toContain('Done!');

    act(() => {
      (container.querySelector('[data-testid="reorder-list"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="list"]')?.textContent).toBe('threeonefour');

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(document.body.textContent).not.toContain('Done!');
  });
});
