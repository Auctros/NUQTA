import { localDateKey, parseDateKey, addDaysToKey } from './dateKey';
import { habitCompliance } from './habitSchedule';
import { deriveProjectProgress, projectTasks } from './projectProgress';
import {
  GOAL_ENTITY_META,
  dedupeGoalRelationships,
  normalizeRelationshipScope,
  relationshipIdFor
} from './goalRelationships';
import type {
  Goal,
  KeyResult,
  Task,
  Habit,
  BookItem,
  ArtProject,
  GoalProgressMode,
  GoalRelationship,
  GoalEntityType,
  GoalContributionMode,
  GoalRelationshipScope,
  Project,
  ProjectPhase,
  ProjectStep,
  YoutubeCourse
} from '../types';
import type { IconName } from '../components/NuqtaIcon';

export interface EvaluatedKeyResult extends KeyResult {
  evaluatedCurrentValue: number;
  progressPercent: number;
  hasInsufficientData: boolean;
  dataExplanation: string;
}

export interface ActivityContributionItem {
  id: string;
  type: 'task' | 'habit' | 'reading' | 'workout' | 'drawing' | 'quran' | 'course' | 'project';
  title: string;
  date: string; // YYYY-MM-DD
  contributionNote: string;
  icon: IconName;
}

export type GoalProgressSource =
  | 'key_results'
  | 'milestones'
  | 'linked_work'
  | 'manual'
  | 'hybrid'
  | 'status'
  | 'none';

export type GoalProgressChannelId = 'outcome' | 'execution' | 'consistency';

export interface GoalChannelBreakdown {
  percent: number;
  /** Channels are averaged with equal weight (1) in automatic mode. */
  weight: number;
  /** Relationship ids (or KR/milestone ids) that feed this channel. */
  itemIds: string[];
}

export type GoalProgressItemStatus =
  | 'counted'
  | 'informational'
  | 'excluded'
  | 'missing'
  | 'archived'
  | 'overlapped'
  | 'nodata';

/** One resolved relationship with its live, normalized 0..100 progress and explained weight. */
export interface GoalProgressItem {
  relationshipId: string;
  goalId: string;
  entityType: GoalEntityType;
  entityId: string;
  title: string;
  icon: IconName;
  /** Normalized 0..100 from real source records, or null when there is nothing to measure. */
  progressPercent: number | null;
  /** Configured multiplier from the relationship (normalized 0.1..10). */
  weight: number;
  /** Domain default weight before the configured multiplier. */
  baseWeight: number;
  /** baseWeight × weight. */
  effectiveWeight: number;
  contributionMode: GoalContributionMode;
  included: boolean;
  includePriorProgress: boolean;
  scope?: GoalRelationshipScope;
  channel: GoalProgressChannelId | 'none';
  counted: boolean;
  overlap: boolean;
  missing: boolean;
  archived: boolean;
  status: GoalProgressItemStatus;
  statusLabelEn: string;
  statusLabelAr: string;
  explanationEn: string;
  explanationAr: string;
  /** Share of its channel's effective weight (0..1) when counted. */
  channelShare: number;
  /** effectiveWeight × progressPercent when counted, otherwise 0. */
  weightedPoints: number;
  baseWeightReasonEn: string;
  baseWeightReasonAr: string;
}

export interface GoalIntelligenceSummary {
  goalId: string;
  evaluatedKrs: EvaluatedKeyResult[];
  outcomeProgressPercent: number; // legacy-compatible: KR average > milestones > status
  executionProgressPercent: number; // execution channel, or consistency when that is all there is
  overallProgressPercent: number;
  progressCalculationMethod: string;

  // Relationship / automatic-progress intelligence
  progressMode: GoalProgressMode;
  progressSource: GoalProgressSource;
  hasProgressData: boolean;
  /** Automatic result before manual/hybrid blending; null when there is no plan or evidence. */
  autoProgressPercent: number | null;
  manualProgressPercent: number | null;
  /** Manual share actually used in hybrid mode (0..1); null outside hybrid/manual. */
  manualWeight: number | null;
  consistencyProgressPercent: number;
  channels: {
    outcome: GoalChannelBreakdown | null;
    execution: GoalChannelBreakdown | null;
    consistency: GoalChannelBreakdown | null;
  };
  items: GoalProgressItem[];
  overlapsSuppressed: number;

  executionSummary: {
    tasksCompleted: number;
    tasksTotal: number;
    tasksPercent: number;
    habitsConsistencyPercent: number;
    totalLinkedActivitiesCount: number;
    totalRecordedSessionsCount: number;
  };
  milestonesTotal: number;
  milestonesCompleted: number;
  milestonesProgressPercent: number;
  timeElapsedPercent: number | null;
  daysRemaining: number | null;
  isOverdue: boolean;
  pacingStatus: 'ahead' | 'on_track' | 'behind' | 'dormant' | 'not_started' | 'completed';
  pacingLabelAr: string;
  pacingLabelEn: string;
  lastActivityDate: string | null;
  isDormant: boolean; // no activity in > 7 days
  contributions: ActivityContributionItem[];
  linkedTasksCount: number;
  linkedHabitsCount: number;
  linkedBooksCount: number;
  linkedArtProjectsCount: number;
  linkedCoursesCount: number;
  linkedProjectsCount: number;
  linkedPhasesCount: number;
}

/** Extra source records the pure engine needs; tasks/habits arrive as arguments for compatibility. */
export interface GoalProgressContext {
  courses?: YoutubeCourse[];
  projects?: Project[];
}

/** Icon that pairs with each pacing status, for consistent status chips. */
export const pacingIconName = (status: GoalIntelligenceSummary['pacingStatus']): IconName => {
  switch (status) {
    case 'completed':
      return 'trophy';
    case 'ahead':
      return 'rocket';
    case 'behind':
      return 'hourglass';
    case 'dormant':
      return 'alert';
    default:
      return 'check';
  }
};

// ---------------------------------------------------------------------------
// Domain base weights (explained in the goal UI)
// ---------------------------------------------------------------------------

const TASK_PRIORITY_WEIGHT: Record<number, number> = { 1: 1.5, 2: 1.25, 3: 1, 4: 0.75 };

function taskBaseWeight(task: Task): { weight: number; reasonEn: string; reasonAr: string } {
  const priority = Number(task.priority);
  const priorityWeight = TASK_PRIORITY_WEIGHT[priority] ?? 1;
  const minutes = typeof task.estimatedMinutes === 'number' && Number.isFinite(task.estimatedMinutes) && task.estimatedMinutes > 0
    ? task.estimatedMinutes
    : null;
  let sizeWeight = 1;
  let sizeLabel = 'unknown size';
  if (minutes !== null) {
    if (minutes < 15) { sizeWeight = 0.6; sizeLabel = '<15m'; }
    else if (minutes < 30) { sizeWeight = 0.8; sizeLabel = '<30m'; }
    else if (minutes < 60) { sizeWeight = 1; sizeLabel = '30–59m'; }
    else if (minutes < 120) { sizeWeight = 1.25; sizeLabel = '60–119m'; }
    else { sizeWeight = 1.5; sizeLabel = '≥120m'; }
  }
  const weight = Math.round(priorityWeight * sizeWeight * 100) / 100;
  return {
    weight,
    reasonEn: `Priority P${Number.isFinite(priority) ? priority : 2} ×${priorityWeight} · size ${sizeLabel} ×${sizeWeight}`,
    reasonAr: `الأولوية P${Number.isFinite(priority) ? priority : 2} ×${priorityWeight} · الحجم ${sizeLabel} ×${sizeWeight}`
  };
}

