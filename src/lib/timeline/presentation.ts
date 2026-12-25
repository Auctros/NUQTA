/**
 * Presentation vocabulary for the Timeline canvas.
 *
 * The adapter decides facts; this module decides how those facts are named and
 * abbreviated in a dense visual surface. It is deliberately pure so the labels
 * can be tested without mounting the canvas.
 */
import type { TimelineDomain, TimelineFamily, TimelineItem } from './types';

export function familyOf(item: TimelineItem): TimelineFamily {
  if (item.family) return item.family;
  if (item.kind === 'milestone') return 'milestone';
  if (item.domain === 'projects') return item.subEntityId ? 'phase' : 'project';
  if (item.domain === 'goals') return 'goal';
  if (item.domain === 'tasks') return item.reality === 'planned' ? 'task' : 'event';
  if (item.domain === 'habits') return 'habit';
  if (item.domain === 'drawing' && item.kind === 'range') return 'project';
  if (['focus', 'quran', 'reading', 'workout', 'walking'].includes(item.domain)) return 'session';
  return 'event';
}

const FAMILY_LABELS: Record<TimelineFamily, { ar: string; en: string }> = {
  task: { ar: 'مهمة', en: 'Task' },
  goal: { ar: 'هدف', en: 'Goal' },
  habit: { ar: 'عادة', en: 'Habit' },
  project: { ar: 'مشروع', en: 'Project' },
  phase: { ar: 'مرحلة', en: 'Phase' },
  milestone: { ar: 'محطة', en: 'Milestone' },
  session: { ar: 'جلسة', en: 'Session' },
  event: { ar: 'حدث', en: 'Event' }
};

const DOMAIN_SESSION_LABELS: Partial<Record<TimelineDomain, { ar: string; en: string }>> = {
  focus: { ar: 'تركيز', en: 'Focus' },
  quran: { ar: 'قرآن', en: 'Quran' },
  reading: { ar: 'قراءة', en: 'Reading' },
  workout: { ar: 'تمرين', en: 'Workout' },
  walking: { ar: 'مشية', en: 'Walk' },
  drawing: { ar: 'فن', en: 'Art' },
  journal: { ar: 'يومية', en: 'Journal' },
  health: { ar: 'صحة', en: 'Health' }
};

export function itemTypeLabel(item: TimelineItem, isAr: boolean): string {
  const family = familyOf(item);
  if (family === 'session' || family === 'event') {
    const domain = DOMAIN_SESSION_LABELS[item.domain];
    if (domain) return isAr ? domain.ar : domain.en;
  }
  const label = FAMILY_LABELS[family];
  return isAr ? label.ar : label.en;
}

export function laneDescription(domain: TimelineDomain, isAr: boolean): string {
  const copy: Record<TimelineDomain, { ar: string; en: string }> = {
    goals: { ar: 'أهداف ومحطات', en: 'Goals & milestones' },
    projects: { ar: 'مشاريع ومراحل', en: 'Projects & phases' },
    tasks: { ar: 'خطط ومهام', en: 'Plans & tasks' },
    habits: { ar: 'إيقاع متكرر', en: 'Recurring rhythm' },
    focus: { ar: 'جلسات مسجلة', en: 'Recorded sessions' },
    quran: { ar: 'جلسات مسجلة', en: 'Recorded sessions' },
    reading: { ar: 'جلسات مسجلة', en: 'Recorded sessions' },
    workout: { ar: 'جلسات مسجلة', en: 'Recorded sessions' },
    walking: { ar: 'جلسات مسجلة', en: 'Recorded sessions' },
    drawing: { ar: 'أعمال وجلسات', en: 'Works & sessions' },
    journal: { ar: 'لحظات مسجلة', en: 'Recorded moments' },
    health: { ar: 'سجل يومي', en: 'Daily record' }
  };
  return isAr ? copy[domain].ar : copy[domain].en;
}

function formatDay(date: Date, isAr: boolean): string {
  return date.toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
    day: 'numeric',
    month: 'short'
  });
}

export function itemMeta(item: TimelineItem, isAr: boolean): string {
  if (item.aggregateCount !== undefined) return item.aggregateLabel ?? '';
  if (item.kind === 'range' && item.end) {
    return `${formatDay(item.start, isAr)} → ${formatDay(item.end, isAr)}`;
  }
  if (item.kind === 'milestone') {
    return item.parentTitle ? `${formatDay(item.start, isAr)} · ${item.parentTitle}` : formatDay(item.start, isAr);
  }
  if (item.scheduledTime) {
    return `${formatDay(item.start, isAr)} · ${item.scheduledTime}`;
  }
  if (!item.allDay && item.kind === 'span' && item.durationMinutes) {
    return `${formatDay(item.start, isAr)} · ${item.durationMinutes} ${isAr ? 'د' : 'min'}`;
  }
  return formatDay(item.start, isAr);
}

export function itemStatusLabel(item: TimelineItem, isAr: boolean): string {
  if (item.reality === 'actual') return isAr ? 'فعلي' : 'Actual';
  if (item.status) return item.status;
  return isAr ? 'مخطّط' : 'Planned';
}

/** True for the synthetic bands that summarise many records at a coarse zoom. */
export function isAggregate(item: TimelineItem): boolean {
  return item.aggregateCount !== undefined;
}
