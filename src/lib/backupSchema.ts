import type {
  Task,
  Habit,
  Goal,
  Project,
  FocusSession,
  HealthMetric,
  ExpenseRecord,
  SavingsGoal,
  JournalEntry,
  JournalDocument,
  JournalFolder,
  JournalAssetRecord,
  UserProfile,
  SundayRitualReview,
  HistoryAuditLogEntry,
  YoutubeCourse,
  StudioInstallation,
  StudioUserData
} from '../types';
import {
  isStudioInstallations,
  isStudioUserData,
  separateStudioUserData
} from '../../studio-marketplace/shared/schema';
import { isLanguageLabState, migrateLanguageLabState, type LanguageLabState } from './languageLab';
import { isCanvasState, migrateCanvasState, type CanvasState } from './canvas/model';
import { isCanvasAssetRecord, type CanvasAssetRecord } from './canvas/assets';
import { isJournalAssetRecord } from './journal/assets';

/**
 * Current backup file format. Bump when the shape changes and keep old readers.
 *
 * v3 adds `projects`; v4 adds the local canvas board; v5 adds installed studios;
 * v6 separates retained studio notes from removable package records; v7 adds Language Lab;
 * v8 adds the multi-document Canvas state (`canvas`) and its local image assets
 * (`canvasAssets`), while still accepting the legacy single-board `canvasBoard`.
 * v9 adds the Journal document library (`journalDocuments`, `journalFolders`,
 * `journalAssets`). Older files omit these keys, and a restore only replaces the
 * sections a file actually carries.
 */
export const BACKUP_VERSION = 9;
export const BACKUP_APP_ID = 'nuqta';

export interface BackupData {
  tasks: Task[];
  habits: Habit[];
  goals: Goal[];
  projects: Project[];
  focusSessions: FocusSession[];
  healthMetrics: Record<string, HealthMetric>;
  expenses: ExpenseRecord[];
  savingsGoals: SavingsGoal[];
  journalEntries: JournalEntry[];
  /** Absent in a file => the current profile is kept. */
  profile?: Partial<UserProfile>;
  sundayReviews: SundayRitualReview[];
  historyAuditLogs: HistoryAuditLogEntry[];
  /** Present for mirror recovery; older backup files may omit the course library. */
  courses?: YoutubeCourse[];
  /** Legacy local-only single ideas board. Older backups may omit it. */
  canvasBoard?: { nodes: Array<{ id: string; x: number; y: number; title: string; body: string; color: string }>; edges: Array<{ id: string; from: string; to: string }> };
  /** Multi-document Canvas state (v2). Older backups may omit it. */
  canvas?: CanvasState;
  /** Local image assets referenced by Canvas image elements (stored in IndexedDB). */
  canvasAssets?: CanvasAssetRecord[];
  studioInstallations?: StudioInstallation[];
  studioUserData?: StudioUserData[];
  /** Local Language Lab learning state (profiles/sessions/attempts/progress). Optional for older backups. */
  languageLab?: LanguageLabState;
  /** Markdown-first Journal documents, folders and local attachments (v9). */
  journalDocuments?: JournalDocument[];
  journalFolders?: JournalFolder[];
  journalAssets?: JournalAssetRecord[];
}

export interface BackupFile {
  app: typeof BACKUP_APP_ID;
  version: number;
  exportedAt: string;
  data: BackupData;
}

export type BackupError =
  | 'invalid_json'
  | 'not_nuqta'
  | 'unsupported_version'
  | 'invalid_section';

export type ParseBackupResult =
  | { ok: true; data: BackupData; version: number; legacy: boolean }
  | { ok: false; error: BackupError; section?: string };

export const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Lenient read guard for the persistence layer: an array whose every element is an
 * object carrying a non-empty string id. This is what `storage.ts` uses when reading
 * localStorage, where a partially-shaped record must still be readable rather than
 * quarantined. Backup validation uses the strict per-entity validators below instead.
 */
export const isRecordList = (v: unknown): boolean =>
  Array.isArray(v) &&
  v.every((x) => isPlainObject(x) && typeof x.id === 'string' && x.id.length > 0);

/**
 * Lenient read guard for the persistence layer: Record<date, HealthMetric> where every
 * value is an object carrying a string date. Kept intentionally shallow so older records
 * stay readable; backup validation uses `isHealthMapStrict` below.
 */
export const isHealthMap = (v: unknown): boolean =>
  isPlainObject(v) && Object.values(v).every((x) => isPlainObject(x) && typeof x.date === 'string');

// ---------------------------------------------------------------------------
// Low-level field predicates
// ---------------------------------------------------------------------------

const isString = (v: unknown): v is string => typeof v === 'string';
const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean';
const isStringArray = (v: unknown): boolean => Array.isArray(v) && v.every(isString);

/** Integer within an inclusive range. */
const isIntBetween = (v: unknown, min: number, max: number): boolean =>
  isNumber(v) && Number.isInteger(v) && v >= min && v <= max;

/** Value must be one of an explicit set of allowed strings. */
const oneOf =
  (values: readonly string[]) =>
  (v: unknown): boolean =>
    typeof v === 'string' && values.includes(v);

/** Optional field: absent is fine, but if present it must satisfy `check`. */
const optional =
  (check: (v: unknown) => boolean) =>
  (v: unknown): boolean =>
    v === undefined || check(v);

// Allowed-value sets, mirrored from src/types.
const TASK_STATUS = ['todo', 'in_progress', 'completed', 'deferred', 'archived', 'cancelled', 'skipped'];
const TASK_PRIORITY_LEGACY = ['P1', 'P2', 'P3', 'P4'];
const ENERGY_LEVEL = ['low', 'medium', 'high'];
const RECURRENCE_FREQ = ['daily', 'weekdays', 'weekly', 'custom', 'monthly', 'interval'];
const HABIT_TIME_OF_DAY = ['morning', 'afternoon', 'evening', 'anytime'];
const HABIT_FREQUENCY = ['daily', 'weekdays', 'custom'];
const HABIT_CATEGORY = ['health', 'mind', 'productivity', 'learning', 'relationships'];
const HABIT_STATUS = ['active', 'paused', 'archived'];
const SPECIALIZED_HABIT_TYPE = ['standard', 'reading', 'workout', 'drawing', 'quran', 'walking'];
const GOAL_CATEGORY = ['career', 'health', 'finance', 'personal', 'intellect'];
const GOAL_PRIORITY = ['urgent', 'high', 'medium', 'low'];
const GOAL_TIMEFRAME = ['quarterly', 'annual', 'life'];
const GOAL_STATUS = ['active', 'completed', 'paused', 'archived'];
const GOAL_ENTITY_TYPES = ['task', 'habit', 'course', 'project', 'projectPhase', 'book', 'artProject'];
const GOAL_CONTRIBUTION_MODES = ['weighted', 'informational'];
const GOAL_PROGRESS_MODES = ['auto', 'manual', 'hybrid'];
const GOAL_PROGRESS_EVENT_TYPES = [
  'relationship_added',
  'relationship_removed',
  'relationship_updated',
  'source_completed',
  'source_reopened',
  'source_removed',
  'progress_mode_changed',
  'manual_progress_changed',
  'manual_weight_changed',
  'key_result_added',
  'key_result_updated',
  'key_result_removed',
  'milestone_added',
  'milestone_completed',
  'milestone_reopened',
  'milestone_removed',
  'goal_completed',
  'goal_reopened'
];

