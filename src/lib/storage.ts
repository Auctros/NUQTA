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
  JournalDocument,
  JournalFolder,
  JournalAssetRecord,
  UserProfile,
  SundayRitualReview,
  HistoryAuditLogEntry,
  AppNotification,
  NotificationPreferences,
  YoutubeCourse,
  StudioInstallation,
  StudioUserData
} from '../types';
import {
  isStudioInstallations,
  isStudioUserData,
  separateStudioUserData
} from '../../studio-marketplace/shared/schema';
import languageLabNativePackage from '../../studio-marketplace/packages/language-lab.json';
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
import {
  LANGUAGE_LAB_STORAGE_KEY,
  createDefaultLanguageLabState,
  migrateLanguageLabState,
  isLanguageLabState,
  type LanguageLabState
} from './languageLab';
import {
  createEmptyCanvasState,
  isCanvasState,
  isLegacyCanvasBoard,
  migrateCanvasState,
  nowIso,
  type CanvasState
} from './canvas/model';
import {
  isCanvasAssetRecord,
  listCachedCanvasAssets,
  registerCanvasAssets,
  replaceCanvasAssets,
  type CanvasAssetRecord
} from './canvas/assets';
import {
  emptyGoogleCalendarCache,
  isGoogleCalendarCache,
  type GoogleCalendarCache
} from './integrations/googleCalendar/model';
import {
  hydrateJournalAssets,
  listCachedJournalAssets,
  registerJournalAssets,
  replaceJournalAssets
} from './journal/assets';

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
   * keeps living in `nuqta_tasks_v1` and the project references it by id â€” storing a
   * task copy inside the project would create two records to keep in step, and the sync
   * layer would then have two independently-editable versions of one commitment.
   */
  PROJECTS: 'nuqta_projects_v1',
  FOCUS: 'nuqta_focus_sessions_v1',
  HEALTH: 'nuqta_health_v1',
  EXPENSES: 'nuqta_expenses_v1',
  SAVINGS: 'nuqta_savings_v1',
  JOURNAL: 'nuqta_journal_v1',
  JOURNAL_DOCUMENTS: 'nuqta_journal_documents_v1',
  JOURNAL_FOLDERS: 'nuqta_journal_folders_v1',
  JOURNAL_MIGRATIONS: 'nuqta_journal_migrations_v1',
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
  STUDIO_USER_DATA: 'nuqta_studio_user_data_v1',
  LANGUAGE_LAB: LANGUAGE_LAB_STORAGE_KEY,
  /**
   * A local-only Google Calendar snapshot. It is deliberately absent from
   * SYNC_SECTION_KEYS and from backups: imported provider events are a cache, not a
   * native NUQTA record, and the snapshot can always be refreshed from Google.
   */
  GOOGLE_CALENDAR: 'nuqta_google_calendar_v1',
  META: 'nuqta_meta_v1'
} as const;

export const STUDIO_INSTALLATIONS_STORAGE_KEY = STORAGE_KEYS.STUDIO_INSTALLS;
export const STUDIO_USER_DATA_STORAGE_KEY = STORAGE_KEYS.STUDIO_USER_DATA;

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
 * Sync bookkeeping (`nuqta_sync_device_id_v1`, cursor, outbox, baseline, â€¦) shares that
 * prefix, so a prefix test reported "data present" on a device that had only ever minted
 * a device id â€” and `recoverFromMirrorIfNeeded()` would then refuse to restore the
 * user's real data from the mirror.
 *
 * Returns true on any read failure, so an unknown state is treated conservatively.
 */
