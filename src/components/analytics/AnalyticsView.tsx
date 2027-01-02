import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Clock,
  CreditCard,
  Download,
  Droplets,
  FileSpreadsheet,
  Flame,
  Pill,
  X,
} from 'lucide-react';
import { shallowEqual, useAppSelector } from '../../context/AppContext';
import { Bill, DoseLog, Habit, HydrationState, PomodoroSession, TaskItem } from '../../types';
import { DashedDivider, SoftCard, StitchChip } from '../../ui';
import { useUiMode } from '../../ui/uiMode';
import { Presence } from '../../ui/MotionPrimitives';
import { formatLocalDate } from '../../utils/date';
import {
  AnalyticsMetricId,
  AnalyticsMetricResult,
  AnalyticsPoint,
  AnalyticsRange,
  buildBillsMetric,
  buildFocusMetric,
  buildHabitsMetric,
  buildHydrationMetric,
  buildMedicationsMetric,
  buildTasksMetric,
  getRangeDaysCount,
  NOT_ENOUGH_DATA_MESSAGE,
} from '../../utils/analyticsData';
import { loadHydrationHistory } from '../../utils/hydrationHistory';

const RANGE_OPTIONS: Array<{ id: AnalyticsRange; label: string }> = [
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
];

const METRIC_TONE: Record<AnalyticsMetricId, 'lavender' | 'cream' | 'sage' | 'butter' | 'peach' | 'default'> = {
  tasks: 'lavender',
  habits: 'cream',
  medications: 'sage',
  focus: 'butter',
  bills: 'peach',
  hydration: 'default',
};

const METRIC_ICON: Record<AnalyticsMetricId, React.ReactNode> = {
  tasks: <CheckCircle2 className="w-4 h-4" aria-hidden="true" />,
  habits: <Flame className="w-4 h-4" aria-hidden="true" />,
  medications: <Pill className="w-4 h-4" aria-hidden="true" />,
  focus: <Clock className="w-4 h-4" aria-hidden="true" />,
  bills: <CreditCard className="w-4 h-4" aria-hidden="true" />,
  hydration: <Droplets className="w-4 h-4" aria-hidden="true" />,
};

interface PlainChartProps {
  points: AnalyticsPoint[];
  chartType: 'bar' | 'line';
  height?: number;
  animate: boolean;
  showLabels?: boolean;
}

