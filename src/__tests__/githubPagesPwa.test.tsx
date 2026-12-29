import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scanContent, scanDistDir } from '../../scripts/scanDist.mjs';
import { JIVANLEKH_ORIGIN, JIVANOS_ORIGIN, SELF_ORIGIN } from '../config/appOrigins';
import {
  EXTERNAL_SOURCE_RETURN_URL_ALLOWLIST,
  isAllowedReturnUrl,
} from '../utils/externalIntake';
import { decideSwFetchStrategy, shouldEnableServiceWorker } from '../utils/swRouting';
import { AppProvider } from '../context/AppContext';
import { AiSettingsSection } from '../components/settings/SecurityAiSystemSections';

describe('HOTFIX N+21 — GitHub Pages PWA, Secret Scanner, Origins Allow-List & AI Empty State', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 29, 10, 0, 0));
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('scripts/scanDist.mjs', () => {
    it('detects all 5 required secret patterns without returning the matched secret value', () => {
      const fakeGoogleKey = 'AIza' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r';
      const fakePrivateKey = '-----BEGIN ' + 'RSA PRIVATE KEY-----';
      const fakeClientSecret = 'body.set("client_' + 'secret", val)';
      const fakeGhp = 'ghp_' + 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8';
      const fakeAkia = 'AKIA' + '1234567890ABCDEF';

      const fixtures = [
        { rule: 'google_api_key', text: `const k = "${fakeGoogleKey}";`, raw: fakeGoogleKey },
        { rule: 'private_key_block', text: fakePrivateKey, raw: fakePrivateKey },
        { rule: 'client_secret_literal', text: fakeClientSecret, raw: fakeClientSecret },
        { rule: 'github_pat', text: `token=${fakeGhp}`, raw: fakeGhp },
        { rule: 'aws_access_key', text: `id=${fakeAkia}`, raw: fakeAkia },
      ];

      for (const fx of fixtures) {
        const res = scanContent(fx.text, 'assets/test.js');
        expect(res).toHaveLength(1);
        expect(res[0]).toMatchObject({ file: 'assets/test.js', rule: fx.rule, line: 1 });
        expect(JSON.stringify(res[0])).not.toContain(fx.raw);
      }
    });

    it('passes clean strings and scans temp directories accurately (skipping binaries)', () => {
      const clean = scanContent(
        'const origin = "https://jaizm6.github.io"; const id = "jivanlekh:note_1"; const key = "AIzaTooShort";',
        'index.js'
      );
      expect(clean).toEqual([]);

      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jivanos-scandist-'));
      try {
        fs.writeFileSync(path.join(tmpDir, 'index.html'), '<html><body>JivanOS</body></html>', 'utf8');
        fs.writeFileSync(path.join(tmpDir, 'icon.png'), Buffer.from('client_secret'));
        expect(scanDistDir(tmpDir)).toEqual({ scannedFiles: 1, findings: [] });

        fs.writeFileSync(path.join(tmpDir, 'leak.js'), 'const x = "ghp_' + 'Z'.repeat(36) + '";', 'utf8');
        const bad = scanDistDir(tmpDir);
        expect(bad.findings).toHaveLength(1);
        expect(bad.findings[0].file).toBe('leak.js');
        expect(bad.findings[0].rule).toBe('github_pat');
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }

      expect(() => scanDistDir(path.join(tmpDir, 'missing'))).toThrow(/not found/i);
    });
  });

  describe('appOrigins & exact returnUrl allow-list matching', () => {
    it('exports the configured GitHub Pages origins and includes JIVANLEKH_ORIGIN while preserving existing entries', () => {
      expect(SELF_ORIGIN).toBe('https://jaizm6.github.io');
      expect(JIVANOS_ORIGIN).toBe('https://jaizm6.github.io');
      expect(JIVANLEKH_ORIGIN).toBe('https://jivanlekh.github.io');

      expect(EXTERNAL_SOURCE_RETURN_URL_ALLOWLIST).toContain('https://jivanlekh.github.io');
      expect(EXTERNAL_SOURCE_RETURN_URL_ALLOWLIST).toContain('https://jivanlekh.app');
      expect(EXTERNAL_SOURCE_RETURN_URL_ALLOWLIST).toContain('jivanlekh://');
    });

    it('matches scheme + host + port strictly and rejects spoofs', () => {
      // Allowed exact origin, path/query, uppercase host (RFC 3986 DNS case-insensitivity), and custom scheme
      expect(isAllowedReturnUrl('https://jivanlekh.github.io')).toBe(true);
      expect(isAllowedReturnUrl('https://jivanlekh.github.io/')).toBe(true);
      expect(isAllowedReturnUrl('https://jivanlekh.github.io/notes/n1?block=b2#top')).toBe(true);
      expect(isAllowedReturnUrl('https://JIVANLEKH.GITHUB.IO/notes/n1')).toBe(true);
      expect(isAllowedReturnUrl('https://jivanlekh.github.io:443/notes/n1')).toBe(true);
      expect(isAllowedReturnUrl('jivanlekh://open?note=note_1')).toBe(true);

      // Rejected spoofs: suffix domain, prefix look-alike, userinfo, wrong scheme, wrong port
      expect(isAllowedReturnUrl('https://jivanlekh.github.io.evil.com/notes/n1')).toBe(false);
      expect(isAllowedReturnUrl('https://x.github.io.evil.com/')).toBe(false);
      expect(isAllowedReturnUrl('https://evil-jivanlekh.github.io/notes/n1')).toBe(false);
      expect(isAllowedReturnUrl('https://jivanlekh.github.io@evil.com/notes/n1')).toBe(false);
      expect(isAllowedReturnUrl('https://x.github.io@evil.com/')).toBe(false);
      expect(isAllowedReturnUrl('http://jivanlekh.github.io/notes/n1')).toBe(false);
      expect(isAllowedReturnUrl('https://jivanlekh.github.io:8443/notes/n1')).toBe(false);
      expect(isAllowedReturnUrl('https://jivanlekh.github.io:80/notes/n1')).toBe(false);
    });
  });

  describe('public/manifest.json & root-path PWA assets', () => {
    it('defines valid root-path standalone manifest with 192, 512, and maskable icons', () => {
      const manifestPath = path.resolve(process.cwd(), 'public/manifest.json');
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

      expect(manifest.id).toBe('/');
      expect(manifest.start_url).toBe('/');
      expect(manifest.scope).toBe('/');
      expect(manifest.display).toBe('standalone');
      expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(Array.isArray(manifest.icons)).toBe(true);

      const has192 = manifest.icons.some((i: any) => i.sizes?.includes('192x192') && i.type === 'image/png');
      const has512 = manifest.icons.some((i: any) => i.sizes?.includes('512x512') && i.type === 'image/png' && i.purpose === 'any');
      const hasMaskable = manifest.icons.some((i: any) => i.sizes?.includes('512x512') && i.purpose === 'maskable');
      expect(has192).toBe(true);
      expect(has512).toBe(true);
      expect(hasMaskable).toBe(true);

      for (const icon of manifest.icons) {
        expect(icon.src.startsWith('/')).toBe(true);
        const iconFile = path.resolve(process.cwd(), 'public', icon.src.slice(1));
        expect(fs.existsSync(iconFile)).toBe(true);
      }
    });
  });

  describe('service worker eligibility & navigation routing with query strings', () => {
    it('enables SW on github.io and disables on localhost, 127.0.0.1, ais-dev-*, Tauri, and Capacitor', () => {
      expect(shouldEnableServiceWorker({ hostname: 'jaizm6.github.io', protocol: 'https:' })).toBe(true);
      expect(shouldEnableServiceWorker({ hostname: 'localhost', protocol: 'http:' })).toBe(false);
      expect(shouldEnableServiceWorker({ hostname: '127.0.0.1', protocol: 'http:' })).toBe(false);
      expect(shouldEnableServiceWorker({ hostname: 'ais-dev-abc123.run.app', protocol: 'https:' })).toBe(false);
      expect(shouldEnableServiceWorker({ hostname: 'jaizm6.github.io', protocol: 'https:', hasTauri: true })).toBe(false);
      expect(shouldEnableServiceWorker({ hostname: 'jaizm6.github.io', protocol: 'https:', isCapacitorNative: true })).toBe(false);
    });

    it('routes navigation requests with query strings to /index.html with ignoreSearch: true', () => {
      const precache = ['/', '/index.html', '/manifest.json', '/icon.svg'];
      const selfOrigin = 'https://jaizm6.github.io';

      for (const reqUrl of [
        `${selfOrigin}/`,
        `${selfOrigin}/?create=eyJ2IjoxfQ&returnUrl=https%3A%2F%2Fjivanlekh.github.io`,
        `${selfOrigin}/?open=task:task_123&date=2026-12-29`,
        `${selfOrigin}/?open=source:jivanlekh%3Anote_1%3Ablk_1`,
        `${selfOrigin}/deep/path?v=2&t=99`,
      ]) {
        expect(
          decideSwFetchStrategy({
            method: 'GET',
            requestUrl: reqUrl,
            requestMode: 'navigate',
            selfOrigin,
            precacheAssets: precache,
          })
        ).toEqual({ action: 'navigate', fallbackKey: '/index.html', ignoreSearch: true });
      }

      // Static assets use cache-aware static strategy
      expect(
        decideSwFetchStrategy({
          method: 'GET',
          requestUrl: `${selfOrigin}/assets/index-abc.js`,
          requestMode: 'cors',
          selfOrigin,
          precacheAssets: precache,
        })
      ).toEqual({ action: 'static', cacheKey: `${selfOrigin}/assets/index-abc.js` });

      // Cross-origin, API, non-GET, and dev modules are bypassed
      expect(
        decideSwFetchStrategy({ method: 'GET', requestUrl: 'https://jivanlekh.github.io/', requestMode: 'navigate', selfOrigin, precacheAssets: precache })
      ).toEqual({ action: 'bypass' });
      expect(
        decideSwFetchStrategy({ method: 'GET', requestUrl: `${selfOrigin}/api/ai/chat`, requestMode: 'cors', selfOrigin, precacheAssets: precache })
      ).toEqual({ action: 'bypass' });
      expect(
        decideSwFetchStrategy({ method: 'POST', requestUrl: `${selfOrigin}/`, requestMode: 'navigate', selfOrigin, precacheAssets: precache })
      ).toEqual({ action: 'bypass' });

      const swSource = fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8');
      expect(swSource).toContain('ignoreSearch');
      expect(swSource).toContain("ais-dev-");
      expect(swSource).toContain("localhost");
    });
  });

  describe('AI Gemini key empty state & Pages workflow config', () => {
    it('shows the Gemini API key empty state in Settings when no device key is saved', async () => {
      const container = document.createElement('div');
      document.body.appendChild(container);
      const root: Root = createRoot(container);

      try {
        await act(async () => {
          root.render(
            <AppProvider>
              <AiSettingsSection
                aiProviderInput="gemini"
                selectedAiModelInput="gemini-4-hydrogen"
                onAiSummaryChange={vi.fn()}
              />
            </AppProvider>
          );
        });
        expect(container.textContent).toContain('Add your Gemini API key in Settings to use AI');
      } finally {
        await act(async () => {
          root.unmount();
        });
        container.remove();
      }
    });

    it('configures .github/workflows/pages.yml with scanDist gate, required permissions, and separate concurrency group', () => {
      const pagesYml = fs.readFileSync(path.resolve(process.cwd(), '.github/workflows/pages.yml'), 'utf8');
      const androidYml = fs.readFileSync(path.resolve(process.cwd(), '.github/workflows/android.yml'), 'utf8');

      expect(pagesYml).toContain('contents: read');
      expect(pagesYml).toContain('pages: write');
      expect(pagesYml).toContain('id-token: write');
      expect(pagesYml).toContain('group: pages');
      expect(pagesYml).toContain('cancel-in-progress: true');
      expect(pagesYml).toContain('timeout-minutes: 15');
      expect(pagesYml).toContain('node scripts/scanDist.mjs');
      expect(pagesYml).toContain('actions/configure-pages@v5');
      expect(pagesYml).toContain('actions/upload-pages-artifact@v3');
      expect(pagesYml).toContain('actions/deploy-pages@v4');
      expect(androidYml).toContain('group: android-ci-');
    });
  });
});
