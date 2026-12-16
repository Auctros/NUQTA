import {
  Task,
  Habit,
  Goal,
  Project,
  FocusSession,
  HealthMetric,
  ExpenseRecord,
  SavingsGoal,
  JournalEntry,
  UserProfile,
  SundayRitualReview,
  HistoryAuditLogEntry,
  AppNotification,
  NotificationPreferences,
  YoutubeCourse,
  StudioInstallation
} from '../types';
import { isStudioInstallations } from '../../studio-marketplace/shared/schema';
import { DEMO_TASKS, DEMO_HABITS, DEMO_GOALS, DEMO_EXPENSES, DEMO_SAVINGS_GOALS } from './demoData';
import { NuqtaIndexedDB, STORES } from './indexedDB';
import {
  BackupData,
  ParseBackupResult,
  BackupError,
  buildBackupFile,
  parseBackup,
  isHealthMap,
  isPlainObject,
  isRecordList
} from './backupSchema';

/** Kept importable from here for backward compatibility; the implementation lives in dateKey.ts. */
export { localDateKey } from './dateKey';

const KEY_PREFIX = 'nuqta_';

const STORAGE_KEYS = {
  TASKS: 'nuqta_tasks_v1',
  HABITS: 'nuqta_habits_v1',
  GOALS: 'nuqta_goals_v1',
  /**
   * Projects, phases, steps, notes, resources and activity.
   *
   * Projects are a synchronized section like goals, so a project created on one device
   * appears on the other. What is NOT stored here: tasks. A task linked to a project
   * keeps living in `nuqta_tasks_v1` and the project references it by id — storing a
   * task copy inside the project would create two records to keep in step, and the sync
   * layer would then have two independently-editable versions of one commitment.
   */
  PROJECTS: 'nuqta_projects_v1',
  FOCUS: 'nuqta_focus_sessions_v1',
  HEALTH: 'nuqta_health_v1',
  EXPENSES: 'nuqta_expenses_v1',
  SAVINGS: 'nuqta_savings_v1',
  JOURNAL: 'nuqta_journal_v1',
  PROFILE: 'nuqta_profile_v1',
  SUNDAY_REVIEWS: 'nuqta_sunday_reviews_v1',
  HISTORY_AUDIT: 'nuqta_history_audit_v1',
  NOTIFICATION_PREFS: 'nuqta_notification_prefs_v1',
  /**
   * Notifications are deliberately LOCAL-ONLY and absent from `SYNC_SECTION_KEYS`:
   * read/dismissed state is per-device (a nudge you cleared on your phone should not
   * vanish on your laptop), and the sync server rejects any store outside its fixed
   * allow-list. Keeping it out of the sync map is what makes that true by construction.
   */
  NOTIFICATIONS: 'nuqta_notifications_v1',
  /** YouTube course snapshots are synchronized as records; watch-progress remains per-device. */
  COURSES: 'nuqta_courses_v1',
  CANVAS: 'nuqta_canvas_v1',
  STUDIO_INSTALLS: 'nuqta_studio_installs_v1',
  META: 'nuqta_meta_v1'
} as const;

export const SCHEMA_VERSION = 1;
const MAX_QUARANTINE_COPIES = 3;

/**
 * Sections that participate in synchronization, mapped to their localStorage keys.
 * `META` is deliberately absent: local metadata is never synchronized.
 * Names match the server's ALLOWED_STORES exactly.
 */
export type SyncSectionName =
  | 'tasks'
  | 'habits'
  | 'goals'
  | 'projects'
  | 'focus_sessions'
  | 'health_metrics'
  | 'expenses'
  | 'savings_goals'
  | 'journal_entries'
  | 'profile'
  | 'sunday_reviews'
  | 'history_audit'
  | 'courses';

export const SYNC_SECTION_KEYS: Record<SyncSectionName, string> = {
  tasks: STORAGE_KEYS.TASKS,
  habits: STORAGE_KEYS.HABITS,
  goals: STORAGE_KEYS.GOALS,
  projects: STORAGE_KEYS.PROJECTS,
  focus_sessions: STORAGE_KEYS.FOCUS,
  health_metrics: STORAGE_KEYS.HEALTH,
  expenses: STORAGE_KEYS.EXPENSES,
  savings_goals: STORAGE_KEYS.SAVINGS,
  journal_entries: STORAGE_KEYS.JOURNAL,
  profile: STORAGE_KEYS.PROFILE,
  sunday_reviews: STORAGE_KEYS.SUNDAY_REVIEWS,
  history_audit: STORAGE_KEYS.HISTORY_AUDIT,
  courses: STORAGE_KEYS.COURSES
};

/** Something went wrong with persistence that the user should be told about. */
export interface StorageIssue {
  kind: 'write_failed' | 'corrupt';
  key: string;
  detail?: string;
}

interface StorageMeta {
  schemaVersion: number;
  createdAt: string;
  /** True while the data is the optional sample data, not the user's own. */
  demo?: boolean;
}

export type ImportResult =
  | { ok: true; version: number; legacy: boolean }
  | { ok: false; error: BackupError | 'write_failed'; section?: string };

const issues: StorageIssue[] = [];
const listeners = new Set<(issue: StorageIssue) => void>();