const PlainMetricChart: React.FC<PlainChartProps> = React.memo(
  ({ points, chartType, height = 56, animate, showLabels = false }) => {
    const width = 280;
    const padY = 6;
    const innerH = height - padY * 2;
    const maxVal = useMemo(() => {
      let max = 0;
      for (const p of points) {
        if (p.value > max) max = p.value;
      }
      return max > 0 ? max : 1;
    }, [points]);

    if (points.length === 0) {
      return null;
    }

    if (chartType === 'bar') {
      const slotW = width / points.length;
      const barW = Math.max(3, Math.min(20, slotW * 0.62));
      return (
        <div className="w-full">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full overflow-visible"
            style={{ height }}
            role="img"
            aria-label="Metric bar chart"
          >
            <line
              x1={0}
              y1={height - padY}
              x2={width}
              y2={height - padY}
              stroke="var(--ui-divider-dash)"
              strokeWidth={1}
            />
            {points.map((p, i) => {
              const ratio = p.value > 0 ? p.value / maxVal : 0;
              const barH = p.value > 0 ? Math.max(3, Math.round(ratio * innerH)) : 2;
              const x = i * slotW + (slotW - barW) / 2;
              const y = height - padY - barH;
              const hasValue = p.hasRecord && p.value > 0;
              return (
                <rect
                  key={p.key}
                  x={x}
                  y={y}
                  width={barW}
                  height={barH}
                  rx={Math.min(3, barW / 2)}
                  fill={hasValue ? 'var(--ui-brand)' : 'var(--ui-divider-dash)'}
                  opacity={hasValue ? 1 : 0.4}
                  className={animate && hasValue ? 'ui-analytics-bar ui-analytics-bar--animate' : 'ui-analytics-bar'}
                />
              );
            })}
          </svg>
          {showLabels && points.length > 0 && (
            <div className="flex justify-between text-[10px] font-semibold text-[var(--ui-muted)] mt-1 tabular-nums">
              <span>{points[0].label}</span>
              <span>{points[Math.floor(points.length / 2)].label}</span>
              <span>{points[points.length - 1].label}</span>
            </div>
          )}
        </div>
      );
    }

    const stepX = points.length > 1 ? width / (points.length - 1) : 0;
    const coords = points.map((p, i) => {
      const x = points.length > 1 ? i * stepX : width / 2;
      const ratio = p.value > 0 ? p.value / maxVal : 0;
      const y = height - padY - ratio * innerH;
      return { x, y, hasRecord: p.hasRecord };
    });
    const pathD = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(' ');

    return (
      <div className="w-full">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full overflow-visible"
          style={{ height }}
          role="img"
          aria-label="Metric trend line"
        >
          <line
            x1={0}
            y1={height - padY}
            x2={width}
            y2={height - padY}
            stroke="var(--ui-divider-dash)"
            strokeWidth={1}
          />
          <path
            d={pathD}
            fill="none"
            stroke="var(--ui-brand)"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className={animate ? 'ui-analytics-line ui-analytics-line--animate' : 'ui-analytics-line'}
          />
          {coords.map((c, i) =>
            c.hasRecord ? (
              <circle
                key={points[i].key}
                cx={c.x}
                cy={c.y}
                r={points.length <= 12 ? 3 : 2}
                fill="var(--ui-brand)"
              />
            ) : null
          )}
        </svg>
        {showLabels && points.length > 0 && (
          <div className="flex justify-between text-[10px] font-semibold text-[var(--ui-muted)] mt-1 tabular-nums">
            <span>{points[0].label}</span>
            <span>{points[Math.floor(points.length / 2)].label}</span>
            <span>{points[points.length - 1].label}</span>
          </div>
        )}
      </div>
    );
  }
);

interface MetricCardShellProps {
  metric: AnalyticsMetricResult;
  animate: boolean;
  onSelect: (id: AnalyticsMetricId) => void;
}

