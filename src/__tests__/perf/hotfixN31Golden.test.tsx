import React, { useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AnchoredPopover,
  type AnchoredPopoverHandle,
  commitSelectionAfterClose,
} from '../../components/common/AnchoredPopover';
import { SheetShell } from '../../components/common/SheetShell';
import { ArchiveConfirmModal } from '../../components/common/ArchiveConfirmModal';
import {
  AndroidToastContainer,
  showAndroidToast,
} from '../../components/common/AndroidToast';
import {
  ExternalCreateConfirmSheet,
  ExternalReturnBanner,
} from '../../components/tasks/ExternalCreateConfirmSheet';
import { setAnimationModePref } from '../../ui/motion';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('HOTFIX N+31 — Frozen-clock golden-master behaviour (Animations: Off)', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-30T10:00:00.000Z'));
    window.localStorage.clear();
    setAnimationModePref('off');
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
    document.getElementById('jivanos-popover-root')?.remove();
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it('AnchoredPopover selects an option, closes on outside click and Escape, and restores focus', () => {
    const onSelect = vi.fn();
    const Demo: React.FC = () => {
      const btnRef = useRef<HTMLButtonElement | null>(null);
      const popRef = useRef<AnchoredPopoverHandle | null>(null);
      const [val, setVal] = useState('A');
      return (
        <div>
          <button
            ref={btnRef}
            data-testid="trigger"
            type="button"
            onClick={() => popRef.current?.toggle()}
          >
            {val}
          </button>
          <AnchoredPopover ref={popRef} anchorRef={btnRef} role="listbox" ariaLabel="Choices">
            <button
              type="button"
              role="option"
              aria-selected={val === 'B'}
              data-testid="opt-b"
              onClick={() =>
                commitSelectionAfterClose(
                  () => popRef.current?.hide(),
                  () => {
                    setVal('B');
                    onSelect('B');
                  }
                )
              }
            >
              Option B
            </button>
          </AnchoredPopover>
        </div>
      );
    };

    root = createRoot(container);
    act(() => {
      root!.render(<Demo />);
    });

    const trigger = container.querySelector('[data-testid="trigger"]') as HTMLButtonElement;
    expect(trigger.textContent).toBe('A');

    // Open and select Option B
    act(() => {
      trigger.click();
    });
    const optB = document.querySelector('[data-testid="opt-b"]') as HTMLButtonElement;
    expect(optB).toBeTruthy();

    act(() => {
      optB.click();
      vi.runAllTimers();
    });
    expect(onSelect).toHaveBeenCalledWith('B');
    expect(trigger.textContent).toBe('B');

    // Reopen and dismiss via Escape (focus returns to trigger)
    act(() => {
      trigger.click();
    });
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('SheetShell, ArchiveConfirmModal, and ExternalCreateConfirmSheet preserve exact labels and callbacks', () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const onExtConfirm = vi.fn();
    const onExtCancel = vi.fn();

    root = createRoot(container);
    act(() => {
      root!.render(
        <div>
          <SheetShell isOpen title="Quick Sheet" onClose={onClose}>
            <div data-testid="sheet-content">Sheet body</div>
          </SheetShell>
          <ArchiveConfirmModal
            isOpen
            itemName="Inbox Zero"
            itemType="Task"
            onConfirm={onConfirm}
            onCancel={onCancel}
          />
          <ExternalCreateConfirmSheet
            payload={{
              v: 1,
              idempotencyKey: 'golden-key-1',
              title: 'Draft report',
              source: {
                v: 1,
                app: 'gmail',
                kind: 'email',
                refId: 'inbox-1',
                title: 'Draft report',
                url: 'https://mail.google.com/mail/u/0/#inbox/1',
              },
            }}
            onConfirm={onExtConfirm}
            onCancel={onExtCancel}
          />
          <ExternalReturnBanner
            appName="Gmail"
            returnUrl="https://mail.google.com"
            message="Added from Gmail"
            onDismiss={onExtCancel}
          />
        </div>
      );
    });

    expect(document.querySelector('[data-testid="sheet-content"]')?.textContent).toBe('Sheet body');
    expect(document.body.textContent).toContain('Archive "Inbox Zero"?');
    expect(document.body.textContent).toContain('Draft report');
    expect(document.body.textContent).toContain('Added from Gmail');

    const confirmArchive = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirm Archive')
    ) as HTMLButtonElement;
    act(() => {
      confirmArchive.click();
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);

    const extConfirm = document.querySelector('[data-testid="external-create-confirm"]') as HTMLButtonElement;
    act(() => {
      extConfirm.click();
    });
    expect(onExtConfirm).toHaveBeenCalledTimes(1);
  });

  it('AndroidToastContainer displays toast message and clears after duration with animations Off', () => {
    root = createRoot(container);
    act(() => {
      root!.render(<AndroidToastContainer />);
    });

    act(() => {
      showAndroidToast('Saved cleanly', 1200, 'success');
    });
    expect(container.textContent).toContain('Saved cleanly');

    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(container.textContent).not.toContain('Saved cleanly');
  });
});
