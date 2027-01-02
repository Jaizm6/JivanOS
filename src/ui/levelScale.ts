import { useEffect, useState } from 'react';
import type { EisenhowerQuadrant, Priority } from '../types';

export type LevelSlot = 'P1' | 'P2' | 'P3' | 'P4';

export const LEVEL_SLOTS: readonly LevelSlot[] = ['P1', 'P2', 'P3', 'P4'] as const;

export const LEVEL_COLORS_STORAGE_KEY = 'jivanos_level_colors_v1';
const LEVEL_COLORS_EVENT = 'jivanos:level-colors-change';

export interface LevelToneTokens {
  dot: string;
  ink: string;
  tint: string;
  border: string;
}

export interface LevelSwatchDef {
  id: string;
  name: string;
  light: LevelToneTokens;
  dark: LevelToneTokens;
}

const parseTone = (s: string): LevelToneTokens => {
  const [dot, ink, tint, border] = s.split(',');
  return { dot, ink, tint, border };
};

const mkSwatch = (id: string, name: string, light: string, dark: string): LevelSwatchDef => ({
  id,
  name,
  light: parseTone(light),
  dark: parseTone(dark),
});

export const CURATED_LEVEL_SWATCHES: readonly LevelSwatchDef[] = [
  mkSwatch('dark_red', 'Dark Red', '#B42318,#B42318,#FEF3F2,#FECDCA', '#F87171,#FCA5A5,#3B1210,#7F1D1D'),
  mkSwatch('amber', 'Amber', '#D97706,#92400E,#FFFBEB,#FDE68A', '#FBBF24,#FCD34D,#332006,#78350F'),
  mkSwatch('violet', 'Violet', '#7C3AED,#5B21B6,#F5F3FF,#DDD6FE', '#A78BFA,#DDD6FE,#251545,#5B21B6'),
  mkSwatch('neutral', 'Neutral', '#64748B,#334155,#F1F5F9,#CBD5E1', '#94A3B8,#CBD5E1,#1E293B,#475569'),
  mkSwatch('crimson', 'Crimson', '#9F1239,#9F1239,#FFF1F2,#FECDD3', '#FB7185,#FECDD3,#3F0E1D,#881337'),
  mkSwatch('blue', 'Blue', '#2563EB,#1D4ED8,#EFF6FF,#BFDBFE', '#60A5FA,#BFDBFE,#172554,#1E40AF'),
  mkSwatch('teal', 'Teal', '#0D9488,#0F766E,#F0FDFA,#99F6E4', '#2DD4BF,#99F6E4,#102C2A,#115E59'),
  mkSwatch('emerald', 'Emerald', '#059669,#047857,#ECFDF5,#A7F3D0', '#34D399,#A7F3D0,#062E22,#065F46'),
] as const;

export interface LevelMeta {
  slot: LevelSlot;
  slotNum: 1 | 2 | 3 | 4;
  longLabel: 'High' | 'Medium' | 'Low' | 'Very low';
  shortLabel: 'High' | 'Med' | 'Low' | 'V. low';
  eisenhowerWord: 'DO' | 'PLAN' | 'PASS' | 'SKIP';
  eisenhowerSubLabel: 'URG & IMP' | 'IMP' | 'URG' | 'NONE';
  quadrant: EisenhowerQuadrant;
  legacyPriority: Priority;
  defaultSwatchId: string;
  light: LevelToneTokens;
  dark: LevelToneTokens;
}

const SWATCH_BY_ID = new Map<string, LevelSwatchDef>(
  CURATED_LEVEL_SWATCHES.map(s => [s.id, s])
);

const mkMeta = (
  slot: LevelSlot,
  slotNum: 1 | 2 | 3 | 4,
  longLabel: LevelMeta['longLabel'],
  shortLabel: LevelMeta['shortLabel'],
  eisenhowerWord: LevelMeta['eisenhowerWord'],
  eisenhowerSubLabel: LevelMeta['eisenhowerSubLabel'],
  quadrant: EisenhowerQuadrant,
  legacyPriority: Priority,
  defaultSwatchId: string
): LevelMeta => {
  const sw = SWATCH_BY_ID.get(defaultSwatchId)!;
  return { slot, slotNum, longLabel, shortLabel, eisenhowerWord, eisenhowerSubLabel, quadrant, legacyPriority, defaultSwatchId, light: sw.light, dark: sw.dark };
};

