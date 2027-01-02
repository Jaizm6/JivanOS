import React, { useState, useEffect } from 'react';
import { useAppSelector, useAppActions, shallowEqual } from '../../context/AppContext';
import {
  Bell,
  X,
  Check,
  CheckCircle2,
  Clock,
  Calendar,
  Pill,
  Droplets,
  ReceiptText,
  CheckSquare,
  Trash2,
  History,
  ShieldCheck,
  Sliders,
  Quote,
} from 'lucide-react';
import { AppNotification, AlarmHistoryItem } from '../../types';
import { NotificationSettingsModal } from './NotificationSettingsModal';
import { notificationService, NotificationPermissionStatus } from '../../utils/notifications';
import {
  PetalShapeBadge,
  PetalExpressiveShape,
  getPetalGroupRadiusClass,
} from '../common/PetalExpressive';
import { BACK_PRIORITY, useBackHandler } from '../../utils/backNavigation';
import {
  DashedDivider,
  PriorityChip,
  SoftCard,
  StitchChip,
} from '../../ui';
import {
  MOTION_TOKENS,
  MotionTabContent,
  useUnifiedGestureSurface,
} from '../../utils/motion';
import { markExitStarted } from '../../ui/motion';
import { buildNotificationPayload, NOTIFICATION_ACTION_EVENT } from '../../utils/notificationDeepLink';

interface NotificationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

interface SectionHeaderProps {
  title: string;
  count?: number;
  icon?: React.ReactNode;
  toneClass?: string;
  action?: React.ReactNode;
}

