import { defaultProfile } from '../lib/storage';
import { emptyHealthRecord } from '../lib/healthDefaults';
import { localDateKey, addDaysToKey } from '../lib/dateKey';
import { create } from 'zustand';
import {
  Task,
  Habit,
  Goal,
  KeyResult,
  GoalMilestone,
  FocusSession,
  HealthMetric,
  ExpenseRecord,
  SavingsGoal,
  JournalEntry,
  JournalDocument,
  JournalFolder,
  JournalDocumentType,
  JournalTextDirection,
  UserProfile,
  SundayRitualReview,
  PriorityLevel,
  TaskStatus,
  HistoryAuditLogEntry,
  AppNotification,
  NotificationPreferences,
  YoutubeCourse,
  Project,
  ProjectPhase,
  ProjectStep,
  ProjectNote,
  ProjectResource,
  ProjectStatus,
  ProjectStepStatus,
  ProjectActivity,
  ProjectActivityType,
  GoalContributionMode,
  GoalEntityType,
  GoalProgressMode,
  GoalRelationship,
  GoalRelationshipScope
} from '../types';
import {
  GOAL_ENTITY_META,
  addGoalRelationshipToGoal,
  appendGoalProgressEvent,
  createGoalRelationship,
  dedupeGoalRelationships,
  migrateGoalRelationships,
  migrateGoalsRelationships,
  pruneGoalRelationships,
  relationshipIdFor,
  removeGoalRelationshipFromGoal,
  syncLegacyProjections,
  updateGoalRelationshipInGoal,
  type GoalRelationshipPatch,
  type RemovedGoalEntityRef
} from '../lib/goalRelationships';
import { NuqtaStorageEngine } from '../lib/storage';
import {
  addNotification,
  dismissNotification as dismissNotificationInList,
  markAllRead as markAllReadInList,
  markRead as markReadInList,
  markUnread as markUnreadInList,
  pruneNotifications,
  shouldDeliverToBrowser,
  type NotificationDraft
} from '../lib/notificationEngine';
import { deliverBrowserNotification } from '../lib/notifications';
import { renderNotificationText } from '../lib/notificationMessages';
import { parseNaturalLanguageTask } from '../lib/nlpParser';
import { computeDailyEnergyScore } from '../lib/energyAlgorithm';
import { computeCurrentStreak } from '../lib/habitSchedule';
import { isTaskPending } from '../lib/taskStatus';
import { isWeeklyReviewDay } from '../lib/week';
import { initialNavTab, type NavTab } from '../lib/navigation';
import { hydrateCanvasAssets } from '../lib/canvas/assets';
import { hydrateJournalAssets } from '../lib/journal/assets';
import { nextIsoTimestamp } from '../lib/timestamps';
import {
  JOURNAL_CONTENT_LIMITS,
  createJournalDocument,
  dailyNoteContent,
  dailyNoteTitle,
  findDailyNote,
  folderSubtreeIds,
  journalId,
  normalizeDocName,
  refreshDocumentMeta,
  rewriteLinksForRename,
  uniqueDocumentTitle
} from '../lib/journal/model';
import {
  baseNameOf,
  classifyImportFile,
  foldersOfPath,
  readImportCandidate,
  type JournalImportCandidate
} from '../lib/journal/importer';
import {
  journalDocumentsFromLegacyEntries,
  journalDocumentsFromLegacyPages
} from '../lib/journal/migrate';
import { setFrontmatterField } from '../lib/journal/markdown';
import {
  draftFromTask,
  materializeSeries,
  newSeriesId,
  pendingOccurrenceIds,
  reconcileSeries,
  removeSeries,
  seriesDates,
  SERIES_HORIZON_DAYS
} from '../lib/taskRecurrence';
import { applyThemeClass, runLiquidThemeTransition } from '../lib/themeTransition';
import {
  addNote,
  addPhase,
  addResource,
  addStep,
  applyStatus,
  attachTaskToStep,
  deleteNote,
  deletePhase,
  deleteResource,
  deleteStep,
  detachTaskFromSteps,
  linkGoal,
  markNoteConvertedToStep,
  markNoteConvertedToTask,
  moveStep,
  projectId,
  projectStatusLabel,
  recordActivity,
  setStepStatus,
  togglePhaseCompletion,
  unlinkGoal
} from '../lib/projectModel';
import {
  generateEmptyQuranSurahs,
  mergeAyahRanges,
  calculateDistinctAyahs,
  getSurahMeta,
  QURAN_SURAHS
} from '../lib/quranData';
import confetti from 'canvas-confetti';
import { captureCourseDeletion } from '../lib/sync/changeCapture';

/**
 * Clear `linkedGoalId` from a goal's *nested* activity records (books, reading
 * sessions, artwork pieces, art projects and Quran sessions). These carry their own
 * `linkedGoalId` (copied from their parent habit at creation time), so deleting a goal
 * must sweep them too — otherwise the deleted id lingers as a dangling reference.
 */
const clearNestedGoalLinks = (habits: Habit[], goalId: string): Habit[] =>
  habits.map((h) => {
    let next = h;
    const reading = h.readingData;
    if (reading) {
      const books = reading.books.map((b) => (b.linkedGoalId === goalId ? { ...b, linkedGoalId: undefined } : b));
      const sessions = reading.sessions.map((s) =>
        s.linkedGoalId === goalId ? { ...s, linkedGoalId: undefined } : s
      );
      if (books.some((b, i) => b !== reading.books[i]) || sessions.some((s, i) => s !== reading.sessions[i])) {
        next = { ...next, readingData: { ...reading, books, sessions } };
      }
    }
    const drawing = next.drawingData;
    if (drawing) {
      const projects = (drawing.projects || []).map((p) =>
        p.linkedGoalId === goalId ? { ...p, linkedGoalId: undefined } : p
      );
      const pieces = drawing.pieces.map((p) => (p.linkedGoalId === goalId ? { ...p, linkedGoalId: undefined } : p));
      const projectsChanged = projects.some((p, i) => p !== (drawing.projects || [])[i]);
      if (projectsChanged || pieces.some((p, i) => p !== drawing.pieces[i])) {
        next = { ...next, drawingData: { ...drawing, projects, pieces } };
      }
    }
    const quran = next.quranData;
    if (quran) {
      const sessions = quran.sessions.map((s) =>
        s.linkedGoalId === goalId ? { ...s, linkedGoalId: undefined } : s
      );
      if (sessions.some((s, i) => s !== quran.sessions[i])) {
        next = { ...next, quranData: { ...quran, sessions } };
      }
    }
    const workout = next.workoutData;
    if (workout) {
      const sessions = workout.sessions.map((s) =>
        s.linkedGoalId === goalId ? { ...s, linkedGoalId: undefined } : s
      );
      if (sessions.some((s, i) => s !== workout.sessions[i])) {
        next = { ...next, workoutData: { ...workout, sessions } };
      }
    }
    return next;
  });

/**
 * Drop the given ids from a goal's explicit relation lists. `linkedBookIds` and
 * `linkedArtProjectIds` live on the goal itself, so deleting a book or project must
 * remove its id here as well, or the goal keeps a link to a record that is gone.
 */
/**
 * Everything `deleteHabit` removes. Taken *before* the delete so undo can put the
 * habit back exactly where it was, including the goal links the delete prunes.
 */
export interface HabitDeleteSnapshot {
  habit: Habit;
  /** Goals as they were before pruning, restored only where a link was dropped. */
  goals: Goal[];
}

/** Build an id → non-empty title map for prune events, dropping unknown titles. */
const titleMap = (...entries: Array<[string, string | undefined]>): Record<string, string> =>
  Object.fromEntries(
    entries.filter((entry): entry is [string, string] => Boolean(entry[1])).map(([id, title]) => [id, title])
  );

const pruneGoalRelationIds = (
  goals: Goal[],
  removed: {
    taskIds?: string[];
    habitIds?: string[];
    bookIds?: string[];
    artProjectIds?: string[];
    courseIds?: string[];
    projectIds?: string[];
    projectPhaseIds?: string[];
  },
  now: string = new Date().toISOString(),
  titles?: Partial<Record<GoalEntityType, Record<string, string>>>
): Goal[] => {
  const refs: RemovedGoalEntityRef[] = [];
  const push = (entityType: GoalEntityType, ids: string[] | undefined) => {
    for (const id of ids ?? []) {
      // Records are already gone from state by the time pruning runs, so callers hand
      // over the display title they captured first; otherwise the event falls back to id.
      const title = titles?.[entityType]?.[id];
      refs.push(title ? { entityType, entityId: id, title } : { entityType, entityId: id });
    }
  };
  push('task', removed.taskIds);
  push('habit', removed.habitIds);
  push('book', removed.bookIds);
  push('artProject', removed.artProjectIds);
  push('course', removed.courseIds);
  push('project', removed.projectIds);
  push('projectPhase', removed.projectPhaseIds);
  if (refs.length === 0) return goals;
  return pruneGoalRelationships(goals, refs, now);
};

/** Append a progress event to every goal linked to one source record. Returns the same array when nothing is linked. */
const appendGoalEventForSource = (
  goals: Goal[],
  ref: { entityType: GoalEntityType; entityId: string; title: string },
  event: { type: import('../types').GoalProgressEventType; summaryEn: string; summaryAr: string },
  now: string
): Goal[] => {
  let changed = false;
  const next = goals.map((goal) => {
    const linked = (goal.relationships ?? []).some(
      (r) => r.entityType === ref.entityType && r.entityId === ref.entityId
    );
    if (!linked) return goal;
    changed = true;
    return appendGoalProgressEvent(
      goal,
      {
        type: event.type,
        entityType: ref.entityType,
        entityId: ref.entityId,
        entityTitle: ref.title,
        summaryEn: event.summaryEn,
        summaryAr: event.summaryAr
      },
      now
    );
  });
  return changed ? next : goals;
};

const LEGACY_COURSE_PROGRESS_KEY = 'nuqta.ui.courseProgress';

const readLegacyCourseProgress = (): Record<string, string[]> => {
  try {
    const raw = localStorage.getItem(LEGACY_COURSE_PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string[]> = {};
    for (const [courseId, ids] of Object.entries(parsed)) {
      if (Array.isArray(ids)) out[courseId] = ids.filter((id): id is string => typeof id === 'string');
    }
    return out;
  } catch {
    return {};
  }
};

const writeLegacyCourseProgress = (progress: Record<string, string[]>): void => {
  try {
    localStorage.setItem(LEGACY_COURSE_PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    /* the canonical course record still holds completion */
  }
};

/** Copy pre-relationship localStorage lesson completion onto saved courses, once. */
const mergeLegacyCourseProgress = (courses: YoutubeCourse[]): { courses: YoutubeCourse[]; changed: boolean } => {
  const legacy = readLegacyCourseProgress();
  let changed = false;
  const next = courses.map((course) => {
    const ids = legacy[course.id];
    if (!ids || ids.length === 0) return course;
    const existing = new Set(course.completedVideoIds ?? []);
    const merged = Array.from(new Set([...existing, ...ids]));
    if (Array.isArray(course.completedVideoIds) && merged.length === existing.size) return course;
    changed = true;
    return { ...course, completedVideoIds: merged };
  });
  return { courses: next, changed };
};

const findGoalSourceTitle = (
  state: { tasks: Task[]; habits: Habit[]; projects: Project[]; courses: YoutubeCourse[] },
  entityType: GoalEntityType,
  entityId: string
): string => {
  switch (entityType) {
    case 'task':
      return state.tasks.find((t) => t.id === entityId)?.title ?? entityId;
    case 'habit':
      return state.habits.find((h) => h.id === entityId)?.name ?? entityId;
    case 'project':
      return state.projects.find((p) => p.id === entityId)?.title ?? entityId;
    case 'projectPhase': {
      for (const project of state.projects) {
        const phase = project.phases.find((ph) => ph.id === entityId);
        if (phase) return `${phase.title} · ${project.title}`;
      }
      return entityId;
    }
    case 'course':
      return state.courses.find((c) => c.id === entityId)?.title ?? entityId;
    case 'book': {
      for (const habit of state.habits) {
        const book = habit.readingData?.books.find((b) => b.id === entityId);
        if (book) return book.title;
      }
      return entityId;
    }
    case 'artProject': {
      for (const habit of state.habits) {
        const project = habit.drawingData?.projects?.find((p) => p.id === entityId);
        if (project) return project.title;
      }
      return entityId;
    }
    default:
      return entityId;
  }
};

type GoalSourceCollections = {
  tasks: Task[];
  habits: Habit[];
  projects: Project[];
  courses: YoutubeCourse[];
};

/** Does the source record a goal is being linked to actually exist right now? */
const goalSourceExists = (
  state: GoalSourceCollections,
  entityType: GoalEntityType,
  entityId: string
): boolean => {
  switch (entityType) {
    case 'task':
      return state.tasks.some((t) => t.id === entityId);
    case 'habit':
      return state.habits.some((h) => h.id === entityId);
    case 'project':
      return state.projects.some((p) => p.id === entityId);
    case 'projectPhase':
      return state.projects.some((p) => p.phases.some((ph) => ph.id === entityId));
    case 'course':
      return state.courses.some((c) => c.id === entityId);
    case 'book':
      return state.habits.some((h) => (h.readingData?.books ?? []).some((b) => b.id === entityId));
    case 'artProject':
      return state.habits.some((h) => (h.drawingData?.projects ?? []).some((p) => p.id === entityId));
    default:
      return false;
  }
};

const clampProgressPercent = (value: number): number =>
  Math.round(Math.min(100, Math.max(0, value)) * 10) / 10;

const clampRatio = (value: number): number => Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;

const LEGACY_GOAL_LINK_FIELDS: ReadonlyArray<
  [keyof Pick<Goal, 'linkedTaskIds' | 'linkedHabitIds' | 'linkedBookIds' | 'linkedArtProjectIds'>, GoalEntityType]
> = [
  ['linkedTaskIds', 'task'],
  ['linkedHabitIds', 'habit'],
  ['linkedBookIds', 'book'],
  ['linkedArtProjectIds', 'artProject']
];

/**
 * When a caller edits a legacy `linked*Ids` array (goal form, older integration) or
 * supplies `relationships` through `updateGoal`, keep the canonical relationship list
 * in step so `relationships` never silently contradicts the edit.
 */
const reconcileGoalLinkUpdates = (
  goal: Goal,
  updates: Partial<Goal>,
  now: string
): { goal: Goal; linksChanged: boolean } => {
  const present = (field: keyof Goal) => Object.prototype.hasOwnProperty.call(updates, field);
  const linkFields = LEGACY_GOAL_LINK_FIELDS.filter(([field]) => present(field));
  const relProvided = present('relationships');
  if (linkFields.length === 0 && !relProvided) return { goal, linksChanged: false };

  const ensured = Array.isArray(goal.relationships) ? goal : migrateGoalRelationships(goal, { now });
  let rels = ensured.relationships ?? [];
  let changed = false;

  for (const [field, entityType] of linkFields) {
    const ids = Array.isArray(updates[field]) ? (updates[field] as string[]) : [];
    const desired = new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0));
    const kept = rels.filter((r) => r.entityType !== entityType || desired.has(r.entityId));
    const have = new Set(kept.filter((r) => r.entityType === entityType).map((r) => r.entityId));
    const added: GoalRelationship[] = [];
    for (const entityId of desired) {
      if (have.has(entityId)) continue;
      added.push({
        id: relationshipIdFor(goal.id, entityType, entityId),
        goalId: goal.id,
        entityType,
        entityId,
        weight: 1,
        contributionMode: 'weighted',
        included: true,
        includePriorProgress: true,
        createdAt: now,
        updatedAt: now
      });
      have.add(entityId);
    }
    if (kept.length !== rels.length || added.length > 0) {
      rels = [...kept, ...added];
      changed = true;
    }
  }

  if (relProvided) {
    rels = dedupeGoalRelationships(goal.id, goal.relationships ?? [], now);
    changed = true;
  }
  if (!changed) return { goal: ensured, linksChanged: false };
  return { goal: syncLegacyProjections({ ...ensured, relationships: rels }), linksChanged: true };
};

/**
 * Project canonical relationships back onto the single-valued legacy fields of source
 * records (`task.linkedGoalId`, `project.goalIds`, `course.linkedGoalId`, nested studio
 * links). A seed is only ever rewritten when the canonical relationship set changed.
 */
const syncSourceLegacyProjections = (
  goals: Goal[],
  state: GoalSourceCollections,
  apply: (next: Partial<GoalSourceCollections>) => void
): void => {
  const linked = new Map<string, string[]>();
  const register = (type: GoalEntityType, id: string, goalId: string) => {
    const key = `${type}:${id}`;
    const list = linked.get(key);
    if (!list) linked.set(key, [goalId]);
    else if (!list.includes(goalId)) list.push(goalId);
  };
  for (const goal of goals) {
    if (Array.isArray(goal.relationships)) {
      for (const rel of goal.relationships) register(rel.entityType, rel.entityId, goal.id);
    } else {
      for (const id of goal.linkedTaskIds ?? []) register('task', id, goal.id);
      for (const id of goal.linkedHabitIds ?? []) register('habit', id, goal.id);
      for (const id of goal.linkedBookIds ?? []) register('book', id, goal.id);
      for (const id of goal.linkedArtProjectIds ?? []) register('artProject', id, goal.id);
      for (const project of state.projects) {
        if ((project.goalIds ?? []).includes(goal.id)) register('project', project.id, goal.id);
      }
      for (const course of state.courses) {
        if (course.linkedGoalId === goal.id) register('course', course.id, goal.id);
      }
    }
  }
  const linkedIds = (type: GoalEntityType, id: string): string[] => linked.get(`${type}:${id}`) ?? [];
  const firstFor = (type: GoalEntityType, id: string, current?: string): string | undefined => {
    const list = linkedIds(type, id);
    if (current && list.includes(current)) return current;
    return list[0];
  };

  const next: Partial<GoalSourceCollections> = {};

  let tasksChanged = false;
  const tasks = state.tasks.map((t) => {
    const nextGoalId = firstFor('task', t.id, t.linkedGoalId);
    if (nextGoalId === t.linkedGoalId) return t;
    tasksChanged = true;
    return { ...t, linkedGoalId: nextGoalId };
  });
  if (tasksChanged) {
    NuqtaStorageEngine.saveTasks(tasks);
    next.tasks = tasks;
  }

  let habitsChanged = false;
  const habits = state.habits.map((h) => {
    const nextGoalId = firstFor('habit', h.id, h.linkedGoalId);
    let nextHabit = nextGoalId === h.linkedGoalId ? h : { ...h, linkedGoalId: nextGoalId };
    const reading = h.readingData;
    if (reading) {
      let booksChanged = false;
      const books = reading.books.map((b) => {
        const linkedGoalId = firstFor('book', b.id, b.linkedGoalId);
        if (linkedGoalId === b.linkedGoalId) return b;
        booksChanged = true;
        return { ...b, linkedGoalId };
      });
      if (booksChanged) nextHabit = { ...nextHabit, readingData: { ...reading, books } };
    }
    const drawing = h.drawingData;
    if (drawing?.projects) {
      let projectsChanged = false;
      const projects = drawing.projects.map((p) => {
        const linkedGoalId = firstFor('artProject', p.id, p.linkedGoalId);
        if (linkedGoalId === p.linkedGoalId) return p;
        projectsChanged = true;
        return { ...p, linkedGoalId };
      });
      if (projectsChanged) nextHabit = { ...nextHabit, drawingData: { ...drawing, projects } };
    }
    if (nextHabit !== h) habitsChanged = true;
    return nextHabit;
  });
  if (habitsChanged) {
    NuqtaStorageEngine.saveHabits(habits);
    next.habits = habits;
  }

  let projectsChanged = false;
  const projects = state.projects.map((p) => {
    const goalIds = linkedIds('project', p.id);
    const current = p.goalIds ?? [];
    if (goalIds.length === current.length && goalIds.every((id, i) => current[i] === id)) return p;
    projectsChanged = true;
    return { ...p, goalIds: [...goalIds] };
  });
  if (projectsChanged) {
    NuqtaStorageEngine.saveProjects(projects);
    next.projects = projects;
  }

  let coursesChanged = false;
  const courses = state.courses.map((c) => {
    const linkedGoalId = firstFor('course', c.id, c.linkedGoalId);
    if (linkedGoalId === c.linkedGoalId) return c;
    coursesChanged = true;
    return { ...c, linkedGoalId };
  });
  if (coursesChanged) {
    NuqtaStorageEngine.saveCourses(courses);
    next.courses = courses;
  }

  if (Object.keys(next).length > 0) apply(next);
};

const relationshipLabel = (entityType: GoalEntityType, entityId: string, title: string, isAr: boolean): string => {
  const meta = GOAL_ENTITY_META[entityType];
  if (isAr) return `${meta.singularAr}: ${title || entityId}`;
  return `${meta.singularEn}: ${title || entityId}`;
};

/**
 * A legacy edit to `task.linkedGoalId` / `habit.linkedGoalId` moves that single link from
 * the old goal to the new one. Canonical relationships stay in step on both goals.
 */
const moveLegacyPrimaryGoalLink = (
  goals: Goal[],
  entityType: 'task' | 'habit',
  entityId: string,
  title: string,
  oldGoalId: string | undefined,
  newGoalId: string | undefined,
  now: string
): Goal[] => {
  const meta = GOAL_ENTITY_META[entityType];
  return goals.map((g) => {
    if (oldGoalId && g.id === oldGoalId) {
      const rel = (g.relationships ?? []).find((r) => r.entityType === entityType && r.entityId === entityId);
      const legacyHad = ((entityType === 'task' ? g.linkedTaskIds : g.linkedHabitIds) ?? []).includes(entityId);
      if (!rel && !legacyHad) return g;
      const removed = removeGoalRelationshipFromGoal(
        g,
        rel?.id ?? relationshipIdFor(g.id, entityType, entityId),
        now
      );
      let next = removed.changed ? removed.goal : g;
      if (!removed.changed && legacyHad) {
        next =
          entityType === 'task'
            ? { ...g, linkedTaskIds: (g.linkedTaskIds ?? []).filter((id) => id !== entityId), updatedAt: now }
            : { ...g, linkedHabitIds: (g.linkedHabitIds ?? []).filter((id) => id !== entityId), updatedAt: now };
      }
      return appendGoalProgressEvent(
        next,
        {
          type: 'relationship_removed',
          entityType,
          entityId,
          entityTitle: title,
          summaryEn: `Unlinked ${meta.singularEn.toLowerCase()}: ${title || entityId}`,
          summaryAr: `أُزيل ربط ${meta.singularAr}: ${title || entityId}`
        },
        now
      );
    }
    if (newGoalId && g.id === newGoalId) {
      const added = addGoalRelationshipToGoal(g, { entityType, entityId }, now);
      let next = added.goal;
      if (added.added) {
        next = appendGoalProgressEvent(
          next,
          {
            type: 'relationship_added',
            entityType,
            entityId,
            entityTitle: title,
            summaryEn: `Linked ${meta.singularEn.toLowerCase()}: ${title || entityId} (weight 1, counts prior progress)`,
            summaryAr: `رُبط ${meta.singularAr}: ${title || entityId} (الوزن 1، يشمل التقدم السابق)`
          },
          now
        );
      }
      return { ...next, updatedAt: now };
    }
    return g;
  });
};

/**
 * Fields an edit copies across every occurrence of a series. Scheduling identity
 * (`scheduledDate`), status and lifecycle timestamps are deliberately excluded: each
 * occurrence keeps its own day and its own completion state.
 */
const seriesFieldsFrom = (updates: Partial<Task>): Partial<Task> => {
  const {
    scheduledDate: _d,
    status: _st,
    completedAt: _ca,
    cancelledAt: _xa,
    recurrence: _r,
    seriesId: _s,
    occurrenceIndex: _o,
    id: _id,
    createdAt: _cr,
    updatedAt: _ua,
    ...fields
  } = updates;
  return fields;
};

/**
 * Recompute a Quran studio's denormalised totals from its surah states and its
 * session log, so deleting a session (or surah progress) can never leave a
 * stale aggregate behind.
 */
const recomputeQuranTotals = (
  quran: import('../types').QuranHabitData
): import('../types').QuranHabitData => ({
  ...quran,
  totalAyahsMemorized: quran.surahs.reduce((sum, s) => sum + (s.memorizedAyahsCount || 0), 0),
  totalSurahsCompleted: quran.surahs.filter((s) => s.status === 'completed').length,
  totalMemorizationMinutes: quran.sessions.reduce(
    (sum, s) => sum + (s.type === 'new_memorization' ? s.durationMinutes || 0 : 0),
    0
  ),
  totalRevisionMinutes: quran.sessions.reduce(
    (sum, s) => sum + (s.type !== 'new_memorization' ? s.durationMinutes || 0 : 0),
    0
  )
});

