/**
 * Goal ↔ source relationships: the one canonical place a goal's links live.
 *
 * A relationship is owned by the goal (`goal.relationships`). Source records never
 * keep a second copy of the configuration, so a task can be linked to several goals
 * with different weights without any bidirectional state to drift.
 *
 * Legacy single-goal fields (`goal.linkedTaskIds`, `task.linkedGoalId`,
 * `project.goalIds`, `course.linkedGoalId`, nested studio `linkedGoalId`s) are kept as
 * compatibility projections only. They are derived from `relationships` when we write,
 * and consumed as migration input when a goal has no `relationships` array yet.
 */
import { nextIsoTimestamp } from './timestamps';
import type {
  Goal,
  GoalContributionMode,
  GoalEntityType,
  GoalProgressEvent,
  GoalProgressEventType,
  GoalRelationship,
  GoalRelationshipScope,
  Habit,
  Project,
  Task,
  YoutubeCourse
} from '../types';
import type { IconName } from '../components/NuqtaIcon';

export const GOAL_RELATIONSHIP_WEIGHT_MIN = 0.1;
export const GOAL_RELATIONSHIP_WEIGHT_MAX = 10;
export const GOAL_RELATIONSHIP_DEFAULT_WEIGHT = 1;
export const GOAL_RELATIONSHIP_SCOPE_NOTE_MAX = 240;
export const GOAL_PROGRESS_HISTORY_LIMIT = 100;

export const GOAL_ENTITY_TYPES: readonly GoalEntityType[] = [
  'task',
  'habit',
  'course',
  'project',
  'projectPhase',
  'book',
  'artProject'
] as const;

export const GOAL_ENTITY_META: Record<
  GoalEntityType,
  { singularEn: string; singularAr: string; pluralEn: string; pluralAr: string; icon: IconName }
> = {
  task: { singularEn: 'Task', singularAr: 'مهمة', pluralEn: 'Tasks', pluralAr: 'المهام', icon: 'check-square' },
  habit: { singularEn: 'Habit', singularAr: 'عادة', pluralEn: 'Habits', pluralAr: 'العادات', icon: 'repeat' },
  course: { singularEn: 'Course', singularAr: 'دورة', pluralEn: 'Courses', pluralAr: 'الدورات', icon: 'play' },
  project: { singularEn: 'Project', singularAr: 'مشروع', pluralEn: 'Projects', pluralAr: 'المشاريع', icon: 'layers' },
  projectPhase: { singularEn: 'Phase', singularAr: 'مرحلة', pluralEn: 'Project phases', pluralAr: 'مراحل المشاريع', icon: 'flag' },
  book: { singularEn: 'Book', singularAr: 'كتاب', pluralEn: 'Books', pluralAr: 'الكتب', icon: 'book-open' },
  artProject: { singularEn: 'Art project', singularAr: 'مشروع فني', pluralEn: 'Art projects', pluralAr: 'المشاريع الفنية', icon: 'palette' }
};

export function isGoalEntityType(value: unknown): value is GoalEntityType {
  return typeof value === 'string' && (GOAL_ENTITY_TYPES as readonly string[]).includes(value);
}

/** Strict check used when configuring a link. Non-positive, non-finite and out-of-range weights are rejected. */
export function isValidRelationshipWeight(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= GOAL_RELATIONSHIP_WEIGHT_MIN &&
    value <= GOAL_RELATIONSHIP_WEIGHT_MAX
  );
}

/**
 * Defensive normalisation for values already on disk or passed to the pure engine.
 * Invalid/non-finite values fall back to the default; finite values are clamped.
 */
export function normalizeRelationshipWeight(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return GOAL_RELATIONSHIP_DEFAULT_WEIGHT;
  const clamped = Math.min(GOAL_RELATIONSHIP_WEIGHT_MAX, Math.max(GOAL_RELATIONSHIP_WEIGHT_MIN, value));
  return Math.round(clamped * 100) / 100;
}

