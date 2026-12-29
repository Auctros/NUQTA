/**
 * Goal ↔ source relationship layer (pure functions).
 *
 * One relationship store, owned by the goal. These tests cover the contract the store
 * and engine rely on: deterministic ids, strict user-configured weights vs defensive
 * normalisation of stored values, dedupe, multi-goal linking without reverse copies,
 * legacy migration (including stale entries owned by another goal), pruning with
 * truthful events, and the append-only, size-capped history.
 */
import { describe, it, expect } from 'vitest';
import {
  GOAL_ENTITY_TYPES,
  GOAL_PROGRESS_HISTORY_LIMIT,
  GOAL_RELATIONSHIP_WEIGHT_MAX,
  GOAL_RELATIONSHIP_WEIGHT_MIN,
  addGoalRelationshipToGoal,
  appendGoalProgressEvent,
  createGoalRelationship,
  dedupeGoalRelationships,
  goalIdsLinkedTo,
  isGoalEntityType,
  isValidRelationshipWeight,
  legacyRelationshipsForGoal,
  migrateGoalRelationships,
  migrateGoalsRelationships,
  normalizeContributionMode,
  normalizeGoalRelationship,
  normalizeRelationshipScope,
  normalizeRelationshipWeight,
  pruneGoalRelationships,
  relationshipIdFor,
  relationshipKey,
  relationshipsForEntity,
  removeGoalRelationshipFromGoal,
  syncLegacyProjections,
  updateGoalRelationshipInGoal
} from '../src/lib/goalRelationships';
import type { Goal, Habit, Project, Task, YoutubeCourse } from '../src/types';

const NOW = '2026-11-11T10:00:00.000Z';
const LATER = '2026-11-12T10:00:00.000Z';

const goal = (over: Partial<Goal> = {}): Goal => ({
  id: 'g1',
  title: 'Goal',
  category: 'personal',
  timeframe: 'quarterly',
  keyResults: [],
  status: 'active',
  createdAt: '2026-10-01T00:00:00.000Z',
  ...over
});

const task = (id: string, over: Partial<Task> = {}): Task =>
  ({
    id,
    title: id,
    priority: 2,
    status: 'todo',
    isTopThree: false,
    tags: [],
    subtasks: [],
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...over
  }) as Task;

const habit = (id: string, over: Partial<Habit> = {}): Habit =>
  ({
    id,
    name: id,
    anchor: '',
    timeOfDay: 'anytime',
    frequency: 'daily',
    category: 'health',
    targetPerDay: 1,
    currentStreak: 0,
    longestStreak: 0,
    freezesRemaining: 2,
    freezesUsedDates: [],
    completedDates: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    ...over
  }) as Habit;

const project = (id: string, over: Partial<Project> = {}): Project =>
  ({
    id,
    title: id,
    status: 'active',
    goalIds: [],
    phases: [],
    steps: [],
    notes: [],
    resources: [],
    activity: [],
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...over
  }) as Project;

const course = (id: string, over: Partial<YoutubeCourse> = {}): YoutubeCourse =>
  ({
    id,
    playlistId: 'PL-' + id,
    title: id,
    channelTitle: 'Channel',
    videos: [],
    itemCount: 0,
    canonicalUrl: 'https://www.youtube.com/playlist?list=PL-' + id,
    fetchedAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    ...over
  }) as YoutubeCourse;