export interface JournalImportSummary {
  imported: Array<{ docId: string; title: string; sourceName: string; renamed: boolean }>;
  skipped: Array<{ name: string; reason: 'unsupported' | 'empty' | 'too_large' | 'unreadable' | 'duplicate' | 'limit' }>;
  foldersCreated: number;
  cancelled: boolean;
  persisted: boolean;
}

interface NuqtaStoreState {
  // Data
  tasks: Task[];
  habits: Habit[];
  goals: Goal[];
  projects: Project[];
  focusSessions: FocusSession[];
  healthMetrics: Record<string, HealthMetric>;
  expenses: ExpenseRecord[];
  savingsGoals: SavingsGoal[];
  journalEntries: JournalEntry[];
  profile: UserProfile;
  sundayReviews: SundayRitualReview[];
  historyAuditLogs: HistoryAuditLogEntry[];

  // Notifications (local-only; never synchronized)
  notifications: AppNotification[];
  notificationPreferences: NotificationPreferences;

  // Imported YouTube course snapshots (synchronized; lesson completion is local-only)
  courses: YoutubeCourse[];

  // Computed & UI State
  energyScore: number;
  isRescueModeOpen: boolean;
  isQuickCaptureOpen: boolean;
  isSundayRitualOpen: boolean;
  activeNavTab: NavTab;
  searchQuery: string;
  selectedTagFilter: string | null;

  // Actions
  initializeStore: () => void;
  setActiveNavTab: (tab: NuqtaStoreState['activeNavTab']) => void;
  setSearchQuery: (query: string) => void;
  setSelectedTagFilter: (tag: string | null) => void;

  // YouTube Courses (import + refresh; a local cache of YouTube's own data)
  /** Add a course, or refresh the one already imported for this playlist. */
  upsertCourse: (course: YoutubeCourse) => void;
  removeCourse: (id: string) => void;
  /** Canonical lesson completion toggle. Persists on the course and logs goal events. */
  toggleCourseLesson: (courseId: string, videoId: string, completed?: boolean) => void;
  /** Is this playlist already in the library? */
  hasCourseForPlaylist: (playlistId: string) => boolean;

  // Transient cross-screen focus request — UI only, never persisted
  focusRequest: { domain: string; entityId: string; nonce: number } | null;
  requestFocus: (domain: string, entityId: string) => void;
  consumeFocus: () => void;

  // Task Actions
  addTaskFromNLP: (rawText: string) => Task;
  createTask: (draft: Partial<Task>) => void;
  updateTask: (id: string, updates: Partial<Task>) => void;
  /**
   * Apply an edit to every still-open occurrence of a recurring series.
   * `anchorId` is the occurrence the user edited: its date is the series anchor, so a
   * changed recurrence rule is re-materialised from that day forward.
   */
  updateTaskSeries: (seriesId: string, anchorId: string, updates: Partial<Task>) => void;
  toggleTaskStatus: (id: string) => void;
  toggleTopThree: (id: string) => { success: boolean; message?: string };
  deleteTask: (id: string) => void;
  /** Delete every occurrence of a recurring series. */
  deleteTaskSeries: (seriesId: string) => void;
  /** Skip one occurrence without completing it (leaves the rest of the series). */
  skipTaskOccurrence: (id: string) => void;
  /** Materialise recurring-task occurrences up to the rolling horizon. */
  topUpRecurringTasks: () => void;
  toggleSubtask: (taskId: string, subtaskId: string) => void;
  addSubtask: (taskId: string, title: string) => void;
  smartBatchReschedule: (tasksToReschedule: { taskId: string; date: string }[]) => void;

  // Habit Actions
  toggleHabitToday: (id: string) => void;
  useStreakFreeze: (id: string) => boolean;
  createHabit: (habit: Partial<Habit>) => void;
  updateHabit: (id: string, updates: Partial<Habit>) => void;
  deleteHabit: (id: string) => void;
  /**
   * Put a deleted habit back, with the goal links `deleteHabit` pruned.
   * Returns the number of goals whose links were restored, so the caller can
   * say what actually came back instead of claiming a bare undo.
   */
  undoDeleteHabit: (snapshot: HabitDeleteSnapshot) => number;

  // Dedicated Habit App Actions (Reading, Workout, Drawing, Quran)
  logReadingSession: (habitId: string, session: Omit<import('../types').ReadingSessionLog, 'id' | 'date'>) => void;
  addOrUpdateBook: (habitId: string, book: import('../types').BookItem) => void;
  deleteBook: (habitId: string, bookId: string) => void;
  setActiveBook: (habitId: string, bookId: string) => void;
  addBookQuote: (habitId: string, quote: Omit<import('../types').BookQuote, 'id' | 'date'>) => void;
  deleteBookQuote: (habitId: string, quoteId: string) => void;
  updateReadingTargets: (habitId: string, targets: { dailyTargetPages?: number; weeklyTargetPages?: number; annualTargetBooks?: number }) => void;

  logWorkoutSession: (habitId: string, session: Omit<import('../types').WorkoutSessionLog, 'id' | 'date'>) => void;
  addOrUpdateWorkoutRoutine: (habitId: string, routine: import('../types').WorkoutRoutine) => void;
  deleteWorkoutRoutine: (habitId: string, routineId: string) => void;
  updateFitnessTargets: (habitId: string, targets: { weeklyTargetSessions?: number; monthlyTargetReps?: number }) => void;
  /** Move a program through its lifecycle (draft → active → paused → completed → archived). */
  setWorkoutRoutineStatus: (habitId: string, routineId: string, status: import('../types').WorkoutProgramStatus) => void;
  /** Mark a program day complete (or not) — drives the workspace progress bar. */
  setProgramDayCompleted: (habitId: string, routineId: string, dayId: string, completed: boolean) => void;
  /** Add or update a user-authored exercise in the custom library. */
  addOrUpdateCustomExercise: (habitId: string, exercise: import('../types').PrebuiltExercise) => void;
  deleteCustomExercise: (habitId: string, exerciseId: string) => void;

  logDrawingSession: (habitId: string, piece: Omit<import('../types').ArtworkPiece, 'id' | 'completedDate'>) => void;
  deleteArtworkPiece: (habitId: string, pieceId: string) => void;
  addOrUpdateArtProject: (habitId: string, project: import('../types').ArtProject) => void;
  deleteArtProject: (habitId: string, projectId: string) => void;
  updateDrawingTargets: (habitId: string, targets: { weeklyTargetHours?: number }) => void;

  logWalkingSession: (habitId: string, session: Omit<import('../types').WalkingSessionLog, 'id' | 'date'>) => void;
  deleteWalkingSession: (habitId: string, sessionId: string) => void;
  updateWalkingTargets: (habitId: string, targets: { weeklyTargetMinutes?: number }) => void;

  logQuranSession: (habitId: string, session: Omit<import('../types').QuranSessionLog, 'id' | 'date'>) => void;
  updateSurahStatus: (habitId: string, surahNumber: number, status: import('../types').QuranSurahStatus, masteryRating?: 1 | 2 | 3 | 4 | 5) => void;
  updateQuranRevisionSchedule: (habitId: string, schedule: Partial<import('../types').QuranRevisionSchedule>) => void;
  deleteQuranSession: (habitId: string, sessionId: string) => void;

  // Goal Actions
  createGoal: (goal: Partial<Goal>) => void;
  updateGoal: (id: string, updates: Partial<Goal>) => void;
  updateKeyResult: (goalId: string, krId: string, val: number) => void;
  addKeyResult: (goalId: string, kr: Omit<KeyResult, 'id'>) => void;
  deleteKeyResult: (goalId: string, krId: string) => void;
  addGoalMilestone: (goalId: string, milestone: Omit<GoalMilestone, 'id'>) => void;
  toggleGoalMilestone: (goalId: string, milestoneId: string) => void;
  deleteGoalMilestone: (goalId: string, milestoneId: string) => void;
  linkActivityToGoal: (goalId: string, type: 'task' | 'habit' | 'book' | 'artProject', activityId: string) => void;
  unlinkActivityFromGoal: (goalId: string, type: 'task' | 'habit' | 'book' | 'artProject', activityId: string) => void;
  /**
   * Canonical multi-goal linking. Adds one relationship to the goal without removing
   * the same record from any other goal. Returns `alreadyLinked` for an idempotent repeat.
   */
  addGoalRelationship: (
    goalId: string,
    draft: {
      entityType: GoalEntityType;
      entityId: string;
      weight?: number;
      contributionMode?: GoalContributionMode;
      included?: boolean;
      includePriorProgress?: boolean;
      scope?: GoalRelationshipScope;
    }
  ) => { ok: boolean; relationshipId?: string; alreadyLinked?: boolean; error?: string };
  updateGoalRelationship: (goalId: string, relationshipId: string, patch: GoalRelationshipPatch) => { ok: boolean; error?: string };
  removeGoalRelationship: (goalId: string, relationshipId: string) => { ok: boolean; error?: string };
  setGoalProgressMode: (goalId: string, mode: GoalProgressMode, manualPercent?: number | null, manualWeight?: number) => void;
  setGoalManualProgress: (goalId: string, percent: number | null) => void;
  setGoalManualWeight: (goalId: string, weight: number) => void;
  deleteGoal: (id: string) => void;

  // Project Actions
  createProject: (draft: Partial<Project>) => Project;
  updateProject: (id: string, updates: Partial<Project>) => void;
  /** Move a project through its lifecycle. Completing stamps `completedAt`. */
  setProjectStatus: (id: string, status: ProjectStatus) => void;
  /** Delete a project. Tasks that executed it are detached, never deleted. */
  deleteProject: (id: string) => void;
  /** Set an explicit progress override, or clear it with null to go back to derived. */
  setProjectManualProgress: (id: string, ratio: number | null) => void;

  addProjectPhase: (projectId: string, phase: { title: string; description?: string; startDate?: string; targetDate?: string }) => void;
  updateProjectPhase: (projectId: string, phaseId: string, updates: Partial<ProjectPhase>) => void;
  deleteProjectPhase: (projectId: string, phaseId: string) => void;
  /** Completing a phase stamps `completedAt`; reopening clears it. */
  toggleProjectPhaseCompletion: (projectId: string, phaseId: string) => void;

  addProjectStep: (projectId: string, step: { title: string; description?: string; phaseId?: string }) => void;
  updateProjectStep: (projectId: string, stepId: string, updates: Partial<ProjectStep>) => void;
  deleteProjectStep: (projectId: string, stepId: string) => void;
  setProjectStepStatus: (projectId: string, stepId: string, status: ProjectStepStatus) => void;
  /** Reorder a step within the project plan by moving it one place up or down. */
  moveProjectStep: (projectId: string, stepId: string, direction: 'up' | 'down') => void;

  addProjectNote: (projectId: string, note: Partial<ProjectNote> & { body: string }) => void;
  updateProjectNote: (projectId: string, noteId: string, updates: Partial<ProjectNote>) => void;
  deleteProjectNote: (projectId: string, noteId: string) => void;
  /** Turn an idea into a planned step. The note is kept as the trace of the decision. */
  convertProjectNoteToStep: (projectId: string, noteId: string) => void;
  /** Turn an idea into a task in the Tasks module, linked back to this project. */
  convertProjectNoteToTask: (projectId: string, noteId: string) => void;

  addProjectResource: (projectId: string, resource: Omit<ProjectResource, 'id' | 'createdAt'>) => void;
  deleteProjectResource: (projectId: string, resourceId: string) => void;

  /** Link a goal to a project. The project owns the link. */
  linkProjectToGoal: (projectId: string, goalId: string) => void;
  unlinkProjectFromGoal: (projectId: string, goalId: string) => void;

  /** Attach an existing task to a project, optionally naming the step it executes. */
  linkTaskToProject: (taskId: string, projectId: string, stepId?: string) => void;
  unlinkTaskFromProject: (taskId: string) => void;

  // Focus Actions
  logFocusSession: (session: Omit<FocusSession, 'id' | 'completedAt'>) => string;
  updateFocusSession: (id: string, updates: Partial<Pick<FocusSession, 'distractionLevel' | 'focusQuality' | 'distractionSources' | 'postMood' | 'productivityScore'>>) => void;

  // Health Actions
  updateTodayHealth: (updates: Partial<HealthMetric>) => void;
  addHydration: (amountMl: number) => void;

  // Finance Actions
  addExpense: (expense: Omit<ExpenseRecord, 'id'>) => void;
  deleteExpense: (id: string) => void;
  updateSavingsGoal: (id: string, amountToAdd: number) => void;
  addSavingsGoal: (goal: Omit<SavingsGoal, 'id'>) => void;

  // Journal Actions (legacy daily records used by Insights / Timeline / Archive)
  saveJournalEntry: (entry: Omit<JournalEntry, 'id' | 'createdAt'>) => void;

  // Writing studio (Markdown-first documents & folders, local-only)
  journalDocuments: JournalDocument[];
  journalFolders: JournalFolder[];
  createJournalDocument: (input?: {
    title?: string;
    content?: string;
    contentType?: JournalDocumentType;
    sourceFormat?: JournalDocument['sourceFormat'];
    folderId?: string | null;
    dailyDate?: string;
    id?: string;
  }) => JournalDocument;
  saveJournalDocumentContent: (
    id: string,
    content: string,
    options?: { expectedUpdatedAt?: string }
  ) => { ok: boolean; conflict?: boolean; updatedAt?: string; title?: string; error?: 'not_found' | 'write_failed' };
  renameJournalDocument: (id: string, title: string) => boolean;
  updateJournalDocumentMeta: (
    id: string,
    patch: Partial<
      Pick<
        JournalDocument,
        'favorite' | 'pinned' | 'direction' | 'archivedAt' | 'contentType' | 'externalFileMetadata' | 'importMetadata' | 'sourceFormat'
      >
    > & {
      direction?: JournalTextDirection;
    }
  ) => boolean;
  /** Create linked external-vault documents in one persisted batch. */
  registerExternalJournalDocuments: (
    vaultName: string,
    entries: Array<{
      relativePath: string;
      title: string;
      content: string;
      contentType: JournalDocumentType;
      externalFileMetadata: NonNullable<JournalDocument['externalFileMetadata']>;
    }>
  ) => {
    created: Array<{ docId: string; relativePath: string }>;
    skipped: Array<{ relativePath: string; reason: 'duplicate' | 'limit' }>;
    foldersCreated: number;
    persisted: boolean;
  };
  moveJournalDocument: (id: string, folderId: string | null) => boolean;
  reorderJournalDocuments: (orderedIds: string[]) => boolean;
  trashJournalDocument: (id: string) => boolean;
  restoreJournalDocument: (id: string) => boolean;
  purgeJournalDocument: (id: string) => boolean;
  emptyJournalTrash: () => boolean;
  setJournalDocumentFrontmatter: (id: string, key: string, value: unknown) => boolean;
  saveDailyNote: (dateKey: string, template?: string) => JournalDocument;
  createJournalFolder: (name: string, parentId?: string | null) => JournalFolder | null;
  renameJournalFolder: (id: string, name: string) => boolean;
  moveJournalFolder: (id: string, parentId: string | null) => boolean;
  deleteJournalFolder: (id: string) => boolean;
  reorderJournalFolders: (orderedIds: string[]) => boolean;
  importJournalFiles: (
    candidates: JournalImportCandidate[],
    options?: {
      folderId?: string | null;
      conflictPolicy?: 'copy' | 'skip';
      signal?: AbortSignal;
      onProgress?: (done: number, total: number) => void;
    }
  ) => Promise<JournalImportSummary>;
  reloadJournalFromStorage: () => void;

  // Sunday Ritual & Rescue Mode
  setRescueModeOpen: (open: boolean) => void;
  setQuickCaptureOpen: (open: boolean) => void;
  setSundayRitualOpen: (open: boolean) => void;
  executeRescueMode: (chosenAnchorTaskId: string, deferOthersToTomorrow: boolean) => void;
  completeSundayRitual: (review: Omit<SundayRitualReview, 'id' | 'completedAt'>) => void;

  // Profile & Gamification
  addXP: (amount: number) => void;
  setLanguage: (lang: 'en' | 'ar') => void;
  setTheme: (theme: UserProfile['theme']) => void;
  updateProfileAccentColor: (accentColor?: string) => void;
  updateProfileName: (name: string) => void;
  updateProfileAvatar: (avatarDataUrl?: string) => void;

  // Universal Archive & Life History Actions
  archiveTask: (id: string) => void;
  restoreTask: (id: string) => void;
  archiveHabit: (id: string) => void;
  restoreHabit: (id: string) => void;
  archiveBook: (habitId: string, bookId: string) => void;
  restoreBook: (habitId: string, bookId: string) => void;
  archiveWorkoutRoutine: (habitId: string, routineId: string) => void;
  restoreWorkoutRoutine: (habitId: string, routineId: string) => void;
  archiveArtProject: (habitId: string, projectId: string) => void;
  restoreArtProject: (habitId: string, projectId: string) => void;
  archiveGoal: (id: string) => void;
  restoreGoal: (id: string) => void;
  logHistoryAudit: (entry: Omit<HistoryAuditLogEntry, 'id' | 'timestamp'>) => void;

  // Notification Actions (local-only)
  /** Raise a notification. Returns true when a new row was created (false = duplicate). */
  notify: (draft: NotificationDraft) => boolean;
  markNotificationRead: (id: string) => void;
  markNotificationUnread: (id: string) => void;
  markAllNotificationsRead: () => void;
  dismissNotification: (id: string) => void;
  clearReadNotifications: () => void;
  setNotificationPreferences: (prefs: NotificationPreferences) => void;
  /** Prune expired rows. Called on load and on a slow timer. */
  pruneNotificationInbox: () => void;
}