const MetricCardShell: React.FC<MetricCardShellProps> = React.memo(
  ({ metric, animate, onSelect }) => {
    const { isMinimal } = useUiMode();

    return (
      <button
        type="button"
        data-analytics-card={metric.id}
        data-ui-mode={isMinimal ? 'minimal' : 'funky'}
        onClick={() => onSelect(metric.id)}
        className="w-full text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-brand)] rounded-[24px] min-h-[48px]"
      >
        <SoftCard tone={METRIC_TONE[metric.id]} padding="md" className="w-full">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-[var(--ui-muted)]">
                <span className="shrink-0">{METRIC_ICON[metric.id]}</span>
                <span className="text-xs font-bold uppercase tracking-wider truncate">
                  {metric.title}
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2 flex-wrap">
                <span
                  className="text-3xl font-extrabold tracking-tight tabular-nums text-[var(--ui-ink)] leading-none"
                  style={{ fontFamily: 'var(--ui-font-display)' }}
                >
                  {metric.valueLabel}
                </span>
                {metric.hasEnoughData && metric.unit && (
                  <span className="text-xs font-semibold text-[var(--ui-muted)]">
                    {metric.unit}
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xs font-medium text-[var(--ui-muted)]">
                {metric.subtitle}
              </p>
            </div>
            <span className="shrink-0 w-9 h-9 rounded-full bg-[var(--ui-surface-2)] text-[var(--ui-muted)] inline-flex items-center justify-center mt-0.5">
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </span>
          </div>

          <div className="mt-4 pt-3 border-t border-[var(--ui-divider-dash)]" style={{ borderTopStyle: isMinimal ? 'solid' : 'dashed' }}>
            {metric.hasEnoughData ? (
              <PlainMetricChart
                points={metric.points}
                chartType={metric.chartType}
                height={52}
                animate={animate}
              />
            ) : (
              <div className="h-[52px] flex items-center justify-center text-xs font-semibold text-[var(--ui-muted)]">
                {NOT_ENOUGH_DATA_MESSAGE}
              </div>
            )}
          </div>
        </SoftCard>
      </button>
    );
  }
);

interface CardSliceProps {
  range: AnalyticsRange;
  todayStr: string;
  animate: boolean;
  onSelect: (id: AnalyticsMetricId) => void;
}

const TasksMetricCard: React.FC<CardSliceProps> = React.memo(({ range, todayStr, animate, onSelect }) => {
  const tasks = useAppSelector(s => s.tasks || []);
  const metric = useMemo(() => buildTasksMetric(tasks, range, todayStr), [tasks, range, todayStr]);
  return <MetricCardShell metric={metric} animate={animate} onSelect={onSelect} />;
});

const HabitsMetricCard: React.FC<CardSliceProps> = React.memo(({ range, todayStr, animate, onSelect }) => {
  const habits = useAppSelector(s => s.habits || []);
  const metric = useMemo(() => buildHabitsMetric(habits, range, todayStr), [habits, range, todayStr]);
  return <MetricCardShell metric={metric} animate={animate} onSelect={onSelect} />;
});

const MedicationsMetricCard: React.FC<CardSliceProps> = React.memo(({ range, todayStr, animate, onSelect }) => {
  const doseLogs = useAppSelector(s => s.doseLogs || []);
  const metric = useMemo(() => buildMedicationsMetric(doseLogs, range, todayStr), [doseLogs, range, todayStr]);
  return <MetricCardShell metric={metric} animate={animate} onSelect={onSelect} />;
});

const FocusMetricCard: React.FC<CardSliceProps> = React.memo(({ range, todayStr, animate, onSelect }) => {
  const pomodoroLogs = useAppSelector(s => s.pomodoroLogs || []);
  const metric = useMemo(() => buildFocusMetric(pomodoroLogs, range, todayStr), [pomodoroLogs, range, todayStr]);
  return <MetricCardShell metric={metric} animate={animate} onSelect={onSelect} />;
});

const BillsMetricCard: React.FC<CardSliceProps> = React.memo(({ range, todayStr, animate, onSelect }) => {
  const { bills, currencySymbol, formatCurrency } = useAppSelector(
    s => ({
      bills: s.bills || [],
      currencySymbol: s.currencySymbol || '₹',
      formatCurrency: s.formatCurrency,
    }),
    shallowEqual
  );
  const metric = useMemo(() => {
    const fmt = (amt: number) =>
      formatCurrency ? formatCurrency(amt) : `${currencySymbol}${amt.toLocaleString()}`;
    return buildBillsMetric(bills, range, fmt, todayStr);
  }, [bills, currencySymbol, formatCurrency, range, todayStr]);
  return <MetricCardShell metric={metric} animate={animate} onSelect={onSelect} />;
});

const HydrationMetricCard: React.FC<CardSliceProps> = React.memo(({ range, todayStr, animate, onSelect }) => {
  const hydration = useAppSelector(s => s.hydration);
  const metric = useMemo(() => {
    const history = loadHydrationHistory();
    return buildHydrationMetric(hydration, history, range, todayStr);
  }, [hydration, range, todayStr]);
  return <MetricCardShell metric={metric} animate={animate} onSelect={onSelect} />;
});

interface DetailSheetProps {
  metricId: AnalyticsMetricId;
  range: AnalyticsRange;
  todayStr: string;
  onClose: () => void;
}

const MetricDetailSheet: React.FC<DetailSheetProps> = React.memo(
  ({ metricId, range, todayStr, onClose }) => {
    const { isMinimal } = useUiMode();
    const slice = useAppSelector(
      s => ({
        tasks: metricId === 'tasks' ? (s.tasks || ([] as TaskItem[])) : ([] as TaskItem[]),
        habits: metricId === 'habits' ? (s.habits || ([] as Habit[])) : ([] as Habit[]),
        doseLogs: metricId === 'medications' ? (s.doseLogs || ([] as DoseLog[])) : ([] as DoseLog[]),
        pomodoroLogs: metricId === 'focus' ? (s.pomodoroLogs || ([] as PomodoroSession[])) : ([] as PomodoroSession[]),
        bills: metricId === 'bills' ? (s.bills || ([] as Bill[])) : ([] as Bill[]),
        hydration: metricId === 'hydration' ? (s.hydration as HydrationState | undefined) : undefined,
        currencySymbol: s.currencySymbol || '₹',
        formatCurrency: s.formatCurrency,
      }),
      shallowEqual
    );

    const metric = useMemo(() => {
      const fmt = (amt: number) =>
        slice.formatCurrency ? slice.formatCurrency(amt) : `${slice.currencySymbol}${amt.toLocaleString()}`;
      switch (metricId) {
        case 'tasks':
          return buildTasksMetric(slice.tasks, range, todayStr);
        case 'habits':
          return buildHabitsMetric(slice.habits, range, todayStr);
        case 'medications':
          return buildMedicationsMetric(slice.doseLogs, range, todayStr);
        case 'focus':
          return buildFocusMetric(slice.pomodoroLogs, range, todayStr);
        case 'bills':
          return buildBillsMetric(slice.bills, range, fmt, todayStr);
        case 'hydration':
          return buildHydrationMetric(slice.hydration, loadHydrationHistory(), range, todayStr);
      }
    }, [metricId, range, todayStr, slice]);

    const recentRows = useMemo(
      () => [...metric.dailyBreakdown].reverse().slice(0, 60),
      [metric.dailyBreakdown]
    );

    return (
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="analytics-detail-title"
          data-ui-mode={isMinimal ? 'minimal' : 'funky'}
          onClick={e => e.stopPropagation()}
          className="w-full sm:max-w-lg max-h-[88dvh] flex flex-col rounded-t-[24px] sm:rounded-[24px] bg-[var(--ui-surface)] text-[var(--ui-ink)] border border-[var(--ui-stitch-border)] pb-safe overflow-hidden"
        >
          <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[var(--ui-muted)]">
                {METRIC_ICON[metric.id]}
                <span className="text-[11px] font-bold uppercase tracking-wider">
                  {getRangeDaysCount(range)}-day breakdown
                </span>
              </div>
              <h3 id="analytics-detail-title" className="text-lg font-extrabold tracking-tight truncate mt-0.5">
                {metric.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close detail sheet"
              className="min-w-[48px] min-h-[48px] rounded-full bg-[var(--ui-surface-2)] text-[var(--ui-ink)] inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <DashedDivider />

          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span
                className="text-4xl font-extrabold tracking-tight tabular-nums leading-none"
                style={{ fontFamily: 'var(--ui-font-display)' }}
              >
                {metric.valueLabel}
              </span>
              {metric.hasEnoughData && metric.unit && (
                <span className="text-sm font-semibold text-[var(--ui-muted)]">{metric.unit}</span>
              )}
            </div>
            <p className="text-xs font-medium text-[var(--ui-muted)] -mt-2">{metric.subtitle}</p>

            {metric.hasEnoughData ? (
              <>
                <SoftCard tone="default" padding="sm">
                  <PlainMetricChart
                    points={metric.points}
                    chartType={metric.chartType}
                    height={96}
                    animate={false}
                    showLabels
                  />
                </SoftCard>

                <div className="grid grid-cols-2 gap-3">
                  <SoftCard tone="sage" padding="sm" data-best-day="true">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ui-muted)]">
                      Best day
                    </div>
                    <div className="text-base font-extrabold tabular-nums mt-1 text-[var(--ui-ink)]">
                      {metric.bestDay ? metric.bestDay.valueLabel : '—'}
                    </div>
                    <div className="text-[11px] font-medium text-[var(--ui-muted)] mt-0.5 truncate">
                      {metric.bestDay ? metric.bestDay.label : NOT_ENOUGH_DATA_MESSAGE}
                    </div>
                  </SoftCard>
                  <SoftCard tone="peach" padding="sm" data-worst-day="true">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ui-muted)]">
                      Lowest day
                    </div>
                    <div className="text-base font-extrabold tabular-nums mt-1 text-[var(--ui-ink)]">
                      {metric.worstDay ? metric.worstDay.valueLabel : '—'}
                    </div>
                    <div className="text-[11px] font-medium text-[var(--ui-muted)] mt-0.5 truncate">
                      {metric.worstDay ? metric.worstDay.label : NOT_ENOUGH_DATA_MESSAGE}
                    </div>
                  </SoftCard>
                </div>

                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--ui-muted)] mb-2">
                    Daily breakdown
                  </h4>
                  <SoftCard tone="default" padding="sm">
                    {recentRows.map((row, idx) => (
                      <React.Fragment key={row.dateStr}>
                        {idx > 0 && <DashedDivider className="my-2" />}
                        <div className="flex items-center justify-between gap-3 py-1">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[var(--ui-ink)] truncate">
                              {row.label}
                            </div>
                            {row.detail && (
                              <div className="text-[11px] text-[var(--ui-muted)]">{row.detail}</div>
                            )}
                          </div>
                          <span className="text-sm font-bold tabular-nums text-[var(--ui-ink)] shrink-0">
                            {row.valueLabel}
                          </span>
                        </div>
                      </React.Fragment>
                    ))}
                  </SoftCard>
                </div>
              </>
            ) : (
              <SoftCard tone="default" padding="md">
                <p className="text-sm font-semibold text-[var(--ui-ink)]">
                  {NOT_ENOUGH_DATA_MESSAGE}
                </p>
                <p className="text-xs text-[var(--ui-muted)] mt-1">
                  Charts and daily comparisons appear automatically once you have real recorded entries for this period.
                </p>
              </SoftCard>
            )}
          </div>
        </div>
      </div>
    );
  }
);

