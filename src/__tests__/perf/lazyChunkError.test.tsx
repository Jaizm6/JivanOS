import React, { Suspense, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lazyWithRetry } from '../../utils/lazyWithRetry';

class TestErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: '' };
  static getDerivedStateFromError(err: Error) {
    return { hasError: true, message: err.message };
  }
  render() {
    if (this.state.hasError) {
      return <div data-testid="chunk-error-fallback">Chunk failed: {this.state.message}</div>;
    }
    return this.props.children;
  }
}

async function flushAsyncTicks(ms = 40) {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, ms));
  });
}

describe('lazyWithRetry — mocked chunk load failure handling', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    sessionStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('retries a transient dynamic import failure and renders once recovered', async () => {
    let attempts = 0;
    const Recovering = lazyWithRetry(
      async () => {
        attempts += 1;
        if (attempts < 2) {
          throw new Error('Transient network blip');
        }
        return { default: () => <div data-testid="lazy-ok">Recovered view</div> };
      },
      2,
      1
    );

    await act(async () => {
      root.render(
        <TestErrorBoundary>
          <Suspense fallback={<div data-testid="lazy-loading">Loading...</div>}>
            <Recovering />
          </Suspense>
        </TestErrorBoundary>
      );
    });

    await flushAsyncTicks(40);
    expect(container.querySelector('[data-testid="lazy-ok"]')?.textContent).toBe('Recovered view');
    expect(attempts).toBe(2);
  });

  it('surfaces error boundary fallback when retries are exhausted and reload cooldown is active', async () => {
    sessionStorage.setItem('jivanos_lazy_chunk_reload_at', String(Date.now()));
    let attempts = 0;
    const Broken = lazyWithRetry(
      async () => {
        attempts += 1;
        throw new Error('Failed to fetch dynamically imported module /assets/missing.js');
      },
      2,
      1
    );

    await act(async () => {
      root.render(
        <TestErrorBoundary>
          <Suspense fallback={<div data-testid="lazy-loading">Loading...</div>}>
            <Broken />
          </Suspense>
        </TestErrorBoundary>
      );
    });

    await flushAsyncTicks(60);
    const fallback = container.querySelector('[data-testid="chunk-error-fallback"]');
    expect(fallback).not.toBeNull();
    expect(fallback?.textContent).toContain('Failed to fetch dynamically imported module');
    expect(attempts).toBe(3); // initial + 2 retries
  });
});
