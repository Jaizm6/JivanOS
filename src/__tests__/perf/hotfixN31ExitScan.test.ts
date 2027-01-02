import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const TARGET_ATTR_RE =
  /\b(role\s*=\s*["'](?:dialog|alertdialog|menu|listbox)["']|popover\s*=|data-sheet\s*=|data-toast\s*=)/;

const APPROVED_HOLD_TOKENS = [
  '<Presence',
  'usePresence',
  'AnchoredPopover',
  'SheetShell',
  'useUnifiedGestureSurface',
  'SheetTransition',
  'useOnePieceExpand',
  'markExitStarted',
];

function walkTsxFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '__tests__' || entry.name === 'node_modules' || entry.name === 'dist') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsxFiles(full, out);
    } else if (entry.name.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

describe('HOTFIX N+31 — Exit animation coverage scan', () => {
  it('ensures every dialog, menu, listbox, popover, sheet, or toast uses Presence/approved exit hold or declares an escape comment', () => {
    const root = path.resolve(process.cwd(), 'src');
    const files = walkTsxFiles(root);
    const violations: string[] = [];
    const escapes: string[] = [];

    for (const filePath of files) {
      const rel = path.relative(process.cwd(), filePath).replace(/\\/g, '/');
      const content = fs.readFileSync(filePath, 'utf8');
      if (!TARGET_ATTR_RE.test(content)) continue;

      const lines = content.split('\n');
      const fileUsesApprovedHold = APPROVED_HOLD_TOKENS.some((tok) => content.includes(tok));

      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (!TARGET_ATTR_RE.test(line)) continue;
        // Skip CSS selector strings (e.g. target.closest('[role="menu"]'))
        if (line.includes('closest(') || line.includes('querySelector')) continue;

        const windowStart = Math.max(0, i - 6);
        const context = lines.slice(windowStart, i + 2).join('\n');
        const escapeMatch = context.match(/\/\/\s*no-exit-animation:\s*(.+)/);
        if (escapeMatch) {
          escapes.push(`${rel}:${i + 1} — ${escapeMatch[1].trim()}`);
          continue;
        }

        if (!fileUsesApprovedHold) {
          violations.push(`${rel}:${i + 1} (${line.trim()})`);
        }
      }
    }

    if (escapes.length > 0) {
      console.info('[exit-scan escapes]\n' + escapes.map((e) => `  - ${e}`).join('\n'));
    }

    expect(
      violations,
      `Found overlay/surface elements without Presence or approved exit hold:\n${violations.join('\n')}`
    ).toEqual([]);
  });
});