describe('weight and mode validation', () => {
  it('exposes the seven entity types and recognises them', () => {
    expect(GOAL_ENTITY_TYPES).toEqual(['task', 'habit', 'course', 'project', 'projectPhase', 'book', 'artProject']);
    for (const type of GOAL_ENTITY_TYPES) expect(isGoalEntityType(type)).toBe(true);
    expect(isGoalEntityType('note')).toBe(false);
    expect(isGoalEntityType(null)).toBe(false);
  });

  it('strict validation accepts only finite numbers inside 0.1..10', () => {
    expect(isValidRelationshipWeight(GOAL_RELATIONSHIP_WEIGHT_MIN)).toBe(true);
    expect(isValidRelationshipWeight(1)).toBe(true);
    expect(isValidRelationshipWeight(GOAL_RELATIONSHIP_WEIGHT_MAX)).toBe(true);
    expect(isValidRelationshipWeight(0)).toBe(false);
    expect(isValidRelationshipWeight(-2)).toBe(false);
    expect(isValidRelationshipWeight(10.01)).toBe(false);
    expect(isValidRelationshipWeight(Number.NaN)).toBe(false);
    expect(isValidRelationshipWeight(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isValidRelationshipWeight('2')).toBe(false);
    expect(isValidRelationshipWeight(undefined)).toBe(false);
  });

  it('defensive normalisation clamps stored values and falls back to 1 for junk', () => {
    expect(normalizeRelationshipWeight(0)).toBe(0.1);
    expect(normalizeRelationshipWeight(-5)).toBe(0.1);
    expect(normalizeRelationshipWeight(999)).toBe(10);
    expect(normalizeRelationshipWeight(2.345)).toBe(2.35);
    expect(normalizeRelationshipWeight(Number.NaN)).toBe(1);
    expect(normalizeRelationshipWeight(Number.POSITIVE_INFINITY)).toBe(1);
    expect(normalizeRelationshipWeight('3')).toBe(1);
    expect(normalizeRelationshipWeight(undefined)).toBe(1);
  });

  it('normalises contribution mode to weighted unless explicitly informational', () => {
    expect(normalizeContributionMode('informational')).toBe('informational');
    expect(normalizeContributionMode('weighted')).toBe('weighted');
    expect(normalizeContributionMode('bogus')).toBe('weighted');
    expect(normalizeContributionMode(undefined)).toBe('weighted');
  });

  it('normalises scope: valid dates and trimmed note only, else undefined', () => {
    expect(normalizeRelationshipScope(undefined)).toBeUndefined();
    expect(normalizeRelationshipScope('x')).toBeUndefined();
    expect(normalizeRelationshipScope({ startDate: 'not-a-date', note: '   ' })).toBeUndefined();
    expect(normalizeRelationshipScope({ startDate: '2026-11-01', endDate: 'bad' })).toEqual({ startDate: '2026-11-01' });
    expect(normalizeRelationshipScope({ note: '  exam sprint  ' })).toEqual({ note: 'exam sprint' });
    expect(normalizeRelationshipScope({ note: 'x'.repeat(400) })?.note).toHaveLength(240);
  });

  it('builds the deterministic relationship id and source key', () => {
    expect(relationshipIdFor('g1', 'task', 't1')).toBe('rel:g1:task:t1');
    expect(relationshipKey('projectPhase', 'ph1')).toBe('projectPhase:ph1');
  });
});

describe('createGoalRelationship', () => {
  it('applies defaults and canonical ids', () => {
    const { relationship } = createGoalRelationship('g1', { entityType: 'task', entityId: ' t1 ' }, NOW);
    expect(relationship).toEqual({
      id: 'rel:g1:task:t1',
      goalId: 'g1',
      entityType: 'task',
      entityId: 't1',
      weight: 1,
      contributionMode: 'weighted',
      included: true,
      includePriorProgress: true,
      createdAt: NOW,
      updatedAt: NOW
    });
  });

  it('keeps caller configuration and rounds weights to two decimals', () => {
    const { relationship } = createGoalRelationship(
      'g1',
      {
        entityType: 'course',
        entityId: 'c1',
        weight: 2.345,
        contributionMode: 'informational',
        included: false,
        includePriorProgress: false,
        scope: { startDate: '2026-11-01', endDate: '2026-11-30', note: 'sprint' }
      },
      NOW
    );
    expect(relationship).toMatchObject({
      weight: 2.35,
      contributionMode: 'informational',
      included: false,
      includePriorProgress: false,
      scope: { startDate: '2026-11-01', endDate: '2026-11-30', note: 'sprint' }
    });
  });

  it('rejects unknown entity types, blank ids, invalid weights and invalid modes', () => {
    expect(createGoalRelationship('g1', { entityType: 'note' as never, entityId: 'x' }, NOW)).toEqual({
      relationship: null,
      error: 'invalid_entity'
    });
    expect(createGoalRelationship('g1', { entityType: 'task', entityId: '   ' }, NOW)).toEqual({
      relationship: null,
      error: 'invalid_entity'
    });
    expect(createGoalRelationship('g1', { entityType: 'task', entityId: 't1', weight: 0 }, NOW)).toEqual({
      relationship: null,
      error: 'invalid_weight'
    });
    expect(createGoalRelationship('g1', { entityType: 'task', entityId: 't1', weight: 11 }, NOW)).toEqual({
      relationship: null,
      error: 'invalid_weight'
    });
    expect(
      createGoalRelationship('g1', { entityType: 'task', entityId: 't1', contributionMode: 'sometimes' as never }, NOW)
    ).toEqual({ relationship: null, error: 'invalid_mode' });
  });
});

describe('normalisation and dedupe of stored relationships', () => {
  it('normalises stored weights defensively and drops unusable rows', () => {
    const rel = normalizeGoalRelationship(
      'g1',
      { entityType: 'task', entityId: ' t1 ', weight: 0, included: undefined as never, includePriorProgress: undefined as never },
      NOW
    );
    expect(rel).toMatchObject({
      id: 'rel:g1:task:t1',
      goalId: 'g1',
      entityId: 't1',
      weight: 0.1,
      contributionMode: 'weighted',
      included: true,
      includePriorProgress: true,
      createdAt: NOW,
      updatedAt: NOW
    });
    expect(normalizeGoalRelationship('g1', { entityType: 'unknown' as never, entityId: 't1' }, NOW)).toBeNull();
    expect(normalizeGoalRelationship('g1', { entityType: 'task', entityId: '' }, NOW)).toBeNull();
    expect(normalizeGoalRelationship('g1', null, NOW)).toBeNull();
  });

  it('keeps the owning goal id no matter what was stored on the row', () => {
    const rel = normalizeGoalRelationship('g2', { id: 'stale', goalId: 'g1', entityType: 'task', entityId: 't1' }, NOW);
    expect(rel?.goalId).toBe('g2');
  });

  it('removes duplicate source refs and duplicate ids, keeping the first occurrence', () => {
    const list = dedupeGoalRelationships(
      'g1',
      [
        { entityType: 'task', entityId: 't1', weight: 2 },
        { entityType: 'task', entityId: 't1', weight: 5 },
        { id: 'custom', entityType: 'habit', entityId: 'h1', weight: 1.5 },
        { entityType: 'habit', entityId: 'h2', id: 'custom', weight: 3 },
        { entityType: 'habit', entityId: 'h2' }
      ],
      NOW
    );
    expect(list.map((r) => `${r.entityType}:${r.entityId}`)).toEqual(['task:t1', 'habit:h1', 'habit:h2']);
    expect(list[0].weight).toBe(2);
    expect(list[1].id).toBe('custom');
    expect(list[2].weight).toBe(1);
  });
});

describe('addGoalRelationshipToGoal', () => {
  it('adds a canonical link, projects legacy arrays and keeps updatedAt truthful', () => {
    const before = goal({ linkedTaskIds: ['t9'] });
    const result = addGoalRelationshipToGoal(before, { entityType: 'task', entityId: 't1', weight: 2 }, LATER);
    expect(result.added).toBe(true);
    expect(result.error).toBeUndefined();
    expect(result.goal.relationships?.map((r) => r.entityId)).toEqual(['t9', 't1']);
    expect(result.goal.linkedTaskIds).toEqual(['t9', 't1']);
    expect(result.goal.updatedAt).toBe(LATER);
    expect(result.relationship?.weight).toBe(2);
    expect(result.relationship?.createdAt).toBe(LATER);
  });

  it('is idempotent per source and returns the existing relationship', () => {
    const first = addGoalRelationshipToGoal(goal(), { entityType: 'task', entityId: 't1', weight: 2 }, NOW);
    const second = addGoalRelationshipToGoal(first.goal, { entityType: 'task', entityId: 't1', weight: 5 }, LATER);
    expect(second.added).toBe(false);
    expect(second.relationship?.weight).toBe(2);
    expect(second.goal).toBe(first.goal);
  });

  it('migrates a legacy goal before adding the new link', () => {
    const legacy = goal({ linkedHabitIds: ['h1'] });
    const result = addGoalRelationshipToGoal(legacy, { entityType: 'task', entityId: 't1' }, NOW);
    expect(result.goal.relationships?.map((r) => `${r.entityType}:${r.entityId}`)).toEqual(['habit:h1', 'task:t1']);
  });

  it('reports validation errors without changing the goal', () => {
    const before = goal();
    const badWeight = addGoalRelationshipToGoal(before, { entityType: 'task', entityId: 't1', weight: 100 }, NOW);
    expect(badWeight.added).toBe(false);
    expect(badWeight.relationship).toBeNull();
    expect(badWeight.error).toBe('invalid_weight');
    expect(badWeight.goal.relationships).toEqual([]);
  });

  it('links the same source into several goals independently (no reverse copy)', () => {
    const a = addGoalRelationshipToGoal(goal({ id: 'g1' }), { entityType: 'task', entityId: 't1', weight: 2 }, NOW).goal;
    const b = addGoalRelationshipToGoal(goal({ id: 'g2' }), { entityType: 'task', entityId: 't1', weight: 0.5 }, NOW).goal;
    expect(a.relationships).toHaveLength(1);
    expect(b.relationships).toHaveLength(1);
    expect(a.relationships![0].weight).toBe(2);
    expect(b.relationships![0].weight).toBe(0.5);
    expect(goalIdsLinkedTo([a, b, goal({ id: 'g3' })], 'task', 't1')).toEqual(['g1', 'g2']);
    expect(relationshipsForEntity(b, 'task', 't1')).toHaveLength(1);
    expect(relationshipsForEntity(b, 'task', 'missing')).toEqual([]);
  });
});

describe('updateGoalRelationshipInGoal', () => {
  const base = () =>
    addGoalRelationshipToGoal(goal(), { entityType: 'course', entityId: 'c1', weight: 1, scope: { note: 'keep' } }, NOW).goal;
  const relId = relationshipIdFor('g1', 'course', 'c1');

  it('updates weight, mode, inclusion, prior-progress policy and stamps updatedAt', () => {
    const r = updateGoalRelationshipInGoal(
      base(),
      relId,
      { weight: 3, contributionMode: 'informational', included: false, includePriorProgress: false },
      LATER
    );
    expect(r.changed).toBe(true);
    expect(r.error).toBeUndefined();
    expect(r.relationship).toMatchObject({
      weight: 3,
      contributionMode: 'informational',
      included: false,
      includePriorProgress: false,
      createdAt: NOW,
      updatedAt: LATER
    });
    expect(r.relationship?.scope).toEqual({ note: 'keep' });
    expect(r.goal.updatedAt).toBe(LATER);
  });

  it('replaces scope when provided and clears it with scope: undefined own-property', () => {
    const withScope = updateGoalRelationshipInGoal(
      base(),
      relId,
      { scope: { startDate: '2026-11-01', endDate: '2026-11-30' } },
      LATER
    );
    expect(withScope.relationship?.scope).toEqual({ startDate: '2026-11-01', endDate: '2026-11-30' });
    const cleared = updateGoalRelationshipInGoal(withScope.goal, relId, { scope: undefined }, LATER);
    expect(cleared.changed).toBe(true);
    expect(cleared.relationship?.scope).toBeUndefined();
  });

  it('rejects invalid weights, invalid modes and unknown ids', () => {
    expect(updateGoalRelationshipInGoal(base(), relId, { weight: 0 }, LATER)).toMatchObject({
      changed: false,
      error: 'invalid_weight'
    });
    expect(updateGoalRelationshipInGoal(base(), relId, { weight: Number.NaN }, LATER)).toMatchObject({
      changed: false,
      error: 'invalid_weight'
    });
    expect(updateGoalRelationshipInGoal(base(), relId, { contributionMode: 'nope' as never }, LATER)).toMatchObject({
      changed: false,
      error: 'invalid_mode'
    });
    expect(updateGoalRelationshipInGoal(base(), 'rel:g1:course:missing', { weight: 2 }, LATER)).toMatchObject({
      changed: false,
      relationship: null,
      error: 'not_found'
    });
  });

  it('reports no_changes without bumping updatedAt when nothing differs', () => {
    const before = base();
    const same = updateGoalRelationshipInGoal(before, relId, { weight: 1, included: true, scope: { note: 'keep' } }, LATER);
    expect(same.changed).toBe(false);
    expect(same.error).toBe('no_changes');
    expect(same.goal).toBe(before);
    expect(same.relationship?.updatedAt).toBe(NOW);
  });
});

describe('removeGoalRelationshipFromGoal', () => {
  it('removes only the requested source and keeps legacy arrays in sync', () => {
    let g = goal();
    g = addGoalRelationshipToGoal(g, { entityType: 'task', entityId: 't1' }, NOW).goal;
    g = addGoalRelationshipToGoal(g, { entityType: 'task', entityId: 't2' }, NOW).goal;
    g = addGoalRelationshipToGoal(g, { entityType: 'habit', entityId: 'h1' }, NOW).goal;
    const removed = removeGoalRelationshipFromGoal(g, relationshipIdFor('g1', 'task', 't1'), LATER);
    expect(removed.changed).toBe(true);
    expect(removed.relationship?.entityId).toBe('t1');
    expect(removed.goal.relationships?.map((r) => `${r.entityType}:${r.entityId}`)).toEqual(['task:t2', 'habit:h1']);
    expect(removed.goal.linkedTaskIds).toEqual(['t2']);
    expect(removed.goal.linkedHabitIds).toEqual(['h1']);
  });

  it('returns unchanged when the relationship is unknown', () => {
    const before = goal({ relationships: [] });
    const res = removeGoalRelationshipFromGoal(before, 'nope', LATER);
    expect(res.changed).toBe(false);
    expect(res.goal).toBe(before);
    expect(res.relationship).toBeNull();
  });
});

describe('legacy projections and migration', () => {
  it('syncLegacyProjections derives the four legacy arrays from canonical relationships only', () => {
    const g = goal({
      relationships: [
        createGoalRelationship('g1', { entityType: 'task', entityId: 't1' }, NOW).relationship!,
        createGoalRelationship('g1', { entityType: 'task', entityId: 't2' }, NOW).relationship!,
        createGoalRelationship('g1', { entityType: 'habit', entityId: 'h1' }, NOW).relationship!,
        createGoalRelationship('g1', { entityType: 'book', entityId: 'b1' }, NOW).relationship!,
        createGoalRelationship('g1', { entityType: 'artProject', entityId: 'a1' }, NOW).relationship!,
        createGoalRelationship('g1', { entityType: 'course', entityId: 'c1' }, NOW).relationship!,
        createGoalRelationship('g1', { entityType: 'project', entityId: 'p1' }, NOW).relationship!,
        createGoalRelationship('g1', { entityType: 'projectPhase', entityId: 'ph1' }, NOW).relationship!
      ],
      linkedTaskIds: ['stale'],
      linkedHabitIds: [],
      linkedBookIds: [],
      linkedArtProjectIds: []
    });
    const synced = syncLegacyProjections(g);
    expect(synced.linkedTaskIds).toEqual(['t1', 't2']);
    expect(synced.linkedHabitIds).toEqual(['h1']);
    expect(synced.linkedBookIds).toEqual(['b1']);
    expect(synced.linkedArtProjectIds).toEqual(['a1']);
  });

  it('legacyRelationshipsForGoal converts legacy arrays with goal creation time and dedupes', () => {
    const rels = legacyRelationshipsForGoal(
      goal({ linkedTaskIds: ['t1', 't1', ''], linkedHabitIds: ['h1'], linkedBookIds: ['b1'], linkedArtProjectIds: ['a1'] }),
      NOW
    );
    expect(rels.map((r) => `${r.entityType}:${r.entityId}`)).toEqual(['task:t1', 'habit:h1', 'book:b1', 'artProject:a1']);
    expect(rels.every((r) => r.weight === 1 && r.contributionMode === 'weighted' && r.included)).toBe(true);
    expect(rels.every((r) => r.createdAt === '2026-10-01T00:00:00.000Z')).toBe(true);
  });

  it('migrates legacy lists plus reverse links owned by tasks, habits, projects and courses', () => {
    const tasks = [task('t-owned', { linkedGoalId: 'g1' }), task('t-other', { linkedGoalId: 'g2' }), task('t-listed')];
    const habits = [
      habit('h-owned', {
        linkedGoalId: 'g1',
        readingData: {
          books: [
            { id: 'b1', title: 'B1', author: 'A', totalPages: 100, currentPage: 0, status: 'reading', linkedGoalId: 'g1' } as never,
            { id: 'b2', title: 'B2', author: 'A', totalPages: 100, currentPage: 0, status: 'reading' } as never
          ],
          sessions: [],
          annualTargetBooks: 1,
          totalPagesRead: 0,
          totalReadingMinutes: 0
        },
        drawingData: {
          projects: [{ id: 'a1', title: 'A1', stage: 'sketching', medium: 'sketch', startedDate: '2026-01-01', linkedGoalId: 'g1' } as never],
          pieces: [],
          totalDrawingMinutes: 0,
          totalSketches: 0,
          favoriteMedium: 'sketch'
        }
      })
    ];
    const projects = [project('p1', { goalIds: ['g1'] }), project('p2', { goalIds: ['g2'] })];
    const courses = [course('c1', { linkedGoalId: 'g1' }), course('c2', { linkedGoalId: 'g2' })];
    const legacy = goal({
      linkedTaskIds: ['t-listed', 't-other'],
      linkedBookIds: ['b2'],
      linkedArtProjectIds: []
    });

    const migrated = migrateGoalRelationships(legacy, { tasks, habits, projects, courses, now: NOW });

    expect(migrated.relationships?.map((r) => `${r.entityType}:${r.entityId}`)).toEqual([
      'task:t-listed',
      'book:b2',
      'task:t-owned',
      'habit:h-owned',
      'book:b1',
      'artProject:a1',
      'project:p1',
      'course:c1'
    ]);
    expect(migrated.linkedTaskIds).toEqual(['t-listed', 't-owned']);
    expect(migrated.linkedHabitIds).toEqual(['h-owned']);
    expect(migrated.linkedBookIds).toEqual(['b2', 'b1']);
    expect(migrated.linkedArtProjectIds).toEqual(['a1']);
    // Reverse-owned records belonging to another goal never leak into this goal.
    expect(migrated.relationships?.some((r) => ['t-other', 'p2', 'c2'].includes(r.entityId))).toBe(false);
  });

  it('drops a stale legacy list entry whose source is owned by a different goal', () => {
    const migrated = migrateGoalRelationships(goal({ linkedTaskIds: ['t-other', 't-free'] }), {
      tasks: [task('t-other', { linkedGoalId: 'g2' }), task('t-free')],
      now: NOW
    });
    expect(migrated.relationships?.map((r) => r.entityId)).toEqual(['t-free']);
  });

  it('treats an existing relationships array as authoritative: dedupes and never re-adds legacy ids', () => {
    const existing = goal({
      linkedTaskIds: ['t-legacy'],
      relationships: [
        createGoalRelationship('g1', { entityType: 'habit', entityId: 'h1' }, NOW).relationship!,
        createGoalRelationship('g1', { entityType: 'habit', entityId: 'h1', weight: 4 }, NOW).relationship!
      ]
    });
    const migrated = migrateGoalRelationships(existing, {
      tasks: [task('t-owned', { linkedGoalId: 'g1' })],
      projects: [project('p1', { goalIds: ['g1'] })],
      courses: [course('c1', { linkedGoalId: 'g1' })],
      now: LATER
    });
    // The duplicate second row is dropped (first occurrence wins); legacy ids are not re-added.
    expect(migrated.relationships).toEqual([existing.relationships![0]]);
    expect(migrated.linkedTaskIds).toEqual([]);
  });

  it('preserves an explicit empty relationships array (authoritative empty)', () => {
    const migrated = migrateGoalRelationships(goal({ linkedTaskIds: ['t1'], relationships: [] }), {
      tasks: [task('t1', { linkedGoalId: 'g1' })],
      now: NOW
    });
    expect(migrated.relationships).toEqual([]);
    expect(migrated.linkedTaskIds).toEqual([]);
  });

  it('migrateGoalsRelationships reports which goals changed', () => {
    const untouched = goal({ id: 'g-clean', relationships: [], linkedTaskIds: [], linkedHabitIds: [], linkedBookIds: [], linkedArtProjectIds: [] });
    const legacy = goal({ id: 'g-legacy', linkedTaskIds: ['t1'] });
    const res = migrateGoalsRelationships([untouched, legacy], { tasks: [task('t1')], now: NOW });
    expect(res.changed).toBe(true);
    expect(res.changedIds).toEqual(['g-legacy']);
    expect(res.goals[0]).toBe(untouched);
    expect(res.goals[1].relationships).toHaveLength(1);
  });
});

describe('pruneGoalRelationships', () => {
  const seeded = () => {
    let g = goal();
    g = addGoalRelationshipToGoal(g, { entityType: 'task', entityId: 't1' }, NOW).goal;
    g = addGoalRelationshipToGoal(g, { entityType: 'habit', entityId: 'h1' }, NOW).goal;
    g = addGoalRelationshipToGoal(g, { entityType: 'course', entityId: 'c1' }, NOW).goal;
    return g;
  };

  it('removes links for deleted records and records one truthful source_removed event per link', () => {
    const g = seeded();
    const [next] = pruneGoalRelationships([g], [{ entityType: 'task', entityId: 't1', title: 'Write spec' }], LATER);
    expect(next.relationships?.map((r) => `${r.entityType}:${r.entityId}`)).toEqual(['habit:h1', 'course:c1']);
    expect(next.linkedTaskIds).toEqual([]);
    expect(next.progressHistory).toHaveLength(1);
    expect(next.progressHistory![0]).toMatchObject({
      type: 'source_removed',
      entityType: 'task',
      entityId: 't1',
      entityTitle: 'Write spec',
      timestamp: LATER
    });
    expect(next.progressHistory![0].summaryEn).toContain('Write spec');
    expect(next.updatedAt).toBe(LATER);
  });

  it('leaves goals without matching links untouched and handles missing titles', () => {
    const other = goal({ id: 'g2', relationships: [] });
    const g = seeded();
    const res = pruneGoalRelationships([other, g], [{ entityType: 'course', entityId: 'c1' }], LATER);
    expect(res[0]).toBe(other);
    expect(res[1].progressHistory![0].entityTitle).toBe('c1');
  });

  it('migrates a legacy goal without relationships and prunes its legacy list', () => {
    const legacy = goal({ linkedTaskIds: ['t1', 't2'] });
    const [next] = pruneGoalRelationships([legacy], [{ entityType: 'task', entityId: 't1' }], LATER);
    expect(next.relationships?.map((r) => r.entityId)).toEqual(['t2']);
    expect(next.linkedTaskIds).toEqual(['t2']);
    expect(next.progressHistory).toHaveLength(1);
  });

  it('can skip event recording when the caller only wants cleanup', () => {
    const g = seeded();
    const [next] = pruneGoalRelationships([g], [{ entityType: 'habit', entityId: 'h1' }], LATER, { recordEvents: false });
    expect(next.relationships?.map((r) => r.entityId)).toEqual(['t1', 'c1']);
    expect(next.progressHistory).toBeUndefined();
  });

  it('returns matching goals unchanged when there are no refs to remove', () => {
    const goals = [seeded()];
    expect(pruneGoalRelationships(goals, [], LATER)).toBe(goals);
  });
});

describe('appendGoalProgressEvent', () => {
  it('prepends events with unique ids and keeps Arabic and English summaries', () => {
    const first = appendGoalProgressEvent(
      goal(),
      { type: 'relationship_added', entityType: 'task', entityId: 't1', entityTitle: 'Task 1', summaryEn: 'Linked', summaryAr: 'رُبط' },
      NOW
    );
    const second = appendGoalProgressEvent(
      first,
      { type: 'relationship_removed', entityType: 'task', entityId: 't1', entityTitle: 'Task 1', summaryEn: 'Unlinked', summaryAr: 'أُزيل' },
      LATER
    );
    expect(second.progressHistory).toHaveLength(2);
    expect(second.progressHistory![0]).toMatchObject({ type: 'relationship_removed', timestamp: LATER, summaryEn: 'Unlinked', summaryAr: 'أُزيل' });
    expect(second.progressHistory![1]).toMatchObject({ type: 'relationship_added', timestamp: NOW, summaryEn: 'Linked', summaryAr: 'رُبط' });
    expect(second.progressHistory![0].id).not.toBe(second.progressHistory![1].id);
  });

  it('caps history at GOAL_PROGRESS_HISTORY_LIMIT and drops the oldest entries', () => {
    let g = goal();
    for (let i = 0; i < GOAL_PROGRESS_HISTORY_LIMIT + 15; i += 1) {
      g = appendGoalProgressEvent(g, { type: 'manual_progress_changed', summaryEn: `e${i}`, summaryAr: `e${i}` }, NOW);
    }
    expect(g.progressHistory).toHaveLength(GOAL_PROGRESS_HISTORY_LIMIT);
    expect(g.progressHistory![0].summaryEn).toBe(`e${GOAL_PROGRESS_HISTORY_LIMIT + 14}`);
    expect(g.progressHistory![GOAL_PROGRESS_HISTORY_LIMIT - 1].summaryEn).toBe('e15');
  });
});