export const AnalyticsView: React.FC = () => {
  const { isMinimal, shouldReduceMotion } = useUiMode();
  const [range, setRange] = useState<AnalyticsRange>('week');
  const [selectedMetricId, setSelectedMetricId] = useState<AnalyticsMetricId | null>(null);
  const animatedRef = useRef(false);

  const shouldAnimateFirstShow = !animatedRef.current && !isMinimal && !shouldReduceMotion;
  if (!animatedRef.current) {
    animatedRef.current = true;
  }

  const todayStr = formatLocalDate();

  const exportSlice = useAppSelector(
    s => ({
      tasks: s.tasks || [],
      habits: s.habits || [],
      doseLogs: s.doseLogs || [],
      pomodoroLogs: s.pomodoroLogs || [],
      bills: s.bills || [],
      hydration: s.hydration,
      currencySymbol: s.currencySymbol || '₹',
      formatCurrency: s.formatCurrency,
    }),
    shallowEqual
  );

  const buildReportMetrics = useCallback(() => {
    const fmt = (amt: number) =>
      exportSlice.formatCurrency
        ? exportSlice.formatCurrency(amt)
        : `${exportSlice.currencySymbol}${amt.toLocaleString()}`;
    return [
      buildTasksMetric(exportSlice.tasks, range, todayStr),
      buildHabitsMetric(exportSlice.habits, range, todayStr),
      buildMedicationsMetric(exportSlice.doseLogs, range, todayStr),
      buildFocusMetric(exportSlice.pomodoroLogs, range, todayStr),
      buildBillsMetric(exportSlice.bills, range, fmt, todayStr),
      buildHydrationMetric(exportSlice.hydration, loadHydrationHistory(), range, todayStr),
    ];
  }, [exportSlice, range, todayStr]);

  const handleExportJSON = useCallback(() => {
    const metrics = buildReportMetrics();
    const report = {
      title: 'Jivan Analytics Report',
      generatedAt: new Date().toISOString(),
      range,
      daysCovered: getRangeDaysCount(range),
      metrics: metrics.map(m => ({
        id: m.id,
        title: m.title,
        value: m.hasEnoughData ? m.valueLabel : null,
        hasEnoughData: m.hasEnoughData,
        recordedDays: m.recordedDays,
        total: m.total,
        average: m.average,
        bestDay: m.bestDay,
        worstDay: m.worstDay,
      })),
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Jivan_Analytics_${range}_${todayStr}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [buildReportMetrics, range, todayStr]);

  const handleExportCSV = useCallback(() => {
    const metrics = buildReportMetrics();
    let csv = 'Metric,Value,HasEnoughData,RecordedDays,Total,Average\n';
    for (const m of metrics) {
      csv += `"${m.title}","${m.hasEnoughData ? m.valueLabel : NOT_ENOUGH_DATA_MESSAGE}",${m.hasEnoughData},${m.recordedDays},${m.total},${m.average}\n`;
    }
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Jivan_Analytics_${range}_${todayStr}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [buildReportMetrics, range, todayStr]);

  const handleSelectMetric = useCallback((id: AnalyticsMetricId) => {
    setSelectedMetricId(id);
  }, []);

  const handleCloseDetail = useCallback(() => {
    setSelectedMetricId(null);
  }, []);

  return (
    <div
      data-analytics-view="true"
      data-ui-mode={isMinimal ? 'minimal' : 'funky'}
      className="w-full max-w-3xl mx-auto space-y-4 pb-8"
    >
      {/* Header & Range Switch */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2
            className="text-2xl font-extrabold tracking-tight text-[var(--ui-ink)]"
            style={{ fontFamily: 'var(--ui-font-display)' }}
          >
            Analytics
          </h2>
          <p className="text-xs font-medium text-[var(--ui-muted)]">
            Your recorded activity over the last {getRangeDaysCount(range)} days
          </p>
        </div>

        <div className="flex items-center gap-1.5" role="group" aria-label="Timeframe">
          {RANGE_OPTIONS.map(opt => (
            <StitchChip
              key={opt.id}
              id={`btn-range-${opt.id}`}
              active={range === opt.id}
              size="md"
              onClick={() => setRange(opt.id)}
              className="min-h-[44px]"
            >
              {opt.label}
            </StitchChip>
          ))}
        </div>
      </div>

      <DashedDivider />

      {/* 6 full-width single-metric cards */}
      <div className="flex flex-col gap-3.5" data-analytics-cards-list="true">
        <TasksMetricCard
          range={range}
          todayStr={todayStr}
          animate={shouldAnimateFirstShow}
          onSelect={handleSelectMetric}
        />
        <HabitsMetricCard
          range={range}
          todayStr={todayStr}
          animate={shouldAnimateFirstShow}
          onSelect={handleSelectMetric}
        />
        <MedicationsMetricCard
          range={range}
          todayStr={todayStr}
          animate={shouldAnimateFirstShow}
          onSelect={handleSelectMetric}
        />
        <FocusMetricCard
          range={range}
          todayStr={todayStr}
          animate={shouldAnimateFirstShow}
          onSelect={handleSelectMetric}
        />
        <BillsMetricCard
          range={range}
          todayStr={todayStr}
          animate={shouldAnimateFirstShow}
          onSelect={handleSelectMetric}
        />
        <HydrationMetricCard
          range={range}
          todayStr={todayStr}
          animate={shouldAnimateFirstShow}
          onSelect={handleSelectMetric}
        />
      </div>

      {/* Export actions */}
      <div className="flex items-center justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={handleExportCSV}
          className="min-h-[44px] px-3.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 bg-[var(--ui-surface)] text-[var(--ui-ink)] border border-[var(--ui-stitch-border)] cursor-pointer"
        >
          <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
          Export CSV
        </button>
        <button
          type="button"
          onClick={handleExportJSON}
          className="min-h-[44px] px-3.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 bg-[var(--ui-surface)] text-[var(--ui-ink)] border border-[var(--ui-stitch-border)] cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          Export JSON
        </button>
      </div>

      <Presence show={Boolean(selectedMetricId)} preset="sheetUp">
        {selectedMetricId && (
          <MetricDetailSheet
            metricId={selectedMetricId}
            range={range}
            todayStr={todayStr}
            onClose={handleCloseDetail}
          />
        )}
      </Presence>
    </div>
  );
};