const PROJECT_STATUS = ['planned', 'active', 'on_hold', 'completed', 'archived'];
const PROJECT_CATEGORY = [
  'personal',
  'learning',
  'creative',
  'technical',
  'financial',
  'administrative',
  'other'
];
const PROJECT_STEP_STATUS = ['open', 'done', 'blocked'];
const PROJECT_NOTE_KIND = ['note', 'idea', 'decision', 'question', 'research', 'meeting', 'observation'];
const PROJECT_RESOURCE_KIND = ['link', 'file', 'reference'];
const PROJECT_ACTIVITY_TYPE = [
  'project_created',
  'status_changed',
  'phase_added',
  'phase_completed',
  'phase_reopened',
  'step_added',
  'step_completed',
  'step_reopened',
  'step_blocked',
  'task_linked',
  'task_unlinked',
  'task_completed',
  'note_added',
  'decision_recorded',
  'goal_linked',
  'goal_unlinked',
  'project_completed',
  'project_reopened'
];
const KEY_RESULT_DATA_SOURCE = [
  'manual',
  'tasks_completed',
  'habit_consistency',
  'reading_books_completed',
  'reading_pages_read',
  'reading_hours',
  'workout_sessions_count',
  'workout_total_reps',
  'workout_total_minutes',
  'drawing_projects_completed',
  'drawing_flow_hours',
  'drawing_artworks_count',
  'quran_ayahs_memorized',
  'quran_surahs_completed',
  'quran_revision_sessions',
  'quran_total_minutes'
];
const EXPENSE_TYPE = ['expense', 'income'];
const EXPENSE_CATEGORY = ['housing', 'food', 'transport', 'health', 'tech', 'leisure', 'savings'];
const PROFILE_THEME = ['dark', 'light', 'midnight-gold', 'monochrome'];
const PROFILE_LANGUAGE = ['en', 'ar'];
const HISTORY_DOMAIN = [
  'tasks',
  'habits',
  'quran',
  'reading',
  'workout',
  'drawing',
  'goals',
  'focus',
  'health',
  'finance',
  'journal',
  'review'
];
const HISTORY_ACTION = [
  'created',
  'completed',
  'archived',
  'restored',
  'milestone',
  'session',
  'streak_freeze',
  'note',
  'status_change'
];
const HISTORY_ENTITY_TYPE = [
  'task',
  'habit',
  'book',
  'workout_routine',
  'art_project',
  'goal',
  'focus_session',
  'journal',
  'finance',
  'quran_session'
];

// Nested specialised-habit value sets (reading / workout / drawing / quran).
const BOOK_STATUS = ['reading', 'completed', 'want_to_read', 'archived'];
const BOOK_CATEGORY = ['mind', 'philosophy', 'productivity', 'science', 'literature', 'biography', 'business', 'other'];
const QURAN_SURAH_STATUS = ['not_started', 'in_progress', 'completed', 'needs_revision'];
const QURAN_SESSION_TYPE = ['new_memorization', 'revision', 'recitation_test'];
const QURAN_RECITATION_QUALITY = ['excellent', 'very_good', 'good', 'needs_reinforcement'];
const ART_MEDIUM = ['sketch', 'ink', 'watercolor', 'digital', 'acrylic', 'mixed', 'oil'];
const PROJECT_STAGE = ['ideation', 'sketching', 'inking', 'coloring', 'polishing', 'completed', 'archived'];
const WORKOUT_TYPE = ['strength', 'cardio', 'hiit', 'mobility', 'bodyweight'];
const WORKOUT_ROUTINE_CATEGORY = ['bodyweight', 'mobility', 'core', 'cardio'];
const EXERCISE_CATEGORY = ['chest', 'back', 'legs', 'shoulders', 'arms', 'core', 'cardio', 'mobility'];
const MUSCLE_MOVEMENT = ['push', 'legs', 'core', 'back_pull', 'mobility', 'cardio'];
const FITNESS_DIFFICULTY = ['beginner', 'intermediate', 'advanced'];
const HOME_EQUIPMENT = [
  'bodyweight_only',
  'mat',
  'pullup_bar',
  'resistance_band',
  'chair_elevated',
  'light_dumbbells'
];
const WORKOUT_SET_TYPE = ['normal', 'warmup', 'working', 'dropset', 'failure', 'amrap', 'backoff'];
const EXERCISE_TRACKING = ['reps_weight', 'reps', 'time', 'distance_time'];
const WORKOUT_PROGRAM_STATUS = ['draft', 'active', 'paused', 'completed', 'archived'];
const TRAINING_SPLIT = ['full_body', 'upper_lower', 'ppl', 'push_pull', 'bro_split', 'custom'];
const PROGRAM_GOAL = ['strength', 'hypertrophy', 'endurance', 'fat_loss', 'general', 'mobility'];

/**
 * Priority is stored as a number 1-4; the compact "P1".."P4" spelling is also
 * accepted so that older/hand-authored files keep importing.
 */
const isPriorityLevel = (v: unknown): boolean => isIntBetween(v, 1, 4) || oneOf(TASK_PRIORITY_LEGACY)(v);

// ---------------------------------------------------------------------------
// Per-entity validators
// ---------------------------------------------------------------------------

function isSubtask(v: unknown): boolean {
  return isPlainObject(v) && isNonEmptyString(v.id) && isString(v.title) && isBoolean(v.completed);
}

/** Recurrence rule shared by tasks and habits; every field is optional but typed. */
function isRecurrenceRule(v: unknown): boolean {
  if (!isPlainObject(v)) return false;
  if (!oneOf(RECURRENCE_FREQ)(v.freq)) return false;
  if (!optional((x) => Array.isArray(x) && x.every((d) => isIntBetween(d, 0, 6)))(v.days)) return false;
  if (!optional((x) => isIntBetween(x, 1, 31))(v.monthDay)) return false;
  if (!optional((x) => isIntBetween(x, 1, 3660))(v.intervalDays)) return false;
  if (!optional(isString)(v.until)) return false;
  return true;
}

function isTask(v: unknown): boolean {
  if (!isPlainObject(v)) return false;
  if (!isNonEmptyString(v.id)) return false;
  if (!isString(v.title)) return false;
  if (!isPriorityLevel(v.priority)) return false;
  if (!oneOf(TASK_STATUS)(v.status)) return false;
  if (!optional(isBoolean)(v.isTopThree)) return false;
  if (!optional(isString)(v.notes)) return false;
  if (!optional(isString)(v.scheduledDate)) return false;
  if (!optional(isString)(v.scheduledTime)) return false;
  if (!optional(isNumber)(v.estimatedMinutes)) return false;
  if (!optional(isStringArray)(v.tags)) return false;
  if (!optional((x) => Array.isArray(x) && x.every(isSubtask))(v.subtasks)) return false;
  if (!optional(isStringArray)(v.blockedBy)) return false;
  if (!optional(isString)(v.linkedGoalId)) return false;
  if (!optional(oneOf(ENERGY_LEVEL))(v.energyLevelRequired)) return false;
  if (!optional(isString)(v.completedAt)) return false;
  if (!optional(isBoolean)(v.isArchived)) return false;
  if (!optional(isString)(v.archivedAt)) return false;
  if (!optional(isString)(v.cancelledAt)) return false;
  if (!optional(isString)(v.createdAt)) return false;
  if (!optional(isString)(v.updatedAt)) return false;
  if (!optional(isRecurrenceRule)(v.recurrence)) return false;
  if (!optional(isString)(v.seriesId)) return false;
  if (!optional(isNumber)(v.occurrenceIndex)) return false;
  return true;
}

function isCourseVideo(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.videoId) &&
    isString(v.title) &&
    isNumber(v.position) &&
    optional(isNumber)(v.durationSeconds) &&
    optional(isString)(v.thumbnailUrl) &&
    optional(isString)(v.channelTitle) &&
    optional(isBoolean)(v.unavailable) &&
    optional(isString)(v.publishedAt)
  );
}