export const LEVEL_META: Record<LevelSlot, LevelMeta> = {
  P1: mkMeta('P1', 1, 'High', 'High', 'DO', 'URG & IMP', 'urgent_important', 'high', 'dark_red'),
  P2: mkMeta('P2', 2, 'Medium', 'Med', 'PLAN', 'IMP', 'not_urgent_important', 'medium', 'amber'),
  P3: mkMeta('P3', 3, 'Low', 'Low', 'PASS', 'URG', 'urgent_not_important', 'low', 'violet'),
  P4: mkMeta('P4', 4, 'Very low', 'V. low', 'SKIP', 'NONE', 'not_urgent_not_important', 'low', 'neutral'),
};

export const DEFAULT_LEVEL_COLOR_IDS: Record<LevelSlot, string> = {
  P1: 'dark_red',
  P2: 'amber',
  P3: 'violet',
  P4: 'neutral',
};

const SLOT_LOOKUP: Record<string, LevelSlot> = {
  p1: 'P1', high: 'P1', urgent: 'P1', '1': 'P1', urgent_important: 'P1', 'urgent-important': 'P1', do: 'P1',
  p2: 'P2', medium: 'P2', med: 'P2', normal: 'P2', '2': 'P2', not_urgent_important: 'P2', 'not-urgent-important': 'P2', plan: 'P2',
  p3: 'P3', '3': 'P3', urgent_not_important: 'P3', 'urgent-not-important': 'P3', pass: 'P3',
  p4: 'P4', low: 'P4', 'very low': 'P4', 'v. low': 'P4', '4': 'P4', not_urgent_not_important: 'P4', 'not-urgent-not-important': 'P4', neither: 'P4', skip: 'P4',
};

/**
 * Resolves any stored priority, slot, or Eisenhower quadrant into canonical slot P1..P4.
 * Preserves existing legacy named-value mappings without mutating stored data.
 */
export function resolveLevelSlot(
  input?: { priority?: string | null; quadrant?: string | null } | string | null
): LevelSlot {
  if (!input) return 'P4';
  if (typeof input === 'string') return SLOT_LOOKUP[input.toLowerCase().trim()] ?? 'P4';
  const q = (input.quadrant || '').toString().toLowerCase().trim();
  if (q && SLOT_LOOKUP[q]) return SLOT_LOOKUP[q];
  const p = (input.priority || '').toString().toLowerCase().trim();
  return (p && SLOT_LOOKUP[p]) || 'P4';
}

export function getLevelLabel(
  input: LevelSlot | { priority?: string | null; quadrant?: string | null } | string | null | undefined,
  form: 'long' | 'short' | 'eisenhower' = 'long'
): string {
  const slot =
    input === 'P1' || input === 'P2' || input === 'P3' || input === 'P4'
      ? input
      : resolveLevelSlot(input);
  const meta = LEVEL_META[slot];
  if (form === 'short') return meta.shortLabel;
  if (form === 'eisenhower') return meta.eisenhowerWord;
  return meta.longLabel;
}

export function getLevelMeta(
  input?: LevelSlot | { priority?: string | null; quadrant?: string | null } | string | null
): LevelMeta {
  const slot =
    input === 'P1' || input === 'P2' || input === 'P3' || input === 'P4'
      ? input
      : resolveLevelSlot(input);
  return LEVEL_META[slot];
}

export function getLevelCssVarPrefix(slot: LevelSlot): string {
  return `--level-${LEVEL_META[slot].slotNum}`;
}