export const useNuqtaStore = create<NuqtaStoreState>((set, get) => ({
  tasks: [],
  habits: [],
  goals: [],
  projects: [],
  focusSessions: [],
  healthMetrics: {},
  expenses: [],
  savingsGoals: [],
  journalEntries: [],
  journalDocuments: [],
  journalFolders: [],
  historyAuditLogs: [],
  profile: defaultProfile(),
  sundayReviews: [],

  notifications: [],
  notificationPreferences: NuqtaStorageEngine.getNotificationPreferences(),
  courses: NuqtaStorageEngine.getCourses(),

  energyScore: 50,
  isRescueModeOpen: false,
  isQuickCaptureOpen: false,
  isSundayRitualOpen: false,
  // Resolved before first paint so a reload lands where the person was, not on
  // the dashboard. See src/lib/navigation.ts for the startup policy.
  activeNavTab: initialNavTab(),
  focusRequest: null,
  searchQuery: '',
  selectedTagFilter: null,

  initializeStore: () => {
    // Canvas images live in IndexedDB; warm the in-memory cache at boot so the
    // Canvas view and a backup export both see them without waiting.
    void hydrateCanvasAssets();
    void hydrateJournalAssets();
    const tasks = NuqtaStorageEngine.getTasks();
    const habits = NuqtaStorageEngine.getHabits();
    let goals = NuqtaStorageEngine.getGoals();
    const projects = NuqtaStorageEngine.getProjects();
    const focusSessions = NuqtaStorageEngine.getFocusSessions();
    const healthMetrics = NuqtaStorageEngine.getHealthMetrics();
    const expenses = NuqtaStorageEngine.getExpenses();
    const savingsGoals = NuqtaStorageEngine.getSavingsGoals();
    const journalEntries = NuqtaStorageEngine.getJournalEntries();
    // Journal & Writing studio: load documents/folders and migrate legacy surfaces once.
    let journalDocuments = NuqtaStorageEngine.getJournalDocuments();
    const journalFolders = NuqtaStorageEngine.getJournalFolders();
    const journalMigrations = NuqtaStorageEngine.getJournalMigrations();
    let journalChanged = false;
    if (!journalMigrations.legacyPagesMigrated) {
      const pages = NuqtaStorageEngine.getLegacyNotionJournalPages();
      if (pages.length > 0) {
        const converted = journalDocumentsFromLegacyPages(pages, journalDocuments, new Date().toISOString());
        if (converted.length > 0) {
          journalDocuments = [...journalDocuments, ...converted];
          journalChanged = true;
        }
      }
      journalMigrations.legacyPagesMigrated = true;
      NuqtaStorageEngine.saveJournalMigrations(journalMigrations);
    }
    if (!journalMigrations.legacyEntriesMigrated) {
      if (journalEntries.length > 0) {
        const converted = journalDocumentsFromLegacyEntries(journalEntries, journalDocuments, new Date().toISOString());
        if (converted.length > 0) {
          journalDocuments = [...journalDocuments, ...converted];
          journalChanged = true;
        }
      }
      journalMigrations.legacyEntriesMigrated = true;
      NuqtaStorageEngine.saveJournalMigrations(journalMigrations);
    }
    if (journalChanged) NuqtaStorageEngine.saveJournalDocuments(journalDocuments);
    const profile = NuqtaStorageEngine.getProfile();
    const sundayReviews = NuqtaStorageEngine.getSundayReviews();
    const historyAuditLogs = NuqtaStorageEngine.getHistoryAuditLogs();
    const notificationPreferences = NuqtaStorageEngine.getNotificationPreferences();
    // Lesson completion used to live only in localStorage. Fold it onto the course
    // record once at load; from then on the record is authoritative.
    const mergedCourses = mergeLegacyCourseProgress(NuqtaStorageEngine.getCourses());
    const courses = mergedCourses.courses;
    if (mergedCourses.changed) NuqtaStorageEngine.saveCourses(courses);

    // Seed canonical goal relationships from legacy arrays and reverse links exactly once.
    const migrated = migrateGoalsRelationships(goals, { projects, courses, tasks, habits });
    if (migrated.changed) {
      goals = migrated.goals;
      NuqtaStorageEngine.saveGoals(goals);
    } else {
      goals = migrated.goals;
    }
    // Expired rows are dropped at load: a notification that outlived its usefulness should
    // not reappear just because the app was reopened.
    const notifications = pruneNotifications(NuqtaStorageEngine.getNotifications());

    const todayStr = localDateKey();
    const todayHealth = healthMetrics[todayStr] ?? null;

    const energy = computeDailyEnergyScore(todayHealth, tasks);

    // The weekly review closes the week on the weekly day off (Friday).
    const reviewedToday = sundayReviews.some((r) => r.date === todayStr);
    const weeklySundayReviewDue = isWeeklyReviewDay(todayStr) && !reviewedToday;

    set({
      tasks,
      habits,
      goals,
      projects,
      focusSessions,
      healthMetrics,
      expenses,
      savingsGoals,
      journalEntries,
      journalDocuments,
      journalFolders,
      profile: { ...profile, weeklySundayReviewDue },
      sundayReviews,
      historyAuditLogs,
      notifications,
      notificationPreferences,
      courses,
      energyScore: energy
    });

    // Roll the recurrence horizon forward on every load so a series always has the
    // upcoming occurrences materialised without unbounded growth.
    get().topUpRecurringTasks();
  },

  upsertCourse: (course) => {
    const existing = get().courses;
    const index = existing.findIndex((c) => c.id === course.id || c.playlistId === course.playlistId);
    const previous = index >= 0 ? existing[index] : undefined;
    // A refreshed snapshot replaces YouTube metadata but must never erase local
    // lesson completion or the user's goal link (unless the payload explicitly carries them).
    // A YouTube refresh simply omits `linkedGoalId`; treating that omission as an unlink
    // would silently drop the course from its goal every time metadata is re-fetched.
    const linkedGoalFieldProvided = Object.prototype.hasOwnProperty.call(course, 'linkedGoalId');
    const stored: YoutubeCourse = previous
      ? {
          ...course,
          linkedGoalId: linkedGoalFieldProvided ? course.linkedGoalId : previous.linkedGoalId,
          completedVideoIds: course.completedVideoIds ?? previous.completedVideoIds,
          completedAtByVideoId: course.completedAtByVideoId ?? previous.completedAtByVideoId,
          progressUpdatedAt: course.progressUpdatedAt ?? previous.progressUpdatedAt
        }
      : course;
    const next = index >= 0 ? existing.map((c, i) => (i === index ? stored : c)) : [stored, ...existing];
    NuqtaStorageEngine.saveCourses(next);
    set({ courses: next });

    const now = new Date().toISOString();
    const title = stored.title;
    const oldLinked = previous?.linkedGoalId;
    const newLinked = stored.linkedGoalId;
    if (oldLinked !== newLinked) {
      let goals = get().goals;
      if (oldLinked) {
        const target = goals.find((g) => g.id === oldLinked);
        if (target) {
          const removed = removeGoalRelationshipFromGoal(
            target,
            relationshipIdFor(oldLinked, 'course', stored.id),
            now
          );
          if (removed.changed) {
            const withEvent = appendGoalProgressEvent(
              removed.goal,
              {
                type: 'relationship_removed',
                entityType: 'course',
                entityId: stored.id,
                entityTitle: title,
                summaryEn: `Unlinked course: ${title}`,
                summaryAr: `أُزيل ربط الدورة: ${title}`
              },
              now
            );
            goals = goals.map((g) => (g.id === oldLinked ? withEvent : g));
          }
        }
      }
      if (newLinked) {
        const target = goals.find((g) => g.id === newLinked);
        if (target) {
          const added = addGoalRelationshipToGoal(target, { entityType: 'course', entityId: stored.id }, now);
          let nextGoal = added.goal;
          if (added.added) {
            nextGoal = appendGoalProgressEvent(
              nextGoal,
              {
                type: 'relationship_added',
                entityType: 'course',
                entityId: stored.id,
                entityTitle: title,
                summaryEn: `Linked course: ${title} (weight 1, counts prior progress)`,
                summaryAr: `رُبطت الدورة: ${title} (الوزن 1، يشمل التقدم السابق)`
              },
              now
            );
          }
          if (nextGoal !== target) goals = goals.map((g) => (g.id === newLinked ? nextGoal : g));
        }
      }
      if (goals !== get().goals) {
        NuqtaStorageEngine.saveGoals(goals);
        set({ goals });
      }
      syncSourceLegacyProjections(
        goals,
        { tasks: get().tasks, habits: get().habits, projects: get().projects, courses: next },
        (partial) => set(partial)
      );
    }
  },

  removeCourse: (id) => {
    const target = get().courses.find((c) => c.id === id);
    const next = get().courses.filter((c) => c.id !== id);
    captureCourseDeletion(id, next);
    NuqtaStorageEngine.saveCourses(next);
    set({ courses: next });

    const legacy = readLegacyCourseProgress();
    if (id in legacy) {
      delete legacy[id];
      writeLegacyCourseProgress(legacy);
    }
    const updatedGoals = pruneGoalRelationIds(get().goals, { courseIds: [id] }, undefined, {
      course: titleMap([id, target?.title])
    });
    if (updatedGoals !== get().goals) {
      NuqtaStorageEngine.saveGoals(updatedGoals);
      set({ goals: updatedGoals });
    }
  },

  toggleCourseLesson: (courseId, videoId, completed) => {
    const course = get().courses.find((c) => c.id === courseId);
    if (!course) return;
    const now = new Date().toISOString();
    const current = new Set(course.completedVideoIds ?? []);
    const nextCompleted = completed === undefined ? !current.has(videoId) : completed;
    if (nextCompleted === current.has(videoId)) {
      // Canonical state already matches. A legacy localStorage mirror written
      // before canonicalisation (or seeded directly by an older build) can
      // still disagree; align it without inventing canonical progress.
      const mirror = readLegacyCourseProgress();
      const mirrorIds = mirror[courseId];
      if (Array.isArray(mirrorIds)) {
        mirror[courseId] = nextCompleted
          ? Array.from(new Set([...mirrorIds, videoId]))
          : mirrorIds.filter((id) => id !== videoId);
        writeLegacyCourseProgress(mirror);
      }
      return;
    }
    if (nextCompleted) current.add(videoId);
    else current.delete(videoId);
    const completedVideoIds = Array.from(current);
    const completedAtByVideoId = { ...(course.completedAtByVideoId ?? {}) };
    if (nextCompleted) completedAtByVideoId[videoId] = now;
    else delete completedAtByVideoId[videoId];

    const updatedCourse: YoutubeCourse = {
      ...course,
      completedVideoIds,
      completedAtByVideoId,
      progressUpdatedAt: now
    };
    const courses = get().courses.map((c) => (c.id === courseId ? updatedCourse : c));
    NuqtaStorageEngine.saveCourses(courses);
    set({ courses });

    // Keep the legacy mirror in step with canonical completion. Ids that only
    // exist in the mirror (written before canonicalisation) are preserved on
    // completion and removed only when that exact lesson is unchecked.
    const mirror = readLegacyCourseProgress();
    const mirrorSet = new Set(mirror[courseId] ?? []);
    if (nextCompleted) mirrorSet.add(videoId);
    else mirrorSet.delete(videoId);
    for (const id of completedVideoIds) mirrorSet.add(id);
    // Keep an empty array (rather than deleting the key) exactly like the
    // original UI mirror did; `removeCourse` is the only place that drops keys.
    mirror[courseId] = Array.from(mirrorSet);
    writeLegacyCourseProgress(mirror);

    const goals = appendGoalEventForSource(
      get().goals,
      { entityType: 'course', entityId: courseId, title: course.title },
      nextCompleted
        ? {
            type: 'source_completed',
            summaryEn: `Lesson completed in ${course.title}`,
            summaryAr: `اكتمل درس في ${course.title}`
          }
        : {
            type: 'source_reopened',
            summaryEn: `Lesson completion undone in ${course.title}`,
            summaryAr: `أُلغي اكتمال درس في ${course.title}`
          },
      now
    );
    if (goals !== get().goals) {
      NuqtaStorageEngine.saveGoals(goals);
      set({ goals });
    }
  },

  hasCourseForPlaylist: (playlistId) => get().courses.some((c) => c.playlistId === playlistId),

  setActiveNavTab: (tab) => set({ activeNavTab: tab }),
  setSearchQuery: (query) => set({ searchQuery: query }),
  setSelectedTagFilter: (tag) => set({ selectedTagFilter: tag }),
  requestFocus: (domain, entityId) => set({ focusRequest: { domain, entityId, nonce: Date.now() } }),
  consumeFocus: () => set({ focusRequest: null }),

  // TASK ACTIONS
  addTaskFromNLP: (rawText: string) => {
    const parsed = parseNaturalLanguageTask(rawText);
    const todayStr = localDateKey();

    const newTask: Task = {
      id: 't-' + crypto.randomUUID().slice(0, 8),
      title: parsed.title,
      priority: parsed.priority,
      status: 'todo',
      isTopThree: false,
      scheduledDate: parsed.scheduledDate || todayStr,
      scheduledTime: parsed.scheduledTime,
      estimatedMinutes: parsed.estimatedMinutes || 30,
      tags: parsed.tags,
      energyLevelRequired: parsed.energyLevelRequired || 'medium',
      subtasks: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const updated = [newTask, ...get().tasks];
    NuqtaStorageEngine.saveTasks(updated);

    const todayHealth = get().healthMetrics[todayStr];
    const energy = computeDailyEnergyScore(todayHealth, updated);

    set({ tasks: updated, energyScore: energy });
    get().addXP(15);
    return newTask;
  },

  createTask: (draft) => {
    const todayStr = localDateKey();
    const base = {
      title: draft.title || 'Untitled Action',
      notes: draft.notes || '',
      priority: draft.priority || 3,
      isTopThree: draft.isTopThree || false,
      scheduledTime: draft.scheduledTime,
      estimatedMinutes: draft.estimatedMinutes || 30,
      tags: draft.tags || [],
      energyLevelRequired: draft.energyLevelRequired || 'medium',
      subtasks: draft.subtasks || [],
      linkedGoalId: draft.linkedGoalId
    } as const;

    // A recurring task becomes a bounded series of real occurrence records. The
    // first occurrence is the anchor date; the rest are topped up to the horizon.
    let newTasks: Task[];
    if (draft.recurrence) {
      const seriesId = newSeriesId();
      const anchor = draft.scheduledDate || todayStr;
      const nowIso = new Date().toISOString();
      newTasks = materializeSeries(seriesId, base, draft.recurrence, anchor, new Set(), todayStr, nowIso);
      if (newTasks.length === 0) {
        // A rule that produces nothing in range still needs one anchor occurrence.
        newTasks = [
          {
            id: 't-' + crypto.randomUUID().slice(0, 8),
            ...base,
            status: 'todo',
            scheduledDate: anchor,
            recurrence: draft.recurrence,
            seriesId,
            occurrenceIndex: 0,
            createdAt: nowIso,
            updatedAt: nowIso
          }
        ];
      }
    } else {
      newTasks = [
        {
          id: 't-' + crypto.randomUUID().slice(0, 8),
          ...base,
          status: 'todo',
          scheduledDate: draft.scheduledDate || todayStr,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }
      ];
    }

    const updated = [...newTasks, ...get().tasks];
    NuqtaStorageEngine.saveTasks(updated);
    set({ tasks: updated });

    const linkedGoalId = base.linkedGoalId;
    if (linkedGoalId) {
      const now = new Date().toISOString();
      const updatedGoals = get().goals.map((g) => {
        if (g.id !== linkedGoalId) return g;
        let next = g;
        for (const t of newTasks) {
          next = addGoalRelationshipToGoal(next, { entityType: 'task', entityId: t.id }, now).goal;
        }
        return { ...next, updatedAt: now };
      });
      NuqtaStorageEngine.saveGoals(updatedGoals);
      set({ goals: updatedGoals });
    }

    get().addXP(15);
  },

  updateTask: (id, updates) => {
    const prevTask = get().tasks.find((t) => t.id === id);
    const updated = get().tasks.map((t) =>
      t.id === id ? { ...t, ...updates, updatedAt: new Date().toISOString() } : t
    );
    NuqtaStorageEngine.saveTasks(updated);

    const todayStr = localDateKey();
    const todayHealth = get().healthMetrics[todayStr];
    const energy = computeDailyEnergyScore(todayHealth, updated);

    set({ tasks: updated, energyScore: energy });

    // Sync goal relations if linkedGoalId changed
    if (updates.linkedGoalId !== undefined && prevTask && prevTask.linkedGoalId !== updates.linkedGoalId) {
      const now = new Date().toISOString();
      const updatedGoals = moveLegacyPrimaryGoalLink(
        get().goals,
        'task',
        id,
        updates.title ?? prevTask.title,
        prevTask.linkedGoalId,
        updates.linkedGoalId,
        now
      );
      NuqtaStorageEngine.saveGoals(updatedGoals);
      set({ goals: updatedGoals });
      syncSourceLegacyProjections(
        updatedGoals,
        { tasks: get().tasks, habits: get().habits, projects: get().projects, courses: get().courses },
        (partial) => set(partial)
      );
    }
  },

  toggleTaskStatus: (id) => {
    const task = get().tasks.find((t) => t.id === id);
    if (!task) return;

    const nextStatus: TaskStatus = task.status === 'completed' ? 'todo' : 'completed';
    const completedAt = nextStatus === 'completed' ? new Date().toISOString() : undefined;

    if (nextStatus === 'completed') {
      try {
        confetti({
          particleCount: 45,
          spread: 60,
          origin: { y: 0.8 },
          colors: ['#fbbf24', '#34d399', '#60a5fa']
        });
      } catch {
        // ignore if confetti unavailable in test env
      }
      get().addXP(30);
    }

    const updated = get().tasks.map((t) =>
      t.id === id ? { ...t, status: nextStatus, completedAt, updatedAt: new Date().toISOString() } : t
    );
    NuqtaStorageEngine.saveTasks(updated);

    const todayStr = localDateKey();
    const todayHealth = get().healthMetrics[todayStr];
    const energy = computeDailyEnergyScore(todayHealth, updated);

    set({ tasks: updated, energyScore: energy });

    const now = new Date().toISOString();
    const goals = appendGoalEventForSource(
      get().goals,
      { entityType: 'task', entityId: id, title: task.title },
      nextStatus === 'completed'
        ? {
            type: 'source_completed',
            summaryEn: `Task completed: ${task.title}`,
            summaryAr: `اكتملت المهمة: ${task.title}`
          }
        : {
            type: 'source_reopened',
            summaryEn: `Task reopened: ${task.title}`,
            summaryAr: `أُعيد فتح المهمة: ${task.title}`
          },
      now
    );
    if (goals !== get().goals) {
      NuqtaStorageEngine.saveGoals(goals);
      set({ goals });
    }
  },

  toggleTopThree: (id) => {
    const task = get().tasks.find((t) => t.id === id);
    if (!task) return { success: false, message: 'Task not found' };

    const currentTopThreeCount = get().tasks.filter(
      (t) => t.isTopThree && isTaskPending(t)
    ).length;

    // Strict Behavioral Science Guard: No more than 3 active focus items
    if (!task.isTopThree && currentTopThreeCount >= 3) {
      return {
        success: false,
        message: 'Cognitive Overload Protection: You can only have strictly 3 active Top Tasks. Complete or remove one first.'
      };
    }

    const nextState = !task.isTopThree;
    const updated = get().tasks.map((t) =>
      t.id === id ? { ...t, isTopThree: nextState, updatedAt: new Date().toISOString() } : t
    );
    NuqtaStorageEngine.saveTasks(updated);
    set({ tasks: updated });
    return { success: true };
  },

  deleteTask: (id) => {
    const target = get().tasks.find((t) => t.id === id);
    const updated = get().tasks.filter((t) => t.id !== id);
    NuqtaStorageEngine.saveTasks(updated);
    set({ tasks: updated });

    const updatedGoals = pruneGoalRelationIds(get().goals, { taskIds: [id] }, undefined, {
      task: titleMap([id, target?.title])
    });
    NuqtaStorageEngine.saveGoals(updatedGoals);
    set({ goals: updatedGoals });

    // A project step keeps a `taskIds` list. Deleting the task without clearing that
    // reference would leave a step pointing at a record no view can resolve, so the
    // step would count a task that no longer exists. Detach it here, exactly as
    // `unlinkTaskFromProject` does for an explicit unlink.
    if (get().projects.some((p) => p.steps.some((s) => s.taskIds.includes(id)))) {
      const now = new Date().toISOString();
      const updatedProjects = get().projects.map((p) => detachTaskFromSteps(p, id, now));
      NuqtaStorageEngine.saveProjects(updatedProjects);
      set({ projects: updatedProjects });
    }
  },

  updateTaskSeries: (seriesId, anchorId, updates) => {
    const now = new Date().toISOString();
    const todayStr = localDateKey();
    const tasks = get().tasks;
    const anchor = tasks.find((t) => t.id === anchorId);
    const rule = updates.recurrence ?? anchor?.recurrence;

    // When the rule (or the anchor date) changed, rebuild the still-open future
    // occurrences from the anchor instead of leaving the old cadence in place.
    if (anchor && rule && (updates.recurrence !== undefined || updates.scheduledDate !== undefined)) {
      const anchorKey = updates.scheduledDate || anchor.scheduledDate || todayStr;
      const draft = { ...draftFromTask(anchor), ...seriesFieldsFrom(updates) };
      const updated = reconcileSeries(tasks, seriesId, rule, anchorKey, todayStr, now, draft);
      NuqtaStorageEngine.saveTasks(updated);
      set({ tasks: updated });
      return;
    }

    // Fields that describe the series are copied; each occurrence keeps its own
    // scheduledDate/status so an edit never collapses the series onto one day or
    // resurrects a completed occurrence.
    const seriesFields = seriesFieldsFrom(updates);
    const updated = tasks.map((t) =>
      t.seriesId === seriesId && isTaskPending(t) ? { ...t, ...seriesFields, updatedAt: now } : t
    );
    NuqtaStorageEngine.saveTasks(updated);
    set({ tasks: updated });
  },

  deleteTaskSeries: (seriesId) => {
    const before = get().tasks;
    const ids = pendingOccurrenceIds(before, seriesId);
    const updated = removeSeries(before, seriesId);
    NuqtaStorageEngine.saveTasks(updated);
    set({ tasks: updated });

    if (ids.length > 0) {
      const updatedGoals = pruneGoalRelationIds(get().goals, { taskIds: ids }, undefined, {
        task: titleMap(...ids.map((id): [string, string | undefined] => [id, before.find((t) => t.id === id)?.title]))
      });
      NuqtaStorageEngine.saveGoals(updatedGoals);
      set({ goals: updatedGoals });
    }
  },

  skipTaskOccurrence: (id) => {
    // Skip one occurrence only: the rest of the series is untouched, and a skipped
    // day is not counted as completed.
    const updated = get().tasks.map((t) =>
      t.id === id
        ? { ...t, status: 'skipped' as const, isTopThree: false, updatedAt: new Date().toISOString() }
        : t
    );
    NuqtaStorageEngine.saveTasks(updated);
    set({ tasks: updated });
  },

  topUpRecurringTasks: () => {
    const todayStr = localDateKey();
    const tasks = get().tasks;
    const seriesIds = [...new Set(tasks.filter((t) => t.seriesId && t.recurrence).map((t) => t.seriesId!))];
    if (seriesIds.length === 0) return;

    const additions: Task[] = [];
    for (const seriesId of seriesIds) {
      const members = tasks.filter((t) => t.seriesId === seriesId);
      // Anchor = the earliest occurrence (its date is the series start).
      const anchorTask = members
        .filter((t) => t.scheduledDate)
        .sort((a, b) => (a.scheduledDate ?? '').localeCompare(b.scheduledDate ?? ''))[0];
      const rule = anchorTask?.recurrence;
      if (!anchorTask?.scheduledDate || !rule) continue;

      const draft = {
        title: anchorTask.title,
        notes: anchorTask.notes,
        priority: anchorTask.priority,
        isTopThree: anchorTask.isTopThree,
        scheduledTime: anchorTask.scheduledTime,
        estimatedMinutes: anchorTask.estimatedMinutes,
        tags: anchorTask.tags,
        energyLevelRequired: anchorTask.energyLevelRequired,
        linkedGoalId: anchorTask.linkedGoalId,
        subtasks: anchorTask.subtasks
      };
      const existing = seriesDates(tasks, seriesId);
      additions.push(...materializeSeries(seriesId, draft, rule, anchorTask.scheduledDate, existing, todayStr));
    }

    if (additions.length === 0) return;
    const updated = [...tasks, ...additions];
    NuqtaStorageEngine.saveTasks(updated);
    set({ tasks: updated });
  },

  toggleSubtask: (taskId, subtaskId) => {
    const updated = get().tasks.map((t) => {
      if (t.id !== taskId) return t;
      const subtasks = t.subtasks.map((st) =>
        st.id === subtaskId ? { ...st, completed: !st.completed } : st
      );
      return { ...t, subtasks, updatedAt: new Date().toISOString() };
    });
    NuqtaStorageEngine.saveTasks(updated);
    set({ tasks: updated });
  },

  addSubtask: (taskId, title) => {
    if (!title.trim()) return;
    const updated = get().tasks.map((t) => {
      if (t.id !== taskId) return t;
      const subtasks = [
        ...t.subtasks,
        { id: 'st-' + crypto.randomUUID().slice(0, 6), title: title.trim(), completed: false }
      ];
      return { ...t, subtasks, updatedAt: new Date().toISOString() };
    });
    NuqtaStorageEngine.saveTasks(updated);
    set({ tasks: updated });
  },

  smartBatchReschedule: (tasksToReschedule) => {
    const updated = get().tasks.map((t) => {
      const match = tasksToReschedule.find((r) => r.taskId === t.id);
      if (match) {
        return { ...t, scheduledDate: match.date, updatedAt: new Date().toISOString() };
      }
      return t;
    });
    NuqtaStorageEngine.saveTasks(updated);
    set({ tasks: updated });
  },

  // HABIT ACTIONS
  toggleHabitToday: (id) => {
    const todayStr = localDateKey();
    const habit = get().habits.find((h) => h.id === id);
    if (!habit) return;

    const alreadyDone = habit.completedDates.includes(todayStr);
    const updatedDates = alreadyDone
      ? habit.completedDates.filter((d) => d !== todayStr)
      : [...habit.completedDates, todayStr];

    // Derive the streak from real dates so a missed due day breaks it.
    const updatedHabit: Habit = { ...habit, completedDates: updatedDates };
    const currentStreak = computeCurrentStreak(updatedHabit, todayStr);
    const longestStreak = Math.max(habit.longestStreak, currentStreak);

    if (!alreadyDone) {
      try {
        confetti({
          particleCount: 30,
          spread: 50,
          origin: { y: 0.7 },
          colors: ['#f59e0b', '#ec4899', '#10b981']
        });
      } catch {}
      get().addXP(25);
    }

    const updated = get().habits.map((h) =>
      h.id === id ? { ...h, completedDates: updatedDates, currentStreak, longestStreak } : h
    );
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });

    const now = new Date().toISOString();
    const goals = appendGoalEventForSource(
      get().goals,
      { entityType: 'habit', entityId: id, title: habit.name },
      alreadyDone
        ? {
            type: 'source_reopened',
            summaryEn: `Habit occurrence undone: ${habit.name}`,
            summaryAr: `أُلغي إنجاز العادة: ${habit.name}`
          }
        : {
            type: 'source_completed',
            summaryEn: `Habit occurrence completed: ${habit.name}`,
            summaryAr: `أُنجزت العادة: ${habit.name}`
          },
      now
    );
    if (goals !== get().goals) {
      NuqtaStorageEngine.saveGoals(goals);
      set({ goals });
    }
  },

  useStreakFreeze: (id) => {
    const todayStr = localDateKey();
    const habit = get().habits.find((h) => h.id === id);
    if (!habit || habit.freezesRemaining <= 0) return false;

    const updated = get().habits.map((h) => {
      if (h.id !== id) return h;
      return {
        ...h,
        freezesRemaining: h.freezesRemaining - 1,
        freezesUsedDates: [...h.freezesUsedDates, todayStr]
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
    return true;
  },

  createHabit: (habitDraft) => {
    const specializedType = habitDraft.specializedType || 'standard';
    let readingData = habitDraft.readingData;
    let workoutData = habitDraft.workoutData;
    let drawingData = habitDraft.drawingData;
    let walkingData = habitDraft.walkingData;
    let quranData = habitDraft.quranData;

    // New habits start empty: no sample/fabricated studio history is created.
    if (specializedType === 'reading' && !readingData) {
      readingData = {
        annualTargetBooks: 24,
        dailyTargetPages: 20,
        weeklyTargetPages: 140,
        totalPagesRead: 0,
        totalReadingMinutes: 0,
        books: [],
        quotes: [],
        sessions: []
      };
    } else if (specializedType === 'workout' && !workoutData) {
      workoutData = {
        weeklyTargetSessions: 4,
        monthlyTargetReps: 500,
        totalReps: 0,
        totalVolumeKg: 0,
        totalMinutes: 0,
        totalWorkouts: 0,
        favoriteRoutine: '',
        customRoutines: [],
        sessions: []
      };
    } else if (specializedType === 'drawing' && !drawingData) {
      drawingData = {
        weeklyTargetHours: 3,
        totalDrawingMinutes: 0,
        totalSketches: 0,
        favoriteMedium: 'sketch',
        projects: [],
        pieces: []
      };
    } else if (specializedType === 'walking' && !walkingData) {
      walkingData = {
        sessions: [],
        weeklyTargetMinutes: 150,
        totalWalkMinutes: 0,
        totalWalkSeconds: 0,
        totalWalks: 0
      };
    } else if (specializedType === 'quran' && !quranData) {
      quranData = {
        surahs: generateEmptyQuranSurahs(),
        sessions: [],
        revisionSchedule: {
          dailyWirdJuz: 1,
          revisionCycleDays: 7,
          currentReviewSurahs: [],
          targetDailyAyahs: 10,
          weeklyTargetRevisionMinutes: 120
        },
        totalAyahsMemorized: 0,
        totalSurahsCompleted: 0,
        totalMemorizationMinutes: 0,
        totalRevisionMinutes: 0,
        dailyTargetAyahs: 10,
        activeSurahNumber: 1
      };
    }

    const newHabit: Habit = {
      id: 'h-' + crypto.randomUUID().slice(0, 8),
      name: habitDraft.name || 'New Habit',
      anchor: habitDraft.anchor || 'After [trigger] -> I will execute',
      location: habitDraft.location || '',
      timeOfDay: habitDraft.timeOfDay || 'morning',
      frequency: habitDraft.frequency || 'daily',
      category: habitDraft.category || 'productivity',
      targetPerDay: habitDraft.targetPerDay || 1,
      unit: habitDraft.unit || 'time',
      currentStreak: 0,
      longestStreak: 0,
      freezesRemaining: 2,
      freezesUsedDates: [],
      completedDates: [],
      stackParentHabitId: habitDraft.stackParentHabitId,
      linkedGoalId: habitDraft.linkedGoalId,
      specializedType,
      readingData,
      workoutData,
      drawingData,
      walkingData,
      quranData,
      createdAt: new Date().toISOString()
    };

    const updated = [...get().habits, newHabit];
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });

    if (newHabit.linkedGoalId) {
      const now = new Date().toISOString();
      const updatedGoals = get().goals.map((g) => {
        if (g.id !== newHabit.linkedGoalId) return g;
        const next = addGoalRelationshipToGoal(g, { entityType: 'habit', entityId: newHabit.id }, now).goal;
        return { ...next, updatedAt: now };
      });
      NuqtaStorageEngine.saveGoals(updatedGoals);
      set({ goals: updatedGoals });
    }

    get().addXP(20);
  },

  updateHabit: (id, updates) => {
    const prevHabit = get().habits.find((h) => h.id === id);
    const updated = get().habits.map((h) => (h.id === id ? { ...h, ...updates } : h));
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });

    // Sync goal relations if linkedGoalId changed
    if (updates.linkedGoalId !== undefined && prevHabit && prevHabit.linkedGoalId !== updates.linkedGoalId) {
      const now = new Date().toISOString();
      const updatedGoals = moveLegacyPrimaryGoalLink(
        get().goals,
        'habit',
        id,
        updates.name ?? prevHabit.name,
        prevHabit.linkedGoalId,
        updates.linkedGoalId,
        now
      );
      NuqtaStorageEngine.saveGoals(updatedGoals);
      set({ goals: updatedGoals });
      syncSourceLegacyProjections(
        updatedGoals,
        { tasks: get().tasks, habits: get().habits, projects: get().projects, courses: get().courses },
        (partial) => set(partial)
      );
    }
  },

  deleteHabit: (id) => {
    const target = get().habits.find((h) => h.id === id);
    // Habits stacked on the deleted habit must not keep a parent id that no
    // longer resolves; they become standalone habits.
    const updated = get()
      .habits.filter((h) => h.id !== id)
      .map((h) => (h.stackParentHabitId === id ? { ...h, stackParentHabitId: undefined } : h));
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });

    // The habit's own books/art projects disappear with it, so drop them from any
    // goal that linked them explicitly, along with the habit link itself.
    const books = target?.readingData?.books ?? [];
    const artProjects = target?.drawingData?.projects ?? [];
    const bookIds = books.map((b) => b.id);
    const artProjectIds = artProjects.map((p) => p.id);
    const updatedGoals = pruneGoalRelationIds(
      get().goals,
      { habitIds: [id], bookIds, artProjectIds },
      undefined,
      {
        habit: titleMap([id, target?.name]),
        book: titleMap(...books.map((b): [string, string | undefined] => [b.id, b.title])),
        artProject: titleMap(...artProjects.map((p): [string, string | undefined] => [p.id, p.title]))
      }
    );
    NuqtaStorageEngine.saveGoals(updatedGoals);
    set({ goals: updatedGoals });
  },

  undoDeleteHabit: (snapshot) => {
    // A re-created habit with the same id must not be duplicated, and neither
    // must a goal link that survived some other edit in between.
    if (get().habits.some((h) => h.id === snapshot.habit.id)) return 0;

    const habits = [...get().habits, snapshot.habit];
    NuqtaStorageEngine.saveHabits(habits);
    set({ habits });

    const now = new Date().toISOString();
    const byId = new Map(get().goals.map((g) => [g.id, g]));
    let restored = 0;
    const goals = snapshot.goals.map((before) => {
      const current = byId.get(before.id);
      if (!current) return before;
      let changed = false;
      const merge = <T,>(nowList: T[] | undefined, was: T[] | undefined): T[] | undefined => {
        if (!was || was.length === 0) return nowList;
        const have = new Set(nowList ?? []);
        const missing = was.filter((id) => !have.has(id));
        if (missing.length === 0) return nowList;
        changed = true;
        return [...(nowList ?? []), ...missing];
      };
      const linkedHabitIds = merge(current.linkedHabitIds, before.linkedHabitIds);
      const linkedBookIds = merge(current.linkedBookIds, before.linkedBookIds);
      const linkedArtProjectIds = merge(current.linkedArtProjectIds, before.linkedArtProjectIds);

      let relationships = current.relationships;
      if (Array.isArray(current.relationships) && before.relationships && before.relationships.length > 0) {
        const have = new Set(current.relationships.map((r) => `${r.entityType}:${r.entityId}`));
        const missing = before.relationships.filter((r) => !have.has(`${r.entityType}:${r.entityId}`));
        if (missing.length > 0) {
          changed = true;
          relationships = [...current.relationships, ...missing];
        }
      }
      if (!changed) return current;
      restored += 1;
      let next: Goal = {
        ...current,
        linkedHabitIds,
        linkedBookIds,
        linkedArtProjectIds,
        ...(relationships !== undefined ? { relationships } : {})
      };
      if (Array.isArray(next.relationships)) {
        next = reconcileGoalLinkUpdates(
          next,
          { linkedHabitIds, linkedBookIds, linkedArtProjectIds },
          now
        ).goal;
      }
      return { ...next, updatedAt: now };
    });
    NuqtaStorageEngine.saveGoals(goals);
    set({ goals });
    return restored;
  },

  // Dedicated Reading App Actions
  logReadingSession: (habitId, sessionDraft) => {
    const todayStr = localDateKey();
    const targetHabit = get().habits.find((h) => h.id === habitId);
    const newSession = {
      id: 'rs-' + crypto.randomUUID().slice(0, 8),
      date: todayStr,
      linkedGoalId: sessionDraft.linkedGoalId || targetHabit?.linkedGoalId,
      ...sessionDraft
    };

    const updated = get().habits.map((h) => {
      if (h.id !== habitId) return h;
      const reading = h.readingData || {
        books: [],
        sessions: [],
        annualTargetBooks: 20,
        totalPagesRead: 0,
        totalReadingMinutes: 0
      };

      // update current page of active book
      const updatedBooks = reading.books.map((b) => {
        if (b.id === sessionDraft.bookId) {
          const newCurrentPage = Math.min(b.totalPages, b.currentPage + sessionDraft.pagesRead);
          const isDone = newCurrentPage >= b.totalPages;
          return {
            ...b,
            currentPage: newCurrentPage,
            status: isDone ? ('completed' as const) : b.status,
            completedDate: isDone ? todayStr : b.completedDate
          };
        }
        return b;
      });

      const updatedReading = {
        ...reading,
        books: updatedBooks,
        sessions: [newSession, ...reading.sessions],
        totalPagesRead: reading.totalPagesRead + sessionDraft.pagesRead,
        totalReadingMinutes: reading.totalReadingMinutes + sessionDraft.durationMinutes
      };

      // Mark habit as completed today if not already
      const completedDates = h.completedDates.includes(todayStr)
        ? h.completedDates
        : [...h.completedDates, todayStr];
      const currentStreak = computeCurrentStreak({ ...h, completedDates }, todayStr);
      const longestStreak = Math.max(h.longestStreak, currentStreak);

      return {
        ...h,
        readingData: updatedReading,
        completedDates,
        currentStreak,
        longestStreak
      };
    });

    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
    get().addXP(sessionDraft.pagesRead * 2 + 10);
    try {
      confetti({ particleCount: 35, spread: 60, origin: { y: 0.7 } });
    } catch {}
  },

  addOrUpdateBook: (habitId, book) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId) return h;
      const reading = h.readingData || {
        books: [],
        sessions: [],
        annualTargetBooks: 20,
        totalPagesRead: 0,
        totalReadingMinutes: 0
      };
      const bookToSave = {
        ...book,
        linkedGoalId: book.linkedGoalId || h.linkedGoalId
      };
      const existingIdx = reading.books.findIndex((b) => b.id === book.id);
      const updatedBooks = existingIdx >= 0
        ? reading.books.map((b) => (b.id === book.id ? bookToSave : b))
        : [...reading.books, bookToSave];

      return {
        ...h,
        readingData: {
          ...reading,
          books: updatedBooks,
          activeBookId: reading.activeBookId || book.id
        }
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  deleteBook: (habitId, bookId) => {
    const targetBook = get()
      .habits.find((h) => h.id === habitId)
      ?.readingData?.books.find((b) => b.id === bookId);
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.readingData) return h;
      const remainingBooks = h.readingData.books.filter((b) => b.id !== bookId);
      const newActiveId = h.readingData.activeBookId === bookId
        ? remainingBooks[0]?.id
        : h.readingData.activeBookId;
      // Drop the deleted book's logged sessions and recompute the denormalised
      // totals so the dashboard never reports pages/hours that no longer exist.
      const sessions = h.readingData.sessions.filter((s) => s.bookId !== bookId);
      // Quotes captured against the deleted book must not keep a bookId that no
      // longer resolves; the quote text itself is preserved.
      const quotes = (h.readingData.quotes || []).map((q) =>
        q.bookId === bookId ? { ...q, bookId: undefined } : q
      );
      const totalPagesRead = sessions.reduce((sum, s) => sum + (s.pagesRead || 0), 0);
      const totalReadingMinutes = sessions.reduce((sum, s) => sum + (s.durationMinutes || 0), 0);
      return {
        ...h,
        readingData: {
          ...h.readingData,
          books: remainingBooks,
          activeBookId: newActiveId,
          sessions,
          quotes,
          totalPagesRead,
          totalReadingMinutes
        }
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });

    // A goal may explicitly link the deleted book; drop that id so the goal never
    // points at a record that no longer exists.
    const updatedGoals = pruneGoalRelationIds(get().goals, { bookIds: [bookId] }, undefined, {
      book: titleMap([bookId, targetBook?.title])
    });
    NuqtaStorageEngine.saveGoals(updatedGoals);
    set({ goals: updatedGoals });
  },

  setActiveBook: (habitId, bookId) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.readingData) return h;
      return {
        ...h,
        readingData: {
          ...h.readingData,
          activeBookId: bookId
        }
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  addBookQuote: (habitId, quoteDraft) => {
    const todayStr = localDateKey();
    const newQuote: import('../types').BookQuote = {
      id: 'q-' + crypto.randomUUID().slice(0, 8),
      date: todayStr,
      ...quoteDraft
    };
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.readingData) return h;
      return {
        ...h,
        readingData: {
          ...h.readingData,
          quotes: [newQuote, ...(h.readingData.quotes || [])]
        }
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
    get().addXP(15);
  },

  deleteBookQuote: (habitId, quoteId) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.readingData) return h;
      return {
        ...h,
        readingData: {
          ...h.readingData,
          quotes: (h.readingData.quotes || []).filter((q) => q.id !== quoteId)
        }
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  updateReadingTargets: (habitId, targets) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.readingData) return h;
      return {
        ...h,
        readingData: {
          ...h.readingData,
          ...targets
        }
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  // Dedicated Workout App Actions
  logWorkoutSession: (habitId, sessionDraft) => {
    const todayStr = localDateKey();
    const targetHabit = get().habits.find((h) => h.id === habitId);
    const sessionReps = sessionDraft.exercises.reduce(
      (acc, ex) => acc + ex.sets.reduce((sAcc, s) => sAcc + (s.completed ? s.reps : 0), 0),
      0
    );

    const newSession = {
      ...sessionDraft,
      id: 'ws-' + crypto.randomUUID().slice(0, 8),
      date: todayStr,
      totalReps: sessionDraft.totalReps || sessionReps,
      linkedGoalId: sessionDraft.linkedGoalId || targetHabit?.linkedGoalId
    };

    const updated = get().habits.map((h) => {
      if (h.id !== habitId) return h;
      const workout = h.workoutData || {
        sessions: [],
        weeklyTargetSessions: 4,
        totalVolumeKg: 0,
        totalMinutes: 0,
        totalWorkouts: 0,
        favoriteRoutine: 'Home Calisthenics'
      };

      const updatedWorkout = {
        ...workout,
        sessions: [newSession, ...workout.sessions],
        totalVolumeKg: workout.totalVolumeKg + sessionDraft.volumeKg,
        totalReps: (workout.totalReps || 0) + (sessionDraft.totalReps || sessionReps),
        totalMinutes: workout.totalMinutes + sessionDraft.durationMinutes,
        totalWorkouts: workout.totalWorkouts + 1,
        favoriteRoutine: sessionDraft.title || workout.favoriteRoutine
      };

      // Mark habit as completed today
      const completedDates = h.completedDates.includes(todayStr)
        ? h.completedDates
        : [...h.completedDates, todayStr];
      const currentStreak = computeCurrentStreak({ ...h, completedDates }, todayStr);
      const longestStreak = Math.max(h.longestStreak, currentStreak);

      return {
        ...h,
        workoutData: updatedWorkout,
        completedDates,
        currentStreak,
        longestStreak
      };
    });

    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });

    // Sync to Today Health
    get().updateTodayHealth({
      workoutLogged: true,
      workoutType: sessionDraft.title,
      workoutMinutes: sessionDraft.durationMinutes
    });

    get().addXP(40);
    try {
      confetti({ particleCount: 50, spread: 70, origin: { y: 0.65 }, colors: ['#10b981', '#34d399', '#6ee7b7'] });
    } catch {}
  },

  addOrUpdateWorkoutRoutine: (habitId, routine) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId) return h;
      const workout = h.workoutData || {
        sessions: [],
        weeklyTargetSessions: 4,
        totalVolumeKg: 0,
        totalMinutes: 0,
        totalWorkouts: 0,
        favoriteRoutine: 'Home Calisthenics'
      };
      const existingRoutines = workout.customRoutines || [];
      const idx = existingRoutines.findIndex((r) => r.id === routine.id);
      const updatedRoutines = idx >= 0
        ? existingRoutines.map((r) => (r.id === routine.id ? routine : r))
        : [...existingRoutines, routine];

      return {
        ...h,
        workoutData: {
          ...workout,
          customRoutines: updatedRoutines
        }
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  deleteWorkoutRoutine: (habitId, routineId) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.workoutData) return h;
      return {
        ...h,
        workoutData: {
          ...h.workoutData,
          customRoutines: (h.workoutData.customRoutines || []).filter((r) => r.id !== routineId),
          // Sessions logged from this routine must not keep a routineId that no
          // longer resolves; the session itself is preserved.
          sessions: h.workoutData.sessions.map((s) =>
            s.routineId === routineId ? { ...s, routineId: undefined } : s
          )
        }
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  updateFitnessTargets: (habitId, targets) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.workoutData) return h;
      return {
        ...h,
        workoutData: {
          ...h.workoutData,
          ...targets
        }
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  setWorkoutRoutineStatus: (habitId, routineId, status) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.workoutData) return h;
      const customRoutines = (h.workoutData.customRoutines || []).map((r) => {
        if (r.id !== routineId) return r;
        // Archive keeps the legacy flags in sync so the archive views agree.
        const isArchived = status === 'archived';
        return {
          ...r,
          status,
          isArchived,
          archivedAt: isArchived ? r.archivedAt || new Date().toISOString() : undefined,
          program:
            r.program && status === 'active' && !r.program.startedAt
              ? { ...r.program, startedAt: localDateKey() }
              : r.program
        };
      });
      return { ...h, workoutData: { ...h.workoutData, customRoutines } };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  setProgramDayCompleted: (habitId, routineId, dayId, completed) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.workoutData) return h;
      const customRoutines = (h.workoutData.customRoutines || []).map((r) => {
        if (r.id !== routineId || !r.program) return r;
        const done = new Set(r.program.completedDayIds ?? []);
        if (completed) done.add(dayId);
        else done.delete(dayId);
        return { ...r, program: { ...r.program, completedDayIds: Array.from(done) } };
      });
      return { ...h, workoutData: { ...h.workoutData, customRoutines } };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  addOrUpdateCustomExercise: (habitId, exercise) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.workoutData) return h;
      const existing = h.workoutData.customExercises || [];
      const idx = existing.findIndex((e) => e.id === exercise.id);
      const customExercises = idx >= 0 ? existing.map((e) => (e.id === exercise.id ? exercise : e)) : [...existing, exercise];
      return { ...h, workoutData: { ...h.workoutData, customExercises } };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  deleteCustomExercise: (habitId, exerciseId) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.workoutData) return h;
      return {
        ...h,
        workoutData: {
          ...h.workoutData,
          customExercises: (h.workoutData.customExercises || []).filter((e) => e.id !== exerciseId)
        }
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  // Dedicated Drawing / Art Studio Actions
  logDrawingSession: (habitId, pieceDraft) => {
    const todayStr = localDateKey();
    const targetHabit = get().habits.find((h) => h.id === habitId);
    const newPiece = {
      id: 'art-' + crypto.randomUUID().slice(0, 8),
      completedDate: todayStr,
      linkedGoalId: pieceDraft.linkedGoalId || targetHabit?.linkedGoalId,
      ...pieceDraft
    };

    const updated = get().habits.map((h) => {
      if (h.id !== habitId) return h;
      const drawing = h.drawingData || {
        pieces: [],
        totalDrawingMinutes: 0,
        totalSketches: 0,
        favoriteMedium: pieceDraft.medium || 'sketch'
      };

      // If tied to a project, update project statistics
      let updatedProjects = drawing.projects;
      if (pieceDraft.projectId && updatedProjects) {
        updatedProjects = updatedProjects.map((proj) => {
          if (proj.id === pieceDraft.projectId) {
            const isCompleted = pieceDraft.stage === 'completed';
            return {
              ...proj,
              stage: pieceDraft.stage || proj.stage,
              completedDate: isCompleted ? todayStr : proj.completedDate,
              totalMinutesSpent: proj.totalMinutesSpent + pieceDraft.durationMinutes,
              sessionsCount: proj.sessionsCount + 1
            };
          }
          return proj;
        });
      }

      const updatedDrawing = {
        ...drawing,
        projects: updatedProjects,
        pieces: [newPiece, ...drawing.pieces],
        totalDrawingMinutes: drawing.totalDrawingMinutes + pieceDraft.durationMinutes,
        totalSketches: drawing.totalSketches + 1,
        favoriteMedium: pieceDraft.medium || drawing.favoriteMedium
      };

      const completedDates = h.completedDates.includes(todayStr)
        ? h.completedDates
        : [...h.completedDates, todayStr];
      const currentStreak = computeCurrentStreak({ ...h, completedDates }, todayStr);
      const longestStreak = Math.max(h.longestStreak, currentStreak);

      return {
        ...h,
        drawingData: updatedDrawing,
        completedDates,
        currentStreak,
        longestStreak
      };
    });

    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
    get().addXP(35);
    try {
      confetti({ particleCount: 45, spread: 60, origin: { y: 0.65 }, colors: ['#a855f7', '#ec4899', '#3b82f6'] });
    } catch {}
  },

  deleteArtworkPiece: (habitId, pieceId) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.drawingData) return h;
      const piece = h.drawingData.pieces.find((p) => p.id === pieceId);
      const remaining = h.drawingData.pieces.filter((p) => p.id !== pieceId);
      // Keep per-project stats consistent with the pieces that still exist.
      const projects = (h.drawingData.projects || []).map((proj) => {
        if (!piece || piece.projectId !== proj.id) return proj;
        return {
          ...proj,
          totalMinutesSpent: Math.max(0, (proj.totalMinutesSpent || 0) - (piece.durationMinutes || 0)),
          sessionsCount: Math.max(0, (proj.sessionsCount || 0) - 1)
        };
      });
      return {
        ...h,
        drawingData: {
          ...h.drawingData,
          projects,
          pieces: remaining,
          totalSketches: remaining.length,
          totalDrawingMinutes: remaining.reduce((sum, p) => sum + (p.durationMinutes || 0), 0)
        }
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  addOrUpdateArtProject: (habitId, project) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId) return h;
      const drawing = h.drawingData || {
        pieces: [],
        totalDrawingMinutes: 0,
        totalSketches: 0,
        favoriteMedium: 'sketch'
      };
      const existingProjects = drawing.projects || [];
      const projectToSave = {
        ...project,
        linkedGoalId: project.linkedGoalId || h.linkedGoalId
      };
      const idx = existingProjects.findIndex((p) => p.id === project.id);
      const updatedProjects = idx >= 0
        ? existingProjects.map((p) => (p.id === project.id ? projectToSave : p))
        : [...existingProjects, projectToSave];

      return {
        ...h,
        drawingData: {
          ...drawing,
          projects: updatedProjects
        }
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  deleteArtProject: (habitId, projectId) => {
    const targetArt = get()
      .habits.find((h) => h.id === habitId)
      ?.drawingData?.projects?.find((p) => p.id === projectId);
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.drawingData) return h;
      return {
        ...h,
        drawingData: {
          ...h.drawingData,
          projects: (h.drawingData.projects || []).filter((p) => p.id !== projectId),
          // Pieces logged against this project must not keep a projectId that no
          // longer resolves; they become standalone pieces rather than orphans.
          pieces: h.drawingData.pieces.map((p) =>
            p.projectId === projectId ? { ...p, projectId: undefined } : p
          )
        }
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });

    // Drop the deleted project id from any goal that linked it explicitly.
    const updatedGoals = pruneGoalRelationIds(get().goals, { artProjectIds: [projectId] }, undefined, {
      artProject: titleMap([projectId, targetArt?.title])
    });
    NuqtaStorageEngine.saveGoals(updatedGoals);
    set({ goals: updatedGoals });
  },

  updateDrawingTargets: (habitId, targets) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.drawingData) return h;
      return {
        ...h,
        drawingData: {
          ...h.drawingData,
          ...targets
        }
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  // Dedicated Walking Studio Actions
  logWalkingSession: (habitId, sessionDraft) => {
    const todayStr = localDateKey();
    const targetHabit = get().habits.find((h) => h.id === habitId);
    if (!targetHabit) return;

    // A walk with no measured time is not a record; refuse rather than store a zero.
    const durationSeconds = Math.max(0, Math.round(sessionDraft.durationSeconds));
    if (durationSeconds < 1) return;

    const newSession = {
      ...sessionDraft,
      id: 'wk-' + crypto.randomUUID().slice(0, 8),
      date: todayStr,
      durationSeconds,
      linkedGoalId: sessionDraft.linkedGoalId || targetHabit.linkedGoalId
    };

    const updated = get().habits.map((h) => {
      if (h.id !== habitId) return h;
      const walking = h.walkingData || {
        sessions: [],
        weeklyTargetMinutes: 150,
        totalWalkMinutes: 0,
        totalWalkSeconds: 0,
        totalWalks: 0
      };

      // Totals re-derive from the stored sessions so a deleted walk cannot leave a
      // phantom distance/step count behind.
      const sessions = [newSession, ...walking.sessions];
      const totalWalkSeconds = sessions.reduce((acc, s) => acc + Math.max(0, s.durationSeconds || 0), 0);
      const distanceEntries = sessions.filter((s) => typeof s.distanceKm === 'number' && s.distanceKm > 0);
      const stepEntries = sessions.filter((s) => typeof s.steps === 'number' && s.steps > 0);

      const updatedWalking = {
        ...walking,
        sessions,
        totalWalks: sessions.length,
        totalWalkSeconds,
        totalWalkMinutes: Math.round(totalWalkSeconds / 60),
        totalDistanceKm: distanceEntries.length
          ? distanceEntries.reduce((acc, s) => acc + (s.distanceKm as number), 0)
          : undefined,
        totalSteps: stepEntries.length ? stepEntries.reduce((acc, s) => acc + (s.steps as number), 0) : undefined
      };

      const completedDates = h.completedDates.includes(todayStr)
        ? h.completedDates
        : [...h.completedDates, todayStr];
      const currentStreak = computeCurrentStreak({ ...h, completedDates }, todayStr);
      const longestStreak = Math.max(h.longestStreak, currentStreak);

      return {
        ...h,
        walkingData: updatedWalking,
        completedDates,
        currentStreak,
        longestStreak
      };
    });

    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
    get().addXP(30);
  },

  deleteWalkingSession: (habitId, sessionId) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.walkingData) return h;
      const sessions = h.walkingData.sessions.filter((s) => s.id !== sessionId);
      const totalWalkSeconds = sessions.reduce((acc, s) => acc + Math.max(0, s.durationSeconds || 0), 0);
      const distanceEntries = sessions.filter((s) => typeof s.distanceKm === 'number' && s.distanceKm > 0);
      const stepEntries = sessions.filter((s) => typeof s.steps === 'number' && s.steps > 0);
      return {
        ...h,
        walkingData: {
          ...h.walkingData,
          sessions,
          totalWalks: sessions.length,
          totalWalkSeconds,
          totalWalkMinutes: Math.round(totalWalkSeconds / 60),
          totalDistanceKm: distanceEntries.length
            ? distanceEntries.reduce((acc, s) => acc + (s.distanceKm as number), 0)
            : undefined,
          totalSteps: stepEntries.length ? stepEntries.reduce((acc, s) => acc + (s.steps as number), 0) : undefined
        }
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  updateWalkingTargets: (habitId, targets) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.walkingData) return h;
      return { ...h, walkingData: { ...h.walkingData, ...targets } };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  // Dedicated Quran App Actions
  logQuranSession: (habitId, sessionDraft) => {
    const todayStr = localDateKey();

    // Validate the surah reference before touching any state. An out-of-range
    // number rejects the whole operation: no session, no streak/completion
    // change, no XP and no total drift.
    const surahNumber = sessionDraft.surahNumber;
    const isValidSurah =
      Number.isInteger(surahNumber) && surahNumber >= 1 && surahNumber <= QURAN_SURAHS.length;
    if (!isValidSurah) {
      console.warn(`NUQTA: logQuranSession rejected an invalid surah number (${surahNumber}).`);
      return;
    }

    const targetHabit = get().habits.find((h) => h.id === habitId);
    const newSession: import('../types').QuranSessionLog = {
      id: 'qs-' + crypto.randomUUID().slice(0, 8),
      date: todayStr,
      linkedGoalId: sessionDraft.linkedGoalId || targetHabit?.linkedGoalId,
      ...sessionDraft
    };

    const updated = get().habits.map((h) => {
      if (h.id !== habitId) return h;
      const quran = h.quranData || {
        surahs: generateEmptyQuranSurahs(),
        sessions: [],
        revisionSchedule: {
          dailyWirdJuz: 1,
          revisionCycleDays: 7,
          currentReviewSurahs: [1, 114],
          targetDailyAyahs: 10,
          weeklyTargetRevisionMinutes: 120
        },
        totalAyahsMemorized: 0,
        totalSurahsCompleted: 0,
        totalMemorizationMinutes: 0,
        totalRevisionMinutes: 0,
        dailyTargetAyahs: 10,
        activeSurahNumber: 1
      };

      const surahMeta = getSurahMeta(surahNumber);

      // Update Surahs array. A valid surah that is not tracked yet is created
      // (upsert) so its memorisation is never silently dropped.
      let updatedSurahs = [...quran.surahs];
      const existingSurahIdx = updatedSurahs.findIndex((s) => s.surahNumber === surahNumber);
      const baseSurah: import('../types').SurahMemorizationState =
        existingSurahIdx >= 0
          ? updatedSurahs[existingSurahIdx]
          : { surahNumber, status: 'not_started', memorizedAyahsRanges: [], memorizedAyahsCount: 0 };

      let nextSurah: import('../types').SurahMemorizationState;
      if (sessionDraft.type === 'new_memorization') {
        const mergedRanges = mergeAyahRanges(baseSurah.memorizedAyahsRanges || [], {
          start: sessionDraft.ayahStart,
          end: sessionDraft.ayahEnd
        });
        const distinctCount = calculateDistinctAyahs(mergedRanges);
        const isDone = distinctCount >= surahMeta.totalAyahs;
        nextSurah = {
          ...baseSurah,
          memorizedAyahsRanges: mergedRanges,
          memorizedAyahsCount: distinctCount,
          status: isDone ? 'completed' : 'in_progress',
          lastReviewedDate: todayStr,
          masteryRating: sessionDraft.quality === 'excellent' ? 5 : sessionDraft.quality === 'very_good' ? 4 : 3,
          notes: sessionDraft.notes || baseSurah.notes
        };
      } else {
        // revision or recitation test
        nextSurah = {
          ...baseSurah,
          lastReviewedDate: todayStr,
          masteryRating: sessionDraft.quality === 'excellent' ? 5 : sessionDraft.quality === 'very_good' ? 4 : sessionDraft.quality === 'good' ? 3 : 2,
          status: sessionDraft.quality === 'needs_reinforcement' && baseSurah.status !== 'completed' ? 'needs_revision' : baseSurah.status
        };
      }

      if (existingSurahIdx >= 0) {
        updatedSurahs[existingSurahIdx] = nextSurah;
      } else {
        updatedSurahs = [...updatedSurahs, nextSurah];
      }

      // Recompute totals strictly without duplicate counting
      const updatedQuran: import('../types').QuranHabitData = recomputeQuranTotals({
        ...quran,
        surahs: updatedSurahs,
        sessions: [newSession, ...quran.sessions],
        activeSurahNumber: surahNumber
      });

      // Mark habit completed today
      const alreadyDone = h.completedDates.includes(todayStr);
      const completedDates = alreadyDone ? h.completedDates : [...h.completedDates, todayStr];
      const currentStreak = computeCurrentStreak({ ...h, completedDates }, todayStr);
      const longestStreak = Math.max(h.longestStreak, currentStreak);

      return {
        ...h,
        quranData: updatedQuran,
        completedDates,
        currentStreak,
        longestStreak
      };
    });

    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
    get().addXP(40);
    try {
      confetti({ particleCount: 50, spread: 70, origin: { y: 0.65 }, colors: ['#10b981', '#f59e0b', '#3b82f6'] });
    } catch {}
  },

  updateSurahStatus: (habitId, surahNumber, status, masteryRating) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.quranData) return h;
      const surahs = h.quranData.surahs.map((s) => {
        if (s.surahNumber !== surahNumber) return s;
        return {
          ...s,
          status,
          masteryRating: masteryRating || s.masteryRating,
          lastReviewedDate: localDateKey()
        };
      });
      const completedSurahs = surahs.filter((s) => s.status === 'completed').length;
      return {
        ...h,
        quranData: {
          ...h.quranData,
          surahs,
          totalSurahsCompleted: completedSurahs
        }
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  updateQuranRevisionSchedule: (habitId, schedule) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.quranData) return h;
      return {
        ...h,
        quranData: {
          ...h.quranData,
          revisionSchedule: {
            ...h.quranData.revisionSchedule,
            ...schedule
          }
        }
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  deleteQuranSession: (habitId, sessionId) => {
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.quranData) return h;
      return {
        ...h,
        quranData: recomputeQuranTotals({
          ...h.quranData,
          sessions: h.quranData.sessions.filter((s) => s.id !== sessionId)
        })
      };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
  },

  // GOAL ACTIONS
  createGoal: (goalDraft) => {
    const todayStr = localDateKey();
    const now = new Date().toISOString();
    const base: Goal = {
      id: 'g-' + crypto.randomUUID().slice(0, 8),
      title: goalDraft.title || 'Mastery Objective',
      description: goalDraft.description || '',
      category: goalDraft.category || 'career',
      priority: goalDraft.priority || 'medium',
      timeframe: goalDraft.timeframe || 'quarterly',
      startDate: goalDraft.startDate || todayStr,
      deadline: goalDraft.deadline,
      color: goalDraft.color || '#f59e0b',
      status: goalDraft.status || 'active',
      // A new goal starts honestly empty: no synthetic key result is invented for it.
      keyResults: goalDraft.keyResults || [],
      milestones: goalDraft.milestones || [],
      linkedTaskIds: goalDraft.linkedTaskIds || [],
      linkedHabitIds: goalDraft.linkedHabitIds || [],
      linkedBookIds: goalDraft.linkedBookIds || [],
      linkedArtProjectIds: goalDraft.linkedArtProjectIds || [],
      relationships: goalDraft.relationships,
      progressMode:
        goalDraft.progressMode ?? (goalDraft.manualProgressPercent !== undefined ? 'manual' : 'auto'),
      manualProgressPercent: goalDraft.manualProgressPercent,
      manualWeight: goalDraft.manualWeight,
      progressHistory: goalDraft.progressHistory || [],
      visionNotes: goalDraft.visionNotes || '',
      visionImages: goalDraft.visionImages || [],
      createdAt: now
    };
    const newGoal = migrateGoalRelationships(base, { now });

    const updated = [...get().goals, newGoal];
    NuqtaStorageEngine.saveGoals(updated);
    set({ goals: updated });

    syncSourceLegacyProjections(
      updated,
      { tasks: get().tasks, habits: get().habits, projects: get().projects, courses: get().courses },
      (partial) => set(partial)
    );
    get().addXP(40);
  },

  updateGoal: (id, updates) => {
    const now = new Date().toISOString();
    const before = get().goals.find((g) => g.id === id);
    let nextGoal: Goal | undefined = before ? { ...before, ...updates, updatedAt: now } : undefined;
    let linksChanged = false;
    if (nextGoal && before) {
      const reconciled = reconcileGoalLinkUpdates(nextGoal, updates, now);
      nextGoal = reconciled.goal;
      linksChanged = reconciled.linksChanged;

      const prevMode = before.progressMode ?? 'auto';
      const afterMode = nextGoal.progressMode ?? 'auto';
      if (before.status !== 'completed' && nextGoal.status === 'completed') {
        nextGoal = appendGoalProgressEvent(
          nextGoal,
          {
            type: 'goal_completed',
            summaryEn: `Goal marked completed: ${nextGoal.title}`,
            summaryAr: `وُسم الهدف كمكتمل: ${nextGoal.title}`
          },
          now
        );
      } else if (before.status === 'completed' && nextGoal.status !== 'completed') {
        nextGoal = appendGoalProgressEvent(
          nextGoal,
          {
            type: 'goal_reopened',
            summaryEn: `Goal reopened: ${nextGoal.title}`,
            summaryAr: `أُعيد فتح الهدف: ${nextGoal.title}`
          },
          now
        );
      }
      if (updates.progressMode !== undefined && afterMode !== prevMode) {
        nextGoal = appendGoalProgressEvent(
          nextGoal,
          {
            type: 'progress_mode_changed',
            summaryEn: `Progress mode changed: ${prevMode} → ${afterMode}`,
            summaryAr: `تغيّر نمط التقدم: ${prevMode} ← ${afterMode}`
          },
          now
        );
      }
      // Clearing is expressed as an explicit own property (`undefined`), so check presence
      // rather than truthiness — otherwise the value would clear silently with no event.
      const manualProgressProvided = Object.prototype.hasOwnProperty.call(updates, 'manualProgressPercent');
      if (manualProgressProvided && nextGoal.manualProgressPercent !== before.manualProgressPercent) {
        nextGoal = appendGoalProgressEvent(
          nextGoal,
          {
            type: 'manual_progress_changed',
            summaryEn:
              nextGoal.manualProgressPercent === undefined
                ? 'Manual progress cleared'
                : `Manual progress set to ${nextGoal.manualProgressPercent}%`,
            summaryAr:
              nextGoal.manualProgressPercent === undefined
                ? 'مُسح التقدم اليدوي'
                : `حُدد التقدم اليدوي عند ${nextGoal.manualProgressPercent}%`
          },
          now
        );
      }
      const manualWeightProvided = Object.prototype.hasOwnProperty.call(updates, 'manualWeight');
      if (manualWeightProvided && nextGoal.manualWeight !== before.manualWeight) {
        const share = nextGoal.manualWeight === undefined ? undefined : Math.round(nextGoal.manualWeight * 100);
        nextGoal = appendGoalProgressEvent(
          nextGoal,
          {
            type: 'manual_weight_changed',
            summaryEn:
              share === undefined
                ? 'Manual share cleared (default 50%)'
                : `Manual share set to ${share}% for hybrid progress`,
            summaryAr:
              share === undefined
                ? 'مُسحت حصة التقدم اليدوي (الافتراضي 50%)'
                : `حُددت حصة التقدم اليدوي عند ${share}% للنمط المختلط`
          },
          now
        );
      }
    }
    const updated = get().goals.map((g) => (g.id === id && nextGoal ? nextGoal : g));
    NuqtaStorageEngine.saveGoals(updated);
    set({ goals: updated });
    if (linksChanged) {
      syncSourceLegacyProjections(
        updated,
        { tasks: get().tasks, habits: get().habits, projects: get().projects, courses: get().courses },
        (partial) => set(partial)
      );
    }

    // Celebrate the transition into "completed" once, not every later edit.
    const after = updated.find((g) => g.id === id);
    if (before && after && before.status !== 'completed' && after.status === 'completed') {
      const isAr = get().profile.language === 'ar';
      const params = { title: after.title };
      const text = renderNotificationText('goal.completed', params, { title: after.title }, isAr);
      get().notify({
        category: 'goal',
        priority: 'high',
        title: text.title,
        body: text.body,
        route: { nav: 'goals', entityId: id },
        actionLabel: isAr ? 'افتح الهدف' : 'Open goal',
        dedupeKey: `goal:${id}:completed`,
        messageId: 'goal.completed',
        params
      });
    }
  },

  updateKeyResult: (goalId, krId, val) => {
    const now = new Date().toISOString();
    const updated = get().goals.map((g) => {
      if (g.id !== goalId) return g;
      const target = g.keyResults.find((kr) => kr.id === krId);
      const keyResults = g.keyResults.map((kr) =>
        kr.id === krId ? { ...kr, currentValue: val } : kr
      );
      if (!target || target.currentValue === val) {
        return { ...g, keyResults, updatedAt: now };
      }
      return appendGoalProgressEvent(
        { ...g, keyResults, updatedAt: now },
        {
          type: 'key_result_updated',
          entityTitle: target.title,
          summaryEn: `Key result updated: ${target.title} → ${val}${target.unit ? ` ${target.unit}` : ''}`,
          summaryAr: `حُدثت النتيجة الرئيسية: ${target.title} ← ${val}${target.unit ? ` ${target.unit}` : ''}`
        },
        now
      );
    });
    NuqtaStorageEngine.saveGoals(updated);
    set({ goals: updated });
    get().addXP(10);
  },

  addKeyResult: (goalId, kr) => {
    const now = new Date().toISOString();
    const newKr: KeyResult = {
      id: 'kr-' + crypto.randomUUID().slice(0, 6),
      ...kr
    };
    const updated = get().goals.map((g) => {
      if (g.id !== goalId) return g;
      return appendGoalProgressEvent(
        { ...g, keyResults: [...g.keyResults, newKr], updatedAt: now },
        {
          type: 'key_result_added',
          entityTitle: newKr.title,
          summaryEn: `Key result added: ${newKr.title}`,
          summaryAr: `أُضيفت نتيجة رئيسية: ${newKr.title}`
        },
        now
      );
    });
    NuqtaStorageEngine.saveGoals(updated);
    set({ goals: updated });
    get().addXP(15);
  },

  deleteKeyResult: (goalId, krId) => {
    const now = new Date().toISOString();
    const updated = get().goals.map((g) => {
      if (g.id !== goalId) return g;
      const target = g.keyResults.find((k) => k.id === krId);
      const next = { ...g, keyResults: g.keyResults.filter((k) => k.id !== krId), updatedAt: now };
      if (!target) return next;
      return appendGoalProgressEvent(
        next,
        {
          type: 'key_result_removed',
          entityTitle: target.title,
          summaryEn: `Key result removed: ${target.title}`,
          summaryAr: `أُزيلت النتيجة الرئيسية: ${target.title}`
        },
        now
      );
    });
    NuqtaStorageEngine.saveGoals(updated);
    set({ goals: updated });
  },

  addGoalMilestone: (goalId, milestone) => {
    const now = new Date().toISOString();
    const newMilestone: GoalMilestone = {
      id: 'ms-' + crypto.randomUUID().slice(0, 6),
      ...milestone
    };
    const updated = get().goals.map((g) => {
      if (g.id !== goalId) return g;
      return appendGoalProgressEvent(
        { ...g, milestones: [...(g.milestones || []), newMilestone], updatedAt: now },
        {
          type: 'milestone_added',
          entityTitle: newMilestone.title,
          summaryEn: `Milestone added: ${newMilestone.title}`,
          summaryAr: `أُضيفت محطة: ${newMilestone.title}`
        },
        now
      );
    });
    NuqtaStorageEngine.saveGoals(updated);
    set({ goals: updated });
    get().addXP(15);
  },

  toggleGoalMilestone: (goalId, milestoneId) => {
    const todayStr = localDateKey();
    const now = new Date().toISOString();
    const goal = get().goals.find((g) => g.id === goalId);
    const target = goal?.milestones?.find((ms) => ms.id === milestoneId);
    const markedComplete = !!target && !target.isCompleted;

    const updated = get().goals.map((g) => {
      if (g.id !== goalId) return g;
      const milestones = (g.milestones || []).map((ms) => {
        if (ms.id !== milestoneId) return ms;
        const isNowDone = !ms.isCompleted;
        return {
          ...ms,
          isCompleted: isNowDone,
          completedDate: isNowDone ? todayStr : undefined
        };
      });
      const next = { ...g, milestones, updatedAt: now };
      if (!target) return next;
      return appendGoalProgressEvent(
        next,
        markedComplete
          ? {
              type: 'milestone_completed',
              entityTitle: target.title,
              summaryEn: `Milestone completed: ${target.title}`,
              summaryAr: `اكتملت المحطة: ${target.title}`
            }
          : {
              type: 'milestone_reopened',
              entityTitle: target.title,
              summaryEn: `Milestone reopened: ${target.title}`,
              summaryAr: `أُعيد فتح المحطة: ${target.title}`
            },
        now
      );
    });
    NuqtaStorageEngine.saveGoals(updated);
    set({ goals: updated });
    get().addXP(25);
    try {
      confetti({ particleCount: 30, spread: 50, origin: { y: 0.7 } });
    } catch {}

    if (markedComplete && goal && target) {
      const params = { title: target.title, goal: goal.title };
      const text = renderNotificationText('goal.milestone', params, { title: target.title }, get().profile.language === 'ar');
      get().notify({
        category: 'goal',
        priority: 'normal',
        title: text.title,
        body: text.body,
        route: { nav: 'goals', entityId: goalId },
        actionLabel: get().profile.language === 'ar' ? 'افتح الهدف' : 'Open goal',
        // Re-completing the same milestone is a new event; each completion has its own key.
        dedupeKey: `goal:${goalId}:milestone:${milestoneId}:${todayStr}`,
        messageId: 'goal.milestone',
        params
      });
    }
  },

  deleteGoalMilestone: (goalId, milestoneId) => {
    const now = new Date().toISOString();
    const updated = get().goals.map((g) => {
      if (g.id !== goalId) return g;
      const target = (g.milestones || []).find((ms) => ms.id === milestoneId);
      const next = {
        ...g,
        milestones: (g.milestones || []).filter((ms) => ms.id !== milestoneId),
        updatedAt: now
      };
      if (!target) return next;
      return appendGoalProgressEvent(
        next,
        {
          type: 'milestone_removed',
          entityTitle: target.title,
          summaryEn: `Milestone removed: ${target.title}`,
          summaryAr: `أُزيلت المحطة: ${target.title}`
        },
        now
      );
    });
    NuqtaStorageEngine.saveGoals(updated);
    set({ goals: updated });
  },

  linkActivityToGoal: (goalId, type, activityId) => {
    // Legacy single-goal rule: a task or habit belongs to at most ONE goal. Linking it
    // to a new goal removes it from every other goal's list so it is never counted twice.
    // (`addGoalRelationship` is the multi-goal canonical API.)
    const now = new Date().toISOString();
    const title = findGoalSourceTitle(get(), type, activityId);
    const meta = GOAL_ENTITY_META[type];
    const updatedGoals = get().goals.map((g) => {
      if (g.id !== goalId) {
        if (type !== 'task' && type !== 'habit') return g;
        const rel = (g.relationships ?? []).find((r) => r.entityType === type && r.entityId === activityId);
        const legacyHas = ((type === 'task' ? g.linkedTaskIds : g.linkedHabitIds) ?? []).includes(activityId);
        if (!rel && !legacyHas) return g;
        const removed = removeGoalRelationshipFromGoal(
          g,
          rel?.id ?? relationshipIdFor(g.id, type, activityId),
          now
        );
        let next = removed.changed ? removed.goal : g;
        if (!removed.changed) {
          next =
            type === 'task'
              ? { ...g, linkedTaskIds: (g.linkedTaskIds ?? []).filter((id) => id !== activityId) }
              : { ...g, linkedHabitIds: (g.linkedHabitIds ?? []).filter((id) => id !== activityId) };
        }
        return appendGoalProgressEvent(
          next,
          {
            type: 'relationship_removed',
            entityType: type,
            entityId: activityId,
            entityTitle: title,
            summaryEn: `Unlinked ${meta.singularEn.toLowerCase()} from another goal: ${title}`,
            summaryAr: `أُزيل ربط ${meta.singularAr} من هدف آخر: ${title}`
          },
          now
        );
      }
      const added = addGoalRelationshipToGoal(g, { entityType: type, entityId: activityId }, now);
      let next = added.goal;
      if (added.added) {
        next = appendGoalProgressEvent(
          next,
          {
            type: 'relationship_added',
            entityType: type,
            entityId: activityId,
            entityTitle: title,
            summaryEn: `Linked ${meta.singularEn.toLowerCase()}: ${title} (weight 1, counts prior progress)`,
            summaryAr: `رُبط ${meta.singularAr}: ${title} (الوزن 1، يشمل التقدم السابق)`
          },
          now
        );
      }
      return { ...next, updatedAt: now };
    });
    NuqtaStorageEngine.saveGoals(updatedGoals);
    set({ goals: updatedGoals });

    // Link task or habit back if applicable
    if (type === 'task') {
      const updatedTasks = get().tasks.map((t) => (t.id === activityId ? { ...t, linkedGoalId: goalId } : t));
      NuqtaStorageEngine.saveTasks(updatedTasks);
      set({ tasks: updatedTasks });
    }
    if (type === 'habit') {
      const updatedHabits = get().habits.map((h) => (h.id === activityId ? { ...h, linkedGoalId: goalId } : h));
      NuqtaStorageEngine.saveHabits(updatedHabits);
      set({ habits: updatedHabits });
    }
    syncSourceLegacyProjections(
      updatedGoals,
      { tasks: get().tasks, habits: get().habits, projects: get().projects, courses: get().courses },
      (partial) => set(partial)
    );
  },

  unlinkActivityFromGoal: (goalId, type, activityId) => {
    const now = new Date().toISOString();
    const title = findGoalSourceTitle(get(), type, activityId);
    const meta = GOAL_ENTITY_META[type];
    let removedAny = false;
    const updatedGoals = get().goals.map((g) => {
      if (g.id !== goalId) return g;
      const rel = (g.relationships ?? []).find((r) => r.entityType === type && r.entityId === activityId);
      const legacyHas = (
        (type === 'task'
          ? g.linkedTaskIds
          : type === 'habit'
            ? g.linkedHabitIds
            : type === 'book'
              ? g.linkedBookIds
              : g.linkedArtProjectIds) ?? []
      ).includes(activityId);
      if (!rel && !legacyHas) return g;
      removedAny = true;
      const result = removeGoalRelationshipFromGoal(
        g,
        rel?.id ?? relationshipIdFor(g.id, type, activityId),
        now
      );
      let next = result.changed ? result.goal : g;
      if (!result.changed) {
        next =
          type === 'task'
            ? { ...g, linkedTaskIds: (g.linkedTaskIds ?? []).filter((id) => id !== activityId) }
            : type === 'habit'
              ? { ...g, linkedHabitIds: (g.linkedHabitIds ?? []).filter((id) => id !== activityId) }
              : type === 'book'
                ? { ...g, linkedBookIds: (g.linkedBookIds ?? []).filter((id) => id !== activityId) }
                : { ...g, linkedArtProjectIds: (g.linkedArtProjectIds ?? []).filter((id) => id !== activityId) };
      }
      return appendGoalProgressEvent(
        { ...next, updatedAt: now },
        {
          type: 'relationship_removed',
          entityType: type,
          entityId: activityId,
          entityTitle: title,
          summaryEn: `Unlinked ${meta.singularEn.toLowerCase()}: ${title}`,
          summaryAr: `أُزيل ربط ${meta.singularAr}: ${title}`
        },
        now
      );
    });
    if (removedAny) {
      NuqtaStorageEngine.saveGoals(updatedGoals);
      set({ goals: updatedGoals });
    }

    // CRITICAL: Unlinking ONLY clears the relation link. NEVER deletes the task, habit, book, or project!
    if (type === 'task') {
      const updatedTasks = get().tasks.map((t) => (t.id === activityId && t.linkedGoalId === goalId ? { ...t, linkedGoalId: undefined } : t));
      NuqtaStorageEngine.saveTasks(updatedTasks);
      set({ tasks: updatedTasks });
    }
    if (type === 'habit') {
      const updatedHabits = get().habits.map((h) => (h.id === activityId && h.linkedGoalId === goalId ? { ...h, linkedGoalId: undefined } : h));
      NuqtaStorageEngine.saveHabits(updatedHabits);
      set({ habits: updatedHabits });
    }
    if (removedAny) {
      syncSourceLegacyProjections(
        updatedGoals,
        { tasks: get().tasks, habits: get().habits, projects: get().projects, courses: get().courses },
        (partial) => set(partial)
      );
    }
  },

  addGoalRelationship: (goalId, draft) => {
    const now = new Date().toISOString();
    const goal = get().goals.find((g) => g.id === goalId);
    if (!goal) return { ok: false, error: 'goal_not_found' };
    const rawId = typeof draft.entityId === 'string' ? draft.entityId.trim() : '';
    if (!rawId) return { ok: false, error: 'invalid_entity' };
    if (!goalSourceExists(get(), draft.entityType, rawId)) return { ok: false, error: 'missing_source' };

    const result = addGoalRelationshipToGoal(goal, { ...draft, entityId: rawId }, now);
    if (!result.relationship) return { ok: false, error: result.error ?? 'invalid_entity' };
    if (!result.added) {
      if (result.goal !== goal) {
        const migratedGoals = get().goals.map((g) => (g.id === goalId ? result.goal : g));
        NuqtaStorageEngine.saveGoals(migratedGoals);
        set({ goals: migratedGoals });
        syncSourceLegacyProjections(
          migratedGoals,
          { tasks: get().tasks, habits: get().habits, projects: get().projects, courses: get().courses },
          (partial) => set(partial)
        );
      }
      return { ok: true, relationshipId: result.relationship.id, alreadyLinked: true };
    }

    const meta = GOAL_ENTITY_META[draft.entityType];
    const title = findGoalSourceTitle(get(), draft.entityType, rawId);
    const rel = result.relationship;
    const priorPolicy = rel.includePriorProgress ? 'counts prior progress' : 'counts progress after linking only';
    const priorPolicyAr = rel.includePriorProgress ? 'يشمل التقدم السابق' : 'يشمل التقدم بعد الربط فقط';
    const nextGoal = appendGoalProgressEvent(
      result.goal,
      {
        type: 'relationship_added',
        entityType: rel.entityType,
        entityId: rel.entityId,
        entityTitle: title,
        summaryEn: `Linked ${meta.singularEn.toLowerCase()}: ${title} (weight ${rel.weight}×, ${priorPolicy})`,
        summaryAr: `رُبط ${meta.singularAr}: ${title} (الوزن ${rel.weight}×، ${priorPolicyAr})`
      },
      now
    );
    const goals = get().goals.map((g) => (g.id === goalId ? nextGoal : g));
    NuqtaStorageEngine.saveGoals(goals);
    set({ goals });
    syncSourceLegacyProjections(
      goals,
      { tasks: get().tasks, habits: get().habits, projects: get().projects, courses: get().courses },
      (partial) => set(partial)
    );
    return { ok: true, relationshipId: rel.id };
  },

  updateGoalRelationship: (goalId, relationshipId, patch) => {
    const now = new Date().toISOString();
    const goal = get().goals.find((g) => g.id === goalId);
    if (!goal) return { ok: false, error: 'goal_not_found' };
    const result = updateGoalRelationshipInGoal(goal, relationshipId, patch, now);
    if (!result.relationship) return { ok: false, error: result.error ?? 'not_found' };
    if (result.error === 'invalid_weight' || result.error === 'invalid_mode') {
      return { ok: false, error: result.error };
    }
    if (!result.changed) {
      if (result.goal !== goal) {
        const migratedGoals = get().goals.map((g) => (g.id === goalId ? result.goal : g));
        NuqtaStorageEngine.saveGoals(migratedGoals);
        set({ goals: migratedGoals });
        syncSourceLegacyProjections(
          migratedGoals,
          { tasks: get().tasks, habits: get().habits, projects: get().projects, courses: get().courses },
          (partial) => set(partial)
        );
      }
      return { ok: true };
    }
    const rel = result.relationship;
    const title = findGoalSourceTitle(get(), rel.entityType, rel.entityId);
    const nextGoal = appendGoalProgressEvent(
      result.goal,
      {
        type: 'relationship_updated',
        entityType: rel.entityType,
        entityId: rel.entityId,
        entityTitle: title,
        summaryEn: `Link updated for ${title}: weight ${rel.weight}×, ${
          rel.contributionMode === 'weighted' ? 'weighted' : 'informational'
        }${rel.included ? '' : ', excluded from progress'}, ${
          rel.includePriorProgress ? 'counts prior progress' : 'counts progress after linking only'
        }`,
        summaryAr: `حُدث الربط لـ ${title}: الوزن ${rel.weight}×، ${
          rel.contributionMode === 'weighted' ? 'مرجّح' : 'معلوماتي'
        }${rel.included ? '' : '، مستبعد من التقدم'}، ${
          rel.includePriorProgress ? 'يشمل التقدم السابق' : 'يشمل التقدم بعد الربط فقط'
        }`
      },
      now
    );
    const goals = get().goals.map((g) => (g.id === goalId ? nextGoal : g));
    NuqtaStorageEngine.saveGoals(goals);
    set({ goals });
    syncSourceLegacyProjections(
      goals,
      { tasks: get().tasks, habits: get().habits, projects: get().projects, courses: get().courses },
      (partial) => set(partial)
    );
    return { ok: true };
  },

  removeGoalRelationship: (goalId, relationshipId) => {
    const now = new Date().toISOString();
    const goal = get().goals.find((g) => g.id === goalId);
    if (!goal) return { ok: false, error: 'goal_not_found' };
    const result = removeGoalRelationshipFromGoal(goal, relationshipId, now);
    if (!result.relationship) return { ok: false, error: 'not_found' };
    const rel = result.relationship;
    const meta = GOAL_ENTITY_META[rel.entityType];
    const title = findGoalSourceTitle(get(), rel.entityType, rel.entityId);
    const nextGoal = appendGoalProgressEvent(
      result.goal,
      {
        type: 'relationship_removed',
        entityType: rel.entityType,
        entityId: rel.entityId,
        entityTitle: title,
        summaryEn: `Unlinked ${meta.singularEn.toLowerCase()}: ${title}`,
        summaryAr: `أُزيل ربط ${meta.singularAr}: ${title}`
      },
      now
    );
    const goals = get().goals.map((g) => (g.id === goalId ? nextGoal : g));
    NuqtaStorageEngine.saveGoals(goals);
    set({ goals });
    syncSourceLegacyProjections(
      goals,
      { tasks: get().tasks, habits: get().habits, projects: get().projects, courses: get().courses },
      (partial) => set(partial)
    );
    return { ok: true };
  },

  setGoalProgressMode: (goalId, mode, manualPercent, manualWeight) => {
    if (mode !== 'auto' && mode !== 'manual' && mode !== 'hybrid') return;
    const now = new Date().toISOString();
    const goal = get().goals.find((g) => g.id === goalId);
    if (!goal) return;
    let next: Goal = { ...goal, progressMode: mode, updatedAt: now };
    const prevMode = goal.progressMode ?? 'auto';
    if (manualPercent !== undefined) {
      if (manualPercent === null) next.manualProgressPercent = undefined;
      else if (typeof manualPercent === 'number' && Number.isFinite(manualPercent)) {
        next.manualProgressPercent = clampProgressPercent(manualPercent);
      }
    }
    if (manualWeight !== undefined && typeof manualWeight === 'number' && Number.isFinite(manualWeight)) {
      next.manualWeight = clampRatio(manualWeight);
    }
    if (prevMode !== mode) {
      next = appendGoalProgressEvent(
        next,
        {
          type: 'progress_mode_changed',
          summaryEn: `Progress mode changed: ${prevMode} → ${mode}`,
          summaryAr: `تغيّر نمط التقدم: ${prevMode} ← ${mode}`
        },
        now
      );
    }
    if (next.manualProgressPercent !== goal.manualProgressPercent) {
      next = appendGoalProgressEvent(
        next,
        {
          type: 'manual_progress_changed',
          summaryEn:
            next.manualProgressPercent === undefined
              ? 'Manual progress cleared'
              : `Manual progress set to ${next.manualProgressPercent}%`,
          summaryAr:
            next.manualProgressPercent === undefined
              ? 'مُسح التقدم اليدوي'
              : `حُدد التقدم اليدوي عند ${next.manualProgressPercent}%`
        },
        now
      );
    }
    if (next.manualWeight !== goal.manualWeight && next.manualWeight !== undefined) {
      const share = Math.round(next.manualWeight * 100);
      next = appendGoalProgressEvent(
        next,
        {
          type: 'manual_weight_changed',
          summaryEn: `Manual share set to ${share}% for hybrid progress`,
          summaryAr: `حُددت حصة التقدم اليدوي عند ${share}% للنمط المختلط`
        },
        now
      );
    }
    const goals = get().goals.map((g) => (g.id === goalId ? next : g));
    NuqtaStorageEngine.saveGoals(goals);
    set({ goals });
  },

  setGoalManualProgress: (goalId, percent) => {
    const now = new Date().toISOString();
    const goal = get().goals.find((g) => g.id === goalId);
    if (!goal) return;
    if (percent !== null && (typeof percent !== 'number' || !Number.isFinite(percent))) return;
    const normalized = percent === null ? undefined : clampProgressPercent(percent);
    if (normalized === goal.manualProgressPercent) return;
    const next = appendGoalProgressEvent(
      { ...goal, manualProgressPercent: normalized, updatedAt: now },
      {
        type: 'manual_progress_changed',
        summaryEn:
          normalized === undefined ? 'Manual progress cleared' : `Manual progress set to ${normalized}%`,
        summaryAr:
          normalized === undefined ? 'مُسح التقدم اليدوي' : `حُدد التقدم اليدوي عند ${normalized}%`
      },
      now
    );
    const goals = get().goals.map((g) => (g.id === goalId ? next : g));
    NuqtaStorageEngine.saveGoals(goals);
    set({ goals });
  },

  setGoalManualWeight: (goalId, weight) => {
    if (typeof weight !== 'number' || !Number.isFinite(weight)) return;
    const now = new Date().toISOString();
    const goal = get().goals.find((g) => g.id === goalId);
    if (!goal) return;
    const normalized = clampRatio(weight);
    if (normalized === (goal.manualWeight ?? 0.5)) {
      if (goal.manualWeight !== undefined) return;
      // Materialise the default explicitly on first edit, without logging a no-op change.
    }
    const share = Math.round(normalized * 100);
    const changed = normalized !== (goal.manualWeight ?? 0.5);
    let next: Goal = { ...goal, manualWeight: normalized, updatedAt: now };
    if (changed) {
      next = appendGoalProgressEvent(
        next,
        {
          type: 'manual_weight_changed',
          summaryEn: `Manual share set to ${share}% for hybrid progress`,
          summaryAr: `حُددت حصة التقدم اليدوي عند ${share}% للنمط المختلط`
        },
        now
      );
    }
    const goals = get().goals.map((g) => (g.id === goalId ? next : g));
    NuqtaStorageEngine.saveGoals(goals);
    set({ goals });
  },

  deleteGoal: (id) => {
    const now = new Date().toISOString();
    const updated = get().goals.filter((g) => g.id !== id);
    NuqtaStorageEngine.saveGoals(updated);

    // Do not leave dangling references to a goal that no longer exists. This
    // covers top-level tasks/habits AND the nested studio records (books, reading
    // sessions, artwork pieces, art projects, Quran/workout sessions) that copied
    // the goal id from their parent habit, plus projects and imported courses.
    const clear = <T extends { linkedGoalId?: string }>(items: T[]): T[] =>
      items.map((it) => (it.linkedGoalId === id ? { ...it, linkedGoalId: undefined } : it));
    const tasks = clear(get().tasks);
    const habits = clearNestedGoalLinks(clear(get().habits), id);
    NuqtaStorageEngine.saveTasks(tasks);
    NuqtaStorageEngine.saveHabits(habits);

    let projectsChanged = false;
    const projects = get().projects.map((p) => {
      if (!(p.goalIds ?? []).includes(id)) return p;
      projectsChanged = true;
      return { ...p, goalIds: (p.goalIds ?? []).filter((gid) => gid !== id), updatedAt: now };
    });
    if (projectsChanged) NuqtaStorageEngine.saveProjects(projects);

    let coursesChanged = false;
    const courses = get().courses.map((c) => {
      if (c.linkedGoalId !== id) return c;
      coursesChanged = true;
      return { ...c, linkedGoalId: undefined };
    });
    if (coursesChanged) NuqtaStorageEngine.saveCourses(courses);

    set({
      goals: updated,
      tasks,
      habits,
      ...(projectsChanged ? { projects } : {}),
      ...(coursesChanged ? { courses } : {})
    });
  },

  // PROJECT ACTIONS
  createProject: (draft) => {
    const now = new Date().toISOString();
    const isAr = get().profile.language === 'ar';
    const project: Project = {
      id: projectId('prj'),
      title: draft.title?.trim() || (isAr ? 'مشروع جديد' : 'New project'),
      description: draft.description,
      status: draft.status || 'active',
      category: draft.category,
      purpose: draft.purpose,
      desiredOutcome: draft.desiredOutcome,
      definitionOfDone: draft.definitionOfDone,
      goalIds: draft.goalIds || [],
      startDate: draft.startDate,
      targetDate: draft.targetDate,
      phases: draft.phases || [],
      steps: draft.steps || [],
      notes: draft.notes || [],
      resources: draft.resources || [],
      manualProgress: draft.manualProgress,
      blockers: draft.blockers,
      healthNote: draft.healthNote,
      activity: [
        {
          id: projectId('pa'),
          type: 'project_created',
          timestamp: now,
          summary: isAr ? 'أُنشئ المشروع' : 'Project created'
        }
      ],
      createdAt: now,
      updatedAt: now,
      lastMeaningfulUpdateAt: now
    };
    const updated = [...get().projects, project];
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });

    if (project.goalIds.length > 0) {
      let goals = get().goals;
      for (const goalId of project.goalIds) {
        const target = goals.find((g) => g.id === goalId);
        if (!target) continue;
        const added = addGoalRelationshipToGoal(target, { entityType: 'project', entityId: project.id }, now);
        let next = added.goal;
        if (added.added) {
          next = appendGoalProgressEvent(
            next,
            {
              type: 'relationship_added',
              entityType: 'project',
              entityId: project.id,
              entityTitle: project.title,
              summaryEn: `Linked project: ${project.title} (weight 1, counts prior progress)`,
              summaryAr: `رُبط المشروع: ${project.title} (الوزن 1، يشمل التقدم السابق)`
            },
            now
          );
        }
        goals = goals.map((g) => (g.id === goalId ? next : g));
      }
      if (goals !== get().goals) {
        NuqtaStorageEngine.saveGoals(goals);
        set({ goals });
      }
      syncSourceLegacyProjections(
        goals,
        { tasks: get().tasks, habits: get().habits, projects: updated, courses: get().courses },
        (partial) => set(partial)
      );
    }
    return get().projects.find((p) => p.id === project.id) ?? project;
  },

  updateProject: (id, updates) => {
    const now = new Date().toISOString();
    const before = get().projects.find((p) => p.id === id);
    let goalsChanged = false;
    if (before && updates.goalIds !== undefined) {
      const desired = new Set(updates.goalIds);
      let goals = get().goals;
      for (const goal of get().goals) {
        const rel = (goal.relationships ?? []).find(
          (r) => r.entityType === 'project' && r.entityId === id
        );
        if (desired.has(goal.id) && !rel) {
          const added = addGoalRelationshipToGoal(goal, { entityType: 'project', entityId: id }, now);
          let next = added.goal;
          if (added.added) {
            next = appendGoalProgressEvent(
              next,
              {
                type: 'relationship_added',
                entityType: 'project',
                entityId: id,
                entityTitle: before.title,
                summaryEn: `Linked project: ${before.title} (weight 1, counts prior progress)`,
                summaryAr: `رُبط المشروع: ${before.title} (الوزن 1، يشمل التقدم السابق)`
              },
              now
            );
          }
          goals = goals.map((g) => (g.id === goal.id ? next : g));
          goalsChanged = true;
        } else if (!desired.has(goal.id) && rel) {
          const removed = removeGoalRelationshipFromGoal(goal, rel.id, now);
          if (removed.changed && removed.goal) {
            const next = appendGoalProgressEvent(
              removed.goal,
              {
                type: 'relationship_removed',
                entityType: 'project',
                entityId: id,
                entityTitle: before.title,
                summaryEn: `Unlinked project: ${before.title}`,
                summaryAr: `أُزيل ربط المشروع: ${before.title}`
              },
              now
            );
            goals = goals.map((g) => (g.id === goal.id ? next : g));
            goalsChanged = true;
          }
        }
      }
      if (goalsChanged) {
        NuqtaStorageEngine.saveGoals(goals);
        set({ goals });
      }
    }
    const updated = get().projects.map((p) =>
      p.id === id ? { ...p, ...updates, id: p.id, updatedAt: now } : p
    );
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
    if (goalsChanged) {
      syncSourceLegacyProjections(
        get().goals,
        { tasks: get().tasks, habits: get().habits, projects: updated, courses: get().courses },
        (partial) => set(partial)
      );
    }
  },

  setProjectStatus: (id, status) => {
    const now = new Date().toISOString();
    const isAr = get().profile.language === 'ar';
    const before = get().projects.find((p) => p.id === id);
    const updated = get().projects.map((p) => {
      if (p.id !== id) return p;
      const next = applyStatus(p, status, now);
      const type: ProjectActivityType =
        status === 'completed' ? 'project_completed' : p.status === 'completed' ? 'project_reopened' : 'status_changed';
      return recordActivity(next, type, `${isAr ? 'الحالة' : 'Status'}: ${projectStatusLabel(status, isAr)}`, now);
    });
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });

    if (before && before.status !== status) {
      if (status === 'completed') {
        const goals = appendGoalEventForSource(
          get().goals,
          { entityType: 'project', entityId: id, title: before.title },
          {
            type: 'source_completed',
            summaryEn: `Project completed: ${before.title}`,
            summaryAr: `اكتمل المشروع: ${before.title}`
          },
          now
        );
        if (goals !== get().goals) {
          NuqtaStorageEngine.saveGoals(goals);
          set({ goals });
        }
      } else if (before.status === 'completed') {
        const goals = appendGoalEventForSource(
          get().goals,
          { entityType: 'project', entityId: id, title: before.title },
          {
            type: 'source_reopened',
            summaryEn: `Project reopened: ${before.title}`,
            summaryAr: `أُعيد فتح المشروع: ${before.title}`
          },
          now
        );
        if (goals !== get().goals) {
          NuqtaStorageEngine.saveGoals(goals);
          set({ goals });
        }
      }
    }
  },

  deleteProject: (id) => {
    const target = get().projects.find((p) => p.id === id);
    const updated = get().projects.filter((p) => p.id !== id);
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });

    // Tasks that executed the project are detached, never deleted: the work still
    // happened, and destroying a record because its container was removed would lose
    // history the user never asked to lose.
    const tasks = get().tasks.map((t) =>
      t.projectId === id ? { ...t, projectId: undefined, projectStepId: undefined } : t
    );
    NuqtaStorageEngine.saveTasks(tasks);
    set({ tasks });

    const phases = target?.phases ?? [];
    const phaseIds = phases.map((ph) => ph.id);
    const updatedGoals = pruneGoalRelationIds(
      get().goals,
      { projectIds: [id], projectPhaseIds: phaseIds },
      undefined,
      {
        project: titleMap([id, target?.title]),
        projectPhase: titleMap(
          ...phases.map((ph): [string, string | undefined] => [ph.id, `${ph.title} · ${target?.title ?? ''}`])
        )
      }
    );
    if (updatedGoals !== get().goals) {
      NuqtaStorageEngine.saveGoals(updatedGoals);
      set({ goals: updatedGoals });
    }
  },

  setProjectManualProgress: (id, ratio) => {
    const now = new Date().toISOString();
    const updated = get().projects.map((p) =>
      p.id === id
        ? {
            ...p,
            manualProgress:
              ratio === null || !Number.isFinite(ratio) ? undefined : Math.min(1, Math.max(0, ratio)),
            updatedAt: now
          }
        : p
    );
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
  },

  addProjectPhase: (projectIdValue, input) => {
    const now = new Date().toISOString();
    const isAr = get().profile.language === 'ar';
    const updated = get().projects.map((p) => {
      if (p.id !== projectIdValue) return p;
      const { project, phase } = addPhase(p, input, now);
      return recordActivity(
        project,
        'phase_added',
        isAr ? `أُضيفت مرحلة: ${phase.title}` : `Phase added: ${phase.title}`,
        now,
        phase.id
      );
    });
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
  },

  updateProjectPhase: (projectIdValue, phaseId, updates) => {
    const now = new Date().toISOString();
    const updated = get().projects.map((p) =>
      p.id === projectIdValue
        ? {
            ...p,
            phases: p.phases.map((ph) => (ph.id === phaseId ? { ...ph, ...updates, id: ph.id } : ph)),
            updatedAt: now
          }
        : p
    );
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
  },

  deleteProjectPhase: (projectIdValue, phaseId) => {
    const now = new Date().toISOString();
    const projectBefore = get().projects.find((p) => p.id === projectIdValue);
    const phaseBefore = projectBefore?.phases.find((ph) => ph.id === phaseId);
    const updated = get().projects.map((p) =>
      p.id === projectIdValue ? deletePhase(p, phaseId, now) : p
    );
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });

    const updatedGoals = pruneGoalRelationIds(get().goals, { projectPhaseIds: [phaseId] }, undefined, {
      projectPhase: titleMap([phaseId, phaseBefore ? `${phaseBefore.title} · ${projectBefore?.title ?? ''}` : undefined])
    });
    if (updatedGoals !== get().goals) {
      NuqtaStorageEngine.saveGoals(updatedGoals);
      set({ goals: updatedGoals });
    }
  },

  toggleProjectPhaseCompletion: (projectIdValue, phaseId) => {
    const now = new Date().toISOString();
    const isAr = get().profile.language === 'ar';
    const projectBefore = get().projects.find((p) => p.id === projectIdValue);
    const phaseBefore = projectBefore?.phases.find((ph) => ph.id === phaseId);
    const completingPhase = !!phaseBefore && !phaseBefore.completedAt;
    const updated = get().projects.map((p) => {
      if (p.id !== projectIdValue) return p;
      const target = p.phases.find((ph) => ph.id === phaseId);
      if (!target) return p;
      const completing = !target.completedAt;
      const next = togglePhaseCompletion(p, phaseId, now);
      return recordActivity(
        next,
        completing ? 'phase_completed' : 'phase_reopened',
        completing
          ? isAr
            ? `اكتملت مرحلة: ${target.title}`
            : `Phase completed: ${target.title}`
          : isAr
            ? `أُعيد فتح مرحلة: ${target.title}`
            : `Phase reopened: ${target.title}`,
        now,
        phaseId
      );
    });
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });

    if (projectBefore && phaseBefore) {
      const event = completingPhase
        ? {
            type: 'source_completed' as const,
            summaryEn: `Phase completed: ${phaseBefore.title} (${projectBefore.title})`,
            summaryAr: `اكتملت المرحلة: ${phaseBefore.title} (${projectBefore.title})`
          }
        : {
            type: 'source_reopened' as const,
            summaryEn: `Phase reopened: ${phaseBefore.title} (${projectBefore.title})`,
            summaryAr: `أُعيد فتح المرحلة: ${phaseBefore.title} (${projectBefore.title})`
          };
      let goals = appendGoalEventForSource(
        get().goals,
        {
          entityType: 'projectPhase',
          entityId: phaseId,
          title: `${phaseBefore.title} · ${projectBefore.title}`
        },
        event,
        now
      );
      goals = appendGoalEventForSource(
        goals,
        { entityType: 'project', entityId: projectBefore.id, title: projectBefore.title },
        event,
        now
      );
      if (goals !== get().goals) {
        NuqtaStorageEngine.saveGoals(goals);
        set({ goals });
      }
    }
  },

  addProjectStep: (projectIdValue, input) => {
    const now = new Date().toISOString();
    const isAr = get().profile.language === 'ar';
    const updated = get().projects.map((p) => {
      if (p.id !== projectIdValue) return p;
      const { project, step } = addStep(p, input, now);
      return recordActivity(
        project,
        'step_added',
        isAr ? `أُضيفت خطوة: ${step.title}` : `Step added: ${step.title}`,
        now,
        step.id
      );
    });
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
  },

  updateProjectStep: (projectIdValue, stepId, updates) => {
    const now = new Date().toISOString();
    const updated = get().projects.map((p) =>
      p.id === projectIdValue
        ? {
            ...p,
            steps: p.steps.map((s) => (s.id === stepId ? { ...s, ...updates, id: s.id, updatedAt: now } : s)),
            updatedAt: now
          }
        : p
    );
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
  },

  deleteProjectStep: (projectIdValue, stepId) => {
    const now = new Date().toISOString();
    const updated = get().projects.map((p) =>
      p.id === projectIdValue ? deleteStep(p, stepId, now) : p
    );
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });

    // A task that named this step keeps existing; only the step pointer is cleared.
    const tasks = get().tasks.map((t) => (t.projectStepId === stepId ? { ...t, projectStepId: undefined } : t));
    NuqtaStorageEngine.saveTasks(tasks);
    set({ tasks });
  },

  setProjectStepStatus: (projectIdValue, stepId, status) => {
    const now = new Date().toISOString();
    const isAr = get().profile.language === 'ar';
    const projectBefore = get().projects.find((p) => p.id === projectIdValue);
    const stepBefore = projectBefore?.steps.find((s) => s.id === stepId);
    const updated = get().projects.map((p) => {
      if (p.id !== projectIdValue) return p;
      const target = p.steps.find((s) => s.id === stepId);
      if (!target) return p;
      const next = setStepStatus(p, stepId, status, now);
      const type: ProjectActivityType =
        status === 'done' ? 'step_completed' : status === 'blocked' ? 'step_blocked' : 'step_reopened';
      return recordActivity(
        next,
        type,
        status === 'done'
          ? isAr
            ? `أُنجزت خطوة: ${target.title}`
            : `Step completed: ${target.title}`
          : status === 'blocked'
            ? isAr
              ? `تعطّلت خطوة: ${target.title}`
              : `Step blocked: ${target.title}`
            : isAr
              ? `أُعيد فتح خطوة: ${target.title}`
              : `Step reopened: ${target.title}`,
        now,
        stepId
      );
    });
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });

    if (projectBefore && stepBefore && stepBefore.status !== status) {
      const completed = status === 'done';
      const reopened = stepBefore.status === 'done';
      if (completed || reopened) {
        const goals = appendGoalEventForSource(
          get().goals,
          {
            entityType: 'project',
            entityId: projectBefore.id,
            title: `${stepBefore.title} · ${projectBefore.title}`
          },
          completed
            ? {
                type: 'source_completed',
                summaryEn: `Step completed: ${stepBefore.title} (${projectBefore.title})`,
                summaryAr: `أُنجزت الخطوة: ${stepBefore.title} (${projectBefore.title})`
              }
            : {
                type: 'source_reopened',
                summaryEn: `Step reopened: ${stepBefore.title} (${projectBefore.title})`,
                summaryAr: `أُعيد فتح الخطوة: ${stepBefore.title} (${projectBefore.title})`
              },
          now
        );
        if (goals !== get().goals) {
          NuqtaStorageEngine.saveGoals(goals);
          set({ goals });
        }
      }
    }
  },

  moveProjectStep: (projectIdValue, stepId, direction) => {
    const now = new Date().toISOString();
    const updated = get().projects.map((p) =>
      p.id === projectIdValue ? moveStep(p, stepId, direction, now) : p
    );
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
  },

  addProjectNote: (projectIdValue, input) => {
    const now = new Date().toISOString();
    const isAr = get().profile.language === 'ar';
    const updated = get().projects.map((p) => {
      if (p.id !== projectIdValue) return p;
      const { project, note } = addNote(p, input, now);
      const isDecision = note.kind === 'decision';
      return recordActivity(
        project,
        isDecision ? 'decision_recorded' : 'note_added',
        isDecision ? (isAr ? 'سُجّل قرار' : 'Decision recorded') : isAr ? 'أُضيفت ملاحظة' : 'Note added',
        now,
        note.id
      );
    });
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
  },

  updateProjectNote: (projectIdValue, noteId, updates) => {
    const now = new Date().toISOString();
    const updated = get().projects.map((p) =>
      p.id === projectIdValue
        ? {
            ...p,
            notes: p.notes.map((n) => (n.id === noteId ? { ...n, ...updates, id: n.id, updatedAt: now } : n)),
            updatedAt: now
          }
        : p
    );
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
  },

  deleteProjectNote: (projectIdValue, noteId) => {
    const now = new Date().toISOString();
    const updated = get().projects.map((p) =>
      p.id === projectIdValue ? deleteNote(p, noteId, now) : p
    );
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
  },

  convertProjectNoteToStep: (projectIdValue, noteId) => {
    const now = new Date().toISOString();
    const isAr = get().profile.language === 'ar';
    const existing = get().projects.find((p) => p.id === projectIdValue);
    const note = existing?.notes.find((n) => n.id === noteId);
    if (!existing || !note || note.convertedToStepId) return;

    const title = note.title?.trim() || note.body.slice(0, 80);
    const updated = get().projects.map((p) => {
      if (p.id !== projectIdValue) return p;
      const { project, step } = addStep(p, { title, description: note.body, phaseId: note.phaseId }, now);
      const withTrace = markNoteConvertedToStep(project, noteId, step.id, now);
      return recordActivity(
        withTrace,
        'step_added',
        isAr ? `حُوّلت فكرة إلى خطوة: ${step.title}` : `Idea became a step: ${step.title}`,
        now,
        step.id
      );
    });
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
  },

  convertProjectNoteToTask: (projectIdValue, noteId) => {
    const now = new Date().toISOString();
    const isAr = get().profile.language === 'ar';
    const existing = get().projects.find((p) => p.id === projectIdValue);
    const note = existing?.notes.find((n) => n.id === noteId);
    if (!existing || !note || note.convertedToTaskId) return;

    const task: Task = {
      id: 't-' + crypto.randomUUID().slice(0, 8),
      title: note.title?.trim() || note.body.slice(0, 80),
      notes: note.body,
      priority: 2,
      isTopThree: false,
      status: 'todo',
      tags: [],
      subtasks: [],
      projectId: projectIdValue,
      createdAt: now,
      updatedAt: now
    };
    const tasks = [...get().tasks, task];
    NuqtaStorageEngine.saveTasks(tasks);
    set({ tasks });

    const updated = get().projects.map((p) => {
      if (p.id !== projectIdValue) return p;
      const withTrace = markNoteConvertedToTask(p, noteId, task.id, now);
      return recordActivity(
        withTrace,
        'task_linked',
        isAr ? `حُوّلت فكرة إلى مهمة: ${task.title}` : `Idea became a task: ${task.title}`,
        now,
        task.id
      );
    });
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
  },

  addProjectResource: (projectIdValue, input) => {
    const now = new Date().toISOString();
    const updated = get().projects.map((p) =>
      p.id === projectIdValue ? addResource(p, input, now).project : p
    );
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
  },

  deleteProjectResource: (projectIdValue, resourceId) => {
    const now = new Date().toISOString();
    const updated = get().projects.map((p) =>
      p.id === projectIdValue ? deleteResource(p, resourceId, now) : p
    );
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
  },

  linkProjectToGoal: (projectIdValue, goalId) => {
    const now = new Date().toISOString();
    const isAr = get().profile.language === 'ar';
    const projectBefore = get().projects.find((p) => p.id === projectIdValue);
    const goal = get().goals.find((g) => g.id === goalId);

    if (goal && projectBefore) {
      const added = addGoalRelationshipToGoal(goal, { entityType: 'project', entityId: projectIdValue }, now);
      if (added.added) {
        const nextGoal = appendGoalProgressEvent(
          added.goal,
          {
            type: 'relationship_added',
            entityType: 'project',
            entityId: projectIdValue,
            entityTitle: projectBefore.title,
            summaryEn: `Linked project: ${projectBefore.title} (weight 1, counts prior progress)`,
            summaryAr: `رُبط المشروع: ${projectBefore.title} (الوزن 1، يشمل التقدم السابق)`
          },
          now
        );
        const goals = get().goals.map((g) => (g.id === goalId ? nextGoal : g));
        NuqtaStorageEngine.saveGoals(goals);
        set({ goals });
      }
    }

    const updated = get().projects.map((p) => {
      if (p.id !== projectIdValue) return p;
      const next = linkGoal(p, goalId, now);
      if (next === p) return p;
      return recordActivity(
        next,
        'goal_linked',
        isAr ? `رُبط بهدف: ${goal?.title ?? goalId}` : `Linked to goal: ${goal?.title ?? goalId}`,
        now,
        goalId
      );
    });
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
    syncSourceLegacyProjections(
      get().goals,
      { tasks: get().tasks, habits: get().habits, projects: updated, courses: get().courses },
      (partial) => set(partial)
    );
  },

  unlinkProjectFromGoal: (projectIdValue, goalId) => {
    const now = new Date().toISOString();
    const isAr = get().profile.language === 'ar';
    const projectBefore = get().projects.find((p) => p.id === projectIdValue);
    const goal = get().goals.find((g) => g.id === goalId);

    if (goal) {
      const rel = (goal.relationships ?? []).find(
        (r) => r.entityType === 'project' && r.entityId === projectIdValue
      );
      const legacyHas = (projectBefore?.goalIds ?? []).includes(goalId);
      if (rel || legacyHas) {
        const removed = removeGoalRelationshipFromGoal(
          goal,
          rel?.id ?? relationshipIdFor(goal.id, 'project', projectIdValue),
          now
        );
        let nextGoal = removed.changed ? removed.goal : goal;
        if (!removed.changed && legacyHas) {
          nextGoal = { ...goal, relationships: goal.relationships ?? [] };
        }
        nextGoal = appendGoalProgressEvent(
          nextGoal,
          {
            type: 'relationship_removed',
            entityType: 'project',
            entityId: projectIdValue,
            entityTitle: projectBefore?.title ?? projectIdValue,
            summaryEn: `Unlinked project: ${projectBefore?.title ?? projectIdValue}`,
            summaryAr: `أُزيل ربط المشروع: ${projectBefore?.title ?? projectIdValue}`
          },
          now
        );
        const goals = get().goals.map((g) => (g.id === goalId ? nextGoal : g));
        NuqtaStorageEngine.saveGoals(goals);
        set({ goals });
      }
    }

    const updated = get().projects.map((p) => {
      if (p.id !== projectIdValue) return p;
      const next = unlinkGoal(p, goalId, now);
      if (next === p) return p;
      return recordActivity(
        next,
        'goal_unlinked',
        isAr ? `فُصل عن هدف: ${goal?.title ?? goalId}` : `Unlinked from goal: ${goal?.title ?? goalId}`,
        now,
        goalId
      );
    });
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
    syncSourceLegacyProjections(
      get().goals,
      { tasks: get().tasks, habits: get().habits, projects: updated, courses: get().courses },
      (partial) => set(partial)
    );
  },

  linkTaskToProject: (taskId, projectIdValue, stepId) => {
    const now = new Date().toISOString();
    const isAr = get().profile.language === 'ar';
    const task = get().tasks.find((t) => t.id === taskId);
    if (!task) return;

    const tasks = get().tasks.map((t) =>
      t.id === taskId ? { ...t, projectId: projectIdValue, projectStepId: stepId, updatedAt: now } : t
    );
    NuqtaStorageEngine.saveTasks(tasks);
    set({ tasks });

    const updated = get().projects.map((p) => {
      if (p.id !== projectIdValue) return p;
      const next = stepId ? attachTaskToStep(p, stepId, taskId, now) : { ...p, updatedAt: now };
      return recordActivity(
        next,
        'task_linked',
        isAr ? `رُبطت مهمة: ${task.title}` : `Task linked: ${task.title}`,
        now,
        taskId
      );
    });
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
  },

  unlinkTaskFromProject: (taskId) => {
    const now = new Date().toISOString();
    const task = get().tasks.find((t) => t.id === taskId);
    const projectIdValue = task?.projectId;
    if (!projectIdValue) return;

    const tasks = get().tasks.map((t) =>
      t.id === taskId ? { ...t, projectId: undefined, projectStepId: undefined, updatedAt: now } : t
    );
    NuqtaStorageEngine.saveTasks(tasks);
    set({ tasks });

    const updated = get().projects.map((p) =>
      p.id === projectIdValue ? detachTaskFromSteps(p, taskId, now) : p
    );
    NuqtaStorageEngine.saveProjects(updated);
    set({ projects: updated });
  },

  // FOCUS ACTIONS
  logFocusSession: (sessionDraft) => {
    const newSession: FocusSession = {
      id: 'fs-' + crypto.randomUUID().slice(0, 8),
      ...sessionDraft,
      completedAt: new Date().toISOString()
    };

    const updated = [newSession, ...get().focusSessions];
    NuqtaStorageEngine.saveFocusSessions(updated);
    set({ focusSessions: updated });
    get().addXP(sessionDraft.durationMinutes * 2);

    const isAr = get().profile.language === 'ar';
    const params = { minutes: sessionDraft.durationMinutes };
    const text = renderNotificationText('focus.complete', params, { title: '' }, isAr);
    get().notify({
      category: 'focus',
      priority: 'low',
      title: text.title,
      body: text.body,
      route: { nav: 'focus' },
      actionLabel: isAr ? 'افتح التركيز' : 'Open focus',
      // One notification per completed session; the session id makes it unique.
      dedupeKey: `focus:session:${newSession.id}`,
      messageId: 'focus.complete',
      params
    });
    return newSession.id;
  },

  updateFocusSession: (id, updates) => {
    const focusSessions = get().focusSessions.map((session) => session.id === id ? { ...session, ...updates } : session);
    NuqtaStorageEngine.saveFocusSessions(focusSessions);
    set({ focusSessions });
  },

  // HEALTH ACTIONS
  updateTodayHealth: (updates) => {
    const todayStr = localDateKey();
    const current = get().healthMetrics[todayStr] ?? emptyHealthRecord(todayStr);

    const updatedRecord = { ...current, ...updates };
    const allMetrics = { ...get().healthMetrics, [todayStr]: updatedRecord };
    NuqtaStorageEngine.saveHealthMetrics(allMetrics);

    const energy = computeDailyEnergyScore(updatedRecord, get().tasks);
    set({ healthMetrics: allMetrics, energyScore: energy });
  },

  addHydration: (amountMl) => {
    const todayStr = localDateKey();
    const current = get().healthMetrics[todayStr] ?? emptyHealthRecord(todayStr);

    const nextHydration = (current.hydrationMl || 0) + amountMl;
    get().updateTodayHealth({ hydrationMl: nextHydration });
  },

  // FINANCE ACTIONS
  addExpense: (expenseDraft) => {
    const newExpense: ExpenseRecord = {
      id: 'exp-' + crypto.randomUUID().slice(0, 8),
      ...expenseDraft
    };
    const updated = [newExpense, ...get().expenses];
    NuqtaStorageEngine.saveExpenses(updated);
    set({ expenses: updated });
    get().addXP(10);
  },

  deleteExpense: (id) => {
    const updated = get().expenses.filter((e) => e.id !== id);
    NuqtaStorageEngine.saveExpenses(updated);
    set({ expenses: updated });
  },

  updateSavingsGoal: (id, amountToAdd) => {
    const before = get().savingsGoals.find((sg) => sg.id === id);
    const updated = get().savingsGoals.map((sg) =>
      sg.id === id ? { ...sg, currentAmount: sg.currentAmount + amountToAdd } : sg
    );
    NuqtaStorageEngine.saveSavingsGoals(updated);
    set({ savingsGoals: updated });
    get().addXP(20);

    // Notify only on the crossing, not on every deposit that happens to sit above target.
    const after = updated.find((sg) => sg.id === id);
    if (before && after && before.currentAmount < after.targetAmount && after.currentAmount >= after.targetAmount) {
      const isAr = get().profile.language === 'ar';
      const params = { title: after.title };
      const text = renderNotificationText('finance.savings', params, { title: after.title }, isAr);
      get().notify({
        category: 'finance',
        priority: 'normal',
        title: text.title,
        body: text.body,
        route: { nav: 'finance' },
        actionLabel: isAr ? 'افتح المال' : 'Open money',
        dedupeKey: `finance:savings:${id}:reached`,
        messageId: 'finance.savings',
        params
      });
    }
  },

  addSavingsGoal: (goalDraft) => {
    const newGoal: SavingsGoal = {
      id: 'sg-' + crypto.randomUUID().slice(0, 8),
      ...goalDraft
    };
    const updated = [...get().savingsGoals, newGoal];
    NuqtaStorageEngine.saveSavingsGoals(updated);
    set({ savingsGoals: updated });
  },

  // JOURNAL ACTIONS
  saveJournalEntry: (entryDraft) => {
    const newEntry: JournalEntry = {
      id: 'j-' + crypto.randomUUID().slice(0, 8),
      ...entryDraft,
      createdAt: new Date().toISOString()
    };
    const updated = [newEntry, ...get().journalEntries];
    NuqtaStorageEngine.saveJournalEntries(updated);
    set({ journalEntries: updated });
    get().addXP(35);
  },

  // WRITING STUDIO ACTIONS
  createJournalDocument: (input = {}) => {
    const state = get();
    const now = new Date().toISOString();
    const baseTitle = input.dailyDate ? dailyNoteTitle(input.dailyDate) : input.title?.trim() || 'Untitled';
    const title = uniqueDocumentTitle(state.journalDocuments, baseTitle);
    const minOrder = state.journalDocuments.reduce((min, doc) => Math.min(min, doc.sortOrder), 0);
    const folderId = input.folderId && state.journalFolders.some((f) => f.id === input.folderId) ? input.folderId : null;
    const doc = createJournalDocument({
      ...input,
      title,
      folderId,
      sortOrder: minOrder - 1,
      createdAt: now,
      updatedAt: now
    });
    const next = [doc, ...state.journalDocuments];
    NuqtaStorageEngine.saveJournalDocuments(next);
    set({ journalDocuments: next });
    return doc;
  },

  saveJournalDocumentContent: (id, content, options) => {
    const state = get();
    const current = state.journalDocuments.find((doc) => doc.id === id);
    if (!current) return { ok: false, error: 'not_found' };
    if (current.content === content) {
      return { ok: true, updatedAt: current.updatedAt, title: current.title };
    }
    if (options?.expectedUpdatedAt && current.updatedAt !== options.expectedUpdatedAt) {
      return { ok: false, conflict: true, updatedAt: current.updatedAt };
    }
    const now = nextIsoTimestamp(current.updatedAt);
    const updated = refreshDocumentMeta(current, content, now);
    let docs = state.journalDocuments;
    if (updated.title !== current.title) {
      docs = rewriteLinksForRename(docs, id, current.title, updated.title);
    }
    const next = docs.map((doc) => (doc.id === id ? updated : doc));
    const saved = NuqtaStorageEngine.saveJournalDocuments(next);
    if (!saved) return { ok: false, error: 'write_failed' };
    set({ journalDocuments: next });
    return { ok: true, updatedAt: updated.updatedAt, title: updated.title };
  },

  renameJournalDocument: (id, title) => {
    const state = get();
    const current = state.journalDocuments.find((doc) => doc.id === id);
    if (!current) return false;
    const requested = title.trim();
    if (!requested) return false;
    const nextTitle = uniqueDocumentTitle(state.journalDocuments, requested, id);
    if (nextTitle === current.title) return true;
    const now = new Date().toISOString();
    let content = current.content;
    if (Object.prototype.hasOwnProperty.call(current.frontmatter, 'title')) {
      content = setFrontmatterField(content, 'title', nextTitle);
    }
    const updated = refreshDocumentMeta(current, content, now);
    updated.title = nextTitle;
    const rewritten = rewriteLinksForRename(state.journalDocuments, id, current.title, nextTitle);
    const next = rewritten.map((doc) => (doc.id === id ? updated : doc));
    const saved = NuqtaStorageEngine.saveJournalDocuments(next);
    if (!saved) return false;
    set({ journalDocuments: next });
    return true;
  },

  updateJournalDocumentMeta: (id, patch) => {
    const state = get();
    const current = state.journalDocuments.find((doc) => doc.id === id);
    if (!current) return false;
    const allowed: Partial<JournalDocument> = {};
    if (typeof patch.favorite === 'boolean') allowed.favorite = patch.favorite;
    if (typeof patch.pinned === 'boolean') allowed.pinned = patch.pinned;
    if (patch.direction) allowed.direction = patch.direction;
    if (patch.archivedAt === null || typeof patch.archivedAt === 'string') allowed.archivedAt = patch.archivedAt;
    if (patch.contentType === 'markdown' || patch.contentType === 'text') allowed.contentType = patch.contentType;
    if (patch.sourceFormat) allowed.sourceFormat = patch.sourceFormat;
    if (patch.externalFileMetadata !== undefined) allowed.externalFileMetadata = patch.externalFileMetadata;
    if (patch.importMetadata !== undefined) allowed.importMetadata = patch.importMetadata;
    const updated = { ...current, ...allowed };
    const next = state.journalDocuments.map((doc) => (doc.id === id ? updated : doc));
    const saved = NuqtaStorageEngine.saveJournalDocuments(next);
    if (!saved) return false;
    set({ journalDocuments: next });
    return true;
  },

  registerExternalJournalDocuments: (vaultName, entries) => {
    const state = get();
    const now = new Date().toISOString();
    let docs = [...state.journalDocuments];
    let folders = [...state.journalFolders];
    const created: Array<{ docId: string; relativePath: string }> = [];
    const skipped: Array<{ relativePath: string; reason: 'duplicate' | 'limit' }> = [];
    let foldersCreated = 0;
    let foldersChanged = false;
    for (const entry of entries) {
      if (created.length >= JOURNAL_CONTENT_LIMITS.maxDocumentsPerImport) {
        skipped.push({ relativePath: entry.relativePath, reason: 'limit' });
        continue;
      }
      const relativePath = entry.relativePath.replace(/\\/g, '/');
      const duplicate = docs.some(
        (doc) =>
          !doc.deletedAt &&
          doc.externalFileMetadata?.vaultName === vaultName &&
          doc.externalFileMetadata?.relativePath === relativePath
      );
      if (duplicate) {
        skipped.push({ relativePath, reason: 'duplicate' });
        continue;
      }
      let parentId: string | null = null;
      const pathParts = relativePath.split('/').filter(Boolean);
      pathParts.pop();
      for (const segment of pathParts) {
        const existing = folders.find(
          (folder) => (folder.parentId ?? null) === parentId && folder.name.toLowerCase() === segment.toLowerCase()
        );
        if (existing) {
          parentId = existing.id;
          continue;
        }
        const siblings = folders.filter((folder) => (folder.parentId ?? null) === parentId);
        const folder: JournalFolder = {
          id: journalId('folder'),
          name: segment.slice(0, 80),
          parentId,
          sortOrder: siblings.reduce((max, f) => Math.max(max, f.sortOrder), -1) + 1,
          createdAt: now,
          updatedAt: now
        };
        folders = [...folders, folder];
        foldersChanged = true;
        foldersCreated += 1;
        parentId = folder.id;
      }
      const title = uniqueDocumentTitle(docs, entry.title);
      const minOrder = docs.reduce((min, doc) => Math.min(min, doc.sortOrder), 0);
      const doc = createJournalDocument({
        title,
        content: entry.content,
        contentType: entry.contentType,
        sourceFormat: 'external-markdown',
        folderId: parentId,
        sortOrder: minOrder - 1,
        createdAt: now,
        updatedAt: now
      });
      doc.externalFileMetadata = entry.externalFileMetadata;
      docs = [doc, ...docs];
      created.push({ docId: doc.id, relativePath });
    }
    if (created.length === 0 && !foldersChanged) {
      return { created, skipped, foldersCreated, persisted: true };
    }
    const savedDocs = created.length > 0 ? NuqtaStorageEngine.saveJournalDocuments(docs) : true;
    const savedFolders = foldersChanged ? NuqtaStorageEngine.saveJournalFolders(folders) : true;
    set({ journalDocuments: docs, journalFolders: folders });
    return { created, skipped, foldersCreated, persisted: savedDocs && savedFolders };
  },

  moveJournalDocument: (id, folderId) => {
    const state = get();
    const current = state.journalDocuments.find((doc) => doc.id === id);
    if (!current) return false;
    const target = folderId && state.journalFolders.some((f) => f.id === folderId) ? folderId : null;
    if (current.folderId === target) return true;
    const next = state.journalDocuments.map((doc) => (doc.id === id ? { ...doc, folderId: target } : doc));
    const saved = NuqtaStorageEngine.saveJournalDocuments(next);
    if (!saved) return false;
    set({ journalDocuments: next });
    return true;
  },

  reorderJournalDocuments: (orderedIds) => {
    const state = get();
    const order = new Map(orderedIds.map((id, index) => [id, index]));
    let changed = false;
    const next = state.journalDocuments.map((doc) => {
      const index = order.get(doc.id);
      if (index === undefined || doc.sortOrder === index) return doc;
      changed = true;
      return { ...doc, sortOrder: index };
    });
    if (!changed) return true;
    const saved = NuqtaStorageEngine.saveJournalDocuments(next);
    if (!saved) return false;
    set({ journalDocuments: next });
    return true;
  },

  trashJournalDocument: (id) => {
    const state = get();
    const current = state.journalDocuments.find((doc) => doc.id === id);
    if (!current || current.deletedAt) return false;
    const next = state.journalDocuments.map((doc) =>
      doc.id === id ? { ...doc, deletedAt: new Date().toISOString() } : doc
    );
    const saved = NuqtaStorageEngine.saveJournalDocuments(next);
    if (!saved) return false;
    set({ journalDocuments: next });
    return true;
  },

  restoreJournalDocument: (id) => {
    const state = get();
    const current = state.journalDocuments.find((doc) => doc.id === id);
    if (!current || !current.deletedAt) return false;
    const title = uniqueDocumentTitle(state.journalDocuments, current.title, id);
    const folderId = current.folderId && state.journalFolders.some((f) => f.id === current.folderId) ? current.folderId : null;
    const next = state.journalDocuments.map((doc) =>
      doc.id === id ? { ...doc, deletedAt: null, archivedAt: null, title, folderId } : doc
    );
    const saved = NuqtaStorageEngine.saveJournalDocuments(next);
    if (!saved) return false;
    set({ journalDocuments: next });
    return true;
  },

  purgeJournalDocument: (id) => {
    const state = get();
    if (!state.journalDocuments.some((doc) => doc.id === id)) return false;
    const next = state.journalDocuments.filter((doc) => doc.id !== id);
    const saved = NuqtaStorageEngine.saveJournalDocuments(next);
    if (!saved) return false;
    set({ journalDocuments: next });
    return true;
  },

  emptyJournalTrash: () => {
    const state = get();
    const next = state.journalDocuments.filter((doc) => !doc.deletedAt);
    if (next.length === state.journalDocuments.length) return true;
    const saved = NuqtaStorageEngine.saveJournalDocuments(next);
    if (!saved) return false;
    set({ journalDocuments: next });
    return true;
  },

  setJournalDocumentFrontmatter: (id, key, value) => {
    const state = get();
    const current = state.journalDocuments.find((doc) => doc.id === id);
    if (!current) return false;
    const nextContent = setFrontmatterField(current.content, key, value);
    if (nextContent === current.content) return true;
    const result = get().saveJournalDocumentContent(id, nextContent);
    if (!result.ok) return false;
    // Content conflicts cannot happen from a single-pane property edit; save explicitly if
    // the caller edited from a stale base.
    return true;
  },

  saveDailyNote: (dateKey, template) => {
    const state = get();
    const existing = findDailyNote(state.journalDocuments, dateKey);
    if (existing) return existing;
    return get().createJournalDocument({
      title: dailyNoteTitle(dateKey),
      dailyDate: dateKey,
      content: dailyNoteContent(dateKey, template),
      contentType: 'markdown',
      sourceFormat: 'daily'
    });
  },

  createJournalFolder: (name, parentId = null) => {
    const state = get();
    const parent = parentId && state.journalFolders.some((f) => f.id === parentId) ? parentId : null;
    const base = name.trim().slice(0, 80) || 'New folder';
    const siblings = state.journalFolders.filter((f) => f.parentId === parent);
    let finalName = base;
    for (let i = 2; siblings.some((f) => f.name.toLowerCase() === finalName.toLowerCase()); i += 1) {
      finalName = `${base} (${i})`;
    }
    const now = new Date().toISOString();
    const maxOrder = siblings.reduce((max, folder) => Math.max(max, folder.sortOrder), -1);
    const folder: JournalFolder = {
      id: journalId('folder'),
      name: finalName,
      parentId: parent,
      sortOrder: maxOrder + 1,
      createdAt: now,
      updatedAt: now
    };
    const next = [...state.journalFolders, folder];
    const saved = NuqtaStorageEngine.saveJournalFolders(next);
    if (!saved) return null;
    set({ journalFolders: next });
    return folder;
  },

  renameJournalFolder: (id, name) => {
    const state = get();
    const current = state.journalFolders.find((f) => f.id === id);
    if (!current) return false;
    const base = name.trim().slice(0, 80);
    if (!base) return false;
    let finalName = base;
    for (let i = 2; state.journalFolders.some((f) => f.id !== id && f.parentId === current.parentId && f.name.toLowerCase() === finalName.toLowerCase()); i += 1) {
      finalName = `${base} (${i})`;
    }
    const next = state.journalFolders.map((folder) =>
      folder.id === id ? { ...folder, name: finalName, updatedAt: new Date().toISOString() } : folder
    );
    const saved = NuqtaStorageEngine.saveJournalFolders(next);
    if (!saved) return false;
    set({ journalFolders: next });
    return true;
  },

  moveJournalFolder: (id, parentId) => {
    const state = get();
    const current = state.journalFolders.find((f) => f.id === id);
    if (!current) return false;
    const target = parentId && state.journalFolders.some((f) => f.id === parentId) ? parentId : null;
    if (target && folderSubtreeIds(state.journalFolders, id).has(target)) return false;
    if (current.parentId === target) return true;
    const next = state.journalFolders.map((folder) =>
      folder.id === id ? { ...folder, parentId: target, updatedAt: new Date().toISOString() } : folder
    );
    const saved = NuqtaStorageEngine.saveJournalFolders(next);
    if (!saved) return false;
    set({ journalFolders: next });
    return true;
  },

  deleteJournalFolder: (id) => {
    const state = get();
    const current = state.journalFolders.find((f) => f.id === id);
    if (!current) return false;
    const parentId = current.parentId && state.journalFolders.some((f) => f.id === current.parentId) ? current.parentId : null;
    const nextFolders = state.journalFolders
      .filter((folder) => folder.id !== id)
      .map((folder) => (folder.parentId === id ? { ...folder, parentId } : folder));
    const nextDocs = state.journalDocuments.map((doc) =>
      doc.folderId === id ? { ...doc, folderId: parentId } : doc
    );
    NuqtaStorageEngine.saveJournalFolders(nextFolders);
    NuqtaStorageEngine.saveJournalDocuments(nextDocs);
    set({ journalFolders: nextFolders, journalDocuments: nextDocs });
    return true;
  },

  reorderJournalFolders: (orderedIds) => {
    const state = get();
    const order = new Map(orderedIds.map((id, index) => [id, index]));
    const next = state.journalFolders.map((folder) => {
      const index = order.get(folder.id);
      return index === undefined || folder.sortOrder === index ? folder : { ...folder, sortOrder: index };
    });
    const saved = NuqtaStorageEngine.saveJournalFolders(next);
    if (!saved) return false;
    set({ journalFolders: next });
    return true;
  },

  importJournalFiles: async (candidates, options) => {
    const summary: JournalImportSummary = {
      imported: [],
      skipped: [],
      foldersCreated: 0,
      cancelled: false,
      persisted: true
    };
    const state = get();
    const now = new Date().toISOString();
    let docs = [...state.journalDocuments];
    let folders = [...state.journalFolders];
    let docsCreated = 0;
    let foldersCreatedInBatch = 0;
    let createdAny = false;
    const total = candidates.length;
    let processed = 0;
    const rootFolderId = options?.folderId && folders.some((f) => f.id === options.folderId) ? options.folderId : null;

    for (const candidate of candidates) {
      if (options?.signal?.aborted) {
        summary.cancelled = true;
        break;
      }
      const displayName = candidate.path || candidate.file.name;
      try {
        if (docsCreated >= JOURNAL_CONTENT_LIMITS.maxDocumentsPerImport) {
          summary.skipped.push({ name: displayName, reason: 'limit' });
          continue;
        }
        const kind = classifyImportFile(candidate.file.name || candidate.path);
        if (!kind) {
          summary.skipped.push({ name: displayName, reason: 'unsupported' });
          continue;
        }
        if (candidate.file.size > JOURNAL_CONTENT_LIMITS.maxDocumentBytes) {
          summary.skipped.push({ name: displayName, reason: 'too_large' });
          continue;
        }
        const read = await readImportCandidate(candidate);
        if ('error' in read) {
          summary.skipped.push({
            name: displayName,
            reason: read.error === 'unsupported' ? 'unsupported' : read.error
          });
          continue;
        }
        // Recreate relative folder hierarchy inside the chosen destination.
        let parentId: string | null = rootFolderId;
        for (const segment of foldersOfPath(candidate.path)) {
          const existing = folders.find(
            (folder) => (folder.parentId ?? null) === parentId && folder.name.toLowerCase() === segment.toLowerCase()
          );
          if (existing) {
            parentId = existing.id;
            continue;
          }
          const siblings = folders.filter((folder) => (folder.parentId ?? null) === parentId);
          const folder: JournalFolder = {
            id: journalId('folder'),
            name: segment,
            parentId,
            sortOrder: siblings.reduce((max, f) => Math.max(max, f.sortOrder), -1) + 1,
            createdAt: now,
            updatedAt: now
          };
          folders = [...folders, folder];
          createdAny = true;
          foldersCreatedInBatch += 1;
          summary.foldersCreated += 1;
          parentId = folder.id;
        }
        const filename = baseNameOf(displayName);
        const baseTitle = filename.replace(/\.(md|markdown|txt)$/i, '').trim() || 'Untitled';
        const duplicate = docs.some(
          (doc) => !doc.deletedAt && normalizeDocName(doc.title) === normalizeDocName(baseTitle)
        );
        if (duplicate && options?.conflictPolicy === 'skip') {
          summary.skipped.push({ name: displayName, reason: 'duplicate' });
          continue;
        }
        const title = uniqueDocumentTitle(docs, baseTitle);
        const minOrder = docs.reduce((min, doc) => Math.min(min, doc.sortOrder), 0);
        const doc = createJournalDocument({
          title,
          content: read.decoded.content,
          contentType: kind === 'text' ? 'text' : 'markdown',
          sourceFormat: kind === 'text' ? 'import-text' : 'import-markdown',
          folderId: parentId,
          sortOrder: minOrder - 1,
          createdAt: now,
          updatedAt: now,
          importMetadata: {
            ...read.decoded.metadata,
            originalName: filename,
            originalPath: candidate.path && candidate.path !== candidate.file.name ? candidate.path : undefined
          }
        });
        // A frontmatter title wins; keep the explorer title unique if it would collide.
        if (doc.title !== title) {
          const finalTitle = uniqueDocumentTitle(docs, doc.title);
          if (finalTitle !== doc.title) doc.title = finalTitle;
        }
        docs = [doc, ...docs];
        createdAny = true;
        docsCreated += 1;
        summary.imported.push({
          docId: doc.id,
          title: doc.title,
          sourceName: filename,
          renamed: doc.title !== baseTitle
        });
      } finally {
        processed += 1;
        options?.onProgress?.(processed, total);
      }
    }

    if (createdAny) {
      const savedDocs = docsCreated > 0 ? NuqtaStorageEngine.saveJournalDocuments(docs) : true;
      const savedFolders = foldersCreatedInBatch > 0 ? NuqtaStorageEngine.saveJournalFolders(folders) : true;
      summary.persisted = savedDocs && savedFolders;
      set({ journalDocuments: docs, journalFolders: folders });
    }
    return summary;
  },

  reloadJournalFromStorage: () => {
    void hydrateJournalAssets(true);
    set({
      journalDocuments: NuqtaStorageEngine.getJournalDocuments(),
      journalFolders: NuqtaStorageEngine.getJournalFolders()
    });
  },

  // RESCUE MODE & RITUALS
  setRescueModeOpen: (open) => set({ isRescueModeOpen: open }),
  setQuickCaptureOpen: (open) => set({ isQuickCaptureOpen: open }),
  setSundayRitualOpen: (open) => set({ isSundayRitualOpen: open }),

  executeRescueMode: (chosenAnchorTaskId, deferOthersToTomorrow) => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowStr = localDateKey(tomorrow);

    const updated = get().tasks.map((task) => {
      if (task.id === chosenAnchorTaskId) {
        return { ...task, isTopThree: true, status: 'todo' as const, updatedAt: new Date().toISOString() };
      }
      if (deferOthersToTomorrow && task.status === 'todo') {
        return {
          ...task,
          isTopThree: false,
          scheduledDate: tomorrowStr,
          status: 'deferred' as const,
          updatedAt: new Date().toISOString()
        };
      }
      return task;
    });

    NuqtaStorageEngine.saveTasks(updated);
    set({ tasks: updated, isRescueModeOpen: false });
  },

  completeSundayRitual: (reviewDraft) => {
    const newReview: SundayRitualReview = {
      id: 'sr-' + crypto.randomUUID().slice(0, 8),
      ...reviewDraft,
      completedAt: new Date().toISOString()
    };
    const updated = [newReview, ...get().sundayReviews];
    NuqtaStorageEngine.saveSundayReviews(updated);

    const updatedProfile: UserProfile = {
      ...get().profile,
      weeklySundayReviewDue: false,
      lastSundayReviewDate: reviewDraft.date
    };
    NuqtaStorageEngine.saveProfile(updatedProfile);

    set({ sundayReviews: updated, profile: updatedProfile, isSundayRitualOpen: false });
    get().addXP(100);
    try {
      confetti({ particleCount: 70, spread: 80, origin: { y: 0.6 } });
    } catch {}
  },

  // GAMIFICATION & PROFILE
  addXP: (amount) => {
    const curXP = get().profile.experiencePoints + amount;
    // Level formula: Level = floor(sqrt(XP / 100)) + 1
    const newLevel = Math.max(1, Math.floor(Math.sqrt(curXP / 100)) + 1);
    const updatedProfile = { ...get().profile, experiencePoints: curXP, level: newLevel };
    NuqtaStorageEngine.saveProfile(updatedProfile);
    set({ profile: updatedProfile });
  },

  setLanguage: (lang) => {
    const updated = { ...get().profile, language: lang };
    NuqtaStorageEngine.saveProfile(updated);
    set({ profile: updated });
  },

  setTheme: (theme) => {
    const currentTheme = get().profile.theme;
    runLiquidThemeTransition(currentTheme, theme, () => {
      const updated = { ...get().profile, theme };
      NuqtaStorageEngine.saveProfile(updated);
      set({ profile: updated });
    }, get().profile.accentColor);
  },

  updateProfileAccentColor: (accentColor) => {
    const safeAccent = typeof accentColor === 'string' && /^#[0-9a-f]{6}$/i.test(accentColor)
      ? accentColor.toLowerCase()
      : undefined;
    applyThemeClass(get().profile.theme, safeAccent);
    const updated = { ...get().profile, accentColor: safeAccent };
    NuqtaStorageEngine.saveProfile(updated);
    set({ profile: updated });
  },

  updateProfileName: (name) => {
    const updated = { ...get().profile, name };
    NuqtaStorageEngine.saveProfile(updated);
    set({ profile: updated });
  },

  updateProfileAvatar: (avatarDataUrl) => {
    const updated = { ...get().profile, avatarDataUrl };
    NuqtaStorageEngine.saveProfile(updated);
    set({ profile: updated });
  },

  // UNIVERSAL ARCHIVE & HISTORY ACTIONS
  archiveTask: (id) => {
    const target = get().tasks.find((t) => t.id === id);
    if (!target) return;
    const now = new Date().toISOString();
    const updated = get().tasks.map((t) =>
      t.id === id ? { ...t, isArchived: true, archivedAt: now, status: 'archived' as const } : t
    );
    NuqtaStorageEngine.saveTasks(updated);
    set({ tasks: updated });
    get().logHistoryAudit({
      domain: 'tasks',
      action: 'archived',
      title: `أرشفة مهمة: ${target.title}`,
      entityId: id,
      entityType: 'task'
    });
  },

  restoreTask: (id) => {
    const target = get().tasks.find((t) => t.id === id);
    if (!target) return;
    const updated = get().tasks.map((t) =>
      t.id === id
        ? {
            ...t,
            isArchived: false,
            archivedAt: undefined,
            status: t.completedAt ? ('completed' as const) : ('todo' as const)
          }
        : t
    );
    NuqtaStorageEngine.saveTasks(updated);
    set({ tasks: updated });
    get().logHistoryAudit({
      domain: 'tasks',
      action: 'restored',
      title: `استعادة مهمة: ${target.title}`,
      entityId: id,
      entityType: 'task'
    });
  },

  archiveHabit: (id) => {
    const target = get().habits.find((h) => h.id === id);
    if (!target) return;
    const now = new Date().toISOString();
    const updated = get().habits.map((h) =>
      h.id === id ? { ...h, isArchived: true, archivedAt: now, status: 'archived' as const } : h
    );
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
    get().logHistoryAudit({
      domain: 'habits',
      action: 'archived',
      title: `أرشفة عادة: ${target.name}`,
      entityId: id,
      entityType: 'habit'
    });
  },

  restoreHabit: (id) => {
    const target = get().habits.find((h) => h.id === id);
    if (!target) return;
    const updated = get().habits.map((h) =>
      h.id === id ? { ...h, isArchived: false, archivedAt: undefined, status: 'active' as const } : h
    );
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
    get().logHistoryAudit({
      domain: 'habits',
      action: 'restored',
      title: `استعادة عادة: ${target.name}`,
      entityId: id,
      entityType: 'habit'
    });
  },

  archiveBook: (habitId, bookId) => {
    const now = new Date().toISOString();
    let bookTitle = '';
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.readingData) return h;
      const books = h.readingData.books.map((b) => {
        if (b.id !== bookId) return b;
        bookTitle = b.title;
        return { ...b, status: 'archived' as const, archivedAt: now };
      });
      return { ...h, readingData: { ...h.readingData, books } };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
    if (bookTitle) {
      get().logHistoryAudit({
        domain: 'reading',
        action: 'archived',
        title: `أرشفة كتاب: ${bookTitle}`,
        entityId: bookId,
        entityType: 'book'
      });
    }
  },

  restoreBook: (habitId, bookId) => {
    let bookTitle = '';
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.readingData) return h;
      const books = h.readingData.books.map((b) => {
        if (b.id !== bookId) return b;
        bookTitle = b.title;
        const restoredStatus = b.currentPage >= b.totalPages ? ('completed' as const) : ('reading' as const);
        return { ...b, status: restoredStatus, archivedAt: undefined };
      });
      return { ...h, readingData: { ...h.readingData, books } };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
    if (bookTitle) {
      get().logHistoryAudit({
        domain: 'reading',
        action: 'restored',
        title: `استعادة كتاب: ${bookTitle}`,
        entityId: bookId,
        entityType: 'book'
      });
    }
  },

  archiveWorkoutRoutine: (habitId, routineId) => {
    const now = new Date().toISOString();
    let routineName = '';
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.workoutData) return h;
      const customRoutines = (h.workoutData.customRoutines || []).map((r) => {
        if (r.id !== routineId) return r;
        routineName = r.nameAr || r.name;
        return { ...r, isArchived: true, archivedAt: now };
      });
      return { ...h, workoutData: { ...h.workoutData, customRoutines } };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
    if (routineName) {
      get().logHistoryAudit({
        domain: 'workout',
        action: 'archived',
        title: `أرشفة روتين: ${routineName}`,
        entityId: routineId,
        entityType: 'workout_routine'
      });
    }
  },

  restoreWorkoutRoutine: (habitId, routineId) => {
    let routineName = '';
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.workoutData) return h;
      const customRoutines = (h.workoutData.customRoutines || []).map((r) => {
        if (r.id !== routineId) return r;
        routineName = r.nameAr || r.name;
        return { ...r, isArchived: false, archivedAt: undefined };
      });
      return { ...h, workoutData: { ...h.workoutData, customRoutines } };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
    if (routineName) {
      get().logHistoryAudit({
        domain: 'workout',
        action: 'restored',
        title: `استعادة روتين: ${routineName}`,
        entityId: routineId,
        entityType: 'workout_routine'
      });
    }
  },

  archiveArtProject: (habitId, projectId) => {
    const now = new Date().toISOString();
    let projectTitle = '';
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.drawingData) return h;
      const projects = (h.drawingData.projects || []).map((p) => {
        if (p.id !== projectId) return p;
        projectTitle = p.title;
        return { ...p, stage: 'archived' as const, isArchived: true, archivedAt: now };
      });
      return { ...h, drawingData: { ...h.drawingData, projects } };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
    if (projectTitle) {
      get().logHistoryAudit({
        domain: 'drawing',
        action: 'archived',
        title: `أرشفة مشروع فني: ${projectTitle}`,
        entityId: projectId,
        entityType: 'art_project'
      });
    }
  },

  restoreArtProject: (habitId, projectId) => {
    let projectTitle = '';
    const updated = get().habits.map((h) => {
      if (h.id !== habitId || !h.drawingData) return h;
      const projects = (h.drawingData.projects || []).map((p) => {
        if (p.id !== projectId) return p;
        projectTitle = p.title;
        const restoredStage = p.completedDate ? ('completed' as const) : ('sketching' as const);
        return { ...p, stage: restoredStage, isArchived: false, archivedAt: undefined };
      });
      return { ...h, drawingData: { ...h.drawingData, projects } };
    });
    NuqtaStorageEngine.saveHabits(updated);
    set({ habits: updated });
    if (projectTitle) {
      get().logHistoryAudit({
        domain: 'drawing',
        action: 'restored',
        title: `استعادة مشروع فني: ${projectTitle}`,
        entityId: projectId,
        entityType: 'art_project'
      });
    }
  },

  archiveGoal: (id) => {
    const target = get().goals.find((g) => g.id === id);
    if (!target) return;
    const now = new Date().toISOString();
    const updated = get().goals.map((g) =>
      g.id === id ? { ...g, status: 'archived' as const, archivedAt: now } : g
    );
    NuqtaStorageEngine.saveGoals(updated);
    set({ goals: updated });
    get().logHistoryAudit({
      domain: 'goals',
      action: 'archived',
      title: `أرشفة هدف: ${target.title}`,
      entityId: id,
      entityType: 'goal'
    });
  },

  restoreGoal: (id) => {
    const target = get().goals.find((g) => g.id === id);
    if (!target) return;
    const updated = get().goals.map((g) =>
      g.id === id ? { ...g, status: 'active' as const, archivedAt: undefined } : g
    );
    NuqtaStorageEngine.saveGoals(updated);
    set({ goals: updated });
    get().logHistoryAudit({
      domain: 'goals',
      action: 'restored',
      title: `استعادة هدف: ${target.title}`,
      entityId: id,
      entityType: 'goal'
    });
  },

  logHistoryAudit: (entryDraft) => {
    const newLog: HistoryAuditLogEntry = {
      id: 'audit-' + crypto.randomUUID().slice(0, 8),
      timestamp: new Date().toISOString(),
      ...entryDraft
    };
    const updated = [newLog, ...get().historyAuditLogs];
    NuqtaStorageEngine.saveHistoryAuditLogs(updated);
    set({ historyAuditLogs: updated });
  },

  // ------------------------------------------------------------------ notifications
  //
  // The store is the only writer of the notification list: the engine decides *what* the
  // next list is, and every mutation persists through the storage engine so a reload keeps
  // the same read/dismissed state. Browser delivery is attempted only when the optional
  // channel is on, so the in-app inbox is always the source of truth.
  notify: (draft) => {
    const { notifications, notificationPreferences } = get();
    const outcome = addNotification(notifications, draft, { prefs: notificationPreferences });
    if (!outcome.added) {
      // A duplicate can still mean expiry pruning happened, so persist when the list moved.
      if (outcome.list !== notifications) {
        NuqtaStorageEngine.saveNotifications(outcome.list);
        set({ notifications: outcome.list });
      }
      return false;
    }

    NuqtaStorageEngine.saveNotifications(outcome.list);
    set({ notifications: outcome.list });

    if (shouldDeliverToBrowser(notificationPreferences, draft.category)) {
      // Fire-and-forget: delivery failure must never block the in-app record.
      void deliverBrowserNotification(outcome.notification, get().profile.language === 'ar');
    }
    return true;
  },

  markNotificationRead: (id) => {
    const next = markReadInList(get().notifications, id);
    if (next === get().notifications) return;
    NuqtaStorageEngine.saveNotifications(next);
    set({ notifications: next });
  },

  markNotificationUnread: (id) => {
    const next = markUnreadInList(get().notifications, id);
    if (next === get().notifications) return;
    NuqtaStorageEngine.saveNotifications(next);
    set({ notifications: next });
  },

  markAllNotificationsRead: () => {
    const next = markAllReadInList(get().notifications);
    if (next === get().notifications) return;
    NuqtaStorageEngine.saveNotifications(next);
    set({ notifications: next });
  },

  dismissNotification: (id) => {
    const next = dismissNotificationInList(get().notifications, id);
    if (next === get().notifications) return;
    NuqtaStorageEngine.saveNotifications(next);
    set({ notifications: next });
  },

  /** Removes already-read, non-dismissed rows. Unread work is never silently discarded. */
  clearReadNotifications: () => {
    const current = get().notifications;
    const next = current.filter((n) => !n.readAt || n.dismissedAt);
    if (next.length === current.length) return;
    NuqtaStorageEngine.saveNotifications(next);
    set({ notifications: next });
  },

  setNotificationPreferences: (prefs) => {
    NuqtaStorageEngine.saveNotificationPreferences(prefs);
    set({ notificationPreferences: prefs });
  },

  pruneNotificationInbox: () => {
    const current = get().notifications;
    const next = pruneNotifications(current);
    if (next.length === current.length) return;
    NuqtaStorageEngine.saveNotifications(next);
    set({ notifications: next });
  }
}));

