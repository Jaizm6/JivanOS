import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock, X, Check } from 'lucide-react';
import { haptics } from '../../utils/haptics';
import { usePresence } from '../../ui/motion';

/**
 * Normalizes flexible time inputs ("9:5", "09:00:00", "9:30 PM", "14:15")
 * into strict 24-hour "HH:MM" format, or returns "" if invalid/empty.
 */
export function normalizeTimeHHMM(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // 12-hour format e.g. "9:30 PM" or "12:05am"
  const m12 = trimmed.match(/^(\d{1,2}):(\d{1,2})(?::\d{1,2})?\s*(AM|PM)$/i);
  if (m12) {
    let h = parseInt(m12[1], 10);
    const min = parseInt(m12[2], 10);
    const ampm = m12[3].toUpperCase();
    if (isNaN(h) || isNaN(min) || h < 1 || h > 12 || min < 0 || min > 59) return '';
    if (h === 12) h = ampm === 'AM' ? 0 : 12;
    else if (ampm === 'PM') h += 12;
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }

  // 24-hour format e.g. "9:00", "09:30", "17:45:00"
  const m24 = trimmed.match(/^(\d{1,2}):(\d{1,2})(?::\d{1,2})?$/);
  if (m24) {
    const h = parseInt(m24[1], 10);
    const min = parseInt(m24[2], 10);
    if (isNaN(h) || isNaN(min) || h < 0 || h > 23 || min < 0 || min > 59) return '';
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }

  return '';
}

