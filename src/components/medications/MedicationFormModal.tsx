import React, { useState, useEffect } from 'react';
import {
  Pill,
  Droplet,
  Syringe,
  Wind,
  Calendar,
  Bell,
  BellOff,
  AlarmClock,
  Volume2,
  Package,
  Plus,
  Trash2,
  Check,
  Sparkles,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  Medication,
  MedicationFrequency,
  DoseSchedule,
  ReminderType,
  NotificationDisplayStyle,
} from '../../types';
import { useAppSelector, useAppActions } from '../../context/AppContext';
import {
  UnifiedFormModal,
  NotificationStyleSelector,
} from '../common/FormPrimitives';
import {
  computeDefaultMinDoseGapMinutes,
  formatMinutesCompact,
} from '../../utils/medicationSchedule';
import { buildMedicationPayload } from '../../utils/medicationStats';
import { formatLocalDate } from '../../utils/date';
import { SoftCard, StitchChip, DashedDivider } from '../../ui';
import { useUiMode } from '../../ui/uiMode';
import { haptics } from '../../utils/haptics';

const getTodayStr = () => formatLocalDate(new Date());

const MED_PRESETS: {
  name: string;
  dosage: string;
  instructions: string;
  iconType: Medication['iconType'];
  color: string;
}[] = [
  { name: 'Vitamin D3', dosage: '60000 IU', instructions: 'After food', iconType: 'capsule', color: '#f59e0b' },
  { name: 'Omega 3', dosage: '1000 mg', instructions: 'With meal', iconType: 'capsule', color: '#0ea5e9' },
  { name: 'Multivitamin', dosage: '1 tablet', instructions: 'After food', iconType: 'pill', color: '#10b981' },
  { name: 'Magnesium', dosage: '400 mg', instructions: 'Before sleep', iconType: 'pill', color: '#8b5cf6' },
];

const MED_COLORS = [
  '#3b82f6',
  '#6366f1',
  '#8b5cf6',
  '#ec4899',
  '#f59e0b',
  '#10b981',
  '#0ea5e9',
  '#ef4444',
];

const ICON_OPTIONS: { id: Medication['iconType']; label: string }[] = [
  { id: 'pill', label: 'Tablet' },
  { id: 'capsule', label: 'Capsule' },
  { id: 'drop', label: 'Drops' },
  { id: 'injection', label: 'Injection' },
  { id: 'inhaler', label: 'Inhaler' },
];

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const FREQ_OPTIONS: { id: MedicationFrequency; label: string }[] = [
  { id: 'daily', label: 'Once Daily' },
  { id: 'twice_daily', label: 'Twice Daily' },
  { id: 'thrice_daily', label: '3x Daily' },
  { id: 'alternate_days', label: 'Every 2 Days' },
  { id: 'every_3_days', label: 'Every 3 Days' },
  { id: 'weekly_days', label: 'Specific Days' },
  { id: 'weekly', label: 'Once Weekly' },
  { id: 'as_needed', label: 'As Needed (PRN)' },
];

const WIZARD_STEPS = [
  { id: 0, label: 'Name' },
  { id: 1, label: 'Schedule' },
  { id: 2, label: 'Times' },
  { id: 3, label: 'Reminders' },
  { id: 4, label: 'Stock' },
  { id: 5, label: 'Review' },
] as const;

export const MedIconRenderer: React.FC<{
  icon: Medication['iconType'];
  className?: string;
}> = ({ icon, className = 'w-4 h-4' }) => {
  switch (icon) {
    case 'drop':
      return <Droplet className={className} />;
    case 'injection':
      return <Syringe className={className} />;
    case 'inhaler':
      return <Wind className={className} />;
    case 'pill':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
        >
          <circle cx="12" cy="12" r="8.5" />
          <line x1="6.3" y1="17.7" x2="17.7" y2="6.3" />
        </svg>
      );
    case 'capsule':
    default:
      return <Pill className={className} />;
  }
};

