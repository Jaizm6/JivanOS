import React, { useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { showAndroidToast } from '../common/AndroidToast';
import { soundEngine } from '../../utils/audio';
import { haptics } from '../../utils/haptics';
import { useUiMode, type UiModePreference } from '../../ui/uiMode';
import { useMotionProfile, type PerfLitePreference } from '../../utils/motion';
import { useAnimationMode, useAnimationSpeed, type AnimationMode, type AnimationSpeed } from '../../ui/motion';
import {
  CURATED_LEVEL_SWATCHES,
  LEVEL_META,
  LEVEL_SLOTS,
  type LevelSlot,
  syncLevelColorsToDOM,
  useLevelColors,
} from '../../ui/levelScale';
import {
  getVisualPaletteMode,
  setVisualPaletteMode,
  VisualPaletteMode,
} from '../../utils/activityStyles';
import {
  M3_SETTINGS_SHAPE_OPTIONS,
  M3ExpressiveShapeMode,
  M3Switch,
  SmoothCollapse,
  PETAL_COLOR_STYLES,
  PETAL_PALETTE_OPTIONS,
  PetalColorStyleId,
  PetalFourQuadrantSwatch,
  PetalShapeBadge,
  getSavedAmoledBlack,
  getSavedExpressiveShapeMode,
  getSavedExpressiveShapes,
  getSavedPetalColorStyle,
  setSavedAmoledBlack,
  setSavedExpressiveShapeMode,
  setSavedExpressiveShapes,
  setSavedPetalColorStyle,
} from '../common/PetalExpressive';
import { APP_LOGO_OPTIONS, getAppLogoTheme } from '../../utils/appLogos';
import { JivanLogoMark } from '../common/JivanLogo';
import type { AppLogoId } from '../../types';

interface AppearanceSettingsSectionProps {
  onExpressiveShapesChange?: (enabled: boolean) => void;
}

export const AppearanceSettingsSection: React.FC<AppearanceSettingsSectionProps> = ({
  onExpressiveShapesChange,
}) => {
  const { theme, setTheme, accentTone, setAccentTone, appLogo, setAppLogo } = useApp();
  const { preference: uiModePref, effectiveMode: uiModeEffective, setMode: setUiModePref } = useUiMode();
  const { perfPreference, perfLite, setPerfPreference } = useMotionProfile();

  const UI_MODE_OPTIONS: { id: UiModePreference; label: string; desc: string }[] = [
    { id: 'auto', label: 'Auto', desc: 'Adapts to device & system motion' },
    { id: 'funky', label: 'Funky', desc: 'Expressive springs, haptics & glow' },
    { id: 'minimal', label: 'Minimal', desc: 'Clean, zero-distraction & instant' },
  ];

  const { pref: animationModePref, effective: animationModeEffective, setMode: setAnimationMode } = useAnimationMode();
  const { speed: animationSpeed, setSpeed: setAnimationSpeed } = useAnimationSpeed();
  const ANIMATION_MODE_OPTIONS: { id: AnimationMode; label: string; desc: string }[] = [
    { id: 'full', label: 'Full', desc: 'Fluid spring animations across tabs, sheets, dropdowns, and cards' },
    { id: 'reduced', label: 'Reduced', desc: 'Opacity-only smooth fades with no movement or scale' },
    { id: 'off', label: 'Off', desc: 'Instant state changes with zero motion' },
  ];
  const ANIMATION_SPEED_OPTIONS: { id: AnimationSpeed; label: string }[] = [
    { id: 'quick', label: 'Quick 0.8x' },
    { id: 'normal', label: 'Normal 1x' },
    { id: 'relaxed', label: 'Relaxed 1.25x' },
  ];
  const PERF_LITE_OPTIONS: { id: PerfLitePreference; label: string; desc: string }[] = [
    { id: 'auto', label: 'Auto', desc: 'Automatically uses 150ms ease-out on low-end devices' },
    { id: 'on', label: 'On', desc: '150ms ease-out transitions only; disables stagger & particles' },
    { id: 'off', label: 'Off', desc: 'Full compositor springs & celebratory particles enabled' },
  ];

  const [paletteMode, setPaletteModeState] = useState<VisualPaletteMode>(() =>
    getVisualPaletteMode()
  );
  const [colorStyle, setColorStyleState] = useState<PetalColorStyleId>(() =>
    getSavedPetalColorStyle()
  );
  const [amoledBlack, setAmoledBlackState] = useState<boolean>(() => getSavedAmoledBlack());
  const [expressiveShapes, setExpressiveShapesState] = useState<boolean>(() =>
    getSavedExpressiveShapes()
  );
  const [expressiveShapeMode, setExpressiveShapeModeState] = useState<M3ExpressiveShapeMode>(() =>
    getSavedExpressiveShapeMode()
  );

  const [isHarmonyExpanded, setIsHarmonyExpanded] = useState(false);
  const { colors: levelColors, setColor: setLevelColor, resetColors: resetLevelColorPrefs } = useLevelColors();
  const [activeLevelSlot, setActiveLevelSlot] = useState<LevelSlot | null>(null);

  useEffect(() => {
    syncLevelColorsToDOM(theme === 'dark');
  }, [theme]);

  const handleSelectPalette = (opt: (typeof PETAL_PALETTE_OPTIONS)[number]) => {
    if (opt.accentTone) setAccentTone(opt.accentTone);
    const nextMode: VisualPaletteMode = opt.paletteMode || 'colorful';
    setVisualPaletteMode(nextMode);
    setPaletteModeState(nextMode);
    try {
      soundEngine.playClick?.();
    } catch {}
  };

  const handleSelectColorStyle = (style: PetalColorStyleId) => {
    setColorStyleState(style);
    setSavedPetalColorStyle(style);
    try {
      soundEngine.playClick?.();
    } catch {}
  };

  const handleToggleAmoled = (enabled: boolean) => {
    setAmoledBlackState(enabled);
    setSavedAmoledBlack(enabled);
    try {
      soundEngine.playClick?.();
    } catch {}
  };

  const handleToggleExpressiveShapes = (enabled: boolean) => {
    setExpressiveShapesState(enabled);
    setSavedExpressiveShapes(enabled);
    onExpressiveShapesChange?.(enabled);
    try {
      soundEngine.playClick?.();
    } catch {}
  };

  const handleSelectExpressiveShapeMode = (mode: M3ExpressiveShapeMode) => {
    const nextMode: M3ExpressiveShapeMode =
      mode !== 'mixed' && expressiveShapeMode === mode ? 'mixed' : mode;
    setExpressiveShapeModeState(nextMode);
    setSavedExpressiveShapeMode(nextMode);
    try {
      soundEngine.playClick?.();
    } catch {}
    if (nextMode === 'mixed') {
      showAndroidToast('Icon shapes: Mixed (all 10)');
    } else {
      const label =
        M3_SETTINGS_SHAPE_OPTIONS.find((opt) => opt.id === nextMode)?.label || nextMode;
      showAndroidToast(`Icon shape: ${label}`);
    }
  };

  const handleSelectAppLogo = (logoId: AppLogoId, label: string) => {
    if (appLogo === logoId) return;
    setAppLogo(logoId);
    try {
      soundEngine.playClick?.();
    } catch {}
    showAndroidToast(`App logo: ${label}`);
  };

  const activeHarmonyLabel =
    PETAL_COLOR_STYLES.find((s) => s.id === colorStyle)?.label || 'Tonal Spot';
  const activeLogoLabel = getAppLogoTheme(appLogo).label;

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Card 0: Visual Style & Motion Mode (Auto / Funky / Minimal) */}
      <div className="rounded-[22px] bg-white dark:bg-zinc-900 border border-[#E5E7EB]/80 dark:border-zinc-800/90 overflow-hidden p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[15px] font-medium text-slate-900 dark:text-zinc-100">
              Visual style &amp; motion
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Switch between expressive motion and calm minimal mode
            </p>
          </div>
          <span className="text-[12px] font-semibold text-indigo-600 dark:text-indigo-400 capitalize shrink-0">
            {uiModePref === 'auto' ? `Auto (${uiModeEffective})` : uiModePref}
          </span>
        </div>

        <div
          role="radiogroup"
          aria-label="Visual style mode"
          className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-zinc-800/80 border border-slate-200/70 dark:border-zinc-700/60"
        >
          {UI_MODE_OPTIONS.map((opt) => {
            const selected = uiModePref === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  setUiModePref(opt.id);
                  haptics.select();
                  try {
                    soundEngine.playClick?.();
                  } catch {}
                  showAndroidToast(`Interface mode: ${opt.label}`);
                }}
                className={`min-h-[44px] px-2 py-2 rounded-xl text-xs font-semibold transition-transform duration-[160ms] cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                  selected
                    ? 'bg-white dark:bg-zinc-900 text-indigo-700 dark:text-indigo-300 shadow-xs ring-1 ring-indigo-500/25'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                }`}
              >
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        <p className="text-[11px] text-slate-500 dark:text-zinc-400">
          {UI_MODE_OPTIONS.find((o) => o.id === uiModePref)?.desc}
        </p>
      </div>

      {/* Card 0B: Performance Lite Profile (Auto / On / Off -> data-perf="lite") */}
      <div className="rounded-[22px] bg-white dark:bg-zinc-900 border border-[#E5E7EB]/80 dark:border-zinc-800/90 overflow-hidden p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[15px] font-medium text-slate-900 dark:text-zinc-100">
              Performance Lite
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Low-end device optimization (150 ms ease-out, no stagger or particles)
            </p>
          </div>
          <span className="text-[12px] font-semibold text-indigo-600 dark:text-indigo-400 capitalize shrink-0">
            {perfPreference === 'auto' ? `Auto (${perfLite ? 'Lite' : 'Standard'})` : perfPreference}
          </span>
        </div>

        <div
          role="radiogroup"
          aria-label="Performance Lite mode"
          className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-zinc-800/80 border border-slate-200/70 dark:border-zinc-700/60"
        >
          {PERF_LITE_OPTIONS.map((opt) => {
            const selected = perfPreference === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  setPerfPreference(opt.id);
                  haptics.select();
                  try {
                    soundEngine.playClick?.();
                  } catch {}
                  showAndroidToast(`Performance Lite: ${opt.label}`);
                }}
                className={`min-h-[44px] px-2 py-2 rounded-xl text-xs font-semibold transition-transform duration-[160ms] cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                  selected
                    ? 'bg-white dark:bg-zinc-900 text-indigo-700 dark:text-indigo-300 shadow-xs ring-1 ring-indigo-500/25'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                }`}
              >
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        <p className="text-[11px] text-slate-500 dark:text-zinc-400">
          {PERF_LITE_OPTIONS.find((o) => o.id === perfPreference)?.desc}
        </p>
      </div>

      {/* Card 0C: Animations Mode (Full / Reduced / Off -> data-motion-mode) */}
      <div className="rounded-[22px] bg-white dark:bg-zinc-900 border border-[#E5E7EB]/80 dark:border-zinc-800/90 overflow-hidden p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[15px] font-medium text-slate-900 dark:text-zinc-100">
              Animations
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Control transition intensity across the app
            </p>
          </div>
          <span className="text-[12px] font-semibold text-indigo-600 dark:text-indigo-400 capitalize shrink-0">
            {animationModePref === 'full' && animationModeEffective === 'reduced'
              ? 'Full (Reduced active)'
              : animationModePref}
          </span>
        </div>

        <div
          role="radiogroup"
          aria-label="Animations"
          data-testid="animations-mode-group"
          className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-zinc-800/80 border border-slate-200/70 dark:border-zinc-700/60"
        >
          {ANIMATION_MODE_OPTIONS.map((opt) => {
            const selected = animationModePref === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  setAnimationMode(opt.id);
                  haptics.select();
                  try {
                    soundEngine.playClick?.();
                  } catch {}
                  showAndroidToast(`Animations: ${opt.label}`);
                }}
                className={`min-h-[44px] px-2 py-2 rounded-xl text-xs font-semibold cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                  selected
                    ? 'bg-white dark:bg-zinc-900 text-indigo-700 dark:text-indigo-300 shadow-xs ring-1 ring-indigo-500/25'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                }`}
              >
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        <p className="text-[11px] text-slate-500 dark:text-zinc-400">
          {ANIMATION_MODE_OPTIONS.find((o) => o.id === animationModePref)?.desc}
        </p>

        <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-medium text-slate-700 dark:text-zinc-300">
              Animation speed
            </div>
            <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 shrink-0">
              {ANIMATION_SPEED_OPTIONS.find((o) => o.id === animationSpeed)?.label}
            </span>
          </div>
          <div
            role="radiogroup"
            aria-label="Animation speed"
            data-testid="animations-speed-group"
            className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-zinc-800/80 border border-slate-200/70 dark:border-zinc-700/60"
          >
            {ANIMATION_SPEED_OPTIONS.map((opt) => {
              const selected = animationSpeed === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    setAnimationSpeed(opt.id);
                    haptics.select();
                    try {
                      soundEngine.playClick?.();
                    } catch {}
                    showAndroidToast(`Animation speed: ${opt.label}`);
                  }}
                  className={`min-h-[44px] px-1.5 py-2 rounded-xl text-[11px] font-semibold transition-transform cursor-pointer flex items-center justify-center ${
                    selected
                      ? 'bg-white dark:bg-zinc-900 text-indigo-700 dark:text-indigo-300 shadow-xs ring-1 ring-indigo-500/25'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Card 1: Visual Light / Dark Mode Phone Preview + Core Display Toggles */}
      <div className="rounded-[22px] bg-white dark:bg-zinc-900 border border-[#E5E7EB]/80 dark:border-zinc-800/90 overflow-hidden">
        {/* Visual Light / Dark Device Previews */}
        <div className="px-4 pt-5 pb-4 grid grid-cols-2 gap-4 max-w-sm mx-auto">
          {/* Light Mode Preview */}
          <button
            type="button"
            onClick={() => {
              if (theme !== 'light') {
                setTheme('light');
                showAndroidToast('Light mode');
              }
            }}
            className="flex flex-col items-center gap-2.5 group cursor-pointer"
          >
            <div
              className={`w-[92px] h-[148px] rounded-[20px] p-2.5 border-2 transition flex flex-col justify-between bg-gradient-to-b from-sky-50 via-indigo-50/70 to-white ${
                theme === 'light'
                  ? 'border-[#4F46E5] ring-2 ring-[#4F46E5]/20'
                  : 'border-slate-200 dark:border-zinc-700 opacity-80 group-hover:opacity-100'
              }`}
            >
              <div className="text-[12px] font-semibold text-slate-700 text-center pt-1 tabular-nums">
                10:30
              </div>
              <div className="space-y-1.5">
                <div className="h-5 rounded-lg bg-white shadow-2xs border border-slate-200/70 px-1.5 flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#4F46E5]" />
                  <span className="h-1.5 w-8 rounded-full bg-slate-300" />
                </div>
                <div className="h-4 rounded-lg bg-white/90 border border-slate-200/50 px-1.5 flex items-center">
                  <span className="h-1.5 w-10 rounded-full bg-slate-200" />
                </div>
              </div>
              <div className="h-1 w-7 rounded-full bg-slate-300 mx-auto" />
            </div>

            <span
              className={`text-xs font-medium ${
                theme === 'light'
                  ? 'text-slate-900 dark:text-white font-semibold'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              Light mode
            </span>
            <span
              className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition ${
                theme === 'light'
                  ? 'border-[#4F46E5] bg-[#4F46E5]'
                  : 'border-slate-300 dark:border-zinc-600'
              }`}
            >
              {theme === 'light' && <span className="w-2 h-2 rounded-full bg-white" />}
            </span>
          </button>

          {/* Dark Mode Preview */}
          <button
            type="button"
            onClick={() => {
              if (theme !== 'dark') {
                setTheme('dark');
                showAndroidToast('Dark mode');
              }
            }}
            className="flex flex-col items-center gap-2.5 group cursor-pointer"
          >
            <div
              className={`w-[92px] h-[148px] rounded-[20px] p-2.5 border-2 transition flex flex-col justify-between bg-gradient-to-b from-slate-900 via-zinc-900 to-black ${
                theme === 'dark'
                  ? 'border-[#4F46E5] ring-2 ring-[#4F46E5]/25'
                  : 'border-slate-200 dark:border-zinc-700 opacity-80 group-hover:opacity-100'
              }`}
            >
              <div className="text-[12px] font-semibold text-zinc-200 text-center pt-1 tabular-nums">
                10:30
              </div>
              <div className="space-y-1.5">
                <div className="h-5 rounded-lg bg-zinc-800 border border-zinc-700/80 px-1.5 flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-indigo-400" />
                  <span className="h-1.5 w-8 rounded-full bg-zinc-500" />
                </div>
                <div className="h-4 rounded-lg bg-zinc-800/70 border border-zinc-700/50 px-1.5 flex items-center">
                  <span className="h-1.5 w-10 rounded-full bg-zinc-600" />
                </div>
              </div>
              <div className="h-1 w-7 rounded-full bg-zinc-600 mx-auto" />
            </div>

            <span
              className={`text-xs font-medium ${
                theme === 'dark'
                  ? 'text-slate-900 dark:text-white font-semibold'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              Dark mode
            </span>
            <span
              className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition ${
                theme === 'dark'
                  ? 'border-[#4F46E5] bg-[#4F46E5]'
                  : 'border-slate-300 dark:border-zinc-600'
              }`}
            >
              {theme === 'dark' && <span className="w-2 h-2 rounded-full bg-white" />}
            </span>
          </button>
        </div>

        <div className="mx-4 border-t border-slate-100 dark:border-zinc-800/80" />

        {/* AMOLED Pure Black Row */}
        <div
          onClick={() => handleToggleAmoled(!amoledBlack)}
          className="min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition"
        >
          <div className="min-w-0">
            <div className="text-[15px] font-medium text-slate-900 dark:text-zinc-100">
              AMOLED pure black
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              True #000000 canvas in dark mode
            </p>
          </div>
          <div onClick={(e) => e.stopPropagation()} className="shrink-0">
            <M3Switch checked={amoledBlack} onChange={handleToggleAmoled} />
          </div>
        </div>

        <div className="mx-4 border-t border-slate-100 dark:border-zinc-800/80" />

        {/* Expressive Icon Shapes Row */}
        <div
          onClick={() => handleToggleExpressiveShapes(!expressiveShapes)}
          className="min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition"
        >
          <div className="min-w-0">
            <div className="text-[15px] font-medium text-slate-900 dark:text-zinc-100">
              Expressive icon shapes
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Material 3 flower, sunny, clover, burst, cookie &amp; pixel shapes
            </p>
          </div>
          <div onClick={(e) => e.stopPropagation()} className="shrink-0">
            <M3Switch checked={expressiveShapes} onChange={handleToggleExpressiveShapes} />
          </div>
        </div>

        {/* Material 3 Expressive Shapes Picker (10 uniform-size shapes only) */}
        {expressiveShapes && (
          <div className="px-4 pb-4 pt-1 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                {expressiveShapeMode === 'mixed'
                  ? 'Mixed across all 10 shapes'
                  : M3_SETTINGS_SHAPE_OPTIONS.find((o) => o.id === expressiveShapeMode)?.label}
              </span>
              {expressiveShapeMode !== 'mixed' && (
                <button
                  type="button"
                  onClick={() => handleSelectExpressiveShapeMode('mixed')}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  Mix all 10
                </button>
              )}
            </div>

            <div
              role="radiogroup"
              aria-label="Material 3 icon shapes"
              className="grid grid-cols-5 gap-2"
            >
              {M3_SETTINGS_SHAPE_OPTIONS.map((opt) => {
                const isSelected = expressiveShapeMode === opt.id;
                const isMixed = expressiveShapeMode === 'mixed';
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    title={opt.label}
                    onClick={() => handleSelectExpressiveShapeMode(opt.id)}
                    className={`group flex flex-col items-center justify-center gap-1.5 py-2 px-1 rounded-2xl border transition cursor-pointer active:scale-[0.96] ${
                      isSelected
                        ? 'bg-indigo-50/90 dark:bg-indigo-950/40 border-indigo-500 ring-1 ring-indigo-500/30'
                        : isMixed
                          ? 'bg-slate-50/75 dark:bg-zinc-800/50 border-slate-200/70 dark:border-zinc-800 hover:bg-slate-100/80 dark:hover:bg-zinc-800'
                          : 'bg-slate-50/40 dark:bg-zinc-800/30 border-transparent hover:bg-slate-100/80 dark:hover:bg-zinc-800/70 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <PetalShapeBadge
                      shape={opt.id}
                      fillClass={
                        isSelected
                          ? 'text-indigo-600 dark:text-indigo-500'
                          : 'text-indigo-500/85 dark:text-indigo-400/85'
                      }
                      strokeClass={
                        isSelected
                          ? 'text-indigo-600 dark:text-indigo-400'
                          : 'text-indigo-500/85 dark:text-indigo-400/85'
                      }
                      sizeClass="w-9 h-9"
                    >
                      {isSelected ? (
                        <Check className="w-3.5 h-3.5 text-white stroke-[3]" />
                      ) : null}
                    </PetalShapeBadge>
                    <span
                      className={`text-[10px] leading-tight text-center truncate w-full ${
                        isSelected
                          ? 'font-semibold text-indigo-700 dark:text-indigo-300'
                          : 'font-medium text-slate-600 dark:text-zinc-400'
                      }`}
                    >
                      {opt.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Group 2: Color & Style */}
      <div className="space-y-1.5">
        <div className="text-xs font-medium text-slate-500 dark:text-zinc-400 px-3">
          Color &amp; style
        </div>

        <div className="rounded-[22px] bg-white dark:bg-zinc-900 border border-[#E5E7EB]/80 dark:border-zinc-800/90 overflow-hidden">
          {/* Palette Swatches */}
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-medium text-slate-900 dark:text-zinc-100">
                Color palette
              </span>
              <span className="text-[13px] text-slate-400 dark:text-zinc-500 capitalize">
                {paletteMode === 'mono_accent' ? 'Monochrome' : accentTone}
              </span>
            </div>

            <div className="grid grid-cols-4 sm:grid-cols-7 gap-2 justify-items-center">
              {PETAL_PALETTE_OPTIONS.map((opt) => {
                const isSelected =
                  (opt.id === 'mono_accent' && paletteMode === 'mono_accent') ||
                  (opt.accentTone && paletteMode === 'colorful' && accentTone === opt.accentTone);
                return (
                  <PetalFourQuadrantSwatch
                    key={opt.id}
                    option={opt}
                    selected={Boolean(isSelected)}
                    onSelect={() => handleSelectPalette(opt)}
                    size="sm"
                  />
                );
              })}
            </div>
          </div>

          <div className="mx-4 border-t border-slate-100 dark:border-zinc-800/80" />

          {/* Color Harmony (Compact Expandable Row) */}
          <button
            type="button"
            onClick={() => setIsHarmonyExpanded((prev) => !prev)}
            className="w-full min-h-[54px] px-4 py-3 hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <span className="text-[15px] font-medium text-slate-900 dark:text-zinc-100">
              Screen color mode
            </span>
            <div className="flex items-center gap-1.5 text-[13px] text-slate-400 dark:text-zinc-500">
              <span>{activeHarmonyLabel}</span>
              {isHarmonyExpanded ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
            </div>
          </button>

          <SmoothCollapse isOpen={isHarmonyExpanded}>
            <div className="px-4 pb-4 grid grid-cols-2 sm:grid-cols-3 gap-2">
              {PETAL_COLOR_STYLES.map((st) => {
                const isActive = colorStyle === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => handleSelectColorStyle(st.id)}
                    className={`min-h-[54px] p-2.5 rounded-2xl border text-left transition-colors duration-[140ms] cursor-pointer flex flex-col justify-between gap-0.5 ${
                      isActive
                        ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                        : 'bg-slate-50 dark:bg-zinc-800/70 text-slate-900 dark:text-zinc-100 border-transparent hover:bg-slate-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold truncate">{st.label}</span>
                      {isActive && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </div>
                    <span
                      className={`text-[11px] leading-snug line-clamp-1 ${
                        isActive ? 'text-white/80' : 'text-slate-500 dark:text-zinc-400'
                      }`}
                    >
                      {st.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </SmoothCollapse>
        </div>

        {/* Level colours (P1..P4 / DO..SKIP) */}
        <div
          data-testid="level-colors-card"
          className="rounded-[22px] bg-white dark:bg-zinc-900 border border-[#E5E7EB]/80 dark:border-zinc-800/90 overflow-hidden p-4 space-y-3 mt-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[15px] font-medium text-slate-900 dark:text-zinc-100">
                Level colours
              </div>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Shared across priority chips, forms, and Eisenhower quadrants
              </p>
            </div>
            <button
              type="button"
              data-testid="level-colors-reset"
              onClick={() => {
                resetLevelColorPrefs();
                setActiveLevelSlot(null);
                haptics.select();
                showAndroidToast('Level colours reset');
              }}
              className="min-h-[36px] px-2.5 inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {LEVEL_SLOTS.map(slot => {
              const meta = LEVEL_META[slot];
              const isDark = theme === 'dark';
              const swatch =
                CURATED_LEVEL_SWATCHES.find(s => s.id === levelColors[slot]) ||
                CURATED_LEVEL_SWATCHES[meta.slotNum - 1];
              const tone = isDark ? swatch.dark : swatch.light;
              const isActive = activeLevelSlot === slot;
              return (
                <button
                  key={slot}
                  type="button"
                  data-testid={`level-swatch-${slot}`}
                  aria-pressed={isActive}
                  onClick={() => setActiveLevelSlot(prev => (prev === slot ? null : slot))}
                  className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-left transition cursor-pointer flex items-center gap-2 ${
                    isActive
                      ? 'ring-2 ring-indigo-500/40 border-indigo-400'
                      : 'border-slate-200/80 dark:border-zinc-700/80'
                  }`}
                  style={{ backgroundColor: tone.tint, color: tone.ink }}
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/10"
                    style={{ backgroundColor: tone.dot }}
                  />
                  <span className="min-w-0 leading-tight">
                    <span className="block text-[11px] font-bold truncate">
                      {slot} · {meta.longLabel}
                    </span>
                    <span className="block text-[10px] opacity-80 truncate">
                      {meta.eisenhowerWord}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {activeLevelSlot && (
            <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 space-y-2">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                Choose colour for {activeLevelSlot} ({LEVEL_META[activeLevelSlot].longLabel} / {LEVEL_META[activeLevelSlot].eisenhowerWord})
              </div>
              <div className="flex flex-wrap gap-2">
                {CURATED_LEVEL_SWATCHES.map(sw => {
                  const selected = levelColors[activeLevelSlot] === sw.id;
                  const tone = theme === 'dark' ? sw.dark : sw.light;
                  return (
                    <button
                      key={sw.id}
                      type="button"
                      data-testid={`level-palette-${sw.id}`}
                      aria-label={sw.name}
                      aria-pressed={selected}
                      onClick={() => {
                        setLevelColor(activeLevelSlot, sw.id);
                        haptics.select();
                      }}
                      className={`min-h-[36px] px-2.5 inline-flex items-center gap-1.5 rounded-full border text-xs font-semibold cursor-pointer ${
                        selected ? 'ring-2 ring-indigo-500/50 border-indigo-500' : 'border-slate-200 dark:border-zinc-700'
                      }`}
                      style={{ backgroundColor: tone.tint, color: tone.ink }}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: tone.dot }}
                      />
                      <span>{sw.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Group 3: App Logo Selector (9 Color Themes) */}
      <div className="space-y-1.5">
        <div className="text-xs font-medium text-slate-500 dark:text-zinc-400 px-3">
          App logo
        </div>

        <div className="rounded-[22px] bg-white dark:bg-zinc-900 border border-[#E5E7EB]/80 dark:border-zinc-800/90 overflow-hidden p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[15px] font-medium text-slate-900 dark:text-zinc-100">
                Choose icon style
              </div>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Updates sidebar, lock screen &amp; browser tab icon
              </p>
            </div>
            <span className="text-[13px] font-medium text-slate-500 dark:text-zinc-400 shrink-0">
              {activeLogoLabel}
            </span>
          </div>

          <div
            role="radiogroup"
            aria-label="App logo style"
            className="grid grid-cols-3 gap-2.5 sm:gap-3"
          >
            {APP_LOGO_OPTIONS.map((opt) => {
              const isSelected = appLogo === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => handleSelectAppLogo(opt.id, opt.label)}
                  className={`group relative flex flex-col items-center gap-2 py-3 px-2 rounded-[20px] border transition cursor-pointer active:scale-[0.97] ${
                    isSelected
                      ? 'bg-slate-50 dark:bg-zinc-800/90 border-[#4F46E5] ring-2 ring-[#4F46E5]/20'
                      : 'bg-slate-50/60 dark:bg-zinc-800/40 border-slate-200/70 dark:border-zinc-800 hover:bg-slate-100/80 dark:hover:bg-zinc-800/75'
                  }`}
                >
                  <div className="relative">
                    <JivanLogoMark
                      withFrame
                      variant={opt.id}
                      className="w-14 h-14 sm:w-16 sm:h-16 drop-shadow-xs transition-transform duration-150 group-hover:scale-[1.04]"
                    />
                    {isSelected && (
                      <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-[#4F46E5] text-white flex items-center justify-center shadow-sm ring-2 ring-white dark:ring-zinc-900">
                        <Check className="w-3 h-3 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-xs leading-tight tracking-tight ${
                      isSelected
                        ? 'font-semibold text-slate-900 dark:text-white'
                        : 'font-medium text-slate-600 dark:text-zinc-300'
                    }`}
                  >
                    {opt.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