function isYoutubeCourse(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isNonEmptyString(v.playlistId) &&
    isString(v.title) &&
    optional(isString)(v.description) &&
    optional(isString)(v.channelTitle) &&
    optional(isString)(v.thumbnailUrl) &&
    Array.isArray(v.videos) &&
    v.videos.every(isCourseVideo) &&
    isNumber(v.itemCount) &&
    isString(v.canonicalUrl) &&
    isNonEmptyString(v.fetchedAt) &&
    isNonEmptyString(v.createdAt) &&
    isNonEmptyString(v.updatedAt) &&
    optional(isBoolean)(v.truncated) &&
    optional(isNonEmptyString)(v.linkedGoalId) &&
    optional(isStringArray)(v.completedVideoIds) &&
    optional(
      (x) => isPlainObject(x) && Object.values(x).every(isString)
    )(v.completedAtByVideoId) &&
    optional(isNonEmptyString)(v.progressUpdatedAt)
  );
}

function isKeyResult(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.title) &&
    isNumber(v.targetValue) &&
    isNumber(v.currentValue) &&
    isString(v.unit) &&
    optional(isNumber)(v.startValue) &&
    optional(oneOf(KEY_RESULT_DATA_SOURCE))(v.dataSource) &&
    optional(isString)(v.notes)
  );
}

function isGoalMilestone(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.title) &&
    isBoolean(v.isCompleted) &&
    optional(isString)(v.targetDate) &&
    optional(isString)(v.completedDate)
  );
}

function isGoalRelationshipScope(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    optional(isString)(v.startDate) &&
    optional(isString)(v.endDate) &&
    optional(isString)(v.note)
  );
}

function isGoalRelationship(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isNonEmptyString(v.goalId) &&
    oneOf(GOAL_ENTITY_TYPES)(v.entityType) &&
    isNonEmptyString(v.entityId) &&
    isNumber(v.weight) &&
    v.weight >= 0.1 &&
    v.weight <= 10 &&
    oneOf(GOAL_CONTRIBUTION_MODES)(v.contributionMode) &&
    isBoolean(v.included) &&
    isBoolean(v.includePriorProgress) &&
    optional(isGoalRelationshipScope)(v.scope) &&
    isNonEmptyString(v.createdAt) &&
    isNonEmptyString(v.updatedAt)
  );
}

function isGoalProgressEvent(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    oneOf(GOAL_PROGRESS_EVENT_TYPES)(v.type) &&
    isNonEmptyString(v.timestamp) &&
    optional(oneOf(GOAL_ENTITY_TYPES))(v.entityType) &&
    optional(isNonEmptyString)(v.entityId) &&
    optional(isString)(v.entityTitle) &&
    isString(v.summaryEn) &&
    isString(v.summaryAr)
  );
}

function isGoal(v: unknown): boolean {
  if (!isPlainObject(v)) return false;
  if (!isNonEmptyString(v.id)) return false;
  if (!isString(v.title)) return false;
  if (!oneOf(GOAL_CATEGORY)(v.category)) return false;
  if (!oneOf(GOAL_TIMEFRAME)(v.timeframe)) return false;
  if (!oneOf(GOAL_STATUS)(v.status)) return false;
  if (!optional(oneOf(GOAL_PRIORITY))(v.priority)) return false;
  if (!optional(isString)(v.description)) return false;
  if (!optional(isString)(v.startDate)) return false;
  if (!optional(isString)(v.deadline)) return false;
  if (!optional(isString)(v.visionNotes)) return false;
  if (!optional(isString)(v.color)) return false;
  if (!optional(isString)(v.archivedAt)) return false;
  if (!optional(isString)(v.createdAt)) return false;
  if (!optional(isString)(v.updatedAt)) return false;
  if (!optional(isStringArray)(v.visionImages)) return false;
  if (!optional(isStringArray)(v.linkedTaskIds)) return false;
  if (!optional(isStringArray)(v.linkedHabitIds)) return false;
  if (!optional(isStringArray)(v.linkedBookIds)) return false;
  if (!optional(isStringArray)(v.linkedArtProjectIds)) return false;
  if (
    !optional(
      (x) => Array.isArray(x) && x.every((r) => isGoalRelationship(r) && (r as { goalId: string }).goalId === v.id)
    )(v.relationships)
  ) {
    return false;
  }
  if (!optional(oneOf(GOAL_PROGRESS_MODES))(v.progressMode)) return false;
  if (
    !optional((x) => isNumber(x) && (x as number) >= 0 && (x as number) <= 100)(v.manualProgressPercent)
  ) {
    return false;
  }
  if (!optional((x) => isNumber(x) && (x as number) >= 0 && (x as number) <= 1)(v.manualWeight)) return false;
  if (!optional((x) => Array.isArray(x) && x.every(isGoalProgressEvent))(v.progressHistory)) return false;
  // keyResults is required by the type; accept only a well-formed array.
  if (!Array.isArray(v.keyResults) || !v.keyResults.every(isKeyResult)) return false;
  if (!optional((x) => Array.isArray(x) && x.every(isGoalMilestone))(v.milestones)) return false;
  return true;
}
// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

function isProjectPhase(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.title) &&
    isNumber(v.order) &&
    optional(isString)(v.description) &&
    optional(isString)(v.startDate) &&
    optional(isString)(v.targetDate) &&
    optional(isString)(v.completedAt)
  );
}

function isProjectStep(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.title) &&
    oneOf(PROJECT_STEP_STATUS)(v.status) &&
    isNumber(v.order) &&
    isStringArray(v.taskIds) &&
    optional(isString)(v.description) &&
    optional(isString)(v.phaseId) &&
    optional(isString)(v.completedAt) &&
    optional(isString)(v.blockedReason) &&
    optional(isString)(v.createdAt) &&
    optional(isString)(v.updatedAt)
  );
}

function isProjectNote(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    oneOf(PROJECT_NOTE_KIND)(v.kind) &&
    isString(v.body) &&
    optional(isString)(v.title) &&
    optional(isString)(v.convertedToStepId) &&
    optional(isString)(v.convertedToTaskId) &&
    optional(isString)(v.phaseId) &&
    optional(isBoolean)(v.pinned) &&
    optional(isString)(v.alternatives) &&
    optional(isString)(v.openQuestions) &&
    optional(isStringArray)(v.tags) &&
    optional(isString)(v.createdAt) &&
    optional(isString)(v.updatedAt)
  );
}

function isProjectResource(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    oneOf(PROJECT_RESOURCE_KIND)(v.kind) &&
    isString(v.title) &&
    optional(isString)(v.url) &&
    optional(isString)(v.dataUrl) &&
    optional(isString)(v.mimeType) &&
    optional(isNumber)(v.sizeBytes) &&
    optional(isString)(v.notes) &&
    optional(isString)(v.createdAt)
  );
}

function isProjectActivity(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    oneOf(PROJECT_ACTIVITY_TYPE)(v.type) &&
    isString(v.timestamp) &&
    isString(v.summary) &&
    optional(isString)(v.subjectId)
  );
}