export interface MedicationFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingMed?: Medication | null;
}

export const MedicationFormModal: React.FC<MedicationFormModalProps> = React.memo(({
  isOpen,
  onClose,
  editingMed = null,
}) => {
  useAppSelector(s => s.theme);
  const { isMinimal } = useUiMode();
  const { addMedication, updateMedication, deleteMedication, soundEngine } = useAppActions();

  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [dosage, setDosage] = useState('1 tablet');
  const [instructions, setInstructions] = useState('After food');
  const [frequency, setFrequency] = useState<MedicationFrequency>('daily');
  const [customDays, setCustomDays] = useState<string[]>(['Mon', 'Wed', 'Fri']);
  const [schedules, setSchedules] = useState<DoseSchedule[]>([
    { time: '08:00', label: 'Morning Dose', reminderType: 'notification' },
  ]);
  const [color, setColor] = useState('#3b82f6');
  const [iconType, setIconType] = useState<Medication['iconType']>('pill');
  const [totalPills, setTotalPills] = useState(30);
  const [remainingPills, setRemainingPills] = useState(30);
  const [refillThreshold, setRefillThreshold] = useState(7);
  const [startDate, setStartDate] = useState(getTodayStr());
  const [endDate, setEndDate] = useState('');
  const [reminderType, setReminderType] = useState<ReminderType>('notification');
  const [notificationStyle, setNotificationStyle] = useState<NotificationDisplayStyle>(
    'normal_panel'
  );
  const [repeatUntilTaken, setRepeatUntilTaken] = useState<boolean>(false);
  const [repeatIntervalMinutes, setRepeatIntervalMinutes] = useState<5 | 10 | 15>(10);
  const [minDoseGapInput, setMinDoseGapInput] = useState<string>('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setStep(0);
    if (editingMed) {
      setName(editingMed.name);
      setDosage(editingMed.dosage || '1 tablet');
      setInstructions(editingMed.instructions || 'After food');
      setFrequency(editingMed.frequency || 'daily');
      setCustomDays(editingMed.customDays || ['Mon', 'Wed', 'Fri']);
      setSchedules(
        editingMed.schedules?.length
          ? editingMed.schedules
          : [{ time: '08:00', label: 'Morning Dose', reminderType: 'notification' }]
      );
      setColor(editingMed.color || '#3b82f6');
      setIconType(editingMed.iconType || 'pill');
      setTotalPills(editingMed.totalPills ?? 30);
      setRemainingPills(editingMed.remainingPills ?? 30);
      setRefillThreshold(editingMed.refillThreshold ?? 7);
      setStartDate(editingMed.startDate || getTodayStr());
      setEndDate(editingMed.endDate || '');
      setReminderType(editingMed.reminderType || 'notification');
      setNotificationStyle(editingMed.notificationStyle || 'normal_panel');
      setRepeatUntilTaken(Boolean(editingMed.repeatUntilTaken));
      setRepeatIntervalMinutes(
        editingMed.repeatIntervalMinutes === 5 ||
          editingMed.repeatIntervalMinutes === 15 ||
          editingMed.repeatIntervalMinutes === 10
          ? editingMed.repeatIntervalMinutes
          : 10
      );
      setMinDoseGapInput(
        typeof editingMed.minDoseGapMinutes === 'number' && Number.isFinite(editingMed.minDoseGapMinutes)
          ? String(editingMed.minDoseGapMinutes)
          : ''
      );
    } else {
      setName('');
      setDosage('1 tablet');
      setInstructions('After food');
      setFrequency('daily');
      setCustomDays(['Mon', 'Wed', 'Fri']);
      setSchedules([{ time: '08:00', label: 'Morning Dose', reminderType: 'notification' }]);
      setColor('#3b82f6');
      setIconType('pill');
      setTotalPills(30);
      setRemainingPills(30);
      setRefillThreshold(7);
      setStartDate(getTodayStr());
      setEndDate('');
      setReminderType('notification');
      setNotificationStyle('normal_panel');
      setRepeatUntilTaken(false);
      setRepeatIntervalMinutes(10);
      setMinDoseGapInput('');
    }
    setConfirmDelete(false);
  }, [isOpen, editingMed]);

  const handleFrequencyChange = (freq: MedicationFrequency) => {
    setFrequency(freq);
    if (freq === 'daily') {
      setSchedules([{ time: '08:00', label: 'Morning Dose', reminderType }]);
    } else if (freq === 'twice_daily') {
      setSchedules([
        { time: '08:00', label: 'Morning Dose', reminderType },
        { time: '20:00', label: 'Evening Dose', reminderType },
      ]);
    } else if (freq === 'thrice_daily') {
      setSchedules([
        { time: '08:00', label: 'Morning Dose', reminderType },
        { time: '14:00', label: 'Afternoon Dose', reminderType },
        { time: '20:00', label: 'Night Dose', reminderType },
      ]);
    } else if (freq === 'as_needed') {
      setSchedules([]);
    }
  };

  const applyCourseDaysPreset = (days: number) => {
    const base = startDate ? new Date(`${startDate}T00:00:00`) : new Date();
    base.setDate(base.getDate() + days);
    const yyyy = base.getFullYear();
    const mm = String(base.getMonth() + 1).padStart(2, '0');
    const dd = String(base.getDate()).padStart(2, '0');
    setEndDate(`${yyyy}-${mm}-${dd}`);
  };

  const handleSave = () => {
    if (!name.trim()) {
      setStep(0);
      return;
    }
    const payload = buildMedicationPayload(
      {
        name,
        dosage,
        instructions,
        frequency,
        customDays,
        schedules,
        color,
        iconType,
        totalPills,
        remainingPills,
        refillThreshold,
        startDate,
        endDate,
        reminderType,
        notificationStyle,
        repeatUntilTaken,
        repeatIntervalMinutes,
        minDoseGapInput,
        todayStr: getTodayStr(),
      },
      editingMed
    );

    haptics.success();
    if (editingMed) {
      updateMedication({
        ...editingMed,
        ...payload,
      });
    } else {
      addMedication(payload);
    }
    onClose();
  };

  const handleTestMedAlert = () => {
    const activeType = reminderType === 'none' ? 'notification' : reminderType;
    if (activeType === 'alarm') {
      soundEngine.playAlarmChime('urgent');
    } else {
      soundEngine.playSuccessChime();
    }
    if (notificationStyle === 'normal_panel' && activeType !== 'alarm') {
      window.dispatchEvent(
        new CustomEvent('jivanos_push_toast', {
          detail: {
            title: `💊 Phone Panel Preview: ${name || 'Medication'}`,
            body: `${dosage} · ${instructions} (Delivered to phone notification panel)`,
            category: 'medication',
            sound: 'medication',
          },
        })
      );
      return;
    }
    window.dispatchEvent(
      new CustomEvent('jivanos_trigger_alarm', {
        detail: {
          id: `test_med_${Date.now()}`,
          source: 'medication',
          title: `Time for ${name || 'Medication'}`,
          subtitle: `${dosage} · ${instructions}`,
          reminderType: activeType,
          notificationStyle,
          forcePreview: true,
        },
      })
    );
  };

  const freqLabelMap: Record<MedicationFrequency, string> = {
    daily: 'Once Daily',
    twice_daily: 'Twice Daily',
    thrice_daily: '3x Daily',
    alternate_days: 'Every 2 Days',
    every_3_days: 'Every 3 Days',
    every_4_days: 'Every 4 Days',
    every_5_days: 'Every 5 Days',
    every_6_days: 'Every 6 Days',
    weekly_days: `Specific Days (${customDays.join(', ')})`,
    weekly: 'Once Weekly',
    as_needed: 'As Needed (PRN)',
    custom_dates: 'Custom Dates',
  };

  const defaultGapMinutes = computeDefaultMinDoseGapMinutes({
    frequency,
    schedules,
  });

  const canAdvance = step !== 0 || name.trim().length > 0;
  const isLastStep = step === WIZARD_STEPS.length - 1;

  return (
    <UnifiedFormModal
      isOpen={isOpen}
      onClose={onClose}
      title={editingMed ? 'Edit Medication' : 'New Medication'}
      headerShape="cookie9"
      headerIcon={<MedIconRenderer icon={iconType} className="w-4 h-4" />}
      accentColor={color}
      footer={
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {editingMed && step === 0 ? (
              confirmDelete ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      deleteMedication(editingMed.id);
                      onClose();
                    }}
                    className="min-h-[48px] px-3.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer transition-colors inline-flex items-center justify-center"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[48px] px-3 rounded-full bg-[#eff2f9] dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-xs font-semibold cursor-pointer inline-flex items-center justify-center"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="min-h-[48px] px-3.5 rounded-full font-bold text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <Trash2 size={13.5} />
                  <span>Delete</span>
                </button>
              )
            ) : step > 0 ? (
              <button
                type="button"
                onClick={() => {
                  haptics.select();
                  setStep(s => Math.max(0, s - 1));
                }}
                className="min-h-[48px] px-4 rounded-full text-xs font-bold text-zinc-700 dark:text-zinc-200 bg-[#eff2f9] dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer inline-flex items-center justify-center gap-1"
              >
                <ChevronLeft size={14} />
                <span>Back</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[48px] px-4 rounded-full text-xs font-bold text-zinc-600 dark:text-zinc-400 hover:bg-[#eff2f9] dark:hover:bg-zinc-800 transition-colors cursor-pointer inline-flex items-center justify-center"
              >
                Cancel
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto shrink-0">
            {editingMed && !isLastStep && (
              <button
                type="button"
                onClick={handleSave}
                disabled={!name.trim()}
                className="min-h-[48px] px-4 rounded-full text-xs font-bold bg-emerald-600/12 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600/20 disabled:opacity-40 cursor-pointer inline-flex items-center justify-center"
              >
                Save
              </button>
            )}

            {isLastStep ? (
              <button
                type="button"
                onClick={handleSave}
                disabled={!name.trim()}
                className="min-h-[48px] px-5 rounded-full bg-indigo-600 hover:bg-indigo-500 active:scale-95 disabled:opacity-40 text-white text-xs font-bold shadow-sm transition-[transform,opacity,background-color,border-color,color,box-shadow] cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                <Check size={14} className="stroke-[2.5]" />
                <span>{editingMed ? 'Save Changes' : 'Save Medication'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (!canAdvance) return;
                  haptics.select();
                  setStep(s => Math.min(WIZARD_STEPS.length - 1, s + 1));
                }}
                disabled={!canAdvance}
                className="min-h-[48px] px-5 rounded-full bg-indigo-600 hover:bg-indigo-500 active:scale-95 disabled:opacity-40 text-white text-xs font-bold shadow-sm transition-[transform,opacity,background-color,border-color,color,box-shadow] cursor-pointer inline-flex items-center justify-center gap-1"
              >
                <span>Next</span>
                <ChevronRight size={14} />
              </button>
            )}
          </div>
        </div>
      }
    >
      {/* Step-by-step progress strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1" role="tablist" aria-label="Medication setup steps">
        {WIZARD_STEPS.map(ws => {
          const active = step === ws.id;
          const completed = ws.id < step;
          return (
            <StitchChip
              key={ws.id}
              active={active}
              tone={completed && !active ? 'sage' : 'lavender'}
              onClick={() => {
                if (editingMed || ws.id <= step || name.trim().length > 0) {
                  setStep(ws.id);
                }
              }}
              aria-current={active ? 'step' : undefined}
              className="px-2.5 py-1 text-[11px] shrink-0"
            >
              <span>{ws.id + 1}. {ws.label}</span>
            </StitchChip>
          );
        })}
      </div>

      {/* STEP 1: Name & Strength */}
      {step === 0 && (
        <div className="space-y-3">
          <SoftCard tone={isMinimal ? 'default' : 'lavender'} className="p-3.5 space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="med-step-name" className="text-[11px] font-bold text-[var(--jivan-muted)] block">
                Medication name *
              </label>
              <input
                id="med-step-name"
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="e.g. Vitamin D3, Metformin..."
                className="w-full min-h-[48px] px-3.5 rounded-2xl bg-[var(--jivan-surface)] border border-[var(--jivan-border)] text-sm font-bold text-[var(--jivan-ink)] focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label htmlFor="med-step-dosage" className="text-[11px] font-bold text-[var(--jivan-muted)] block">
                  Strength / Dosage
                </label>
                <input
                  id="med-step-dosage"
                  type="text"
                  value={dosage}
                  onChange={e => setDosage(e.target.value)}
                  placeholder="e.g. 500 mg"
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--jivan-surface)] border border-[var(--jivan-border)] text-xs font-bold text-[var(--jivan-ink)] focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="med-step-instructions" className="text-[11px] font-bold text-[var(--jivan-muted)] block">
                  Instructions
                </label>
                <input
                  id="med-step-instructions"
                  type="text"
                  value={instructions}
                  onChange={e => setInstructions(e.target.value)}
                  placeholder="After food"
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--jivan-surface)] border border-[var(--jivan-border)] text-xs font-bold text-[var(--jivan-ink)] focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
              </div>
            </div>
          </SoftCard>

          {!editingMed && (
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-[var(--jivan-muted)] flex items-center gap-1 px-0.5">
                <Sparkles className="w-3 h-3 text-amber-500" />
                Quick presets
              </span>
              <div className="flex flex-wrap gap-1.5">
                {MED_PRESETS.map(p => (
                  <button
                    key={p.name}
                    type="button"
                    onClick={() => {
                      setName(p.name);
                      setDosage(p.dosage);
                      setInstructions(p.instructions);
                      setIconType(p.iconType);
                      setColor(p.color);
                      haptics.select();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-full bg-[var(--jivan-surface)] border border-[var(--jivan-border)] text-xs font-bold text-[var(--jivan-ink)] hover:border-indigo-400 cursor-pointer"
                  >
                    <span style={{ color: p.color }}>
                      <MedIconRenderer icon={p.iconType} className="w-3.5 h-3.5" />
                    </span>
                    <span>{p.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <span className="text-[11px] font-bold text-[var(--jivan-muted)] block px-0.5">Form &amp; Accent</span>
            <div className="flex flex-wrap gap-1.5">
              {ICON_OPTIONS.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setIconType(opt.id)}
                  className={`inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-full text-xs font-bold border cursor-pointer transition-colors ${
                    iconType === opt.id
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-[var(--jivan-surface)] text-[var(--jivan-ink)] border-[var(--jivan-border)]'
                  }`}
                >
                  <MedIconRenderer icon={opt.id} className="w-3.5 h-3.5" />
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 pt-1">
              {MED_COLORS.map(c => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Color ${c}`}
                  onClick={() => setColor(c)}
                  className={`w-7 h-7 rounded-full cursor-pointer transition-transform ${
                    color === c ? 'scale-110 ring-2 ring-offset-2 ring-indigo-500' : ''
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* STEP 2: Schedule / Frequency */}
      {step === 1 && (
        <div className="space-y-3">
          <span className="text-xs font-bold text-[var(--jivan-ink)] block">
            How often do you take {name || 'this medication'}?
          </span>
          <div className="grid grid-cols-2 gap-2">
            {FREQ_OPTIONS.map(opt => {
              const active = frequency === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    handleFrequencyChange(opt.id);
                    haptics.select();
                  }}
                  className={`min-h-[48px] px-3 rounded-2xl text-xs font-bold border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-[var(--jivan-surface)] text-[var(--jivan-ink)] border-[var(--jivan-border)] hover:border-indigo-400'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {frequency === 'weekly_days' && (
            <div className="space-y-1.5 pt-1">
              <span className="text-[11px] font-bold text-[var(--jivan-muted)] block">
                Pick days of the week
              </span>
              <div className="flex flex-wrap gap-1.5">
                {WEEK_DAYS.map(day => {
                  const selected = customDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => {
                        setCustomDays(prev =>
                          prev.includes(day)
                            ? prev.length > 1
                              ? prev.filter(d => d !== day)
                              : prev
                            : [...prev, day]
                        );
                      }}
                      className={`min-w-[46px] min-h-[44px] px-2.5 rounded-full text-xs font-bold border cursor-pointer ${
                        selected
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-[var(--jivan-surface)] text-[var(--jivan-ink)] border-[var(--jivan-border)]'
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* STEP 3: Dose Times */}
      {step === 2 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--jivan-ink)]">
              Dose Times ({schedules.length})
            </span>
            <button
              type="button"
              onClick={() =>
                setSchedules(prev => [
                  ...prev,
                  { time: '14:00', label: `Dose ${prev.length + 1}`, reminderType },
                ])
              }
              className="inline-flex items-center gap-1 px-3 min-h-[40px] rounded-full bg-indigo-600 text-white text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Time</span>
            </button>
          </div>

          {schedules.length === 0 ? (
            <SoftCard tone="butter" className="p-4 text-xs text-[var(--jivan-ink)]">
              As needed (PRN) medications don&apos;t require fixed times. Tap <strong>Add Time</strong> if you want a reminder slot.
            </SoftCard>
          ) : (
            <div className="space-y-2">
              {schedules.map((s, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2 p-2.5 rounded-2xl bg-[var(--jivan-surface)] border border-[var(--jivan-border)]"
                >
                  <input
                    type="time"
                    value={s.time}
                    onChange={e =>
                      setSchedules(prev =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, time: e.target.value } : item
                        )
                      )
                    }
                    className="min-h-[44px] px-2.5 rounded-xl bg-[var(--jivan-surface-2)] font-mono text-xs font-bold text-[var(--jivan-ink)]"
                  />
                  <input
                    type="text"
                    value={s.label}
                    onChange={e =>
                      setSchedules(prev =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, label: e.target.value } : item
                        )
                      )
                    }
                    placeholder="Label"
                    className="flex-1 min-w-0 min-h-[44px] px-2.5 rounded-xl bg-[var(--jivan-surface-2)] text-xs font-semibold text-[var(--jivan-ink)]"
                  />
                  <button
                    type="button"
                    aria-label="Remove dose time"
                    onClick={() =>
                      setSchedules(prev => prev.filter((_, i) => i !== idx))
                    }
                    className="w-10 h-10 rounded-full flex items-center justify-center text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* STEP 4: Reminder Style + Persistent Again-Reminders (Part 2) */}
      {step === 3 && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'none', label: 'Silent', icon: BellOff },
                { id: 'notification', label: 'Notification', icon: Bell },
                { id: 'alarm', label: 'Alarm', icon: AlarmClock },
              ] as const
            ).map(opt => {
              const Icon = opt.icon;
              const active = reminderType === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setReminderType(opt.id);
                    haptics.select();
                  }}
                  className={`min-h-[56px] px-2 rounded-2xl border flex flex-col items-center justify-center gap-1 text-xs font-bold cursor-pointer transition-colors ${
                    active
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-[var(--jivan-surface)] text-[var(--jivan-ink)] border-[var(--jivan-border)]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          {reminderType !== 'none' && (
            <div className="space-y-3">
              <NotificationStyleSelector
                value={notificationStyle}
                onChange={setNotificationStyle}
              />

              {/* Persistent repeat-until-taken (Part 2) */}
              <SoftCard tone={isMinimal ? 'default' : 'peach'} className="p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-[var(--jivan-ink)] block">
                      Keep reminding until taken
                    </span>
                    <span className="text-[11px] text-[var(--jivan-muted)] block">
                      Gentle follow-up reminders if a dose stays unticked.
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={repeatUntilTaken}
                    onClick={() => setRepeatUntilTaken(v => !v)}
                    className={`min-w-[52px] min-h-[32px] px-1 rounded-full transition-colors cursor-pointer flex items-center shrink-0 ${
                      repeatUntilTaken ? 'bg-indigo-600 justify-end' : 'bg-zinc-300 dark:bg-zinc-700 justify-start'
                    }`}
                  >
                    <span className="w-6 h-6 rounded-full bg-white shadow-sm block" />
                  </button>
                </div>

                {repeatUntilTaken && (
                  <div className="flex items-center gap-1.5 pt-1">
                    {([5, 10, 15] as const).map(mins => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setRepeatIntervalMinutes(mins)}
                        className={`flex-1 min-h-[42px] rounded-full text-xs font-bold border cursor-pointer ${
                          repeatIntervalMinutes === mins
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-[var(--jivan-surface)] text-[var(--jivan-ink)] border-[var(--jivan-border)]'
                        }`}
                      >
                        Every {mins}m
                      </button>
                    ))}
                  </div>
                )}
              </SoftCard>

              <div className="space-y-1">
                <label htmlFor="med-min-gap" className="text-[11px] font-bold text-[var(--jivan-muted)] block">
                  Minimum safe dose gap (minutes, optional)
                </label>
                <input
                  id="med-min-gap"
                  type="number"
                  min={0}
                  value={minDoseGapInput}
                  onChange={e => setMinDoseGapInput(e.target.value)}
                  placeholder={`Default: ${formatMinutesCompact(defaultGapMinutes)}`}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--jivan-surface)] border border-[var(--jivan-border)] text-xs font-bold text-[var(--jivan-ink)] tabular-nums"
                />
              </div>

              <button
                type="button"
                onClick={handleTestMedAlert}
                className="w-full min-h-[44px] rounded-full bg-[var(--jivan-surface)] border border-[var(--jivan-border)] text-xs font-bold text-indigo-600 dark:text-indigo-400 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Preview Alert</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* STEP 5: Course Dates & Pill Count */}
      {step === 4 && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label htmlFor="med-start-date" className="text-[11px] font-bold text-[var(--jivan-muted)] flex items-center gap-1">
                <Calendar className="w-3 h-3" />
                Start Date
              </label>
              <input
                id="med-start-date"
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                className="w-full min-h-[44px] px-2.5 rounded-xl bg-[var(--jivan-surface)] border border-[var(--jivan-border)] text-xs font-bold text-[var(--jivan-ink)]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="med-end-date" className="text-[11px] font-bold text-[var(--jivan-muted)] block">
                End Date (optional)
              </label>
              <input
                id="med-end-date"
                type="date"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
                className="w-full min-h-[44px] px-2.5 rounded-xl bg-[var(--jivan-surface)] border border-[var(--jivan-border)] text-xs font-bold text-[var(--jivan-ink)]"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[5, 7, 10, 14, 30].map(d => (
              <button
                key={d}
                type="button"
                onClick={() => applyCourseDaysPreset(d)}
                className="px-3 min-h-[38px] rounded-full bg-[var(--jivan-surface)] border border-[var(--jivan-border)] text-[11px] font-bold text-[var(--jivan-ink)] cursor-pointer"
              >
                {d}d course
              </button>
            ))}
            {endDate && (
              <button
                type="button"
                onClick={() => setEndDate('')}
                className="px-3 min-h-[38px] rounded-full bg-rose-50 dark:bg-rose-950/40 text-[11px] font-bold text-rose-600 dark:text-rose-400 cursor-pointer"
              >
                Clear end
              </button>
            )}
          </div>

          <DashedDivider />

          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <label htmlFor="med-total-pills" className="text-[11px] font-bold text-[var(--jivan-muted)] flex items-center gap-1">
                <Package className="w-3 h-3" />
                Pack size
              </label>
              <input
                id="med-total-pills"
                type="number"
                min={1}
                value={totalPills}
                onChange={e => setTotalPills(Math.max(1, Number(e.target.value) || 1))}
                className="w-full min-h-[44px] px-2.5 rounded-xl bg-[var(--jivan-surface)] border border-[var(--jivan-border)] text-xs font-bold text-[var(--jivan-ink)] tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="med-rem-pills" className="text-[11px] font-bold text-[var(--jivan-muted)] block">
                In stock
              </label>
              <input
                id="med-rem-pills"
                type="number"
                min={0}
                value={remainingPills}
                onChange={e => setRemainingPills(Math.max(0, Number(e.target.value) || 0))}
                className="w-full min-h-[44px] px-2.5 rounded-xl bg-[var(--jivan-surface)] border border-[var(--jivan-border)] text-xs font-bold text-[var(--jivan-ink)] tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="med-refill-thresh" className="text-[11px] font-bold text-[var(--jivan-muted)] block">
                Refill alert ≤
              </label>
              <input
                id="med-refill-thresh"
                type="number"
                min={0}
                value={refillThreshold}
                onChange={e => setRefillThreshold(Math.max(0, Number(e.target.value) || 0))}
                className="w-full min-h-[44px] px-2.5 rounded-xl bg-[var(--jivan-surface)] border border-[var(--jivan-border)] text-xs font-bold text-[var(--jivan-ink)] tabular-nums"
              />
            </div>
          </div>
        </div>
      )}

      {/* STEP 6: Review */}
      {step === 5 && (
        <SoftCard tone={isMinimal ? 'default' : 'sage'} className={`p-4 space-y-2.5 ${!isMinimal ? 'border-dashed' : ''}`}>
          <div className="flex items-center gap-2.5">
            <span
              className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: `${color}1f`, color }}
            >
              <MedIconRenderer icon={iconType} className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h4 className="text-base font-extrabold text-[var(--jivan-ink)] truncate">
                {name.trim() || 'Untitled Medication'}
              </h4>
              <p className="text-xs text-[var(--jivan-muted)] truncate">
                {dosage.trim() || '1 dose'} · {instructions.trim() || 'As directed'}
              </p>
            </div>
          </div>

          <DashedDivider />

          <dl className="grid grid-cols-2 gap-y-2 gap-x-3 text-xs">
            <div>
              <dt className="text-[10.5px] font-bold text-[var(--jivan-muted)]">Schedule</dt>
              <dd className="font-bold text-[var(--jivan-ink)]">{freqLabelMap[frequency] || frequency}</dd>
            </div>
            <div>
              <dt className="text-[10.5px] font-bold text-[var(--jivan-muted)]">Times</dt>
              <dd className="font-bold text-[var(--jivan-ink)] tabular-nums">
                {schedules.length > 0 ? schedules.map(s => s.time).join(', ') : 'As needed'}
              </dd>
            </div>
            <div>
              <dt className="text-[10.5px] font-bold text-[var(--jivan-muted)]">Reminders</dt>
              <dd className="font-bold text-[var(--jivan-ink)] capitalize">
                {reminderType}
                {repeatUntilTaken ? ` · every ${repeatIntervalMinutes}m` : ''}
              </dd>
            </div>
            <div>
              <dt className="text-[10.5px] font-bold text-[var(--jivan-muted)]">Stock &amp; Course</dt>
              <dd className="font-bold text-[var(--jivan-ink)] tabular-nums">
                {remainingPills}/{totalPills} pills{endDate ? ` · ends ${endDate}` : ''}
              </dd>
            </div>
          </dl>
        </SoftCard>
      )}
    </UnifiedFormModal>
  );
});
