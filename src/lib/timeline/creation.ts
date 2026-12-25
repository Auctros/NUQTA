/**
 * Direct-on-track creation vocabulary.
 *
 * A lane can create only the records its owning module can actually create. The
 * mapping lives here so the canvas, the context menu and tests share one answer
 * and no lane can start a draft that has nowhere to save.
 */
import { addDaysToKey, localDateKey } from '../dateKey';
import { dateAtOffset, floorToDay, snapToQuarterHour, type ZoomLevel } from './scale';
import type { TimelineDomain } from './types';

export type TimelineCreateKind = 'task' | 'goal' | 'habit' | 'project' | 'milestone';

/** The lane's primary record type. `null` means the lane has no creation flow. */
export const LANE_CREATE_KIND: Partial<Record<TimelineDomain, TimelineCreateKind>> = {
  tasks: 'task',
  goals: 'goal',
  habits: 'habit',
  projects: 'project'
};

export function createKindForLane(domain: TimelineDomain): TimelineCreateKind | null {
  return LANE_CREATE_KIND[domain] ?? null;
}

export function supportsDirectCreation(domain: TimelineDomain): boolean {
  return domain in LANE_CREATE_KIND;
}

/** Hours and days can carry a chosen clock time; coarser scales snap to a day. */
export function isTimeZoom(zoom: ZoomLevel): boolean {
  return zoom === 'hour' || zoom === 'day';
}

/**
 * Convert a pointer offset inside a lane track to the date it names.
 *
 * The caller passes the visible window's origin and the current pixels-per-day,
 * which is exactly what the canvas uses to place records. The result is snapped
 * to a quarter hour at time zoom and to local midnight at day-and-coarser zoom.
 */
export function dateAtTrackPosition(
  px: number,
  origin: Date,
  pxPerDay: number,
  zoom: ZoomLevel
): Date {
  const raw = dateAtOffset(px, origin, pxPerDay);
  return isTimeZoom(zoom) ? snapToQuarterHour(raw) : floorToDay(raw);
}

/** "HH:mm" for a clicked instant, or undefined for an all-day creation. */
export function timeAtTrackPosition(date: Date, zoom: ZoomLevel): string | undefined {
  if (!isTimeZoom(zoom)) return undefined;
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** A sensible editable default range end; the person can change it afterwards. */
export function defaultRangeEnd(date: Date, days = 30): string {
  return addDaysToKey(localDateKey(date), days);
}

export function laneCreateCopy(kind: TimelineCreateKind, isAr: boolean): string {
  const copy: Record<TimelineCreateKind, { ar: string; en: string }> = {
    task: { ar: 'أضف مهمة هنا', en: 'Add task here' },
    goal: { ar: 'أضف هدفاً هنا', en: 'Add goal here' },
    habit: { ar: 'أضف عادة هنا', en: 'Add habit here' },
    project: { ar: 'أضف مشروعاً هنا', en: 'Add project here' },
    milestone: { ar: 'أضف محطة هنا', en: 'Add milestone here' }
  };
  return isAr ? copy[kind].ar : copy[kind].en;
}