function isProject(v: unknown): boolean {
  if (!isPlainObject(v)) return false;
  if (!isNonEmptyString(v.id)) return false;
  if (!isString(v.title)) return false;
  if (!oneOf(PROJECT_STATUS)(v.status)) return false;
  if (!isStringArray(v.goalIds)) return false;
  if (!optional(oneOf(PROJECT_CATEGORY))(v.category)) return false;
  if (!optional(isString)(v.description)) return false;
  if (!optional(isString)(v.purpose)) return false;
  if (!optional(isString)(v.desiredOutcome)) return false;
  if (!optional(isString)(v.definitionOfDone)) return false;
  if (!optional(isString)(v.startDate)) return false;
  if (!optional(isString)(v.targetDate)) return false;
  if (!optional(isString)(v.completedAt)) return false;
  if (!optional(isString)(v.archivedAt)) return false;
  if (!optional(isString)(v.blockers)) return false;
  if (!optional(isString)(v.healthNote)) return false;
  if (!optional(isNumber)(v.manualProgress)) return false;
  if (!optional(isString)(v.createdAt)) return false;
  if (!optional(isString)(v.updatedAt)) return false;
  if (!optional(isString)(v.lastMeaningfulUpdateAt)) return false;
  // The four collections and the activity log are required by the type; only a
  // well-formed array is accepted, so a restore can never produce a project whose
  // tabs would throw on first render.
  if (!Array.isArray(v.phases) || !v.phases.every(isProjectPhase)) return false;
  if (!Array.isArray(v.steps) || !v.steps.every(isProjectStep)) return false;
  if (!Array.isArray(v.notes) || !v.notes.every(isProjectNote)) return false;
  if (!Array.isArray(v.resources) || !v.resources.every(isProjectResource)) return false;
  if (!Array.isArray(v.activity) || !v.activity.every(isProjectActivity)) return false;
  return true;
}

function isBookQuote(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.quote) &&
    isString(v.date) &&
    optional(isString)(v.bookId) &&
    optional(isString)(v.bookTitle) &&
    optional(isString)(v.author) &&
    optional(isNumber)(v.page)
  );
}

function isBook(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.title) &&
    isString(v.author) &&
    isNumber(v.totalPages) &&
    isNumber(v.currentPage) &&
    oneOf(BOOK_STATUS)(v.status) &&
    optional(oneOf(BOOK_CATEGORY))(v.category) &&
    optional(isString)(v.coverColor) &&
    optional(isNumber)(v.rating) &&
    optional(isString)(v.notes) &&
    optional(isString)(v.startDate) &&
    optional(isString)(v.completedDate) &&
    optional(isString)(v.linkedGoalId) &&
    optional(isString)(v.archivedAt) &&
    optional(isBookCatalogMeta)(v.catalog) &&
    // A local cover is a `data:` image the reader owns; keep the check shape-only
    // (a string) rather than policing the payload, so a re-encoded image still restores.
    optional(isString)(v.coverDataUrl)
  );
}

/**
 * Imported catalogue metadata.
 *
 * `source` and `sourceId` identify where the record came from, so they are required
 * together. Everything else is optional: a provider may legitimately return a book
 * with no publisher, no description and no page count, and a restore must accept
 * exactly what was saved rather than demanding fields the catalogue never had.
 */
function isBookCatalogMeta(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    oneOf(['google_books', 'open_library'])(v.source) &&
    isNonEmptyString(v.sourceId) &&
    optional(isString)(v.subtitle) &&
    optional((x) => Array.isArray(x) && x.every(isString))(v.authors) &&
    optional(isString)(v.publisher) &&
    optional(isString)(v.publishedDate) &&
    optional(isString)(v.language) &&
    optional(isString)(v.isbn10) &&
    optional(isString)(v.isbn13) &&
    optional(isString)(v.description) &&
    optional((x) => Array.isArray(x) && x.every(isString))(v.categories) &&
    optional(isNumber)(v.pageCount) &&
    optional(isString)(v.edition) &&
    optional(isString)(v.coverUrl) &&
    optional(isString)(v.infoUrl) &&
    optional(isString)(v.fetchedAt)
  );
}

function isReadingSession(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.date) &&
    isString(v.bookId) &&
    isString(v.bookTitle) &&
    isNumber(v.pagesRead) &&
    isNumber(v.durationMinutes) &&
    isNumber(v.speedPagesPerHour) &&
    optional(isNumber)(v.startPage) &&
    optional(isNumber)(v.endPage) &&
    optional(isString)(v.notes) &&
    optional(isString)(v.quoteSnippet) &&
    optional(isString)(v.linkedGoalId)
  );
}

function isReadingData(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    optional((x) => Array.isArray(x) && x.every(isBook))(v.books) &&
    optional((x) => Array.isArray(x) && x.every(isReadingSession))(v.sessions) &&
    optional((x) => Array.isArray(x) && x.every(isBookQuote))(v.quotes) &&
    optional(isString)(v.activeBookId) &&
    optional(isNumber)(v.dailyTargetPages) &&
    optional(isNumber)(v.weeklyTargetPages) &&
    optional(isNumber)(v.annualTargetBooks) &&
    optional(isNumber)(v.totalPagesRead) &&
    optional(isNumber)(v.totalReadingMinutes)
  );
}

function isExerciseSet(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNumber(v.setNumber) &&
    isNumber(v.reps) &&
    isBoolean(v.completed) &&
    optional(isNumber)(v.weightKg) &&
    optional(isNumber)(v.restSeconds) &&
    optional(oneOf(WORKOUT_SET_TYPE))(v.type) &&
    optional(isNumber)(v.repsMax) &&
    optional(isNumber)(v.rir) &&
    optional(isNumber)(v.rpe) &&
    optional(isNumber)(v.durationSeconds) &&
    optional(isString)(v.supersetId)
  );
}

function isExerciseEntry(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.name) &&
    oneOf(EXERCISE_CATEGORY)(v.category) &&
    Array.isArray(v.sets) &&
    v.sets.every(isExerciseSet) &&
    optional(oneOf(MUSCLE_MOVEMENT))(v.movement) &&
    optional(isString)(v.notes) &&
    optional(isString)(v.catalogId) &&
    optional(oneOf(EXERCISE_TRACKING))(v.tracking) &&
    optional(isNumber)(v.restSeconds) &&
    optional(isBoolean)(v.unilateral) &&
    optional(isString)(v.supersetId) &&
    optional(isString)(v.progression) &&
    optional(isString)(v.cue)
  );
}

/** One training day inside a program week. */
function isProgramDay(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.name) &&
    Array.isArray(v.exercises) &&
    v.exercises.every(isExerciseEntry) &&
    optional(isString)(v.nameAr) &&
    optional(isBoolean)(v.isRest) &&
    optional(isString)(v.focus) &&
    optional(isString)(v.notes)
  );
}

function isProgramWeek(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    Array.isArray(v.days) &&
    v.days.every(isProgramDay) &&
    optional(isString)(v.name) &&
    optional(isString)(v.nameAr)
  );
}

function isProgramPhase(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.name) &&
    isStringArray(v.weekIds) &&
    optional(isString)(v.nameAr) &&
    optional(isString)(v.notes)
  );
}

function isWorkoutProgram(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    oneOf(TRAINING_SPLIT)(v.split) &&
    Array.isArray(v.weeks) &&
    v.weeks.every(isProgramWeek) &&
    optional(oneOf(PROGRAM_GOAL))(v.goal) &&
    optional(isNumber)(v.durationWeeks) &&
    optional(isNumber)(v.frequencyPerWeek) &&
    optional((x) => Array.isArray(x) && x.every(isProgramPhase))(v.phases) &&
    optional(isString)(v.startedAt) &&
    optional(isStringArray)(v.completedDayIds)
  );
}

/** Custom (user-authored) exercise stored in the workout habit data. */
function isCustomExercise(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.nameAr) &&
    isString(v.nameEn) &&
    oneOf(MUSCLE_MOVEMENT)(v.movement) &&
    oneOf(FITNESS_DIFFICULTY)(v.difficulty) &&
    oneOf(HOME_EQUIPMENT)(v.equipment) &&
    isNumber(v.defaultReps) &&
    isString(v.tipsAr) &&
    isString(v.category) &&
    isStringArray(v.primary) &&
    isStringArray(v.secondary) &&
    isString(v.pattern) &&
    isBoolean(v.unilateral) &&
    isString(v.illustrationKey) &&
    isString(v.tipsEn) &&
    isPlainObject(v.coaching)
  );
}