function report(issue: StorageIssue): void {
  issues.push(issue);
  listeners.forEach((fn) => {
    try {
      fn(issue);
    } catch {
      /* a broken listener must never break persistence */
    }
  });
}

/** Subscribe to persistence problems (quota exceeded, unreadable data...). */
export function subscribeStorageIssues(fn: (issue: StorageIssue) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Issues raised so far (so a late subscriber does not miss early ones). */
export function getStorageIssues(): StorageIssue[] {
  return [...issues];
}

export function clearStorageIssues(): void {
  issues.length = 0;
}

export function defaultProfile(): UserProfile {
  const lang =
    typeof navigator !== 'undefined' && /^ar/i.test(navigator.language || '') ? 'ar' : 'en';
  return {
    name: '',
    theme: 'light',
    language: lang,
    experiencePoints: 0,
    level: 1,
    biometricLocked: false,
    encryptionPassphraseSet: false,
    weeklySundayReviewDue: false
  };
}

/** Notification defaults: in-app always on, browser channel opt-in, every category on. */
export function defaultNotificationPreferences(): NotificationPreferences {
  return {
    inApp: true,
    browser: false,
    categories: {}
  };
}

/**
 * Coerce a stored value into valid preferences. An absent or malformed record yields the
 * defaults rather than throwing, so a corrupt value can never stop the app from loading.
 */
function normalizeNotificationPreferences(raw: unknown): NotificationPreferences {
  const base = defaultNotificationPreferences();
  if (!isPlainObject(raw)) return base;
  const categories: NotificationPreferences['categories'] = {};
  const storedCategories = isPlainObject(raw.categories) ? raw.categories : {};
  for (const [key, value] of Object.entries(storedCategories)) {
    if (typeof value === 'boolean') categories[key as keyof typeof categories] = value;
  }
  const quiet = isPlainObject(raw.quietHours) ? raw.quietHours : null;
  const validTime = (v: unknown): v is string => typeof v === 'string' && /^\d{2}:\d{2}$/.test(v);
  return {
    inApp: true,
    browser: raw.browser === true,
    categories,
    quietHours:
      quiet && validTime(quiet.start) && validTime(quiet.end)
        ? { enabled: quiet.enabled === true, start: quiet.start, end: quiet.end }
        : undefined
  };
}

function normalizeProfile(p: Partial<UserProfile> | null | undefined): UserProfile {
  const base = defaultProfile();
  const merged: UserProfile = { ...base, ...(p || {}) };
  if (merged.language !== 'en' && merged.language !== 'ar') merged.language = base.language;
  if (typeof merged.name !== 'string') merged.name = '';
  if (typeof merged.accentColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(merged.accentColor)) {
    delete merged.accentColor;
  } else {
    merged.accentColor = merged.accentColor.toLowerCase();
  }
  if (typeof merged.experiencePoints !== 'number' || !isFinite(merged.experiencePoints)) {
    merged.experiencePoints = 0;
  }
  if (typeof merged.level !== 'number' || !isFinite(merged.level) || merged.level < 1) merged.level = 1;
  return merged;
}

function isCanvasBoardData(value: unknown): value is NonNullable<BackupData['canvasBoard']> {
  if (!isPlainObject(value) || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) return false;
  const ids = new Set<string>();
  for (const node of value.nodes) {
    if (!isPlainObject(node) || typeof node.id !== 'string' || !node.id || ids.has(node.id)) return false;
    if (typeof node.x !== 'number' || !Number.isFinite(node.x) || typeof node.y !== 'number' || !Number.isFinite(node.y)) return false;
    if (typeof node.title !== 'string' || typeof node.body !== 'string' || typeof node.color !== 'string') return false;
    ids.add(node.id);
  }
  const edgeIds = new Set<string>();
  return value.edges.every((edge) => {
    if (!isPlainObject(edge) || typeof edge.id !== 'string' || !edge.id || edgeIds.has(edge.id)) return false;
    if (typeof edge.from !== 'string' || !ids.has(edge.from) || typeof edge.to !== 'string' || !ids.has(edge.to)) return false;
    edgeIds.add(edge.id);
    return true;
  });
}

/** Keep an unreadable value instead of letting the next save overwrite it. */
function quarantine(key: string, raw: string, reason: string): void {
  try {
    localStorage.setItem(`${key}__corrupt_${Date.now()}`, raw);
    const copies = Object.keys(localStorage)
      .filter((k) => k.startsWith(`${key}__corrupt_`))
      .sort();
    while (copies.length > MAX_QUARANTINE_COPIES) localStorage.removeItem(copies.shift() as string);
  } catch {
    /* storage is full: nothing more we can do */
  }
  console.warn(`NUQTA: "${key}" was unreadable (${reason}); a copy was preserved.`);
  report({ kind: 'corrupt', key, detail: reason });
}

/**
 * Pure read: never writes, never seeds. A missing key is just "no data yet".
 * An unreadable or wrongly-shaped value is preserved under *__corrupt_<time>.
 */
function readValue<T>(key: string, fallback: () => T, isValid: (v: unknown) => boolean): T {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return fallback();
  }
  if (raw === null) return fallback();
  try {
    const parsed = JSON.parse(raw);
    if (isValid(parsed)) return parsed as T;
    quarantine(key, raw, 'unexpected shape');
  } catch {
    quarantine(key, raw, 'invalid JSON');
  }
  return fallback();
}

