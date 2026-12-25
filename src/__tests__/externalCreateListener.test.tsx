import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useExternalCreateListener } from '../hooks/useExternalCreateListener';
import {
  encodeExternalCreatePayload,
  EXTERNAL_CREATE_SETTLED_EVENT,
  type ExternalIntakePayloadV1,
} from '../utils/externalIntake';

const FIXED_NOW = new Date(2026, 4, 15, 9, 0, 0, 0);

const makePayload = (key: string): ExternalIntakePayloadV1 => ({
  v: 1,
  idempotencyKey: key,
  title: `Task ${key}`,
  source: {
    v: 1,
    app: 'jivanlekh',
    kind: 'note',
    refId: key,
    title: `Note ${key}`,
    url: `jivanlekh://open?note=${encodeURIComponent(key)}`,
  },
});

describe('useExternalCreateListener (mount + running lifecycle + dedupe)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    window.history.replaceState({}, '', '/');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    delete (window as { Capacitor?: unknown }).Capacitor;
    window.history.replaceState({}, '', '/');
    vi.useRealTimers();
  });

  it('opens on pageshow, popstate, visibilitychange, and Capacitor appUrlOpen, deduping identical payloads and preserving ?open=', () => {
    let capCallback: ((data: { url?: string }) => void) | undefined;
    const capRemove = vi.fn();
    (window as { Capacitor?: unknown }).Capacitor = {
      Plugins: {
        App: {
          addListener: vi.fn((event: string, cb: (data: { url?: string }) => void) => {
            if (event === 'appUrlOpen') capCallback = cb;
            return { remove: capRemove };
          }),
        },
      },
    };

    const seen: (string | null)[] = [];
    let clearFn: () => void = () => {};
    const Harness = () => {
      const { externalCreateSearch, clearExternalCreate } = useExternalCreateListener();
      clearFn = clearExternalCreate;
      seen.push(externalCreateSearch);
      return <div data-testid="state">{externalCreateSearch ?? 'none'}</div>;
    };

    act(() => {
      root.render(<Harness />);
    });
    expect(container.textContent).toBe('none');

    // 1. pageshow with ?create= and ?open= strips only create/returnUrl
    const p1 = encodeExternalCreatePayload(makePayload('k1'));
    window.history.replaceState(
      {},
      '',
      `/?create=${encodeURIComponent(p1)}&returnUrl=${encodeURIComponent('jivanlekh://open?note=1')}&open=source:jivanlekh%3Ak1`
    );
    act(() => {
      window.dispatchEvent(new Event('pageshow'));
    });
    expect(container.textContent).toContain('create=');
    expect(window.location.search).toBe('?open=source%3Ajivanlekh%3Ak1');

    // Clear fires EXTERNAL_CREATE_SETTLED_EVENT
    const settledSpy = vi.fn();
    window.addEventListener(EXTERNAL_CREATE_SETTLED_EVENT, settledSpy);
    act(() => {
      clearFn();
    });
    expect(settledSpy).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe('none');
    window.removeEventListener(EXTERNAL_CREATE_SETTLED_EVENT, settledSpy);

    // 2. Same payload arriving again via popstate MUST NOT open twice
    window.history.replaceState({}, '', `/?create=${encodeURIComponent(p1)}`);
    act(() => {
      window.dispatchEvent(new Event('popstate'));
    });
    expect(container.textContent).toBe('none');

    // 3. New payload via visibilitychange opens
    const p2 = encodeExternalCreatePayload(makePayload('k2'));
    window.history.replaceState({}, '', `/?create=${encodeURIComponent(p2)}`);
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(container.textContent).toContain(encodeURIComponent(p2));
    expect(window.location.search).toBe('');

    // 4. New payload via Capacitor appUrlOpen opens; duplicate ignored
    const p3 = encodeExternalCreatePayload(makePayload('k3'));
    act(() => {
      capCallback?.({ url: `com.jaiz.jivanos://open?create=${encodeURIComponent(p3)}` });
    });
    expect(container.textContent).toContain(encodeURIComponent(p3));

    act(() => {
      clearFn();
    });
    act(() => {
      capCallback?.({ url: `com.jaiz.jivanos://open?create=${encodeURIComponent(p3)}` });
    });
    expect(container.textContent).toBe('none');

    // Cleanup removes Capacitor listener
    act(() => {
      root.unmount();
    });
    root = createRoot(container);
    expect(capRemove).toHaveBeenCalledTimes(1);
  });
});
