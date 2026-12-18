export const LANGUAGE_LAB_SCHEMA_VERSION = 2 as const;
export const LANGUAGE_LAB_STORAGE_KEY = 'nuqta_language_lab_v1';
export const LANGUAGE_LAB_STORE_NAME = 'language_lab';
export const LANGUAGE_LAB_BACKUP_KEY = 'languageLab';

export type LanguageCode = string;
export type Skill = 'listening' | 'reading' | 'speaking' | 'writing' | 'vocabulary' | 'grammar';
export const SKILLS: Skill[] = ['listening', 'reading', 'speaking', 'writing', 'vocabulary', 'grammar'];
export type ProfileStatus = 'active' | 'paused' | 'completed' | 'archived';
export type SourceType = 'course' | 'teacher' | 'book' | 'video' | 'podcast' | 'conversation' | 'exchange' | 'practice' | 'other';
export const SOURCE_TYPES: SourceType[] = ['course', 'teacher', 'book', 'video', 'podcast', 'conversation', 'exchange', 'practice', 'other'];
export type SourceStatus = 'active' | 'paused' | 'archived';
export type GoalStatus = 'active' | 'done' | 'paused' | 'archived';
export type ObservationKind = 'self_assessment' | 'external_result' | 'teacher_feedback' | 'note';
export const OBSERVATION_KINDS: ObservationKind[] = ['self_assessment', 'external_result', 'teacher_feedback', 'note'];
export type LevelCode = 'unknown' | 'beginner' | 'a1' | 'a2' | 'b1' | 'b2' | 'c1' | 'c2' | 'native';