function isWorkoutSession(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.date) &&
    isString(v.title) &&
    oneOf(WORKOUT_TYPE)(v.workoutType) &&
    isNumber(v.durationMinutes) &&
    isNumber(v.volumeKg) &&
    isIntBetween(v.intensityRating, 1, 5) &&
    Array.isArray(v.exercises) &&
    v.exercises.every(isExerciseEntry) &&
    optional(isString)(v.routineId) &&
    optional(isNumber)(v.totalReps) &&
    optional(oneOf(FITNESS_DIFFICULTY))(v.difficultyLevel) &&
    optional(isString)(v.notes) &&
    optional(isNumber)(v.caloriesBurned) &&
    optional(isString)(v.linkedGoalId) &&
    optional(isString)(v.programId) &&
    optional(isString)(v.programDayId) &&
    optional(isString)(v.programDayName)
  );
}

function isWorkoutRoutine(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.name) &&
    isString(v.nameAr) &&
    oneOf(FITNESS_DIFFICULTY)(v.targetLevel) &&
    isNumber(v.estimatedMinutes) &&
    oneOf(WORKOUT_ROUTINE_CATEGORY)(v.category) &&
    Array.isArray(v.exercises) &&
    v.exercises.every(isExerciseEntry) &&
    optional(isString)(v.description) &&
    optional(isString)(v.descriptionAr) &&
    optional(isBoolean)(v.isCustom) &&
    optional(isBoolean)(v.isArchived) &&
    optional(isString)(v.archivedAt) &&
    optional(isWorkoutProgram)(v.program) &&
    optional(oneOf(WORKOUT_PROGRAM_STATUS))(v.status)
  );
}

function isWorkoutData(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    optional((x) => Array.isArray(x) && x.every(isWorkoutSession))(v.sessions) &&
    optional((x) => Array.isArray(x) && x.every(isWorkoutRoutine))(v.customRoutines) &&
    optional((x) => Array.isArray(x) && x.every(isCustomExercise))(v.customExercises) &&
    optional(isNumber)(v.weeklyTargetSessions) &&
    optional(isNumber)(v.monthlyTargetReps) &&
    optional(isNumber)(v.totalReps) &&
    optional(isNumber)(v.totalVolumeKg) &&
    optional(isNumber)(v.totalMinutes) &&
    optional(isNumber)(v.totalWorkouts) &&
    optional(isString)(v.favoriteRoutine)
  );
}

function isArtProject(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.title) &&
    oneOf(PROJECT_STAGE)(v.stage) &&
    oneOf(ART_MEDIUM)(v.medium) &&
    isString(v.startedDate) &&
    isNumber(v.totalMinutesSpent) &&
    isNumber(v.sessionsCount) &&
    optional(isString)(v.description) &&
    optional(isString)(v.completedDate) &&
    optional(isString)(v.thumbnailColor) &&
    optional(isStringArray)(v.tags) &&
    optional(isString)(v.notes) &&
    optional(isString)(v.linkedGoalId) &&
    optional(isBoolean)(v.isArchived) &&
    optional(isString)(v.archivedAt)
  );
}

function isArtworkPiece(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.title) &&
    oneOf(ART_MEDIUM)(v.medium) &&
    isNumber(v.durationMinutes) &&
    isString(v.completedDate) &&
    optional(isString)(v.projectId) &&
    optional(isString)(v.projectTitle) &&
    optional(isString)(v.notes) &&
    optional(isString)(v.promptTheme) &&
    optional(oneOf(PROJECT_STAGE))(v.stage) &&
    optional(isString)(v.linkedGoalId)
  );
}

function isDrawingData(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    optional((x) => Array.isArray(x) && x.every(isArtworkPiece))(v.pieces) &&
    optional((x) => Array.isArray(x) && x.every(isArtProject))(v.projects) &&
    optional(isNumber)(v.weeklyTargetHours) &&
    optional(isNumber)(v.totalDrawingMinutes) &&
    optional(isNumber)(v.totalSketches) &&
    optional(isString)(v.favoriteMedium)
  );
}

function isAyahRange(v: unknown): boolean {
  return isPlainObject(v) && isNumber(v.start) && isNumber(v.end);
}

function isSurahMemorizationState(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isIntBetween(v.surahNumber, 1, 114) &&
    oneOf(QURAN_SURAH_STATUS)(v.status) &&
    Array.isArray(v.memorizedAyahsRanges) &&
    v.memorizedAyahsRanges.every(isAyahRange) &&
    isNumber(v.memorizedAyahsCount) &&
    optional(isString)(v.lastReviewedDate) &&
    optional((x) => isIntBetween(x, 1, 5))(v.masteryRating) &&
    optional(isString)(v.notes)
  );
}

function isQuranSession(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.date) &&
    oneOf(QURAN_SESSION_TYPE)(v.type) &&
    isIntBetween(v.surahNumber, 1, 114) &&
    isString(v.surahName) &&
    isNumber(v.ayahStart) &&
    isNumber(v.ayahEnd) &&
    isNumber(v.ayahCount) &&
    isNumber(v.durationMinutes) &&
    oneOf(QURAN_RECITATION_QUALITY)(v.quality) &&
    optional(isString)(v.notes) &&
    optional(isNumber)(v.mistakesCount) &&
    optional(isString)(v.linkedGoalId)
  );
}

function isQuranRevisionSchedule(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNumber(v.revisionCycleDays) &&
    Array.isArray(v.currentReviewSurahs) &&
    v.currentReviewSurahs.every((n) => isIntBetween(n, 1, 114)) &&
    isNumber(v.targetDailyAyahs) &&
    isNumber(v.weeklyTargetRevisionMinutes) &&
    optional(isNumber)(v.dailyWirdJuz)
  );
}

function isQuranData(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    optional((x) => Array.isArray(x) && x.every(isSurahMemorizationState))(v.surahs) &&
    optional((x) => Array.isArray(x) && x.every(isQuranSession))(v.sessions) &&
    optional(isQuranRevisionSchedule)(v.revisionSchedule) &&
    optional(isNumber)(v.totalAyahsMemorized) &&
    optional(isNumber)(v.totalSurahsCompleted) &&
    optional(isNumber)(v.totalMemorizationMinutes) &&
    optional(isNumber)(v.totalRevisionMinutes) &&
    optional(isNumber)(v.dailyTargetAyahs) &&
    optional(isNumber)(v.activeSurahNumber)
  );
}

function isWalkingSession(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.date) &&
    isNumber(v.durationSeconds) &&
    isString(v.startedAt) &&
    isString(v.endedAt) &&
    optional(isNumber)(v.distanceKm) &&
    optional(isNumber)(v.steps) &&
    optional(isNumber)(v.pausedSeconds) &&
    optional(isString)(v.notes) &&
    optional(isString)(v.linkedGoalId)
  );
}

function isWalkingData(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    optional((x) => Array.isArray(x) && x.every(isWalkingSession))(v.sessions) &&
    optional(isNumber)(v.weeklyTargetMinutes) &&
    optional(isNumber)(v.totalWalkMinutes) &&
    optional(isNumber)(v.totalWalkSeconds) &&
    optional(isNumber)(v.totalWalks) &&
    optional(isNumber)(v.totalDistanceKm) &&
    optional(isNumber)(v.totalSteps)
  );
}

