// @vitest-environment happy-dom
import React, { act, useRef } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  AnchoredPopover,
  AnchoredPopoverHandle,
  WindowedPopoverList,
  commitSelectionAfterClose,
} from '../../components/common/AnchoredPopover';
import { centralScheduler } from '../../utils/centralScheduler';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      walkSourceFiles(full, out);
    } else if (/\.(tsx?|css)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('HOTFIX N+27 — Structural Dropdown Jank Budgets', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    centralScheduler.resetForTest();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    document.getElementById('jivanos-popover-root')?.remove();
    centralScheduler.resetForTest();
    vi.useRealTimers();
  });

  it('imperative AnchoredPopoverHandle opens and closes with 0 parent React renders after first open and cleans listeners', async () => {
    let parentRenders = 0;
    const handleRef: React.MutableRefObject<AnchoredPopoverHandle | null> = { current: null };

    const added: string[] = [];
    const removed: string[] = [];
    const origAdd = document.addEventListener.bind(document);
    const origRemove = document.removeEventListener.bind(document);
    document.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => {
      if (type === 'pointerdown' || type === 'keydown') added.push(type);
      return origAdd(type, listener, opts);
    }) as typeof document.addEventListener;
    document.removeEventListener = ((type: string, listener: EventListenerOrEventListenerObject, opts?: boolean | EventListenerOptions) => {
      if (type === 'pointerdown' || type === 'keydown') removed.push(type);
      return origRemove(type, listener, opts);
    }) as typeof document.removeEventListener;

    const Harness: React.FC = () => {
      parentRenders += 1;
      const anchorRef = useRef<HTMLButtonElement | null>(null);
      return (
        <div>
          <button ref={anchorRef} type="button" aria-expanded={false}>
            Menu
          </button>
          <AnchoredPopover ref={handleRef} anchorRef={anchorRef} role="menu" ariaLabel="Imperative Menu">
            <button type="button" role="menuitem">Alpha</button>
            <button type="button" role="menuitem">Beta</button>
          </AnchoredPopover>
        </div>
      );
    };

    try {
      await act(async () => {
        root.render(<Harness />);
      });
      const trigger = container.querySelector('button')!;

      // First open mounts lazy children once
      await act(async () => {
        handleRef.current?.show();
      });
      expect(trigger.getAttribute('aria-expanded')).toBe('true');
      expect(handleRef.current?.isOpen()).toBe(true);
      expect(added.length).toBe(2);

      const rendersAfterFirstOpen = parentRenders;

      // Close + reopen + close must trigger ZERO parent React renders
      await act(async () => {
        handleRef.current?.hide();
      });
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(handleRef.current?.isOpen()).toBe(false);
      expect(removed.length).toBe(2);

      await act(async () => {
        handleRef.current?.show();
      });
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });

      expect(parentRenders).toBe(rendersAfterFirstOpen);
      expect(handleRef.current?.isOpen()).toBe(false);
      expect(removed.length).toBe(added.length);
    } finally {
      document.addEventListener = origAdd;
      document.removeEventListener = origRemove;
    }
  });

  it('commitSelectionAfterClose closes synchronously before committing selection state', async () => {
    vi.useFakeTimers();
    const order: string[] = [];
    await act(async () => {
      commitSelectionAfterClose(
        () => order.push('close'),
        () => order.push('commit')
      );
    });
    expect(order[0]).toBe('close');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(order).toEqual(['close', 'commit']);
  });

  it('centralScheduler pauses deferred callbacks during active interaction and flushes after 200ms cooldown', () => {
    vi.useFakeTimers();
    const calls: string[] = [];

    centralScheduler.beginInteraction(200);
    expect(centralScheduler.isInteractionInProgress()).toBe(true);
    expect((globalThis as Record<string, unknown>).__jivanosInteractionUntil).toBeTypeOf('number');

    centralScheduler.deferDuringInteraction(() => calls.push('deferred'));
    expect(calls).toEqual([]);

    centralScheduler.endInteraction(200);
    // Still inside 200ms cooldown
    vi.advanceTimersByTime(150);
    expect(calls).toEqual([]);

    // Right after 200ms cooldown finishes, deferred work flushes once
    vi.advanceTimersByTime(60);
    expect(calls).toEqual(['deferred']);
    expect(centralScheduler.isInteractionInProgress()).toBe(false);
    expect((globalThis as Record<string, unknown>).__jivanosInteractionUntil).toBe(0);
  });

  it('WindowedPopoverList caps mounted DOM rows for large option lists (> maxVisible)', async () => {
    const items = Array.from({ length: 120 }, (_, i) => `Option ${i + 1}`);
    await act(async () => {
      root.render(
        <WindowedPopoverList
          items={items}
          itemHeight={32}
          maxVisible={50}
          containerHeight={200}
          renderItem={(label, idx) => (
            <div key={idx} data-window-row="true">
              {label}
            </div>
          )}
        />
      );
    });

    const mountedRows = container.querySelectorAll('[data-window-row="true"]').length;
    expect(mountedRows).toBeGreaterThan(0);
    expect(mountedRows).toBeLessThan(30);
  });

  it('codebase hygiene: zero transition-all / transition: all and zero backdrop-blur-* in src/', () => {
    const files = walkSourceFiles(path.resolve(process.cwd(), 'src'));
    const transitionAllHits: string[] = [];
    const backdropBlurHits: string[] = [];

    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      if (/\btransition-all\b|transition\s*:\s*all\b/.test(text)) {
        transitionAllHits.push(path.relative(process.cwd(), file));
      }
      if (/\bbackdrop-blur-(?!none\b)[a-z0-9[\]]+/i.test(text)) {
        backdropBlurHits.push(path.relative(process.cwd(), file));
      }
    }

    expect(transitionAllHits).toEqual([]);
    expect(backdropBlurHits).toEqual([]);
  });
});