function writeRaw(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    report({ kind: 'write_failed', key, detail: e instanceof Error ? e.name : String(e) });
    return false;
  }
}

/**
 * Read the localStorage metadata record, distinguishing three states:
 *   - { status: 'ok', meta }        a COMPLETE, well-formed record
 *   - { status: 'missing' }         no record at all (a genuinely fresh start)
 *   - { status: 'invalid' }         a record exists but is unreadable or wrongly shaped
 *
 * The distinction is safety-critical for recovery: an INVALID record must never be
 * read as "localStorage has no data", because that would let an older IndexedDB
 * mirror silently overwrite a dataset that is still present and recoverable.
 *
 * "Well-formed" means the WHOLE record is validated, not merely that `schemaVersion`
 * is numeric: a record with a numeric schemaVersion but a missing, malformed or
 * impossible `createdAt` (see `isValidCreatedAt`) is rejected as invalid.
 */
type MetaRead =
  | { status: 'ok'; meta: StorageMeta }
  | { status: 'missing' }
  | { status: 'invalid' };

/**
 * The exact `createdAt` format the application writes: `Date.prototype.toISOString()`,
 * a UTC ISO-8601 timestamp with millisecond precision (e.g. `2026-11-12T17:18:30.123Z`).
 */
const ISO_UTC_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * A real timestamp, not merely a string that looks like one. The value must match the
 * app's ISO-8601 UTC format AND survive a parse/re-serialize round-trip, which rejects
 * syntactically plausible but impossible dates such as `2026-13-01T00:00:00.000Z` or
 * `2026-02-30T00:00:00.000Z`. `"not-a-date"` fails the format check outright.
 */
function isValidCreatedAt(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_UTC_TIMESTAMP.test(value)) return false;
  const parsed = Date.parse(value);
  return !Number.isNaN(parsed) && new Date(parsed).toISOString() === value;
}

/** The complete metadata shape a valid record must satisfy. */
function isValidMetaShape(m: unknown): m is StorageMeta {
  if (!isPlainObject(m)) return false;
  const version = m.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return false;
  if (!isValidCreatedAt(m.createdAt)) return false;
  if (m.demo !== undefined && typeof m.demo !== 'boolean') return false;
  return true;
}

function readMetaState(): MetaRead {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEYS.META);
  } catch {
    // localStorage itself is unreadable; treat as unknown rather than "missing".
    return { status: 'invalid' };
  }
  if (raw === null) return { status: 'missing' };
  try {
    const m = JSON.parse(raw);
    if (isValidMetaShape(m)) return { status: 'ok', meta: m };
  } catch {
    /* fall through to invalid */
  }
  return { status: 'invalid' };
}

function readMeta(): StorageMeta | null {
  const state = readMetaState();
  return state.status === 'ok' ? state.meta : null;
}

/**
 * True only when localStorage still holds a live NUQTA *dataset* key.
 *
 * Two exclusions, both load-bearing:
 *  - The metadata record is excluded. A corrupt metadata record is exactly the case
 *    under investigation, and its presence must not be mistaken for "data is present".
 *  - Quarantined copies (`*__corrupt_*`) are excluded. They are evidence of a preserved
 *    unreadable value, not the live dataset, so they must not block recovery.
 *
 * The known dataset keys are matched explicitly rather than by the `nuqta_` prefix.
 * Sync bookkeeping (`nuqta_sync_device_id_v1`, cursor, outbox, baseline, …) shares that
 * prefix, so a prefix test reported "data present" on a device that had only ever minted
 * a device id — and `recoverFromMirrorIfNeeded()` would then refuse to restore the
 * user's real data from the mirror.
 *
 * Returns true on any read failure, so an unknown state is treated conservatively.
 */
function hasAnyNuqtaData(): boolean {
  try {
    // Every dataset key, excluding META by construction (see the note above).
    const datasetKeys = new Set<string>([...Object.values(SYNC_SECTION_KEYS), STORAGE_KEYS.CANVAS, STORAGE_KEYS.STUDIO_INSTALLS]);
    return Object.keys(localStorage).some(
      (k) => datasetKeys.has(k) && !k.includes('__corrupt_')
    );
  } catch {
    return true;
  }
}

function writeMeta(meta: StorageMeta): boolean {
  if (!writeRaw(STORAGE_KEYS.META, JSON.stringify(meta))) return false;
  void NuqtaIndexedDB.replaceAll(STORES.META, [{ id: 'meta', ...meta }]);
  return true;
}

function ensureMeta(): void {
  if (readMeta()) return;
  writeMeta({ schemaVersion: SCHEMA_VERSION, createdAt: new Date().toISOString() });
}

/**
 * Observe successful writes so a sync layer can capture changes.
 *
 * The listener runs strictly AFTER the value is durably in localStorage, and it is
 * never allowed to influence the result of `persist()`: a throw here must not turn a
 * successful local write into a failure, because local persistence must never depend
 * on synchronization. `restoreData`/`wipeAll`/`ensureMeta` bypass this on purpose —
 * a backup import is not a user edit and must not enqueue thousands of changes.
 */
