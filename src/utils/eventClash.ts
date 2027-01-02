import { ScheduleItem } from '../types';
import { isScheduleItemOnDate } from './scheduleRecurrence';
import { parseTimeToMinutesHHMM, shiftLocalDateKey } from './healthPack';

export interface EventClashInfo {
  otherId: string;
  otherTitle: string;
  otherStartTime: string;
  otherEndTime: string;
  message: string;
}

export interface TimedEventSegment {
  id: string;
  title: string;
  date: string;
  startMin: number;
  endMin: number;
  displayStart: string;
  displayEnd: string;
}

function isExcludedEvent(item: ScheduleItem | null | undefined): boolean {
  if (!item) return true;
  if ((item as unknown as { archived?: boolean }).archived) return true;
  if ((item as unknown as { deleted?: boolean }).deleted) return true;
  if (item.isAllDay) return true;
  if (!item.startTime || !item.endTime) return true;
  return false;
}

function parseStrictMinutes(hhmm?: string): number | null {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const trimmed = hhmm.trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  if (isNaN(h) || isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function formatEventClashMessage(
  otherTitle: string,
  startTime: string,
  endTime: string
): string {
  const safeTitle = (otherTitle || 'Event').trim();
  return `Overlaps with ${safeTitle} (${startTime}–${endTime})`;
}

/**
 * Expands timed non-all-day, non-archived, non-deleted schedule items into day segments
 * for the requested dates, splitting midnight-spanning events across the two local dates.
 */
export function collectEventSegmentsForDates(
  scheduleItems: ScheduleItem[],
  dates: string[]
): Map<string, TimedEventSegment[]> {
  const byDate = new Map<string, TimedEventSegment[]>();
  const dateSet = new Set(dates);
  for (const d of dates) byDate.set(d, []);

  // Also check each date's previous day to catch overnight spillovers onto queried dates
  const expandedCheckDates = new Set<string>();
  for (const d of dates) {
    expandedCheckDates.add(d);
    expandedCheckDates.add(shiftLocalDateKey(d, -1));
  }
  const checkDatesList = Array.from(expandedCheckDates);

  for (const item of scheduleItems || []) {
    if (isExcludedEvent(item)) continue;
    const startMin = parseStrictMinutes(item.startTime);
    const endMin = parseStrictMinutes(item.endTime);
    if (startMin === null || endMin === null) continue;
    // Zero-length events do not span time
    if (startMin === endMin) continue;

    const spansMidnight = endMin < startMin;
    const displayStart = item.startTime.trim();
    const displayEnd = item.endTime.trim();

    for (const occurrenceDate of checkDatesList) {
      if (!isScheduleItemOnDate(item, occurrenceDate)) continue;

      if (!spansMidnight) {
        if (dateSet.has(occurrenceDate)) {
          byDate.get(occurrenceDate)!.push({
            id: item.id,
            title: item.title,
            date: occurrenceDate,
            startMin,
            endMin,
            displayStart,
            displayEnd,
          });
        }
      } else {
        // Day 1: [startMin, 1440]
        if (dateSet.has(occurrenceDate)) {
          byDate.get(occurrenceDate)!.push({
            id: item.id,
            title: item.title,
            date: occurrenceDate,
            startMin,
            endMin: 1440,
            displayStart,
            displayEnd,
          });
        }
        // Day 2: [0, endMin]
        const nextDate = shiftLocalDateKey(occurrenceDate, 1);
        if (dateSet.has(nextDate) && endMin > 0) {
          byDate.get(nextDate)!.push({
            id: item.id,
            title: item.title,
            date: nextDate,
            startMin: 0,
            endMin,
            displayStart,
            displayEnd,
          });
        }
      }
    }
  }

  return byDate;
}

/**
 * Exact half-open overlap rule: start1 < end2 && start2 < end1.
 * Touching endpoints (10:00-11:00 and 11:00-12:00) do NOT clash.
 */
export function intervalsOverlap(
  startA: number,
  endA: number,
  startB: number,
  endB: number
): boolean {
  return startA < endB && startB < endA;
}

/**
 * Precomputes clash map once per date window: dateKey -> itemId -> EventClashInfo[].
 * Zero O(N^2) work inside list/calendar row renders.
 */
export function buildEventClashesByDate(
  scheduleItems: ScheduleItem[],
  dates: string[]
): Map<string, Map<string, EventClashInfo[]>> {
  const result = new Map<string, Map<string, EventClashInfo[]>>();
  const segmentsByDate = collectEventSegmentsForDates(scheduleItems, dates);

  for (const dateKey of dates) {
    const segs = segmentsByDate.get(dateKey) || [];
    const sorted = [...segs].sort((a, b) => a.startMin - b.startMin);
    const mapForDate = new Map<string, EventClashInfo[]>();

    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j];
        if (b.startMin >= a.endMin) break;
        if (a.id === b.id) continue;
        if (intervalsOverlap(a.startMin, a.endMin, b.startMin, b.endMin)) {
          const listA = mapForDate.get(a.id) || [];
          if (!listA.some(c => c.otherId === b.id)) {
            listA.push({
              otherId: b.id,
              otherTitle: b.title,
              otherStartTime: b.displayStart,
              otherEndTime: b.displayEnd,
              message: formatEventClashMessage(b.title, b.displayStart, b.displayEnd),
            });
            mapForDate.set(a.id, listA);
          }

          const listB = mapForDate.get(b.id) || [];
          if (!listB.some(c => c.otherId === a.id)) {
            listB.push({
              otherId: a.id,
              otherTitle: a.title,
              otherStartTime: a.displayStart,
              otherEndTime: a.displayEnd,
              message: formatEventClashMessage(a.title, a.displayStart, a.displayEnd),
            });
            mapForDate.set(b.id, listB);
          }
        }
      }
    }

    result.set(dateKey, mapForDate);
  }

  return result;
}

