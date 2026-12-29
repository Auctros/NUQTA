/**
 * Store integration for canonical goal relationships.
 *
 * Exercises the real Zustand store + localStorage persistence: linking through the
 * store API, source lifecycle changes (complete/reopen/pause/archive/delete/undo/remove),
 * course lesson canonicalisation, project steps/phases, manual & hybrid modes, truthful
 * history events, and reload / legacy migration on `initializeStore`.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
// Completing tasks/habits fires confetti; jsdom has no canvas backend, so the real
// library throws asynchronously on its first animation frame. Stub it out.
vi.mock('canvas-confetti', () => ({ default: () => {} }));
import { useNuqtaStore } from '../src/store/nuqtaStore';
import { evaluateGoalProgress } from '../src/lib/goalProgressEngine';
import { relationshipIdFor } from '../src/lib/goalRelationships';
import { localDateKey, addDaysToKey } from '../src/lib/dateKey';
import type {
  CourseVideo,
  Goal,
  GoalEntityType,
  Habit,
  Project,
  Task,
  YoutubeCourse
} from '../src/types';

const S = () => useNuqtaStore.getState();

beforeEach(() => {
  localStorage.clear();
  S().initializeStore();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const freshGoal = (draft: Partial<Goal> = {}): Goal => {
  const before = new Set(S().goals.map((g) => g.id));
  S().createGoal({ title: 'Goal', category: 'personal', timeframe: 'quarterly', ...draft });
  const created = S().goals.find((g) => !before.has(g.id));
  if (!created) throw new Error('goal was not created');
  return created;
};

const liveGoal = (id: string): Goal => {
  const goal = S().goals.find((g) => g.id === id);
  if (!goal) throw new Error(`missing goal ${id}`);
  return goal;
};

const intelFor = (goalId: string) =>
  evaluateGoalProgress(liveGoal(goalId), S().tasks, S().habits, {
    courses: S().courses,
    projects: S().projects
  });

const makeTask = (title: string, draft: Partial<Task> = {}): Task => {
  S().createTask({ title, ...draft });
  const task = S().tasks.find((t) => t.title === title);
  if (!task) throw new Error(`task ${title} was not created`);
  return task;
};

const makeHabit = (name: string, draft: Partial<Habit> = {}): Habit => {
  S().createHabit({ name, ...draft });
  const habit = S().habits.find((h) => h.name === name);
  if (!habit) throw new Error(`habit ${name} was not created`);
  return habit;
};

const liveHabit = (id: string) => S().habits.find((h) => h.id === id)!;
const liveTask = (id: string) => S().tasks.find((t) => t.id === id)!;
const liveProject = (id: string) => S().projects.find((p) => p.id === id)!;

const videos = (n: number): CourseVideo[] =>
  Array.from({ length: n }, (_, i) => ({ videoId: `v${i + 1}`, title: `Lesson ${i + 1}`, position: i }));

const coursePayload = (id: string, over: Partial<YoutubeCourse> = {}): YoutubeCourse => {
  const now = new Date().toISOString();
  return {
    id,
    playlistId: `PL-${id}`,
    title: `Course ${id}`,
    channelTitle: 'Channel',
    videos: videos(4),
    itemCount: 4,
    canonicalUrl: `https://www.youtube.com/playlist?list=PL-${id}`,
    fetchedAt: now,
    createdAt: now,
    updatedAt: now,
    ...over
  };
};

const addCourse = (id: string, over: Partial<YoutubeCourse> = {}): YoutubeCourse => {
  const payload = coursePayload(id, over);
  S().upsertCourse(payload);
  return S().courses.find((c) => c.id === id)!;
};

const historyOf = (goalId: string) => liveGoal(goalId).progressHistory ?? [];
const historyTypes = (goalId: string) => historyOf(goalId).map((e) => e.type);

const link = (
  goalId: string,
  entityType: GoalEntityType,
  entityId: string,
  extra: {
    weight?: number;
    contributionMode?: 'weighted' | 'informational';
    included?: boolean;
    includePriorProgress?: boolean;
    scope?: { startDate?: string; endDate?: string; note?: string };
  } = {}
) => {
  const res = S().addGoalRelationship(goalId, { entityType, entityId, ...extra });
  if (!res.ok) throw new Error(`link failed: ${res.error}`);
  return res.relationshipId!;
};

// ---------------------------------------------------------------------------

describe('addGoalRelationship — validation, persistence and idempotency', () => {
  it('links an existing source, persists the canonical row, projects legacy ids and logs one event', () => {
    const goal = freshGoal({ title: 'Ship spec' });
    const task = makeTask('Write spec');

    const res = S().addGoalRelationship(goal.id, { entityType: 'task', entityId: task.id });
    expect(res).toEqual({ ok: true, relationshipId: relationshipIdFor(goal.id, 'task', task.id) });

    const saved = liveGoal(goal.id);
    expect(saved.relationships).toHaveLength(1);
    expect(saved.relationships![0]).toMatchObject({
      id: relationshipIdFor(goal.id, 'task', task.id),
      goalId: goal.id,
      entityType: 'task',
      entityId: task.id,
      weight: 1,
      contributionMode: 'weighted',
      included: true,
      includePriorProgress: true
    });
    expect(saved.linkedTaskIds).toEqual([task.id]);
    expect(liveTask(task.id).linkedGoalId).toBe(goal.id);
    expect(historyOf(goal.id)[0]).toMatchObject({
      type: 'relationship_added',
      entityType: 'task',
      entityId: task.id,
      entityTitle: 'Write spec'
    });
    expect(historyOf(goal.id)[0].summaryEn).toContain('Write spec');

    // The same canonical row is in localStorage, so it survives a reload.
    const raw = JSON.parse(localStorage.getItem('nuqta_goals_v1')!);
    expect(raw[0].relationships).toHaveLength(1);
  });

  it('is idempotent: linking the same source twice returns alreadyLinked without a second row or event', () => {
    const goal = freshGoal();
    const task = makeTask('Task A');
    const first = link(goal.id, 'task', task.id, { weight: 2 });
    const eventsAfterFirst = historyOf(goal.id).length;

    const dup = S().addGoalRelationship(goal.id, { entityType: 'task', entityId: task.id, weight: 5 });
    expect(dup).toEqual({ ok: true, relationshipId: first, alreadyLinked: true });
    expect(liveGoal(goal.id).relationships).toHaveLength(1);
    expect(liveGoal(goal.id).relationships![0].weight).toBe(2);
    expect(historyOf(goal.id)).toHaveLength(eventsAfterFirst);
  });

  it('rejects unknown goals, blank ids, missing sources, invalid weights and invalid modes without mutating', () => {
    const goal = freshGoal();
    const task = makeTask('Existing task');

    expect(S().addGoalRelationship('g-missing', { entityType: 'task', entityId: task.id })).toEqual({
      ok: false,
      error: 'goal_not_found'
    });
    expect(S().addGoalRelationship(goal.id, { entityType: 'task', entityId: '   ' })).toEqual({
      ok: false,
      error: 'invalid_entity'
    });
    expect(S().addGoalRelationship(goal.id, { entityType: 'task', entityId: 'ghost' })).toEqual({
      ok: false,
      error: 'missing_source'
    });
    expect(S().addGoalRelationship(goal.id, { entityType: 'course', entityId: 'ghost' })).toEqual({
      ok: false,
      error: 'missing_source'
    });
    expect(S().addGoalRelationship(goal.id, { entityType: 'project', entityId: 'ghost' })).toEqual({
      ok: false,
      error: 'missing_source'
    });
    expect(S().addGoalRelationship(goal.id, { entityType: 'projectPhase', entityId: 'ghost' })).toEqual({
      ok: false,
      error: 'missing_source'
    });
    expect(S().addGoalRelationship(goal.id, { entityType: 'habit', entityId: 'ghost' })).toEqual({
      ok: false,
      error: 'missing_source'
    });

    for (const badWeight of [0, -1, 10.5, 11, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        S().addGoalRelationship(goal.id, { entityType: 'task', entityId: task.id, weight: badWeight })
      ).toEqual({ ok: false, error: 'invalid_weight' });
    }
    expect(
      S().addGoalRelationship(goal.id, {
        entityType: 'task',
        entityId: task.id,
        contributionMode: 'sometimes' as never
      })
    ).toEqual({ ok: false, error: 'invalid_mode' });

    const unchanged = liveGoal(goal.id);
    expect(unchanged.relationships).toEqual([]);
    expect(unchanged.linkedTaskIds).toEqual([]);
    expect(historyOf(goal.id)).toEqual([]);
    expect(liveTask(task.id).linkedGoalId).toBeUndefined();
  });
});

describe('multi-goal linking and independent configuration', () => {
  it('one source links to two goals with separate weights and both progress independently', () => {
    const g1 = freshGoal({ title: 'Goal one' });
    const g2 = freshGoal({ title: 'Goal two' });
    const done = makeTask('Done task');
    const open = makeTask('Open task');
    S().toggleTaskStatus(done.id);

    const r1 = link(g1.id, 'task', done.id, { weight: 1 });
    link(g1.id, 'task', open.id, { weight: 1 });
    link(g2.id, 'task', done.id, { weight: 3 });
    link(g2.id, 'task', open.id, { weight: 1 });

    const i1 = intelFor(g1.id);
    const i2 = intelFor(g2.id);
    expect(i1.items.map((i) => [i.entityId, i.weight])).toEqual([
      [done.id, 1],
      [open.id, 1]
    ]);
    expect(i2.items.map((i) => [i.entityId, i.weight])).toEqual([
      [done.id, 3],
      [open.id, 1]
    ]);
    // Base weight for a P3 task with 30 default minutes is 1.0, so effective = configured.
    expect(i1.overallProgressPercent).toBe(50); // (1×100 + 1×0) / 2
    expect(i2.overallProgressPercent).toBe(75); // (3×100 + 1×0) / 4

    // Relationship ids are scoped per goal: no shared reverse copy.
    expect(liveGoal(g1.id).relationships![0].id).toBe(r1);
    expect(liveGoal(g2.id).relationships!.map((r) => r.id)).toContain(
      relationshipIdFor(g2.id, 'task', done.id)
    );

    // A completion event is recorded on every linked goal.
    const openInG1 = liveGoal(g1.id).relationships!.find((r) => r.entityId === open.id)!;
    S().toggleTaskStatus(open.id);
    expect(historyOf(g1.id)[0]).toMatchObject({ type: 'source_completed', entityId: open.id });
    expect(historyOf(g2.id)[0]).toMatchObject({ type: 'source_completed', entityId: open.id });
    expect(intelFor(g1.id).overallProgressPercent).toBe(100);
    expect(intelFor(g2.id).overallProgressPercent).toBe(100);

    // Unlinking from g1 leaves the source and the g2 link intact.
    expect(S().removeGoalRelationship(g1.id, openInG1.id)).toEqual({ ok: true });
    expect(liveTask(open.id)).toBeDefined();
    expect(liveGoal(g1.id).relationships!.map((r) => r.entityId)).toEqual([done.id]);
    expect(liveGoal(g2.id).relationships!.map((r) => r.entityId)).toEqual([done.id, open.id]);
    expect(intelFor(g1.id).overallProgressPercent).toBe(100);
    expect(intelFor(g2.id).overallProgressPercent).toBe(100);
  });

  it('projects single-valued legacy fields from the canonical set: first goal stays until unlinked', () => {
    const g1 = freshGoal({ title: 'One' });
    const g2 = freshGoal({ title: 'Two' });
    const task = makeTask('Shared task');

    const rel1 = link(g1.id, 'task', task.id);
    expect(liveTask(task.id).linkedGoalId).toBe(g1.id);
    link(g2.id, 'task', task.id);
    expect(liveTask(task.id).linkedGoalId).toBe(g1.id); // still linked to its current primary

    S().removeGoalRelationship(g1.id, rel1);
    expect(liveTask(task.id).linkedGoalId).toBe(g2.id); // falls back to remaining goal
    const rel2 = liveGoal(g2.id).relationships![0].id;
    S().removeGoalRelationship(g2.id, rel2);
    expect(liveTask(task.id).linkedGoalId).toBeUndefined();
    expect(liveTask(task.id)).toBeDefined();
  });

  it('projects course and project links the same way across multiple goals', () => {
    const g1 = freshGoal({ title: 'One' });
    const g2 = freshGoal({ title: 'Two' });
    const course = addCourse('c1');
    const project = S().createProject({ title: 'Site' });

    const r1 = link(g1.id, 'course', course.id);
    link(g1.id, 'project', project.id);
    link(g2.id, 'course', course.id);
    link(g2.id, 'project', project.id);

    expect(S().courses.find((c) => c.id === course.id)!.linkedGoalId).toBe(g1.id);
    expect(liveProject(project.id).goalIds).toEqual([g1.id, g2.id]);

    S().removeGoalRelationship(g1.id, r1);
    expect(S().courses.find((c) => c.id === course.id)!.linkedGoalId).toBe(g2.id);

    const projectRel1 = liveGoal(g1.id).relationships!.find((r) => r.entityType === 'project')!;
    S().removeGoalRelationship(g1.id, projectRel1.id);
    expect(liveProject(project.id).goalIds).toEqual([g2.id]);
  });

  it('updateGoal legacy linked* arrays reconcile canonical relationships instead of diverging', () => {
    const goal = freshGoal();
    const task = makeTask('Legacy edit task');

    S().updateGoal(goal.id, { linkedTaskIds: [task.id] });
    expect(liveGoal(goal.id).relationships).toHaveLength(1);
    expect(liveGoal(goal.id).relationships![0]).toMatchObject({ entityType: 'task', entityId: task.id, weight: 1 });
    expect(liveGoal(goal.id).linkedTaskIds).toEqual([task.id]);

    S().updateGoal(goal.id, { linkedTaskIds: [] });
    expect(liveGoal(goal.id).relationships).toEqual([]);
    expect(liveGoal(goal.id).linkedTaskIds).toEqual([]);
    expect(liveTask(task.id)).toBeDefined();
  });
});

describe('updateGoalRelationship & removeGoalRelationship', () => {
  const setup = () => {
    const goal = freshGoal({ title: 'Weighted goal' });
    const done = makeTask('Done');
    const open = makeTask('Open');
    S().toggleTaskStatus(done.id);
    const rDone = link(goal.id, 'task', done.id);
    const rOpen = link(goal.id, 'task', open.id);
    return { goal, done, open, rDone, rOpen };
  };

  it('changing a weight immediately changes progress and appends a relationship_updated event', () => {
    const { goal, rDone } = setup();
    expect(intelFor(goal.id).overallProgressPercent).toBe(50);

    expect(S().updateGoalRelationship(goal.id, rDone, { weight: 3 })).toEqual({ ok: true });
    const rel = liveGoal(goal.id).relationships!.find((r) => r.id === rDone)!;
    expect(rel.weight).toBe(3);
    expect(rel.updatedAt > rel.createdAt).toBe(true);
    expect(historyOf(goal.id)[0]).toMatchObject({ type: 'relationship_updated', entityId: rel.entityId });
    expect(historyOf(goal.id)[0].summaryEn).toContain('weight 3×');
    expect(intelFor(goal.id).overallProgressPercent).toBe(75); // (3×100 + 1×0) / 4
  });

  it('rejects invalid weights/modes and unknown ids without mutation or events', () => {
    const { goal, rDone } = setup();
    const before = liveGoal(goal.id);
    const eventsBefore = historyOf(goal.id).length;

    expect(S().updateGoalRelationship(goal.id, rDone, { weight: 0 })).toEqual({ ok: false, error: 'invalid_weight' });
    expect(S().updateGoalRelationship(goal.id, rDone, { weight: 99 })).toEqual({ ok: false, error: 'invalid_weight' });
    expect(S().updateGoalRelationship(goal.id, rDone, { weight: Number.NaN })).toEqual({
      ok: false,
      error: 'invalid_weight'
    });
    expect(S().updateGoalRelationship(goal.id, rDone, { contributionMode: 'loud' as never })).toEqual({
      ok: false,
      error: 'invalid_mode'
    });
    expect(S().updateGoalRelationship(goal.id, relationshipIdFor(goal.id, 'task', 'nope'), { weight: 2 })).toEqual({
      ok: false,
      error: 'not_found'
    });
    expect(S().updateGoalRelationship('g-missing', rDone, { weight: 2 })).toEqual({
      ok: false,
      error: 'goal_not_found'
    });

    expect(liveGoal(goal.id)).toBe(before);
    expect(historyOf(goal.id)).toHaveLength(eventsBefore);
  });

  it('a no-op update reports ok, keeps updatedAt and records no event', () => {
    const { goal, rDone } = setup();
    const before = liveGoal(goal.id);
    const relBefore = before.relationships!.find((r) => r.id === rDone)!;
    const eventsBefore = historyOf(goal.id).length;

    expect(S().updateGoalRelationship(goal.id, rDone, { weight: 1, included: true })).toEqual({ ok: true });
    const after = liveGoal(goal.id);
    expect(after.relationships!.find((r) => r.id === rDone)!.updatedAt).toBe(relBefore.updatedAt);
    expect(historyOf(goal.id)).toHaveLength(eventsBefore);
  });

  it('informational and excluded flags remove contribution while keeping the link visible', () => {
    const { goal, rDone, rOpen } = setup();
    S().updateGoalRelationship(goal.id, rDone, { contributionMode: 'informational' });
    let intel = intelFor(goal.id);
    expect(intel.items.find((i) => i.entityId === rDone.split(':').pop())).toMatchObject({
      status: 'informational',
      counted: false
    });
    expect(intel.overallProgressPercent).toBe(0); // only open task remains, at 0%
    expect(intel.hasProgressData).toBe(true);

    S().updateGoalRelationship(goal.id, rOpen, { included: false });
    intel = intelFor(goal.id);
    expect(intel.items.find((i) => i.entityId === rOpen.split(':').pop())).toMatchObject({
      status: 'excluded',
      counted: false
    });
    expect(intel.hasProgressData).toBe(false);
    expect(intel.overallProgressPercent).toBe(0);
    expect(liveGoal(goal.id).relationships).toHaveLength(2);
  });

  it('scope and prior-progress policy flow through to the engine and can be cleared', () => {
    const { goal, rDone } = setup();
    const relId = rDone;
    expect(intelFor(goal.id).overallProgressPercent).toBe(50);

    // A window that starts tomorrow excludes today's completion → done task counts 0.
    S().updateGoalRelationship(goal.id, relId, { scope: { startDate: addDaysToKey(localDateKey(), 1) } });
    let intel = intelFor(goal.id);
    expect(intel.items.find((i) => i.relationshipId === relId)!.progressPercent).toBe(0);
    expect(intel.overallProgressPercent).toBe(0);

    // Clearing the scope restores the completion.
    S().updateGoalRelationship(goal.id, relId, { scope: undefined });
    intel = intelFor(goal.id);
    expect(intel.items.find((i) => i.relationshipId === relId)!.scope).toBeUndefined();
    expect(intel.overallProgressPercent).toBe(50);

    // includePriorProgress=false with a link created today still counts today's work.
    S().updateGoalRelationship(goal.id, relId, { includePriorProgress: false });
    intel = intelFor(goal.id);
    expect(intel.items.find((i) => i.relationshipId === relId)!.includePriorProgress).toBe(false);
    expect(intel.items.find((i) => i.relationshipId === relId)!.progressPercent).toBe(100);
    expect(intel.overallProgressPercent).toBe(50);

    // A scope note only is preserved on the row and does not change contribution.
    S().updateGoalRelationship(goal.id, relId, { scope: { note: '  focus sprint  ' } });
    expect(liveGoal(goal.id).relationships!.find((r) => r.id === relId)!.scope).toEqual({ note: 'focus sprint' });
    expect(intelFor(goal.id).overallProgressPercent).toBe(50);
  });

  it('removeGoalRelationship removes only the link, logs relationship_removed, and reports unknown ids', () => {
    const { goal, rDone, done, open } = setup();
    expect(S().removeGoalRelationship(goal.id, rDone)).toEqual({ ok: true });
    expect(liveGoal(goal.id).relationships!.map((r) => r.entityId)).toEqual([open.id]);
    expect(liveGoal(goal.id).linkedTaskIds).toEqual([open.id]);
    expect(historyOf(goal.id)[0]).toMatchObject({ type: 'relationship_removed', entityId: done.id });
    expect(liveTask(done.id)).toBeDefined();

    expect(S().removeGoalRelationship(goal.id, rDone)).toEqual({ ok: false, error: 'not_found' });
    expect(S().removeGoalRelationship('g-missing', 'rel:x')).toEqual({ ok: false, error: 'goal_not_found' });
  });
});

describe('live source lifecycle — task', () => {
  const setup = () => {
    const goal = freshGoal({ title: 'Deliver feature' });
    const task = makeTask('Implementation');
    const relId = link(goal.id, 'task', task.id);
    return { goal, task, relId };
  };

  it('complete → 100, reopen → 0, with matching events and no stale cache', () => {
    const { goal, task, relId } = setup();
    let intel = intelFor(goal.id);
    expect(intel.items.find((i) => i.relationshipId === relId)!.progressPercent).toBe(0);
    expect(intel.overallProgressPercent).toBe(0);
    expect(intel.hasProgressData).toBe(true);

    S().toggleTaskStatus(task.id);
    intel = intelFor(goal.id);
    expect(intel.items.find((i) => i.relationshipId === relId)!.progressPercent).toBe(100);
    expect(intel.overallProgressPercent).toBe(100);
    expect(historyOf(goal.id)[0]).toMatchObject({ type: 'source_completed', entityType: 'task', entityId: task.id });
    expect(historyOf(goal.id)[0].summaryEn).toBe('Task completed: Implementation');

    S().toggleTaskStatus(task.id);
    intel = intelFor(goal.id);
    expect(intel.items.find((i) => i.relationshipId === relId)!.progressPercent).toBe(0);
    expect(intel.overallProgressPercent).toBe(0);
    expect(historyOf(goal.id)[0]).toMatchObject({ type: 'source_reopened', entityId: task.id });
    expect(historyTypes(goal.id)).toEqual(
      expect.arrayContaining(['relationship_added', 'source_completed', 'source_reopened'])
    );
  });

  it('archiving, cancelling and deleting a task keep progress honest', () => {
    const { goal, task, relId } = setup();
    S().toggleTaskStatus(task.id);
    expect(intelFor(goal.id).overallProgressPercent).toBe(100);

    S().updateTask(task.id, { status: 'archived' });
    let intel = intelFor(goal.id);
    expect(intel.items.find((i) => i.relationshipId === relId)).toMatchObject({ status: 'archived', archived: true, counted: false });
    expect(intel.hasProgressData).toBe(false);

    S().updateTask(task.id, { status: 'cancelled' });
    intel = intelFor(goal.id);
    expect(intel.items.find((i) => i.relationshipId === relId)).toMatchObject({
      status: 'excluded',
      counted: false,
      progressPercent: null
    });
    expect(intel.hasProgressData).toBe(false);

    S().updateTask(task.id, { status: 'todo', completedAt: undefined }); // open again, counted at 0
    intel = intelFor(goal.id);
    expect(intel.items.find((i) => i.relationshipId === relId)).toMatchObject({ status: 'counted', progressPercent: 0 });
    expect(intel.hasProgressData).toBe(true);

    S().toggleTaskStatus(task.id); // completed again
    S().deleteTask(task.id);
    intel = intelFor(goal.id);
    expect(intel.items).toEqual([]);
    expect(intel.hasProgressData).toBe(false);
    expect(liveGoal(goal.id).relationships).toEqual([]);
    expect(liveGoal(goal.id).linkedTaskIds).toEqual([]);
    expect(historyOf(goal.id)[0]).toMatchObject({
      type: 'source_removed',
      entityType: 'task',
      entityId: task.id,
      entityTitle: 'Implementation'
    });
  });
});

describe('live source lifecycle — habit', () => {
  const setup = () => {
    const goal = freshGoal({ title: 'Build consistency' });
    const habit = makeHabit('Morning walk');
    const relId = link(goal.id, 'habit', habit.id);
    return { goal, habit, relId };
  };

  it('a single today occurrence moves consistency 0 → 100 → 0 with events', () => {
    const { goal, habit, relId } = setup();
    let intel = intelFor(goal.id);
    expect(intel.items.find((i) => i.relationshipId === relId)!.channel).toBe('consistency');
    expect(intel.items.find((i) => i.relationshipId === relId)!.progressPercent).toBe(0);
    expect(intel.overallProgressPercent).toBe(0);
    expect(intel.hasProgressData).toBe(true);

    S().toggleHabitToday(habit.id);
    intel = intelFor(goal.id);
    expect(intel.items.find((i) => i.relationshipId === relId)!.progressPercent).toBe(100);
    expect(intel.channels.consistency!.percent).toBe(100);
    expect(intel.overallProgressPercent).toBe(100);
    expect(historyOf(goal.id)[0]).toMatchObject({ type: 'source_completed', entityType: 'habit', entityId: habit.id });

    S().toggleHabitToday(habit.id);
    intel = intelFor(goal.id);
    expect(intel.items.find((i) => i.relationshipId === relId)!.progressPercent).toBe(0);
    expect(intel.overallProgressPercent).toBe(0);
    expect(historyOf(goal.id)[0]).toMatchObject({ type: 'source_reopened', entityId: habit.id });
  });

  it('paused and archived habits stop contributing without deleting their link', () => {
    const { goal, habit, relId } = setup();
    S().toggleHabitToday(habit.id);
    expect(intelFor(goal.id).overallProgressPercent).toBe(100);

    S().updateHabit(habit.id, { status: 'paused' });
    let intel = intelFor(goal.id);
    expect(intel.items.find((i) => i.relationshipId === relId)).toMatchObject({ status: 'excluded', counted: false });
    expect(intel.hasProgressData).toBe(false);

    S().updateHabit(habit.id, { status: 'active' });
    intel = intelFor(goal.id);
    expect(intel.overallProgressPercent).toBe(100);

    S().updateHabit(habit.id, { isArchived: true });
    intel = intelFor(goal.id);
    expect(intel.items.find((i) => i.relationshipId === relId)).toMatchObject({ status: 'archived', archived: true });
    expect(intel.hasProgressData).toBe(false);

    S().updateHabit(habit.id, { isArchived: false });
    expect(intelFor(goal.id).overallProgressPercent).toBe(100);
    expect(liveGoal(goal.id).relationships).toHaveLength(1);
  });

  it('deleting a habit prunes its links and undo restores habit, link and progress', () => {
    const { goal, habit } = setup();
    S().toggleHabitToday(habit.id);
    const snapshot = { habit: liveHabit(habit.id), goals: S().goals };

    S().deleteHabit(habit.id);
    expect(S().habits).toHaveLength(0);
    expect(liveGoal(goal.id).relationships).toEqual([]);
    expect(liveGoal(goal.id).linkedHabitIds).toEqual([]);
    expect(intelFor(goal.id).items).toEqual([]);
    expect(intelFor(goal.id).hasProgressData).toBe(false);
    expect(historyOf(goal.id)[0]).toMatchObject({
      type: 'source_removed',
      entityType: 'habit',
      entityId: habit.id,
      entityTitle: 'Morning walk'
    });

    const restored = S().undoDeleteHabit(snapshot);
    expect(restored).toBe(1);
    expect(S().habits.map((h) => h.id)).toContain(habit.id);
    const rels = liveGoal(goal.id).relationships!;
    expect(rels).toHaveLength(1);
    expect(rels[0]).toMatchObject({ entityType: 'habit', entityId: habit.id });
    expect(liveGoal(goal.id).linkedHabitIds).toEqual([habit.id]);
    // The habit comes back with its completion intact, so progress is restored too.
    expect(intelFor(goal.id).overallProgressPercent).toBe(100);
    expect(intelFor(goal.id).hasProgressData).toBe(true);
  });
});

describe('live source lifecycle — course (canonical lesson completion)', () => {
  it('lesson toggles update the goal, persist canonical completion and mirror the legacy key', () => {
    const goal = freshGoal({ title: 'Learn TypeScript' });
    const course = addCourse('c1', { title: 'TS Deep Dive' });
    const relId = link(goal.id, 'course', course.id);

    // 4 available lessons, none completed yet → a real 0%, not missing data.
    let intel = intelFor(goal.id);
    expect(intel.items.find((i) => i.relationshipId === relId)!.progressPercent).toBe(0);
    expect(intel.hasProgressData).toBe(true);
    expect(intel.linkedCoursesCount).toBe(1);

    S().toggleCourseLesson(course.id, 'v1');
    let stored = S().courses.find((c) => c.id === course.id)!;
    expect(stored.completedVideoIds).toEqual(['v1']);
    expect(stored.completedAtByVideoId?.v1).toBeTruthy();
    expect(stored.progressUpdatedAt).toBeTruthy();
    expect(intelFor(goal.id).overallProgressPercent).toBe(25);
    expect(historyOf(goal.id)[0]).toMatchObject({
      type: 'source_completed',
      entityType: 'course',
      entityId: course.id,
      entityTitle: 'TS Deep Dive'
    });
    const mirror = JSON.parse(localStorage.getItem('nuqta.ui.courseProgress')!);
    expect(mirror[course.id]).toEqual(['v1']);

    S().toggleCourseLesson(course.id, 'v2');
    expect(intelFor(goal.id).overallProgressPercent).toBe(50);

    // Undo the first lesson: progress decreases and the mirror forgets it.
    S().toggleCourseLesson(course.id, 'v1');
    stored = S().courses.find((c) => c.id === course.id)!;
    expect(stored.completedVideoIds).toEqual(['v2']);
    expect(stored.completedAtByVideoId?.v1).toBeUndefined();
    expect(intelFor(goal.id).overallProgressPercent).toBe(25);
    expect(historyOf(goal.id)[0]).toMatchObject({ type: 'source_reopened', entityId: course.id });
    expect(JSON.parse(localStorage.getItem('nuqta.ui.courseProgress')!)[course.id]).toEqual(['v2']);

    // Explicit no-op toggle adds no event and keeps canonical state.
    const eventsBefore = historyOf(goal.id).length;
    S().toggleCourseLesson(course.id, 'v2', true);
    expect(historyOf(goal.id)).toHaveLength(eventsBefore);
    expect(intelFor(goal.id).overallProgressPercent).toBe(25);
  });

  it('refreshing course metadata preserves completion; removing the course prunes the link and mirror', () => {
    const goal = freshGoal({ title: 'Finish course' });
    const course = addCourse('c1');
    link(goal.id, 'course', course.id);
    S().toggleCourseLesson(course.id, 'v1');
    S().toggleCourseLesson(course.id, 'v2');
    expect(intelFor(goal.id).overallProgressPercent).toBe(50);

    // Simulates a YouTube refresh: new snapshot without completion fields.
    const refreshed = coursePayload('c1', { title: 'Renamed Course', videos: videos(4) });
    S().upsertCourse(refreshed);
    const stored = S().courses.find((c) => c.id === 'c1')!;
    expect(stored.title).toBe('Renamed Course');
    expect(stored.completedVideoIds).toEqual(['v1', 'v2']);
    expect(stored.completedAtByVideoId?.v1).toBeTruthy();
    let intel = intelFor(goal.id);
    expect(intel.items[0].title).toBe('Renamed Course');
    expect(intel.overallProgressPercent).toBe(50);

    S().removeCourse('c1');
    expect(S().courses).toHaveLength(0);
    expect(liveGoal(goal.id).relationships).toEqual([]);
    expect(localStorage.getItem('nuqta.ui.courseProgress')).not.toContain('c1');
    expect(historyOf(goal.id)[0]).toMatchObject({
      type: 'source_removed',
      entityType: 'course',
      entityId: 'c1',
      entityTitle: 'Renamed Course'
    });
    intel = intelFor(goal.id);
    expect(intel.items).toEqual([]);
    expect(intel.hasProgressData).toBe(false);
  });

  it('a course created with linkedGoalId gets a canonical relationship and removal logs the right goal', () => {
    const goal = freshGoal();
    addCourse('c-linked', { linkedGoalId: goal.id });
    const rels = liveGoal(goal.id).relationships!;
    expect(rels).toHaveLength(1);
    expect(rels[0]).toMatchObject({ entityType: 'course', entityId: 'c-linked' });
    expect(historyOf(goal.id)[0]).toMatchObject({ type: 'relationship_added', entityId: 'c-linked' });

    // Changing the legacy primary moves the link and clears the old goal's canonical row.
    const other = freshGoal({ title: 'Other' });
    S().upsertCourse({ ...S().courses.find((c) => c.id === 'c-linked')!, linkedGoalId: other.id });
    expect(liveGoal(goal.id).relationships).toEqual([]);
    expect(liveGoal(other.id).relationships!.map((r) => r.entityId)).toEqual(['c-linked']);
    expect(historyOf(goal.id)[0]).toMatchObject({ type: 'relationship_removed', entityId: 'c-linked' });
  });
});

describe('live source lifecycle — project & phases (no project + task double counting)', () => {
  it('step completion drives project progress, reopens lower it, and events are logged', () => {
    const goal = freshGoal({ title: 'Launch site' });
    const project = S().createProject({ title: 'Website' });
    const relId = link(goal.id, 'project', project.id);

    // No steps and no tasks yet → honest "no data", not 0%.
    let intel = intelFor(goal.id);
    expect(intel.items[0]).toMatchObject({ relationshipId: relId, status: 'nodata', progressPercent: null, counted: false });
    expect(intel.hasProgressData).toBe(false);

    S().addProjectStep(project.id, { title: 'Design' });
    S().addProjectStep(project.id, { title: 'Build' });
    let steps = liveProject(project.id).steps;
    expect(steps).toHaveLength(2);
    intel = intelFor(goal.id);
    expect(intel.items[0]).toMatchObject({ status: 'counted', progressPercent: 0 });
    expect(intel.overallProgressPercent).toBe(0);
    expect(intel.hasProgressData).toBe(true);

    S().setProjectStepStatus(project.id, steps[0].id, 'done');
    intel = intelFor(goal.id);
    expect(intel.overallProgressPercent).toBe(50);
    expect(historyOf(goal.id)[0]).toMatchObject({
      type: 'source_completed',
      entityType: 'project',
      entityId: project.id,
      entityTitle: 'Design · Website'
    });

    S().setProjectStepStatus(project.id, steps[1].id, 'done');
    expect(intelFor(goal.id).overallProgressPercent).toBe(100);

    // Reopening a step decreases progress and records source_reopened.
    S().setProjectStepStatus(project.id, steps[0].id, 'open');
    intel = intelFor(goal.id);
    expect(intel.overallProgressPercent).toBe(50);
    expect(historyOf(goal.id)[0]).toMatchObject({ type: 'source_reopened', entityId: project.id });

    steps = liveProject(project.id).steps;
    expect(steps[0].status).toBe('open');
  });

  it('a linked task inside a linked project is shown but suppressed from the sum', () => {
    const goal = freshGoal({ title: 'No double count' });
    const project = S().createProject({ title: 'Renovation' });
    link(goal.id, 'project', project.id);
    S().addProjectStep(project.id, { title: 'Plan' });
    S().addProjectStep(project.id, { title: 'Build' });
    const steps = liveProject(project.id).steps;
    S().setProjectStepStatus(project.id, steps[0].id, 'done');

    const task = makeTask('Buy paint');
    // createTask ignores projectId in its draft, so attach the task to the project the
    // same way the UI does after creation.
    S().updateTask(task.id, { projectId: project.id });
    link(goal.id, 'task', task.id);
    S().toggleTaskStatus(task.id); // completed

    const intel = intelFor(goal.id);
    expect(intel.items).toHaveLength(2);
    const proj = intel.items.find((i) => i.entityType === 'project')!;
    const taskItem = intel.items.find((i) => i.entityType === 'task')!;
    expect(proj).toMatchObject({ status: 'counted', counted: true, progressPercent: 50 });
    expect(taskItem).toMatchObject({ status: 'overlapped', counted: false, overlap: true, progressPercent: 100 });
    expect(intel.overlapsSuppressed).toBe(1);
    expect(intel.overallProgressPercent).toBe(50); // project alone, not (50 + 100) / 2
  });

  it('a phase linked on its own contributes completion and logs events; deleting the project prunes project and phase links', () => {
    // Project and phase are linked to separate goals so the phase is actually counted
    // here. (When both sit on the same goal the phase is suppressed as already counted
    // inside the project — see the pure engine tests.)
    const projectGoal = freshGoal({ title: 'Project goal' });
    const phaseGoal = freshGoal({ title: 'Phase goal' });
    const project = S().createProject({ title: 'Album' });
    const projectRel = link(projectGoal.id, 'project', project.id);
    S().addProjectStep(project.id, { title: 'Write' });
    S().addProjectStep(project.id, { title: 'Record' });
    S().addProjectPhase(project.id, { title: 'Pre-production' });
    const phase = liveProject(project.id).phases[0];
    const phaseRel = link(phaseGoal.id, 'projectPhase', phase.id);

    let pIntel = intelFor(projectGoal.id);
    let fIntel = intelFor(phaseGoal.id);
    expect(pIntel.linkedProjectsCount).toBe(1);
    expect(pIntel.linkedPhasesCount).toBe(0);
    expect(pIntel.items.map((i) => i.entityType)).toEqual(['project']);
    expect(pIntel.overallProgressPercent).toBe(0);
    expect(fIntel.linkedPhasesCount).toBe(1);
    expect(fIntel.items.map((i) => i.entityType)).toEqual(['projectPhase']);
    expect(fIntel.items[0]).toMatchObject({ relationshipId: phaseRel, title: 'Pre-production · Album' });
    expect(fIntel.overallProgressPercent).toBe(0);

    const projectEventsBefore = historyOf(projectGoal.id).length;
    const phaseEventsBefore = historyOf(phaseGoal.id).length;
    S().toggleProjectPhaseCompletion(project.id, phase.id);

    // Phase goal: the phase is counted at 100%, with its own event.
    fIntel = intelFor(phaseGoal.id);
    expect(fIntel.items.find((i) => i.relationshipId === phaseRel)).toMatchObject({
      progressPercent: 100,
      status: 'counted'
    });
    expect(fIntel.overallProgressPercent).toBe(100);
    expect(historyOf(phaseGoal.id)).toHaveLength(phaseEventsBefore + 1);
    expect(historyOf(phaseGoal.id)[0]).toMatchObject({
      type: 'source_completed',
      entityType: 'projectPhase',
      entityId: phase.id,
      entityTitle: 'Pre-production · Album'
    });

    // Project goal: the phase action is recorded as project activity (event), but project
    // progress still derives from its actual steps, which are both open.
    pIntel = intelFor(projectGoal.id);
    expect(pIntel.items.find((i) => i.relationshipId === projectRel)).toMatchObject({
      progressPercent: 0,
      status: 'counted'
    });
    expect(pIntel.overallProgressPercent).toBe(0);
    expect(historyOf(projectGoal.id)).toHaveLength(projectEventsBefore + 1);
    expect(historyOf(projectGoal.id)[0]).toMatchObject({
      type: 'source_completed',
      entityType: 'project',
      entityId: project.id
    });

    S().toggleProjectPhaseCompletion(project.id, phase.id);
    expect(intelFor(phaseGoal.id).overallProgressPercent).toBe(0);
    expect(historyOf(phaseGoal.id)[0]).toMatchObject({ type: 'source_reopened', entityId: phase.id });
    expect(historyOf(projectGoal.id)[0]).toMatchObject({ type: 'source_reopened', entityId: project.id });

    S().deleteProject(project.id);
    pIntel = intelFor(projectGoal.id);
    fIntel = intelFor(phaseGoal.id);
    expect(liveGoal(projectGoal.id).relationships).toEqual([]);
    expect(liveGoal(phaseGoal.id).relationships).toEqual([]);
    expect(pIntel.items).toEqual([]);
    expect(fIntel.items).toEqual([]);
    expect(pIntel.hasProgressData).toBe(false);
    expect(fIntel.hasProgressData).toBe(false);
    expect(historyOf(projectGoal.id).find((e) => e.type === 'source_removed')).toMatchObject({
      entityType: 'project',
      entityId: project.id,
      entityTitle: 'Album'
    });
    expect(historyOf(phaseGoal.id).find((e) => e.type === 'source_removed')).toMatchObject({
      entityType: 'projectPhase',
      entityId: phase.id,
      entityTitle: 'Pre-production · Album'
    });
  });
});

describe('goal progress modes, manual values and updateGoal events', () => {
  it('switches auto → manual → hybrid with immediate engine changes and truthful events', () => {
    const goal = freshGoal({ title: 'Mode goal' });
    const done = makeTask('Done');
    const open = makeTask('Open');
    S().toggleTaskStatus(done.id);
    link(goal.id, 'task', done.id);
    link(goal.id, 'task', open.id);
    expect(intelFor(goal.id).overallProgressPercent).toBe(50);

    // Mode switch with a manual value materialises manual mode; auto data is preserved.
    S().setGoalProgressMode(goal.id, 'manual', 80);
    let g = liveGoal(goal.id);
    expect(g.progressMode).toBe('manual');
    expect(g.manualProgressPercent).toBe(80);
    expect(historyTypes(goal.id).slice(0, 2)).toEqual(['manual_progress_changed', 'progress_mode_changed']);
    let intel = intelFor(goal.id);
    expect(intel.progressMode).toBe('manual');
    expect(intel.progressSource).toBe('manual');
    expect(intel.overallProgressPercent).toBe(80);
    expect(intel.autoProgressPercent).toBe(50);
    expect(intel.manualWeight).toBe(1);

    // Repeating the exact call does not append events.
    const eventsAfterManual = historyOf(goal.id).length;
    S().setGoalProgressMode(goal.id, 'manual', 80);
    expect(historyOf(goal.id)).toHaveLength(eventsAfterManual);

    // Hybrid blends the manual value with the untouched automatic value.
    S().setGoalProgressMode(goal.id, 'hybrid', 80, 0.25);
    g = liveGoal(goal.id);
    expect(g.progressMode).toBe('hybrid');
    expect(g.manualWeight).toBe(0.25);
    intel = intelFor(goal.id);
    expect(intel.progressMode).toBe('hybrid');
    expect(intel.progressSource).toBe('hybrid');
    expect(intel.manualWeight).toBe(0.25);
    expect(intel.autoProgressPercent).toBe(50);
    expect(intel.overallProgressPercent).toBe(58); // round(0.25×80 + 0.75×50 = 57.5) → 58
    expect(historyTypes(goal.id)[0]).toBe('manual_weight_changed');
    expect(historyTypes(goal.id)).toContain('progress_mode_changed');

    // Back to auto: manual value is retained but ignored by progress.
    S().setGoalProgressMode(goal.id, 'auto');
    g = liveGoal(goal.id);
    expect(g.progressMode).toBe('auto');
    expect(g.manualProgressPercent).toBe(80);
    expect(g.manualWeight).toBe(0.25);
    intel = intelFor(goal.id);
    expect(intel.overallProgressPercent).toBe(50);
    expect(intel.progressSource).toBe('linked_work');
    expect(historyOf(goal.id)[0]).toMatchObject({ type: 'progress_mode_changed' });
  });

  it('setGoalManualProgress clamps, ignores repeats, clears to unset and logs events only on change', () => {
    const goal = freshGoal({ title: 'Manual goal' });
    const task = makeTask('Work');
    link(goal.id, 'task', task.id);
    S().setGoalProgressMode(goal.id, 'manual');

    S().setGoalManualProgress(goal.id, 150);
    expect(liveGoal(goal.id).manualProgressPercent).toBe(100);
    expect(historyOf(goal.id)[0]).toMatchObject({ type: 'manual_progress_changed' });
    expect(historyOf(goal.id)[0].summaryEn).toContain('100%');
    expect(intelFor(goal.id).overallProgressPercent).toBe(100);

    let count = historyOf(goal.id).length;
    S().setGoalManualProgress(goal.id, 100); // same value → no event
    expect(historyOf(goal.id)).toHaveLength(count);
    S().setGoalManualProgress(goal.id, Number.NaN); // invalid → ignored
    expect(liveGoal(goal.id).manualProgressPercent).toBe(100);
    expect(historyOf(goal.id)).toHaveLength(count);

    S().setGoalManualProgress(goal.id, -20);
    expect(liveGoal(goal.id).manualProgressPercent).toBe(0);
    expect(historyOf(goal.id)[0].summaryEn).toContain('0%');
    expect(intelFor(goal.id).overallProgressPercent).toBe(0);
    expect(intelFor(goal.id).hasProgressData).toBe(true);

    S().setGoalManualProgress(goal.id, null);
    expect(liveGoal(goal.id).manualProgressPercent).toBeUndefined();
    expect(historyOf(goal.id)[0].summaryEn).toBe('Manual progress cleared');
    const cleared = intelFor(goal.id);
    expect(cleared.hasProgressData).toBe(false);
    expect(cleared.autoProgressPercent).toBe(0); // auto data still readable
    expect(historyOf(goal.id).filter((e) => e.type === 'manual_progress_changed').length).toBe(3);
  });

  it('setGoalManualWeight clamps to 0..1, ignores repeats and logs real changes only', () => {
    const goal = freshGoal({ title: 'Hybrid goal' });
    S().setGoalProgressMode(goal.id, 'hybrid', 80);
    const before = historyOf(goal.id).length;

    // Setting the default 0.5 for the first time materialises it without a change event.
    S().setGoalManualWeight(goal.id, 0.5);
    expect(liveGoal(goal.id).manualWeight).toBe(0.5);
    expect(historyOf(goal.id)).toHaveLength(before);

    S().setGoalManualWeight(goal.id, 0.25);
    expect(liveGoal(goal.id).manualWeight).toBe(0.25);
    const weightEvents = historyOf(goal.id).filter((e) => e.type === 'manual_weight_changed');
    expect(weightEvents).toHaveLength(1);
    expect(weightEvents[0].summaryEn).toBe('Manual share set to 25% for hybrid progress');

    // Repeat → no event; out-of-range clamps.
    S().setGoalManualWeight(goal.id, 0.25);
    expect(historyOf(goal.id).filter((e) => e.type === 'manual_weight_changed')).toHaveLength(1);
    S().setGoalManualWeight(goal.id, 5);
    expect(liveGoal(goal.id).manualWeight).toBe(1);
    expect(historyOf(goal.id)[0].summaryEn).toBe('Manual share set to 100% for hybrid progress');
    S().setGoalManualWeight(goal.id, -2);
    expect(liveGoal(goal.id).manualWeight).toBe(0);
    expect(historyOf(goal.id)[0].summaryEn).toBe('Manual share set to 0% for hybrid progress');
    S().setGoalManualWeight(goal.id, Number.NaN);
    expect(liveGoal(goal.id).manualWeight).toBe(0);
  });

  it('updateGoal logs completion, reopening, mode and manual changes only when values really change', () => {
    const goal = freshGoal({ title: 'Lifecycle goal' });

    S().updateGoal(goal.id, { status: 'completed' });
    expect(historyTypes(goal.id)).toEqual(['goal_completed']);
    expect(historyOf(goal.id)[0].summaryEn).toBe('Goal marked completed: Lifecycle goal');

    // Unrelated edits never fabricate completion events.
    S().updateGoal(goal.id, { title: 'Lifecycle goal v2' });
    expect(historyTypes(goal.id)).toEqual(['goal_completed']);

    S().updateGoal(goal.id, { status: 'active' });
    expect(historyTypes(goal.id).slice(0, 2)).toEqual(['goal_reopened', 'goal_completed']);

    S().updateGoal(goal.id, { progressMode: 'manual', manualProgressPercent: 55, manualWeight: 0.3 });
    expect(historyTypes(goal.id).slice(0, 3)).toEqual([
      'manual_weight_changed',
      'manual_progress_changed',
      'progress_mode_changed'
    ]);
    expect(liveGoal(goal.id)).toMatchObject({
      progressMode: 'manual',
      manualProgressPercent: 55,
      manualWeight: 0.3
    });

    // Same manual values again → nothing new logged.
    const count = historyOf(goal.id).length;
    S().updateGoal(goal.id, { manualProgressPercent: 55, manualWeight: 0.3 });
    expect(historyOf(goal.id)).toHaveLength(count);

    S().updateGoal(goal.id, { manualProgressPercent: undefined });
    expect(historyOf(goal.id)[0].summaryEn).toBe('Manual progress cleared');
    expect(liveGoal(goal.id).manualProgressPercent).toBeUndefined();
  });

  it('caps progress history at 100 events, newest first', () => {
    const goal = freshGoal({ title: 'Chatty goal' });
    for (let i = 0; i < 105; i += 1) S().setGoalManualProgress(goal.id, i % 101);
    const hist = historyOf(goal.id);
    expect(hist).toHaveLength(100);
    expect(hist[0].summaryEn).toBe('Manual progress set to 3%');
    // 105 changes happened; the 5 oldest (values 0–4) fell off the cap, so the 100th kept is 5%.
    expect(hist[99].summaryEn).toBe('Manual progress set to 5%');
    const ids = new Set(hist.map((e) => e.id));
    expect(ids.size).toBe(100);
  });
});

describe('createGoal, archive/restore, reload and legacy migration', () => {
  it('createGoal starts honest and empty; manual draft sets manual mode and legacy ids seed canonical links', () => {
    const empty = freshGoal({ title: 'Empty' });
    expect(empty.keyResults).toEqual([]);
    expect(empty.milestones).toEqual([]);
    expect(empty.relationships).toEqual([]);
    expect(empty.linkedTaskIds).toEqual([]);
    expect(empty.progressMode).toBe('auto');
    expect(empty.progressHistory).toEqual([]);
    const intel = intelFor(empty.id);
    expect(intel.hasProgressData).toBe(false);
    expect(intel.autoProgressPercent).toBeNull();

    const manual = freshGoal({ title: 'Manual', manualProgressPercent: 30 });
    expect(manual.progressMode).toBe('manual');
    expect(manual.manualProgressPercent).toBe(30);
    expect(intelFor(manual.id).overallProgressPercent).toBe(30);

    const task = makeTask('Seed task');
    S().toggleTaskStatus(task.id);
    const legacy = freshGoal({ title: 'Legacy draft', linkedTaskIds: [task.id], linkedHabitIds: [] });
    expect(legacy.relationships).toHaveLength(1);
    expect(legacy.relationships![0]).toMatchObject({ entityType: 'task', entityId: task.id });
    expect(legacy.linkedTaskIds).toEqual([task.id]);
    expect(intelFor(legacy.id).overallProgressPercent).toBe(100);
    expect(liveTask(task.id).linkedGoalId).toBe(legacy.id);
  });

  it('archiveGoal and restoreGoal preserve canonical relationships and progress', () => {
    const goal = freshGoal({ title: 'Archivable' });
    const task = makeTask('Keep me');
    link(goal.id, 'task', task.id);
    S().toggleTaskStatus(task.id);
    const before = intelFor(goal.id).overallProgressPercent;
    expect(before).toBe(100);

    S().archiveGoal(goal.id);
    expect(liveGoal(goal.id).status).toBe('archived');
    expect(liveGoal(goal.id).archivedAt).toBeTruthy();
    expect(liveGoal(goal.id).relationships).toHaveLength(1);
    expect(intelFor(goal.id).overallProgressPercent).toBe(100);

    S().restoreGoal(goal.id);
    expect(liveGoal(goal.id).status).toBe('active');
    expect(liveGoal(goal.id).archivedAt).toBeUndefined();
    expect(liveGoal(goal.id).relationships).toHaveLength(1);
    expect(intelFor(goal.id).overallProgressPercent).toBe(100);
  });

  it('relationships, configuration and history survive re-initialising the store from localStorage', () => {
    const goal = freshGoal({ title: 'Persistent goal' });
    const task = makeTask('Persistent task');
    const relId = link(goal.id, 'task', task.id, { weight: 2 });
    S().toggleTaskStatus(task.id);
    const relId2 = link(goal.id, 'task', makeTask('Second task').id, { weight: 1 });
    S().updateGoalRelationship(goal.id, relId, { weight: 2.5, includePriorProgress: false, scope: { note: 'q4' } });
    S().setGoalProgressMode(goal.id, 'hybrid', 40, 0.4);

    const expectedHistory = historyTypes(goal.id);
    const expectedOverall = intelFor(goal.id).overallProgressPercent;
    expect(liveGoal(goal.id).relationships!.find((r) => r.id === relId)).toMatchObject({
      weight: 2.5,
      includePriorProgress: false,
      scope: { note: 'q4' }
    });
    expect(liveGoal(goal.id).relationships!.find((r) => r.id === relId2)).toBeDefined();

    // Simulate an app reload: state arrays are replaced from storage.
    S().initializeStore();

    const reloaded = liveGoal(goal.id);
    expect(reloaded.relationships).toHaveLength(2);
    expect(reloaded.relationships!.find((r) => r.id === relId)).toMatchObject({
      weight: 2.5,
      includePriorProgress: false,
      scope: { note: 'q4' },
      entityId: task.id
    });
    expect(reloaded.linkedTaskIds).toEqual([task.id, relId2.split(':')[3]]);
    expect(reloaded.progressMode).toBe('hybrid');
    expect(reloaded.manualProgressPercent).toBe(40);
    expect(reloaded.manualWeight).toBe(0.4);
    expect(historyTypes(goal.id)).toEqual(expectedHistory);
    expect(intelFor(goal.id).overallProgressPercent).toBe(expectedOverall);
    expect(intelFor(goal.id).manualWeight).toBe(0.4);
    // Re-running init must not duplicate rows or events (migration idempotence).
    S().initializeStore();
    expect(liveGoal(goal.id).relationships).toHaveLength(2);
    expect(historyTypes(goal.id)).toEqual(expectedHistory);
  });

  it('initializeStore migrates legacy goal arrays and reverse source links into canonical relationships once', () => {
    localStorage.clear();
    const rawTask = {
      id: 't-listed',
      title: 'Listed task',
      priority: 3,
      status: 'todo',
      isTopThree: false,
      tags: [],
      subtasks: [],
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z'
    };
    const rawTaskOwned = { ...rawTask, id: 't-owned', title: 'Owned task', linkedGoalId: 'g-legacy' };
    const rawTaskOther = { ...rawTask, id: 't-other', title: 'Other goal task', linkedGoalId: 'g-other' };
    const rawHabit = {
      id: 'h-owned',
      name: 'Read daily',
      anchor: 'After coffee',
      timeOfDay: 'morning',
      frequency: 'daily',
      category: 'reading',
      targetPerDay: 1,
      currentStreak: 0,
      longestStreak: 0,
      freezesRemaining: 2,
      freezesUsedDates: [],
      completedDates: [],
      linkedGoalId: 'g-legacy',
      createdAt: '2026-10-01T00:00:00.000Z',
      readingData: {
        annualTargetBooks: 12,
        totalPagesRead: 0,
        totalReadingMinutes: 0,
        books: [
          { id: 'b-owned', title: 'Owned book', author: 'A', totalPages: 100, currentPage: 0, status: 'reading', linkedGoalId: 'g-legacy' },
          { id: 'b-plain', title: 'Plain book', author: 'B', totalPages: 100, currentPage: 0, status: 'reading' },
          { id: 'b-other', title: 'Other book', author: 'C', totalPages: 100, currentPage: 0, status: 'reading', linkedGoalId: 'g-other' }
        ],
        sessions: []
      },
      drawingData: {
        totalDrawingMinutes: 0,
        totalSketches: 0,
        favoriteMedium: 'sketch',
        projects: [
          {
            id: 'a-owned',
            title: 'Owned art',
            stage: 'sketching',
            medium: 'sketch',
            startedDate: '2026-10-01',
            totalMinutesSpent: 0,
            sessionsCount: 0,
            linkedGoalId: 'g-legacy'
          }
        ],
        pieces: []
      }
    };
    const rawProject = {
      id: 'p-owned',
      title: 'Owned project',
      status: 'active',
      goalIds: ['g-legacy'],
      phases: [],
      steps: [],
      notes: [],
      resources: [],
      activity: [],
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z'
    };
    const rawCourse = {
      id: 'c-owned',
      playlistId: 'PL-owned',
      title: 'Owned course',
      channelTitle: 'Channel',
      videos: [{ videoId: 'v1', title: 'L1', position: 0 }],
      itemCount: 1,
      canonicalUrl: 'https://www.youtube.com/playlist?list=PL-owned',
      fetchedAt: '2026-10-01T00:00:00.000Z',
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
      linkedGoalId: 'g-legacy',
      completedVideoIds: ['v1']
    };
    const legacyGoal = {
      id: 'g-legacy',
      title: 'Legacy goal',
      category: 'personal',
      timeframe: 'quarterly',
      status: 'active',
      keyResults: [],
      linkedTaskIds: ['t-listed', 't-other', 't-owned'],
      linkedHabitIds: [],
      linkedBookIds: ['b-plain'],
      linkedArtProjectIds: [],
      createdAt: '2026-10-01T00:00:00.000Z'
    };
    const otherGoal = { ...legacyGoal, id: 'g-other', title: 'Other goal', linkedTaskIds: [], linkedBookIds: [] };

    localStorage.setItem('nuqta_tasks_v1', JSON.stringify([rawTask, rawTaskOwned, rawTaskOther]));
    localStorage.setItem('nuqta_habits_v1', JSON.stringify([rawHabit]));
    localStorage.setItem('nuqta_projects_v1', JSON.stringify([rawProject]));
    localStorage.setItem('nuqta_courses_v1', JSON.stringify([rawCourse]));
    localStorage.setItem('nuqta_goals_v1', JSON.stringify([legacyGoal, otherGoal]));

    S().initializeStore();

    const migrated = liveGoal('g-legacy');
    expect(migrated.relationships).toBeDefined();
    expect(migrated.relationships!.map((r) => `${r.entityType}:${r.entityId}`)).toEqual([
      'task:t-listed',
      'task:t-owned',
      'book:b-plain',
      'habit:h-owned',
      'book:b-owned',
      'artProject:a-owned',
      'project:p-owned',
      'course:c-owned'
    ]);
    // Stale task entries owned by a different goal did not leak in.
    expect(migrated.relationships!.some((r) => r.entityId === 't-other')).toBe(false);
    expect(migrated.linkedTaskIds).toEqual(['t-listed', 't-owned']);
    expect(migrated.linkedHabitIds).toEqual(['h-owned']);
    expect(migrated.linkedBookIds).toEqual(['b-plain', 'b-owned']);
    expect(migrated.linkedArtProjectIds).toEqual(['a-owned']);
    // The other goal keeps its own reverse-linked records.
    expect(liveGoal('g-other').relationships!.map((r) => `${r.entityType}:${r.entityId}`)).toEqual([
      'task:t-other',
      'book:b-other'
    ]);

    // Reverse links were kept intact in canonical form.
    expect(liveTask('t-owned').linkedGoalId).toBe('g-legacy');
    expect(liveTask('t-other').linkedGoalId).toBe('g-other');
    expect(liveProject('p-owned').goalIds).toEqual(['g-legacy']);
    expect(S().courses.find((c) => c.id === 'c-owned')!.linkedGoalId).toBe('g-legacy');
    const migratedHabit = liveHabit('h-owned');
    expect(migratedHabit.readingData!.books.find((b) => b.id === 'b-owned')!.linkedGoalId).toBe('g-legacy');
    expect((migratedHabit.drawingData!.projects ?? []).find((p) => p.id === 'a-owned')!.linkedGoalId).toBe('g-legacy');

    // The migrated goal now evaluates real source progress (course 100%, task 0% ...).
    const intel = intelFor('g-legacy');
    expect(intel.items).toHaveLength(8);
    expect(intel.linkedCoursesCount).toBe(1);
    expect(intel.items.find((i) => i.entityType === 'course')!.progressPercent).toBe(100);
    expect(intel.hasProgressData).toBe(true);

    // The migrated goals are written back, and running init again changes nothing.
    const persisted = JSON.parse(localStorage.getItem('nuqta_goals_v1')!);
    expect(persisted[0].relationships).toHaveLength(8);
    S().initializeStore();
    expect(liveGoal('g-legacy').relationships).toEqual(migrated.relationships);
  });

  it('deleteGoal clears dangling source projections but leaves the sources alive', () => {
    const goal = freshGoal({ title: 'Doomed goal' });
    const task = makeTask('Survives');
    const course = addCourse('c1');
    link(goal.id, 'task', task.id);
    link(goal.id, 'course', course.id);
    expect(liveTask(task.id).linkedGoalId).toBe(goal.id);
    expect(S().courses.find((c) => c.id === 'c1')!.linkedGoalId).toBe(goal.id);

    S().deleteGoal(goal.id);
    expect(S().goals.find((g) => g.id === goal.id)).toBeUndefined();
    expect(liveTask(task.id)).toBeDefined();
    expect(liveTask(task.id).linkedGoalId).toBeUndefined();
    expect(S().courses.find((c) => c.id === 'c1')!.linkedGoalId).toBeUndefined();
  });
});
