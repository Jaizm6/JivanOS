import React, { useMemo } from 'react';
import { ArrowRight, BarChart3 } from 'lucide-react';
import { shallowEqual, useAppActions, useAppSelector } from '../../../context/AppContext';
import { SoftCard } from '../../../ui';
import { useUiMode } from '../../../ui/uiMode';
import {
  buildMedicationsMetric,
  buildTasksMetric,
  NOT_ENOUGH_DATA_MESSAGE,
} from '../../../utils/analyticsData';
import { formatLocalDate } from '../../../utils/date';

export const AnalyticsSnapshotWidget: React.FC = React.memo(() => {
  const { isMinimal } = useUiMode();
  const { setActiveTab } = useAppActions();
  const { tasks, doseLogs } = useAppSelector(
    s => ({
      tasks: s.tasks || [],
      doseLogs: s.doseLogs || [],
    }),
    shallowEqual
  );

  const todayStr = formatLocalDate();

  const tasksMetric = useMemo(() => buildTasksMetric(tasks, 'week', todayStr), [tasks, todayStr]);
  const medsMetric = useMemo(
    () => buildMedicationsMetric(doseLogs, 'week', todayStr),
    [doseLogs, todayStr]
  );

  const maxTasks = useMemo(() => {
    let max = 0;
    for (const p of tasksMetric.points) {
      if (p.value > max) max = p.value;
    }
    return max > 0 ? max : 1;
  }, [tasksMetric.points]);

  return (
    <SoftCard tone="default" padding="md" className="w-full" data-ui-mode={isMinimal ? 'minimal' : 'funky'}>
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--ui-divider-dash)]" style={{ borderBottomStyle: isMinimal ? 'solid' : 'dashed' }}>
        <div className="flex items-center gap-2 min-w-0">
          <BarChart3 className="w-4 h-4 text-[var(--ui-brand)] shrink-0" aria-hidden="true" />
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ui-ink)] truncate">
            7-Day Activity Snapshot
          </span>
        </div>
        <button
          id="btn-goto-analytics"
          type="button"
          onClick={() => setActiveTab('analytics')}
          className="min-h-[44px] px-2 text-xs font-bold text-[var(--ui-brand)] flex items-center gap-1 cursor-pointer shrink-0"
        >
          <span>Reports</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
        <div className="space-y-2.5">
          <div className="p-3 rounded-[16px] bg-[var(--ui-surface-2)]">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ui-muted)]">
              Medication Adherence
            </div>
            <div className="text-xl font-extrabold text-[var(--ui-ink)] tabular-nums mt-0.5">
              {medsMetric.valueLabel}
            </div>
            <div className="text-[11px] text-[var(--ui-muted)] mt-0.5">
              {medsMetric.subtitle}
            </div>
          </div>

          <div className="p-3 rounded-[16px] bg-[var(--ui-surface-2)]">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ui-muted)]">
              Tasks Completed (7d)
            </div>
            <div className="text-xl font-extrabold text-[var(--ui-ink)] tabular-nums mt-0.5">
              {tasksMetric.valueLabel}
            </div>
            <div className="text-[11px] text-[var(--ui-muted)] mt-0.5">
              {tasksMetric.subtitle}
            </div>
          </div>
        </div>

        <div className="sm:col-span-2">
          {tasksMetric.hasEnoughData ? (
            <div>
              <svg
                viewBox="0 0 280 96"
                className="w-full h-24 overflow-visible"
                role="img"
                aria-label="Tasks completed over the last 7 days"
              >
                <line
                  x1={0}
                  y1={84}
                  x2={280}
                  y2={84}
                  stroke="var(--ui-divider-dash)"
                  strokeWidth={1}
                />
                {tasksMetric.points.map((p, i) => {
                  const slotW = 280 / tasksMetric.points.length;
                  const barW = Math.min(22, slotW * 0.56);
                  const ratio = p.value > 0 ? p.value / maxTasks : 0;
                  const barH = p.value > 0 ? Math.max(4, Math.round(ratio * 70)) : 2;
                  const x = i * slotW + (slotW - barW) / 2;
                  const y = 84 - barH;
                  return (
                    <rect
                      key={p.key}
                      x={x}
                      y={y}
                      width={barW}
                      height={barH}
                      rx={3}
                      fill={p.value > 0 ? 'var(--ui-brand)' : 'var(--ui-divider-dash)'}
                      opacity={p.value > 0 ? 1 : 0.45}
                    />
                  );
                })}
              </svg>
              <div className="flex justify-between text-[10px] font-semibold text-[var(--ui-muted)] mt-1 tabular-nums">
                {tasksMetric.points.map(p => (
                  <span key={p.key} className="flex-1 text-center">
                    {p.label}
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <div className="h-28 flex items-center justify-center rounded-[16px] bg-[var(--ui-surface-2)] text-xs font-semibold text-[var(--ui-muted)] px-4 text-center">
              {NOT_ENOUGH_DATA_MESSAGE}
            </div>
          )}
        </div>
      </div>
    </SoftCard>
  );
});
