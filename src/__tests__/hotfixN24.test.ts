import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  loadAllowlist,
  scanContent,
  scanDistDir,
  sha256Hex,
} from '../../scripts/scanDist.mjs';

/**
 * Minimal pure-JS .gitignore matcher (no external dependencies) supporting:
 * - blank lines & '#' comments
 * - '!' negation rules
 * - leading '/' repo-root anchoring
 * - trailing '/' directory-only matching
 * - '*', '**', and '?' glob tokens
 * - parent-directory ignore inheritance & last-match-wins semantics
 */
function globToRegex(glob: string): RegExp {
  let out = '';
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i];
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          out += '(?:.*/)?';
          i += 2;
        } else {
          out += '.*';
          i += 1;
        }
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') {
      out += '[^/]';
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      out += `\\${ch}`;
    } else {
      out += ch;
    }
  }
  return new RegExp(`^${out}$`);
}

function parseGitignore(content: string) {
  return content
    .split(/\r?\n/)
    .map((raw) => raw.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
    .map((line) => {
      const negated = line.startsWith('!');
      let pattern = negated ? line.slice(1) : line;
      const dirOnly = pattern.endsWith('/');
      if (dirOnly) pattern = pattern.slice(0, -1);
      const anchored = pattern.startsWith('/');
      if (anchored) pattern = pattern.slice(1);
      const hasSlash = pattern.includes('/');
      const isRootAnchored = anchored || hasSlash;

      const matcher = isRootAnchored
        ? globToRegex(pattern)
        : globToRegex(`**/${pattern}`);

      return { negated, dirOnly, matcher, pattern };
    });
}

function isIgnoredByRules(rules: ReturnType<typeof parseGitignore>, rawPath: string): boolean {
  const isDirInput = rawPath.endsWith('/');
  const normalized = rawPath.replace(/^\/+/, '').replace(/\/+$/, '');
  const parts = normalized.split('/');

  let ignored = false;
  // Evaluate each rule against the path itself and any ancestor directory prefix
  for (const rule of rules) {
    let matched = false;
    // Check full path
    if (!rule.dirOnly || isDirInput) {
      if (rule.matcher.test(normalized)) {
        matched = true;
      }
    }
    // Check ancestor directories (e.g., /android/ ignores android/app/build.gradle)
    if (!matched) {
      for (let i = 1; i < parts.length; i += 1) {
        const ancestor = parts.slice(0, i).join('/');
        if (rule.matcher.test(ancestor)) {
          matched = true;
          break;
        }
      }
    }
    if (matched) {
      ignored = !rule.negated;
    }
  }
  return ignored;
}

function validateFirestoreRulesText(rulesText: string): string[] {
  const errors: string[] = [];
  // Strip single-line and block comments before scanning executable rules
  const stripped = rulesText
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');

  if (/\bif\s+true\b/i.test(stripped)) {
    errors.push('Rules contain disallowed "if true" clause.');
  }

  const hasDenyAllMatch =
    /match\s+\/\{document=\*\*\}\s*\{[\s\S]*?allow\s+read\s*,\s*write\s*:\s*if\s+false\s*;/.test(
      stripped
    );
  if (!hasDenyAllMatch) {
    errors.push(
      'Rules lack a deny-all fallback: match /{document=**} { allow read, write: if false; }'
    );
  }
  return errors;
}

describe('HOTFIX N+24 — .gitignore, scanDist allowlist, client bundle audit & Firestore rules guard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 29, 10, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('.gitignore matching over the real repository .gitignore', () => {
    it('tracks scripts/android, native overlays, workflows, scanDist, and firebase web config while ignoring generated android/, secrets, and build outputs', () => {
      const gitignoreText = fs.readFileSync(path.resolve('.gitignore'), 'utf8');
      const rules = parseGitignore(gitignoreText);

      const mustBeTracked = [
        'scripts/android/assemble.mjs',
        'native/android-overlay/app/lint.xml',
        'native/android-overlay/app/src/main/java/com/jaiz/jivanos/ChecklistNotificationHelper.kt',
        'scripts/scanDist.mjs',
        'scripts/scanDist.allow.json',
        '.github/workflows/pages.yml',
        '.github/workflows/android.yml',
        'firebase-applet-config.json',
      ];
      for (const file of mustBeTracked) {
        expect(isIgnoredByRules(rules, file), `Expected TRACKED (not ignored): ${file}`).toBe(false);
      }

      const mustBeIgnored = [
        '/android/',
        'android/app/build.gradle',
        'android/app/build/outputs/apk/debug/app-debug.apk',
        'release.keystore',
        'sub/dir/release.jks',
        'local.properties',
        'android/local.properties',
        '.env',
        '.env.local',
        'dist/',
        'dist/index.html',
        'android-signing/debug.keystore.b64',
        'data/user_profiles.json',
        'data/sync_state.json',
      ];
      for (const file of mustBeIgnored) {
        expect(isIgnoredByRules(rules, file), `Expected IGNORED: ${file}`).toBe(true);
      }

      // Sanity proof that the old unanchored "android/" pattern swallowed scripts/android/
      const oldRules = parseGitignore('android/\n');
      expect(isIgnoredByRules(oldRules, 'scripts/android/assemble.mjs')).toBe(true);
    });
  });

  describe('scripts/scanDist.mjs SHA-256 allowlist & fail-closed behavior', () => {
    it('allows only an allowlisted Firebase web key hash, still fails on a different AIza key, and fails closed on malformed allowlists', () => {
      const allowedKey = 'AIza' + 'AllowedFirebaseWebKey0123456789abcd';
      const otherKey = 'AIza' + 'UnlistedGeminiApiKey9876543210wxyzA';
      const allowedHash = sha256Hex(allowedKey);

      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jivanos-n24-allow-'));
      try {
        const allowlistFile = path.join(tmpDir, 'allow.json');
        fs.writeFileSync(
          allowlistFile,
          JSON.stringify({
            allowedGoogleApiKeySha256: [
              { sha256: allowedHash, kind: 'firebase_web_api_key' },
            ],
          }),
          'utf8'
        );

        const loaded = loadAllowlist(allowlistFile);
        expect(loaded.has(allowedHash)).toBe(true);

        // Allowlisted key passes
        const passRes = scanContent(`const k = "${allowedKey}";`, 'index.js', {
          allowedGoogleApiKeySha256: loaded,
        });
        expect(passRes).toEqual([]);

        // Different AIza key still fails without leaking raw value
        const failRes = scanContent(`const g = "${otherKey}";`, 'index.js', {
          allowedGoogleApiKeySha256: loaded,
        });
        expect(failRes).toHaveLength(1);
        expect(failRes[0]).toMatchObject({ file: 'index.js', rule: 'google_api_key', line: 1 });
        expect(JSON.stringify(failRes[0])).not.toContain(otherKey);

        // scanDistDir respects allowlist
        const distDir = path.join(tmpDir, 'dist');
        fs.mkdirSync(distDir);
        fs.writeFileSync(path.join(distDir, 'app.js'), `const k = "${allowedKey}";`, 'utf8');
        expect(scanDistDir(distDir, { allowlistPath: allowlistFile }).findings).toEqual([]);

        // Missing allowlist fails closed
        expect(() => loadAllowlist(path.join(tmpDir, 'nope.json'))).toThrow(/not found/i);

        // Malformed JSON fails closed
        const badJson = path.join(tmpDir, 'bad.json');
        fs.writeFileSync(badJson, '{not valid json', 'utf8');
        expect(() => loadAllowlist(badJson)).toThrow(/Malformed allowlist JSON/i);

        // Wrong kind (non-Firebase key) fails closed
        const badKind = path.join(tmpDir, 'bad-kind.json');
        fs.writeFileSync(
          badKind,
          JSON.stringify({
            allowedGoogleApiKeySha256: [
              { sha256: allowedHash, kind: 'gemini_api_key' },
            ],
          }),
          'utf8'
        );
        expect(() => loadAllowlist(badKind)).toThrow(/firebase_web_api_key/i);

        // Invalid hash digest fails closed
        const badHash = path.join(tmpDir, 'bad-hash.json');
        fs.writeFileSync(
          badHash,
          JSON.stringify({
            allowedGoogleApiKeySha256: [
              { sha256: 'not-a-sha256', kind: 'firebase_web_api_key' },
            ],
          }),
          'utf8'
        );
        expect(() => loadAllowlist(badHash)).toThrow(/64-char hex/i);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('commits scripts/scanDist.allow.json with SHA-256 hash only (no raw key copy) matching firebase-applet-config.json', () => {
      const allowlistRaw = fs.readFileSync(path.resolve('scripts/scanDist.allow.json'), 'utf8');
      expect(allowlistRaw).not.toMatch(/AIza[0-9A-Za-z_-]{35}/);

      const loaded = loadAllowlist(path.resolve('scripts/scanDist.allow.json'));
      const firebaseCfg = JSON.parse(fs.readFileSync(path.resolve('firebase-applet-config.json'), 'utf8'));
      expect(typeof firebaseCfg.apiKey).toBe('string');
      expect(loaded.has(sha256Hex(firebaseCfg.apiKey))).toBe(true);
    });
  });

  describe('client bundle secret-injection check', () => {
    it('does not inject GEMINI_API_KEY or use loadEnv in vite.config.ts', () => {
      const viteCfg = fs.readFileSync(path.resolve('vite.config.ts'), 'utf8');
      expect(viteCfg).not.toContain('GEMINI_API_KEY');
      expect(viteCfg).not.toContain('loadEnv');
    });
  });

  describe('Firestore rules static guard', () => {
    it('rejects "if true" and missing deny-all fallback while accepting valid owner-only rules with comments', () => {
      const good = `
        rules_version = '2';
        service cloud.firestore {
          match /databases/{database}/documents {
            // never allow if true
            match /users/{userId}/jivanos/{docId} {
              allow read, write: if request.auth != null && request.auth.uid == userId;
            }
            match /{document=**} {
              allow read, write: if false;
            }
          }
        }
      `;
      expect(validateFirestoreRulesText(good)).toEqual([]);

      const withIfTrue = good.replace(
        'request.auth != null && request.auth.uid == userId',
        'true'
      );
      expect(validateFirestoreRulesText(withIfTrue).join(' ')).toMatch(/if true/i);

      const missingFallback = `
        rules_version = '2';
        service cloud.firestore {
          match /databases/{database}/documents {
            match /users/{userId} {
              allow read: if request.auth != null && request.auth.uid == userId;
            }
          }
        }
      `;
      expect(validateFirestoreRulesText(missingFallback).join(' ')).toMatch(/deny-all/i);
    });

    it('enforces the static guard on any present firestore.rules or DRAFT_firestore.rules file', () => {
      for (const rel of ['firestore.rules', 'DRAFT_firestore.rules']) {
        const full = path.resolve(rel);
        if (fs.existsSync(full)) {
          const text = fs.readFileSync(full, 'utf8');
          expect(validateFirestoreRulesText(text), `Invalid ${rel}`).toEqual([]);
        }
      }
    });
  });
});
