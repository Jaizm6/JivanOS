import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetStorageWriteCacheForTest,
  flushPendingStorageWrites,
  scheduleStorageWrite,
} from '../../context/AppContext';

describe('Step 2c — scheduleStorageWrite & flushPendingStorageWrites', () => {
  const TEST_KEY = 'jivanos_perf_test_slice';

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0, 0, 0));
    localStorage.clear();
    __resetStorageWriteCacheForTest();
  });

  afterEach(() => {
    __resetStorageWriteCacheForTest();
    localStorage.clear();
    delete (window as any).requestIdleCallback;
    delete (window as any).cancelIdleCallback;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('skips initial mount write and skips duplicate localStorage.setItem for unchanged payloads', () => {
    const setItemSpy = vi.spyOn(window.localStorage, 'setItem');
    const initial = [{ id: 't1', title: 'Alpha' }];

    // First call marks key initialized (skips initial mount write)
    scheduleStorageWrite(TEST_KEY, initial);
    vi.advanceTimersByTime(1000);
    expect(setItemSpy).not.toHaveBeenCalled();

    // Same reference -> skipped
    scheduleStorageWrite(TEST_KEY, initial);
    vi.advanceTimersByTime(1000);
    expect(setItemSpy).not.toHaveBeenCalled();

    // Updated payload -> writes once after 350ms quiet debounce + idle tick
    const updated = [{ id: 't1', title: 'Beta' }];
    scheduleStorageWrite(TEST_KEY, updated);
    vi.advanceTimersByTime(349);
    expect(
      setItemSpy.mock.calls.filter(([k]) => k === TEST_KEY).length
    ).toBe(0);

    vi.advanceTimersByTime(5);
    expect(
      setItemSpy.mock.calls.filter(([k]) => k === TEST_KEY).length
    ).toBe(1);
    expect(localStorage.getItem(TEST_KEY)).toBe(JSON.stringify(updated));
    expect(localStorage.getItem(`jivanos_rev_v1_${TEST_KEY}`)).toBe('1');

    // New array reference with identical serialized content -> skipped!
    const cloneWithSameJson = [{ id: 't1', title: 'Beta' }];
    scheduleStorageWrite(TEST_KEY, cloneWithSameJson);
    vi.advanceTimersByTime(1000);
    expect(
      setItemSpy.mock.calls.filter(([k]) => k === TEST_KEY).length
    ).toBe(1);
  });

  it('uses requestIdleCallback after debounce and flushes synchronously on pagehide during idle queue', () => {
    const idleCallbacks = new Map<number, () => void>();
    let nextIdleId = 1;
    const cancelSpy = vi.fn((id: number) => {
      idleCallbacks.delete(id);
    });
    const ricSpy = vi.fn((cb: () => void, _opts?: { timeout?: number }) => {
      const id = nextIdleId++;
      idleCallbacks.set(id, cb);
      return id;
    });
    (window as any).requestIdleCallback = ricSpy;
    (window as any).cancelIdleCallback = cancelSpy;

    const setItemSpy = vi.spyOn(window.localStorage, 'setItem');

    // Initialize key
    scheduleStorageWrite(TEST_KEY, []);

    // Queue write #1, advance past 350ms so it enters requestIdleCallback queue (NOT yet written)
    const v1 = [{ id: '1', title: 'Pending Idle Write' }];
    scheduleStorageWrite(TEST_KEY, v1);
    vi.advanceTimersByTime(360);
    expect(ricSpy).toHaveBeenCalledTimes(1);
    expect(ricSpy).toHaveBeenCalledWith(expect.any(Function), { timeout: 1000 });
    expect(setItemSpy).not.toHaveBeenCalled();

    // Queue a second key still in 350ms debounce timer
    const KEY_2 = 'jivanos_perf_test_slice_2';
    scheduleStorageWrite(KEY_2, []);
    const v2 = { count: 42 };
    scheduleStorageWrite(KEY_2, v2);

    // Fire pagehide while key1 is in requestIdleCallback and key2 is in debounce timer
    window.dispatchEvent(new Event('pagehide'));

    // Both must be flushed synchronously & pending idle handle cancelled
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(TEST_KEY)).toBe(JSON.stringify(v1));
    expect(localStorage.getItem(KEY_2)).toBe(JSON.stringify(v2));

    // Running any leftover idle callback should be a no-op
    flushPendingStorageWrites();
    expect(
      setItemSpy.mock.calls.filter(([k]) => k === TEST_KEY || k === KEY_2).length
    ).toBe(2);
  });
});