function hasAnyNuqtaData(): boolean {
  try {
    // Every dataset key, excluding META by construction (see the note above).
    const datasetKeys = new Set<string>([
      ...Object.values(SYNC_SECTION_KEYS),
      STORAGE_KEYS.CANVAS,
      STORAGE_KEYS.STUDIO_INSTALLS,
      STORAGE_KEYS.STUDIO_USER_DATA,
      STORAGE_KEYS.LANGUAGE_LAB,
      STORAGE_KEYS.GOOGLE_CALENDAR
    ]);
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
 * on synchronization. `restoreData`/`wipeAll`/`ensureMeta` bypass this on purpose â€”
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

  // Journal & Writing studio (Markdown-first documents; local-only like notifications)
  static getJournalDocuments(): JournalDocument[] {
    return readValue(STORAGE_KEYS.JOURNAL_DOCUMENTS, asList<JournalDocument>, isRecordList);
  }
  static saveJournalDocuments(documents: JournalDocument[]): boolean {
    return persist(STORAGE_KEYS.JOURNAL_DOCUMENTS, documents, () =>
      NuqtaIndexedDB.replaceAll(STORES.JOURNAL_DOCUMENTS, documents)
    );
  }
  static getJournalFolders(): JournalFolder[] {
    return readValue(STORAGE_KEYS.JOURNAL_FOLDERS, asList<JournalFolder>, isRecordList);
  }
  static saveJournalFolders(folders: JournalFolder[]): boolean {
    return persist(STORAGE_KEYS.JOURNAL_FOLDERS, folders, () =>
      NuqtaIndexedDB.replaceAll(STORES.JOURNAL_FOLDERS, folders)
    );
  }
  static getJournalMigrations(): { legacyPagesMigrated?: boolean; legacyEntriesMigrated?: boolean } {
    return readValue(STORAGE_KEYS.JOURNAL_MIGRATIONS, () => ({}), isPlainObject);
  }
  static saveJournalMigrations(migrations: { legacyPagesMigrated?: boolean; legacyEntriesMigrated?: boolean }): boolean {
    return persist(STORAGE_KEYS.JOURNAL_MIGRATIONS, migrations, () =>
      NuqtaIndexedDB.put(STORES.META, { id: 'journal_migrations', ...migrations })
    );
  }
  /** Local Journal attachments cached in memory (hydrated at boot). */
  static getJournalAssets(): JournalAssetRecord[] {
    return listCachedJournalAssets();
  }

  /** Read the old standalone Journal view pages (HTML) once so they can be migrated. */
  static getLegacyNotionJournalPages(): Array<{ id?: string; title?: string; body?: string; updated?: string; favorite?: boolean }> {
    try {
      const raw = localStorage.getItem('nuqta_notion_journal_v2');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((p) => p && typeof p === 'object') : [];
    } catch {
      return [];
    }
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

  // Notifications â€” local-only (never synchronized; see STORAGE_KEYS.NOTIFICATIONS).
  static getNotifications(): AppNotification[] {
    return readValue(STORAGE_KEYS.NOTIFICATIONS, asList<AppNotification>, isRecordList);
  }
  static saveNotifications(notifications: AppNotification[]): boolean {
    return persist(STORAGE_KEYS.NOTIFICATIONS, notifications, () =>
      NuqtaIndexedDB.replaceAll(STORES.NOTIFICATIONS, notifications)
    );
  }

  // Imported YouTube courses â€” synchronized snapshots; watch progress is device-local.
  static getCourses(): YoutubeCourse[] {
    return readValue(STORAGE_KEYS.COURSES, asList<YoutubeCourse>, isRecordList);
  }
  static saveCourses(courses: YoutubeCourse[]): boolean {
    return persist(STORAGE_KEYS.COURSES, courses, () => NuqtaIndexedDB.replaceAll(STORES.COURSES, courses));
  }

  // Google Calendar snapshot (local-only; never synchronized or backed up).
  static getGoogleCalendarCache(): GoogleCalendarCache {
    return readValue<GoogleCalendarCache>(
      STORAGE_KEYS.GOOGLE_CALENDAR,
      emptyGoogleCalendarCache,
      isGoogleCalendarCache
    );
  }

  static saveGoogleCalendarCache(cache: GoogleCalendarCache): boolean {
    if (!isGoogleCalendarCache(cache)) return false;
    return persist(STORAGE_KEYS.GOOGLE_CALENDAR, cache, () =>
      NuqtaIndexedDB.replaceAll(STORES.GOOGLE_CALENDAR, [{ id: 'primary', ...cache }])
    );
  }

  /**
   * Remove the local Google snapshot from both localStorage and the mirror.
   * Awaitable so a disconnect cannot be undone by a later mirror recovery.
   */
  static async clearGoogleCalendarCache(): Promise<boolean> {
    // Clear the mirror first: if it cannot be cleared, keep localStorage so a later
    // mirror recovery cannot resurrect data the user just disconnected.
    const mirrorCleared = await NuqtaIndexedDB.replaceAll(STORES.GOOGLE_CALENDAR, []);
    if (!mirrorCleared) return false;
    try {
      localStorage.removeItem(STORAGE_KEYS.GOOGLE_CALENDAR);
      return true;
    } catch {
      return false;
    }
  }

  // Language Lab: local-only language-learning journey tracker (profiles/sources/goals/sessions/observations/notes).
  // Not synced. Source of truth is localStorage; IndexedDB mirrors the full state for recovery.
  static getLanguageLabState(): LanguageLabState {
    // Validate/migrate before accepting. Invalid/unknown-schema objects are quarantined by
    // readValue (same as other corrupt records) instead of silently overwriting the live key.
    const raw = readValue<unknown>(STORAGE_KEYS.LANGUAGE_LAB, () => null, (v) => {
      const migrated = migrateLanguageLabState(v);
      return migrated !== null && isLanguageLabState(migrated);
    });
    if (raw === null) return createDefaultLanguageLabState();
    const migrated = migrateLanguageLabState(raw);
    return migrated && isLanguageLabState(migrated) ? migrated : createDefaultLanguageLabState();
  }

  static saveLanguageLabState(state: LanguageLabState): boolean {
    const migrated = migrateLanguageLabState(state);
    if (!migrated || !isLanguageLabState(migrated)) return false;
    return persist(STORAGE_KEYS.LANGUAGE_LAB, migrated, () =>
      NuqtaIndexedDB.replaceAll(STORES.LANGUAGE_LAB, [{ id: 'primary', ...migrated }])
    );
  }
  // ------------------------------------------------------------- Canvas (v2)
  /**
   * Multi-document Canvas state. Reads the current v2 state, migrates a legacy
   * single board on the fly, and returns an empty library when nothing is stored.
   * The empty first-run state is never written while reading.
   */
  static getCanvasState(): CanvasState {
    const raw = readValue<unknown>(
      STORAGE_KEYS.CANVAS,
      () => null,
      (v) => migrateCanvasState(v) !== null
    );
    if (raw === null) return createEmptyCanvasState(nowIso(), false);
    const migrated = migrateCanvasState(raw);
    return migrated ?? createEmptyCanvasState(nowIso(), false);
  }

  static saveCanvasState(state: CanvasState): boolean {
    if (!isCanvasState(state)) return false;
    return persist(STORAGE_KEYS.CANVAS, state, () =>
      NuqtaIndexedDB.replaceAll(STORES.CANVAS, [{ id: 'primary', ...state }])
    );
  }

  /**
   * Legacy single-board read. Returns the untouched legacy board only while it is
   * still what is stored; a v2 Canvas state is never misreported or quarantined.
   */
  static getCanvasBoard(): NonNullable<BackupData['canvasBoard']> {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(STORAGE_KEYS.CANVAS);
    } catch {
      return { nodes: [], edges: [] };
    }
    if (raw === null) return { nodes: [], edges: [] };
    try {
      const parsed = JSON.parse(raw);
      if (isCanvasBoardData(parsed)) return parsed;
    } catch {
      /* v2 / corrupt: legacy reader reports empty; v2 reader handles it */
    }
    return { nodes: [], edges: [] };
  }
  /** Legacy single-board write. Kept for old callers; the editor uses saveCanvasState. */
  static saveCanvasBoard(board: NonNullable<BackupData['canvasBoard']>): boolean {
    if (!isCanvasBoardData(board)) return false;
    return persist(STORAGE_KEYS.CANVAS, board, () =>
      NuqtaIndexedDB.replaceAll(STORES.CANVAS, [{ id: 'primary', ...board }])
    );
  }

  /** Return the stored legacy board only when the key still holds one. */
  private static storedLegacyCanvasBoard(): NonNullable<BackupData['canvasBoard']> | null {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(STORAGE_KEYS.CANVAS);
    } catch {
      return null;
    }
    if (raw === null) return null;
    try {
      const parsed = JSON.parse(raw);
      return isCanvasBoardData(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  /**
   * Legacy exports keep their `canvasBoard` section when the key still holds a
   * legacy board. A migrated/current install exports the `canvas` section only,
   * so scene data is never duplicated in the backup.
   */
  private static collectLegacyCanvas(): NonNullable<BackupData['canvasBoard']> | null {
    return this.storedLegacyCanvasBoard();
  }

  /** Local Canvas image assets currently cached in memory (hydrated at boot). */
  static getCanvasAssets(): CanvasAssetRecord[] {
    return listCachedCanvasAssets().filter(isCanvasAssetRecord);
  }

  static getStudioInstallations(): StudioInstallation[] {
    return readValue<StudioInstallation[]>(STORAGE_KEYS.STUDIO_INSTALLS, () => [], isStudioInstallations);
  }
  static saveStudioInstallations(installations: StudioInstallation[]): boolean {
    if (!this.migrateStudioInstallationData() ||
        !isStudioInstallations(installations) ||
        installations.some((item) => item.notes !== undefined || item.installed !== undefined)) return false;
    return persist(STORAGE_KEYS.STUDIO_INSTALLS, installations, () =>
      NuqtaIndexedDB.replaceAll(STORES.STUDIO_INSTALLS, installations)
    );
  }
  static getStudioUserData(): StudioUserData[] {
    return readValue<StudioUserData[]>(STORAGE_KEYS.STUDIO_USER_DATA, () => [], isStudioUserData);
  }
  static getStudioNotes(id: string): Record<string, string> {
    const saved = this.getStudioUserData().find((item) => item.id === id);
    if (saved) return saved.notes;
    return this.getStudioInstallations().find((item) => item.id === id)?.notes ?? {};
  }
  static saveStudioUserData(userData: StudioUserData[]): boolean {
    if (!this.migrateStudioInstallationData() || !isStudioUserData(userData)) return false;
    return persist(STORAGE_KEYS.STUDIO_USER_DATA, userData, () =>
      NuqtaIndexedDB.replaceAll(STORES.STUDIO_USER_DATA, userData)
    );
  }
  static saveStudioNote(id: string, noteId: string, value: string): boolean {
    if (!this.migrateStudioInstallationData() ||
        !/^[a-z0-9][a-z0-9-]{1,47}$/.test(id) ||
        !/^[a-z0-9_-]{1,48}$/.test(noteId) || typeof value !== 'string' || value.length > 8000) return false;
    const userData = this.getStudioUserData();
    const current = userData.find((item) => item.id === id);
    const next = [
      ...userData.filter((item) => item.id !== id),
      { id, notes: { ...current?.notes, [noteId]: value } }
    ];
    return this.saveStudioUserData(next);
  }

  /**
   * Move legacy package notes to their independent user-data store and discard
   * soft-uninstalled package records. Both localStorage keys roll back together.
   */
  static migrateStudioInstallationData(): boolean {
    const installations = this.getStudioInstallations();
    // Upgrade the old declarative Language Lab install record to the bundled native
    // manifest. This changes package metadata only; Language Lab state and studio user
    // data live in separate stores and are deliberately untouched.
    const normalizedInstallations = installations.map((item) =>
      item.id === 'language-lab' && item.package.contributionType !== 'native'
        ? { ...item, package: languageLabNativePackage as StudioInstallation['package'] }
        : item
    );
    const needsLegacyDataMigration = normalizedInstallations.some(
      (item) => item.notes !== undefined || item.installed !== undefined
    );
    const needsLanguageLabPackageMigration = normalizedInstallations.some(
      (item, index) => item.package !== installations[index]?.package
    );
    if (!needsLegacyDataMigration && !needsLanguageLabPackageMigration) return true;

    const existingUserData = this.getStudioUserData();
    const separated = separateStudioUserData(normalizedInstallations, existingUserData);
    let previousInstallations: string | null;
    let previousUserData: string | null;
    try {
      previousInstallations = localStorage.getItem(STORAGE_KEYS.STUDIO_INSTALLS);
      previousUserData = localStorage.getItem(STORAGE_KEYS.STUDIO_USER_DATA);
    } catch (error) {
      report({ kind: 'write_failed', key: 'studio-migration', detail: error instanceof Error ? error.name : String(error) });
      return false;
    }

    try {
      localStorage.setItem(STORAGE_KEYS.STUDIO_USER_DATA, JSON.stringify(separated.userData));
      localStorage.setItem(STORAGE_KEYS.STUDIO_INSTALLS, JSON.stringify(separated.installations));
    } catch (error) {
      try {
        if (previousUserData === null) localStorage.removeItem(STORAGE_KEYS.STUDIO_USER_DATA);
        else localStorage.setItem(STORAGE_KEYS.STUDIO_USER_DATA, previousUserData);
        if (previousInstallations === null) localStorage.removeItem(STORAGE_KEYS.STUDIO_INSTALLS);
        else localStorage.setItem(STORAGE_KEYS.STUDIO_INSTALLS, previousInstallations);
      } catch {
        /* best-effort rollback after a storage failure */
      }
      report({ kind: 'write_failed', key: 'studio-migration', detail: error instanceof Error ? error.name : String(error) });
      return false;
    }

    ensureMeta();
    void NuqtaIndexedDB.replaceAll(STORES.STUDIO_USER_DATA, separated.userData);
    void NuqtaIndexedDB.replaceAll(STORES.STUDIO_INSTALLS, separated.installations);
    return true;
  }

  // Notification preferences â€” a singleton in its own key, mirrored with `put` so it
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
    const studios = separateStudioUserData(this.getStudioInstallations(), this.getStudioUserData());
    const legacyCanvas = this.collectLegacyCanvas();
    const canvasAssets = this.getCanvasAssets();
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
      journalDocuments: this.getJournalDocuments(),
      journalFolders: this.getJournalFolders(),
      ...(this.getJournalAssets().length > 0 ? { journalAssets: this.getJournalAssets() } : {}),
      profile: this.getProfile(),
      sundayReviews: this.getSundayReviews(),
      historyAuditLogs: this.getHistoryAuditLogs(),
      ...(legacyCanvas ? { canvasBoard: legacyCanvas } : {}),
      canvas: this.getCanvasState(),
      ...(canvasAssets.length > 0 ? { canvasAssets } : {}),
      studioInstallations: studios.installations,
      studioUserData: studios.userData,
      languageLab: this.getLanguageLabState()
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
    let studioInstallations = data.studioInstallations;
    let studioUserData = data.studioUserData;
    if (studioInstallations !== undefined) {
      if (!isStudioInstallations(studioInstallations) ||
          (studioUserData !== undefined && !isStudioUserData(studioUserData))) return false;
      const separated = separateStudioUserData(studioInstallations, studioUserData ?? []);
      studioInstallations = separated.installations;
      studioUserData = separated.userData;
    } else if (studioUserData !== undefined && !isStudioUserData(studioUserData)) {
      return false;
    }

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
    if (data.journalDocuments !== undefined) entries.push([STORAGE_KEYS.JOURNAL_DOCUMENTS, data.journalDocuments]);
    if (data.journalFolders !== undefined) entries.push([STORAGE_KEYS.JOURNAL_FOLDERS, data.journalFolders]);
    if (data.canvas !== undefined) entries.push([STORAGE_KEYS.CANVAS, data.canvas]);
    else if (data.canvasBoard !== undefined) entries.push([STORAGE_KEYS.CANVAS, data.canvasBoard]);
    if (data.languageLab !== undefined) entries.push([STORAGE_KEYS.LANGUAGE_LAB, data.languageLab]);
    if (studioInstallations !== undefined) entries.push([STORAGE_KEYS.STUDIO_INSTALLS, studioInstallations]);
    if (studioUserData !== undefined) entries.push([STORAGE_KEYS.STUDIO_USER_DATA, studioUserData]);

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

    // Register restored canvas images immediately (so a re-render sees them) and
    // mirror them into IndexedDB asynchronously, like the rest of the mirror.
    if (data.canvasAssets !== undefined) {
      registerCanvasAssets(data.canvasAssets);
      void replaceCanvasAssets(data.canvasAssets);
    }
    if (data.journalAssets !== undefined) {
      registerJournalAssets(data.journalAssets);
      void replaceJournalAssets(data.journalAssets);
    }
    void this.refreshMirror({ ...data, profile, studioInstallations, studioUserData }, nextMeta);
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
      ...(data.journalDocuments !== undefined
        ? [NuqtaIndexedDB.replaceAll(STORES.JOURNAL_DOCUMENTS, data.journalDocuments)]
        : []),
      ...(data.journalFolders !== undefined
        ? [NuqtaIndexedDB.replaceAll(STORES.JOURNAL_FOLDERS, data.journalFolders)]
        : []),
      ...(data.journalAssets !== undefined
        ? [NuqtaIndexedDB.replaceAll(STORES.JOURNAL_ASSETS, data.journalAssets)]
        : []),
      ...(data.canvas !== undefined
        ? [NuqtaIndexedDB.replaceAll(STORES.CANVAS, [{ id: 'primary', ...data.canvas }])]
        : data.canvasBoard !== undefined
          ? [NuqtaIndexedDB.replaceAll(STORES.CANVAS, [{ id: 'primary', ...data.canvasBoard }])]
          : []),
      ...(data.studioInstallations !== undefined ? [NuqtaIndexedDB.replaceAll(STORES.STUDIO_INSTALLS, data.studioInstallations)] : []),
      ...(data.studioUserData !== undefined ? [NuqtaIndexedDB.replaceAll(STORES.STUDIO_USER_DATA, data.studioUserData)] : []),
      ...(data.languageLab !== undefined ? [NuqtaIndexedDB.replaceAll(STORES.LANGUAGE_LAB, [{ id: 'primary', ...data.languageLab }])] : []),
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
    const rows = await NuqtaIndexedDB.getAll<Record<string, unknown>>(STORES.CANVAS);
    const row = rows.find((r) => r && r.id === 'primary') ?? rows[0];
    if (!row) return false;
    const { id: _id, ...rest } = row;
    if (isLegacyCanvasBoard(rest)) {
      try {
        return writeRaw(STORAGE_KEYS.CANVAS, JSON.stringify({ nodes: rest.nodes, edges: rest.edges }));
      } catch {
        return false;
      }
    }
    const migrated = migrateCanvasState(rest);
    if (!migrated || !isCanvasState(migrated)) return false;
    return writeRaw(STORAGE_KEYS.CANVAS, JSON.stringify(migrated));
  }

  static async recoverStudioInstallationsFromMirrorIfNeeded(): Promise<boolean> {
    let missing = false;
    try { missing = localStorage.getItem(STORAGE_KEYS.STUDIO_INSTALLS) === null; } catch { return false; }
    if (!missing) return false;
    const installations = await NuqtaIndexedDB.getAll<StudioInstallation>(STORES.STUDIO_INSTALLS);
    if (!isStudioInstallations(installations) || installations.length === 0) return false;
    return writeRaw(STORAGE_KEYS.STUDIO_INSTALLS, JSON.stringify(installations));
  }

  static async recoverStudioUserDataFromMirrorIfNeeded(): Promise<boolean> {
    let missing = false;
    try { missing = localStorage.getItem(STORAGE_KEYS.STUDIO_USER_DATA) === null; } catch { return false; }
    if (!missing) return false;
    const userData = await NuqtaIndexedDB.getAll<StudioUserData>(STORES.STUDIO_USER_DATA);
    if (!isStudioUserData(userData) || userData.length === 0) return false;
    return writeRaw(STORAGE_KEYS.STUDIO_USER_DATA, JSON.stringify(userData));
  }

  static async recoverLanguageLabFromMirrorIfNeeded(): Promise<boolean> {
    let missing = false;
    try { missing = localStorage.getItem(STORAGE_KEYS.LANGUAGE_LAB) === null; } catch { return false; }
    if (!missing) return false;
    const rows = await NuqtaIndexedDB.getAll<any>(STORES.LANGUAGE_LAB);
    const row = rows.find((r) => r && r.id === 'primary') ?? rows[0];
    if (!row) return false;
    const { id: _id, ...state } = row;
    const migrated = migrateLanguageLabState(state);
    if (!migrated || !isLanguageLabState(migrated)) return false;
    return writeRaw(STORAGE_KEYS.LANGUAGE_LAB, JSON.stringify(migrated));
  }
  static async recoverGoogleCalendarFromMirrorIfNeeded(): Promise<boolean> {
    let missing = false;
    try {
      missing = localStorage.getItem(STORAGE_KEYS.GOOGLE_CALENDAR) === null;
    } catch {
      return false;
    }
    if (!missing) return false;
    const rows = await NuqtaIndexedDB.getAll<Record<string, unknown>>(STORES.GOOGLE_CALENDAR);
    const row = rows.find((item) => item && item.id === 'primary') ?? rows[0];
    if (!row) return false;
    const { id: _id, ...cache } = row;
    if (!isGoogleCalendarCache(cache)) return false;
    return writeRaw(STORAGE_KEYS.GOOGLE_CALENDAR, JSON.stringify(cache));
  }

  static async recoverJournalFromMirrorIfNeeded(): Promise<boolean> {
    let missingDocs = false;
    let missingFolders = false;
    try {
      missingDocs = localStorage.getItem(STORAGE_KEYS.JOURNAL_DOCUMENTS) === null;
      missingFolders = localStorage.getItem(STORAGE_KEYS.JOURNAL_FOLDERS) === null;
    } catch {
      return false;
    }
    let recovered = false;
    if (missingDocs) {
      const docs = await NuqtaIndexedDB.getAll<JournalDocument>(STORES.JOURNAL_DOCUMENTS);
      if (docs.length > 0 && isRecordList(docs)) recovered = writeRaw(STORAGE_KEYS.JOURNAL_DOCUMENTS, JSON.stringify(docs)) || recovered;
    }
    if (missingFolders) {
      const folders = await NuqtaIndexedDB.getAll<JournalFolder>(STORES.JOURNAL_FOLDERS);
      if (folders.length > 0 && isRecordList(folders)) recovered = writeRaw(STORAGE_KEYS.JOURNAL_FOLDERS, JSON.stringify(folders)) || recovered;
    }
    if (missingDocs || missingFolders) void hydrateJournalAssets();
    return recovered;
  }

  static async recoverFromMirrorIfNeeded(): Promise<boolean> {
    const metaState = readMetaState();
    if (metaState.status === 'ok') {
      const [courses, canvas, studios, studioUserData, languageLab, googleCalendar, journal] = await Promise.all([
        this.recoverCoursesFromMirrorIfNeeded(),
        this.recoverCanvasFromMirrorIfNeeded(),
        this.recoverStudioInstallationsFromMirrorIfNeeded(),
        this.recoverStudioUserDataFromMirrorIfNeeded(),
        this.recoverLanguageLabFromMirrorIfNeeded(),
        this.recoverGoogleCalendarFromMirrorIfNeeded(),
        this.recoverJournalFromMirrorIfNeeded()
      ]);
      this.migrateStudioInstallationData();
      return courses || canvas || studios || studioUserData || languageLab || googleCalendar || journal;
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
      const [courses, canvas, studios, studioUserData, languageLab, googleCalendar, journal] = await Promise.all([
        this.recoverCoursesFromMirrorIfNeeded(),
        this.recoverCanvasFromMirrorIfNeeded(),
        this.recoverStudioInstallationsFromMirrorIfNeeded(),
        this.recoverStudioUserDataFromMirrorIfNeeded(),
        this.recoverLanguageLabFromMirrorIfNeeded(),
        this.recoverGoogleCalendarFromMirrorIfNeeded(),
        this.recoverJournalFromMirrorIfNeeded()
      ]);
      this.migrateStudioInstallationData();
      return courses || canvas || studios || studioUserData || languageLab || googleCalendar || journal;
    }

    const metaRows = await NuqtaIndexedDB.getAll<StorageMeta & { id: string }>(STORES.META);
    if (metaRows.length === 0) return false;

    const [tasks, habits, goals, projects, focusSessions, health, expenses, savingsGoals, journalEntries, profiles, sundayReviews, historyAuditLogs, courses, canvasRows, studioInstallations, studioUserData, languageLabRows, journalDocuments, journalFolders, journalAssets] =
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
        NuqtaIndexedDB.getAll<Record<string, unknown>>(STORES.CANVAS),
        NuqtaIndexedDB.getAll<StudioInstallation>(STORES.STUDIO_INSTALLS),
        NuqtaIndexedDB.getAll<StudioUserData>(STORES.STUDIO_USER_DATA),
        NuqtaIndexedDB.getAll<any>(STORES.LANGUAGE_LAB),
        NuqtaIndexedDB.getAll<JournalDocument>(STORES.JOURNAL_DOCUMENTS),
        NuqtaIndexedDB.getAll<JournalFolder>(STORES.JOURNAL_FOLDERS),
        NuqtaIndexedDB.getAll<JournalAssetRecord>(STORES.JOURNAL_ASSETS)
      ]);
    const canvasRow = canvasRows.find((row) => row && row.id === 'primary') ?? canvasRows[0];
    let canvasBoard: NonNullable<BackupData['canvasBoard']> | undefined;
    let canvasState: CanvasState | undefined;
    if (canvasRow) {
      const { id: _rowId, ...rest } = canvasRow;
      if (isLegacyCanvasBoard(rest)) {
        canvasBoard = { nodes: rest.nodes, edges: rest.edges };
      } else {
        const migrated = migrateCanvasState(rest);
        if (migrated && isCanvasState(migrated)) canvasState = migrated;
      }
    }
    const languageLabRow = languageLabRows.find((row: any) => row && row.id === 'primary') ?? languageLabRows[0];
    const languageLabState = (() => { if (!languageLabRow) return undefined; const { id: _id, ...state } = languageLabRow as Record<string, unknown>; const migrated = migrateLanguageLabState(state); return migrated && isLanguageLabState(migrated) ? migrated : undefined; })();

    const googleCalendarRecovered = await this.recoverGoogleCalendarFromMirrorIfNeeded();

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
      studioUserData.length > 0 ||
      (languageLabState !== undefined && (languageLabState.profiles.length > 0 || languageLabState.sources.length > 0 || languageLabState.goals.length > 0 || languageLabState.sessions.length > 0 || languageLabState.observations.length > 0 || languageLabState.vocabNotes.length > 0 || !!languageLabState.legacyArchive)) ||
      (canvasBoard !== undefined && (canvasBoard.nodes.length > 0 || canvasBoard.edges.length > 0)) ||
      (canvasState !== undefined && canvasState.canvases.some((doc) => doc.elements.length > 0)) ||
      profiles.length > 0 ||
      sundayReviews.length > 0 ||
      historyAuditLogs.length > 0 ||
      journalDocuments.length > 0 ||
      journalFolders.length > 0;
    if (!mirrorHasData) return googleCalendarRecovered;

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
      ...(isRecordList(journalDocuments) ? { journalDocuments } : {}),
      ...(isRecordList(journalFolders) ? { journalFolders } : {}),
      ...(journalAssets.length > 0 ? { journalAssets } : {}),
      ...(canvasState ? { canvas: canvasState } : {}),
      ...(canvasBoard ? { canvasBoard } : {}),
      ...(isStudioInstallations(studioInstallations) ? { studioInstallations } : {}),
      ...(isStudioUserData(studioUserData) ? { studioUserData } : {}),
      ...(languageLabState ? { languageLab: languageLabState } : {})
    };
    const { id: _metaId, ...meta } = metaRows[0];
    const restored = await this.restoreData(data, meta);
    return restored || googleCalendarRecovered;
  }

  // ------------------------------------------------------------ sample data

  /** True when the user has no content of their own yet. */
  static isEmpty(): boolean {
    const canvasState = this.getCanvasState();
    const studios = this.getStudioInstallations();
    const studioUserData = this.getStudioUserData();
    return (
      this.getTasks().length === 0 &&
      this.getHabits().length === 0 &&
      this.getGoals().length === 0 &&
      this.getExpenses().length === 0 &&
      this.getSavingsGoals().length === 0 &&
      this.getJournalEntries().length === 0 &&
      this.getFocusSessions().length === 0 &&
      !canvasState.canvases.some((doc) => doc.elements.length > 0) &&
      studios.length === 0 &&
      studioUserData.length === 0 &&
      (() => { const s = this.getLanguageLabState(); return s.profiles.length===0 && s.sources.length===0 && s.goals.length===0 && s.sessions.length===0 && s.observations.length===0 && s.vocabNotes.length===0 && !s.legacyArchive; })()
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
