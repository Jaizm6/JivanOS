import React, { useState, useEffect, useRef } from 'react';
import {
  Bell,
  Clock,
  Check,
  AlarmClock,
  X,
  Volume2,
  VolumeX,
  RotateCcw,
  Quote,
  Copy,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Layers,
  GripHorizontal,
  Minimize2,
  Maximize2,
  ExternalLink,
  PictureInPicture2,
  Repeat,
  Droplets,
  SkipForward,
  Pill,
} from 'lucide-react';
import { useAppSelector, useAppActions, shallowEqual } from '../../context/AppContext';
import {
  soundEngine,
  AlarmPopupStyle,
  NotificationDisplayStyle,
  PopupCardLayout,
} from '../../utils/audio';
import { formatLocalDate } from '../../utils/date';
import { showAndroidToast } from '../common/AndroidToast';

export interface ActiveAlarmData {
  id: string;
  source: 'task' | 'medication' | 'bill' | 'habit' | 'schedule' | 'water' | 'quote';
  title: string;
  subtitle?: string;
  dueTime?: string;
  scheduledTime?: string;
  dueDateLabel?: string;
  listLabel?: string;
  listIcon?: string;
  isRecurring?: boolean;
  reminderType: 'notification' | 'alarm';
  notificationStyle?: NotificationDisplayStyle;
  forcePreview?: boolean;
  rawId?: string;
  triggeredAtMs?: number;
}

interface CategoryActionProfile {
  primaryLabel: string;
  primaryShortLabel: string;
  skipLabel: string;
  snoozeMins: number[];
  doneToast: string;
  skipToast: string;
}

const getCategoryActions = (source: ActiveAlarmData['source']): CategoryActionProfile => {
  switch (source) {
    case 'medication':
      return {
        primaryLabel: 'Taken',
        primaryShortLabel: 'Taken',
        skipLabel: 'Skip Dose',
        snoozeMins: [5, 10, 15, 30],
        doneToast: 'Medication logged as taken',
        skipToast: 'Medication dose skipped',
      };
    case 'habit':
      return {
        primaryLabel: 'Done',
        primaryShortLabel: 'Done',
        skipLabel: 'Skip Today',
        snoozeMins: [5, 10, 15, 30, 60],
        doneToast: 'Habit completed for today',
        skipToast: 'Habit skipped for today',
      };
    case 'bill':
      return {
        primaryLabel: 'Mark Paid',
        primaryShortLabel: 'Paid',
        skipLabel: 'Skip',
        snoozeMins: [10, 30, 60],
        doneToast: 'Bill marked as paid',
        skipToast: 'Bill reminder skipped',
      };
    case 'water':
      return {
        primaryLabel: '+250 ml',
        primaryShortLabel: '+250ml',
        skipLabel: 'Skip',
        snoozeMins: [10, 15, 30, 60],
        doneToast: '+250 ml water logged',
        skipToast: 'Hydration reminder skipped',
      };
    case 'schedule':
      return {
        primaryLabel: 'Done',
        primaryShortLabel: 'Done',
        skipLabel: 'Skip',
        snoozeMins: [5, 10, 15, 30],
        doneToast: 'Timeline item completed',
        skipToast: 'Timeline item skipped',
      };
    case 'quote':
      return {
        primaryLabel: 'Got it',
        primaryShortLabel: 'Got it',
        skipLabel: 'Dismiss',
        snoozeMins: [10, 30, 60],
        doneToast: 'Saved for today',
        skipToast: 'Dismissed',
      };
    case 'task':
    default:
      return {
        primaryLabel: 'Done',
        primaryShortLabel: 'Done',
        skipLabel: 'Skip',
        snoozeMins: [5, 10, 15, 30, 60],
        doneToast: 'Task marked done',
        skipToast: 'Task moved to tomorrow',
      };
  }
};

type AlarmPiPSizeMode = 'extended' | 'compact' | 'mini';