export type LocalWriteListener = (section: SyncSectionName, value: unknown) => void;

const writeListeners = new Set<LocalWriteListener>();

export function onLocalWrite(fn: LocalWriteListener): () => void {
  writeListeners.add(fn);
  return () => {
    writeListeners.delete(fn);
  };
}

function notifyWrite(section: SyncSectionName, value: unknown): void {
  if (writeListeners.size === 0) return;
  for (const fn of writeListeners) {
    try {
      fn(section, value);
    } catch {
      /* sync must never break local persistence */
    }
  }
}

const KEY_TO_SECTION = new Map<string, SyncSectionName>(
  (Object.keys(SYNC_SECTION_KEYS) as SyncSectionName[]).map((name) => [
    SYNC_SECTION_KEYS[name],
    name
  ])
);

/** Persist one section to localStorage (source of truth); mirror to IndexedDB on success. */
function persist(key: string, value: unknown, mirror: () => Promise<unknown>): boolean {
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch (e) {
    report({ kind: 'write_failed', key, detail: 'not serializable' });
    return false;
  }
  if (!writeRaw(key, serialized)) return false;
  ensureMeta();
  const section = KEY_TO_SECTION.get(key);
  if (section) notifyWrite(section, value);
  void mirror();
  return true;
}

const asList = <T>(): T[] => [];

/**
 * Storage design:
 *  - localStorage is the single SOURCE OF TRUTH (synchronous reads for first render).
 *  - IndexedDB is an exact MIRROR (replace-all on every save, so deletions propagate),
 *    used only to recover when localStorage has been lost but the mirror survived.
 *  - Reads never write. A first run is genuinely empty. Sample data is opt-in.
 */
export class NuqtaStorageEngine {
  // Tasks
  static getTasks(): Task[] {
    return readValue(STORAGE_KEYS.TASKS, asList<Task>, isRecordList);
  }
  static saveTasks(tasks: Task[]): boolean {
    return persist(STORAGE_KEYS.TASKS, tasks, () => NuqtaIndexedDB.replaceAll(STORES.TASKS, tasks));
  }

  // Habits
  static getHabits(): Habit[] {
    return readValue(STORAGE_KEYS.HABITS, asList<Habit>, isRecordList);
  }
  static saveHabits(habits: Habit[]): boolean {
    return persist(STORAGE_KEYS.HABITS, habits, () => NuqtaIndexedDB.replaceAll(STORES.HABITS, habits));
  }

  // Goals
  static getGoals(): Goal[] {
    return readValue(STORAGE_KEYS.GOALS, asList<Goal>, isRecordList);
  }
  static saveGoals(goals: Goal[]): boolean {
    return persist(STORAGE_KEYS.GOALS, goals, () => NuqtaIndexedDB.replaceAll(STORES.GOALS, goals));
  }

  // Projects (phases, steps, notes, resources and activity live inside the record)
  static getProjects(): Project[] {
    return readValue(STORAGE_KEYS.PROJECTS, asList<Project>, isRecordList);
  }
  static saveProjects(projects: Project[]): boolean {
    return persist(STORAGE_KEYS.PROJECTS, projects, () =>
      NuqtaIndexedDB.replaceAll(STORES.PROJECTS, projects)
    );
  }

  // Focus sessions
  static getFocusSessions(): FocusSession[] {
    return readValue(STORAGE_KEYS.FOCUS, asList<FocusSession>, isRecordList);
  }
  static saveFocusSessions(sessions: FocusSession[]): boolean {
    return persist(STORAGE_KEYS.FOCUS, sessions, () => NuqtaIndexedDB.replaceAll(STORES.FOCUS, sessions));
  }

  // Health: only what the user actually logged. No invented values.
  static getHealthMetrics(): Record<string, HealthMetric> {
    return readValue(STORAGE_KEYS.HEALTH, () => ({}) as Record<string, HealthMetric>, isHealthMap);
  }
  static saveHealthMetrics(metrics: Record<string, HealthMetric>): boolean {
    return persist(STORAGE_KEYS.HEALTH, metrics, () =>
      NuqtaIndexedDB.replaceAll(STORES.HEALTH, Object.values(metrics))
    );
  }

  // Expenses
  static getExpenses(): ExpenseRecord[] {
    return readValue(STORAGE_KEYS.EXPENSES, asList<ExpenseRecord>, isRecordList);
  }
  static saveExpenses(expenses: ExpenseRecord[]): boolean {
    return persist(STORAGE_KEYS.EXPENSES, expenses, () => NuqtaIndexedDB.replaceAll(STORES.EXPENSES, expenses));
  }

  // Savings goals
  static getSavingsGoals(): SavingsGoal[] {
    return readValue(STORAGE_KEYS.SAVINGS, asList<SavingsGoal>, isRecordList);
  }
  static saveSavingsGoals(savings: SavingsGoal[]): boolean {
    return persist(STORAGE_KEYS.SAVINGS, savings, () => NuqtaIndexedDB.replaceAll(STORES.SAVINGS, savings));
  }

