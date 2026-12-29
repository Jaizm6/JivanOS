import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encryptText, decryptText, hashPin, verifyPinHash } from '../../utils/crypto';
import { formatLocalDate } from '../../utils/date';
import { DEFAULT_QUOTE_CATEGORIES, loadCuratedQuotes } from '../../data/quotes';
import { normalizeJoplinPrimaryTarget } from '../../utils/joplinSyncEngine';

describe('HOTFIX N+23 — Golden-Master Guards (frozen clock)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 29, 9, 30, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('locks date formatting output for frozen timestamp', () => {
    expect(formatLocalDate(new Date())).toBe('2026-12-29');
    expect(formatLocalDate(new Date(2026, 0, 5, 23, 59, 59))).toBe('2026-01-05');
  });

  it('locks crypto encrypt/decrypt round-trip and PIN hash output', async () => {
    const sample = JSON.stringify({ tasks: [{ id: 't1', title: 'Golden Task' }] });
    const password = 'n23-test-passphrase';
    const encrypted = await encryptText(sample, password);
    expect(typeof encrypted).toBe('object');
    expect(JSON.stringify(encrypted)).not.toContain('Golden Task');
    const decrypted = await decryptText(encrypted, password);
    expect(decrypted).toBe(sample);

    const h1 = await hashPin('1234');
    expect(h1.pinIterations).toBe(120000);
    expect(h1.pinHash.length).toBeGreaterThan(16);
    expect(h1.pinSalt.length).toBeGreaterThan(8);
    expect(await verifyPinHash('1234', h1)).toBe(true);
    expect(await verifyPinHash('9999', h1)).toBe(false);
  });

  it('locks quotes catalog baseline invariants and default categories', async () => {
    const curated = await loadCuratedQuotes();
    expect(DEFAULT_QUOTE_CATEGORIES.length).toBe(7);
    expect(curated.length).toBeGreaterThan(100);
    expect(curated.every(q => q.id && q.text && q.author)).toBe(true);
    expect(curated.some(q => /mother\s*teresa/i.test(q.author || ''))).toBe(false);
  });

  it('locks sync target normalization', () => {
    expect(normalizeJoplinPrimaryTarget('nextcloud')).toBe('nextcloud');
    expect(normalizeJoplinPrimaryTarget('gdrive')).toBe('gdrive');
    expect(normalizeJoplinPrimaryTarget('dropbox')).toBe('dropbox');
    expect(normalizeJoplinPrimaryTarget('mega')).toBe('none');
  });
});