export function normalizeContributionMode(value: unknown): GoalContributionMode {
  return value === 'informational' ? 'informational' : 'weighted';
}

function cleanDateKey(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : undefined;
}

export function normalizeRelationshipScope(scope: unknown): GoalRelationshipScope | undefined {
  if (!scope || typeof scope !== 'object') return undefined;
  const raw = scope as Record<string, unknown>;
  const startDate = cleanDateKey(raw.startDate);
  const endDate = cleanDateKey(raw.endDate);
  const note =
    typeof raw.note === 'string' && raw.note.trim()
      ? raw.note.trim().slice(0, GOAL_RELATIONSHIP_SCOPE_NOTE_MAX)
      : undefined;
  if (!startDate && !endDate && !note) return undefined;
  const next: GoalRelationshipScope = {};
  if (startDate) next.startDate = startDate;
  if (endDate) next.endDate = endDate;
  if (note) next.note = note;
  return next;
}

/** Deterministic id: one goal can only ever hold one relationship per source record. */
export function relationshipIdFor(goalId: string, entityType: GoalEntityType, entityId: string): string {
  return `rel:${goalId}:${entityType}:${entityId}`;
}

export function relationshipKey(entityType: GoalEntityType, entityId: string): string {
  return `${entityType}:${entityId}`;
}

/**
 * Normalise one stored relationship. Returns null for unusable rows (unknown type or
 * blank entity id). `goalId` always comes from the owning goal.
 */
export function normalizeGoalRelationship(
  goalId: string,
  raw: Partial<GoalRelationship> | null | undefined,
  now: string
): GoalRelationship | null {
  if (!raw || typeof raw !== 'object') return null;
  if (!isGoalEntityType(raw.entityType)) return null;
  const entityId = typeof raw.entityId === 'string' ? raw.entityId.trim() : '';
  if (!entityId) return null;
  const createdAt = typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : now;
  const updatedAt = typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : createdAt;
  const scope = normalizeRelationshipScope(raw.scope);
  const rel: GoalRelationship = {
    id: typeof raw.id === 'string' && raw.id ? raw.id : relationshipIdFor(goalId, raw.entityType, entityId),
    goalId,
    entityType: raw.entityType,
    entityId,
    weight: normalizeRelationshipWeight(raw.weight),
    contributionMode: normalizeContributionMode(raw.contributionMode),
    included: raw.included !== false,
    includePriorProgress: raw.includePriorProgress !== false,
    createdAt,
    updatedAt
  };
  if (scope) rel.scope = scope;
  return rel;
}

/** Remove duplicate source refs and duplicate ids, keeping the first occurrence. */
export function dedupeGoalRelationships(
  goalId: string,
  list: ReadonlyArray<Partial<GoalRelationship>>,
  now: string
): GoalRelationship[] {
  const out: GoalRelationship[] = [];
  const seenSource = new Set<string>();
  const seenId = new Set<string>();
  for (const raw of list) {
    const rel = normalizeGoalRelationship(goalId, raw, now);
    if (!rel) continue;
    const key = relationshipKey(rel.entityType, rel.entityId);
    if (seenSource.has(key) || seenId.has(rel.id)) continue;
    seenSource.add(key);
    seenId.add(rel.id);
    out.push(rel);
  }
  return out;
}