function isHabit(v: unknown): boolean {
  if (!isPlainObject(v)) return false;
  if (!isNonEmptyString(v.id)) return false;
  if (!isString(v.name)) return false;
  if (!oneOf(HABIT_TIME_OF_DAY)(v.timeOfDay)) return false;
  if (!oneOf(HABIT_FREQUENCY)(v.frequency)) return false;
  if (!oneOf(HABIT_CATEGORY)(v.category)) return false;
  if (!isNumber(v.targetPerDay)) return false;
  if (!optional(isString)(v.anchor)) return false;
  if (!optional(isString)(v.location)) return false;
  if (!optional((x) => Array.isArray(x) && x.every((d) => isIntBetween(d, 0, 6)))(v.customDays)) return false;
  if (!optional(isRecurrenceRule)(v.recurrence)) return false;
  if (!optional(isString)(v.unit)) return false;
  if (!optional(isNumber)(v.currentStreak)) return false;
  if (!optional(isNumber)(v.longestStreak)) return false;
  if (!optional(isNumber)(v.freezesRemaining)) return false;
  if (!optional(isStringArray)(v.freezesUsedDates)) return false;
  if (!optional(isStringArray)(v.completedDates)) return false;
  if (!optional(isString)(v.stackParentHabitId)) return false;
  if (!optional(isString)(v.linkedGoalId)) return false;
  if (!optional(isBoolean)(v.isArchived)) return false;
  if (!optional(isString)(v.archivedAt)) return false;
  if (!optional(oneOf(HABIT_STATUS))(v.status)) return false;
  if (!optional(isString)(v.createdAt)) return false;
  if (!optional(oneOf(SPECIALIZED_HABIT_TYPE))(v.specializedType)) return false;
  if (!optional(isReadingData)(v.readingData)) return false;
  if (!optional(isWorkoutData)(v.workoutData)) return false;
  if (!optional(isDrawingData)(v.drawingData)) return false;
  if (!optional(isWalkingData)(v.walkingData)) return false;
  if (!optional(isQuranData)(v.quranData)) return false;
  return true;
}

function isFocusSession(v: unknown): boolean {
  if (!isPlainObject(v)) return false;
  if (!isNonEmptyString(v.id)) return false;
  if (!isNumber(v.durationMinutes)) return false;
  if (!isNumber(v.targetMinutes)) return false;
  if (!isNumber(v.interruptionCount)) return false;
  if (!isIntBetween(v.preMood, 1, 5)) return false;
  if (v.postMood !== undefined && !isIntBetween(v.postMood, 1, 5)) return false;
  if (!isIntBetween(v.productivityScore, 1, 5)) return false;
  if (!isString(v.completedAt)) return false;
  if (!optional(isString)(v.taskId)) return false;
  if (!optional(isString)(v.taskTitle)) return false;
  if (!optional(isString)(v.notes)) return false;
  return true;
}

function isCanvasBoard(v: unknown): boolean {
  if (!isPlainObject(v) || !Array.isArray(v.nodes) || !Array.isArray(v.edges)) return false;
  const ids = new Set<string>();
  for (const node of v.nodes) {
    if (!isPlainObject(node) || !isNonEmptyString(node.id) || ids.has(node.id)) return false;
    if (!isNumber(node.x) || !isNumber(node.y) || !isString(node.title) || !isString(node.body) || !isString(node.color)) return false;
    ids.add(node.id);
  }
  const edgeIds = new Set<string>();
  for (const edge of v.edges) {
    if (!isPlainObject(edge) || !isNonEmptyString(edge.id) || edgeIds.has(edge.id)) return false;
    if (!isNonEmptyString(edge.from) || !isNonEmptyString(edge.to) || !ids.has(edge.from) || !ids.has(edge.to)) return false;
    edgeIds.add(edge.id);
  }
  return true;
}

function isExpense(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.title) &&
    isNumber(v.amount) &&
    oneOf(EXPENSE_TYPE)(v.type) &&
    oneOf(EXPENSE_CATEGORY)(v.category) &&
    isString(v.date) &&
    optional(isString)(v.notes)
  );
}

function isSavingsGoal(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.title) &&
    isNumber(v.targetAmount) &&
    isNumber(v.currentAmount) &&
    optional(isString)(v.targetDate) &&
    optional(isString)(v.icon)
  );
}

function isHealthMetric(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isString(v.date) &&
    isNumber(v.sleepHours) &&
    isIntBetween(v.sleepQuality, 0, 5) &&
    isNumber(v.hydrationMl) &&
    isNumber(v.targetHydrationMl) &&
    isBoolean(v.workoutLogged) &&
    isIntBetween(v.moodRating, 0, 5) &&
    optional(isString)(v.workoutType) &&
    optional(isNumber)(v.workoutMinutes) &&
    optional(isNumber)(v.weightKg) &&
    optional(isNumber)(v.cycleDay) &&
    optional(isNumber)(v.energyScore)
  );
}

function isJournalEntry(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.date) &&
    isString(v.whatWentWell) &&
    isString(v.whatDrainedEnergy) &&
    isString(v.planForTomorrow) &&
    isStringArray(v.gratitudeList) &&
    isIntBetween(v.mood, 1, 5) &&
    isBoolean(v.isEncrypted) &&
    isString(v.createdAt) &&
    optional(isString)(v.encryptedPayload)
  );
}

const JOURNAL_DOC_TYPES = ['markdown', 'text'];
const JOURNAL_DIRECTIONS = ['auto', 'rtl', 'ltr'];

function isJournalDocument(v: unknown): boolean {
  if (!isPlainObject(v)) return false;
  return (
    isNonEmptyString(v.id) &&
    isString(v.title) &&
    isString(v.content) &&
    typeof v.contentType === 'string' &&
    JOURNAL_DOC_TYPES.includes(v.contentType) &&
    isNonEmptyString(v.sourceFormat) &&
    (v.folderId === null || isString(v.folderId)) &&
    isNumber(v.sortOrder) &&
    isString(v.createdAt) &&
    isString(v.updatedAt) &&
    isStringArray(v.tags) &&
    isStringArray(v.aliases) &&
    isPlainObject(v.frontmatter) &&
    isBoolean(v.favorite) &&
    isBoolean(v.pinned) &&
    (v.archivedAt === null || isString(v.archivedAt)) &&
    (v.deletedAt === null || isString(v.deletedAt)) &&
    optional(isString)(v.dailyDate) &&
    optional((d) => typeof d === 'string' && JOURNAL_DIRECTIONS.includes(d))(v.direction) &&
    optional(isPlainObject)(v.importMetadata) &&
    optional(isPlainObject)(v.externalFileMetadata) &&
    optional(isString)(v.legacySourceId)
  );
}

function isJournalFolder(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.name) &&
    (v.parentId === null || isString(v.parentId)) &&
    isNumber(v.sortOrder) &&
    isString(v.createdAt) &&
    isString(v.updatedAt)
  );
}

function isSundayReview(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.date) &&
    isStringArray(v.wins) &&
    isStringArray(v.lessons) &&
    isString(v.energyAudit) &&
    isStringArray(v.topPrioritiesNextWeek) &&
    isString(v.completedAt)
  );
}

function isHistoryAuditLog(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    isNonEmptyString(v.id) &&
    isString(v.timestamp) &&
    oneOf(HISTORY_DOMAIN)(v.domain) &&
    oneOf(HISTORY_ACTION)(v.action) &&
    isString(v.title) &&
    isString(v.entityId) &&
    oneOf(HISTORY_ENTITY_TYPE)(v.entityType) &&
    optional(isString)(v.description) &&
    optional(isPlainObject)(v.metadata)
  );
}

/** A profile is a partial record: every field is optional, but present fields must be well-typed. */
function isProfile(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    optional(isString)(v.name) &&
    optional(isString)(v.email) &&
    optional(oneOf(PROFILE_THEME))(v.theme) &&
    optional(oneOf(PROFILE_LANGUAGE))(v.language) &&
    optional(isNumber)(v.experiencePoints) &&
    optional(isNumber)(v.level) &&
    optional(isBoolean)(v.biometricLocked) &&
    optional(isBoolean)(v.encryptionPassphraseSet) &&
    optional(isBoolean)(v.weeklySundayReviewDue) &&
    optional(isString)(v.lastSundayReviewDate)
  );
}