  // Journal
  static getJournalEntries(): JournalEntry[] {
    return readValue(STORAGE_KEYS.JOURNAL, asList<JournalEntry>, isRecordList);
  }
  static saveJournalEntries(entries: JournalEntry[]): boolean {
    return persist(STORAGE_KEYS.JOURNAL, entries, () => NuqtaIndexedDB.replaceAll(STORES.JOURNAL, entries));
  }

  // Profile
  static getProfile(): UserProfile {
    const stored = readValue<UserProfile | null>(STORAGE_KEYS.PROFILE, () => null, isPlainObject);
    return normalizeProfile(stored);
  }
  static saveProfile(profile: UserProfile): boolean {
    return persist(STORAGE_KEYS.PROFILE, profile, () =>
      NuqtaIndexedDB.replaceAll(STORES.PROFILE, [{ id: 'primary', ...profile }])
    );
  }

  // Sunday rituals
  static getSundayReviews(): SundayRitualReview[] {
    return readValue(STORAGE_KEYS.SUNDAY_REVIEWS, asList<SundayRitualReview>, isRecordList);
  }
  static saveSundayReviews(reviews: SundayRitualReview[]): boolean {
    return persist(STORAGE_KEYS.SUNDAY_REVIEWS, reviews, () =>
      NuqtaIndexedDB.replaceAll(STORES.SUNDAY_REVIEWS, reviews)
    );
  }

  // History audit log
  static getHistoryAuditLogs(): HistoryAuditLogEntry[] {
    return readValue(STORAGE_KEYS.HISTORY_AUDIT, asList<HistoryAuditLogEntry>, isRecordList);
  }
  static saveHistoryAuditLogs(logs: HistoryAuditLogEntry[]): boolean {
    return persist(STORAGE_KEYS.HISTORY_AUDIT, logs, () => NuqtaIndexedDB.replaceAll(STORES.HISTORY_AUDIT, logs));
  }

  // Notifications — local-only (never synchronized; see STORAGE_KEYS.NOTIFICATIONS).
  static getNotifications(): AppNotification[] {
    return readValue(STORAGE_KEYS.NOTIFICATIONS, asList<AppNotification>, isRecordList);
  }
  static saveNotifications(notifications: AppNotification[]): boolean {
    return persist(STORAGE_KEYS.NOTIFICATIONS, notifications, () =>
      NuqtaIndexedDB.replaceAll(STORES.NOTIFICATIONS, notifications)
    );
  }

  // Imported YouTube courses — synchronized snapshots; watch progress is device-local.
  static getCourses(): YoutubeCourse[] {
    return readValue(STORAGE_KEYS.COURSES, asList<YoutubeCourse>, isRecordList);
  }
  static saveCourses(courses: YoutubeCourse[]): boolean {
    return persist(STORAGE_KEYS.COURSES, courses, () => NuqtaIndexedDB.replaceAll(STORES.COURSES, courses));
  }

  static getCanvasBoard(): NonNullable<BackupData['canvasBoard']> {
    const board = readValue<unknown>(STORAGE_KEYS.CANVAS, () => ({ nodes: [], edges: [] }), isCanvasBoardData);
    return isCanvasBoardData(board) ? board : { nodes: [], edges: [] };
  }
  static saveCanvasBoard(board: NonNullable<BackupData['canvasBoard']>): boolean {
    if (!isCanvasBoardData(board)) return false;
    return persist(STORAGE_KEYS.CANVAS, board, () =>
      NuqtaIndexedDB.replaceAll(STORES.CANVAS, [{ id: 'primary', ...board }])
    );
  }

  static getStudioInstallations(): StudioInstallation[] {
    return readValue<StudioInstallation[]>(STORAGE_KEYS.STUDIO_INSTALLS, () => [], isStudioInstallations);
  }
  static saveStudioInstallations(installations: StudioInstallation[]): boolean {
    if (!isStudioInstallations(installations)) return false;
    return persist(STORAGE_KEYS.STUDIO_INSTALLS, installations, () =>
      NuqtaIndexedDB.replaceAll(STORES.STUDIO_INSTALLS, installations)
    );
  }

  // Notification preferences — a singleton in its own key, mirrored with `put` so it
  // cannot overwrite the `meta` record that shares the META store.
  static getNotificationPreferences(): NotificationPreferences {
    return normalizeNotificationPreferences(
      readValue<unknown>(STORAGE_KEYS.NOTIFICATION_PREFS, () => null, () => true)
    );
  }
  static saveNotificationPreferences(prefs: NotificationPreferences): boolean {
    return persist(STORAGE_KEYS.NOTIFICATION_PREFS, prefs, () =>
      NuqtaIndexedDB.put(STORES.META, { id: 'notification_prefs', ...prefs })
    );
  }

  // ---------------------------------------------------------------- backup

  /** Snapshot of everything currently stored. Side-effect free. */
  static collectData(): BackupData {
    return {
      tasks: this.getTasks(),
      habits: this.getHabits(),
      goals: this.getGoals(),
      projects: this.getProjects(),
      focusSessions: this.getFocusSessions(),
      healthMetrics: this.getHealthMetrics(),
      expenses: this.getExpenses(),
      savingsGoals: this.getSavingsGoals(),
      journalEntries: this.getJournalEntries(),
      profile: this.getProfile(),
      sundayReviews: this.getSundayReviews(),
      historyAuditLogs: this.getHistoryAuditLogs(),
      canvasBoard: this.getCanvasBoard(),
      studioInstallations: this.getStudioInstallations()
    };
  }

