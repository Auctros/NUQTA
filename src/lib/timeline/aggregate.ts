/**
 * Coarse-zoom summarisation.
 *
 * A daily habit must not become 365 DOM nodes at year zoom, and a year of studio
 * sessions should read as a pattern rather than confetti. This module rolls
 * records into visible bands *for display only*: the source item ids and the
 * canonical records are never changed, and a one-item bucket stays an ordinary
 * item.
 */
import { addDaysToKey, localDateKey, parseDateKey } from '../dateKey';
import { startOfWeekKey } from '../week';
import { laneLabel } from './adapter';
import type { TimelineDomain, TimelineItem } from './types';
import type { ZoomLevel } from './scale';

type Bucket = 'week' | 'month' | 'quarter' | 'year';

const HABIT_ZOOM_BUCKET: Partial<Record<ZoomLevel, Bucket>> = {
  week: 'week',
  month: 'month',
  quarter: 'month',
  year: 'quarter',
  'multi-year': 'year'
};

const SESSION_ZOOM_BUCKET: Partial<Record<ZoomLevel, Bucket>> = {
  month: 'month',
  quarter: 'month',
  year: 'quarter',
  'multi-year': 'year'
};

const SESSION_DOMAINS = new Set<TimelineDomain>(['focus', 'quran', 'reading', 'workout', 'walking', 'drawing', 'journal', 'health']);

function bucketStart(date: Date, bucket: Bucket): Date {
  const key = localDateKey(date);
  if (bucket === 'week') return parseDateKey(startOfWeekKey(key))!;
  if (bucket === 'month') return new Date(date.getFullYear(), date.getMonth(), 1);
  if (bucket === 'quarter') return new Date(date.getFullYear(), Math.floor(date.getMonth() / 3) * 3, 1);
  return new Date(date.getFullYear(), 0, 1);
}

function bucketEnd(start: Date, bucket: Bucket): Date {
  if (bucket === 'week') return parseDateKey(addDaysToKey(localDateKey(start), 7))!;
  if (bucket === 'month') return new Date(start.getFullYear(), start.getMonth() + 1, 1);
  if (bucket === 'quarter') return new Date(start.getFullYear(), start.getMonth() + 3, 1);
  return new Date(start.getFullYear() + 1, 0, 1);
}

function bucketFor(item: TimelineItem, zoom: ZoomLevel): Bucket | null {
  if (item.aggregateCount !== undefined) return null;
  if (item.domain === 'habits') return HABIT_ZOOM_BUCKET[zoom] ?? null;
  if (SESSION_DOMAINS.has(item.domain)) return SESSION_ZOOM_BUCKET[zoom] ?? null;
  if (item.domain === 'tasks' && item.reality === 'actual') {
    return zoom === 'year' || zoom === 'multi-year' ? (zoom === 'year' ? 'quarter' : 'year') : null;
  }
  return null;
}

function aggregateLabel(item: TimelineItem, count: number, isAr: boolean): string {
  if (item.domain === 'habits') {
    return `${count} ${item.reality === 'actual' ? (isAr ? 'منجزة' : 'completed') : isAr ? 'متوقعة' : 'planned'}`;
  }
  if (item.domain === 'tasks') return `${count} ${isAr ? 'مهام' : 'tasks'}`;
  return `${count} ${isAr ? 'جلسات' : 'sessions'}`;
}

/**
 * Roll eligible records into coarse bands. Returns the original array shape so the
 * canvas never needs a second layout path.
 */
export function aggregateTimelineItems(
  items: TimelineItem[],
  zoom: ZoomLevel,
  isAr: boolean
): TimelineItem[] {
  const groups = new Map<string, { bucket: Bucket; start: Date; items: TimelineItem[] }>();

  for (const item of items) {
    const bucket = bucketFor(item, zoom);
    if (!bucket) continue;
    const start = bucketStart(item.start, bucket);
    const owner = item.domain === 'habits' || item.domain === 'tasks' ? item.entityId : item.domain;
    const key = `${item.domain}|${item.reality}|${owner}|${start.getTime()}`;
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { bucket, start, items: [item] });
  }

  const consumed = new Set<string>();
  const summaries: TimelineItem[] = [];
  for (const group of groups.values()) {
    if (group.items.length < 2) continue;
    const first = group.items[0];
    const end = bucketEnd(group.start, group.bucket);
    const aggregateCount = group.items.length;
    summaries.push({
      ...first,
      id: `aggregate:${first.domain}:${first.reality}:${first.domain === 'habits' || first.domain === 'tasks' ? first.entityId : ''}:${group.start.getTime()}`,
      kind: 'range',
      title:
        first.domain === 'habits'
          ? first.title
          : first.domain === 'tasks'
            ? isAr
              ? 'إنجاز مهام'
              : 'Task completions'
            : laneLabel(first.domain, isAr),
      subtitle: laneLabel(first.domain, isAr),
      start: group.start,
      end: new Date(end.getTime() - 1),
      allDay: true,
      entityId: first.domain === 'habits' ? first.entityId : '',
      aggregateCount,
      aggregateLabel: aggregateLabel(first, aggregateCount, isAr),
      facts: [{ label: isAr ? 'العدد' : 'Count', value: String(aggregateCount) }],
      blockedBy: undefined,
      progress: undefined
    });
    for (const item of group.items) consumed.add(item.id);
  }

  return items.filter((item) => !consumed.has(item.id)).concat(summaries).sort((a, b) => a.start.getTime() - b.start.getTime());
}