/** A new relationship with default configuration. Strict about user-configured weights. */
export function createGoalRelationship(
  goalId: string,
  draft: {
    entityType: GoalEntityType;
    entityId: string;
    weight?: number;
    contributionMode?: GoalContributionMode;
    included?: boolean;
    includePriorProgress?: boolean;
    scope?: GoalRelationshipScope;
  },
  now: string
): { relationship: GoalRelationship | null; error?: 'invalid_entity' | 'invalid_weight' | 'invalid_mode' } {
  if (!isGoalEntityType(draft.entityType) || typeof draft.entityId !== 'string' || !draft.entityId.trim()) {
    return { relationship: null, error: 'invalid_entity' };
  }
  if (draft.weight !== undefined && !isValidRelationshipWeight(draft.weight)) {
    return { relationship: null, error: 'invalid_weight' };
  }
  if (draft.contributionMode !== undefined && draft.contributionMode !== 'weighted' && draft.contributionMode !== 'informational') {
    return { relationship: null, error: 'invalid_mode' };
  }
  const entityId = draft.entityId.trim();
  const scope = normalizeRelationshipScope(draft.scope);
  const relationship: GoalRelationship = {
    id: relationshipIdFor(goalId, draft.entityType, entityId),
    goalId,
    entityType: draft.entityType,
    entityId,
    weight: draft.weight === undefined ? GOAL_RELATIONSHIP_DEFAULT_WEIGHT : Math.round(draft.weight * 100) / 100,
    contributionMode: draft.contributionMode ?? 'weighted',
    included: draft.included !== false,
    includePriorProgress: draft.includePriorProgress !== false,
    createdAt: now,
    updatedAt: now
  };
  if (scope) relationship.scope = scope;
  return { relationship };
}

/** Keep the legacy arrays in step with canonical relationships. */
export function syncLegacyProjections(goal: Goal): Goal {
  const rels = goal.relationships ?? [];
  const ids = (type: GoalEntityType): string[] => rels.filter((r) => r.entityType === type).map((r) => r.entityId);
  return {
    ...goal,
    linkedTaskIds: ids('task'),
    linkedHabitIds: ids('habit'),
    linkedBookIds: ids('book'),
    linkedArtProjectIds: ids('artProject')
  };
}

/**
 * Relationships implied by the legacy fields of a goal, ignoring projects/courses
 * (those live on the source record and are added by `migrateGoalRelationships`).
 */
export function legacyRelationshipsForGoal(goal: Goal, now: string): GoalRelationship[] {
  const createdAt = goal.createdAt || now;
  const raw: Array<Partial<GoalRelationship>> = [];
  const add = (entityType: GoalEntityType, ids: string[] | undefined) => {
    for (const id of ids ?? []) {
      if (typeof id !== 'string' || !id) continue;
      raw.push({
        id: relationshipIdFor(goal.id, entityType, id),
        goalId: goal.id,
        entityType,
        entityId: id,
        weight: GOAL_RELATIONSHIP_DEFAULT_WEIGHT,
        contributionMode: 'weighted',
        included: true,
        includePriorProgress: true,
        createdAt,
        updatedAt: createdAt
      });
    }
  };
  add('task', goal.linkedTaskIds);
  add('habit', goal.linkedHabitIds);
  add('book', goal.linkedBookIds);
  add('artProject', goal.linkedArtProjectIds);
  return dedupeGoalRelationships(goal.id, raw, now);
}

/**
 * Convert a legacy goal to the canonical shape exactly once. If `relationships` is
 * already an array it is authoritative (normalised/deduped); otherwise the legacy
 * arrays plus reverse links owned by projects/courses seed it.
 */