  /** Versioned backup file contents (v2 envelope). Side-effect free. */
  static exportFullBackup(): string {
    return JSON.stringify(buildBackupFile(this.collectData()), null, 2);
  }

  /** Check a backup file without touching any stored data. */
  static validateBackup(jsonString: string): ParseBackupResult {
    return parseBackup(jsonString);
  }

  /**
   * Replace ALL stored data with a backup. The file is validated in full first,
   * then written all-or-nothing: if any write fails, every key is rolled back.
   */
  static importBackup(jsonString: string): ImportResult {
    const parsed = parseBackup(jsonString);
    if (!parsed.ok) return parsed;
    const ok = this.restoreData(parsed.data);
    if (!ok) return { ok: false, error: 'write_failed' };
    return { ok: true, version: parsed.version, legacy: parsed.legacy };
  }

  /** Atomic full replace of localStorage + mirror refresh. */
  static restoreData(data: BackupData, meta?: Partial<StorageMeta>): boolean {
    const profile = data.profile ? normalizeProfile(data.profile) : this.getProfile();
    const previousMeta = readMeta();
    const requested = meta ?? {};
    const nextMeta: StorageMeta = {
      schemaVersion: SCHEMA_VERSION,
      // Never persist a metadata value our own reader would reject. A legacy or corrupt
      // mirror can carry a non-timestamp `createdAt`; falling back to the previous valid
      // value (or now) keeps recovery from writing a record it would then call invalid.
      createdAt: isValidCreatedAt(requested.createdAt)
        ? requested.createdAt
        : previousMeta?.createdAt ?? new Date().toISOString(),
      ...(typeof requested.demo === 'boolean' ? { demo: requested.demo } : {})
    };

    const entries: Array<[string, unknown]> = [
      [STORAGE_KEYS.TASKS, data.tasks],
      [STORAGE_KEYS.HABITS, data.habits],
      [STORAGE_KEYS.GOALS, data.goals],
      [STORAGE_KEYS.PROJECTS, data.projects],
      [STORAGE_KEYS.FOCUS, data.focusSessions],
      [STORAGE_KEYS.HEALTH, data.healthMetrics],
      [STORAGE_KEYS.EXPENSES, data.expenses],
      [STORAGE_KEYS.SAVINGS, data.savingsGoals],
      [STORAGE_KEYS.JOURNAL, data.journalEntries],
      [STORAGE_KEYS.PROFILE, profile],
      [STORAGE_KEYS.SUNDAY_REVIEWS, data.sundayReviews],
      [STORAGE_KEYS.HISTORY_AUDIT, data.historyAuditLogs],
      [STORAGE_KEYS.META, nextMeta]
    ];
    if (data.courses !== undefined) entries.push([STORAGE_KEYS.COURSES, data.courses]);
    if (data.canvasBoard !== undefined) entries.push([STORAGE_KEYS.CANVAS, data.canvasBoard]);
    if (data.studioInstallations !== undefined) entries.push([STORAGE_KEYS.STUDIO_INSTALLS, data.studioInstallations]);

    const serialized: Array<[string, string]> = [];
    try {
      for (const [key, value] of entries) serialized.push([key, JSON.stringify(value)]);
    } catch {
      report({ kind: 'write_failed', key: 'restore', detail: 'not serializable' });
      return false;
    }

    const previous = serialized.map(([key]) => [key, localStorage.getItem(key)] as const);
    try {
      for (const [key, value] of serialized) localStorage.setItem(key, value);
    } catch (e) {
      for (const [key, old] of previous) {
        try {
          if (old === null) localStorage.removeItem(key);
          else localStorage.setItem(key, old);
        } catch {
          /* best effort rollback */
        }
      }
      report({ kind: 'write_failed', key: 'restore', detail: e instanceof Error ? e.name : String(e) });
      return false;
    }

    void this.refreshMirror({ ...data, profile }, nextMeta);
    return true;
  }

  private static async refreshMirror(data: BackupData, meta: StorageMeta): Promise<void> {
    await Promise.all([
      NuqtaIndexedDB.replaceAll(STORES.TASKS, data.tasks),
      NuqtaIndexedDB.replaceAll(STORES.HABITS, data.habits),
      NuqtaIndexedDB.replaceAll(STORES.GOALS, data.goals),
      NuqtaIndexedDB.replaceAll(STORES.PROJECTS, data.projects),
      NuqtaIndexedDB.replaceAll(STORES.FOCUS, data.focusSessions),
      NuqtaIndexedDB.replaceAll(STORES.HEALTH, Object.values(data.healthMetrics)),
      NuqtaIndexedDB.replaceAll(STORES.EXPENSES, data.expenses),
      NuqtaIndexedDB.replaceAll(STORES.SAVINGS, data.savingsGoals),
      NuqtaIndexedDB.replaceAll(STORES.JOURNAL, data.journalEntries),
      NuqtaIndexedDB.replaceAll(STORES.PROFILE, [{ id: 'primary', ...data.profile }]),
      NuqtaIndexedDB.replaceAll(STORES.SUNDAY_REVIEWS, data.sundayReviews),
      NuqtaIndexedDB.replaceAll(STORES.HISTORY_AUDIT, data.historyAuditLogs),
      NuqtaIndexedDB.replaceAll(STORES.COURSES, data.courses ?? this.getCourses()),
      ...(data.canvasBoard !== undefined ? [NuqtaIndexedDB.replaceAll(STORES.CANVAS, [{ id: 'primary', ...data.canvasBoard }])] : []),
      ...(data.studioInstallations !== undefined ? [NuqtaIndexedDB.replaceAll(STORES.STUDIO_INSTALLS, data.studioInstallations)] : []),
      NuqtaIndexedDB.replaceAll(STORES.META, [{ id: 'meta', ...meta }])
    ]);
  }