export const ActiveAlarmBanner: React.FC = React.memo(() => {
  const { tasks, habits } = useAppSelector(
    s => ({ tasks: s.tasks, habits: s.habits }),
    shallowEqual
  );
  const {
    toggleTask,
    updateTask,
    toggleHabitDay,
    markBillPaid,
    toggleScheduleItem,
    logDose,
    addWater,
    recordAlarmHistory,
    setActiveTab,
    startPomodoro,
  } = useAppActions();

  const [activeAlerts, setActiveAlerts] = useState<ActiveAlarmData[]>([]);
  const [isMuted, setIsMuted] = useState(false);
  const [copiedQuoteId, setCopiedQuoteId] = useState<string | null>(null);
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
  const [alarmPopupStyle, setAlarmPopupStyle] = useState<AlarmPopupStyle>(() =>
    soundEngine.getNotificationDisplayStyle()
  );
  const [popupCardLayout, setPopupCardLayout] = useState<PopupCardLayout>(() =>
    soundEngine.getPopupCardLayout()
  );
  const [isIslandExpanded, setIsIslandExpanded] = useState<boolean>(true);

  // Floating PiP Alarm Card State
  const [pipMode, setPipMode] = useState<AlarmPiPSizeMode>('extended');
  const [activePipIndex, setActivePipIndex] = useState(0);
  const [pipPosition, setPipPosition] = useState<{ x: number; y: number }>(() => {
    if (typeof window !== 'undefined') {
      return {
        x: Math.max(12, window.innerWidth - 356),
        y: 76,
      };
    }
    return { x: 20, y: 76 };
  });
  const [isDraggingPip, setIsDraggingPip] = useState(false);
  const pipPositionRef = useRef(pipPosition);
  pipPositionRef.current = pipPosition;
  const pipDragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const pipDragRafRef = useRef<number | null>(null);
  const pipCardRef = useRef<HTMLDivElement>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const audioIntervalRef = useRef<any>(null);

  // Sync popup style preference
  useEffect(() => {
    const syncStyle = () => {
      setAlarmPopupStyle(soundEngine.getNotificationDisplayStyle());
      setPopupCardLayout(soundEngine.getPopupCardLayout());
    };
    window.addEventListener('jivanos_popup_style_changed', syncStyle);
    return () => window.removeEventListener('jivanos_popup_style_changed', syncStyle);
  }, []);

  // Listen for custom trigger events across the entire application (both Alarms and Scheduled Notifications)
  useEffect(() => {
    const handleTrigger = (e: CustomEvent<ActiveAlarmData>) => {
      const data = e.detail;
      if (!data || (data.reminderType !== 'alarm' && data.reminderType !== 'notification')) return;

      const resolvedStyle = soundEngine.resolveEffectiveDisplayStyle(
        data.notificationStyle,
        data.reminderType
      );

      // Play chime regardless of whether it's normal phone panel or popup
      soundEngine.resume();
      if (data.reminderType === 'alarm') {
        soundEngine.playAlarmChime();
      } else if (data.source === 'medication') {
        soundEngine.playPillChime();
      } else if (data.source === 'water' || data.source === 'habit') {
        soundEngine.playWaterChime();
      } else {
        soundEngine.playWaterDropNotification();
      }

      // CRITICAL: By default ('normal_panel'), normal notifications appear ONLY in the phone's notification panel
      // and Notification Drawer — NEVER forcing an in-app pop-up card unless the user chose a pop-up style!
      if (resolvedStyle === 'normal_panel' && data.reminderType !== 'alarm' && !data.forcePreview) {
        return;
      }

      const enriched: ActiveAlarmData = {
        ...data,
        notificationStyle:
          resolvedStyle === 'normal_panel' ? 'popup_card' : resolvedStyle,
        triggeredAtMs: data.triggeredAtMs || Date.now(),
      };

      setIsIslandExpanded(true);
      setActiveAlerts(prev => {
        if (prev.some(alert => alert.id === enriched.id)) return prev;
        if (
          enriched.rawId &&
          prev.some(
            alert =>
              alert.rawId === enriched.rawId &&
              alert.source === enriched.source &&
              alert.dueTime === enriched.dueTime
          )
        ) {
          return prev;
        }
        if (prev.some(alert => alert.title === enriched.title && alert.dueTime === enriched.dueTime)) return prev;
        return [...prev, enriched];
      });
    };

    window.addEventListener('jivanos_trigger_alarm' as any, handleTrigger);
    return () => {
      window.removeEventListener('jivanos_trigger_alarm' as any, handleTrigger);
    };
  }, []);

  // Live 1-second ticker for active alarm elapsed timer in PiP card
  useEffect(() => {
    if (activeAlerts.length === 0) return;
    const t = setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => clearInterval(t);
  }, [activeAlerts.length]);

  const hasLoopingAlarm = activeAlerts.some(a => a.reminderType === 'alarm');

  // Manage continuous audio ticker ONLY when there is at least one active alarm and not muted (STRICT ZERO VIBRATION)
  useEffect(() => {
    clearInterval(audioIntervalRef.current);
    if (hasLoopingAlarm && !isMuted) {
      audioIntervalRef.current = setInterval(() => {
        soundEngine.playAlarmChime();
      }, 4000);
    }
    return () => {
      clearInterval(audioIntervalRef.current);
    };
  }, [hasLoopingAlarm, isMuted]);

  // Keep PiP index in bounds when alerts change
  useEffect(() => {
    if (activePipIndex >= activeAlerts.length && activeAlerts.length > 0) {
      setActivePipIndex(activeAlerts.length - 1);
    }
  }, [activeAlerts.length, activePipIndex]);

  // Draggable PiP Pointer / Touch Handlers (120fps rAF + GPU translate3d)
  const handlePipPointerDown = (e: React.MouseEvent | React.TouchEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    setIsDraggingPip(true);
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    pipDragStartRef.current = {
      x: clientX - pipPositionRef.current.x,
      y: clientY - pipPositionRef.current.y,
    };
  };

  useEffect(() => {
    if (!isDraggingPip) return;

    const flushPipTransform = () => {
      pipDragRafRef.current = null;
      if (pipCardRef.current) {
        pipCardRef.current.style.transform = `translate3d(${pipPositionRef.current.x}px, ${pipPositionRef.current.y}px, 0) scale(1.02)`;
      }
    };

    const handleMove = (e: MouseEvent | TouchEvent) => {
      if ('touches' in e && e.cancelable) e.preventDefault();
      const clientX = 'touches' in e ? (e as TouchEvent).touches[0].clientX : (e as MouseEvent).clientX;
      const clientY = 'touches' in e ? (e as TouchEvent).touches[0].clientY : (e as MouseEvent).clientY;
      const cardWidth = pipCardRef.current?.offsetWidth || 320;
      const cardHeight = pipCardRef.current?.offsetHeight || 200;

      const maxX = Math.max(12, window.innerWidth - cardWidth - 12);
      const maxY = Math.max(12, window.innerHeight - cardHeight - 12);

      pipPositionRef.current = {
        x: Math.max(12, Math.min(maxX, clientX - pipDragStartRef.current.x)),
        y: Math.max(12, Math.min(maxY, clientY - pipDragStartRef.current.y)),
      };

      if (pipDragRafRef.current === null) {
        pipDragRafRef.current = window.requestAnimationFrame(flushPipTransform);
      }
    };

    const handleUp = () => {
      if (pipDragRafRef.current !== null) {
        window.cancelAnimationFrame(pipDragRafRef.current);
        pipDragRafRef.current = null;
      }
      setPipPosition(pipPositionRef.current);
      setIsDraggingPip(false);
    };

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    window.addEventListener('touchmove', handleMove, { passive: false });
    window.addEventListener('touchend', handleUp);

    return () => {
      if (pipDragRafRef.current !== null) {
        window.cancelAnimationFrame(pipDragRafRef.current);
        pipDragRafRef.current = null;
      }
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      window.removeEventListener('touchmove', handleMove);
      window.removeEventListener('touchend', handleUp);
    };
  }, [isDraggingPip]);

  const stopAudioIfEmpty = (remainingAlerts: ActiveAlarmData[]) => {
    if (!remainingAlerts.some(a => a.reminderType === 'alarm')) {
      clearInterval(audioIntervalRef.current);
    }
  };

  const handleDismiss = (
    id: string,
    status: 'dismissed' | 'completed' | 'snoozed' | 'skipped' = 'dismissed'
  ) => {
    const alert = activeAlerts.find(a => a.id === id);
    if (alert) {
      recordAlarmHistory({
        alarmId: alert.id,
        title: alert.title,
        subtitle: alert.subtitle,
        category: alert.source,
        status,
      });
    }
    setActiveAlerts(prev => {
      const updated = prev.filter(a => a.id !== id);
      stopAudioIfEmpty(updated);
      return updated;
    });
  };

  const handleDismissCategory = (source: string) => {
    activeAlerts.filter(a => a.source === source).forEach(alert => {
      recordAlarmHistory({
        alarmId: alert.id,
        title: alert.title,
        subtitle: alert.subtitle,
        category: alert.source,
        status: 'dismissed',
      });
    });
    setActiveAlerts(prev => {
      const updated = prev.filter(a => a.source !== source);
      stopAudioIfEmpty(updated);
      return updated;
    });
  };

  const getCurrentHHmm = () => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  };

  const handleSnooze = (id: string, minutes = 5) => {
    const alertToSnooze = activeAlerts.find(a => a.id === id);
    if (!alertToSnooze) return;

    handleDismiss(id, 'snoozed');
    const minsLabel = minutes === 60 ? '1h' : `${minutes}m`;

    if (alertToSnooze.source === 'task' && alertToSnooze.rawId) {
      window.dispatchEvent(
        new CustomEvent('jivanos_snooze_task', {
          detail: { taskId: alertToSnooze.rawId, minutes },
        })
      );
      return;
    }

    if (alertToSnooze.source === 'medication' && alertToSnooze.rawId) {
      logDose(
        alertToSnooze.rawId,
        alertToSnooze.scheduledTime || alertToSnooze.dueTime || getCurrentHHmm(),
        'snoozed'
      );
    }

    showAndroidToast(`Snoozed for ${minsLabel}`, 2200, 'default');
    const snoozedAlert: ActiveAlarmData = {
      ...alertToSnooze,
      id: `${alertToSnooze.id}_snz_${Date.now()}`,
      triggeredAtMs: Date.now() + minutes * 60 * 1000,
    };
    setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('jivanos_trigger_alarm', {
          detail: { ...snoozedAlert, triggeredAtMs: Date.now() },
        })
      );
    }, minutes * 60 * 1000);
  };

  const handleMarkAsDone = (alert: ActiveAlarmData) => {
    const actions = getCategoryActions(alert.source);
    if (alert.source === 'task' && alert.rawId) {
      toggleTask(alert.rawId);
    } else if (alert.source === 'medication' && alert.rawId) {
      logDose(
        alert.rawId,
        alert.scheduledTime || alert.dueTime || getCurrentHHmm(),
        'taken'
      );
    } else if (alert.source === 'habit' && alert.rawId) {
      toggleHabitDay(alert.rawId, formatLocalDate(new Date()));
    } else if (alert.source === 'bill' && alert.rawId) {
      markBillPaid(alert.rawId);
    } else if (alert.source === 'schedule' && alert.rawId) {
      toggleScheduleItem(alert.rawId);
    } else if (alert.source === 'water') {
      addWater(250, 'ml');
    }
    soundEngine.playWaterDropNotification();
    showAndroidToast(actions.doneToast, 2200, 'success');
    handleDismiss(alert.id, 'completed');
  };

  const handleSkip = (alert: ActiveAlarmData) => {
    const actions = getCategoryActions(alert.source);
    if (alert.source === 'medication' && alert.rawId) {
      logDose(
        alert.rawId,
        alert.scheduledTime || alert.dueTime || getCurrentHHmm(),
        'skipped'
      );
    } else if (alert.source === 'task' && alert.rawId) {
      const matchedTask = tasks.find(t => t.id === alert.rawId);
      if (matchedTask && !matchedTask.completed) {
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        updateTask({
          ...matchedTask,
          dueDate: formatLocalDate(tomorrow),
          lastDueRemindedAt: undefined,
        });
      }
    }
    showAndroidToast(actions.skipToast, 2200, 'default');
    handleDismiss(alert.id, 'skipped');
  };

  const handleJumpToItem = (alert: ActiveAlarmData) => {
    if (alert.source === 'task') {
      setActiveTab('tasks');
    } else if (alert.source === 'habit') {
      setActiveTab('habits');
    } else if (alert.source === 'medication') {
      setActiveTab('medications');
    } else if (alert.source === 'bill') {
      setActiveTab('bills');
    } else if (alert.source === 'schedule') {
      setActiveTab('planner');
    } else if (alert.source === 'water') {
      setActiveTab('medications');
    } else if (alert.source === 'quote') {
      setActiveTab('quotes');
    }
  };

  const toggleCategoryExpand = (source: string) => {
    setExpandedCategories(prev => {
      const current = prev[source] !== undefined ? prev[source] : (soundEngine.getStackExpandBehavior() === 'expanded');
      return {
        ...prev,
        [source]: !current,
      };
    });
  };

  if (activeAlerts.length === 0) return null;

  const sourceConfig: Record<string, { label: string; badge: string; reminderBadge: string; icon: React.ReactNode; color: string; accent: string }> = {
    task: {
      label: 'Tasks',
      badge: 'TASK ALARM',
      reminderBadge: 'TASK REMINDER',
      icon: <Check className="w-3.5 h-3.5" />,
      color: 'bg-indigo-600 text-white',
      accent: 'from-indigo-500/25 via-violet-500/15 to-transparent border-indigo-500/50',
    },
    medication: {
      label: 'Medications',
      badge: 'MEDICATION ALARM',
      reminderBadge: 'MED REMINDER',
      icon: <Pill className="w-3.5 h-3.5" />,
      color: 'bg-emerald-600 text-white',
      accent: 'from-emerald-500/25 via-teal-500/15 to-transparent border-emerald-500/50',
    },
    bill: {
      label: 'Bills & Finance',
      badge: 'BILL ALARM',
      reminderBadge: 'BILL REMINDER',
      icon: <Clock className="w-3.5 h-3.5" />,
      color: 'bg-amber-600 text-white',
      accent: 'from-amber-500/25 via-orange-500/15 to-transparent border-amber-500/50',
    },
    habit: {
      label: 'Daily Habits',
      badge: 'HABIT ALARM',
      reminderBadge: 'HABIT REMINDER',
      icon: <RotateCcw className="w-3.5 h-3.5" />,
      color: 'bg-purple-600 text-white',
      accent: 'from-purple-500/25 via-fuchsia-500/15 to-transparent border-purple-500/50',
    },
    schedule: {
      label: 'Timeline',
      badge: 'TIMELINE ALARM',
      reminderBadge: 'TIMELINE REMINDER',
      icon: <AlarmClock className="w-3.5 h-3.5" />,
      color: 'bg-blue-600 text-white',
      accent: 'from-blue-500/25 via-sky-500/15 to-transparent border-blue-500/50',
    },
    water: {
      label: 'Hydration',
      badge: 'HYDRATION ALARM',
      reminderBadge: 'HYDRATION REMINDER',
      icon: <Droplets className="w-3.5 h-3.5" />,
      color: 'bg-cyan-600 text-white',
      accent: 'from-cyan-500/25 via-sky-500/15 to-transparent border-cyan-500/50',
    },
    quote: {
      label: 'Daily Wisdom',
      badge: 'WISDOM ALARM',
      reminderBadge: 'DAILY WISDOM',
      icon: <Quote className="w-3.5 h-3.5" />,
      color: 'bg-amber-600 text-white',
      accent: 'from-amber-500/25 via-yellow-500/15 to-transparent border-amber-500/50',
    },
  };

  const snoozeOptions = soundEngine.getSnoozeOptions();

  const formatElapsedActive = (triggeredAtMs?: number) => {
    const start = triggeredAtMs || nowTick;
    const sec = Math.max(0, Math.floor((nowTick - start) / 1000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Helper to format 24h "09:00" into TickTick "9:00am - 9:20am" style range
  const formatTickTickScheduleLabel = (alert: ActiveAlarmData) => {
    if (alert.dueDateLabel) return alert.dueDateLabel;

    const matchedTask = alert.source === 'task' && alert.rawId ? tasks.find(t => t.id === alert.rawId) : undefined;
    const matchedHabit = alert.source === 'habit' && alert.rawId ? habits.find(h => h.id === alert.rawId) : undefined;

    const todayIso = formatLocalDate(new Date());
    const yesterdayDate = new Date();
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterdayIso = formatLocalDate(yesterdayDate);

    let dayPrefix = 'Today';
    const itemDueDate = matchedTask?.dueDate;
    if (itemDueDate) {
      if (itemDueDate === yesterdayIso) {
        dayPrefix = 'Yesterday';
      } else if (itemDueDate === todayIso) {
        dayPrefix = 'Today';
      } else {
        const parsed = new Date(`${itemDueDate}T00:00:00`);
        if (!isNaN(parsed.getTime())) {
          dayPrefix = parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        }
      }
    }

    const rawTime = alert.dueTime || matchedTask?.dueTime || matchedHabit?.reminderTime || '09:00';
    const to12h = (h: number, m: number) => {
      const ampm = h >= 12 ? 'pm' : 'am';
      const h12 = h % 12 === 0 ? 12 : h % 12;
      return `${h12}:${String(m).padStart(2, '0')}${ampm}`;
    };

    const match24 = rawTime.match(/^(\d{1,2}):(\d{2})$/);
    if (match24) {
      const startH = parseInt(match24[1], 10);
      const startM = parseInt(match24[2], 10);
      const durationMins = matchedTask?.durationMinutes || matchedHabit?.timerMinutes || 20;
      const totalEndMins = startH * 60 + startM + durationMins;
      const endH = Math.floor(totalEndMins / 60) % 24;
      const endM = totalEndMins % 60;
      return `${dayPrefix}, ${to12h(startH, startM)} - ${to12h(endH, endM)}`;
    }

    return `${dayPrefix}, ${rawTime}`;
  };

  const activeFocusAlert =
    activeAlerts[Math.min(activePipIndex, activeAlerts.length - 1)] || activeAlerts[0];
  const effectiveRenderStyle: NotificationDisplayStyle =
    activeFocusAlert?.notificationStyle && activeFocusAlert.notificationStyle !== 'normal_panel'
      ? activeFocusAlert.notificationStyle
      : alarmPopupStyle === 'dynamic_island'
        ? 'dynamic_island'
        : alarmPopupStyle === 'notification_alert' || alarmPopupStyle === 'classic_banner'
          ? 'notification_alert'
          : 'popup_card';

  // ============================================================================
  // MODE A: CAMERA i-LAND (DYNAMIC PILL) NOTIFICATION (dynamic_island)
  // Top-center pitch-black hardware camera island capsule that expands smoothly
  // ============================================================================
  if (effectiveRenderStyle === 'dynamic_island') {
    const currentAlert = activeFocusAlert;
    const cfg = sourceConfig[currentAlert.source] || sourceConfig.task;
    const catActions = getCategoryActions(currentAlert.source);
    const isAlarmAlert = currentAlert.reminderType === 'alarm';
    const elapsedStr = formatElapsedActive(currentAlert.triggeredAtMs);
    const scheduleLabel = formatTickTickScheduleLabel(currentAlert);

    return (
      <div
        data-no-drawer-swipe="true"
        className="fixed top-2 left-1/2 -translate-x-1/2 z-[99999] pointer-events-auto select-none animate-in slide-in-from-top-4 fade-in duration-200"
      >
        {!isIslandExpanded ? (
          /* Compact Camera Cutout Dynamic Pill */
          <div
            onClick={() => setIsIslandExpanded(true)}
            className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-full bg-[#050507] text-white border border-white/15 shadow-[0_14px_36px_rgba(0,0,0,0.85)] ring-1 ring-indigo-500/35 cursor-pointer hover:scale-[1.02] transition-transform min-w-[230px] max-w-[92vw]"
            title="Camera i-Land Dynamic Pill • Tap to expand actions"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${cfg.color}`}>
                {isAlarmAlert ? <AlarmClock className="w-3.5 h-3.5 animate-bounce" /> : cfg.icon}
              </span>
              <span className="text-xs font-bold text-white truncate max-w-[155px]">
                {currentAlert.title}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {/* Simulated Animated Waveform & Camera Cutout Dot */}
              <span className="inline-flex items-end gap-0.5 h-3">
                <span className="w-0.5 h-2 bg-indigo-400 rounded-full animate-pulse" />
                <span className="w-0.5 h-3 bg-emerald-400 rounded-full animate-pulse" />
                <span className="w-0.5 h-1.5 bg-sky-400 rounded-full animate-pulse" />
              </span>
              <span className="text-[10px] font-mono font-bold text-indigo-300 tabular-nums">
                {currentAlert.dueTime || elapsedStr}
              </span>
            </div>
          </div>
        ) : (
          /* Expanded Camera i-Land (Dynamic Pill) Capsule */
          <div className="w-[93vw] max-w-[385px] rounded-[34px] bg-[#050507]/98 text-white border border-white/[0.12] shadow-[0_24px_65px_rgba(0,0,0,0.9)] ring-1 ring-indigo-500/30 backdrop-blur-2xl px-4.5 pt-3 pb-4 flex flex-col gap-2.5">
            {/* Top Camera Cutout Pill Header */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${cfg.color} shadow-sm`}>
                  {isAlarmAlert ? <AlarmClock className="w-3.5 h-3.5 animate-bounce" /> : cfg.icon}
                </span>
                <div className="flex flex-col min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-400">
                      i-Land • {cfg.label}
                    </span>
                    <span className="text-[10px] font-mono text-zinc-400 truncate">
                      {scheduleLabel}
                    </span>
                  </div>
                </div>
              </div>

              {/* Camera lens cutout indicator + Controls */}
              <div className="flex items-center gap-1.5 shrink-0">
                {activeAlerts.length > 1 && (
                  <div className="flex items-center gap-0.5 bg-white/10 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold text-zinc-300">
                    <button
                      type="button"
                      onClick={() =>
                        setActivePipIndex(prev => (prev - 1 + activeAlerts.length) % activeAlerts.length)
                      }
                      className="hover:text-white cursor-pointer"
                    >
                      <ChevronLeft className="w-3 h-3" />
                    </button>
                    <span>
                      {activePipIndex + 1}/{activeAlerts.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActivePipIndex(prev => (prev + 1) % activeAlerts.length)}
                      className="hover:text-white cursor-pointer"
                    >
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  </div>
                )}

                {isAlarmAlert && (
                  <button
                    type="button"
                    onClick={() => setIsMuted(!isMuted)}
                    className="p-1 rounded-full bg-white/10 hover:bg-white/15 text-zinc-300 hover:text-white transition cursor-pointer"
                    title={isMuted ? 'Unmute alarm' : 'Mute alarm'}
                  >
                    {isMuted ? (
                      <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsIslandExpanded(false)}
                  className="p-1 rounded-full bg-white/10 hover:bg-white/15 text-zinc-400 hover:text-white transition cursor-pointer"
                  title="Collapse to compact Camera Pill"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => handleDismiss(currentAlert.id)}
                  className="p-1 rounded-full bg-white/10 hover:bg-rose-500/25 text-zinc-400 hover:text-rose-300 transition cursor-pointer"
                  title="Dismiss"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Title & Subtitle */}
            <div className="px-1">
              <h3 className="text-[16px] sm:text-[17px] font-extrabold text-white tracking-tight leading-snug">
                {currentAlert.title}
              </h3>
              {currentAlert.subtitle && (
                <p className="text-[12.5px] text-zinc-400 leading-snug mt-0.5 line-clamp-2">
                  {currentAlert.subtitle}
                </p>
              )}
            </div>

            {/* Quick Snooze Chips Row */}
            <div className="flex items-center gap-1.5 px-0.5">
              <span className="text-[10.5px] font-bold text-zinc-400 flex items-center gap-1 shrink-0">
                <Clock className="w-3 h-3 text-indigo-400" />
                Snooze
              </span>
              <div className="flex items-center gap-1 flex-1">
                {catActions.snoozeMins.slice(0, 4).map(mins => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => handleSnooze(currentAlert.id, mins)}
                    className="flex-1 py-1 px-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-[11px] font-bold text-zinc-200 hover:text-indigo-300 transition cursor-pointer tabular-nums"
                  >
                    {mins === 60 ? '1h' : `${mins}m`}
                  </button>
                ))}
              </div>
            </div>

            {/* Category-Aware Pill Action Buttons */}
            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => handleSkip(currentAlert)}
                className="py-2 px-3 rounded-full bg-white/[0.09] hover:bg-white/[0.15] active:scale-[0.98] text-zinc-200 font-bold text-[12.5px] flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5 text-zinc-400" />
                <span>{catActions.skipLabel}</span>
              </button>

              <button
                type="button"
                onClick={() => handleMarkAsDone(currentAlert)}
                className="py-2 px-3 rounded-full bg-indigo-600 hover:bg-indigo-500 active:scale-[0.98] text-white font-bold text-[12.5px] flex items-center justify-center gap-1.5 shadow-md shadow-indigo-600/30 transition cursor-pointer"
              >
                <Check className="w-3.5 h-3.5 stroke-[2.6]" />
                <span>{catActions.primaryLabel}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // MODE B: POP-UP REMINDER CARD (popup_card -> ticktick_card or pip_card)
  // ============================================================================
  if (
    effectiveRenderStyle === 'popup_card' &&
    popupCardLayout !== 'pip_card' &&
    alarmPopupStyle !== 'pip_card'
  ) {
    const currentAlert = activeAlerts[Math.min(activePipIndex, activeAlerts.length - 1)] || activeAlerts[0];
    const matchedTask =
      currentAlert.source === 'task' && currentAlert.rawId
        ? tasks.find(t => t.id === currentAlert.rawId)
        : undefined;
    const matchedHabit =
      currentAlert.source === 'habit' && currentAlert.rawId
        ? habits.find(h => h.id === currentAlert.rawId)
        : undefined;

    const scheduleLabel = formatTickTickScheduleLabel(currentAlert);
    const listIcon =
      currentAlert.listIcon ||
      (currentAlert.source === 'task'
        ? '✅'
        : currentAlert.source === 'habit'
          ? matchedHabit?.icon || '🔥'
          : currentAlert.source === 'medication'
            ? '💊'
            : currentAlert.source === 'bill'
              ? '💳'
              : currentAlert.source === 'water'
                ? '💧'
                : '📅');
    const listLabel =
      currentAlert.listLabel ||
      matchedTask?.project ||
      matchedTask?.category ||
      (currentAlert.source === 'task'
        ? 'Tasks'
        : currentAlert.source === 'habit'
          ? 'Habits'
          : currentAlert.source === 'medication'
            ? 'Medications'
            : currentAlert.source === 'bill'
              ? 'Bills'
              : currentAlert.source === 'water'
                ? 'Hydration'
                : 'Timeline');

    const bodyDescription =
      currentAlert.subtitle ||
      matchedTask?.notes ||
      matchedHabit?.notes ||
      '';

    const taskSubtasks = matchedTask?.subtasks || matchedTask?.checklist || [];
    const catActions = getCategoryActions(currentAlert.source);
    const isAlarmAlert = currentAlert.reminderType === 'alarm';

    return (
      <div
        data-no-drawer-swipe="true"
        className="fixed inset-x-3 bottom-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[430px] z-[99999] pointer-events-auto select-none animate-in slide-in-from-bottom-6 fade-in duration-250"
      >
        <div className="rounded-[28px] bg-[#1c1c1e]/98 text-white border border-white/[0.08] shadow-[0_24px_70px_rgba(0,0,0,0.85)] backdrop-blur-2xl px-5 pt-4.5 pb-5 flex flex-col justify-between min-h-[250px]">
          {/* TOP HEADER ROW: Schedule Date/Time + Repeat Icon | List Badge + Concentric Focus Circle + Close X */}
          <div className="flex items-center justify-between gap-2">
            {/* Left: Date & Time Range + Repeat Icon + Alarm indicator */}
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[13.5px] sm:text-[14px] font-medium text-[#4c8df6] tracking-tight truncate">
                {scheduleLabel}
              </span>
              {(currentAlert.isRecurring || matchedTask?.recurring !== 'none') && (
                <Repeat className="w-3.5 h-3.5 text-[#4c8df6] stroke-[2.2] shrink-0" />
              )}
              {isAlarmAlert && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[9.5px] font-extrabold uppercase tracking-wider shrink-0">
                  <AlarmClock className="w-2.5 h-2.5" /> Alarm
                </span>
              )}
            </div>

            {/* Right: Category/List + Mute (for alarms) + Concentric Target Icon + Multi-Alert Switcher + Close X */}
            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center gap-1.5 text-[13px] sm:text-[13.5px] font-medium text-[#98989f]">
                <span className="text-sm leading-none">{listIcon}</span>
                <span className="truncate max-w-[90px] capitalize">{listLabel}</span>
              </div>

              {isAlarmAlert && (
                <button
                  type="button"
                  onClick={() => setIsMuted(!isMuted)}
                  className="text-[#a1a1aa] hover:text-white transition-colors cursor-pointer p-0.5"
                  title={isMuted ? 'Unmute alarm chime' : 'Mute alarm chime'}
                >
                  {isMuted ? (
                    <VolumeX className="w-4 h-4 text-rose-400" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-emerald-400" />
                  )}
                </button>
              )}

              {activeAlerts.length > 1 && (
                <div className="flex items-center gap-0.5 bg-white/10 rounded-full px-1.5 py-0.5 text-[10px] font-bold text-zinc-300">
                  <button
                    type="button"
                    onClick={() =>
                      setActivePipIndex(prev => (prev - 1 + activeAlerts.length) % activeAlerts.length)
                    }
                    className="hover:text-white cursor-pointer"
                    title="Previous alert"
                  >
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                  <span>
                    {activePipIndex + 1}/{activeAlerts.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActivePipIndex(prev => (prev + 1) % activeAlerts.length)}
                    className="hover:text-white cursor-pointer"
                    title="Next alert"
                  >
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              )}

              {/* Concentric Circle Target / Focus Button */}
              <button
                type="button"
                onClick={() => {
                  if (matchedTask) {
                    startPomodoro(matchedTask.id);
                  }
                  handleJumpToItem(currentAlert);
                }}
                className="text-[#a1a1aa] hover:text-white transition-colors cursor-pointer p-0.5"
                title="Start Focus Timer / Open Item"
              >
                <svg
                  viewBox="0 0 20 20"
                  fill="none"
                  className="w-[19px] h-[19px]"
                  stroke="currentColor"
                >
                  <circle cx="10" cy="10" r="7.2" strokeWidth="1.7" />
                  <circle cx="10" cy="10" r="2.8" strokeWidth="1.7" />
                </svg>
              </button>

              {/* Close / Dismiss X Button */}
              <button
                type="button"
                onClick={() => handleDismiss(currentAlert.id)}
                className="text-[#a1a1aa] hover:text-white transition-colors cursor-pointer p-0.5"
                title="Dismiss"
              >
                <X className="w-5 h-5 stroke-[2]" />
              </button>
            </div>
          </div>

          {/* MAIN CONTENT BODY: Title, Description, and Optional Subtasks */}
          <div className="pt-3.5 pb-4 flex-1 flex flex-col justify-start">
            <h3 className="text-[20px] sm:text-[22px] font-bold text-white tracking-tight leading-snug">
              {currentAlert.title}
            </h3>

            {bodyDescription ? (
              <p className="text-[14px] sm:text-[14.5px] text-[#98989f] font-normal leading-relaxed mt-1.5">
                {bodyDescription}
              </p>
            ) : null}

            {/* Interactive Subtasks inside Pop-Up Card if task has checklist */}
            {taskSubtasks.length > 0 && (
              <div className="mt-3 space-y-1.5 max-h-28 overflow-y-auto pr-1 custom-scrollbar">
                {taskSubtasks.map(sub => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      if (!matchedTask) return;
                      const updated = taskSubtasks.map(s =>
                        s.id === sub.id ? { ...s, completed: !s.completed } : s
                      );
                      updateTask({
                        ...matchedTask,
                        subtasks: updated,
                        checklist: updated,
                      });
                    }}
                    className="w-full flex items-center gap-2.5 text-left py-1 px-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] transition cursor-pointer"
                  >
                    <span
                      className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                        sub.completed
                          ? 'bg-[#4c8df6] border-[#4c8df6] text-white'
                          : 'border-zinc-500'
                      }`}
                    >
                      {sub.completed && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                    <span
                      className={`text-[13px] truncate ${
                        sub.completed ? 'line-through text-zinc-500' : 'text-zinc-200'
                      }`}
                    >
                      {sub.title}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 1-TAP CATEGORY-AWARE SNOOZE DURATION ROW */}
          <div className="flex items-center gap-1.5 pb-2.5">
            <span className="text-[11px] font-semibold text-[#8e8e93] flex items-center gap-1 pr-0.5 shrink-0">
              <Clock className="w-3 h-3 text-[#4c8df6]" />
              Snooze
            </span>
            <div className="flex items-center gap-1.5 flex-1">
              {catActions.snoozeMins.map(mins => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => handleSnooze(currentAlert.id, mins)}
                  className="flex-1 py-1.5 px-1 rounded-xl bg-[#2c2c2e] hover:bg-[#3a3a3c] active:scale-[0.97] text-[12px] font-semibold text-[#e5e5ea] hover:text-[#4c8df6] transition cursor-pointer tabular-nums"
                  title={`Snooze for ${mins === 60 ? '1 hour' : `${mins} minutes`}`}
                >
                  {mins === 60 ? '1h' : `${mins}m`}
                </button>
              ))}
            </div>
          </div>

          {/* BOTTOM CATEGORY-AWARE ACTION BAR: Skip + Primary CTA (Done / Taken / Mark Paid / +250 ml) */}
          <div className="grid grid-cols-2 gap-2.5 pt-0.5">
            <button
              type="button"
              onClick={() => handleSkip(currentAlert)}
              className="py-3 px-4 rounded-[14px] bg-[#2c2c2e] hover:bg-[#363638] active:scale-[0.98] text-[#d1d1d6] font-semibold text-[14.5px] flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <SkipForward className="w-4 h-4 text-[#a1a1aa]" />
              <span>{catActions.skipLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => handleMarkAsDone(currentAlert)}
              className="py-3 px-4 rounded-[14px] bg-[#2c2c2e] hover:bg-[#363638] active:scale-[0.98] text-[#4c8df6] font-semibold text-[14.5px] flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <Check className="w-4 h-4 stroke-[2.6]" />
              <span>{catActions.primaryLabel}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // MODE 1: DRAGGABLE FLOATING PiP ALARM CARD (pip_card variant of popup_card)
  // ============================================================================
  if (
    effectiveRenderStyle === 'popup_card' &&
    (popupCardLayout === 'pip_card' || alarmPopupStyle === 'pip_card')
  ) {
    const currentAlert = activeAlerts[Math.min(activePipIndex, activeAlerts.length - 1)] || activeAlerts[0];
    const cfg = sourceConfig[currentAlert.source] || sourceConfig.task;
    const catActions = getCategoryActions(currentAlert.source);
    const isAlarmAlert = currentAlert.reminderType === 'alarm';
    const activeBadgeLabel = isAlarmAlert ? cfg.badge : cfg.reminderBadge;
    const elapsedStr = formatElapsedActive(currentAlert.triggeredAtMs);

    return (
      <div
        ref={pipCardRef}
        data-no-drawer-swipe="true"
        onMouseDown={handlePipPointerDown}
        onTouchStart={handlePipPointerDown}
        style={{
          left: 0,
          top: 0,
          transform: `translate3d(${pipPosition.x}px, ${pipPosition.y}px, 0)${isDraggingPip ? ' scale(1.02)' : ''}`,
          willChange: isDraggingPip ? 'transform' : 'auto',
          touchAction: 'none',
        }}
        className={`fixed z-[99999] select-none transition-shadow duration-200 ${
          isDraggingPip ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        {/* 1A. MINI FLOATING ORB / PILL MODE */}
        {pipMode === 'mini' && (
          <div
            onClick={() => {
              if (!isDraggingPip) setPipMode('extended');
            }}
            className="flex items-center gap-2.5 px-3.5 py-2 rounded-full bg-zinc-950/95 text-white border border-rose-500/60 shadow-[0_14px_35px_rgba(244,63,94,0.35)] ring-2 ring-rose-500/30 backdrop-blur-2xl cursor-pointer hover:scale-105 transition-transform"
            title="Active Reminder PiP • Tap to expand"
          >
            <span className="relative flex items-center justify-center w-6 h-6 rounded-full bg-rose-500 text-white">
              {isAlarmAlert ? <AlarmClock className="w-3.5 h-3.5 animate-bounce" /> : <Bell className="w-3.5 h-3.5" />}
              {isAlarmAlert && <span className="absolute inset-0 rounded-full bg-rose-500 animate-ping opacity-40" />}
            </span>
            <div className="flex flex-col min-w-0 max-w-[140px]">
              <span className="text-[10px] font-extrabold text-white truncate leading-tight">
                {currentAlert.title}
              </span>
              <span className="text-[8.5px] font-mono font-bold text-rose-300">
                {isAlarmAlert ? 'ALARM' : 'REMINDER'} • {elapsedStr}
              </span>
            </div>
            <Maximize2 className="w-3.5 h-3.5 text-zinc-400 hover:text-white shrink-0" />
          </div>
        )}

        {/* 1B. COMPACT FLOATING PiP BAR MODE */}
        {pipMode === 'compact' && (
          <div className="w-[310px] sm:w-[340px] rounded-2xl bg-zinc-950/95 text-white border border-indigo-500/50 shadow-[0_18px_45px_rgba(0,0,0,0.65)] ring-2 ring-indigo-500/25 backdrop-blur-2xl p-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${cfg.color} shadow-sm`}>
                {isAlarmAlert ? <AlarmClock className="w-4 h-4 animate-bounce" /> : cfg.icon}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[8.5px] font-black uppercase tracking-wider text-indigo-300">
                    {activeBadgeLabel}
                  </span>
                  <span className="text-[8.5px] font-mono text-zinc-400">
                    {elapsedStr}
                  </span>
                </div>
                <h4 className="font-bold text-xs text-white truncate">
                  {currentAlert.title}
                </h4>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => handleMarkAsDone(currentAlert)}
                className="px-2 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-[10px] font-extrabold transition active:scale-90 cursor-pointer"
                title={catActions.primaryLabel}
              >
                {catActions.primaryShortLabel}
              </button>
              <button
                type="button"
                onClick={() => handleSkip(currentAlert)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-zinc-300 hover:text-white transition cursor-pointer"
                title={catActions.skipLabel}
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleSnooze(currentAlert.id, catActions.snoozeMins[0] || snoozeOptions[0] || 5)}
                className="px-2 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-[10px] font-bold text-white transition cursor-pointer"
                title="Snooze"
              >
                {catActions.snoozeMins[0] || 5}m
              </button>
              <button
                type="button"
                onClick={() => setPipMode('extended')}
                className="p-1.5 rounded-xl hover:bg-white/10 text-zinc-400 hover:text-white transition cursor-pointer"
                title="Expand PiP Card"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleDismiss(currentAlert.id)}
                className="p-1.5 rounded-xl hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300 transition cursor-pointer"
                title="Dismiss"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* 1C. EXTENDED FLOATING PiP ALARM CARD MODE */}
        {pipMode === 'extended' && (
          <div
            className={`w-[320px] sm:w-[350px] rounded-3xl bg-zinc-950/95 text-white border bg-gradient-to-b ${cfg.accent} shadow-[0_24px_60px_rgba(0,0,0,0.75)] ring-2 ring-indigo-500/30 backdrop-blur-2xl overflow-hidden flex flex-col`}
          >
            {/* PiP Drag Bar & Window Controls Header */}
            <div className="px-3.5 pt-2.5 pb-2 border-b border-white/10 flex items-center justify-between gap-2 bg-white/[0.03]">
              <div className="flex items-center gap-1.5 min-w-0">
                <GripHorizontal className="w-4 h-4 text-zinc-500 shrink-0" />
                <span className={`p-1 rounded-lg ${cfg.color} shrink-0`}>
                  {cfg.icon}
                </span>
                <span className="text-[9.5px] font-black uppercase tracking-wider text-white truncate">
                  {activeBadgeLabel}
                </span>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[8.5px] font-mono font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30 shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-ping" />
                  {elapsedStr}
                </span>
              </div>

              {/* Multi-Alarm Switcher & Window Controls */}
              <div className="flex items-center gap-0.5 shrink-0">
                {activeAlerts.length > 1 && (
                  <div className="flex items-center gap-0.5 mr-1 bg-white/10 rounded-lg px-1 py-0.5 text-[9px] font-bold">
                    <button
                      type="button"
                      onClick={() =>
                        setActivePipIndex(prev => (prev - 1 + activeAlerts.length) % activeAlerts.length)
                      }
                      className="p-0.5 hover:text-indigo-300 cursor-pointer"
                      title="Previous active alert"
                    >
                      <ChevronLeft className="w-3 h-3" />
                    </button>
                    <span>
                      {activePipIndex + 1}/{activeAlerts.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActivePipIndex(prev => (prev + 1) % activeAlerts.length)}
                      className="p-0.5 hover:text-indigo-300 cursor-pointer"
                      title="Next active alert"
                    >
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  </div>
                )}

                {isAlarmAlert && (
                  <button
                    type="button"
                    onClick={() => setIsMuted(!isMuted)}
                    className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white transition cursor-pointer"
                    title={isMuted ? 'Unmute alarm ringtone' : 'Mute alarm ringtone'}
                  >
                    {isMuted ? (
                      <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setPipMode('compact')}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white transition cursor-pointer"
                  title="Compact PiP Bar"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => setPipMode('mini')}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white transition cursor-pointer"
                  title="Minimize to Floating Pill"
                >
                  <PictureInPicture2 className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => handleDismiss(currentAlert.id)}
                  className="p-1.5 rounded-lg hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300 transition cursor-pointer"
                  title="Dismiss"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Active Item Body */}
            <div className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 mb-1">
                    <span className="text-[9px] font-bold uppercase tracking-widest text-indigo-300">
                      {isAlarmAlert ? 'Active Alarm • PiP Monitor' : 'Scheduled Reminder • PiP'}
                    </span>
                    {isAlarmAlert && !isMuted && (
                      <span className="inline-flex items-end gap-0.5 h-2.5 px-1">
                        <span className="w-0.5 h-2 bg-emerald-400 rounded-full animate-pulse" />
                        <span className="w-0.5 h-2.5 bg-indigo-400 rounded-full animate-pulse" />
                        <span className="w-0.5 h-1.5 bg-rose-400 rounded-full animate-pulse" />
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm sm:text-[15px] font-extrabold text-white leading-snug">
                    {currentAlert.title}
                  </h3>
                  {currentAlert.subtitle && (
                    <p className="text-xs text-zinc-300 mt-1 leading-relaxed line-clamp-2">
                      {currentAlert.subtitle}
                    </p>
                  )}
                </div>

                {/* Jump to Active Task / Habit / Item */}
                <button
                  type="button"
                  onClick={() => handleJumpToItem(currentAlert)}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-zinc-200 hover:text-white transition shrink-0 cursor-pointer"
                  title={`Open in ${cfg.label}`}
                >
                  <ExternalLink className="w-4 h-4" />
                </button>
              </div>

              {/* Metadata Pill Row */}
              <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-400 bg-white/[0.04] rounded-xl px-3 py-1.5 border border-white/5">
                <div className="flex items-center gap-1.5">
                  <Clock className="w-3 h-3 text-indigo-400" />
                  <span>
                    {currentAlert.dueTime ? `Scheduled: ${currentAlert.dueTime}` : 'Reminder Active'}
                  </span>
                </div>
                <span className="font-mono text-[9.5px] text-emerald-400 font-semibold">
                  {isAlarmAlert ? 'No Vibration • Audio Chime' : '1-Tap Actions'}
                </span>
              </div>

              {/* Primary Complete, Skip & Category Snooze Controls */}
              <div className="flex flex-col gap-2 pt-0.5">
                <div className="grid grid-cols-[1fr_1.4fr] gap-2">
                  <button
                    type="button"
                    onClick={() => handleSkip(currentAlert)}
                    className="py-2.5 px-3 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/10 active:scale-[0.98] text-zinc-200 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-1 transition cursor-pointer"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    <span>{catActions.skipLabel}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMarkAsDone(currentAlert)}
                    className="py-2.5 px-4 rounded-2xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-zinc-950 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-500/20 transition cursor-pointer"
                  >
                    <Check className="w-4 h-4 stroke-[3]" />
                    <span>{catActions.primaryLabel}</span>
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  {catActions.snoozeMins.map(mins => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => handleSnooze(currentAlert.id, mins)}
                      className="flex-1 py-1.5 px-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-zinc-200 hover:text-white font-bold text-[10px] tracking-wider flex items-center justify-center gap-0.5 transition active:scale-95 cursor-pointer tabular-nums"
                    >
                      <Clock className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                      <span>{mins === 60 ? '1h' : `${mins}m`}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // MODE 2: CLASSIC TOP ALARM BANNER STACK (classic_banner)
  // ============================================================================
  const groupedAlerts = activeAlerts.reduce((acc, alert) => {
    const cat = alert.source;
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(alert);
    return acc;
  }, {} as Record<string, ActiveAlarmData[]>);

  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[99999] w-[94vw] max-w-sm flex flex-col gap-2.5 max-h-[85vh] overflow-y-auto pointer-events-none p-1">
      {Object.entries(groupedAlerts).map(([source, alerts]) => {
        const config = sourceConfig[source] || sourceConfig.task;
        const defaultExpand = soundEngine.getStackExpandBehavior() === 'expanded';
        const isExpanded = expandedCategories[source] !== undefined ? expandedCategories[source] : (defaultExpand || alerts.length === 1);

        // Special handling for quote category
        if (source === 'quote') {
          return alerts.map((alert, idx) => {
            const handleCopy = () => {
              const textToCopy = alert.subtitle
                ? `"${alert.subtitle}" ${alert.title ? `— ${alert.title}` : ''}`
                : alert.title || '';
              navigator.clipboard?.writeText(textToCopy);
              setCopiedQuoteId(alert.id);
              soundEngine.playSuccessChime();
              setTimeout(() => setCopiedQuoteId(null), 2000);
            };

            return (
              <div
                key={alert.id || idx}
                className="pointer-events-auto animate-in slide-in-from-top-6 fade-in duration-200 p-3 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-amber-400/80 dark:border-amber-500/80 shadow-[0_0_25px_rgba(245,158,11,0.25)] ring-2 ring-amber-500/30 text-slate-900 dark:text-slate-100 space-y-1.5 transition-all"
              >
                <div className="flex items-center justify-between gap-1.5 pb-1 border-b border-amber-100 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                    <span className="p-1 rounded-lg bg-amber-500/10 dark:bg-amber-400/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 shrink-0">
                      <Quote className="w-3.5 h-3.5" />
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20 uppercase tracking-wider shrink-0">
                      <span className="w-1 h-1 rounded-full bg-amber-500 animate-ping" />
                      Daily Wisdom
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="p-1 rounded-lg hover:bg-amber-50 dark:hover:bg-slate-800 text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 transition cursor-pointer"
                      title="Copy quote text"
                    >
                      {copiedQuoteId === alert.id ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDismiss(alert.id)}
                      className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition cursor-pointer"
                      title="Dismiss"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {alert.subtitle && (
                  <p className="text-[12px] sm:text-[13px] font-sentinel font-bold text-slate-900 dark:text-slate-100 leading-snug px-0.5 pt-0.5">
                    "{alert.subtitle}"
                  </p>
                )}
              </div>
            );
          });
        }

        // If single item in category, render standard card
        if (alerts.length === 1) {
          const alert = alerts[0];
          const catActions = getCategoryActions(alert.source);
          const isAlarmAlert = alert.reminderType === 'alarm';
          return (
            <div
              key={alert.id}
              className="pointer-events-auto p-3 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border animate-in slide-in-from-top-6 fade-in duration-200 transition-all shadow-[0_0_25px_rgba(99,102,241,0.25)] ring-2 ring-indigo-500/30 border-indigo-500/90"
            >
              <div className="flex items-center justify-between gap-1.5 pb-1 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 dark:text-slate-400">
                  <span className={`p-0.5 rounded-full ${config.color}`}>
                    {config.icon}
                  </span>
                  <span className="tracking-wide uppercase text-[10px] font-bold text-slate-700 dark:text-slate-300">
                    {config.label} • now
                  </span>
                  {isAlarmAlert ? (
                    <span className="inline-flex items-center gap-1 text-[9px] font-extrabold uppercase px-1.5 py-0.2 rounded-full bg-rose-500 text-white animate-pulse">
                      <AlarmClock className="w-2.5 h-2.5" /> ALARM
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[9px] font-extrabold uppercase px-1.5 py-0.2 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                      <Bell className="w-2.5 h-2.5" /> REMINDER
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-0.5">
                  {isAlarmAlert && (
                    <button
                      type="button"
                      onClick={() => setIsMuted(!isMuted)}
                      className="p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition cursor-pointer"
                      title={isMuted ? 'Unmute alarm' : 'Mute alarm tone'}
                    >
                      {isMuted ? <VolumeX className="w-3.5 h-3.5 text-rose-500" /> : <Volume2 className="w-3.5 h-3.5 text-indigo-500 animate-bounce" />}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDismiss(alert.id)}
                    className="p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition cursor-pointer"
                    title="Dismiss"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="py-1.5">
                <h4 className="text-[13px] font-bold text-slate-900 dark:text-white leading-snug">
                  {alert.title}
                </h4>
                {alert.subtitle && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-2 leading-tight">
                    {alert.subtitle}
                  </p>
                )}
                {alert.dueTime && (
                  <div className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                    <Clock className="w-3 h-3" />
                    <span>Due: {alert.dueTime}</span>
                  </div>
                )}
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleMarkAsDone(alert)}
                    className="flex-1 flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white font-bold text-[10.5px] uppercase tracking-wider transition shadow-2xs cursor-pointer"
                  >
                    <Check className="w-3 h-3 stroke-[2.5]" />
                    <span>{catActions.primaryLabel}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSkip(alert)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-[10.5px] uppercase tracking-wider transition cursor-pointer"
                  >
                    {catActions.skipLabel}
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider mr-0.5">
                    Snooze:
                  </span>
                  {catActions.snoozeMins.slice(0, 4).map(mins => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => handleSnooze(alert.id, mins)}
                      className="flex-1 px-1.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-[10px] transition cursor-pointer tabular-nums"
                    >
                      {mins === 60 ? '1h' : `${mins}m`}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          );
        }

        // Multiple items in category: Render Grouped Stack Card
        return (
          <div
            key={source}
            className="pointer-events-auto p-3 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border animate-in slide-in-from-top-6 fade-in duration-200 transition-all shadow-[0_0_25px_rgba(99,102,241,0.25)] ring-2 ring-indigo-500/30 border-indigo-500/90 space-y-2"
          >
            {/* Group Header */}
            <div className="flex items-center justify-between gap-1.5 pb-1.5 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 dark:text-slate-400">
                <span className={`p-0.5 rounded-full ${config.color}`}>
                  {config.icon}
                </span>
                <span className="tracking-wide uppercase text-[10px] font-bold text-slate-700 dark:text-slate-300">
                  {config.label} Stack
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.2 rounded-full text-[9.5px] font-extrabold bg-indigo-500 text-white shadow-xs">
                  <Layers className="w-2.5 h-2.5" /> {alerts.length} Active
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => toggleCategoryExpand(source)}
                  className="flex items-center gap-0.5 px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[10px] font-bold transition cursor-pointer"
                >
                  <span>{isExpanded ? 'Collapse' : 'Expand'}</span>
                  {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
                <button
                  type="button"
                  onClick={() => handleDismissCategory(source)}
                  className="p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition cursor-pointer"
                  title="Dismiss all in category"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Stack Preview / Expanded List */}
            {isExpanded ? (
              <div className="space-y-2 pt-0.5 max-h-60 overflow-y-auto pr-1">
                {alerts.map(alert => {
                  const catActions = getCategoryActions(alert.source);
                  return (
                    <div
                      key={alert.id}
                      className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-1">
                        <h4 className="text-[12px] font-bold text-slate-900 dark:text-white leading-snug">
                          {alert.title}
                        </h4>
                        <button
                          type="button"
                          onClick={() => handleDismiss(alert.id)}
                          className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                          title="Dismiss"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                      {alert.subtitle && (
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-tight">
                          {alert.subtitle}
                        </p>
                      )}
                      <div className="flex items-center justify-between pt-1 gap-1 flex-wrap">
                        {alert.dueTime && (
                          <span className="text-[9.5px] font-semibold text-indigo-600 dark:text-indigo-400">
                            Due: {alert.dueTime}
                          </span>
                        )}
                        <div className="flex items-center gap-1 ml-auto flex-wrap">
                          {catActions.snoozeMins.slice(0, 2).map(mins => (
                            <button
                              key={mins}
                              type="button"
                              onClick={() => handleSnooze(alert.id, mins)}
                              className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-600 hover:bg-slate-200 dark:hover:bg-slate-700 text-[9.5px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              {mins === 60 ? '1h' : `${mins}m`}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => handleSkip(alert)}
                            className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-600 hover:bg-slate-200 dark:hover:bg-slate-700 text-[9.5px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            {catActions.skipLabel}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMarkAsDone(alert)}
                            className="px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-700 text-[9.5px] font-bold text-white cursor-pointer"
                          >
                            {catActions.primaryShortLabel}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex items-center justify-between text-xs py-1 px-0.5">
                <span className="text-slate-600 dark:text-slate-300 font-medium truncate">
                  {alerts[0].title} {alerts.length > 1 ? `and ${alerts.length - 1} more...` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => toggleCategoryExpand(source)}
                  className="text-indigo-600 dark:text-indigo-400 font-bold text-[10px] hover:underline shrink-0"
                >
                  View All
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
});