export function migrateGoalRelationships(
  goal: Goal,
  options?: {
    projects?: Project[];
    courses?: YoutubeCourse[];
    tasks?: Task[];
    habits?: Habit[];
    now?: string;
  }
): Goal {
  const now = options?.now ?? new Date().toISOString();
  let rels: GoalRelationship[];
  if (Array.isArray(goal.relationships)) {
    rels = dedupeGoalRelationships(goal.id, goal.relationships, now);
  } else {
    rels = legacyRelationshipsForGoal(goal, now);
    // Legacy single-goal ownership: if the source record itself is owned by a
    // different goal, a stale array entry on this goal never counted before and
    // must not start counting just because it became a canonical relationship.
    if (options?.tasks || options?.habits) {
      const taskById = new Map((options.tasks ?? []).map((t) => [t.id, t]));
      const habitById = new Map((options.habits ?? []).map((h) => [h.id, h]));
      rels = rels.filter((rel) => {
        if (rel.entityType === 'task') {
          const task = taskById.get(rel.entityId);
          return !task || !task.linkedGoalId || task.linkedGoalId === goal.id;
        }
        if (rel.entityType === 'habit') {
          const habit = habitById.get(rel.entityId);
          return !habit || !habit.linkedGoalId || habit.linkedGoalId === goal.id;
        }
        return true;
      });
    }
    const seen = new Set(rels.map((r) => relationshipKey(r.entityType, r.entityId)));
    const push = (entityType: GoalEntityType, entityId: string) => {
      const key = relationshipKey(entityType, entityId);
      if (seen.has(key)) return;
      seen.add(key);
      const createdAt = goal.createdAt || now;
      rels.push({
        id: relationshipIdFor(goal.id, entityType, entityId),
        goalId: goal.id,
        entityType,
        entityId,
        weight: GOAL_RELATIONSHIP_DEFAULT_WEIGHT,
        contributionMode: 'weighted',
        included: true,
        includePriorProgress: true,
        createdAt,
        updatedAt: createdAt
      });
    };
    for (const task of options?.tasks ?? []) {
      if (task.linkedGoalId === goal.id) push('task', task.id);
    }
    for (const habit of options?.habits ?? []) {
      if (habit.linkedGoalId === goal.id) push('habit', habit.id);
      for (const book of habit.readingData?.books ?? []) {
        if (book.linkedGoalId === goal.id) push('book', book.id);
      }
      for (const artProject of habit.drawingData?.projects ?? []) {
        if (artProject.linkedGoalId === goal.id) push('artProject', artProject.id);
      }
    }
    for (const project of options?.projects ?? []) {
      if ((project.goalIds ?? []).includes(goal.id)) push('project', project.id);
    }
    for (const course of options?.courses ?? []) {
      if (course.linkedGoalId === goal.id) push('course', course.id);
    }
  }
  return syncLegacyProjections({ ...goal, relationships: rels });
}

/** Migrate a list of goals and report whether anything changed. */
export function migrateGoalsRelationships(
  goals: Goal[],
  options?: {
    projects?: Project[];
    courses?: YoutubeCourse[];
    tasks?: Task[];
    habits?: Habit[];
    now?: string;
  }
): { goals: Goal[]; changed: boolean; changedIds: string[] } {
  const changedIds: string[] = [];
  const next = goals.map((goal) => {
    const migrated = migrateGoalRelationships(goal, options);
    const changed = JSON.stringify(migrated) !== JSON.stringify(goal);
    if (changed) changedIds.push(goal.id);
    return changed ? migrated : goal;
  });
  return { goals: next, changed: changedIds.length > 0, changedIds };
}

export interface AddGoalRelationshipResult {
  goal: Goal;
  relationship: GoalRelationship | null;
  added: boolean;
  error?: 'invalid_entity' | 'invalid_weight' | 'invalid_mode';
}

export function addGoalRelationshipToGoal(
  goal: Goal,
  draft: Parameters<typeof createGoalRelationship>[1],
  now: string
): AddGoalRelationshipResult {
  const ensured = Array.isArray(goal.relationships) ? goal : migrateGoalRelationships(goal, { now });
  const existing = (ensured.relationships ?? []).find(
    (r) => r.entityType === draft.entityType && r.entityId === (typeof draft.entityId === 'string' ? draft.entityId.trim() : draft.entityId)
  );
  if (existing) return { goal: ensured, relationship: existing, added: false };
  const { relationship, error } = createGoalRelationship(goal.id, draft, now);
  if (!relationship || error) return { goal: ensured, relationship: null, added: false, error };
  const next = syncLegacyProjections({
    ...ensured,
    relationships: [...(ensured.relationships ?? []), relationship],
    updatedAt: now
  });
  return { goal: next, relationship, added: true };
}

export type GoalRelationshipPatch = Partial<
  Pick<GoalRelationship, 'weight' | 'contributionMode' | 'included' | 'includePriorProgress' | 'scope'>