  // -------------------------------------------------------------- recovery

  /**
   * If localStorage has lost NUQTA's data but the IndexedDB mirror still has it,
   * restore from the mirror. A deliberate wipe clears BOTH, so it is never undone.
   * Call once at startup, before the store initialises. Resolves true if restored.
   *
   * Safety rules (an unreadable or ambiguous state must never cost the user data):
   *  - A well-formed metadata record means localStorage is intact: never recover.
   *  - A corrupt or absent metadata record is NOT proof that the dataset is gone.
   *    If any NUQTA dataset key still exists, the state is ambiguous and localStorage
   *    is preserved untouched (a stale mirror must never overwrite it).
   *  - The mirror is only restored when localStorage genuinely holds no NUQTA data
   *    and the mirror actually has something to offer.
   */
  static async recoverCoursesFromMirrorIfNeeded(): Promise<boolean> {
    // Courses became synchronized after the original mirror-recovery path was written.
    // If their localStorage key alone was lost, restore this exact mirrored section
    // without overwriting any other live NUQTA data.
    let missing = false;
    try {
      missing = localStorage.getItem(STORAGE_KEYS.COURSES) === null;
    } catch {
      return false;
    }
    if (!missing) return false;

    const courses = await NuqtaIndexedDB.getAll<YoutubeCourse>(STORES.COURSES);
    if (courses.length === 0 || !isRecordList(courses)) return false;
    try {
      return writeRaw(STORAGE_KEYS.COURSES, JSON.stringify(courses));
    } catch {
      return false;
    }
  }

  static async recoverCanvasFromMirrorIfNeeded(): Promise<boolean> {
    let missing = false;
    try { missing = localStorage.getItem(STORAGE_KEYS.CANVAS) === null; } catch { return false; }
    if (!missing) return false;
    const rows = await NuqtaIndexedDB.getAll<{ id: string; nodes: unknown; edges: unknown }>(STORES.CANVAS);
    const board = rows.find((row) => row.id === 'primary');
    if (!board || !isCanvasBoardData(board)) return false;
    try { return writeRaw(STORAGE_KEYS.CANVAS, JSON.stringify({ nodes: board.nodes, edges: board.edges })); } catch { return false; }
  }

  static async recoverStudioInstallationsFromMirrorIfNeeded(): Promise<boolean> {
    let missing = false;
    try { missing = localStorage.getItem(STORAGE_KEYS.STUDIO_INSTALLS) === null; } catch { return false; }
    if (!missing) return false;
    const installations = await NuqtaIndexedDB.getAll<StudioInstallation>(STORES.STUDIO_INSTALLS);
    if (!isStudioInstallations(installations) || installations.length === 0) return false;
    return writeRaw(STORAGE_KEYS.STUDIO_INSTALLS, JSON.stringify(installations));
  }

