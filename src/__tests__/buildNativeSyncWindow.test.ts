import { describe, expect, it } from 'vitest';
import {
  NATIVE_SYNC_MAX_ITEMS,
  NATIVE_SYNC_WINDOW_DAYS,
  ScheduledSystemReminder,
  buildNativeSyncWindow,
} from '../utils/notifications';

describe('buildNativeSyncWindow', () => {
  it('filters past and >30-day items, enforces <=600 cap, and sorts chronologically', () => {
    const now = new Date('2026-05-10T08:00:00.000Z').getTime();
    const maxWindowMs = NATIVE_SYNC_WINDOW_DAYS * 24 * 60 * 60 * 1000;

    const items: ScheduledSystemReminder[] = [];

    // Past items (excluded)
    items.push({
      id: 'past-1',
      title: 'Past reminder',
      body: 'Already passed',
      targetTs: now - 1,
      category: 'task',
    });
    items.push({
      id: 'past-2',
      title: 'Older past',
      body: 'Yesterday',
      targetTs: now - 86_400_000,
      category: 'habit',
    });

    // Beyond 30 days (excluded)
    items.push({
      id: 'future-far',
      title: 'Too far',
      body: 'Day 31',
      targetTs: now + maxWindowMs + 1,
      category: 'bill',
    });

    // Non-finite timestamp (excluded)
    items.push({
      id: 'nan-ts',
      title: 'Invalid',
      body: 'NaN',
      targetTs: Number.NaN,
      category: 'task',
    });

    // 700 valid future items inserted in reverse chronological order
    for (let i = 700; i >= 1; i--) {
      items.push({
        id: `valid-${i}`,
        title: `Reminder ${i}`,
        body: 'In window',
        targetTs: now + i * 60_000, // within ~11.6 hours
        category: 'task',
      });
    }

    // Boundary exact items (included if in top 600; check with smaller list below too)
    const result = buildNativeSyncWindow(items, now);

    expect(result.length).toBe(NATIVE_SYNC_MAX_ITEMS);
    expect(result.length).toBeLessThanOrEqual(600);

    for (let i = 0; i < result.length; i++) {
      expect(result[i].targetTs).toBeGreaterThanOrEqual(now);
      expect(result[i].targetTs).toBeLessThanOrEqual(now + maxWindowMs);
      if (i > 0) {
        expect(result[i].targetTs).toBeGreaterThanOrEqual(result[i - 1].targetTs);
      }
    }

    // Closest 600 valid items (valid-1 .. valid-600) are preserved
    expect(result[0].id).toBe('valid-1');
    expect(result[result.length - 1].id).toBe('valid-600');
  });

  it('includes exact boundary timestamps at now and now + 30d', () => {
    const now = 1_780_000_000_000;
    const maxWindowMs = NATIVE_SYNC_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    const result = buildNativeSyncWindow(
      [
        { id: 'at-max', title: 'End', body: '', targetTs: now + maxWindowMs, category: 'task' },
        { id: 'at-now', title: 'Start', body: '', targetTs: now, category: 'task' },
      ],
      now
    );
    expect(result.map(r => r.id)).toEqual(['at-now', 'at-max']);
  });
});