export function formatTime12hCompact(time24?: string | null): string {
  const norm = normalizeTimeHHMM(time24);
  if (!norm) return '';
  const [hStr, mStr] = norm.split(':');
  const h = parseInt(hStr, 10);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${ampm}`;
}

function splitTo12h(time24: string): { hour12: number; minute: number; ampm: 'AM' | 'PM' } {
  const norm = normalizeTimeHHMM(time24) || '09:00';
  const [hStr, mStr] = norm.split(':');
  const h = parseInt(hStr, 10);
  const minute = parseInt(mStr, 10);
  const ampm: 'AM' | 'PM' = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return { hour12, minute, ampm };
}

function combineFrom12h(hour12: number, minute: number, ampm: 'AM' | 'PM'): string {
  const clampedH = Math.max(1, Math.min(12, hour12));
  const clampedM = Math.max(0, Math.min(59, minute));
  let h24 = clampedH % 12;
  if (ampm === 'PM') h24 += 12;
  return `${String(h24).padStart(2, '0')}:${String(clampedM).padStart(2, '0')}`;
}

const MINUTE_PRESETS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

const QUICK_TIMES = [
  { label: '9:00 AM', value: '09:00' },
  { label: '12:00 PM', value: '12:00' },
  { label: '3:00 PM', value: '15:00' },
  { label: '6:00 PM', value: '18:00' },
  { label: '9:00 PM', value: '21:00' },
];

export interface TimePickerFieldProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  dialogTitle?: string;
  allowClear?: boolean;
  defaultOpenValue?: string;
  variant?: 'inline' | 'field';
  accentTone?: 'amber' | 'indigo' | 'orange';
  className?: string;
  testId?: string;
  ariaLabel?: string;
  disabled?: boolean;
}

export const TimePickerField: React.FC<TimePickerFieldProps> = ({
  value,
  onChange,
  label,
  placeholder = 'Set time',
  dialogTitle,
  allowClear = false,
  defaultOpenValue = '09:00',
  variant = 'inline',
  accentTone = 'amber',
  className = '',
  testId,
  ariaLabel,
  disabled = false,
}) => {
  const normalizedValue = normalizeTimeHHMM(value);
  const [open, setOpen] = useState(false);
  const { mounted: dialogMounted, state: dialogState, ref: dialogRef } = usePresence<HTMLDivElement>(
    open,
    'sheetUp'
  );

  const initialParts = useMemo(
    () => splitTo12h(normalizedValue || normalizeTimeHHMM(defaultOpenValue) || '09:00'),
    [normalizedValue, defaultOpenValue]
  );

  const [draftHour12, setDraftHour12] = useState<number>(initialParts.hour12);
  const [draftMinute, setDraftMinute] = useState<number>(initialParts.minute);
  const [draftAmPm, setDraftAmPm] = useState<'AM' | 'PM'>(initialParts.ampm);

  useEffect(() => {
    if (!open) return;
    const next = splitTo12h(normalizedValue || normalizeTimeHHMM(defaultOpenValue) || '09:00');
    setDraftHour12(next.hour12);
    setDraftMinute(next.minute);
    setDraftAmPm(next.ampm);
  }, [open, normalizedValue, defaultOpenValue]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  const draftValue24 = combineFrom12h(draftHour12, draftMinute, draftAmPm);
  const displayLabel = normalizedValue ? formatTime12hCompact(normalizedValue) : placeholder;

  const accentTextCls =
    accentTone === 'indigo'
      ? 'text-indigo-600 dark:text-indigo-400'
      : accentTone === 'orange'
        ? 'text-orange-600 dark:text-orange-400'
        : 'text-amber-600 dark:text-amber-400';

  const accentActiveBtnCls =
    accentTone === 'indigo'
      ? 'bg-indigo-600 text-white shadow-xs'
      : accentTone === 'orange'
        ? 'bg-orange-500 text-white shadow-xs'
        : 'bg-amber-500 text-white shadow-xs';

  const handleOpen = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (disabled) return;
    haptics.select();
    setOpen(true);
  };

  const handleCommit = (nextVal: string) => {
    const clean = normalizeTimeHHMM(nextVal);
    haptics.select();
    onChange(clean);
    setOpen(false);
  };

  const handleSetNow = () => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const next = splitTo12h(`${hh}:${mm}`);
    setDraftHour12(next.hour12);
    setDraftMinute(next.minute);
    setDraftAmPm(next.ampm);
    haptics.select();
  };

  const handleNativeChange = (raw: string) => {
    const clean = normalizeTimeHHMM(raw);
    if (!clean) return;
    const next = splitTo12h(clean);
    setDraftHour12(next.hour12);
    setDraftMinute(next.minute);
    setDraftAmPm(next.ampm);
  };

  const resolvedAriaLabel =
    ariaLabel || `${label || dialogTitle || 'Time'}: ${normalizedValue ? formatTime12hCompact(normalizedValue) : 'not set'}`;

  return (
    <>
      <button
        type="button"
        data-testid={testId}
        data-time-value={normalizedValue}
        disabled={disabled}
        onClick={handleOpen}
        aria-label={resolvedAriaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={
          variant === 'field'
            ? `w-full min-h-[42px] px-3 py-2 rounded-[14px] bg-[#f3f5fa] dark:bg-[#111116] hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70 flex items-center justify-between gap-2 text-xs font-mono font-bold text-zinc-900 dark:text-zinc-100 cursor-pointer touch-manipulation transition-colors disabled:opacity-50 ${className}`
            : `w-full min-h-[40px] flex items-center justify-between gap-1.5 px-3 py-2 rounded-[16px] cursor-pointer touch-manipulation transition-colors disabled:opacity-50 ${className}`
        }
      >
        {label ? (
          <span className={`text-[10px] font-extrabold uppercase tracking-wider shrink-0 ${accentTextCls}`}>
            {label}
          </span>
        ) : (
          <Clock size={13} className={`shrink-0 ${accentTextCls}`} />
        )}
        <span
          className={`inline-flex items-center gap-1 ml-auto font-mono text-xs font-bold tabular-nums whitespace-nowrap ${
            normalizedValue
              ? 'text-zinc-900 dark:text-zinc-100'
              : 'text-zinc-400 dark:text-zinc-500'
          }`}
        >
          <span>{displayLabel}</span>
          {label && <Clock size={12} className={`shrink-0 opacity-75 ${accentTextCls}`} />}
        </span>
      </button>

      {dialogMounted &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-unified-modal="true"
            data-testid="time-picker-backdrop"
            data-presence-state={dialogState}
            className={`fixed inset-0 z-[320] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 dark:bg-black/75 touch-manipulation transition-opacity duration-[220ms] ${
              dialogState === 'exiting' ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
            onClick={e => {
              e.stopPropagation();
              setOpen(false);
            }}
          >
            <div
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-label={dialogTitle || (label ? `Set ${label} Time` : 'Set Time')}
              data-testid="time-picker-dialog"
              onClick={e => e.stopPropagation()}
              className="w-full sm:max-w-sm bg-white dark:bg-[#141418] text-zinc-900 dark:text-zinc-100 rounded-t-[28px] sm:rounded-[28px] shadow-2xl ring-1 ring-black/[0.08] dark:ring-white/[0.1] overflow-hidden flex flex-col max-h-[90dvh] select-text"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-200/70 dark:border-zinc-800/80 shrink-0">
                <div className="flex items-center gap-2">
                  <Clock size={16} className={accentTextCls} />
                  <span className="text-sm font-extrabold tracking-tight">
                    {dialogTitle || (label ? `Set ${label} Time` : 'Set Time')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close time picker"
                  className="w-9 h-9 rounded-full flex items-center justify-center bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Scrollable Body */}
              <div className="p-4 space-y-4 overflow-y-auto overscroll-contain">
                {/* Big Readout + AM/PM + Native Input */}
                <div className="flex items-center justify-between gap-2 p-3 rounded-[20px] bg-[#f3f5fa] dark:bg-[#111116]">
                  <div className="flex flex-col">
                    <span
                      data-testid="time-picker-preview"
                      className="text-2xl font-mono font-extrabold tabular-nums tracking-tight"
                    >
                      {formatTime12hCompact(draftValue24)}
                    </span>
                    <span className="text-[11px] font-mono font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums">
                      24h: {draftValue24}
                    </span>
                  </div>

                  <div className="inline-flex items-center p-1 rounded-full bg-white dark:bg-[#1b1b22] ring-1 ring-black/[0.06] dark:ring-white/[0.08]">
                    {(['AM', 'PM'] as const).map(period => (
                      <button
                        key={period}
                        type="button"
                        data-testid={`time-picker-ampm-${period}`}
                        onClick={() => {
                          haptics.select();
                          setDraftAmPm(period);
                        }}
                        className={`min-w-[44px] min-h-[36px] px-3 rounded-full text-xs font-extrabold cursor-pointer transition-colors ${
                          draftAmPm === period
                            ? accentActiveBtnCls
                            : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                      >
                        {period}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Quick Presets */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    data-testid="time-picker-now"
                    onClick={handleSetNow}
                    className="min-h-[34px] px-2.5 py-1 rounded-full text-[11px] font-bold bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 cursor-pointer"
                  >
                    Now
                  </button>
                  {QUICK_TIMES.map(qt => (
                    <button
                      key={qt.value}
                      type="button"
                      onClick={() => {
                        haptics.select();
                        const next = splitTo12h(qt.value);
                        setDraftHour12(next.hour12);
                        setDraftMinute(next.minute);
                        setDraftAmPm(next.ampm);
                      }}
                      className={`min-h-[34px] px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-colors tabular-nums ${
                        draftValue24 === qt.value
                          ? accentActiveBtnCls
                          : 'bg-[#f3f5fa] dark:bg-[#1b1b22] text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-700/70'
                      }`}
                    >
                      {qt.label}
                    </button>
                  ))}
                </div>

                {/* Hour Grid (1..12) */}
                <div>
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-1.5">
                    Hour
                  </div>
                  <div className="grid grid-cols-6 gap-1.5">
                    {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(h => (
                      <button
                        key={h}
                        type="button"
                        data-testid={`time-picker-hour-${h}`}
                        onClick={() => {
                          haptics.select();
                          setDraftHour12(h);
                        }}
                        className={`min-h-[40px] rounded-[12px] text-xs font-mono font-bold tabular-nums cursor-pointer transition-colors ${
                          draftHour12 === h
                            ? accentActiveBtnCls
                            : 'bg-[#f3f5fa] dark:bg-[#1b1b22] text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-700/70'
                        }`}
                      >
                        {h}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Minute Grid + Exact Minute Input */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                      Minute
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-semibold text-zinc-400">Exact:</span>
                      <input
                        type="number"
                        min={0}
                        max={59}
                        value={draftMinute}
                        aria-label="Exact minute"
                        data-testid="time-picker-exact-minute"
                        onChange={e => {
                          const parsed = parseInt(e.target.value, 10);
                          if (isNaN(parsed)) return;
                          setDraftMinute(Math.max(0, Math.min(59, parsed)));
                        }}
                        className="w-14 min-h-[30px] px-2 py-0.5 text-center font-mono text-xs font-bold tabular-nums rounded-[10px] bg-[#f3f5fa] dark:bg-[#1b1b22] text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700 outline-none select-text"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-6 gap-1.5">
                    {MINUTE_PRESETS.map(m => (
                      <button
                        key={m}
                        type="button"
                        data-testid={`time-picker-minute-${String(m).padStart(2, '0')}`}
                        onClick={() => {
                          haptics.select();
                          setDraftMinute(m);
                        }}
                        className={`min-h-[40px] rounded-[12px] text-xs font-mono font-bold tabular-nums cursor-pointer transition-colors ${
                          draftMinute === m
                            ? accentActiveBtnCls
                            : 'bg-[#f3f5fa] dark:bg-[#1b1b22] text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-700/70'
                        }`}
                      >
                        :{String(m).padStart(2, '0')}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Optional Native Type-In Input (synced both ways) */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800/80">
                  <label
                    htmlFor="jivanos-native-time-sync"
                    className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400"
                  >
                    Or type time (24h)
                  </label>
                  <input
                    id="jivanos-native-time-sync"
                    type="time"
                    value={draftValue24}
                    data-testid="time-picker-native-input"
                    onChange={e => handleNativeChange(e.target.value)}
                    className="min-h-[38px] px-2.5 py-1 rounded-[12px] bg-[#f3f5fa] dark:bg-[#1b1b22] border border-zinc-200 dark:border-zinc-700 font-mono text-xs font-bold tabular-nums text-zinc-900 dark:text-zinc-100 cursor-pointer select-text"
                  />
                </div>
              </div>

              {/* Footer */}
              <div className="flex items-center justify-between gap-2 px-4 py-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-zinc-200/70 dark:border-zinc-800/80 bg-zinc-50/80 dark:bg-[#18181e] shrink-0">
                <div className="flex items-center gap-2">
                  {allowClear && normalizedValue && (
                    <button
                      type="button"
                      data-testid="time-picker-clear"
                      onClick={() => handleCommit('')}
                      className="min-h-[44px] px-3.5 rounded-full text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="min-h-[44px] px-3.5 rounded-full text-xs font-bold text-zinc-600 dark:text-zinc-300 bg-zinc-200/70 dark:bg-zinc-800 hover:bg-zinc-300/70 dark:hover:bg-zinc-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>

                <button
                  type="button"
                  data-testid="time-picker-confirm"
                  onClick={() => handleCommit(draftValue24)}
                  className={`min-h-[44px] px-5 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${accentActiveBtnCls}`}
                >
                  <Check size={14} strokeWidth={2.75} />
                  <span>Set {formatTime12hCompact(draftValue24)}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
