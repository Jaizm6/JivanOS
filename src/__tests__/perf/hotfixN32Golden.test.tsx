import React, { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  resetAdaptiveGuardForTest,
  setAnimationModePref,
  setAnimationSpeedPref,
} from '../../ui/motion';
import { Presence } from '../../ui/MotionPrimitives';
import { AnchoredPopover, commitSelectionAfterClose } from '../../components/common/AnchoredPopover';
import { SheetShell } from '../../components/common/SheetShell';
import { useOnePieceExpand } from '../../hooks/useOnePieceExpand';
import { centralScheduler } from '../../utils/centralScheduler';
import { APP_VERSION } from '../../utils/appVersion';

describe('HOTFIX N+32 — Golden Master Baseline (behaviour, Animations: Off, frozen clock)', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;
  let origShowPopover: unknown;
  let origHidePopover: unknown;
  let origMatches: typeof Element.prototype.matches;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-30T10:00:00.000Z'));
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    resetAdaptiveGuardForTest();
    centralScheduler.resetForTest();
    setAnimationModePref('off');
    setAnimationSpeedPref('normal');

    origShowPopover = (HTMLElement.prototype as { showPopover?: () => void }).showPopover;
    origHidePopover = (HTMLElement.prototype as { hidePopover?: () => void }).hidePopover;
    origMatches = Element.prototype.matches;
    Element.prototype.matches = function (selector: string) {
      if (selector === ':popover-open') {
        return this.hasAttribute('data-popover-open');
      }
      return origMatches.call(this, selector);
    };
    (HTMLElement.prototype as { showPopover?: () => void }).showPopover = function () {
      this.setAttribute('data-popover-open', 'true');
    };
    (HTMLElement.prototype as { hidePopover?: () => void }).hidePopover = function () {
      this.removeAttribute('data-popover-open');
    };

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root!.unmount();
      });
      root = null;
    }
    container.remove();
    resetAdaptiveGuardForTest();
    centralScheduler.resetForTest();
    setAnimationModePref('full');
    setAnimationSpeedPref('normal');
    Element.prototype.matches = origMatches;
    (HTMLElement.prototype as { showPopover?: () => void }).showPopover = origShowPopover as (() => void) | undefined;
    (HTMLElement.prototype as { hidePopover?: () => void }).hidePopover = origHidePopover as (() => void) | undefined;
    localStorage.clear();
    vi.useRealTimers();
  });

  it('Presence renders when open and unmounts immediately when Animations: Off', () => {
    const onExitComplete = vi.fn();
    act(() => {
      root!.render(
        <Presence show={true} preset="fadeScale" onExitComplete={onExitComplete}>
          <div data-testid="gm-presence">Hello</div>
        </Presence>
      );
    });
    expect(container.querySelector('[data-testid="gm-presence"]')?.textContent).toBe('Hello');

    act(() => {
      root!.render(
        <Presence show={false} preset="fadeScale" onExitComplete={onExitComplete}>
          <div data-testid="gm-presence">Hello</div>
        </Presence>
      );
    });
    expect(container.querySelector('[data-testid="gm-presence"]')).toBeNull();
    expect(onExitComplete).toHaveBeenCalledTimes(1);
  });

  it('AnchoredPopover opens, commits selection on close, and closes cleanly on Escape', () => {
    const onCommit = vi.fn();
    const Demo: React.FC = () => {
      const [open, setOpen] = useState(false);
      const [value, setValue] = useState('A');
      const btnRef = useRef<HTMLButtonElement | null>(null);
      return (
        <div>
          <button ref={btnRef} type="button" data-testid="gm-pop-btn" onClick={() => setOpen(true)}>
            {value}
          </button>
          <AnchoredPopover anchorRef={btnRef} isOpen={open} onClose={() => setOpen(false)} role="listbox" ariaLabel="Pick">
            <button
              type="button"
              data-testid="gm-opt-b"
              onClick={() =>
                commitSelectionAfterClose(
                  () => setOpen(false),
                  () => {
                    setValue('B');
                    onCommit('B');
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

    act(() => {
      root!.render(<Demo />);
    });
    const trigger = container.querySelector('[data-testid="gm-pop-btn"]') as HTMLButtonElement;
    act(() => {
      trigger.click();
    });
    const optB = document.querySelector('[data-testid="gm-opt-b"]') as HTMLButtonElement;
    expect(optB).not.toBeNull();

    act(() => {
      optB.click();
      vi.advanceTimersByTime(600);
    });
    expect(onCommit).toHaveBeenCalledWith('B');
    expect(trigger.textContent).toBe('B');

    // Reopen and dismiss with Escape
    act(() => {
      trigger.click();
    });
    const pop = document.querySelector('[data-anchored-popover="true"]') as HTMLElement;
    expect(pop.dataset.open).toBe('true');
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(pop.dataset.open).toBe('false');
  });

  it('SheetShell opens, handles Escape and close button, and invokes onClose', () => {
    const onClose = vi.fn();
    act(() => {
      root!.render(
        <SheetShell isOpen={true} onClose={onClose} title="Golden Sheet" usePortal={false}>
          <div data-testid="gm-sheet-body">Sheet content</div>
        </SheetShell>
      );
    });
    expect(container.querySelector('[data-testid="gm-sheet-body"]')).not.toBeNull();
    const closeBtn = container.querySelector('button[aria-label="Close"]') as HTMLButtonElement;
    expect(closeBtn).not.toBeNull();
    act(() => {
      closeBtn.click();
      vi.advanceTimersByTime(600);
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('useOnePieceExpand exposes inert/hidden state immediately on toggle with Animations: Off', () => {
    const Card: React.FC<{ open: boolean }> = ({ open }) => {
      const { rootRef, innerRef } = useOnePieceExpand({ isOpen: open });
      return (
        <div>
          <div ref={rootRef} data-testid="gm-expand-root">
            <div ref={innerRef} data-testid="gm-expand-inner">
              Details
            </div>
          </div>
        </div>
      );
    };

    act(() => {
      root!.render(<Card open={true} />);
    });
    const expandRoot = container.querySelector('[data-testid="gm-expand-root"]') as HTMLElement;
    expect(expandRoot.hasAttribute('inert')).toBe(false);

    act(() => {
      root!.render(<Card open={false} />);
    });
    expect(expandRoot.hasAttribute('inert')).toBe(true);
  });

  it('app version constant matches baseline semver', () => {
    expect(APP_VERSION).toBe('4.5.0');
  });
});