export interface CandidateEventInput {
  id?: string;
  date: string;
  startTime: string;
  endTime: string;
  isAllDay?: boolean;
  repeatType?: string;
}

/**
 * Checks a candidate event (in create/edit modal) for overlaps against existing events,
 * supporting midnight-spanning and recurring targets without blocking saving.
 */
export function findClashesForCandidate(
  candidate: CandidateEventInput,
  scheduleItems: ScheduleItem[]
): EventClashInfo[] {
  if (candidate.isAllDay || !candidate.date || !candidate.startTime || !candidate.endTime) {
    return [];
  }
  const cStart = parseStrictMinutes(candidate.startTime);
  const cEnd = parseStrictMinutes(candidate.endTime);
  if (cStart === null || cEnd === null || cStart === cEnd) return [];

  const spansMidnight = cEnd < cStart;
  const queryDates = spansMidnight
    ? [candidate.date, shiftLocalDateKey(candidate.date, 1)]
    : [candidate.date];

  const candidateSegs = spansMidnight
    ? [
        { date: candidate.date, startMin: cStart, endMin: 1440 },
        { date: queryDates[1], startMin: 0, endMin: cEnd },
      ]
    : [{ date: candidate.date, startMin: cStart, endMin: cEnd }];

  const segmentsByDate = collectEventSegmentsForDates(scheduleItems, queryDates);
  const clashes: EventClashInfo[] = [];
  const seenIds = new Set<string>();

  for (const cSeg of candidateSegs) {
    if (cSeg.endMin <= cSeg.startMin) continue;
    const existingSegs = segmentsByDate.get(cSeg.date) || [];
    for (const ex of existingSegs) {
      if (candidate.id && ex.id === candidate.id) continue;
      if (seenIds.has(ex.id)) continue;
      if (intervalsOverlap(cSeg.startMin, cSeg.endMin, ex.startMin, ex.endMin)) {
        seenIds.add(ex.id);
        clashes.push({
          otherId: ex.id,
          otherTitle: ex.title,
          otherStartTime: ex.displayStart,
          otherEndTime: ex.displayEnd,
          message: formatEventClashMessage(ex.title, ex.displayStart, ex.displayEnd),
        });
      }
    }
  }

  return clashes;
}

export function getSuggestedNextFreeSlot(
  candidateStartTime: string,
  candidateEndTime: string,
  clashes: EventClashInfo[]
): { startStr: string; endStr: string } | null {
  if (!clashes.length) return null;
  let latestEndMin = 0;
  for (const c of clashes) {
    const endMin = parseTimeToMinutesHHMM(c.otherEndTime);
    const startMin = parseTimeToMinutesHHMM(c.otherStartTime);
    // If conflict wraps midnight, skip suggesting post-midnight slot here
    if (endMin <= startMin) continue;
    if (endMin > latestEndMin) latestEndMin = endMin;
  }
  if (latestEndMin <= 0 || latestEndMin >= 24 * 60) return null;
  const sMin = parseTimeToMinutesHHMM(candidateStartTime);
  const eMin = parseTimeToMinutesHHMM(candidateEndTime);
  const dur = Math.max(30, eMin > sMin ? eMin - sMin : 60);
  const nextEnd = Math.min(23 * 60 + 59, latestEndMin + dur);
  const startStr = `${String(Math.floor(latestEndMin / 60)).padStart(2, '0')}:${String(
    latestEndMin % 60
  ).padStart(2, '0')}`;
  const endStr = `${String(Math.floor(nextEnd / 60)).padStart(2, '0')}:${String(
    nextEnd % 60
  ).padStart(2, '0')}`;
  return { startStr, endStr };
}