const SectionHeader: React.FC<SectionHeaderProps> = ({
  title,
  count,
  icon,
  toneClass = 'text-[var(--ui-muted)]',
  action,
}) => (
  <div className="flex items-center justify-between gap-2 px-1">
    <div className={`flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-wider min-w-0 ${toneClass}`}>
      {icon && <span className="shrink-0 inline-flex items-center">{icon}</span>}
      <span className="truncate">{title}</span>
      {typeof count === 'number' && (
        <span className="px-1.5 py-0.5 rounded-full text-[9.5px] font-bold tabular-nums bg-[var(--ui-surface)] text-[var(--ui-muted)] border border-[var(--ui-divider-dash)] leading-none shrink-0">
          {count}
        </span>
      )}
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

interface UnifiedRowProps {
  icon: React.ReactNode;
  title: string;
  body?: string;
  time?: string;
  badge?: React.ReactNode;
  trailing?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  onClick?: () => void;
  testId?: string;
}

const UnifiedNotificationRow: React.FC<UnifiedRowProps> = ({
  icon,
  title,
  body,
  time,
  badge,
  trailing,
  actions,
  className = '',
  onClick,
  testId,
}) => (
  <div
    data-notification-row="true"
    data-testid={testId}
    onClick={onClick}
    className={`px-3 py-2.5 border border-slate-200/80 dark:border-zinc-800/90 bg-[var(--ui-surface)] space-y-2 transition-colors ${
      onClick ? 'cursor-pointer hover:border-[var(--ui-stitch-border-strong)]' : ''
    } ${className}`}
  >
    <div className="flex items-center gap-2.5">
      <div className="shrink-0">{icon}</div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {badge}
            <h5 className="font-bold text-[12px] text-[var(--ui-ink)] truncate leading-tight">
              {title}
            </h5>
          </div>
          {time && (
            <span className="text-[10px] text-[var(--ui-muted)] shrink-0 tabular-nums whitespace-nowrap">
              {time}
            </span>
          )}
        </div>
        {body && (
          <p className="text-[11px] text-[var(--ui-muted)] truncate mt-0.5 leading-snug">
            {body}
          </p>
        )}
      </div>
      {trailing && (
        <div className="shrink-0" onClick={e => e.stopPropagation()}>
          {trailing}
        </div>
      )}
    </div>
    {actions && (
      <div
        className="flex items-center gap-1.5 pl-10 flex-wrap"
        onClick={e => e.stopPropagation()}
      >
        {actions}
      </div>
    )}
  </div>
);

export const NotificationDrawer: React.FC<NotificationDrawerProps> = React.memo(({ isOpen, onClose }) => {
  const {
    notifications,
    unreadNotificationsCount,
    notificationHistory,
    alarmHistory,
    medications,
    tasks,
    bills,
    hydration,
  } = useAppSelector(
    s => ({
      notifications: s.notifications,
      unreadNotificationsCount: s.unreadNotificationsCount,
      notificationHistory: s.notificationHistory,
      alarmHistory: s.alarmHistory,
      medications: s.medications,
      tasks: s.tasks,
      bills: s.bills,
      hydration: s.hydration,
    }),
    shallowEqual
  );
  const {
    clearNotificationHistory,
    clearAlarmHistory,
    dismissNotification,
    markNotificationRead,
    addWater,
    setActiveTab,
    navigateFromNotification,
  } = useAppActions();

  const openNotificationTarget = (
    payloadInput: Parameters<typeof buildNotificationPayload>[0],
    existingPayload?: unknown,
    markReadId?: string
  ) => {
    const resolvedPayload = existingPayload ?? buildNotificationPayload(payloadInput);
    if (typeof navigateFromNotification === 'function') {
      navigateFromNotification(resolvedPayload, {
        markReadId,
        closeDrawers: true,
        bypassDedupe: true,
      });
      return;
    }
    if (markReadId) markNotificationRead(markReadId);
    onClose();
  };

  const [activeSubTab, setActiveSubTab] = useState<'reminders' | 'history' | 'alarm_history'>('reminders');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'quote' | 'task' | 'medication'>('all');
  const [alarmHistoryFilter, setAlarmHistoryFilter] = useState<'all' | 'completed' | 'snoozed' | 'skipped' | 'dismissed'>('all');
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [sysPerm, setSysPerm] = useState<NotificationPermissionStatus | 'checking'>(() =>
    notificationService.isNativePlatform() ? 'checking' : notificationService.getPermission()
  );

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    if (notificationService.isNativePlatform()) {
      setSysPerm('checking');
    }
    notificationService
      .checkPermissionAsync()
      .then(status => {
        if (active) setSysPerm(status);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen]);

  const [subTabDir, setSubTabDir] = useState<'left' | 'right' | 'none'>('none');
  const backdropRef = React.useRef<HTMLDivElement | null>(null);
  const { state: gestureState, shouldRender, attachRef, controller, dragHandlers } =
    useUnifiedGestureSurface(
      isOpen,
      next => {
        if (!next) onClose();
      },
      {
        axis: 'x',
        closeDirection: 1,
        fallbackSpanPx: 400,
        openDurationMs: MOTION_TOKENS.durations.drawerOpen,
        closeDurationMs: MOTION_TOKENS.durations.drawerClose,
        onProgressFrame: p => {
          if (backdropRef.current) {
            backdropRef.current.style.opacity = String(Math.max(0, Math.min(1, p)));
          }
        },
      }
    );

  const dialogElRef = React.useRef<HTMLDivElement | null>(null);
  const attachDialogRef = React.useCallback(
    (el: HTMLDivElement | null) => {
      dialogElRef.current = el;
      attachRef(el);
    },
    [attachRef]
  );
  const prevOpenRef = React.useRef(isOpen);
  useEffect(() => {
    if (prevOpenRef.current && !isOpen) {
      markExitStarted(dialogElRef.current);
      if (dialogElRef.current) {
        dialogElRef.current.setAttribute('inert', '');
      }
    } else if (isOpen && dialogElRef.current) {
      dialogElRef.current.removeAttribute('inert');
    }
    prevOpenRef.current = isOpen;
  }, [isOpen]);

  const selectSubTab = (next: 'reminders' | 'history' | 'alarm_history') => {
    const order = ['reminders', 'history', 'alarm_history'] as const;
    const prevIdx = order.indexOf(activeSubTab);
    const nextIdx = order.indexOf(next);
    setSubTabDir(nextIdx > prevIdx ? 'right' : nextIdx < prevIdx ? 'left' : 'none');
    setActiveSubTab(next);
  };

  useBackHandler(isOpen && isSettingsModalOpen, () => setIsSettingsModalOpen(false), {
    priority: BACK_PRIORITY.SUB_MODAL,
  });

  if (!shouldRender && !isOpen) return null;

  const unreadNotifications = notifications.filter(n => !n.read);
  const urgentTasks = tasks.filter(
    t => !t.completed && !t.archived && t.status !== 'archived' && (t.priority === 'high' || t.priority === 'medium')
  );
  const unpaidBills = bills.filter(b => !b.isPaid && !b.archived);
  const scheduledMeds = medications.filter(m => !m.archived && m.active && m.schedules.length > 0);

  const getCategoryMeta = (
    category: AppNotification['category'] | AlarmHistoryItem['category'] | string
  ): {
    icon: React.ReactNode;
    shape: PetalExpressiveShape;
    fillClass: string;
    strokeClass: string;
  } => {
    switch (category) {
      case 'medication':
        return {
          icon: <Pill className="w-3.5 h-3.5 text-amber-700 dark:text-amber-300" />,
          shape: 'pill',
          fillClass: 'text-amber-100 dark:text-amber-950/80',
          strokeClass: 'text-amber-300/60 dark:text-amber-800/60',
        };
      case 'water':
        return {
          icon: <Droplets className="w-3.5 h-3.5 text-cyan-700 dark:text-cyan-300" />,
          shape: 'clover',
          fillClass: 'text-cyan-100 dark:text-cyan-950/80',
          strokeClass: 'text-cyan-300/60 dark:text-cyan-800/60',
        };
      case 'task':
        return {
          icon: <CheckSquare className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-300" />,
          shape: 'squircle',
          fillClass: 'text-indigo-100 dark:text-indigo-950/80',
          strokeClass: 'text-indigo-300/60 dark:text-indigo-800/60',
        };
      case 'bill':
      case 'bills':
        return {
          icon: <ReceiptText className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" />,
          shape: 'cookie12',
          fillClass: 'text-emerald-100 dark:text-emerald-950/80',
          strokeClass: 'text-emerald-300/60 dark:text-emerald-800/60',
        };
      case 'calendar':
      case 'schedule':
        return {
          icon: <Calendar className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-300" />,
          shape: 'arch',
          fillClass: 'text-indigo-100 dark:text-indigo-950/80',
          strokeClass: 'text-indigo-300/60 dark:text-indigo-800/60',
        };
      case 'habit':
        return {
          icon: <CheckCircle2 className="w-3.5 h-3.5 text-purple-700 dark:text-purple-300" />,
          shape: 'scallop',
          fillClass: 'text-purple-100 dark:text-purple-950/80',
          strokeClass: 'text-purple-300/60 dark:text-purple-800/60',
        };
      case 'quote':
        return {
          icon: <Quote className="w-3.5 h-3.5 text-violet-700 dark:text-violet-300" />,
          shape: 'flower',
          fillClass: 'text-violet-100 dark:text-violet-950/80',
          strokeClass: 'text-violet-300/60 dark:text-violet-800/60',
        };
      default:
        return {
          icon: <Bell className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-300" />,
          shape: 'cookie9',
          fillClass: 'text-indigo-100 dark:text-indigo-950/80',
          strokeClass: 'text-indigo-300/60 dark:text-indigo-800/60',
        };
    }
  };

  const renderCategoryBadge = (category: string) => {
    const meta = getCategoryMeta(category);
    return (
      <PetalShapeBadge
        shape={meta.shape}
        sizeClass="w-8 h-8"
        fillClass={meta.fillClass}
        strokeClass={meta.strokeClass}
      >
        {meta.icon}
      </PetalShapeBadge>
    );
  };

  const formatTimestamp = (iso: string) => {
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' });
    } catch {
      return iso;
    }
  };

  const markAllUnreadRead = () => {
    unreadNotifications.forEach(n => markNotificationRead(n.id));
  };

  const currentWaterMl = hydration.todayLogs.reduce((sum, l) => sum + l.amountMl, 0);
  const activeAlertCount = unreadNotifications.length + urgentTasks.length + unpaidBills.length + scheduledMeds.length;

  return (
    <div
      ref={backdropRef}
      data-gesture-state={gestureState}
      className={`fixed inset-0 z-50 flex justify-end bg-black/45 transition-opacity duration-[160ms] ${
        isOpen ? '' : 'pointer-events-none'
      }`}
      onClick={() => controller.close()}
    >
      <div
        ref={attachDialogRef}
        onClick={e => e.stopPropagation()}
        className="w-full max-w-[400px] h-full bg-[var(--ui-surface-2)] border-l border-slate-200/80 dark:border-zinc-800/90 rounded-l-[28px] shadow-2xl flex flex-col overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label="Notification Center"
        aria-hidden={!isOpen || undefined}
      >
        {/* Header (1:1 Pointer Capture horizontal swipe to close) */}
        <div
          {...dragHandlers}
          className="px-4 pt-4 pb-3 bg-[var(--ui-surface)] border-b border-[var(--ui-divider-dash)] space-y-3 touch-pan-y"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <PetalShapeBadge
                shape="cookie9"
                sizeClass="w-9 h-9"
                fillClass="text-indigo-100 dark:text-indigo-950/90"
                strokeClass="text-indigo-300/70 dark:text-indigo-800/70"
              >
                <Bell className="w-4 h-4 text-indigo-600 dark:text-indigo-300" />
              </PetalShapeBadge>
              <div className="min-w-0">
                <h3 className="text-[15px] font-extrabold text-[var(--ui-ink)] tracking-tight leading-none truncate">
                  Notifications
                </h3>
                <p className="text-[11px] font-medium text-[var(--ui-muted)] mt-1 truncate">
                  {unreadNotificationsCount > 0
                    ? `${unreadNotificationsCount} unread notification${unreadNotificationsCount > 1 ? 's' : ''}`
                    : 'All caught up'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {unreadNotificationsCount > 0 && (
                <button
                  type="button"
                  onClick={markAllUnreadRead}
                  className="min-h-[48px] px-3 rounded-full bg-[var(--ui-brand)] text-white dark:text-[#0b0c12] text-[11px] font-bold flex items-center gap-1 transition cursor-pointer"
                  title="Mark all unread notifications as read"
                >
                  <Check className="w-3.5 h-3.5 stroke-[2.6]" />
                  <span>Read all</span>
                </button>
              )}

              <button
                type="button"
                id="btn-open-notif-settings"
                onClick={() => setIsSettingsModalOpen(true)}
                className="min-w-[48px] min-h-[48px] rounded-full bg-[var(--ui-surface-2)] flex items-center justify-center text-[var(--ui-muted)] hover:text-[var(--ui-ink)] transition cursor-pointer"
                title="Notification & Alarm Settings"
                aria-label="Settings"
              >
                <Sliders className="w-4 h-4" />
              </button>
              <button
                type="button"
                id="btn-close-notif-drawer"
                onClick={onClose}
                className="min-w-[48px] min-h-[48px] rounded-full bg-[var(--ui-surface-2)] flex items-center justify-center text-[var(--ui-muted)] hover:text-[var(--ui-ink)] transition cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Consistent Chip Tabs */}
          <div
            role="tablist"
            aria-label="Notification sections"
            className="grid grid-cols-3 gap-1.5"
            onPointerDown={e => e.stopPropagation()}
          >
            <StitchChip
              active={activeSubTab === 'reminders'}
              onClick={() => selectSubTab('reminders')}
              icon={<Clock className="w-3 h-3" />}
              count={activeAlertCount}
              size="md"
              className="w-full"
            >
              Alerts
            </StitchChip>
            <StitchChip
              active={activeSubTab === 'history'}
              onClick={() => selectSubTab('history')}
              icon={<History className="w-3 h-3" />}
              count={notificationHistory.length}
              size="md"
              className="w-full"
            >
              History
            </StitchChip>
            <StitchChip
              active={activeSubTab === 'alarm_history'}
              onClick={() => selectSubTab('alarm_history')}
              icon={<Bell className="w-3 h-3" />}
              count={alarmHistory.length}
              size="md"
              className="w-full"
            >
              Alarms
            </StitchChip>
          </div>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-3.5 py-3.5 space-y-4 overflow-anchor-none">
          {sysPerm !== 'granted' && sysPerm !== 'unsupported' && (
            <SoftCard tone="lavender" padding="sm" className="flex items-center justify-between gap-2.5">
              <div className="min-w-0">
                <div className="text-[12px] font-extrabold text-[var(--ui-ink)]">
                  System Notifications
                </div>
                <p className="text-[11px] text-[var(--ui-muted)] leading-snug mt-0.5 truncate">
                  Allow device banners & lock-screen alarms.
                </p>
              </div>
              <button
                type="button"
                disabled={sysPerm === 'checking'}
                onClick={async () => {
                  if (sysPerm === 'checking') return;
                  const granted = await notificationService.requestPermission();
                  const resolved = await notificationService.checkPermissionAsync();
                  setSysPerm(resolved);
                  if (granted) {
                    await notificationService.testNotificationAlert();
                  }
                }}
                className="min-h-[48px] px-4 rounded-full bg-[var(--ui-brand)] text-white dark:text-[#0b0c12] text-xs font-bold shrink-0 transition cursor-pointer disabled:opacity-50"
              >
                {sysPerm === 'checking' ? 'Checking...' : sysPerm === 'denied' ? 'Blocked' : 'Enable'}
              </button>
            </SoftCard>
          )}

          <MotionTabContent active={activeSubTab === 'reminders'} direction={subTabDir}>
            <div className="space-y-4">
              {/* Missed Reminders Catch-Up Section (Last 12h) */}
              {(() => {
                const missedUnread = unreadNotifications.filter(
                  n => Boolean(n.isMissed) || n.id.startsWith('missed_')
                );
                if (missedUnread.length === 0) return null;
                return (
                  <div className="space-y-1.5">
                    <SectionHeader
                      title="Missed"
                      count={missedUnread.length}
                      toneClass="text-amber-700 dark:text-amber-400"
                      action={
                        <button
                          type="button"
                          onClick={() => {
                            missedUnread.forEach(n => {
                              markNotificationRead(n.id);
                              dismissNotification(n.id);
                            });
                          }}
                          className="min-h-[36px] px-2 text-[11px] font-bold text-[var(--ui-brand)] hover:underline cursor-pointer"
                        >
                          Dismiss missed
                        </button>
                      }
                    />
                    <div className="space-y-[3px]">
                      {missedUnread.map((notif, idx) => {
                        const resolvedSource = notif.source || notif.category;
                        const resolvedEntityId = notif.entityId || notif.taskId;
                        const isActionable = Boolean(resolvedEntityId || resolvedSource === 'water');
                        const actionConfig =
                          resolvedSource === 'medication'
                            ? { primaryAction: 'taken', primaryLabel: 'Taken', skipLabel: 'Skip Dose' }
                            : resolvedSource === 'bill' || resolvedSource === 'bills'
                              ? { primaryAction: 'paid', primaryLabel: 'Mark Paid', skipLabel: 'Skip' }
                              : resolvedSource === 'water'
                                ? { primaryAction: 'drink', primaryLabel: '+250 ml', skipLabel: 'Skip' }
                                : { primaryAction: 'done', primaryLabel: 'Done', skipLabel: 'Skip' };

                        const itemPayload =
                          notif.payload ??
                          buildNotificationPayload({
                            type: resolvedSource,
                            id: resolvedEntityId || notif.id,
                            occurrenceDate: notif.occurrenceDate,
                            scheduledTime: notif.scheduledTime,
                          });

                        const triggerMissedAction = (action: string) => {
                          const actionPayload = buildNotificationPayload({
                            type: itemPayload.type,
                            id: itemPayload.id,
                            occurrenceDate: itemPayload.occurrenceDate ?? notif.occurrenceDate,
                            subtaskId: itemPayload.subtaskId,
                            scheduledTime: itemPayload.scheduledTime ?? notif.scheduledTime,
                            action,
                          });
                          window.dispatchEvent(
                            new CustomEvent(NOTIFICATION_ACTION_EVENT, {
                              detail: {
                                action,
                                entityId: resolvedEntityId,
                                taskId: notif.taskId || resolvedEntityId,
                                ...(actionPayload.occurrenceDate
                                  ? { occurrenceDate: actionPayload.occurrenceDate }
                                  : {}),
                                ...(actionPayload.scheduledTime
                                  ? { scheduledTime: actionPayload.scheduledTime }
                                  : {}),
                                category: resolvedSource,
                                payload: actionPayload,
                              },
                            })
                          );
                          markNotificationRead(notif.id);
                          dismissNotification(notif.id);
                        };

                        return (
                          <UnifiedNotificationRow
                            key={notif.id}
                            className={`${getPetalGroupRadiusClass(idx, missedUnread.length, true)} border-amber-300/80 dark:border-amber-800/60 bg-amber-50/75 dark:bg-amber-950/25`}
                            onClick={() =>
                              openNotificationTarget(
                                {
                                  type: resolvedSource,
                                  id: resolvedEntityId || notif.id,
                                  occurrenceDate: notif.occurrenceDate,
                                  scheduledTime: notif.scheduledTime,
                                },
                                notif.payload,
                                notif.id
                              )
                            }
                            icon={renderCategoryBadge(notif.category)}
                            badge={
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[9px] font-extrabold uppercase shrink-0">
                                Missed
                              </span>
                            }
                            title={notif.title}
                            body={notif.body}
                            time={formatTimestamp(notif.timestamp)}
                            trailing={
                              <button
                                type="button"
                                onClick={() => {
                                  markNotificationRead(notif.id);
                                  dismissNotification(notif.id);
                                }}
                                className="min-w-[48px] min-h-[48px] rounded-full bg-white/90 dark:bg-zinc-800 hover:bg-amber-100 text-slate-600 dark:text-zinc-300 flex items-center justify-center transition cursor-pointer"
                                title="Mark read"
                                aria-label="Mark read"
                              >
                                <Check className="w-4 h-4 stroke-[2.5]" />
                              </button>
                            }
                            actions={
                              isActionable ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => triggerMissedAction(actionConfig.primaryAction)}
                                    className="min-h-[48px] px-4 rounded-full bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition cursor-pointer"
                                  >
                                    {actionConfig.primaryLabel}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => triggerMissedAction('skip')}
                                    className="min-h-[48px] px-4 rounded-full bg-[var(--ui-surface-2)] text-[var(--ui-ink)] border border-[var(--ui-divider-dash)] text-xs font-bold transition cursor-pointer"
                                  >
                                    {actionConfig.skipLabel}
                                  </button>
                                </>
                              ) : undefined
                            }
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Unread Notifications Section */}
              {(() => {
                const regularUnread = unreadNotifications.filter(
                  n => !n.isMissed && !n.id.startsWith('missed_')
                );
                if (regularUnread.length === 0) return null;
                return (
                  <div className="space-y-1.5">
                    <SectionHeader
                      title="Unread"
                      count={regularUnread.length}
                      toneClass="text-rose-600 dark:text-rose-400"
                      action={
                        <button
                          type="button"
                          onClick={markAllUnreadRead}
                          className="min-h-[36px] px-2 text-[11px] font-bold text-[var(--ui-brand)] hover:underline cursor-pointer"
                        >
                          Mark all read
                        </button>
                      }
                    />
                    <div className="space-y-[3px]">
                      {regularUnread.map((notif, idx) => {
                        const resolvedSource = notif.source || notif.category;
                        const resolvedEntityId = notif.entityId || notif.taskId;
                        const isActionable = Boolean(resolvedEntityId || resolvedSource === 'water');
                        const actionConfig =
                          resolvedSource === 'medication'
                            ? { primaryAction: 'taken', primaryLabel: 'Taken', skipLabel: 'Skip Dose', snoozes: [5, 10] }
                            : resolvedSource === 'bill' || resolvedSource === 'bills'
                              ? { primaryAction: 'paid', primaryLabel: 'Mark Paid', skipLabel: 'Skip', snoozes: [10, 30] }
                              : resolvedSource === 'water'
                                ? { primaryAction: 'drink', primaryLabel: '+250 ml', skipLabel: 'Skip', snoozes: [15, 30] }
                                : resolvedSource === 'habit'
                                  ? { primaryAction: 'done', primaryLabel: 'Done', skipLabel: 'Skip Today', snoozes: [5, 10] }
                                  : { primaryAction: 'done', primaryLabel: 'Done', skipLabel: 'Skip', snoozes: [5, 10] };

                        const itemPayload =
                          notif.payload ??
                          buildNotificationPayload({
                            type: resolvedSource,
                            id: resolvedEntityId || notif.id,
                            occurrenceDate: notif.occurrenceDate,
                            scheduledTime: notif.scheduledTime,
                          });

                        const triggerDrawerAction = (action: string) => {
                          const actionPayload = buildNotificationPayload({
                            type: itemPayload.type,
                            id: itemPayload.id,
                            occurrenceDate: itemPayload.occurrenceDate ?? notif.occurrenceDate,
                            subtaskId: itemPayload.subtaskId,
                            scheduledTime: itemPayload.scheduledTime ?? notif.scheduledTime,
                            action,
                          });
                          window.dispatchEvent(
                            new CustomEvent(NOTIFICATION_ACTION_EVENT, {
                              detail: {
                                action,
                                entityId: resolvedEntityId,
                                taskId: notif.taskId || resolvedEntityId,
                                ...(actionPayload.occurrenceDate
                                  ? { occurrenceDate: actionPayload.occurrenceDate }
                                  : {}),
                                ...(actionPayload.scheduledTime
                                  ? { scheduledTime: actionPayload.scheduledTime }
                                  : {}),
                                category: resolvedSource,
                                payload: actionPayload,
                              },
                            })
                          );
                          markNotificationRead(notif.id);
                          dismissNotification(notif.id);
                        };

                        return (
                          <UnifiedNotificationRow
                            key={notif.id}
                            className={`${getPetalGroupRadiusClass(idx, regularUnread.length, true)} border-indigo-200/80 dark:border-indigo-900/50`}
                            onClick={() =>
                              openNotificationTarget(
                                {
                                  type: resolvedSource,
                                  id: resolvedEntityId || notif.id,
                                  occurrenceDate: notif.occurrenceDate,
                                  scheduledTime: notif.scheduledTime,
                                },
                                notif.payload,
                                notif.id
                              )
                            }
                            icon={renderCategoryBadge(notif.category)}
                            title={notif.title}
                            body={notif.body}
                            time={formatTimestamp(notif.timestamp)}
                            trailing={
                              <button
                                type="button"
                                onClick={() => {
                                  markNotificationRead(notif.id);
                                  dismissNotification(notif.id);
                                }}
                                className="min-w-[48px] min-h-[48px] rounded-full bg-[var(--ui-surface-2)] hover:bg-indigo-100 dark:hover:bg-indigo-950 text-[var(--ui-muted)] hover:text-[var(--ui-ink)] flex items-center justify-center transition cursor-pointer"
                                title="Mark read"
                                aria-label="Mark read"
                              >
                                <Check className="w-4 h-4 stroke-[2.5]" />
                              </button>
                            }
                            actions={
                              isActionable ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => triggerDrawerAction(actionConfig.primaryAction)}
                                    className="min-h-[48px] px-4 rounded-full bg-[var(--ui-brand)] text-white dark:text-[#0b0c12] text-xs font-bold transition cursor-pointer"
                                  >
                                    {actionConfig.primaryLabel}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => triggerDrawerAction('skip')}
                                    className="min-h-[48px] px-3.5 rounded-full bg-[var(--ui-surface-2)] text-[var(--ui-ink)] border border-[var(--ui-divider-dash)] text-xs font-bold transition cursor-pointer"
                                  >
                                    {actionConfig.skipLabel}
                                  </button>
                                  {actionConfig.snoozes.map(mins => (
                                    <button
                                      key={mins}
                                      type="button"
                                      onClick={() => triggerDrawerAction(`snooze_${mins}`)}
                                      className="min-h-[48px] px-3 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/50 text-xs font-bold transition cursor-pointer tabular-nums"
                                    >
                                      {mins}m
                                    </button>
                                  ))}
                                </>
                              ) : undefined
                            }
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Hydration Quick Card */}
              <SoftCard tone="sage" padding="sm" className="flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  {renderCategoryBadge('water')}
                  <div className="min-w-0">
                    <h5 className="text-[12px] font-extrabold text-[var(--ui-ink)] leading-tight truncate">
                      Hydration
                    </h5>
                    <p className="text-[11px] font-medium text-[var(--ui-muted)] tabular-nums truncate">
                      {currentWaterMl} / {hydration.targetMl} ml today
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    addWater(250);
                    onClose();
                  }}
                  className="min-h-[48px] px-4 text-xs font-extrabold rounded-full bg-cyan-600 hover:bg-cyan-500 text-white transition cursor-pointer shrink-0"
                >
                  +250 ml
                </button>
              </SoftCard>

              <DashedDivider />

              {/* Medication Reminders */}
              <div className="space-y-1.5">
                <SectionHeader
                  title="Medications"
                  count={scheduledMeds.length}
                  icon={<Pill className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />}
                  action={
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('medications');
                        onClose();
                      }}
                      className="min-h-[36px] px-2 text-[var(--ui-brand)] hover:underline font-bold text-[11px] cursor-pointer"
                    >
                      View all
                    </button>
                  }
                />
                {scheduledMeds.length === 0 ? (
                  <SoftCard padding="sm" className="text-[11.5px] text-[var(--ui-muted)]">
                    No medications scheduled today.
                  </SoftCard>
                ) : (
                  <div className="space-y-[3px]">
                    {scheduledMeds.map((m, idx) => (
                      <UnifiedNotificationRow
                        key={m.id}
                        className={getPetalGroupRadiusClass(idx, scheduledMeds.length, true)}
                        onClick={() =>
                          openNotificationTarget({
                            type: 'medication',
                            id: m.id,
                            scheduledTime: m.schedules[0]?.time,
                          })
                        }
                        icon={renderCategoryBadge('medication')}
                        title={m.name}
                        body={m.dosage}
                        time={m.schedules.map(s => s.time).join(', ')}
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Priority Tasks Due */}
              <div className="space-y-1.5">
                <SectionHeader
                  title="Priority Tasks"
                  count={urgentTasks.length}
                  icon={<CheckSquare className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />}
                  action={
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('tasks');
                        onClose();
                      }}
                      className="min-h-[36px] px-2 text-[var(--ui-brand)] hover:underline font-bold text-[11px] cursor-pointer"
                    >
                      Open tasks
                    </button>
                  }
                />
                {urgentTasks.length === 0 ? (
                  <SoftCard padding="sm" className="text-[11.5px] text-[var(--ui-muted)]">
                    No priority tasks pending.
                  </SoftCard>
                ) : (
                  <div className="space-y-[3px]">
                    {urgentTasks.slice(0, 5).map((t, idx, arr) => (
                      <UnifiedNotificationRow
                        key={t.id}
                        className={getPetalGroupRadiusClass(idx, arr.length, true)}
                        onClick={() =>
                          openNotificationTarget({
                            type: 'task',
                            id: t.id,
                            occurrenceDate: t.dueDate,
                          })
                        }
                        icon={renderCategoryBadge('task')}
                        badge={<PriorityChip priority={t.priority === 'high' ? 'high' : 'medium'} />}
                        title={t.title}
                        body={t.notes || t.category || undefined}
                        time={t.dueDate || undefined}
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Pending Bills */}
              <div className="space-y-1.5">
                <SectionHeader
                  title="Pending Bills"
                  count={unpaidBills.length}
                  icon={<ReceiptText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />}
                  action={
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('bills');
                        onClose();
                      }}
                      className="min-h-[36px] px-2 text-[var(--ui-brand)] hover:underline font-bold text-[11px] cursor-pointer"
                    >
                      View bills
                    </button>
                  }
                />
                {unpaidBills.length === 0 ? (
                  <SoftCard padding="sm" className="text-[11.5px] text-[var(--ui-muted)]">
                    All bills are paid!
                  </SoftCard>
                ) : (
                  <div className="space-y-[3px]">
                    {unpaidBills.slice(0, 4).map((b, idx, arr) => (
                      <UnifiedNotificationRow
                        key={b.id}
                        className={getPetalGroupRadiusClass(idx, arr.length, true)}
                        onClick={() =>
                          openNotificationTarget({
                            type: 'bill',
                            id: b.id,
                            occurrenceDate: b.dueDate,
                          })
                        }
                        icon={renderCategoryBadge('bills')}
                        title={b.title}
                        body={`Due: ${b.dueDate}`}
                        time={`₹${b.amount.toLocaleString()}`}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </MotionTabContent>

          <MotionTabContent active={activeSubTab === 'alarm_history'} direction={subTabDir}>
            {(() => {
              const filteredAlarmHistory = alarmHistory.filter(item => {
                if (alarmHistoryFilter === 'all') return true;
                return item.status === alarmHistoryFilter;
              });

              return (
                <div className="space-y-3">
                <SectionHeader
                  title="Alarm Log"
                  count={filteredAlarmHistory.length}
                  action={
                    alarmHistory.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => clearAlarmHistory()}
                        className="min-h-[36px] px-2 flex items-center gap-1 text-[11px] font-bold text-rose-500 hover:text-rose-600 transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Clear</span>
                      </button>
                    ) : undefined
                  }
                />

                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
                  {(['all', 'completed', 'snoozed', 'skipped', 'dismissed'] as const).map(f => (
                    <StitchChip
                      key={f}
                      active={alarmHistoryFilter === f}
                      onClick={() => setAlarmHistoryFilter(f)}
                      className="capitalize"
                    >
                      {f}
                    </StitchChip>
                  ))}
                </div>

                {filteredAlarmHistory.length === 0 ? (
                  <SoftCard tone="cream" padding="lg" className="text-center space-y-2">
                    <PetalShapeBadge
                      shape="cookie12"
                      sizeClass="w-12 h-12 mx-auto"
                      fillClass="text-slate-200 dark:text-zinc-800"
                      strokeClass="text-slate-300 dark:text-zinc-700"
                    >
                      <Bell className="w-5 h-5 text-[var(--ui-muted)]" />
                    </PetalShapeBadge>
                    <h4 className="text-[13px] font-extrabold text-[var(--ui-ink)]">
                      No Alarm History
                    </h4>
                    <p className="text-[11.5px] text-[var(--ui-muted)] max-w-[240px] mx-auto leading-relaxed">
                      Completed, snoozed, skipped, and dismissed alerts will appear here.
                    </p>
                  </SoftCard>
                ) : (
                  <div className="space-y-[3px]">
                    {filteredAlarmHistory.map((item, idx) => {
                      const statusPill =
                        item.status === 'completed'
                          ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                          : item.status === 'snoozed'
                            ? 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                            : item.status === 'skipped'
                              ? 'bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                              : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400';

                      return (
                        <UnifiedNotificationRow
                          key={item.id}
                          className={getPetalGroupRadiusClass(idx, filteredAlarmHistory.length, true)}
                          onClick={() =>
                            openNotificationTarget(
                              {
                                type: item.category,
                                id: item.alarmId,
                              },
                              item.payload
                            )
                          }
                          icon={renderCategoryBadge(item.category)}
                          badge={
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider shrink-0 ${statusPill}`}>
                              {item.status}
                            </span>
                          }
                          title={item.title}
                          body={item.subtitle || item.category}
                          time={formatTimestamp(item.triggeredAt)}
                        />
                      );
                    })}
                  </div>
                )}
                </div>
              );
            })()}
          </MotionTabContent>

          <MotionTabContent active={activeSubTab === 'history'} direction={subTabDir}>
            {(() => {
              const filteredHistory = notificationHistory.filter(notif => {
              if (historyFilter === 'all') return true;
              if (historyFilter === 'quote') {
                return (
                  notif.category === 'quote' ||
                  notif.title.toLowerCase().includes('wisdom') ||
                  notif.title.toLowerCase().includes('quote')
                );
              }
              if (historyFilter === 'task') {
                return (
                  notif.category === 'task' ||
                  notif.category === 'bill' ||
                  notif.category === 'bills'
                );
              }
              if (historyFilter === 'medication') {
                return notif.category === 'medication' || notif.category === 'water';
              }
              return true;
            });

            return (
              <div className="space-y-3">
                <div className="space-y-2">
                  <SectionHeader
                    title="History"
                    count={filteredHistory.length}
                    action={
                      notificationHistory.length > 0 ? (
                        <button
                          type="button"
                          id="btn-clear-notif-history"
                          onClick={() => clearNotificationHistory()}
                          className="min-h-[36px] px-2 flex items-center gap-1 text-[11px] font-bold text-rose-500 hover:text-rose-600 transition cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Clear</span>
                        </button>
                      ) : undefined
                    }
                  />

                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'quote', label: 'Quotes' },
                        { id: 'task', label: 'Tasks' },
                        { id: 'medication', label: 'Meds' },
                      ] as const
                    ).map(tab => (
                      <StitchChip
                        key={tab.id}
                        active={historyFilter === tab.id}
                        onClick={() => setHistoryFilter(tab.id)}
                      >
                        {tab.label}
                      </StitchChip>
                    ))}
                  </div>
                </div>

                {filteredHistory.length === 0 ? (
                  <SoftCard tone="cream" padding="lg" className="text-center space-y-2">
                    <PetalShapeBadge
                      shape="flower"
                      sizeClass="w-12 h-12 mx-auto"
                      fillClass="text-slate-200 dark:text-zinc-800"
                      strokeClass="text-slate-300 dark:text-zinc-700"
                    >
                      <History className="w-5 h-5 text-[var(--ui-muted)]" />
                    </PetalShapeBadge>
                    <h4 className="text-[13px] font-extrabold text-[var(--ui-ink)]">
                      No Notifications Yet
                    </h4>
                    <p className="text-[11.5px] text-[var(--ui-muted)] max-w-[240px] mx-auto leading-relaxed">
                      Triggered reminders and alerts will be logged here.
                    </p>
                  </SoftCard>
                ) : (() => {
                  const groupedMap = new Map<string, typeof filteredHistory>();
                  filteredHistory.forEach(n => {
                    const cat = n.category || 'system';
                    const list = groupedMap.get(cat) || [];
                    list.push(n);
                    groupedMap.set(cat, list);
                  });

                  return (
                    <div className="space-y-3.5">
                      {Array.from(groupedMap.entries()).map(([cat, items]) => (
                        <div key={cat} className="space-y-1.5">
                          <SectionHeader title={cat} count={items.length} />

                          <div className="space-y-[3px]">
                            {items.map((notif, idx) => (
                              <UnifiedNotificationRow
                                key={notif.id}
                                className={getPetalGroupRadiusClass(idx, items.length, true)}
                                onClick={() =>
                                  openNotificationTarget(
                                    {
                                      type: notif.source || notif.category,
                                      id: notif.entityId || notif.taskId || notif.id,
                                      occurrenceDate: notif.occurrenceDate,
                                      scheduledTime: notif.scheduledTime,
                                    },
                                    notif.payload,
                                    notif.read ? undefined : notif.id
                                  )
                                }
                                icon={renderCategoryBadge(notif.category)}
                                badge={
                                  notif.isMissed || notif.id.startsWith('missed_') ? (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[9px] font-extrabold uppercase shrink-0">
                                      Missed
                                    </span>
                                  ) : undefined
                                }
                                title={notif.title}
                                body={notif.body}
                                time={formatTimestamp(notif.timestamp)}
                              />
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            );
          })()}
          </MotionTabContent>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-[var(--ui-surface)] border-t border-[var(--ui-divider-dash)] flex items-center justify-between gap-2 text-xs pb-[max(0.625rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => setIsSettingsModalOpen(true)}
            className="min-h-[48px] px-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--ui-muted)] hover:text-[var(--ui-ink)] transition cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <span>Notification Settings</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] px-5 rounded-full bg-[var(--ui-surface-2)] text-[var(--ui-ink)] border border-[var(--ui-divider-dash)] text-xs font-bold hover:opacity-90 transition cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>

      {/* Notification & Alarm Settings Modal */}
      <NotificationSettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
      />
    </div>
  );
});