/** Strict backup check: every value is a complete metric keyed by its own date. */
function isHealthMapStrict(v: unknown): boolean {
  return (
    isPlainObject(v) &&
    Object.entries(v).every(([key, metric]) => isHealthMetric(metric) && (metric as HealthMetric).date === key)
  );
}

// ---------------------------------------------------------------------------
// Section -> validator table
// ---------------------------------------------------------------------------

const LIST_VALIDATORS: Record<string, (v: unknown) => boolean> = {
  tasks: isTask,
  habits: isHabit,
  goals: isGoal,
  projects: isProject,
  courses: isYoutubeCourse,
  focusSessions: isFocusSession,
  expenses: isExpense,
  savingsGoals: isSavingsGoal,
  journalEntries: isJournalEntry,
  sundayReviews: isSundayReview,
  historyAuditLogs: isHistoryAuditLog
};

const LIST_SECTIONS = Object.keys(LIST_VALIDATORS);

/** Sections whose presence identifies a legacy (v1, flat) NUQTA backup. */
const LEGACY_MARKERS = ['tasks', 'habits', 'goals'] as const;

/** Does `value` reference a goal id that exists in the imported backup? */
function isKnownGoal(value: unknown, goalIds: Set<string>): boolean {
  return typeof value === 'string' && goalIds.has(value);
}

/**
 * Relationship checks. A backup is only valid when every cross-entity reference it
 * contains resolves inside the SAME imported backup, so a restore can never leave a
 * dangling link behind:
 *   - goal -> linkedTaskIds / linkedHabitIds must resolve to entities present in the
 *     file (skipped when the referenced section is absent from the file, because such a
 *     file only replaces the sections it actually contains);
 *   - goal -> linkedBookIds must resolve to a book id inside some reading habit's
 *     `readingData.books` (skipped when the file carries no habits at all);
 *   - goal -> linkedArtProjectIds must resolve to a project id inside some drawing
 *     habit's `drawingData.projects` (skipped when the file carries no habits at all);
 *   - any entity carrying `linkedGoalId` must point at a goal in the file (skipped when
 *     the file contains no goals at all).
 * Returns the offending field name, or null when every relationship resolves.
 */
function findDanglingReference(data: BackupData, present: ReadonlySet<string>): string | null {
  const goals = data.goals ?? [];
  const goalIds = new Set(goals.map((g) => g.id));
  const taskIds = new Set((data.tasks ?? []).map((t) => t.id));
  const habitIds = new Set((data.habits ?? []).map((h) => h.id));
  const projectIds = new Set((data.projects ?? []).map((p) => p.id));
  const phaseIds = new Set<string>();
  for (const project of data.projects ?? []) {
    for (const phase of project.phases ?? []) phaseIds.add(phase.id);
  }
  const courseIds = new Set((data.courses ?? []).map((c) => c.id));
  const hasGoals = present.has('goals');
  const hasHabits = present.has('habits');
  const hasProjects = present.has('projects');
  const hasCourses = present.has('courses');

  // Book and art-project ids are nested inside habits, so they are only knowable when
  // the file actually carries a habits section.
  const bookIds = new Set<string>();
  const artProjectIds = new Set<string>();
  for (const habit of data.habits ?? []) {
    for (const book of habit.readingData?.books ?? []) bookIds.add(book.id);
    for (const project of habit.drawingData?.projects ?? []) artProjectIds.add(project.id);
  }

  for (const goal of goals) {
    if (present.has('tasks') && (goal.linkedTaskIds ?? []).some((id) => !taskIds.has(id))) return 'linkedTaskIds';
    if (present.has('habits') && (goal.linkedHabitIds ?? []).some((id) => !habitIds.has(id))) return 'linkedHabitIds';
    if (hasHabits && (goal.linkedBookIds ?? []).some((id) => !bookIds.has(id))) return 'linkedBookIds';
    if (hasHabits && (goal.linkedArtProjectIds ?? []).some((id) => !artProjectIds.has(id))) return 'linkedArtProjectIds';
  }

  // Canonical relationship rows are the authoritative links. Each one that names an
  // entity whose section is present in this file must resolve inside the same file.
  for (const goal of goals) {
    for (const rel of goal.relationships ?? []) {
      if (rel.goalId !== goal.id) return 'relationships';
      let resolved = true;
      if (rel.entityType === 'task') resolved = !present.has('tasks') || taskIds.has(rel.entityId);
      else if (rel.entityType === 'habit') resolved = !present.has('habits') || habitIds.has(rel.entityId);
      else if (rel.entityType === 'book') resolved = !hasHabits || bookIds.has(rel.entityId);
      else if (rel.entityType === 'artProject') resolved = !hasHabits || artProjectIds.has(rel.entityId);
      else if (rel.entityType === 'project') resolved = !hasProjects || projectIds.has(rel.entityId);
      else if (rel.entityType === 'projectPhase') resolved = !hasProjects || phaseIds.has(rel.entityId);
      else if (rel.entityType === 'course') resolved = !hasCourses || courseIds.has(rel.entityId);
      else resolved = false;
      if (!resolved) return 'relationships';
    }
  }

  // Projects own their goal links, and steps reference tasks. Both must resolve inside
  // the same file so a restore cannot leave a project pointing at a goal or task that
  // does not exist.
  if (hasProjects) {
    for (const project of data.projects ?? []) {
      if (present.has('goals') && (project.goalIds ?? []).some((id) => !goalIds.has(id))) return 'goalIds';
      if (present.has('tasks')) {
        for (const step of project.steps ?? []) {
          if ((step.taskIds ?? []).some((id) => !taskIds.has(id))) return 'taskIds';
        }
      }
    }
  }
  if (present.has('tasks')) {
    // A task names the project it executes for; that project must be in the file.
    if (hasProjects) {
      for (const task of data.tasks ?? []) {
        if (task.projectId !== undefined && !projectIds.has(task.projectId)) return 'projectId';
      }
    }
  }

  if (hasGoals) {
    const linkedGoalCarriers: unknown[] = [
      ...(data.tasks ?? []),
      ...(data.habits ?? []),
      ...(data.focusSessions ?? []),
      ...(hasCourses ? (data.courses ?? []) : [])
    ];
    for (const entity of linkedGoalCarriers) {
      const id = (entity as { linkedGoalId?: string }).linkedGoalId;
      if (id !== undefined && !isKnownGoal(id, goalIds)) return 'linkedGoalId';
    }
    for (const habit of data.habits ?? []) {
      if (habit.specializedType === 'reading') {
        for (const book of habit.readingData?.books ?? []) {
          if (book.linkedGoalId !== undefined && !isKnownGoal(book.linkedGoalId, goalIds)) return 'linkedGoalId';
        }
        for (const session of habit.readingData?.sessions ?? []) {
          if (session.linkedGoalId !== undefined && !isKnownGoal(session.linkedGoalId, goalIds)) return 'linkedGoalId';
        }
      }
      if (habit.specializedType === 'workout') {
        for (const session of habit.workoutData?.sessions ?? []) {
          if (session.linkedGoalId !== undefined && !isKnownGoal(session.linkedGoalId, goalIds)) return 'linkedGoalId';
        }
      }
      if (habit.specializedType === 'drawing') {
        for (const project of habit.drawingData?.projects ?? []) {
          if (project.linkedGoalId !== undefined && !isKnownGoal(project.linkedGoalId, goalIds)) return 'linkedGoalId';
        }
        for (const piece of habit.drawingData?.pieces ?? []) {
          if (piece.linkedGoalId !== undefined && !isKnownGoal(piece.linkedGoalId, goalIds)) return 'linkedGoalId';
        }
      }
      if (habit.specializedType === 'walking') {
        for (const session of habit.walkingData?.sessions ?? []) {
          if (session.linkedGoalId !== undefined && !isKnownGoal(session.linkedGoalId, goalIds)) return 'linkedGoalId';
        }
      }
      if (habit.specializedType === 'quran') {
        for (const session of habit.quranData?.sessions ?? []) {
          if (session.linkedGoalId !== undefined && !isKnownGoal(session.linkedGoalId, goalIds)) return 'linkedGoalId';
        }
      }
    }
  }

  return null;
}

