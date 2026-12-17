import { afterEach, describe, expect, it } from 'vitest';
import { normalizeJoplinPrimaryTarget } from '../utils/joplinSyncEngine';

describe('normalizeJoplinPrimaryTarget', () => {
  afterEach(() => {
    delete (window as any).Capacitor;
    delete (window as any).__TAURI_INTERNALS__;
    delete (window as any).__TAURI__;
  });

  it('preserves all currently valid sync providers on web builds', () => {
    const validTargets = ['local_folder', 'gdrive', 'dropbox', 'webdav', 'nextcloud', 's3'] as const;
    for (const target of validTargets) {
      expect(normalizeJoplinPrimaryTarget(target)).toBe(target);
    }
  });

  it('resets removed, unsupported, and invalid target values to "none"', () => {
    const removedOrInvalid: unknown[] = [
      'onedrive',
      'telegram',
      'firebase',
      'mega',
      'jivanos_vault',
      'icloud',
      'none',
      '',
      '  ',
      null,
      undefined,
      42,
      {},
      ['gdrive'],
    ];

    for (const val of removedOrInvalid) {
      expect(normalizeJoplinPrimaryTarget(val)).toBe('none');
    }
  });

  it('gates "s3" to "none" on standalone native builds while preserving other providers', () => {
    (window as any).Capacitor = { isNativePlatform: () => true };
    expect(normalizeJoplinPrimaryTarget('s3')).toBe('none');
    expect(normalizeJoplinPrimaryTarget('gdrive')).toBe('gdrive');
    expect(normalizeJoplinPrimaryTarget('webdav')).toBe('webdav');
  });
});