  static async recoverFromMirrorIfNeeded(): Promise<boolean> {
    const metaState = readMetaState();
    if (metaState.status === 'ok') {
      const [courses, canvas, studios] = await Promise.all([this.recoverCoursesFromMirrorIfNeeded(), this.recoverCanvasFromMirrorIfNeeded(), this.recoverStudioInstallationsFromMirrorIfNeeded()]);
      return courses || canvas || studios;
    }

    // A corrupt/missing metadata record alone is NOT proof that localStorage lost its
    // data. Only recover when localStorage is genuinely empty of NUQTA dataset keys.
    if (hasAnyNuqtaData()) {
      if (metaState.status === 'invalid') {
        report({
          kind: 'corrupt',
          key: STORAGE_KEYS.META,
          detail: 'unreadable metadata with localStorage data still present; recovery skipped to preserve it'
        });
      }
      const [courses, canvas, studios] = await Promise.all([this.recoverCoursesFromMirrorIfNeeded(), this.recoverCanvasFromMirrorIfNeeded(), this.recoverStudioInstallationsFromMirrorIfNeeded()]);
      return courses || canvas || studios;
    }

    const metaRows = await NuqtaIndexedDB.getAll<StorageMeta & { id: string }>(STORES.META);
    if (metaRows.length === 0) return false;

    const [tasks, habits, goals, projects, focusSessions, health, expenses, savingsGoals, journalEntries, profiles, sundayReviews, historyAuditLogs, courses, canvasRows, studioInstallations] =
      await Promise.all([
        NuqtaIndexedDB.getAll<Task>(STORES.TASKS),
        NuqtaIndexedDB.getAll<Habit>(STORES.HABITS),
        NuqtaIndexedDB.getAll<Goal>(STORES.GOALS),
        NuqtaIndexedDB.getAll<Project>(STORES.PROJECTS),
        NuqtaIndexedDB.getAll<FocusSession>(STORES.FOCUS),
        NuqtaIndexedDB.getAll<HealthMetric>(STORES.HEALTH),
        NuqtaIndexedDB.getAll<ExpenseRecord>(STORES.EXPENSES),
        NuqtaIndexedDB.getAll<SavingsGoal>(STORES.SAVINGS),
        NuqtaIndexedDB.getAll<JournalEntry>(STORES.JOURNAL),
        NuqtaIndexedDB.getAll<UserProfile & { id: string }>(STORES.PROFILE),
        NuqtaIndexedDB.getAll<SundayRitualReview>(STORES.SUNDAY_REVIEWS),
        NuqtaIndexedDB.getAll<HistoryAuditLogEntry>(STORES.HISTORY_AUDIT),
        NuqtaIndexedDB.getAll<YoutubeCourse>(STORES.COURSES),
        NuqtaIndexedDB.getAll<{ id: string; nodes: unknown; edges: unknown }>(STORES.CANVAS),
        NuqtaIndexedDB.getAll<StudioInstallation>(STORES.STUDIO_INSTALLS)
      ]);
    const canvas = canvasRows.find((row) => row.id === 'primary');
    const canvasBoard = canvas && isCanvasBoardData(canvas) ? { nodes: canvas.nodes, edges: canvas.edges } as NonNullable<BackupData['canvasBoard']> : undefined;

    const mirrorHasData =
      tasks.length > 0 ||
      habits.length > 0 ||
      goals.length > 0 ||
      projects.length > 0 ||
      focusSessions.length > 0 ||
      health.length > 0 ||
      expenses.length > 0 ||
      savingsGoals.length > 0 ||
      journalEntries.length > 0 ||
      courses.length > 0 ||
      studioInstallations.length > 0 ||
      (canvasBoard !== undefined && (canvasBoard.nodes.length > 0 || canvasBoard.edges.length > 0)) ||
      profiles.length > 0 ||
      sundayReviews.length > 0 ||
      historyAuditLogs.length > 0;
    if (!mirrorHasData) return false;

    const healthMetrics: Record<string, HealthMetric> = {};
    health.forEach((h) => {
      healthMetrics[h.date] = h;
    });
    const stripId = (p?: UserProfile & { id?: string }): Partial<UserProfile> | undefined => {
      if (!p) return undefined;
      const { id: _id, ...rest } = p;
      return rest;
    };

    const data: BackupData = {
      tasks,
      habits,
      goals,
      projects,
      focusSessions,
      healthMetrics,
      expenses,
      savingsGoals,
      journalEntries,
      profile: stripId(profiles[0]),
      sundayReviews,
      historyAuditLogs,
      courses,
      ...(canvasBoard ? { canvasBoard } : {}),
      ...(isStudioInstallations(studioInstallations) ? { studioInstallations } : {})
    };
    const { id: _metaId, ...meta } = metaRows[0];
    return this.restoreData(data, meta);
  }

  // ------------------------------------------------------------ sample data

  /** True when the user has no content of their own yet. */
  static isEmpty(): boolean {
    const canvas = this.getCanvasBoard();
    const studios = this.getStudioInstallations();
    return (
      this.getTasks().length === 0 &&
      this.getHabits().length === 0 &&
      this.getGoals().length === 0 &&
      this.getExpenses().length === 0 &&
      this.getSavingsGoals().length === 0 &&
      this.getJournalEntries().length === 0 &&
      this.getFocusSessions().length === 0 &&
      canvas.nodes.length === 0 &&
      canvas.edges.length === 0 &&
      studios.length === 0
    );
  }

  static isDemo(): boolean {
    return readMeta()?.demo === true;
  }

  /**
   * OPT-IN sample data, only into an empty app, and flagged as demo.
   * Never touches the profile or journal.
   */
  static loadDemoData(): boolean {
    if (!this.isEmpty()) return false;
    const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
    const base = this.collectData();
    return this.restoreData(
      {
        ...base,
        tasks: clone(DEMO_TASKS),
        habits: clone(DEMO_HABITS),
        goals: clone(DEMO_GOALS),
        expenses: clone(DEMO_EXPENSES),
        savingsGoals: clone(DEMO_SAVINGS_GOALS)
      },
      { demo: true }
    );
  }

  // ------------------------------------------------------------------ wipe

  /**
   * Delete every NUQTA record from BOTH localStorage and IndexedDB.
   * Only touches keys that start with "nuqta_" (other apps on the same origin are untouched).
   * Resolves true only when both stores were fully cleared.
   */
  static async wipeAll(): Promise<boolean> {
    // Mirror first: if it cannot be cleared, keep localStorage so the mirror cannot
    // later "recover" data the user asked to delete.
    const mirrorCleared = await NuqtaIndexedDB.wipeAll();
    if (!mirrorCleared) return false;
    let localCleared = true;
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith(KEY_PREFIX))
        .forEach((k) => localStorage.removeItem(k));
    } catch {
      localCleared = false;
    }
    clearStorageIssues();
    return localCleared;
  }
}