export interface LanguageProfile {
  id: string;
  displayName: string;
  targetLanguage: LanguageCode;
  nativeLanguage?: LanguageCode;
  currentLevel: LevelCode; // self-reported / externally assessed only
  currentLevelSource?: 'self' | 'external' | 'teacher';
  targetLevel?: LevelCode;
  purpose?: string;
  motivation?: string;
  startDate?: string; // YYYY-MM-DD
  status: ProfileStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LearningSource {
  id: string;
  profileId: string;
  name: string;
  type: SourceType;
  url?: string;
  provider?: string;
  notes?: string;
  status: SourceStatus;
  createdAt: string;
  updatedAt: string;
}

export interface GoalMilestone {
  id: string;
  title: string;
  done: boolean;
  doneAt?: string;
  targetDate?: string;
}

export interface LearningGoal {
  id: string;
  profileId: string;
  title: string;
  description?: string;
  targetDate?: string;
  status: GoalStatus;
  milestones: GoalMilestone[];
  manualProgress?: number; // 0-100 explicit user-entered
  createdAt: string;
  updatedAt: string;
}

export interface LearningSession {
  id: string;
  profileId: string;
  date: string; // YYYY-MM-DD
  durationMinutes: number;
  sourceId?: string;
  skills: Skill[];
  activityType?: string; // free label like conversation/exam prep
  title?: string;
  notes?: string;
  goalId?: string;
  rating?: 1 | 2 | 3 | 4 | 5; // self-reported focus/quality
  evidence?: string; // external result/reference note
  createdAt: string;
  updatedAt: string;
}

export interface ProgressObservation {
  id: string;
  profileId: string;
  date: string; // YYYY-MM-DD
  kind: ObservationKind;
  skill?: Skill;
  level?: LevelCode;
  rating?: 1 | 2 | 3 | 4 | 5;
  title?: string;
  notes?: string;
  evidence?: string; // exam name/link/teacher reference
  createdAt: string;
}

export interface VocabNote {
  id: string;
  profileId: string;
  term: string;
  meaning?: string;
  languageCode?: LanguageCode;
  example?: string;
  sourceId?: string;
  notes?: string;
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface LegacyArchiveV1 {
  schemaVersion: 1;
  archivedAt: string;
  sessions: unknown[];
  attempts: unknown[];
  vocab: unknown[];
  vocabProgress: unknown[];
  reviewQueue: unknown[];
  contentVersion?: string;
}

export interface LanguageLabState {
  schemaVersion: number;
  profiles: LanguageProfile[];
  sources: LearningSource[];
  goals: LearningGoal[];
  sessions: LearningSession[];
  observations: ProgressObservation[];
  vocabNotes: VocabNote[];
  updatedAt: string;
  legacyArchive?: LegacyArchiveV1;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNonEmptyStr = (v: unknown): v is string => isStr(v) && v.trim().length > 0;
const isIsoLike = (v: unknown): v is string => isStr(v) && !Number.isNaN(Date.parse(v));
const isDateKey = (v: unknown): v is string => isStr(v) && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z'));
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v);
const isRating = (v: unknown): v is 1|2|3|4|5 => isInt(v) && v >= 1 && v <= 5;
const isLangCode = (v: unknown): v is string => isStr(v) && /^[a-zA-Z]{2,8}(-[a-zA-Z0-9]{2,8})*$/.test(v);
const inSet = <T extends string>(set: readonly T[], v: unknown): v is T => isStr(v) && (set as readonly string[]).includes(v);
const LEVELS: LevelCode[] = ['unknown','beginner','a1','a2','b1','b2','c1','c2','native'];
const PROFILE_STATUS: ProfileStatus[] = ['active','paused','completed','archived'];
const SOURCE_STATUS: SourceStatus[] = ['active','paused','archived'];
const GOAL_STATUS: GoalStatus[] = ['active','done','paused','archived'];

function isProfile(v: unknown): v is LanguageProfile {
  return isObject(v) && isNonEmptyStr(v.id) && isStr(v.displayName) && isLangCode(v.targetLanguage)
    && (v.nativeLanguage === undefined || isLangCode(v.nativeLanguage))
    && inSet(LEVELS, v.currentLevel)
    && (v.currentLevelSource === undefined || inSet(['self','external','teacher'] as const, v.currentLevelSource))
    && (v.targetLevel === undefined || inSet(LEVELS, v.targetLevel))
    && (v.purpose === undefined || isStr(v.purpose))
    && (v.motivation === undefined || isStr(v.motivation))
    && (v.startDate === undefined || isDateKey(v.startDate))
    && inSet(PROFILE_STATUS, v.status)
    && (v.notes === undefined || isStr(v.notes))
    && isIsoLike(v.createdAt) && isIsoLike(v.updatedAt);
}

function isSource(v: unknown): v is LearningSource {
  return isObject(v) && isNonEmptyStr(v.id) && isNonEmptyStr(v.profileId) && isNonEmptyStr(v.name)
    && inSet(SOURCE_TYPES, v.type)
    && (v.url === undefined || isStr(v.url))
    && (v.provider === undefined || isStr(v.provider))
    && (v.notes === undefined || isStr(v.notes))
    && inSet(SOURCE_STATUS, v.status)
    && isIsoLike(v.createdAt) && isIsoLike(v.updatedAt);
}

function isMilestone(v: unknown): v is GoalMilestone {
  return isObject(v) && isNonEmptyStr(v.id) && isStr(v.title) && typeof v.done === 'boolean'
    && (v.doneAt === undefined || isIsoLike(v.doneAt))
    && (v.targetDate === undefined || isDateKey(v.targetDate));
}

function isGoal(v: unknown): v is LearningGoal {
  return isObject(v) && isNonEmptyStr(v.id) && isNonEmptyStr(v.profileId) && isNonEmptyStr(v.title)
    && (v.description === undefined || isStr(v.description))
    && (v.targetDate === undefined || isDateKey(v.targetDate))
    && inSet(GOAL_STATUS, v.status)
    && Array.isArray(v.milestones) && v.milestones.every(isMilestone)
    && (v.manualProgress === undefined || (typeof v.manualProgress === 'number' && Number.isFinite(v.manualProgress) && v.manualProgress >= 0 && v.manualProgress <= 100))
    && isIsoLike(v.createdAt) && isIsoLike(v.updatedAt);
}

function isSession(v: unknown): v is LearningSession {
  return isObject(v) && isNonEmptyStr(v.id) && isNonEmptyStr(v.profileId) && isDateKey(v.date)
    && isInt(v.durationMinutes) && v.durationMinutes >= 0 && v.durationMinutes <= 24 * 60
    && (v.sourceId === undefined || isNonEmptyStr(v.sourceId))
    && Array.isArray(v.skills) && v.skills.every((s) => inSet(SKILLS, s))
    && (v.activityType === undefined || isStr(v.activityType))
    && (v.title === undefined || isStr(v.title))
    && (v.notes === undefined || isStr(v.notes))
    && (v.goalId === undefined || isNonEmptyStr(v.goalId))
    && (v.rating === undefined || isRating(v.rating))
    && (v.evidence === undefined || isStr(v.evidence))
    && isIsoLike(v.createdAt) && isIsoLike(v.updatedAt);
}

function isObservation(v: unknown): v is ProgressObservation {
  return isObject(v) && isNonEmptyStr(v.id) && isNonEmptyStr(v.profileId) && isDateKey(v.date)
    && inSet(OBSERVATION_KINDS, v.kind)
    && (v.skill === undefined || inSet(SKILLS, v.skill))
    && (v.level === undefined || inSet(LEVELS, v.level))
    && (v.rating === undefined || isRating(v.rating))
    && (v.title === undefined || isStr(v.title))
    && (v.notes === undefined || isStr(v.notes))
    && (v.evidence === undefined || isStr(v.evidence))
    && isIsoLike(v.createdAt);
}

function isVocabNote(v: unknown): v is VocabNote {
  return isObject(v) && isNonEmptyStr(v.id) && isNonEmptyStr(v.profileId) && isNonEmptyStr(v.term)
    && (v.meaning === undefined || isStr(v.meaning))
    && (v.languageCode === undefined || isLangCode(v.languageCode))
    && (v.example === undefined || isStr(v.example))
    && (v.sourceId === undefined || isNonEmptyStr(v.sourceId))
    && (v.notes === undefined || isStr(v.notes))
    && inSet(['active','archived'] as const, v.status)
    && isIsoLike(v.createdAt) && isIsoLike(v.updatedAt);
}

function isLegacyArchive(v: unknown): v is LegacyArchiveV1 {
  return isObject(v) && v.schemaVersion === 1 && isIsoLike(v.archivedAt)
    && Array.isArray(v.sessions) && Array.isArray(v.attempts) && Array.isArray(v.vocab)
    && Array.isArray(v.vocabProgress) && Array.isArray(v.reviewQueue)
    && (v.contentVersion === undefined || isStr(v.contentVersion));
}

export function createDefaultLanguageLabState(now = new Date().toISOString()): LanguageLabState {
  return { schemaVersion: LANGUAGE_LAB_SCHEMA_VERSION, profiles: [], sources: [], goals: [], sessions: [], observations: [], vocabNotes: [], updatedAt: now };
}

function uniqueIds(items: { id: string }[]): boolean {
  const seen = new Set<string>();
  for (const it of items) { if (seen.has(it.id)) return false; seen.add(it.id); }
  return true;
}

export function isLanguageLabState(value: unknown): value is LanguageLabState {
  if (!isObject(value)) return false;
  if (!isInt(value.schemaVersion) || value.schemaVersion < 1) return false;
  if (!Array.isArray(value.profiles) || !value.profiles.every(isProfile)) return false;
  if (!Array.isArray(value.sources) || !value.sources.every(isSource)) return false;
  if (!Array.isArray(value.goals) || !value.goals.every(isGoal)) return false;
  if (!Array.isArray(value.sessions) || !value.sessions.every(isSession)) return false;
  if (!Array.isArray(value.observations) || !value.observations.every(isObservation)) return false;
  if (!Array.isArray(value.vocabNotes) || !value.vocabNotes.every(isVocabNote)) return false;
  if (!isIsoLike(value.updatedAt)) return false;
  if (value.legacyArchive !== undefined && !isLegacyArchive(value.legacyArchive)) return false;
  if (!uniqueIds(value.profiles) || !uniqueIds(value.sources) || !uniqueIds(value.goals) || !uniqueIds(value.sessions) || !uniqueIds(value.observations) || !uniqueIds(value.vocabNotes)) return false;
  const profileIds = new Set(value.profiles.map(p => p.id));
  if (value.sources.some(s => !profileIds.has(s.profileId))) return false;
  if (value.goals.some(g => !profileIds.has(g.profileId))) return false;
  if (value.sessions.some(s => !profileIds.has(s.profileId))) return false;
  if (value.observations.some(o => !profileIds.has(o.profileId))) return false;
  if (value.vocabNotes.some(n => !profileIds.has(n.profileId))) return false;
  const sourceById = new Map(value.sources.map(s => [s.id, s] as const));
  const goalById = new Map(value.goals.map(g => [g.id, g] as const));
  // Cross-profile integrity: referenced entities must belong to the same profile.
  if (value.sessions.some(s => s.sourceId && (!sourceById.has(s.sourceId) || sourceById.get(s.sourceId)!.profileId !== s.profileId))) return false;
  if (value.sessions.some(s => s.goalId && (!goalById.has(s.goalId) || goalById.get(s.goalId)!.profileId !== s.profileId))) return false;
  if (value.vocabNotes.some(n => n.sourceId && (!sourceById.has(n.sourceId) || sourceById.get(n.sourceId)!.profileId !== n.profileId))) return false;
  // goal milestones ids unique within goal
  for (const g of value.goals) if (!uniqueIds(g.milestones)) return false;
  return true;
}

function mapLegacyProfile(v: any, now: string): LanguageProfile | null {
  if (!isObject(v) || !isNonEmptyStr(v.id) || !isLangCode(v.targetLanguage)) return null;
  const createdAt = isIsoLike(v.createdAt) ? v.createdAt : now;
  const updatedAt = isIsoLike(v.updatedAt) ? v.updatedAt : createdAt;
  const level = inSet(LEVELS, v.levelSelf) ? v.levelSelf : 'unknown';
  const target = inSet(LEVELS, v.targetLevel) ? v.targetLevel : undefined;
  return {
    id: v.id,
    displayName: isStr(v.displayName) && v.displayName.trim() ? v.displayName : 'Language',
    targetLanguage: v.targetLanguage,
    nativeLanguage: isLangCode(v.learnerLanguage) ? v.learnerLanguage : undefined,
    currentLevel: level,
    currentLevelSource: level !== 'unknown' ? 'self' : undefined,
    ...(target ? { targetLevel: target } : {}),
    ...(Array.isArray(v.goals) && v.goals.filter(isStr).length ? { purpose: v.goals.filter(isStr).join(', ') } : {}),
    status: 'active',
    createdAt,
    updatedAt,
  };
}

function mapLegacyVocab(v: any, now: string): VocabNote | null {
  if (!isObject(v) || !isNonEmptyStr(v.id) || !isNonEmptyStr(v.profileId) || !isNonEmptyStr(v.term)) return null;
  const createdAt = isIsoLike(v.createdAt) ? v.createdAt : now;
  const updatedAt = isIsoLike(v.updatedAt) ? v.updatedAt : createdAt;
  return {
    id: v.id,
    profileId: v.profileId,
    term: v.term,
    ...(isStr(v.meaning) && v.meaning ? { meaning: v.meaning } : {}),
    ...(isLangCode(v.languageCode) ? { languageCode: v.languageCode } : {}),
    ...(Array.isArray(v.examples) && isObject(v.examples[0]) && isStr((v.examples[0] as any).text) ? { example: (v.examples[0] as any).text } : {}),
    ...(isStr(v.notes) && v.notes ? { notes: v.notes } : {}),
    status: 'active',
    createdAt,
    updatedAt,
  };
}

export function migrateLanguageLabState(value: unknown): LanguageLabState | null {
  if (!isObject(value)) return null;
  const schemaVersion = value.schemaVersion;
  if (schemaVersion === LANGUAGE_LAB_SCHEMA_VERSION) {
    return isLanguageLabState(value) ? value : null;
  }
  if (schemaVersion === 1) {
    // Migrate v1 (quiz/attempt model) to v2 (journey tracker) without data loss.
    const now = isIsoLike(value.updatedAt) ? value.updatedAt : new Date().toISOString();
    const profilesRaw = Array.isArray(value.profiles) ? value.profiles : [];
    const profiles = profilesRaw.map((p) => mapLegacyProfile(p, now)).filter((p): p is LanguageProfile => p !== null);
    const profileIds = new Set(profiles.map(p => p.id));
    const vocabRaw = Array.isArray(value.vocab) ? value.vocab : [];
    const vocabNotes = vocabRaw.map((v) => mapLegacyVocab(v, now)).filter((n): n is VocabNote => n !== null && profileIds.has(n.profileId));
    // Archive quiz/attempt/projection data (not interpretable as journey tracking).
    const legacyArchive: LegacyArchiveV1 = {
      schemaVersion: 1,
      archivedAt: now,
      sessions: Array.isArray(value.sessions) ? value.sessions : [],
      attempts: Array.isArray(value.attempts) ? value.attempts : [],
      vocab: Array.isArray(value.vocab) ? value.vocab : [],
      vocabProgress: Array.isArray(value.vocabProgress) ? value.vocabProgress : [],
      reviewQueue: Array.isArray(value.reviewQueue) ? value.reviewQueue : [],
      ...(isStr(value.contentVersion) ? { contentVersion: value.contentVersion } : {}),
    };
    const migrated: LanguageLabState = {
      schemaVersion: LANGUAGE_LAB_SCHEMA_VERSION,
      profiles,
      sources: [],
      goals: [],
      sessions: [],
      observations: [],
      vocabNotes,
      updatedAt: now,
      legacyArchive,
    };
    return isLanguageLabState(migrated) ? migrated : null;
  }
  // Unknown/newer versions are rejected (no data loss).
  return null;
}

export function parseLanguageLabState(value: unknown): LanguageLabState {
  const migrated = migrateLanguageLabState(value);
  if (migrated) return migrated;
  return createDefaultLanguageLabState();
}

export function loadLanguageLabState(raw: string | null): LanguageLabState {
  if (raw === null) return createDefaultLanguageLabState();
  try {
    const parsed = JSON.parse(raw);
    const migrated = migrateLanguageLabState(parsed);
    if (migrated) return migrated;
  } catch {
    // fall through
  }
  return createDefaultLanguageLabState();
}

// Deterministic activity metrics (activity only; never proficiency).
// totalMinutes is the sum of recorded session durations (each session counted once).
// bySkill counts sessions that included each skill (a multi-skill session counts once per skill,
// but NEVER inflates totalMinutes). This avoids fabricating per-skill time splits.
export function computeActivityTotals(state: LanguageLabState, opts?: { profileId?: string; from?: string; to?: string }) {
  const sessions = state.sessions.filter(s => {
    if (opts?.profileId && s.profileId !== opts.profileId) return false;
    if (opts?.from && s.date < opts.from) return false;
    if (opts?.to && s.date > opts.to) return false;
    return true;
  });
  const totalMinutes = sessions.reduce((sum, s) => sum + s.durationMinutes, 0);
  const bySkillSessions: Record<Skill, number> = { listening:0, reading:0, speaking:0, writing:0, vocabulary:0, grammar:0 };
  for (const s of sessions) {
    const uniqueSkills = new Set(s.skills);
    for (const sk of uniqueSkills) {
      if (sk in bySkillSessions) bySkillSessions[sk] += 1;
    }
  }
  const bySourceMinutes: Record<string, number> = {};
  for (const s of sessions) { const k = s.sourceId ?? '__none__'; bySourceMinutes[k] = (bySourceMinutes[k] ?? 0) + s.durationMinutes; }
  return { sessionCount: sessions.length, totalMinutes, bySkillSessions, bySourceMinutes };
}