export function getLevelChipStyle(slot: LevelSlot): {
  backgroundColor: string;
  color: string;
  borderColor: string;
} {
  const p = getLevelCssVarPrefix(slot);
  return {
    backgroundColor: `var(${p}-tint)`,
    color: `var(${p}-ink)`,
    borderColor: `var(${p}-border)`,
  };
}

export function getLevelDotStyle(slot: LevelSlot): { backgroundColor: string } {
  return { backgroundColor: `var(${getLevelCssVarPrefix(slot)}-dot)` };
}

export function getSavedLevelColors(): Record<LevelSlot, string> {
  if (typeof window === 'undefined') return { ...DEFAULT_LEVEL_COLOR_IDS };
  try {
    const raw = window.localStorage.getItem(LEVEL_COLORS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LEVEL_COLOR_IDS };
    const parsed = JSON.parse(raw) as Partial<Record<LevelSlot, string>>;
    return {
      P1: parsed.P1 && SWATCH_BY_ID.has(parsed.P1) ? parsed.P1 : DEFAULT_LEVEL_COLOR_IDS.P1,
      P2: parsed.P2 && SWATCH_BY_ID.has(parsed.P2) ? parsed.P2 : DEFAULT_LEVEL_COLOR_IDS.P2,
      P3: parsed.P3 && SWATCH_BY_ID.has(parsed.P3) ? parsed.P3 : DEFAULT_LEVEL_COLOR_IDS.P3,
      P4: parsed.P4 && SWATCH_BY_ID.has(parsed.P4) ? parsed.P4 : DEFAULT_LEVEL_COLOR_IDS.P4,
    };
  } catch {
    return { ...DEFAULT_LEVEL_COLOR_IDS };
  }
}

export function syncLevelColorsToDOM(isDark?: boolean): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const dark =
    typeof isDark === 'boolean'
      ? isDark
      : root.classList.contains('dark') || root.getAttribute('data-theme') === 'dark';
  const saved = getSavedLevelColors();
  for (const slot of LEVEL_SLOTS) {
    const swatch = SWATCH_BY_ID.get(saved[slot]) || SWATCH_BY_ID.get(DEFAULT_LEVEL_COLOR_IDS[slot])!;
    const tokens = dark ? swatch.dark : swatch.light;
    const prefix = getLevelCssVarPrefix(slot);
    root.style.setProperty(`${prefix}-dot`, tokens.dot);
    root.style.setProperty(`${prefix}-ink`, tokens.ink);
    root.style.setProperty(`${prefix}-tint`, tokens.tint);
    root.style.setProperty(`${prefix}-border`, tokens.border);
  }
}

export function setSavedLevelColor(slot: LevelSlot, swatchId: string): void {
  if (!SWATCH_BY_ID.has(swatchId)) return;
  const next = { ...getSavedLevelColors(), [slot]: swatchId };
  try {
    window.localStorage.setItem(LEVEL_COLORS_STORAGE_KEY, JSON.stringify(next));
  } catch {}
  syncLevelColorsToDOM();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LEVEL_COLORS_EVENT, { detail: next }));
  }
}

export function resetLevelColors(): void {
  try {
    window.localStorage.removeItem(LEVEL_COLORS_STORAGE_KEY);
  } catch {}
  syncLevelColorsToDOM();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LEVEL_COLORS_EVENT, { detail: { ...DEFAULT_LEVEL_COLOR_IDS } }));
  }
}

export function useLevelColors() {
  const [colors, setColors] = useState<Record<LevelSlot, string>>(() => getSavedLevelColors());
  useEffect(() => {
    const handle = () => setColors(getSavedLevelColors());
    window.addEventListener(LEVEL_COLORS_EVENT, handle);
    return () => window.removeEventListener(LEVEL_COLORS_EVENT, handle);
  }, []);
  return {
    colors,
    setColor: setSavedLevelColor,
    resetColors: resetLevelColors,
  };
}

function channelToLinear(v: number): number {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function getRelativeLuminance(hex: string): number {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return 0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b);
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const l1 = getRelativeLuminance(hexA);
  const l2 = getRelativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}