>;

export interface UpdateGoalRelationshipResult {
  goal: Goal;
  relationship: GoalRelationship | null;
  changed: boolean;
  error?: 'not_found' | 'invalid_weight' | 'invalid_mode' | 'no_changes';
}

export function updateGoalRelationshipInGoal(
  goal: Goal,
  relationshipId: string,
  patch: GoalRelationshipPatch,
  now: string
): UpdateGoalRelationshipResult {
  const ensured = Array.isArray(goal.relationships) ? goal : migrateGoalRelationships(goal, { now });
  const rels = ensured.relationships ?? [];
  const existing = rels.find((r) => r.id === relationshipId);
  if (!existing) return { goal: ensured, relationship: null, changed: false, error: 'not_found' };
  if (patch.weight !== undefined && !isValidRelationshipWeight(patch.weight)) {
    return { goal: ensured, relationship: existing, changed: false, error: 'invalid_weight' };
  }
  if (
    patch.contributionMode !== undefined &&
    patch.contributionMode !== 'weighted' &&
    patch.contributionMode !== 'informational'
  ) {
    return { goal: ensured, relationship: existing, changed: false, error: 'invalid_mode' };
  }
  // `undefined` for scope means "leave unchanged"; `null` (cast by callers) clears it.
  const scopeProvided = Object.prototype.hasOwnProperty.call(patch, 'scope');
  const nextScope = scopeProvided ? normalizeRelationshipScope(patch.scope) : existing.scope;

  const nextWeight = patch.weight !== undefined ? Math.round(patch.weight * 100) / 100 : existing.weight;
  const nextMode = patch.contributionMode ?? existing.contributionMode;
  const nextIncluded = patch.included !== undefined ? patch.included === true : existing.included;
  const nextPrior =
    patch.includePriorProgress !== undefined ? patch.includePriorProgress === true : existing.includePriorProgress;

  // Compare real fields only: stamping `updatedAt` before comparing would make every
  // call look like a change and produce noise events in history.
  const unchanged =
    nextWeight === existing.weight &&
    nextMode === existing.contributionMode &&
    nextIncluded === existing.included &&
    nextPrior === existing.includePriorProgress &&
    JSON.stringify(nextScope ?? null) === JSON.stringify(existing.scope ?? null);
  if (unchanged) {
    return { goal: ensured, relationship: existing, changed: false, error: 'no_changes' };
  }

  const nowMs = Date.parse(now);
  const next: GoalRelationship = {
    ...existing,
    weight: nextWeight,
    contributionMode: nextMode,
    included: nextIncluded,
    includePriorProgress: nextPrior,
    updatedAt: nextIsoTimestamp(existing.updatedAt, Number.isFinite(nowMs) ? nowMs : Date.now())
  };
  if (nextScope) next.scope = nextScope;
  else delete next.scope;

  const updated = syncLegacyProjections({
    ...ensured,
    relationships: rels.map((r) => (r.id === relationshipId ? next : r)),
    updatedAt: now
  });
  return { goal: updated, relationship: next, changed: true };
}

export interface RemoveGoalRelationshipResult {
  goal: Goal;
  relationship: GoalRelationship | null;
  changed: boolean;
}

export function removeGoalRelationshipFromGoal(
  goal: Goal,
  relationshipId: string,
  now: string
): RemoveGoalRelationshipResult {
  const ensured = Array.isArray(goal.relationships) ? goal : migrateGoalRelationships(goal, { now });
  const rels = ensured.relationships ?? [];
  const existing = rels.find((r) => r.id === relationshipId);
  if (!existing) return { goal: ensured, relationship: null, changed: false };
  const updated = syncLegacyProjections({
    ...ensured,
    relationships: rels.filter((r) => r.id !== relationshipId),
    updatedAt: now
  });
  return { goal: updated, relationship: existing, changed: true };
}

export interface RemovedGoalEntityRef {
  entityType: GoalEntityType;
  entityId: string;
  title?: string;
}