/**
 * Validate a backup file COMPLETELY before anything is written.
 * Accepts the current envelope ({ app, version, exportedAt, data }) and the legacy flat
 * v1 shape. Every supported entity type is checked field-by-field, including allowed
 * values, nested structures and relevant cross-entity relationships.
 */
export function parseBackup(jsonString: string): ParseBackupResult {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonString);
  } catch {
    return { ok: false, error: 'invalid_json' };
  }
  if (!isPlainObject(raw)) return { ok: false, error: 'not_nuqta' };

  let source: Record<string, unknown>;
  let version: number;
  let legacy = false;

  if (raw.app !== undefined) {
    if (raw.app !== BACKUP_APP_ID) return { ok: false, error: 'not_nuqta' };
    if (typeof raw.version !== 'number' || !Number.isInteger(raw.version) || raw.version < 1) {
      return { ok: false, error: 'unsupported_version' };
    }
    if (raw.version > BACKUP_VERSION) return { ok: false, error: 'unsupported_version' };
    // The envelope metadata is required and must be well-formed.
    if (!isNonEmptyString(raw.exportedAt)) return { ok: false, error: 'invalid_section', section: 'exportedAt' };
    if (!isPlainObject(raw.data)) return { ok: false, error: 'invalid_section', section: 'data' };
    source = raw.data;
    version = raw.version;
  } else {
    // Legacy v1: flat keys. Must clearly look like a NUQTA export, not any JSON.
    if (!LEGACY_MARKERS.some((k) => Array.isArray(raw[k]))) return { ok: false, error: 'not_nuqta' };
    source = raw;
    version = 1;
    legacy = true;
  }

  const data: BackupData = {
    tasks: [],
    habits: [],
    goals: [],
    projects: [],
    focusSessions: [],
    healthMetrics: {},
    expenses: [],
    savingsGoals: [],
    journalEntries: [],
    sundayReviews: [],
    historyAuditLogs: []
  };
  const present = new Set<string>();

  for (const key of LIST_SECTIONS) {
    const value = source[key];
    if (value === undefined) continue;
    if (!Array.isArray(value)) return { ok: false, error: 'invalid_section', section: key };
    const isValid = LIST_VALIDATORS[key];
    if (!value.every(isValid)) return { ok: false, error: 'invalid_section', section: key };
    (data as unknown as Record<string, unknown>)[key] = value;
    present.add(key);
  }

  if (source.healthMetrics !== undefined) {
    if (!isHealthMapStrict(source.healthMetrics)) {
      return { ok: false, error: 'invalid_section', section: 'healthMetrics' };
    }
    data.healthMetrics = source.healthMetrics as Record<string, HealthMetric>;
  }

  if (source.profile !== undefined) {
    if (!isProfile(source.profile)) {
      return { ok: false, error: 'invalid_section', section: 'profile' };
    }
    data.profile = source.profile as Partial<UserProfile>;
  }

  if (source.canvasBoard !== undefined) {
    if (!isCanvasBoard(source.canvasBoard)) return { ok: false, error: 'invalid_section', section: 'canvasBoard' };
    data.canvasBoard = source.canvasBoard as BackupData['canvasBoard'];
  }

  if (source.canvas !== undefined) {
    const migrated = migrateCanvasState(source.canvas);
    if (!migrated || !isCanvasState(migrated)) return { ok: false, error: 'invalid_section', section: 'canvas' };
    data.canvas = migrated;
  }

  if (source.canvasAssets !== undefined) {
    if (!Array.isArray(source.canvasAssets) || !source.canvasAssets.every(isCanvasAssetRecord)) {
      return { ok: false, error: 'invalid_section', section: 'canvasAssets' };
    }
    const ids = new Set<string>();
    for (const asset of source.canvasAssets) {
      if (ids.has(asset.id)) return { ok: false, error: 'invalid_section', section: 'canvasAssets' };
      ids.add(asset.id);
    }
    data.canvasAssets = source.canvasAssets;
  }

  if (source.studioInstallations !== undefined) {
    if (!isStudioInstallations(source.studioInstallations)) return { ok: false, error: 'invalid_section', section: 'studioInstallations' };
    data.studioInstallations = source.studioInstallations;
  }

  if (source.studioUserData !== undefined) {
    if (!isStudioUserData(source.studioUserData)) return { ok: false, error: 'invalid_section', section: 'studioUserData' };
    data.studioUserData = source.studioUserData;
  }

  if (source.languageLab !== undefined) {
    const migrated = migrateLanguageLabState(source.languageLab);
    if (!migrated || !isLanguageLabState(migrated)) return { ok: false, error: 'invalid_section', section: 'languageLab' };
    data.languageLab = migrated;
  }

  if (source.journalDocuments !== undefined) {
    if (!Array.isArray(source.journalDocuments) || !source.journalDocuments.every(isJournalDocument)) {
      return { ok: false, error: 'invalid_section', section: 'journalDocuments' };
    }
    const ids = new Set<string>();
    for (const doc of source.journalDocuments) {
      if (ids.has(doc.id)) return { ok: false, error: 'invalid_section', section: 'journalDocuments' };
      ids.add(doc.id);
    }
    data.journalDocuments = source.journalDocuments as JournalDocument[];
  }

  if (source.journalFolders !== undefined) {
    if (!Array.isArray(source.journalFolders) || !source.journalFolders.every(isJournalFolder)) {
      return { ok: false, error: 'invalid_section', section: 'journalFolders' };
    }
    const ids = new Set<string>();
    for (const folder of source.journalFolders) {
      if (ids.has(folder.id) || (folder.parentId !== null && folder.parentId === folder.id)) {
        return { ok: false, error: 'invalid_section', section: 'journalFolders' };
      }
      ids.add(folder.id);
    }
    data.journalFolders = source.journalFolders as JournalFolder[];
  }

  if (source.journalAssets !== undefined) {
    if (!Array.isArray(source.journalAssets) || !source.journalAssets.every(isJournalAssetRecord)) {
      return { ok: false, error: 'invalid_section', section: 'journalAssets' };
    }
    const ids = new Set<string>();
    for (const asset of source.journalAssets) {
      if (ids.has(asset.id)) return { ok: false, error: 'invalid_section', section: 'journalAssets' };
      ids.add(asset.id);
    }
    data.journalAssets = source.journalAssets as JournalAssetRecord[];
  }

  if (data.studioInstallations !== undefined) {
    const separated = separateStudioUserData(data.studioInstallations, data.studioUserData ?? []);
    data.studioInstallations = separated.installations;
    data.studioUserData = separated.userData;
  }

  const dangling = findDanglingReference(data, present);
  if (dangling !== null) return { ok: false, error: 'invalid_section', section: dangling };

  return { ok: true, data, version, legacy };
}

export function buildBackupFile(data: BackupData, now: Date = new Date()): BackupFile {
  return { app: BACKUP_APP_ID, version: BACKUP_VERSION, exportedAt: now.toISOString(), data };
}