const ART_STAGE_PROGRESS: Record<string, number> = {
  ideation: 0,
  sketching: 20,
  inking: 40,
  coloring: 60,
  polishing: 80,
  completed: 100
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function roundPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function eventDateKey(value?: string): string | undefined {
  if (typeof value !== 'string' || !value) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return parseDateKey(value) ? value : undefined;
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return undefined;
  return localDateKey(d);
}

function linkDateKey(rel: GoalRelationship, fallback: string): string {
  return eventDateKey(rel.createdAt) ?? fallback;
}

function isScopeInverted(scope?: GoalRelationshipScope): boolean {
  return Boolean(scope?.startDate && scope?.endDate && scope.startDate > scope.endDate);
}

function policyFilterActive(rel: GoalRelationship): boolean {
  return !rel.includePriorProgress || Boolean(rel.scope?.startDate || rel.scope?.endDate);
}

/**
 * Event-based evidence is allowed when it falls inside the optional window and — if
 * the link opted out of prior progress — on/after the link's local date.
 */
function eventAllowed(rel: GoalRelationship, dateKey: string | undefined, fallbackToday: string): boolean {
  if (!policyFilterActive(rel)) return true;
  if (!dateKey) return false;
  const scope = rel.scope;
  if (scope?.startDate && dateKey < scope.startDate) return false;
  if (scope?.endDate && dateKey > scope.endDate) return false;
  if (!rel.includePriorProgress && dateKey < linkDateKey(rel, fallbackToday)) return false;
  return true;
}

function policyNoteEn(rel: GoalRelationship, today: string): string {
  const parts: string[] = [];
  if (rel.scope?.startDate || rel.scope?.endDate) {
    parts.push(`window ${rel.scope.startDate ?? '…'} → ${rel.scope.endDate ?? '…'}`);
  }
  if (!rel.includePriorProgress) {
    parts.push(`prior progress excluded (only work dated on/after ${linkDateKey(rel, today)} counts)`);
  }
  return parts.length ? ` ${parts.join('; ')}.` : '';
}

function policyNoteAr(rel: GoalRelationship, today: string): string {
  const parts: string[] = [];
  if (rel.scope?.startDate || rel.scope?.endDate) {
    parts.push(`النطاق الزمني ${rel.scope.startDate ?? '…'} ← ${rel.scope.endDate ?? '…'}`);
  }
  if (!rel.includePriorProgress) {
    parts.push(`لا تُحتسب الإنجازات السابقة (فقط ما تم في ${linkDateKey(rel, today)} أو بعده)`);
  }
  return parts.length ? ` ${parts.join('؛ ')}.` : '';
}

interface AdapterResult {
  progressPercent: number | null;
  baseWeight: number;
  baseReasonEn: string;
  baseReasonAr: string;
  explanationEn: string;
  explanationAr: string;
  excludedReason?: 'paused' | 'closed';
}

const DEFAULT_BASE_REASON = { en: 'Default source weight 1.0', ar: 'الوزن الافتراضي للمصدر 1.0' };

function simpleBase(weight = 1, en = DEFAULT_BASE_REASON.en, ar = DEFAULT_BASE_REASON.ar) {
  return { baseWeight: weight, baseReasonEn: en, baseReasonAr: ar };
}

// ---------------------------------------------------------------------------
// Domain adapters
// ---------------------------------------------------------------------------

function adaptTask(task: Task, rel: GoalRelationship, todayStr: string): AdapterResult {
  const base = taskBaseWeight(task);
  const baseFields = {
    baseWeight: base.weight,
    baseReasonEn: base.reasonEn,
    baseReasonAr: base.reasonAr
  };
  if (task.status === 'cancelled' || task.status === 'skipped') {
    return {
      ...baseFields,
      progressPercent: null,
      explanationEn: `Task is ${task.status}; it neither contributes nor depresses progress.`,
      explanationAr: `المهمة ${task.status === 'cancelled' ? 'ملغاة' : 'متجاوزة'}؛ لا تساهم ولا تخفض التقدم.`,
      excludedReason: 'closed'
    };
  }
  if (task.status !== 'completed') {
    return {
      ...baseFields,
      progressPercent: 0,
      explanationEn: 'Task is still open (0%). Subtasks never double-count: the task itself is the unit.' + policyNoteEn(rel, todayStr),
      explanationAr: 'المهمة ما زالت مفتوحة (0%). المهام الفرعية لا تُحتسب مرتين؛ المهمة نفسها هي الوحدة.' + policyNoteAr(rel, todayStr)
    };
  }
  const completedKey = eventDateKey(task.completedAt) ?? eventDateKey(task.updatedAt);
  const allowed = eventAllowed(rel, completedKey, todayStr);
  if (!allowed) {
    return {
      ...baseFields,
      progressPercent: 0,
      explanationEn: `Completed ${completedKey ?? 'at an unknown date'}, outside the selected window or before this link was created.` + policyNoteEn(rel, todayStr),
      explanationAr: `أُنجزت في ${completedKey ?? 'تاريخ غير معروف'}، خارج النطاق المحدد أو قبل إنشاء هذا الربط.` + policyNoteAr(rel, todayStr)
    };
  }
  return {
    ...baseFields,
    progressPercent: 100,
    explanationEn: `Task completed${completedKey ? ` on ${completedKey}` : ''}. Subtasks are not counted separately.${policyNoteEn(rel, todayStr)}`,
    explanationAr: `اكتملت المهمة${completedKey ? ` في ${completedKey}` : ''}. لا تُحتسب المهام الفرعية بشكل منفصل.${policyNoteAr(rel, todayStr)}`
  };
}

function adaptHabit(habit: Habit, rel: GoalRelationship, todayStr: string): AdapterResult {
  const baseFields = simpleBase(1, 'Consistency cadence weight 1.0', 'وزن انتظام العادة 1.0');
  if (habit.status === 'paused') {
    return {
      ...baseFields,
      progressPercent: null,
      explanationEn: 'Habit is paused; paused days are not treated as missed occurrences.',
      explanationAr: 'العادة متوقفة مؤقتاً؛ أيام الإيقاف لا تُحتسب فوائت.',
      excludedReason: 'paused'
    };
  }
  if (isScopeInverted(rel.scope)) {
    return {
      ...baseFields,
      progressPercent: null,
      explanationEn: 'Invalid scope: the start date is after the end date.',
      explanationAr: 'نطاق غير صالح: تاريخ البداية بعد تاريخ النهاية.'
    };
  }
  let windowStart = addDaysToKey(todayStr, -13);
  let windowEnd = todayStr;
  if (rel.scope?.startDate && rel.scope.startDate > windowStart) windowStart = rel.scope.startDate;
  if (rel.scope?.endDate && rel.scope.endDate < windowEnd) windowEnd = rel.scope.endDate;
  if (!rel.includePriorProgress) {
    const linkKey = linkDateKey(rel, todayStr);
    if (linkKey > windowStart) windowStart = linkKey;
  }
  if (windowStart > windowEnd) {
    return {
      ...baseFields,
      progressPercent: null,
      explanationEn: `No due occurrences inside the active window (${windowStart} → ${windowEnd}).`,
      explanationAr: `لا توجد استحقاقات ضمن النافذة النشطة (${windowStart} ← ${windowEnd}).`
    };
  }
  const days: string[] = [];
  let cursor = windowStart;
  let guard = 0;
  while (cursor <= windowEnd && guard < 400) {
    days.push(cursor);
    cursor = addDaysToKey(cursor, 1);
    guard += 1;
  }
  const compliance = habitCompliance(habit, days);
  if (compliance.due === 0) {
    return {
      ...baseFields,
      progressPercent: null,
      explanationEn: `No due occurrences between ${windowStart} and ${windowEnd} (schedule-aware; skips, freezes and pauses respected).`,
      explanationAr: `لا توجد استحقاقات بين ${windowStart} و${windowEnd} (وفق الجدولة؛ مع احترام التجاوز والتجميد والإيقاف).`
    };
  }
  const pct = roundPercent((compliance.done / compliance.due) * 100);
  return {
    ...baseFields,
    progressPercent: pct,
    explanationEn: `Schedule-aware rolling window ${windowStart} → ${windowEnd}: ${compliance.done} of ${compliance.due} due occurrences completed (${pct}%). Future days are never counted as misses.${policyNoteEn(rel, todayStr)}`,
    explanationAr: `نافذة متجددة وفق الجدولة ${windowStart} ← ${windowEnd}: أُنجز ${compliance.done} من ${compliance.due} استحقاقاً (${pct}%). الأيام المستقبلية لا تُحتسب فوائت.${policyNoteAr(rel, todayStr)}`
  };
}

function adaptCourse(course: YoutubeCourse, rel: GoalRelationship, todayStr: string): AdapterResult {
  const baseFields = simpleBase(1, 'Lesson completion weight 1.0', 'وزن إتمام الدروس 1.0');
  if (isScopeInverted(rel.scope)) {
    return {
      ...baseFields,
      progressPercent: null,
      explanationEn: 'Invalid scope: the start date is after the end date.',
      explanationAr: 'نطاق غير صالح: تاريخ البداية بعد تاريخ النهاية.'
    };
  }
  const available = (course.videos ?? []).filter((v) => !v.unavailable);
  const total = available.length;
  if (total === 0) {
    return {
      ...baseFields,
      progressPercent: null,
      explanationEn: 'This course has no available lessons saved yet.',
      explanationAr: 'لا تحتوي هذه الدورة على دروس متاحة محفوظة بعد.'
    };
  }
  const completed = new Set(course.completedVideoIds ?? []);
  const filter = policyFilterActive(rel);
  let done = 0;
  for (const video of available) {
    if (!completed.has(video.videoId)) continue;
    if (!filter) {
      done += 1;
      continue;
    }
    const dateKey =
      eventDateKey(course.completedAtByVideoId?.[video.videoId]) ??
      eventDateKey(course.progressUpdatedAt);
    if (eventAllowed(rel, dateKey, todayStr)) done += 1;
  }
  const pct = roundPercent((done / total) * 100);
  return {
    ...baseFields,
    progressPercent: pct,
    explanationEn: `${done} of ${total} available lessons completed (${pct}%).${policyNoteEn(rel, todayStr)}`,
    explanationAr: `أُكمل ${done} من ${total} درساً متاحاً (${pct}%).${policyNoteAr(rel, todayStr)}`
  };
}

function adaptProject(project: Project, allTasks: Task[], rel: GoalRelationship, todayStr: string): AdapterResult {
  const baseFields = simpleBase(1, 'Project structure weight 1.0', 'وزن هيكل المشروع 1.0');
  const derived = deriveProjectProgress(project, allTasks);
  if (derived.source === 'none' || derived.percent === null) {
    return {
      ...baseFields,
      progressPercent: null,
      explanationEn: 'Project has no steps and no active tasks yet, so there is no progress to report.',
      explanationAr: 'لا يحتوي المشروع على خطوات أو مهام نشطة بعد، لذا لا يوجد تقدم يمكن الإبلاغ عنه.'
    };
  }
  if (isScopeInverted(rel.scope)) {
    return {
      ...baseFields,
      progressPercent: null,
      explanationEn: 'Invalid scope: the start date is after the end date.',
      explanationAr: 'نطاق غير صالح: تاريخ البداية بعد تاريخ النهاية.'
    };
  }
  if (derived.source === 'manual') {
    return {
      ...baseFields,
      progressPercent: derived.percent,
      explanationEn: `Uses the project's explicit manual override (${derived.percent}%). Snapshot values count as the current declared state.`,
      explanationAr: `يستخدم التجاوز اليدوي الصريح للمشروع (${derived.percent}%). القيم اللحظية تُحتسب كالحالة الحالية المعلنة.`
    };
  }
  const filter = policyFilterActive(rel);
  if (derived.source === 'steps') {
    const total = project.steps.length;
    if (!filter) {
      return {
        ...baseFields,
        progressPercent: derived.percent,
        explanationEn: `${derived.stepsDone} of ${total} project steps done (${derived.percent}%). Task completion is not added on top, so project progress and its tasks never double-count.`,
        explanationAr: `اكتملت ${derived.stepsDone} من ${total} خطوة مشروع (${derived.percent}%). لا تُضاف إنجازات المهام فوقها، فلا ازدواج بين المشروع ومهامه.`
      };
    }
    const done = project.steps.filter((step) => {
      if (step.status !== 'done') return false;
      return eventAllowed(rel, eventDateKey(step.completedAt) ?? eventDateKey(step.updatedAt), todayStr);
    }).length;
    const pct = roundPercent((done / Math.max(1, total)) * 100);
    return {
      ...baseFields,
      progressPercent: pct,
      explanationEn: `${done} of ${total} steps completed inside the active window/policy (${pct}%).${policyNoteEn(rel, todayStr)}`,
      explanationAr: `اكتملت ${done} من ${total} خطوة ضمن النافذة/السياسة النشطة (${pct}%).${policyNoteAr(rel, todayStr)}`
    };
  }
  // source === 'tasks': derived from active project tasks (no steps exist)
  const linked = projectTasks(project, allTasks);
  const total = linked.length;
  if (!filter) {
    return {
      ...baseFields,
      progressPercent: derived.percent,
      explanationEn: `${derived.tasksDone} of ${total} project tasks done (${derived.percent}%). Used because the project has no steps.`,
      explanationAr: `اكتملت ${derived.tasksDone} من ${total} مهمة ضمن المشروع (${derived.percent}%). يُستخدم هذا لأن المشروع بلا خطوات.`
    };
  }
  const done = linked.filter((task) => {
    if (task.status !== 'completed') return false;
    return eventAllowed(rel, eventDateKey(task.completedAt) ?? eventDateKey(task.updatedAt), todayStr);
  }).length;
  const pct = roundPercent((done / Math.max(1, total)) * 100);
  return {
    ...baseFields,
    progressPercent: pct,
    explanationEn: `${done} of ${total} project tasks completed inside the active window/policy (${pct}%).${policyNoteEn(rel, todayStr)}`,
    explanationAr: `اكتملت ${done} من ${total} مهمة مشروع ضمن النافذة/السياسة النشطة (${pct}%).${policyNoteAr(rel, todayStr)}`
  };
}

function adaptProjectPhase(
  phase: ProjectPhase,
  project: Project,
  rel: GoalRelationship,
  todayStr: string
): AdapterResult {
  const baseFields = simpleBase(1, 'Phase completion weight 1.0', 'وزن اكتمال المرحلة 1.0');
  if (!phase.completedAt) {
    return {
      ...baseFields,
      progressPercent: 0,
      explanationEn: 'Phase is not marked complete yet (0%).',
      explanationAr: 'المرحلة غير محددة كمكتملة بعد (0%).'
    };
  }
  const completedKey = eventDateKey(phase.completedAt);
  const allowed = eventAllowed(rel, completedKey, todayStr);
  if (!allowed) {
    return {
      ...baseFields,
      progressPercent: 0,
      explanationEn: `Phase was completed ${completedKey ?? 'at an unknown date'}, outside the selected window or before this link was created.${policyNoteEn(rel, todayStr)}`,
      explanationAr: `اكتملت المرحلة في ${completedKey ?? 'تاريخ غير معروف'}، خارج النطاق أو قبل إنشاء الربط.${policyNoteAr(rel, todayStr)}`
    };
  }
  return {
    ...baseFields,
    progressPercent: 100,
    explanationEn: `Phase completed on ${completedKey} inside “${project.title}”.${policyNoteEn(rel, todayStr)}`,
    explanationAr: `اكتملت المرحلة في ${completedKey} ضمن «${project.title}».${policyNoteAr(rel, todayStr)}`
  };
}

function adaptBook(book: BookItem, parentHabit: Habit | undefined, rel: GoalRelationship, todayStr: string): AdapterResult {
  const baseFields = simpleBase(1, 'Reading progress weight 1.0', 'وزن تقدم القراءة 1.0');
  const totalPages = Number.isFinite(book.totalPages) && book.totalPages > 0 ? book.totalPages : 0;
  const currentPage = Number.isFinite(book.currentPage) && book.currentPage > 0 ? book.currentPage : 0;
  if (isScopeInverted(rel.scope)) {
    return {
      ...baseFields,
      progressPercent: null,
      explanationEn: 'Invalid scope: the start date is after the end date.',
      explanationAr: 'نطاق غير صالح: تاريخ البداية بعد تاريخ النهاية.'
    };
  }
  const filter = policyFilterActive(rel);
  if (!filter) {
    if (totalPages > 0) {
      const pct = roundPercent(clamp01(currentPage / totalPages) * 100);
      return {
        ...baseFields,
        progressPercent: pct,
        explanationEn: `Current reading position: ${currentPage} of ${totalPages} pages (${pct}%)${book.status === 'completed' ? ' · marked completed' : ''}.`,
        explanationAr: `موضع القراءة الحالي: ${currentPage} من ${totalPages} صفحة (${pct}%)${book.status === 'completed' ? ' · محدَّد كمكتمل' : ''}.`
      };
    }
    if (book.status === 'completed') {
      return {
        ...baseFields,
        progressPercent: 100,
        explanationEn: 'Book is marked completed.',
        explanationAr: 'الكتاب محدَّد كمكتمل.'
      };
    }
    return {
      ...baseFields,
      progressPercent: null,
      explanationEn: 'Book has no page count recorded, so page progress cannot be computed.',
      explanationAr: 'لا يوجد عدد صفحات مسجل للكتاب، لذا لا يمكن حساب تقدم الصفحات.'
    };
  }
  // Dated evidence only: pages from reading sessions plus completion dated inside the window.
  const completedKey = eventDateKey(book.completedDate);
  const completedAllowed = book.status === 'completed' && eventAllowed(rel, completedKey, todayStr);
  const sessions = parentHabit?.readingData?.sessions ?? [];
  const pagesInWindow = sessions
    .filter((s) => s.bookId === book.id && eventAllowed(rel, eventDateKey(s.date), todayStr))
    .reduce((sum, s) => sum + (Number.isFinite(s.pagesRead) ? s.pagesRead : 0), 0);
  if (totalPages > 0) {
    if (completedAllowed) {
      return {
        ...baseFields,
        progressPercent: 100,
        explanationEn: `Book completion (${completedKey}) falls inside the active window/policy.${policyNoteEn(rel, todayStr)}`,
        explanationAr: `اكتمال الكتاب (${completedKey}) يقع ضمن النافذة/السياسة النشطة.${policyNoteAr(rel, todayStr)}`
      };
    }
    const pct = roundPercent(clamp01(pagesInWindow / totalPages) * 100);
    return {
      ...baseFields,
      progressPercent: pct,
      explanationEn: `Dated reading sessions inside the active window/policy: ${pagesInWindow} of ${totalPages} pages (${pct}%).${policyNoteEn(rel, todayStr)}`,
      explanationAr: `جلسات القراءة المؤرخة ضمن النافذة/السياسة النشطة: ${pagesInWindow} من ${totalPages} صفحة (${pct}%).${policyNoteAr(rel, todayStr)}`
    };
  }
  return {
    ...baseFields,
    progressPercent: completedAllowed ? 100 : null,
    explanationEn: completedAllowed
      ? `Book completion (${completedKey}) falls inside the active window/policy.`
      : 'No page count or dated completion inside the active window/policy.' + policyNoteEn(rel, todayStr),
    explanationAr: completedAllowed
      ? `اكتمال الكتاب (${completedKey}) يقع ضمن النافذة/السياسة النشطة.`
      : 'لا يوجد عدد صفحات أو اكتمال مؤرخ ضمن النافذة/السياسة النشطة.' + policyNoteAr(rel, todayStr)
  };
}

function adaptArtProject(art: ArtProject, rel: GoalRelationship, todayStr: string): AdapterResult {
  const baseFields = simpleBase(1, 'Art project stage weight 1.0', 'وزن مرحلة المشروع الفني 1.0');
  if (isScopeInverted(rel.scope)) {
    return {
      ...baseFields,
      progressPercent: null,
      explanationEn: 'Invalid scope: the start date is after the end date.',
      explanationAr: 'نطاق غير صالح: تاريخ البداية بعد تاريخ النهاية.'
    };
  }
  const completionKey = eventDateKey(art.completedDate);
  const filter = policyFilterActive(rel);
  if (!filter) {
    const pct = art.stage === 'completed' ? 100 : ART_STAGE_PROGRESS[art.stage] ?? 0;
    return {
      ...baseFields,
      progressPercent: pct,
      explanationEn: `Stage “${art.stage}” counts as ${pct}% from the studio's real project stage.`,
      explanationAr: `المرحلة «${art.stage}» تُحتسب ${pct}% وفق مرحلة المشروع الفعلية في الاستوديو.`
    };
  }
  const completedAllowed = (art.stage === 'completed' || Boolean(art.completedDate)) && eventAllowed(rel, completionKey, todayStr);
  if (completedAllowed) {
    return {
      ...baseFields,
      progressPercent: 100,
      explanationEn: `Art project completed ${completionKey} inside the active window/policy.${policyNoteEn(rel, todayStr)}`,
      explanationAr: `اكتمل المشروع الفني في ${completionKey} ضمن النافذة/السياسة النشطة.${policyNoteAr(rel, todayStr)}`
    };
  }
  return {
    ...baseFields,
    progressPercent: 0,
    explanationEn: `Stage progress is a snapshot and is excluded by the prior-progress/window policy; only a dated completion inside it would count.${policyNoteEn(rel, todayStr)}`,
    explanationAr: `تقدم المرحلة قيمة لحظية مستبعدة بسياسة الإنجاز السابق/النافذة؛ لا يُحتسب إلا اكتمال مؤرخ داخلها.${policyNoteAr(rel, todayStr)}`
  };
}

// ---------------------------------------------------------------------------
// Relationship resolution
// ---------------------------------------------------------------------------

interface BookRef {
  book: BookItem;
  parentHabitId?: string;
}

interface ArtProjectRef {
  project: ArtProject;
  parentHabitId?: string;
}

interface PhaseRef {
  phase: ProjectPhase;
  project: Project;
}

interface RefState {
  rel: GoalRelationship;
  item: GoalProgressItem;
  task?: Task;
  habit?: Habit;
  course?: YoutubeCourse;
  project?: Project;
  phase?: ProjectPhase;
  phaseProjectId?: string;
  parentHabitId?: string;
  book?: BookItem;
  artProject?: ArtProject;
  excludedReason?: 'paused' | 'closed';
}

function emptyItem(rel: GoalRelationship, todayStr: string): GoalProgressItem {
  const meta = GOAL_ENTITY_META[rel.entityType];
  return {
    relationshipId: rel.id,
    goalId: rel.goalId,
    entityType: rel.entityType,
    entityId: rel.entityId,
    title: rel.entityId,
    icon: meta.icon,
    progressPercent: null,
    weight: rel.weight,
    baseWeight: 1,
    effectiveWeight: rel.weight,
    contributionMode: rel.contributionMode,
    included: rel.included,
    includePriorProgress: rel.includePriorProgress,
    scope: rel.scope,
    channel: rel.entityType === 'habit' ? 'consistency' : 'execution',
    counted: false,
    overlap: false,
    missing: false,
    archived: false,
    status: 'nodata',
    statusLabelEn: 'No data',
    statusLabelAr: 'لا توجد بيانات',
    explanationEn: '',
    explanationAr: '',
    channelShare: 0,
    weightedPoints: 0,
    baseWeightReasonEn: DEFAULT_BASE_REASON.en,
    baseWeightReasonAr: DEFAULT_BASE_REASON.ar
  };
}

function statusLabels(status: GoalProgressItemStatus): { en: string; ar: string } {
  switch (status) {
    case 'counted': return { en: 'Counted', ar: 'محتسب' };
    case 'informational': return { en: 'Informational', ar: 'للعلم فقط' };
    case 'excluded': return { en: 'Excluded', ar: 'مستبعد' };
    case 'missing': return { en: 'Missing source', ar: 'المصدر غير موجود' };
    case 'archived': return { en: 'Archived', ar: 'مؤرشف' };
    case 'overlapped': return { en: 'Overlap suppressed', ar: 'مستبعد لتداخل المصادر' };
    default: return { en: 'No data yet', ar: 'لا بيانات بعد' };
  }
}

/**
 * Fallback resolution for direct pure-engine callers on legacy goals without a
 * `relationships` array. Keeps the historical ownership rule: an item carrying
 * `linkedGoalId` for a different goal is not counted here.
 */
function legacyRefsForGoal(
  goal: Goal,
  allTasks: Task[],
  allHabits: Habit[],
  context: GoalProgressContext,
  todayStr: string,
  nowIso: string
): GoalRelationship[] {
  const createdAt = goal.createdAt || nowIso;
  const out: GoalRelationship[] = [];
  const seen = new Set<string>();
  const push = (entityType: GoalEntityType, entityId: string) => {
    const key = `${entityType}:${entityId}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      id: relationshipIdFor(goal.id, entityType, entityId),
      goalId: goal.id,
      entityType,
      entityId,
      weight: 1,
      contributionMode: 'weighted',
      included: true,
      includePriorProgress: true,
      createdAt,
      updatedAt: createdAt
    });
  };
  const listedTaskIds = new Set(goal.linkedTaskIds ?? []);
  const listedHabitIds = new Set(goal.linkedHabitIds ?? []);
  const listedBookIds = new Set(goal.linkedBookIds ?? []);
  const listedArtIds = new Set(goal.linkedArtProjectIds ?? []);

  // Tasks and habits: legacy single-goal ownership. A record explicitly owned by
  // this goal through its own `linkedGoalId` counts; a listed record counts only when
  // no other goal owns it.
  for (const t of allTasks) {
    const owned = t.linkedGoalId === goal.id;
    const unownedListed = listedTaskIds.has(t.id) && t.linkedGoalId === undefined;
    if (owned || unownedListed) push('task', t.id);
  }
  for (const h of allHabits) {
    const owned = h.linkedGoalId === goal.id;
    const unownedListed = listedHabitIds.has(h.id) && h.linkedGoalId === undefined;
    if (owned || unownedListed) push('habit', h.id);
  }
  const linkedHabitIds = new Set(
    out.filter((r) => r.entityType === 'habit').map((r) => r.entityId)
  );

  // Books and art projects: explicit list, own linkedGoalId, or inherited through a linked habit.
  for (const h of allHabits) {
    for (const b of h.readingData?.books ?? []) {
      if (listedBookIds.has(b.id) || b.linkedGoalId === goal.id || linkedHabitIds.has(h.id)) {
        push('book', b.id);
      }
    }
    for (const p of h.drawingData?.projects ?? []) {
      if (listedArtIds.has(p.id) || p.linkedGoalId === goal.id || linkedHabitIds.has(h.id)) {
        push('artProject', p.id);
      }
    }
  }
  // Projects and courses are owned by the source record in legacy data.
  for (const p of context.projects ?? []) {
    if ((p.goalIds ?? []).includes(goal.id)) push('project', p.id);
  }
  for (const c of context.courses ?? []) {
    if (c.linkedGoalId === goal.id) push('course', c.id);
  }
  return out;
}

/**
 * Calculates live goal intelligence from real domain records. Pure: no mutation, no
 * cache. `goal.relationships` is authoritative when present; legacy arrays are used
 * only as a fallback for direct callers that never passed through the store.
 */
export function evaluateGoalProgress(
  goal: Goal,
  allTasks: Task[],
  allHabits: Habit[],
  context: GoalProgressContext = {}
): GoalIntelligenceSummary {
  const todayStr = localDateKey();
  const now = new Date();
  const nowIso = now.toISOString();
  const projects = context.projects ?? [];
  const courses = context.courses ?? [];

  // Index records once.
  const tasksById = new Map(allTasks.map((t) => [t.id, t]));
  const habitsById = new Map(allHabits.map((h) => [h.id, h]));
  const coursesById = new Map(courses.map((c) => [c.id, c]));
  const projectsById = new Map(projects.map((p) => [p.id, p]));
  const phasesById = new Map<string, PhaseRef>();
  for (const project of projects) {
    for (const phase of project.phases ?? []) {
      if (!phasesById.has(phase.id)) phasesById.set(phase.id, { phase, project });
    }
  }
  const booksById = new Map<string, BookRef>();
  const artProjectsById = new Map<string, ArtProjectRef>();
  for (const habit of allHabits) {
    for (const book of habit.readingData?.books ?? []) {
      if (!booksById.has(book.id)) booksById.set(book.id, { book, parentHabitId: habit.id });
    }
    for (const project of habit.drawingData?.projects ?? []) {
      if (!artProjectsById.has(project.id)) artProjectsById.set(project.id, { project, parentHabitId: habit.id });
    }
  }

  // 1. Gather relationship descriptors.
  const canonical = Array.isArray(goal.relationships);
  let relationships: GoalRelationship[];
  if (canonical) {
    relationships = dedupeGoalRelationships(
      goal.id,
      (goal.relationships ?? []).map((r) => ({ ...r, goalId: goal.id })),
      nowIso
    );
  } else {
    relationships = legacyRefsForGoal(goal, allTasks, allHabits, context, todayStr, nowIso);
  }

  // 2. Resolve each relationship into an explained item (before overlap suppression).
  const refs: RefState[] = [];

  for (const rel of relationships) {
    const normalized: GoalRelationship = {
      ...rel,
      scope: normalizeRelationshipScope(rel.scope)
    };
    const item = emptyItem(normalized, todayStr);
    let task: Task | undefined;
    let habit: Habit | undefined;
    let course: YoutubeCourse | undefined;
    let project: Project | undefined;
    let phase: ProjectPhase | undefined;
    let phaseProjectId: string | undefined;
    let parentHabitId: string | undefined;
    let book: BookItem | undefined;
    let artProject: ArtProject | undefined;
    let title = normalized.entityId;
    let missing = false;
    let archived = false;
    let excludedReason: 'paused' | 'closed' | undefined;
    let adapter: AdapterResult | null = null;

    switch (normalized.entityType) {
      case 'task': {
        task = tasksById.get(normalized.entityId);
        if (!task) { missing = true; break; }
        title = task.title;
        if (task.isArchived || task.status === 'archived') { archived = true; break; }
        adapter = adaptTask(task, normalized, todayStr);
        if (adapter.excludedReason) excludedReason = adapter.excludedReason;
        break;
      }
      case 'habit': {
        habit = habitsById.get(normalized.entityId);
        if (!habit) { missing = true; break; }
        title = habit.name;
        if (habit.isArchived || habit.status === 'archived') { archived = true; break; }
        adapter = adaptHabit(habit, normalized, todayStr);
        if (adapter.excludedReason) excludedReason = adapter.excludedReason;
        break;
      }
      case 'course': {
        course = coursesById.get(normalized.entityId);
        if (!course) { missing = true; break; }
        title = course.title;
        adapter = adaptCourse(course, normalized, todayStr);
        break;
      }
      case 'project': {
        project = projectsById.get(normalized.entityId);
        if (!project) { missing = true; break; }
        title = project.title;
        if (project.status === 'archived') { archived = true; break; }
        adapter = adaptProject(project, allTasks, normalized, todayStr);
        break;
      }
      case 'projectPhase': {
        const found = phasesById.get(normalized.entityId);
        if (!found) { missing = true; break; }
        phase = found.phase;
        phaseProjectId = found.project.id;
        title = `${found.phase.title} · ${found.project.title}`;
        if (found.project.status === 'archived') { archived = true; break; }
        adapter = adaptProjectPhase(found.phase, found.project, normalized, todayStr);
        break;
      }
      case 'book': {
        const found = booksById.get(normalized.entityId);
        if (!found) { missing = true; break; }
        book = found.book;
        parentHabitId = found.parentHabitId;
        title = found.book.title;
        if (found.book.status === 'archived' || found.book.archivedAt) { archived = true; break; }
        adapter = adaptBook(found.book, parentHabitId ? habitsById.get(parentHabitId) : undefined, normalized, todayStr);
        break;
      }
      case 'artProject': {
        const found = artProjectsById.get(normalized.entityId);
        if (!found) { missing = true; break; }
        artProject = found.project;
        parentHabitId = found.parentHabitId;
        title = found.project.title;
        if (found.project.isArchived || found.project.stage === 'archived') { archived = true; break; }
        adapter = adaptArtProject(found.project, normalized, todayStr);
        break;
      }
      default:
        missing = true;
    }

    item.title = title;
    item.missing = missing;
    item.archived = archived;

    if (missing) {
      item.progressPercent = null;
      item.status = 'missing';
      item.explanationEn = 'Source record was not found. The link is kept so it works again if the record is restored.';
      item.explanationAr = 'لم يُعثر على السجل المصدر. يبقى الربط محفوظاً ليعمل مجدداً إذا استُعيد السجل.';
    } else if (archived) {
      item.progressPercent = null;
      item.status = 'archived';
      item.explanationEn = 'Source is archived. Archived sources are not counted until restored.';
      item.explanationAr = 'المصدر مؤرشف. لا تُحتسب المصادر المؤرشفة حتى تُستعاد.';
    } else if (adapter) {
      item.progressPercent = adapter.progressPercent;
      item.baseWeight = adapter.baseWeight;
      item.baseWeightReasonEn = adapter.baseReasonEn;
      item.baseWeightReasonAr = adapter.baseReasonAr;
      item.effectiveWeight = round2(adapter.baseWeight * item.weight);
      item.explanationEn = adapter.explanationEn;
      item.explanationAr = adapter.explanationAr;
      if (excludedReason === 'paused' || excludedReason === 'closed') {
        item.status = 'excluded';
      } else if (excludedReason) {
        item.status = 'excluded';
      }
    }

    refs.push({
      rel: normalized,
      item,
      task,
      habit,
      course,
      project,
      phase,
      phaseProjectId,
      parentHabitId,
      book,
      artProject,
      excludedReason
    });
  }

  // Resolve relationship inclusion/mode/status, then overlap suppression.
  const candidate = (state: RefState): boolean =>
    !state.item.missing &&
    !state.item.archived &&
    !state.excludedReason &&
    state.rel.included &&
    state.rel.contributionMode === 'weighted' &&
    state.item.progressPercent !== null;

  const activeProjectIds = new Set<string>();
  for (const state of refs) {
    if (state.rel.entityType === 'project' && candidate(state)) activeProjectIds.add(state.rel.entityId);
  }
  const activeHabitIds = new Set<string>();
  for (const state of refs) {
    if (state.rel.entityType === 'habit' && candidate(state)) activeHabitIds.add(state.rel.entityId);
  }

  const parentTitle = (state: RefState): string => {
    if (state.rel.entityType === 'task' && state.task?.projectId) {
      const parentRel = refs.find((r) => r.rel.entityType === 'project' && r.rel.entityId === state.task?.projectId);
      return parentRel?.item.title ?? state.task.projectId;
    }
    if (state.rel.entityType === 'projectPhase' && state.phaseProjectId) {
      const parentRel = refs.find((r) => r.rel.entityType === 'project' && r.rel.entityId === state.phaseProjectId);
      const project = projectsById.get(state.phaseProjectId);
      return parentRel?.item.title ?? project?.title ?? state.phaseProjectId;
    }
    if ((state.rel.entityType === 'book' || state.rel.entityType === 'artProject') && state.parentHabitId) {
      const parentRel = refs.find((r) => r.rel.entityType === 'habit' && r.rel.entityId === state.parentHabitId);
      const habit = habitsById.get(state.parentHabitId);
      return parentRel?.item.title ?? habit?.name ?? state.parentHabitId;
    }
    return '';
  };

  let overlapsSuppressed = 0;
  for (const state of refs) {
    const { item, rel } = state;
    if (!item.missing && !item.archived && !state.excludedReason) {
      // Reset any earlier base state; status is decided below in a fixed order.
      if (candidate(state)) {
        if (rel.entityType === 'task' && state.task?.projectId && activeProjectIds.has(state.task.projectId)) {
          item.overlap = true;
          item.status = 'overlapped';
          item.counted = false;
          const parent = parentTitle(state);
          item.explanationEn = `Task belongs to linked project “${parent}”, which is already counted. Decorative context only to avoid double counting.`;
          item.explanationAr = `المهمة تتبع مشروعاً مربوطاً «${parent}» محتسباً أصلاً. معروضة للسياق فقط لتجنب الازدواج.`;
          overlapsSuppressed += 1;
        } else if (rel.entityType === 'projectPhase' && state.phaseProjectId && activeProjectIds.has(state.phaseProjectId)) {
          item.overlap = true;
          item.status = 'overlapped';
          item.counted = false;
          const parent = parentTitle(state);
          item.explanationEn = `Phase belongs to linked project “${parent}”, which is already counted. Decorative context only to avoid double counting.`;
          item.explanationAr = `المرحلة تتبع مشروعاً مربوطاً «${parent}» محتسباً أصلاً. معروضة للسياق فقط لتجنب الازدواج.`;
          overlapsSuppressed += 1;
        } else if ((rel.entityType === 'book' || rel.entityType === 'artProject') && state.parentHabitId && activeHabitIds.has(state.parentHabitId)) {
          item.overlap = true;
          item.status = 'overlapped';
          item.counted = false;
          const parent = parentTitle(state);
          item.explanationEn = `Nested inside linked habit “${parent}”, which is already counted. Decorative context only to avoid double counting.`;
          item.explanationAr = `هذا العنصر متداخل ضمن عادة مربوطة «${parent}» محتسبة أصلاً. معروض للسياق فقط لتجنب الازدواج.`;
          overlapsSuppressed += 1;
        } else {
          item.status = 'counted';
          item.counted = true;
        }
      } else if (!rel.included) {
        item.status = 'excluded';
        const prior = item.explanationEn;
        item.explanationEn = `Link is paused (not included in progress).${prior ? ` ${prior}` : ''}`;
        item.explanationAr = `الربط متوقف مؤقتاً (غير محتسب في التقدم).${item.explanationAr ? ` ${item.explanationAr}` : ''}`;
      } else if (rel.contributionMode === 'informational') {
        item.status = 'informational';
        const prior = item.explanationEn;
        item.explanationEn = `Informational link: shown for context, contributes no progress.${prior ? ` ${prior}` : ''}`;
        item.explanationAr = `ربط للعلم فقط: يظهر للسياق ولا يساهم في التقدم.${item.explanationAr ? ` ${item.explanationAr}` : ''}`;
      } else if (item.progressPercent === null) {
        item.status = 'nodata';
      }
    }
    const labels = statusLabels(item.status);
    item.statusLabelEn = labels.en;
    item.statusLabelAr = labels.ar;
    if (!item.counted) {
      item.channelShare = 0;
      item.weightedPoints = 0;
    }
  }

  // 3. Aggregate Execution (non-habit) and Consistency (habit) channels.
  const executionItems = refs.filter((r) => r.item.counted && r.item.channel === 'execution');
  const consistencyItems = refs.filter((r) => r.item.counted && r.item.channel === 'consistency');

  const aggregateChannel = (states: RefState[], channel: 'execution' | 'consistency'): GoalChannelBreakdown | null => {
    if (states.length === 0) return null;
    const sumW = states.reduce((sum, s) => sum + s.item.effectiveWeight, 0);
    if (!(sumW > 0)) return null;
    let sumWP = 0;
    for (const s of states) {
      const pct = s.item.progressPercent ?? 0;
      s.item.channelShare = s.item.effectiveWeight / sumW;
      s.item.weightedPoints = round2(s.item.effectiveWeight * pct);
      sumWP += s.item.effectiveWeight * pct;
    }
    return {
      percent: roundPercent(sumWP / sumW),
      weight: 1,
      itemIds: states.map((s) => s.rel.id)
    };
  };
  const executionChannel = aggregateChannel(executionItems, 'execution');
  const consistencyChannel = aggregateChannel(consistencyItems, 'consistency');

  // 4. Records backing legacy Key Result evaluation.
  const linkedTasks = refs
    .filter((r) => r.rel.entityType === 'task' && r.task && !r.item.missing && !r.item.archived && r.excludedReason !== 'closed')
    .map((r) => r.task!);
  const linkedHabits = refs
    .filter((r) => r.rel.entityType === 'habit' && r.habit && !r.item.missing && !r.item.archived && r.excludedReason !== 'paused')
    .map((r) => r.habit!);
  const linkedBooks = refs
    .filter((r) => r.rel.entityType === 'book' && r.book && !r.item.missing && !r.item.archived)
    .map((r) => r.book!);
  const linkedArtProjects = refs
    .filter((r) => r.rel.entityType === 'artProject' && r.artProject && !r.item.missing && !r.item.archived)
    .map((r) => r.artProject!);
  const linkedBookIds = new Set(linkedBooks.map((b) => b.id));
  const linkedArtProjectIds = new Set(linkedArtProjects.map((p) => p.id));

  // 5. Evaluate each Key Result (legacy semantics preserved).
  const evaluatedKrs: EvaluatedKeyResult[] = (goal.keyResults || []).map((kr) => {
    const startVal = kr.startValue ?? 0;
    const targetVal = kr.targetValue;
    const source = kr.dataSource || 'manual';

    let evaluatedVal = kr.currentValue;
    let hasInsufficientData = false;
    let dataExplanation = '';

    switch (source) {
      case 'tasks_completed': {
        if (linkedTasks.length === 0) {
          hasInsufficientData = true;
          dataExplanation = 'بانتظار ربط مهام بهذا الهدف لاحتساب التقدم تلقائياً';
          evaluatedVal = 0;
        } else {
          const completedCount = linkedTasks.filter((t) => t.status === 'completed').length;
          evaluatedVal = completedCount;
          dataExplanation = `محسوب تلقائياً من إنجاز ${completedCount} من أصل ${linkedTasks.filter((t) => t.status !== 'cancelled' && t.status !== 'skipped').length} مهام مرتبطة`;
        }
        break;
      }

      case 'habit_consistency': {
        if (linkedHabits.length === 0) {
          hasInsufficientData = true;
          dataExplanation = 'بانتظار ربط عادات لحساب معدل الالتزام';
          evaluatedVal = 0;
        } else {
          const past14Days = Array.from({ length: 14 }).map((_, i) => addDaysToKey(todayStr, -(13 - i)));
          const totals = linkedHabits.reduce(
            (acc, h) => {
              const c = habitCompliance(h, past14Days);
              return { due: acc.due + c.due, done: acc.done + c.done };
            },
            { due: 0, done: 0 }
          );
          if (totals.due === 0) {
            hasInsufficientData = true;
            dataExplanation = 'لا توجد أيام مستحقة للعادات المرتبطة خلال آخر 14 يوماً بعد';
            evaluatedVal = 0;
          } else {
            const ratePercent = Math.round((totals.done / totals.due) * 100);
            evaluatedVal = ratePercent;
            dataExplanation = `محسوب من ${totals.done} إنجازاً في ${totals.due} يوم مستحق لـ ${linkedHabits.length} عادات خلال آخر 14 يوماً (${ratePercent}%)`;
          }
        }
        break;
      }

      case 'reading_books_completed': {
        const booksPool = linkedBooks.length > 0
          ? linkedBooks
          : linkedHabits.flatMap((h) => h.readingData?.books || []);
        if (booksPool.length === 0) {
          hasInsufficientData = true;
          dataExplanation = 'بانتظار ربط كتب أو عادة القراءة لتتبع الكتب المكتملة';
          evaluatedVal = 0;
        } else {
          const completedBooks = booksPool.filter((b) => b.status === 'completed').length;
          evaluatedVal = completedBooks;
          dataExplanation = `محسوب من إتمام ${completedBooks} من أصل ${booksPool.length} كتب مسجلة`;
        }
        break;
      }

      case 'reading_pages_read': {
        const relevantHabits = linkedHabits.filter((h) => h.readingData);
        if (relevantHabits.length === 0 && linkedBooks.length === 0) {
          hasInsufficientData = true;
          dataExplanation = 'بانتظار ربط عادة القراءة أو كتب محددة لحساب الصفحات';
          evaluatedVal = 0;
        } else if (linkedBooks.length > 0) {
          evaluatedVal = linkedBooks.reduce((sum, b) => sum + (b.currentPage || 0), 0);
          dataExplanation = `محسوب من مجموع صفحات ${linkedBooks.length} كتب مرتبطة`;
        } else {
          const totalPages = relevantHabits.reduce((sum, h) => sum + (h.readingData?.totalPagesRead || 0), 0);
          evaluatedVal = totalPages;
          dataExplanation = `محسوب من إجمالي الصفحات المسجلة في استوديو القراءة (${totalPages} صفحة)`;
        }
        break;
      }

      case 'reading_hours': {
        const relevantHabits = linkedHabits.filter((h) => h.readingData);
        if (relevantHabits.length === 0) {
          hasInsufficientData = true;
          dataExplanation = 'بانتظار ربط عادة القراءة لاحتساب ساعات الجلسات';
          evaluatedVal = 0;
        } else {
          const totalMins = relevantHabits.reduce((sum, h) => sum + (h.readingData?.totalReadingMinutes || 0), 0);
          evaluatedVal = Math.round((totalMins / 60) * 10) / 10;
          dataExplanation = `محسوب من مجموع جلسات القراءة الفعلية (${evaluatedVal} ساعة)`;
        }
        break;
      }

      case 'workout_sessions_count': {
        const relevantHabits = linkedHabits.filter((h) => h.workoutData);
        if (relevantHabits.length === 0) {
          hasInsufficientData = true;
          dataExplanation = 'بانتظار ربط عادة التمارين البدنية لاحتساب الحصص';
          evaluatedVal = 0;
        } else {
          const count = relevantHabits.reduce(
            (sum, h) => sum + (h.workoutData?.sessions?.length || h.workoutData?.totalWorkouts || 0),
            0
          );
          evaluatedVal = count;
          dataExplanation = `محسوب من إجمالي حصص تمارين اللياقة الموثقة (${count} حصة)`;
        }
        break;
      }

      case 'workout_total_reps': {
        const relevantHabits = linkedHabits.filter((h) => h.workoutData);
        if (relevantHabits.length === 0) {
          hasInsufficientData = true;
          dataExplanation = 'بانتظار ربط عادة التمارين لاحتساب التكرارات';
          evaluatedVal = 0;
        } else {
          const totalReps = relevantHabits.reduce((sum, h) => sum + (h.workoutData?.totalReps || 0), 0);
          evaluatedVal = totalReps;
          dataExplanation = `محسوب من مجموع التكرارات المنجزة في التمارين البدنية (${totalReps} تكرار)`;
        }
        break;
      }

      case 'workout_total_minutes': {
        const relevantHabits = linkedHabits.filter((h) => h.workoutData);
        if (relevantHabits.length === 0) {
          hasInsufficientData = true;
          dataExplanation = 'بانتظار ربط عادة التمارين لحساب دقائق التدريب';
          evaluatedVal = 0;
        } else {
          const mins = relevantHabits.reduce((sum, h) => sum + (h.workoutData?.totalMinutes || 0), 0);
          evaluatedVal = mins;
          dataExplanation = `محسوب من إجمالي مدة التدريب الموثقة (${mins} دقيقة)`;
        }
        break;
      }

      case 'drawing_projects_completed': {
        const pool = linkedArtProjects.length > 0
          ? linkedArtProjects
          : linkedHabits.flatMap((h) => h.drawingData?.projects || []);
        if (pool.length === 0) {
          hasInsufficientData = true;
          dataExplanation = 'بانتظار ربط مشاريع فنية لتتبع المكتمل منها';
          evaluatedVal = 0;
        } else {
          const done = pool.filter((p) => p.stage === 'completed').length;
          evaluatedVal = done;
          dataExplanation = `محسوب من إتمام ${done} من أصل ${pool.length} مشاريع فنية`;
        }
        break;
      }

      case 'drawing_flow_hours': {
        const relevantHabits = linkedHabits.filter((h) => h.drawingData);
        if (relevantHabits.length === 0) {
          hasInsufficientData = true;
          dataExplanation = 'بانتظار ربط عادة الرسم لحساب ساعات التدفق الإبداعي';
          evaluatedVal = 0;
        } else {
          const mins = relevantHabits.reduce((sum, h) => sum + (h.drawingData?.totalDrawingMinutes || 0), 0);
          evaluatedVal = Math.round((mins / 60) * 10) / 10;
          dataExplanation = `محسوب من جلسات المرسم وساعات التدفق (${evaluatedVal} ساعة)`;
        }
        break;
      }

      case 'drawing_artworks_count': {
        const relevantHabits = linkedHabits.filter((h) => h.drawingData);
        if (relevantHabits.length === 0) {
          hasInsufficientData = true;
          dataExplanation = 'بانتظار ربط عادة الرسم لتتبع عدد الأعمال';
          evaluatedVal = 0;
        } else {
          const pieces = relevantHabits.reduce(
            (sum, h) => sum + (h.drawingData?.pieces?.length || h.drawingData?.totalSketches || 0),
            0
          );
          evaluatedVal = pieces;
          dataExplanation = `محسوب من إجمالي الأعمال والسكتشات الموثقة في المعرض (${pieces} عمل)`;
        }
        break;
      }

      case 'quran_ayahs_memorized': {
        const relevantHabits = linkedHabits.filter((h) => h.quranData);
        if (relevantHabits.length === 0) {
          hasInsufficientData = true;
          dataExplanation = 'بانتظار ربط عادة حفظ القرآن لاحتساب الآيات المحفوظة';
          evaluatedVal = 0;
        } else {
          const ayahs = relevantHabits.reduce((sum, h) => sum + (h.quranData?.totalAyahsMemorized || 0), 0);
          evaluatedVal = ayahs;
          dataExplanation = `محسوب من إجمالي الآيات المحفوظة فعلياً دون تكرار (${ayahs} آية)`;
        }
        break;
      }

      case 'quran_surahs_completed': {
        const relevantHabits = linkedHabits.filter((h) => h.quranData);
        if (relevantHabits.length === 0) {
          hasInsufficientData = true;
          dataExplanation = 'بانتظار ربط عادة حفظ القرآن لاحتساب السور المكتملة';
          evaluatedVal = 0;
        } else {
          const surahs = relevantHabits.reduce((sum, h) => sum + (h.quranData?.totalSurahsCompleted || 0), 0);
          evaluatedVal = surahs;
          dataExplanation = `محسوب من السور القرآنية المحفوظة بالكامل (${surahs} سورة)`;
        }
        break;
      }

      case 'quran_revision_sessions': {
        const relevantHabits = linkedHabits.filter((h) => h.quranData);
        if (relevantHabits.length === 0) {
          hasInsufficientData = true;
          dataExplanation = 'بانتظار ربط عادة حفظ القرآن لتتبع جلسات المراجعة';
          evaluatedVal = 0;
        } else {
          const sessions = relevantHabits.reduce(
            (sum, h) => sum + (h.quranData?.sessions?.filter((s) => s.type !== 'new_memorization').length || 0),
            0
          );
          evaluatedVal = sessions;
          dataExplanation = `محسوب من جلسات المراجعة والتسميع الموثقة (${sessions} جلسة)`;
        }
        break;
      }

      case 'quran_total_minutes': {
        const relevantHabits = linkedHabits.filter((h) => h.quranData);
        if (relevantHabits.length === 0) {
          hasInsufficientData = true;
          dataExplanation = 'بانتظار ربط عادة حفظ القرآن لاحتساب دقائق الحفظ والمراجعة';
          evaluatedVal = 0;
        } else {
          const mins = relevantHabits.reduce(
            (sum, h) => sum + (h.quranData?.totalMemorizationMinutes || 0) + (h.quranData?.totalRevisionMinutes || 0),
            0
          );
          evaluatedVal = mins;
          dataExplanation = `محسوب من إجمالي وقت الحفظ والمراجعة الموثق (${mins} دقيقة)`;
        }
        break;
      }

      case 'manual':
      default: {
        evaluatedVal = kr.currentValue || 0;
        dataExplanation = 'تحديث يدوي مباشر من المستخدم';
        break;
      }
    }

    const range = targetVal - startVal;
    let progressPercent = 0;
    if (range > 0) {
      progressPercent = Math.min(100, Math.max(0, Math.round(((evaluatedVal - startVal) / range) * 100)));
    } else if (evaluatedVal >= targetVal) {
      progressPercent = 100;
    }

    return {
      ...kr,
      evaluatedCurrentValue: evaluatedVal,
      progressPercent,
      hasInsufficientData,
      dataExplanation
    };
  });

  // 6. Milestones.
  const milestonesTotal = goal.milestones?.length || 0;
  const milestonesCompleted = goal.milestones?.filter((m) => m.isCompleted).length || 0;
  const milestonesProgressPercent = milestonesTotal > 0
    ? Math.round((milestonesCompleted / milestonesTotal) * 100)
    : 0;

  // 7. Outcome channel: weighted KRs with sufficient data > milestones > completed status.
  const sufficientKrs = evaluatedKrs.filter((k) => !k.hasInsufficientData);
  const legacyOutcomeProgressPercent = evaluatedKrs.length > 0
    ? Math.round(evaluatedKrs.reduce((acc, k) => acc + k.progressPercent, 0) / evaluatedKrs.length)
    : milestonesTotal > 0
      ? milestonesProgressPercent
      : goal.status === 'completed' ? 100 : 0;

  let outcomeChannel: GoalChannelBreakdown | null = null;
  if (sufficientKrs.length > 0) {
    const sumPct = sufficientKrs.reduce((acc, k) => acc + k.progressPercent, 0);
    outcomeChannel = {
      percent: Math.round(sumPct / sufficientKrs.length),
      weight: 1,
      itemIds: sufficientKrs.map((k) => k.id)
    };
  } else if (milestonesTotal > 0) {
    outcomeChannel = {
      percent: milestonesProgressPercent,
      weight: 1,
      itemIds: (goal.milestones || []).map((m) => m.id)
    };
  } else if (goal.status === 'completed') {
    outcomeChannel = { percent: 100, weight: 1, itemIds: [] };
  }

  // 8. Automatic overall, channels averaged equally unless an explicit measurable
  // outcome plan (sufficient KRs or milestones) drives the goal.
  let autoProgressPercent: number | null = null;
  let autoSource: GoalProgressSource = 'none';
  let progressCalculationMethod = '';

  if (sufficientKrs.length > 0) {
    autoProgressPercent = outcomeChannel?.percent ?? 0;
    autoSource = 'key_results';
    progressCalculationMethod = `متوسط (${sufficientKrs.length}) نتائج رئيسية ذات بيانات كافية`;
  } else if (milestonesTotal > 0) {
    autoProgressPercent = milestonesProgressPercent;
    autoSource = 'milestones';
    progressCalculationMethod = `نسبة إتمام المراحل (${milestonesCompleted}/${milestonesTotal})`;
  } else {
    const channelPercents = [executionChannel?.percent, consistencyChannel?.percent].filter(
      (v): v is number => typeof v === 'number'
    );
    if (channelPercents.length > 0) {
      autoProgressPercent = Math.round(channelPercents.reduce((a, b) => a + b, 0) / channelPercents.length);
      autoSource = 'linked_work';
      progressCalculationMethod = channelPercents.length === 2
        ? 'متوسط متساوٍ لقناتي التنفيذ والانتظام من الأعمال المرتبطة'
        : executionChannel
          ? 'متوسط مرجّح للأعمال التنفيذية المرتبطة'
          : 'متوسط مرجّح لانتظام العادات المرتبطة';
    } else if (goal.status === 'completed') {
      autoProgressPercent = 100;
      autoSource = 'status';
      progressCalculationMethod = 'حالة الهدف: مكتمل';
    } else {
      autoProgressPercent = null;
      autoSource = 'none';
      progressCalculationMethod = 'لا توجد خطة أو أعمال مرتبطة بعد';
    }
  }

  // 9. Manual / hybrid blending. Never writes back to source progress.
  const progressMode: GoalProgressMode =
    goal.progressMode === 'manual' || goal.progressMode === 'hybrid' ? goal.progressMode : 'auto';
  const manualProgressPercent =
    typeof goal.manualProgressPercent === 'number' && Number.isFinite(goal.manualProgressPercent)
      ? Math.max(0, Math.min(100, Math.round(goal.manualProgressPercent * 10) / 10))
      : null;
  const hybridManualWeight = clamp01(typeof goal.manualWeight === 'number' && Number.isFinite(goal.manualWeight) ? goal.manualWeight : 0.5);

  let overallProgressPercent: number;
  let hasProgressData: boolean;
  let progressSource: GoalProgressSource;
  let manualWeightUsed: number | null = null;

  if (progressMode === 'manual') {
    progressSource = 'manual';
    hasProgressData = manualProgressPercent !== null;
    overallProgressPercent = manualProgressPercent !== null ? Math.round(manualProgressPercent) : 0;
    manualWeightUsed = 1;
  } else if (progressMode === 'hybrid') {
    progressSource = 'hybrid';
    manualWeightUsed = hybridManualWeight;
    if (manualProgressPercent !== null && autoProgressPercent !== null) {
      overallProgressPercent = Math.round(
        hybridManualWeight * manualProgressPercent + (1 - hybridManualWeight) * autoProgressPercent
      );
    } else if (manualProgressPercent !== null) {
      overallProgressPercent = Math.round(manualProgressPercent);
    } else if (autoProgressPercent !== null) {
      overallProgressPercent = autoProgressPercent;
    } else {
      overallProgressPercent = 0;
    }
    hasProgressData = manualProgressPercent !== null || autoProgressPercent !== null;
  } else {
    progressSource = autoSource;
    overallProgressPercent = autoProgressPercent ?? 0;
    hasProgressData = autoProgressPercent !== null;
  }

  // 10. Legacy execution figures derived from the new channels.
  const activeTaskRecords = refs
    .filter((r) => r.rel.entityType === 'task' && r.task && !r.item.missing && !r.item.archived && r.excludedReason !== 'closed')
    .map((r) => r.task!);
  const tasksCompleted = activeTaskRecords.filter((t) => t.status === 'completed').length;
  const tasksPercent = activeTaskRecords.length > 0 ? Math.round((tasksCompleted / activeTaskRecords.length) * 100) : 0;
  const habitsConsistencyPercent = consistencyChannel?.percent ?? 0;
  const executionProgressPercent =
    executionChannel?.percent ??
    consistencyChannel?.percent ??
    (milestonesTotal > 0 ? milestonesProgressPercent : 0);

  // 11. Timeline & schedule pacing (unchanged).
  let timeElapsedPercent: number | null = null;
  let daysRemaining: number | null = null;
  let isOverdue = false;

  const startDateStr = goal.startDate || localDateKey(new Date(goal.createdAt));
  if (goal.deadline) {
    const startMs = (parseDateKey(startDateStr) ?? new Date(startDateStr)).getTime();
    const deadlineMs = (parseDateKey(goal.deadline) ?? new Date(goal.deadline)).getTime();
    const nowMs = now.getTime();
    const totalDurationMs = Math.max(1, deadlineMs - startMs);
    const elapsedMs = nowMs - startMs;

    timeElapsedPercent = Math.min(100, Math.max(0, Math.round((elapsedMs / totalDurationMs) * 100)));
    const todayMs = (parseDateKey(localDateKey(now)) ?? now).getTime();
    const diffDays = Math.round((deadlineMs - todayMs) / (1000 * 60 * 60 * 24));
    daysRemaining = diffDays;
    isOverdue = diffDays < 0 && overallProgressPercent < 100;
  }

  // 12. Contribution timeline events pulled from resolved real records.
  const contributions: ActivityContributionItem[] = [];

  linkedTasks.forEach((t) => {
    if (t.status === 'completed' && t.completedAt) {
      contributions.push({
        id: 'c-task-' + t.id,
        type: 'task',
        title: t.title,
        date: localDateKey(new Date(t.completedAt)),
        contributionNote: 'إنجاز مهمة تنفيذية مرتبطة بالهدف',
        icon: 'check'
      });
    }
  });

  linkedHabits.forEach((h) => {
    if (h.readingData?.sessions) {
      h.readingData.sessions.forEach((s) => {
        if (linkedBookIds.size === 0 || linkedBookIds.has(s.bookId)) {
          contributions.push({
            id: 'c-read-' + s.id,
            type: 'reading',
            title: `قراءة ${s.pagesRead} صفحة في "${s.bookTitle}"`,
            date: s.date,
            contributionNote: `${s.durationMinutes} دقيقة قراءة (${s.speedPagesPerHour || 0} ص/س)`,
            icon: 'book-open'
          });
        }
      });
    }
    if (h.workoutData?.sessions) {
      h.workoutData.sessions.forEach((s) => {
        contributions.push({
          id: 'c-work-' + s.id,
          type: 'workout',
          title: s.title,
          date: s.date,
          contributionNote: `${s.totalReps || 0} تكرار · ${s.durationMinutes} دقيقة تدريب`,
          icon: 'dumbbell'
        });
      });
    }
    if (h.drawingData?.pieces) {
      h.drawingData.pieces.forEach((p) => {
        if (linkedArtProjectIds.size === 0 || (p.projectId && linkedArtProjectIds.has(p.projectId))) {
          contributions.push({
            id: 'c-draw-' + p.id,
            type: 'drawing',
            title: p.title,
            date: p.completedDate,
            contributionNote: `${p.durationMinutes} دقيقة رسم (${p.medium})`,
            icon: 'palette'
          });
        }
      });
    }
    if (h.quranData?.sessions) {
      h.quranData.sessions.forEach((s) => {
        contributions.push({
          id: 'c-quran-' + s.id,
          type: 'quran',
          title: `${s.type === 'new_memorization' ? 'حفظ' : 'مراجعة'} سورة ${s.surahName} (الآيات ${s.ayahStart}-${s.ayahEnd})`,
          date: s.date,
          contributionNote: `${s.ayahCount} آيات · ${s.durationMinutes} دقيقة (${s.quality})`,
          icon: 'mosque'
        });
      });
    }
  });

  const past14Days = Array.from({ length: 14 }).map((_, i) => addDaysToKey(todayStr, -(13 - i)));
  linkedHabits.forEach((h) => {
    (h.completedDates || [])
      .filter((d) => past14Days.includes(d))
      .forEach((d) => {
        contributions.push({
          id: `c-habit-${h.id}-${d}`,
          type: 'habit',
          title: h.name,
          date: d,
          contributionNote: 'إنجاز عادة',
          icon: 'repeat'
        });
      });
  });

  // Course lesson completions with a real timestamp.
  refs.forEach((r) => {
    if (r.rel.entityType !== 'course' || !r.course) return;
    const available = new Map((r.course.videos ?? []).filter((v) => !v.unavailable).map((v) => [v.videoId, v]));
    for (const videoId of r.course.completedVideoIds ?? []) {
      const date = eventDateKey(r.course.completedAtByVideoId?.[videoId]);
      const video = available.get(videoId);
      if (!date || !video) continue;
      contributions.push({
        id: `c-course-${r.course.id}-${videoId}`,
        type: 'course',
        title: video.title,
        date,
        contributionNote: r.course.title,
        icon: 'play'
      });
    }
  });

  // Project phase / step / project completion events.
  refs.forEach((r) => {
    if (r.rel.entityType !== 'project' || !r.project || r.item.missing || r.item.archived) return;
    const project = r.project;
    if (project.completedAt) {
      contributions.push({
        id: `c-project-${project.id}-done`,
        type: 'project',
        title: project.title,
        date: eventDateKey(project.completedAt) ?? '',
        contributionNote: 'Project completed',
        icon: 'layers'
      });
    }
    (project.phases ?? []).forEach((phase) => {
      if (!phase.completedAt) return;
      contributions.push({
        id: `c-project-${project.id}-phase-${phase.id}`,
        type: 'project',
        title: phase.title,
        date: eventDateKey(phase.completedAt) ?? '',
        contributionNote: `${project.title} · phase completed`,
        icon: 'flag'
      });
    });
    (project.steps ?? []).forEach((step: ProjectStep) => {
      if (step.status !== 'done') return;
      const date = eventDateKey(step.completedAt);
      if (!date) return;
      contributions.push({
        id: `c-project-${project.id}-step-${step.id}`,
        type: 'project',
        title: step.title,
        date,
        contributionNote: `${project.title} · step completed`,
        icon: 'check'
      });
    });
  });

  // Drop events without a usable date, then sort descending.
  const dated = contributions.filter((c) => typeof c.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.date));
  dated.sort((a, b) => b.date.localeCompare(a.date));

  // 13. Dormancy / momentum (activity in past 7 days).
  const lastActivityDate = dated[0]?.date || null;
  let isDormant = false;
  if (goal.status === 'active' && overallProgressPercent < 100) {
    if (!lastActivityDate) {
      isDormant = true;
    } else {
      const daysSince = Math.floor(
        (now.getTime() - (parseDateKey(lastActivityDate) ?? new Date(lastActivityDate)).getTime()) / (1000 * 60 * 60 * 24)
      );
      if (daysSince >= 7) isDormant = true;
    }
  }

  // 14. Pacing status (unchanged).
  let pacingStatus: GoalIntelligenceSummary['pacingStatus'] = 'on_track';
  let pacingLabelAr = 'على المسار الصحيح';
  let pacingLabelEn = 'On Track';

  if (overallProgressPercent >= 100 || goal.status === 'completed') {
    pacingStatus = 'completed';
    pacingLabelAr = 'مكتمل بنجاح';
    pacingLabelEn = 'Completed';
  } else if (isDormant) {
    pacingStatus = 'dormant';
    pacingLabelAr = 'يحتاج تنشيطاً (ركود ٧ أيام)';
    pacingLabelEn = 'Needs Momentum';
  } else if (timeElapsedPercent !== null) {
    if (overallProgressPercent >= timeElapsedPercent + 5) {
      pacingStatus = 'ahead';
      pacingLabelAr = 'متقدم على الجدول الزمني';
      pacingLabelEn = 'Ahead of Schedule';
    } else if (overallProgressPercent <= timeElapsedPercent - 15) {
      pacingStatus = 'behind';
      pacingLabelAr = 'متأخر عن الخطة الزمنية';
      pacingLabelEn = 'Behind Schedule';
    } else {
      pacingStatus = 'on_track';
      pacingLabelAr = 'متوازن مع الخطة الزمنية';
      pacingLabelEn = 'Balanced Pacing';
    }
  } else {
    pacingStatus = 'on_track';
    pacingLabelAr = 'نشط وقيد التنفيذ';
    pacingLabelEn = 'Active & Moving';
  }

  const countOfType = (type: GoalEntityType): number =>
    refs.filter((r) => r.rel.entityType === type && !r.item.missing).length;
  const linkedTasksCount = countOfType('task');
  const linkedHabitsCount = countOfType('habit');
  const linkedBooksCount = countOfType('book');
  const linkedArtProjectsCount = countOfType('artProject');
  const linkedCoursesCount = countOfType('course');
  const linkedProjectsCount = countOfType('project');
  const linkedPhasesCount = countOfType('projectPhase');

  const executionSummary = {
    tasksCompleted,
    tasksTotal: activeTaskRecords.length,
    tasksPercent,
    habitsConsistencyPercent,
    totalLinkedActivitiesCount:
      linkedTasksCount + linkedHabitsCount + linkedBooksCount + linkedArtProjectsCount +
      linkedCoursesCount + linkedProjectsCount + linkedPhasesCount,
    totalRecordedSessionsCount: dated.length
  };

  return {
    goalId: goal.id,
    evaluatedKrs,
    outcomeProgressPercent: legacyOutcomeProgressPercent,
    executionProgressPercent,
    overallProgressPercent,
    progressCalculationMethod,

    progressMode,
    progressSource,
    hasProgressData,
    autoProgressPercent,
    manualProgressPercent,
    manualWeight: manualWeightUsed,
    consistencyProgressPercent: habitsConsistencyPercent,
    channels: {
      outcome: outcomeChannel,
      execution: executionChannel,
      consistency: consistencyChannel
    },
    items: refs.map((r) => r.item),
    overlapsSuppressed,

    executionSummary,
    milestonesTotal,
    milestonesCompleted,
    milestonesProgressPercent,
    timeElapsedPercent,
    daysRemaining,
    isOverdue,
    pacingStatus,
    pacingLabelAr,
    pacingLabelEn,
    lastActivityDate,
    isDormant,
    contributions: dated.slice(0, 20),
    linkedTasksCount,
    linkedHabitsCount,
    linkedBooksCount,
    linkedArtProjectsCount,
    linkedCoursesCount,
    linkedProjectsCount,
    linkedPhasesCount
  };
}