/**
 * Drop relationships (and legacy projection entries) pointing at deleted records,
 * recording a `source_removed` event on each goal that loses a link.
 */
export function pruneGoalRelationships(
  goals: Goal[],
  refs: RemovedGoalEntityRef[],
  now: string,
  options?: { recordEvents?: boolean }
): Goal[] {
  if (refs.length === 0) return goals;
  const removedByType = new Map<GoalEntityType, Map<string, RemovedGoalEntityRef>>();
  for (const ref of refs) {
    if (!removedByType.has(ref.entityType)) removedByType.set(ref.entityType, new Map());
    removedByType.get(ref.entityType)!.set(ref.entityId, ref);
  }
  return goals.map((goal) => {
    const ensured = Array.isArray(goal.relationships) ? goal : migrateGoalRelationships(goal, { now });
    const rels = ensured.relationships ?? [];
    const removed = rels.filter((r) => removedByType.get(r.entityType)?.has(r.entityId));
    const hasLegacyMatch =
      (goal.linkedTaskIds ?? []).some((id) => removedByType.get('task')?.has(id)) ||
      (goal.linkedHabitIds ?? []).some((id) => removedByType.get('habit')?.has(id)) ||
      (goal.linkedBookIds ?? []).some((id) => removedByType.get('book')?.has(id)) ||
      (goal.linkedArtProjectIds ?? []).some((id) => removedByType.get('artProject')?.has(id));
    if (removed.length === 0 && !hasLegacyMatch) return goal;

    const kept = rels.filter((r) => !removedByType.get(r.entityType)?.has(r.entityId));
    let next = syncLegacyProjections({ ...ensured, relationships: kept, updatedAt: now });
    if (options?.recordEvents !== false) {
      for (const rel of removed) {
        const ref = removedByType.get(rel.entityType)?.get(rel.entityId);
        const title = ref?.title || rel.entityId;
        next = appendGoalProgressEvent(
          next,
          {
            type: 'source_removed',
            entityType: rel.entityType,
            entityId: rel.entityId,
            entityTitle: title,
            summaryEn: `Unlinked because the linked ${GOAL_ENTITY_META[rel.entityType].singularEn.toLowerCase()} was removed: ${title}`,
            summaryAr: `أُزيل الربط لأن ${GOAL_ENTITY_META[rel.entityType].singularAr} المحذوف: ${title}`
          },
          now
        );
      }
    }
    return next;
  });
}

export function appendGoalProgressEvent(
  goal: Goal,
  event: {
    type: GoalProgressEventType;
    entityType?: GoalEntityType;
    entityId?: string;
    entityTitle?: string;
    summaryEn: string;
    summaryAr: string;
  },
  now: string
): Goal {
  const entry: GoalProgressEvent = {
    id: `ge-${crypto.randomUUID().slice(0, 8)}`,
    type: event.type,
    timestamp: now,
    ...(event.entityType ? { entityType: event.entityType } : {}),
    ...(event.entityId ? { entityId: event.entityId } : {}),
    ...(event.entityTitle ? { entityTitle: event.entityTitle } : {}),
    summaryEn: event.summaryEn,
    summaryAr: event.summaryAr
  };
  const history = [entry, ...(goal.progressHistory ?? [])].slice(0, GOAL_PROGRESS_HISTORY_LIMIT);
  return { ...goal, progressHistory: history };
}

/** Goal ids currently linked to a source record (canonical store). */
export function goalIdsLinkedTo(goals: Goal[], entityType: GoalEntityType, entityId: string): string[] {
  return goals.filter((g) => (g.relationships ?? []).some((r) => r.entityType === entityType && r.entityId === entityId)).map((g) => g.id);
}

/** Relationships of one goal for a given source record. */
export function relationshipsForEntity(goal: Goal, entityType: GoalEntityType, entityId: string): GoalRelationship[] {
  return (goal.relationships ?? []).filter((r) => r.entityType === entityType && r.entityId === entityId);
}
