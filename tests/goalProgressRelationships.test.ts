/**
 * Automatic progress engine driven by canonical goal relationships.
 *
 * Deterministic tests for every source adapter (task, habit, course, project,
 * project phase, book, art project), weights and overlap suppression, the three
 * channels, manual / hybrid / auto modes, honest empty states, and decrease on undo.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { evaluateGoalProgress } from '../src/lib/goalProgressEngine';
import { relationshipIdFor } from '../src/lib/goalRelationships';
import { localDateKey, addDaysToKey } from '../src/lib/dateKey';
import type {
  ArtProject,
  BookItem,
  CourseVideo,
  Goal,
  GoalEntityType,
  GoalRelationship,
  Habit,
  Project,
  ProjectPhase,
  ProjectStep,
  Task,
  YoutubeCourse
} from '../src/types';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-11T10:00:00Z'));
});
afterEach(() => vi.useRealTimers());

const today = () => localDateKey();
const add = (days: number) => addDaysToKey(localDateKey(), days);
/** Local noon of a date key as an ISO instant, so its local date is unambiguous. */
const localIso = (dateKey: string) => new Date(`${dateKey}T12:00:00`).toISOString();
const LONG_AGO = localIso('2026-10-01');
const STAMP = new Date('2026-10-01T10:00:00Z').toISOString();

const rel = (entityType: GoalEntityType, entityId: string, over: Partial<GoalRelationship> = {}): GoalRelationship => ({
  id: relationshipIdFor('g1', entityType, entityId),
  goalId: 'g1',
  entityType,
  entityId,
  weight: 1,
  contributionMode: 'weighted',
  included: true,
  includePriorProgress: true,
  createdAt: LONG_AGO,
  updatedAt: LONG_AGO,
  ...over
});

const goal = (relationships: GoalRelationship[] | undefined, over: Partial<Goal> = {}): Goal => ({
  id: 'g1',
  title: 'Goal',
  category: 'personal',
  timeframe: 'quarterly',
  keyResults: [],
  status: 'active',
  createdAt: LONG_AGO,
  ...(relationships !== undefined ? { relationships } : {}),
  ...over
});

const task = (over: Partial<Task> & { id: string }): Task =>
  ({
    title: over.id,
    priority: 2,
    status: 'todo',
    isTopThree: false,
    tags: [],
    subtasks: [],
    createdAt: LONG_AGO,
    updatedAt: LONG_AGO,
    ...over
  }) as Task;

const habit = (over: Partial<Habit> = {}): Habit =>
  ({
    id: 'h1',
    name: 'Habit',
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
    createdAt: localIso('2026-01-01'),
    ...over
  }) as Habit;

const videos = (n: number): CourseVideo[] =>
  Array.from({ length: n }, (_, i) => ({ videoId: `v${i + 1}`, title: `Lesson ${i + 1}`, position: i }));

const course = (over: Partial<YoutubeCourse> = {}): YoutubeCourse =>
  ({
    id: 'c1',
    playlistId: 'PL1',
    title: 'Course',
    channelTitle: 'Channel',
    videos: videos(4),
    itemCount: 4,
    canonicalUrl: 'https://www.youtube.com/playlist?list=PL1',
    fetchedAt: STAMP,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...over
  }) as YoutubeCourse;

const step = (id: string, over: Partial<ProjectStep> = {}): ProjectStep => ({
  id,
  title: id,
  status: 'open',
  order: 0,
  taskIds: [],
  createdAt: LONG_AGO,
  updatedAt: LONG_AGO,
  ...over
});

const phase = (id: string, over: Partial<ProjectPhase> = {}): ProjectPhase => ({ id, title: id, order: 0, ...over });

const project = (over: Partial<Project> = {}): Project =>
  ({
    id: 'p1',
    title: 'Project',
    status: 'active',
    goalIds: [],
    phases: [],
    steps: [],
    notes: [],
    resources: [],
    activity: [],
    createdAt: LONG_AGO,
    updatedAt: LONG_AGO,
    ...over
  }) as Project;

const book = (id: string, over: Partial<BookItem> = {}): BookItem =>
  ({
    id,
    title: id,
    author: 'Author',
    totalPages: 200,
    currentPage: 0,
    status: 'reading',
    ...over
  }) as BookItem;

const artProject = (id: string, over: Partial<ArtProject> = {}): ArtProject =>
  ({
    id,
    title: id,
    stage: 'sketching',
    medium: 'sketch',
    startedDate: '2026-10-01',
    totalMinutesSpent: 0,
    sessionsCount: 0,
    ...over
  }) as ArtProject;

const readingHabit = (
  books: BookItem[],
  sessions: Array<{ date: string; bookId?: string; pagesRead?: number }> = [],
  over: Partial<Habit> = {}
): Habit =>
  habit({
    ...over,
    readingData: {
      books,
      sessions: sessions.map((s, i) => ({
        id: `rs-${i}`,
        date: s.date,
        bookId: s.bookId ?? books[0]?.id ?? 'b1',
        bookTitle: 'Book',
        pagesRead: s.pagesRead ?? 10,
        durationMinutes: 20,
        speedPagesPerHour: 30
      })),
      annualTargetBooks: 1,
      totalPagesRead: 0,
      totalReadingMinutes: 0
    }
  });

const drawingHabit = (projects: ArtProject[], over: Partial<Habit> = {}): Habit =>
  habit({
    ...over,
    drawingData: {
      projects,
      pieces: [],
      totalDrawingMinutes: 0,
      totalSketches: 0,
      favoriteMedium: 'sketch'
    }
  });

/** A daily habit completed every day of the 14-day engine window (100%). */
const perfectDailyHabit = (over: Partial<Habit> = {}) =>
  habit({
    completedDates: Array.from({ length: 14 }, (_, i) => add(-i)),
    ...over
  });

// ---------------------------------------------------------------------------

describe('empty goals are honest, not 0%-as-progress', () => {
  it('reports no data, no channels and no fabricated percentage', () => {
    const r = evaluateGoalProgress(goal([]), [], []);
    expect(r.items).toEqual([]);
    expect(r.channels).toEqual({ outcome: null, execution: null, consistency: null });
    expect(r.autoProgressPercent).toBeNull();
    expect(r.hasProgressData).toBe(false);
    expect(r.overallProgressPercent).toBe(0);
    expect(r.progressSource).toBe('none');
    expect(r.progressMode).toBe('auto');
    expect(r.overlapsSuppressed).toBe(0);
    expect(r.executionSummary.totalLinkedActivitiesCount).toBe(0);
    expect(r.linkedTasksCount).toBe(0);
  });

  it('an explicit empty relationships array is authoritative over legacy lists', () => {
    const r = evaluateGoalProgress(
      goal([], { linkedTaskIds: ['t1'] }),
      [task({ id: 't1', status: 'completed', completedAt: localIso(today()) })],
      []
    );
    expect(r.items).toEqual([]);
    expect(r.hasProgressData).toBe(false);
  });

  it('a legacy goal without relationships still works as a migration fallback', () => {
    const r = evaluateGoalProgress(
      goal(undefined, { linkedTaskIds: ['t1'] }),
      [task({ id: 't1', status: 'completed', completedAt: localIso(today()) })],
      []
    );
    expect(r.items).toHaveLength(1);
    expect(r.items[0].status).toBe('counted');
    expect(r.overallProgressPercent).toBe(100);
    expect(r.hasProgressData).toBe(true);
  });

  it('legacy ownership rule: a task owned by another goal is not counted here', () => {
    const r = evaluateGoalProgress(
      goal(undefined, { linkedTaskIds: ['t1'] }),
      [task({ id: 't1', status: 'completed', linkedGoalId: 'g2' })],
      []
    );
    expect(r.items).toEqual([]);
    expect(r.executionSummary.tasksTotal).toBe(0);
  });
});

describe('task adapter', () => {
  it('open task is 0% counted work (not missing data); completed task is 100%', () => {
    const t = task({ id: 't1', priority: 3 });
    const open = evaluateGoalProgress(goal([rel('task', 't1')]), [t], []);
    expect(open.items[0]).toMatchObject({ progressPercent: 0, status: 'counted', counted: true, channel: 'execution' });
    expect(open.channels.execution?.percent).toBe(0);
    expect(open.autoProgressPercent).toBe(0);
    expect(open.hasProgressData).toBe(true);

    const done = evaluateGoalProgress(
      goal([rel('task', 't1')]),
      [task({ id: 't1', status: 'completed', completedAt: localIso(today()) })],
      []
    );
    expect(done.items[0].progressPercent).toBe(100);
    expect(done.overallProgressPercent).toBe(100);
    expect(done.progressSource).toBe('linked_work');
    expect(done.lastActivityDate).toBe(today());
  });

  it('base weight combines priority and size (estimated minutes)', () => {
    const tasks = [
      task({ id: 't1', priority: 1 }),
      task({ id: 't2', priority: 2, estimatedMinutes: 45 }),
      task({ id: 't3', priority: 3, estimatedMinutes: 10 }),
      task({ id: 't4', priority: 4, estimatedMinutes: 120 }),
      task({ id: 't5', priority: 1, estimatedMinutes: 25 }),
      task({ id: 't6', priority: 2, estimatedMinutes: 90 })
    ];
    const r = evaluateGoalProgress(
      goal(tasks.map((t) => rel('task', t.id))),
      tasks,
      []
    );
    const byId = Object.fromEntries(r.items.map((i) => [i.entityId, i]));
    expect(byId.t1.baseWeight).toBe(1.5); // P1 × no size
    expect(byId.t2.baseWeight).toBe(1.25); // P2 × 30–59m
    expect(byId.t3.baseWeight).toBe(0.6); // P3 × <15m
    expect(byId.t4.baseWeight).toBe(1.13); // P4 × ≥120m = 1.125, rounded to 2 decimals
    expect(byId.t5.baseWeight).toBe(1.2); // P1 × <30m
    expect(byId.t6.baseWeight).toBe(1.56); // P2 × 60–119m = 1.5625, rounded to 2 decimals
    expect(byId.t2.effectiveWeight).toBe(1.25);
    expect(byId.t2.baseWeightReasonEn).toContain('Priority P2');
    expect(byId.t2.baseWeightReasonEn).toContain('size');
  });

  it('weighted aggregation P = Σ(wᵢ·pᵢ) / Σwᵢ across base and configured weights', () => {
    const tasks = [
      task({ id: 't1', priority: 1, status: 'completed', completedAt: localIso(today()) }), // base 1.5, 100%
      task({ id: 't2', priority: 4 }) // base 0.75, 0%
    ];
    // P = (1.5×100 + 0.75×0) / 2.25 = 66.67 → 67
    const plain = evaluateGoalProgress(goal([rel('task', 't1'), rel('task', 't2')]), tasks, []);
    expect(plain.channels.execution?.percent).toBe(67);
    expect(plain.overallProgressPercent).toBe(67);
    expect(plain.items[0].channelShare).toBeCloseTo(1.5 / 2.25, 6);
    expect(plain.items[0].weightedPoints).toBe(150);

    // Heavyweight the low-weight open task: effective weights 1.5 and 1.5 → 50
    const balanced = evaluateGoalProgress(
      goal([rel('task', 't1'), rel('task', 't2', { weight: 2 })]),
      tasks,
      []
    );
    expect(balanced.items[1].effectiveWeight).toBe(1.5);
    expect(balanced.overallProgressPercent).toBe(50);

    // Weight the completed task 2× and keep the other at 1×: 300 / 3.75 = 80
    const boosted = evaluateGoalProgress(
      goal([rel('task', 't1', { weight: 2 }), rel('task', 't2')]),
      tasks,
      []
    );
    expect(boosted.overallProgressPercent).toBe(80);
    expect(boosted.items[0].weightedPoints).toBe(300);
    expect(boosted.items[0].channelShare).toBeCloseTo(3 / 3.75, 6);
  });

  it('subtasks never double-count: the parent task is the single unit', () => {
    const withDoneSubtasks = task({
      id: 't1',
      status: 'todo',
      subtasks: [
        { id: 's1', title: 'a', completed: true },
        { id: 's2', title: 'b', completed: true }
      ] as Task['subtasks']
    });
    const open = evaluateGoalProgress(goal([rel('task', 't1')]), [withDoneSubtasks], []);
    expect(open.items).toHaveLength(1);
    expect(open.items[0].progressPercent).toBe(0);
    expect(open.executionSummary.tasksTotal).toBe(1);
    expect(open.executionSummary.tasksCompleted).toBe(0);

    const done = evaluateGoalProgress(
      goal([rel('task', 't1')]),
      [task({ id: 't1', status: 'completed', completedAt: localIso(today()), subtasks: [{ id: 's1', title: 'a', completed: false }] as Task['subtasks'] })],
      []
    );
    expect(done.items).toHaveLength(1);
    expect(done.items[0].progressPercent).toBe(100);
  });

  it('informational links stay visible but contribute nothing', () => {
    const done = task({ id: 't1', status: 'completed', completedAt: localIso(today()) });
    const infoOnly = evaluateGoalProgress(goal([rel('task', 't1', { contributionMode: 'informational' })]), [done], []);
    expect(infoOnly.items[0]).toMatchObject({ status: 'informational', counted: false, progressPercent: 100, channelShare: 0, weightedPoints: 0 });
    expect(infoOnly.channels.execution).toBeNull();
    expect(infoOnly.autoProgressPercent).toBeNull();
    expect(infoOnly.hasProgressData).toBe(false);

    const mixed = evaluateGoalProgress(
      goal([
        rel('task', 't1', { contributionMode: 'informational' }),
        rel('task', 't2')
      ]),
      [done, task({ id: 't2', status: 'completed', completedAt: localIso(today()) })],
      []
    );
    expect(mixed.items.map((i) => i.status)).toEqual(['informational', 'counted']);
    expect(mixed.channels.execution?.percent).toBe(100);
    expect(mixed.channels.execution?.itemIds).toEqual([relationshipIdFor('g1', 'task', 't2')]);
  });

  it('excluded links, cancelled/skipped tasks are suspended without depressing progress', () => {
    const done = task({ id: 't1', status: 'completed', completedAt: localIso(today()) });
    const excluded = evaluateGoalProgress(goal([rel('task', 't1', { included: false })]), [done], []);
    expect(excluded.items[0]).toMatchObject({ status: 'excluded', counted: false, progressPercent: 100 });
    expect(excluded.hasProgressData).toBe(false);

    const cancelled = task({ id: 't2', status: 'cancelled' });
    const skipped = task({ id: 't3', status: 'skipped' });
    const r = evaluateGoalProgress(
      goal([rel('task', 't1'), rel('task', 't2'), rel('task', 't3')]),
      [done, cancelled, skipped],
      []
    );
    expect(r.items.find((i) => i.entityId === 't2')).toMatchObject({ status: 'excluded', counted: false, progressPercent: null });
    expect(r.items.find((i) => i.entityId === 't3')).toMatchObject({ status: 'excluded', counted: false, progressPercent: null });
    expect(r.channels.execution?.percent).toBe(100);
    expect(r.channels.execution?.itemIds).toEqual([relationshipIdFor('g1', 'task', 't1')]);
    expect(r.executionSummary.tasksTotal).toBe(1);
  });

  it('missing and archived sources are never counted and never silently dropped', () => {
    const missing = evaluateGoalProgress(goal([rel('task', 'ghost')]), [], []);
    expect(missing.items[0]).toMatchObject({ status: 'missing', missing: true, counted: false, progressPercent: null, entityId: 'ghost' });
    expect(missing.autoProgressPercent).toBeNull();
    expect(missing.hasProgressData).toBe(false);

    const archived = evaluateGoalProgress(
      goal([rel('task', 't1')]),
      [task({ id: 't1', status: 'completed', isArchived: true, completedAt: localIso(today()) })],
      []
    );
    expect(archived.items[0]).toMatchObject({ status: 'archived', archived: true, counted: false, progressPercent: null });
    expect(archived.autoProgressPercent).toBeNull();

    // Missing/archived siblings do not drag a real completed task down.
    const mixed = evaluateGoalProgress(
      goal([rel('task', 'ghost'), rel('task', 't1'), rel('task', 't2')]),
      [
        task({ id: 't1', status: 'completed', completedAt: localIso(today()) }),
        task({ id: 't2', status: 'archived' })
      ],
      []
    );
    expect(mixed.channels.execution?.percent).toBe(100);
    expect(mixed.linkedTasksCount).toBe(2); // ghost is missing, archived counts as existing link
  });

  it('completed task with a date outside the scope window or before the link counts 0%', () => {
    const oldDone = task({ id: 't1', status: 'completed', completedAt: localIso(add(-5)) });
    const newDone = task({ id: 't2', status: 'completed', completedAt: localIso(today()) });

    const scoped = evaluateGoalProgress(
      goal([rel('task', 't1', { scope: { startDate: today() } })]),
      [oldDone],
      []
    );
    expect(scoped.items[0].progressPercent).toBe(0);
    expect(scoped.items[0].explanationEn).toContain('outside the selected window');

    // Completed today (after the window closed yesterday) does not count.
    const endedYesterday = evaluateGoalProgress(
      goal([rel('task', 't2', { scope: { endDate: add(-1) } })]),
      [newDone],
      []
    );
    expect(endedYesterday.items[0].progressPercent).toBe(0);
    // Completed before the window closed yesterday is inside the window and counts.
    const beforeEnd = evaluateGoalProgress(
      goal([rel('task', 't1', { scope: { endDate: add(-1) } })]),
      [oldDone],
      []
    );
    expect(beforeEnd.items[0].progressPercent).toBe(100);

    const inside = evaluateGoalProgress(
      goal([rel('task', 't2', { scope: { startDate: today(), endDate: today() } })]),
      [newDone],
      []
    );
    expect(inside.items[0].progressPercent).toBe(100);
  });

  it('includePriorProgress=false counts only work dated on/after the link date', () => {
    const linkYesterday = rel('task', 't1', { createdAt: localIso(add(-1)), includePriorProgress: false });
    const oldDone = task({ id: 't1', status: 'completed', completedAt: localIso(add(-3)) });
    const prior = evaluateGoalProgress(goal([linkYesterday]), [oldDone], []);
    expect(prior.items[0].progressPercent).toBe(0);
    expect(prior.items[0].includePriorProgress).toBe(false);
    expect(prior.items[0].explanationEn).toContain('outside the selected window or before this link');

    const todayDone = task({ id: 't1', status: 'completed', completedAt: localIso(today()) });
    const after = evaluateGoalProgress(goal([linkYesterday]), [todayDone], []);
    expect(after.items[0].progressPercent).toBe(100);

    // Default (includePriorProgress true) counts the old completion.
    const defaultPolicy = evaluateGoalProgress(goal([rel('task', 't1')]), [oldDone], []);
    expect(defaultPolicy.items[0].progressPercent).toBe(100);
  });
});

describe('habit adapter — recurrence-aware consistency', () => {
  it('counts done / due over the rolling 14-day window; one occurrence is not 100%', () => {
    const sevenOfFourteen = habit({ completedDates: Array.from({ length: 7 }, (_, i) => add(-i)) });
    const r = evaluateGoalProgress(goal([rel('habit', 'h1')]), [], [sevenOfFourteen]);
    expect(r.items[0]).toMatchObject({ channel: 'consistency', progressPercent: 50, status: 'counted', baseWeight: 1 });
    expect(r.items[0].explanationEn).toContain('7 of 14 due occurrences');
    expect(r.channels.consistency?.percent).toBe(50);
    expect(r.channels.execution).toBeNull();
    expect(r.overallProgressPercent).toBe(50);
    expect(r.progressSource).toBe('linked_work');

    const oneToday = habit({ completedDates: [today()] });
    const single = evaluateGoalProgress(goal([rel('habit', 'h1')]), [], [oneToday]);
    expect(single.items[0].progressPercent).toBe(7); // 1/14 → 7%, never 100% for one tap
  });

  it('does not count days before the habit existed or future days as misses', () => {
    const brandNew = habit({ createdAt: localIso(today()), completedDates: [today()] });
    const r = evaluateGoalProgress(goal([rel('habit', 'h1')]), [], [brandNew]);
    expect(r.items[0].progressPercent).toBe(100);
    expect(r.items[0].explanationEn).toContain('1 of 1 due occurrences');

    const twoDaysOld = habit({ createdAt: localIso(add(-2)), completedDates: [today(), add(-1)] });
    const partial = evaluateGoalProgress(goal([rel('habit', 'h1')]), [], [twoDaysOld]);
    expect(partial.items[0].progressPercent).toBe(67); // 2 of 3 due days
  });

  it('is schedule-aware for custom weekdays (only due days are in the denominator)', () => {
    const customDays = [1, 2, 4, 5];
    const windowDays = Array.from({ length: 14 }, (_, i) => add(-i));
    const dueDays = windowDays.filter((d) => customDays.includes(new Date(`${d}T00:00:00`).getDay()));
    const halfDone = dueDays.slice(0, Math.floor(dueDays.length / 2));
    const h = habit({ frequency: 'custom', customDays, completedDates: halfDone });
    const r = evaluateGoalProgress(goal([rel('habit', 'h1')]), [], [h]);
    expect(r.items[0].progressPercent).toBe(Math.round((halfDone.length / dueDays.length) * 100));

    const allDone = evaluateGoalProgress(goal([rel('habit', 'h1')]), [], [habit({ frequency: 'custom', customDays, completedDates: dueDays })]);
    expect(allDone.items[0].progressPercent).toBe(100);
  });

  it('respects streak freezes (frozen days are neither due nor missed)', () => {
    const frozen = [add(-1), add(-2)];
    const done = Array.from({ length: 14 }, (_, i) => add(-i)).filter((d) => !frozen.includes(d));
    const h = habit({ completedDates: done, freezesUsedDates: frozen });
    const r = evaluateGoalProgress(goal([rel('habit', 'h1')]), [], [h]);
    expect(r.items[0].progressPercent).toBe(100);
    expect(r.items[0].explanationEn).toContain('12 of 12');
  });

  it('paused habits are excluded; archived habits are archived; neither lowers auto progress', () => {
    const paused = evaluateGoalProgress(goal([rel('habit', 'h1')]), [], [habit({ status: 'paused' })]);
    expect(paused.items[0]).toMatchObject({ status: 'excluded', counted: false, progressPercent: null });
    expect(paused.channels.consistency).toBeNull();
    expect(paused.hasProgressData).toBe(false);

    const archived = evaluateGoalProgress(goal([rel('habit', 'h1')]), [], [habit({ isArchived: true })]);
    expect(archived.items[0]).toMatchObject({ status: 'archived', archived: true, counted: false, progressPercent: null });
    expect(archived.hasProgressData).toBe(false);

    const mixed = evaluateGoalProgress(
      goal([rel('habit', 'h1'), rel('habit', 'h2')]),
      [],
      [habit({ id: 'h1', status: 'paused' }), perfectDailyHabit({ id: 'h2' })]
    );
    expect(mixed.channels.consistency?.percent).toBe(100);
    expect(mixed.channels.consistency?.itemIds).toEqual([relationshipIdFor('g1', 'habit', 'h2')]);
  });

  it('a habit with no due occurrences reports no data instead of 0%', () => {
    const r = evaluateGoalProgress(
      goal([rel('habit', 'h1')]),
      [],
      [habit({ frequency: 'custom', customDays: [] })]
    );
    expect(r.items[0]).toMatchObject({ status: 'nodata', progressPercent: null, counted: false });
    expect(r.autoProgressPercent).toBeNull();
    expect(r.hasProgressData).toBe(false);
  });

  it('scope and prior-progress policy narrow the habit window', () => {
    const h = perfectDailyHabit();
    // Window restricted to today only: due 1, done 1 → 100% even if 14 days are perfect.
    const oneDay = evaluateGoalProgress(goal([rel('habit', 'h1', { scope: { startDate: today(), endDate: today() } })]), [], [h]);
    expect(oneDay.items[0].progressPercent).toBe(100);
    expect(oneDay.items[0].explanationEn).toContain('1 of 1 due occurrences');

    // Window today-1..today-2 only, no completions there → 0 of 2
    const emptyWindow = evaluateGoalProgress(
      goal([rel('habit', 'h1', { scope: { startDate: add(-2), endDate: add(-1) } })]),
      [],
      [habit()]
    );
    expect(emptyWindow.items[0].progressPercent).toBe(0);

    // Inverted scope is treated as no measurable data (defensive)
    const inverted = evaluateGoalProgress(
      goal([rel('habit', 'h1', { scope: { startDate: today(), endDate: add(-3) } })]),
      [],
      [h]
    );
    expect(inverted.items[0].progressPercent).toBeNull();

    // includePriorProgress=false with link today → only today's occurrence is in the window
    const onlyToday = evaluateGoalProgress(
      goal([rel('habit', 'h1', { createdAt: localIso(today()), includePriorProgress: false })]),
      [],
      [h]
    );
    expect(onlyToday.items[0].progressPercent).toBe(100);
    expect(onlyToday.items[0].explanationEn).toContain('1 of 1 due occurrences');
  });
});

describe('course adapter — actual lesson completion', () => {
  it('completed / available lessons, unavailable lessons excluded from the denominator', () => {
    const c = course({
      videos: [
        { videoId: 'v1', title: 'L1', position: 0 },
        { videoId: 'v2', title: 'L2', position: 1 },
        { videoId: 'v3', title: 'L3', position: 2 },
        { videoId: 'v4', title: 'L4', position: 3 },
        { videoId: 'v5', title: 'Gone', position: 4, unavailable: true }
      ],
      itemCount: 5,
      completedVideoIds: ['v1', 'v2', 'v5'],
      completedAtByVideoId: { v1: localIso(today()), v2: localIso(today()), v5: localIso(today()) }
    });
    const r = evaluateGoalProgress(goal([rel('course', 'c1')]), [], [], { courses: [c] });
    expect(r.items[0]).toMatchObject({ entityType: 'course', title: 'Course', progressPercent: 50, status: 'counted', channel: 'execution', baseWeight: 1 });
    expect(r.items[0].explanationEn).toContain('2 of 4 available lessons');
    expect(r.overallProgressPercent).toBe(50);
    expect(r.linkedCoursesCount).toBe(1);
    expect(r.contributions.map((x) => x.id)).toEqual(expect.arrayContaining(['c-course-c1-v1', 'c-course-c1-v2']));
    expect(r.contributions.some((x) => x.id.includes('v5'))).toBe(false);
  });

  it('a course with no lessons yet is no data, not 0%', () => {
    const r = evaluateGoalProgress(goal([rel('course', 'c1')]), [], [], { courses: [course({ videos: [], itemCount: 0 })] });
    expect(r.items[0]).toMatchObject({ status: 'nodata', progressPercent: null, counted: false });
    expect(r.hasProgressData).toBe(false);
  });

  it('undoing a lesson lowers progress (100 → 75 → 50)', () => {
    const all = course({ completedVideoIds: ['v1', 'v2', 'v3', 'v4'] });
    expect(evaluateGoalProgress(goal([rel('course', 'c1')]), [], [], { courses: [all] }).overallProgressPercent).toBe(100);
    const three = course({ completedVideoIds: ['v1', 'v2', 'v3'] });
    expect(evaluateGoalProgress(goal([rel('course', 'c1')]), [], [], { courses: [three] }).overallProgressPercent).toBe(75);
    const two = course({ completedVideoIds: ['v1', 'v2'] });
    expect(evaluateGoalProgress(goal([rel('course', 'c1')]), [], [], { courses: [two] }).overallProgressPercent).toBe(50);
  });

  it('missing course is a missing source', () => {
    const r = evaluateGoalProgress(goal([rel('course', 'c1')]), [], [], { courses: [] });
    expect(r.items[0]).toMatchObject({ status: 'missing', missing: true, progressPercent: null });
    expect(r.hasProgressData).toBe(false);
  });

  it('prior-progress policy uses each lesson completion timestamp', () => {
    const c = course({
      completedVideoIds: ['v1', 'v2'],
      completedAtByVideoId: { v1: localIso(add(-5)), v2: localIso(today()) }
    });
    const r = evaluateGoalProgress(
      goal([rel('course', 'c1', { createdAt: localIso(add(-1)), includePriorProgress: false })]),
      [],
      [],
      { courses: [c] }
    );
    expect(r.items[0].progressPercent).toBe(25); // only v2 of 4 lessons counts

    // With no per-lesson timestamps, progressUpdatedAt is used as the evidence date.
    const undated = course({ completedVideoIds: ['v1', 'v2'], progressUpdatedAt: localIso(today()) });
    const viaUpdated = evaluateGoalProgress(
      goal([rel('course', 'c1', { createdAt: localIso(add(-1)), includePriorProgress: false })]),
      [],
      [],
      { courses: [undated] }
    );
    expect(viaUpdated.items[0].progressPercent).toBe(50);

    const noDates = course({ completedVideoIds: ['v1', 'v2'] });
    const excluded = evaluateGoalProgress(
      goal([rel('course', 'c1', { createdAt: localIso(add(-1)), includePriorProgress: false })]),
      [],
      [],
      { courses: [noDates] }
    );
    expect(excluded.items[0].progressPercent).toBe(0);
  });
});

describe('project & project phase adapters', () => {
  it('derives progress from steps; tasks are not added on top when steps exist', () => {
    const p = project({
      steps: [
        step('s1', { status: 'done', completedAt: localIso(today()) }),
        step('s2'),
        step('s3'),
        step('s4')
      ]
    });
    const t = task({ id: 't1', projectId: 'p1', status: 'completed', completedAt: localIso(today()) });
    const r = evaluateGoalProgress(goal([rel('project', 'p1')]), [t], [], { projects: [p] });
    expect(r.items[0]).toMatchObject({ entityType: 'project', progressPercent: 25, status: 'counted', baseWeight: 1 });
    expect(r.items[0].explanationEn).toContain('1 of 4 project steps');
    expect(r.items[0].explanationEn).toContain('never double-count');
    expect(r.overallProgressPercent).toBe(25);
  });

  it('falls back to project tasks only when the project has no steps', () => {
    const p = project({ steps: [] });
    const tasks = [
      task({ id: 't1', projectId: 'p1', status: 'completed', completedAt: localIso(today()) }),
      task({ id: 't2', projectId: 'p1', status: 'todo' }),
      task({ id: 't3', projectId: 'p1', status: 'cancelled' }), // closed tasks excluded from denominator
      task({ id: 't4', status: 'completed', completedAt: localIso(today()) }) // not in this project
    ];
    const r = evaluateGoalProgress(goal([rel('project', 'p1')]), tasks, [], { projects: [p] });
    expect(r.items[0].progressPercent).toBe(50);
    expect(r.items[0].explanationEn).toContain('1 of 2 project tasks');
  });

  it('explicit manual project override wins and is labelled as such', () => {
    const p = project({
      manualProgress: 0.6,
      steps: [step('s1', { status: 'done' }), step('s2')]
    });
    const r = evaluateGoalProgress(goal([rel('project', 'p1')]), [], [], { projects: [p] });
    expect(r.items[0].progressPercent).toBe(60);
    expect(r.items[0].explanationEn).toContain('manual override');
  });

  it('a project with no steps and no tasks has nothing to report', () => {
    const r = evaluateGoalProgress(goal([rel('project', 'p1')]), [], [], { projects: [project()] });
    expect(r.items[0]).toMatchObject({ status: 'nodata', progressPercent: null, counted: false });
    expect(r.hasProgressData).toBe(false);
  });

  it('archived project is archived and not counted', () => {
    const p = project({ status: 'archived', steps: [step('s1', { status: 'done' })] });
    const r = evaluateGoalProgress(goal([rel('project', 'p1')]), [], [], { projects: [p] });
    expect(r.items[0]).toMatchObject({ status: 'archived', archived: true, progressPercent: null });
    expect(r.hasProgressData).toBe(false);
  });

  it('phase completion is binary from completedAt; open phase is 0%', () => {
    const p = project({
      phases: [phase('ph1', { completedAt: localIso(today()) }), phase('ph2')]
    });
    const r = evaluateGoalProgress(goal([rel('projectPhase', 'ph1'), rel('projectPhase', 'ph2')]), [], [], { projects: [p] });
    const done = r.items.find((i) => i.entityId === 'ph1')!;
    const open = r.items.find((i) => i.entityId === 'ph2')!;
    expect(done).toMatchObject({ progressPercent: 100, status: 'counted' });
    expect(done.title).toBe('ph1 · Project');
    expect(open).toMatchObject({ progressPercent: 0, status: 'counted' });
    expect(r.channels.execution?.percent).toBe(50);
    expect(r.linkedPhasesCount).toBe(2);
  });

  it('phase inside an archived project is archived; missing phase is missing', () => {
    const archivedProject = project({ status: 'archived', phases: [phase('ph1', { completedAt: localIso(today()) })] });
    const r = evaluateGoalProgress(goal([rel('projectPhase', 'ph1'), rel('projectPhase', 'ghost')]), [], [], { projects: [archivedProject] });
    expect(r.items.find((i) => i.entityId === 'ph1')).toMatchObject({ status: 'archived', archived: true });
    expect(r.items.find((i) => i.entityId === 'ghost')).toMatchObject({ status: 'missing', missing: true });
    expect(r.hasProgressData).toBe(false);
  });

  it('prior-progress policy filters steps by their completion date', () => {
    const p = project({
      steps: [
        step('s1', { status: 'done', completedAt: localIso(add(-5)) }),
        step('s2', { status: 'done', completedAt: localIso(today()) }),
        step('s3'),
        step('s4')
      ]
    });
    const policy = rel('project', 'p1', { createdAt: localIso(add(-1)), includePriorProgress: false });
    const r = evaluateGoalProgress(goal([policy]), [], [], { projects: [p] });
    expect(r.items[0].progressPercent).toBe(25); // only s2 counts of 4
    expect(r.items[0].explanationEn).toContain('inside the active window/policy');

    // Phase completion before the link does not count either.
    const p2 = project({ phases: [phase('ph1', { completedAt: localIso(add(-5)) })] });
    const phasePolicy = rel('projectPhase', 'ph1', { createdAt: localIso(add(-1)), includePriorProgress: false });
    const r2 = evaluateGoalProgress(goal([phasePolicy]), [], [], { projects: [p2] });
    expect(r2.items[0].progressPercent).toBe(0);
  });

  it('project tasks under the prior-progress policy only count tasks completed in-window', () => {
    const p = project({ steps: [] });
    const tasks = [
      task({ id: 't1', projectId: 'p1', status: 'completed', completedAt: localIso(add(-5)) }),
      task({ id: 't2', projectId: 'p1', status: 'completed', completedAt: localIso(today()) }),
      task({ id: 't3', projectId: 'p1', status: 'todo' }),
      task({ id: 't4', projectId: 'p1', status: 'todo' })
    ];
    const policy = rel('project', 'p1', { createdAt: localIso(add(-1)), includePriorProgress: false });
    const r = evaluateGoalProgress(goal([policy]), tasks, [], { projects: [p] });
    expect(r.items[0].progressPercent).toBe(25);
  });

  it('a manual project override is a declared current state and ignores the date policy', () => {
    const p = project({ manualProgress: 0.4, steps: [step('s1'), step('s2')] });
    const policy = rel('project', 'p1', { createdAt: localIso(add(-1)), includePriorProgress: false });
    const r = evaluateGoalProgress(goal([policy]), [], [], { projects: [p] });
    expect(r.items[0].progressPercent).toBe(40);
  });
});

describe('book & art project adapters', () => {
  it('book progress comes from real pages read, or completion when no page count exists', () => {
    const b = book('b1', { totalPages: 200, currentPage: 50 });
    const r = evaluateGoalProgress(goal([rel('book', 'b1')]), [], [readingHabit([b])]);
    expect(r.items[0]).toMatchObject({ entityType: 'book', progressPercent: 25, status: 'counted', channel: 'execution', baseWeight: 1 });
    expect(r.items[0].explanationEn).toContain('50 of 200 pages');

    const noPagesDone = book('b2', { totalPages: 0, currentPage: 0, status: 'completed', completedDate: localIso(today()) });
    const r2 = evaluateGoalProgress(goal([rel('book', 'b2')]), [], [readingHabit([noPagesDone])]);
    expect(r2.items[0].progressPercent).toBe(100);

    const noPagesReading = book('b3', { totalPages: 0, status: 'reading' });
    const r3 = evaluateGoalProgress(goal([rel('book', 'b3')]), [], [readingHabit([noPagesReading])]);
    expect(r3.items[0]).toMatchObject({ status: 'nodata', progressPercent: null });

    const archived = book('b4', { status: 'archived' });
    const r4 = evaluateGoalProgress(goal([rel('book', 'b4')]), [], [readingHabit([archived])]);
    expect(r4.items[0]).toMatchObject({ status: 'archived', archived: true, progressPercent: null });
  });

  it('book scope counts only dated reading sessions inside the window', () => {
    const b = book('b1', { totalPages: 200, currentPage: 150 });
    const h = readingHabit([b], [
      { date: add(-3), pagesRead: 100 },
      { date: today(), pagesRead: 50 }
    ]);
    const r = evaluateGoalProgress(goal([rel('book', 'b1', { scope: { startDate: add(-1), endDate: today() } })]), [], [h]);
    expect(r.items[0].progressPercent).toBe(25); // 50 / 200
  });

  it('book prior-progress policy requires dated completion or dated sessions inside the window', () => {
    const policy = rel('book', 'b1', { createdAt: localIso(add(-1)), includePriorProgress: false });
    const doneOld = book('b1', { totalPages: 0, status: 'completed', completedDate: localIso(add(-5)) });
    const rOld = evaluateGoalProgress(goal([policy]), [], [readingHabit([doneOld])]);
    expect(rOld.items[0].progressPercent).toBeNull();

    const doneToday = book('b1', { totalPages: 0, status: 'completed', completedDate: localIso(today()) });
    const rToday = evaluateGoalProgress(goal([policy]), [], [readingHabit([doneToday])]);
    expect(rToday.items[0].progressPercent).toBe(100);

    const withSessions = book('b1', { totalPages: 200, currentPage: 150 });
    const h = readingHabit([withSessions], [
      { date: add(-3), pagesRead: 100 },
      { date: today(), pagesRead: 30 }
    ]);
    const rSessions = evaluateGoalProgress(goal([policy]), [], [h]);
    expect(rSessions.items[0].progressPercent).toBe(15); // 30 / 200
  });

  it('art project progress comes from the real studio stage and archive state', () => {
    const a1 = artProject('a1', { stage: 'coloring' });
    expect(evaluateGoalProgress(goal([rel('artProject', 'a1')]), [], [drawingHabit([a1])]).items[0].progressPercent).toBe(60);

    const a2 = artProject('a2', { stage: 'completed', completedDate: localIso(today()) });
    expect(evaluateGoalProgress(goal([rel('artProject', 'a2')]), [], [drawingHabit([a2])]).items[0].progressPercent).toBe(100);

    const a3 = artProject('a3', { stage: 'ideation' });
    expect(evaluateGoalProgress(goal([rel('artProject', 'a3')]), [], [drawingHabit([a3])]).items[0].progressPercent).toBe(0);

    const a4 = artProject('a4', { stage: 'coloring', isArchived: true });
    expect(evaluateGoalProgress(goal([rel('artProject', 'a4')]), [], [drawingHabit([a4])]).items[0]).toMatchObject({ status: 'archived', archived: true });
  });

  it('art project under prior-progress policy only counts dated completion inside the window', () => {
    const policy = rel('artProject', 'a1', { createdAt: localIso(add(-1)), includePriorProgress: false });
    const oldDone = artProject('a1', { stage: 'completed', completedDate: localIso(add(-5)) });
    const rOld = evaluateGoalProgress(goal([policy]), [], [drawingHabit([oldDone])]);
    expect(rOld.items[0].progressPercent).toBe(0);

    const newDone = artProject('a1', { stage: 'completed', completedDate: localIso(today()) });
    const rNew = evaluateGoalProgress(goal([policy]), [], [drawingHabit([newDone])]);
    expect(rNew.items[0].progressPercent).toBe(100);

    const snapshotOnly = artProject('a1', { stage: 'coloring' });
    const rSnap = evaluateGoalProgress(goal([policy]), [], [drawingHabit([snapshotOnly])]);
    expect(rSnap.items[0].progressPercent).toBe(0);
  });
});

describe('overlap suppression — no parent/child double counting', () => {
  const p = project({
    phases: [phase('ph1', { completedAt: localIso(today()) }), phase('ph2')],
    steps: [
      step('s1', { status: 'done', completedAt: localIso(today()) }),
      step('s2')
    ]
  });
  const t = task({ id: 't1', projectId: 'p1', status: 'completed', completedAt: localIso(today()) });

  it('a task or phase inside a counted linked project is decorative, not counted again', () => {
    const r = evaluateGoalProgress(
      goal([rel('project', 'p1'), rel('task', 't1'), rel('projectPhase', 'ph1')]),
      [t],
      [],
      { projects: [p] }
    );
    expect(r.items).toHaveLength(3);
    const proj = r.items.find((i) => i.entityType === 'project')!;
    const taskItem = r.items.find((i) => i.entityType === 'task')!;
    const phaseItem = r.items.find((i) => i.entityType === 'projectPhase')!;

    expect(proj).toMatchObject({ status: 'counted', counted: true, progressPercent: 50, overlap: false });
    expect(taskItem).toMatchObject({ status: 'overlapped', counted: false, overlap: true, progressPercent: 100, channelShare: 0, weightedPoints: 0 });
    expect(taskItem.explanationEn).toContain('already counted');
    expect(phaseItem).toMatchObject({ status: 'overlapped', counted: false, overlap: true, progressPercent: 100 });
    expect(r.overlapsSuppressed).toBe(2);
    expect(r.channels.execution?.percent).toBe(50);
    expect(r.channels.execution?.itemIds).toEqual([relationshipIdFor('g1', 'project', 'p1')]);
    expect(r.overallProgressPercent).toBe(50);
  });

  it('suppression only applies while the parent is actually counted (not informational/excluded)', () => {
    const r = evaluateGoalProgress(
      goal([rel('project', 'p1', { contributionMode: 'informational' }), rel('task', 't1')]),
      [t],
      [],
      { projects: [p] }
    );
    expect(r.items.find((i) => i.entityType === 'project')).toMatchObject({ status: 'informational', counted: false });
    expect(r.items.find((i) => i.entityType === 'task')).toMatchObject({ status: 'counted', counted: true, overlap: false, progressPercent: 100 });
    expect(r.overlapsSuppressed).toBe(0);
    expect(r.channels.execution?.percent).toBe(100);

    const excluded = evaluateGoalProgress(
      goal([rel('project', 'p1', { included: false }), rel('projectPhase', 'ph1')]),
      [],
      [],
      { projects: [p] }
    );
    expect(excluded.items.find((i) => i.entityType === 'projectPhase')).toMatchObject({ status: 'counted', counted: true });
    expect(excluded.channels.execution?.percent).toBe(100);
  });

  it('a book or art project nested inside a counted linked habit is not counted twice', () => {
    const b = book('b1', { totalPages: 200, currentPage: 50 }); // 25%
    const a = artProject('a1', { stage: 'coloring' }); // 60%
    const h = perfectDailyHabit(); // 100%
    const r = evaluateGoalProgress(
      goal([rel('habit', 'h1'), rel('book', 'b1'), rel('artProject', 'a1')]),
      [],
      [habit({ ...h, readingData: readingHabit([b]).readingData, drawingData: drawingHabit([a]).drawingData })],
      {}
    );
    expect(r.items.find((i) => i.entityType === 'habit')).toMatchObject({ status: 'counted', progressPercent: 100 });
    expect(r.items.find((i) => i.entityType === 'book')).toMatchObject({ status: 'overlapped', counted: false, overlap: true });
    expect(r.items.find((i) => i.entityType === 'artProject')).toMatchObject({ status: 'overlapped', counted: false, overlap: true });
    expect(r.overlapsSuppressed).toBe(2);
    expect(r.channels.consistency?.percent).toBe(100);
    expect(r.channels.execution).toBeNull(); // nothing from the suppressed children
    expect(r.overallProgressPercent).toBe(100);
  });

  it('when the parent habit is paused the nested book still counts on its own', () => {
    const b = book('b1', { totalPages: 200, currentPage: 50 });
    const h = habit({
      status: 'paused',
      readingData: { ...readingHabit([b]).readingData! }
    });
    const r = evaluateGoalProgress(goal([rel('habit', 'h1'), rel('book', 'b1')]), [], [h]);
    expect(r.items.find((i) => i.entityType === 'habit')).toMatchObject({ status: 'excluded', counted: false });
    expect(r.items.find((i) => i.entityType === 'book')).toMatchObject({ status: 'counted', counted: true, overlap: false, progressPercent: 25 });
    expect(r.overlapsSuppressed).toBe(0);
    expect(r.overallProgressPercent).toBe(25);
  });
});

describe('channels and key results', () => {
  it('averages available channels equally: execution + consistency', () => {
    const t = task({ id: 't1', priority: 3, status: 'completed', completedAt: localIso(today()) }); // 100%
    const h = habit({ completedDates: Array.from({ length: 7 }, (_, i) => add(-i)) }); // 50%
    const r = evaluateGoalProgress(goal([rel('task', 't1'), rel('habit', 'h1')]), [t], [h]);
    expect(r.channels.execution?.percent).toBe(100);
    expect(r.channels.consistency?.percent).toBe(50);
    expect(r.channels.outcome).toBeNull();
    expect(r.overallProgressPercent).toBe(75);
    expect(r.autoProgressPercent).toBe(75);
    expect(r.progressSource).toBe('linked_work');
    expect(r.channels.execution?.weight).toBe(1);
    expect(r.channels.consistency?.weight).toBe(1);
    expect(r.consistencyProgressPercent).toBe(50);
    expect(r.executionProgressPercent).toBe(100);
  });

  it('Key Results with sufficient data drive the outcome channel and the overall auto value', () => {
    const tasks = [
      task({ id: 't1', status: 'completed', completedAt: localIso(today()) }),
      task({ id: 't2' })
    ];
    const r = evaluateGoalProgress(
      goal([rel('task', 't1'), rel('task', 't2')], {
        keyResults: [
          { id: 'kr1', title: 'Complete 2 tasks', startValue: 0, targetValue: 2, currentValue: 0, unit: 'tasks', dataSource: 'tasks_completed' }
        ]
      }),
      tasks,
      []
    );
    expect(r.evaluatedKrs[0]).toMatchObject({ evaluatedCurrentValue: 1, progressPercent: 50, hasInsufficientData: false });
    expect(r.channels.outcome).toEqual({ percent: 50, weight: 1, itemIds: ['kr1'] });
    expect(r.channels.execution?.percent).toBe(50);
    expect(r.overallProgressPercent).toBe(50);
    expect(r.autoProgressPercent).toBe(50);
    expect(r.progressSource).toBe('key_results');
  });

  it('Key Results without linked data report insufficient data and do not fabricate progress', () => {
    const r = evaluateGoalProgress(
      goal([], {
        keyResults: [
          { id: 'kr1', title: 'Complete 2 tasks', startValue: 0, targetValue: 2, currentValue: 0, unit: 'tasks', dataSource: 'tasks_completed' }
        ]
      }),
      [],
      []
    );
    expect(r.evaluatedKrs[0]).toMatchObject({ hasInsufficientData: true, evaluatedCurrentValue: 0, progressPercent: 0 });
    expect(r.channels.outcome).toBeNull();
    expect(r.autoProgressPercent).toBeNull();
    expect(r.progressSource).toBe('none');
    expect(r.hasProgressData).toBe(false);
  });

  it('an outcome plan overrides execution for the auto value but both channels are still reported', () => {
    const r = evaluateGoalProgress(
      goal([rel('task', 't1')], {
        keyResults: [
          { id: 'kr1', title: 'Manual metric', startValue: 0, targetValue: 10, currentValue: 2, unit: 'pts', dataSource: 'manual' }
        ]
      }),
      [task({ id: 't1', status: 'completed', completedAt: localIso(today()) })],
      []
    );
    expect(r.channels.outcome?.percent).toBe(20);
    expect(r.channels.execution?.percent).toBe(100);
    expect(r.overallProgressPercent).toBe(20);
    expect(r.progressSource).toBe('key_results');
  });

  it('milestones drive outcome and auto progress when no key result is sufficient', () => {
    const r = evaluateGoalProgress(
      goal([], {
        milestones: [
          { id: 'm1', title: 'A', isCompleted: true },
          { id: 'm2', title: 'B', isCompleted: false },
          { id: 'm3', title: 'C', isCompleted: false }
        ]
      }),
      [],
      []
    );
    expect(r.milestonesTotal).toBe(3);
    expect(r.milestonesCompleted).toBe(1);
    expect(r.milestonesProgressPercent).toBe(33);
    expect(r.channels.outcome?.percent).toBe(33);
    expect(r.autoProgressPercent).toBe(33);
    expect(r.progressSource).toBe('milestones');
    expect(r.hasProgressData).toBe(true);
    expect(r.channels.execution).toBeNull();
  });

  it('a completed goal with no plan reports 100% from status; a real linked task takes precedence', () => {
    const byStatus = evaluateGoalProgress(goal([], { status: 'completed' }), [], []);
    expect(byStatus.autoProgressPercent).toBe(100);
    expect(byStatus.progressSource).toBe('status');
    expect(byStatus.channels.outcome).toEqual({ percent: 100, weight: 1, itemIds: [] });

    const withWork = evaluateGoalProgress(
      goal([rel('task', 't1')], { status: 'completed' }),
      [task({ id: 't1', status: 'todo' })],
      []
    );
    expect(withWork.autoProgressPercent).toBe(0);
    expect(withWork.progressSource).toBe('linked_work');
  });
});

describe('manual, hybrid and auto modes', () => {
  const doneTask = task({ id: 't1', status: 'completed', completedAt: localIso(today()) });

  it('auto mode ignores a stored manual value', () => {
    const r = evaluateGoalProgress(goal([rel('task', 't1')], { progressMode: 'auto', manualProgressPercent: 42 }), [doneTask], []);
    expect(r.progressMode).toBe('auto');
    expect(r.overallProgressPercent).toBe(100);
    expect(r.progressSource).toBe('linked_work');
    expect(r.manualProgressPercent).toBe(42);
    expect(r.autoProgressPercent).toBe(100);
  });

  it('manual mode uses only the manual percentage and never overwrites auto data', () => {
    const r = evaluateGoalProgress(
      goal([rel('task', 't1')], { progressMode: 'manual', manualProgressPercent: 42 }),
      [doneTask],
      []
    );
    expect(r.progressMode).toBe('manual');
    expect(r.progressSource).toBe('manual');
    expect(r.overallProgressPercent).toBe(42);
    expect(r.manualProgressPercent).toBe(42);
    expect(r.manualWeight).toBe(1);
    expect(r.autoProgressPercent).toBe(100); // source data is still reported, untouched
    expect(r.channels.execution?.percent).toBe(100);
    expect(r.hasProgressData).toBe(true);
  });

  it('manual mode with no manual value is honest empty even when linked work exists', () => {
    const r = evaluateGoalProgress(goal([rel('task', 't1')], { progressMode: 'manual' }), [doneTask], []);
    expect(r.overallProgressPercent).toBe(0);
    expect(r.hasProgressData).toBe(false);
    expect(r.progressSource).toBe('manual');
    expect(r.autoProgressPercent).toBe(100);
  });

  it('clamps out-of-range manual percentages and treats non-finite ones as unset', () => {
    const high = evaluateGoalProgress(goal([], { progressMode: 'manual', manualProgressPercent: 150 }), [], []);
    expect(high.manualProgressPercent).toBe(100);
    expect(high.overallProgressPercent).toBe(100);

    const low = evaluateGoalProgress(goal([], { progressMode: 'manual', manualProgressPercent: -10 }), [], []);
    expect(low.manualProgressPercent).toBe(0);
    expect(low.hasProgressData).toBe(true);

    const nan = evaluateGoalProgress(goal([], { progressMode: 'manual', manualProgressPercent: Number.NaN }), [], []);
    expect(nan.manualProgressPercent).toBeNull();
    expect(nan.hasProgressData).toBe(false);
  });

  it('hybrid blends manual share × manual + remainder × auto (default 50/50)', () => {
    const r = evaluateGoalProgress(
      goal([rel('task', 't1')], { progressMode: 'hybrid', manualProgressPercent: 40 }),
      [doneTask],
      []
    );
    expect(r.progressMode).toBe('hybrid');
    expect(r.progressSource).toBe('hybrid');
    expect(r.manualWeight).toBe(0.5);
    expect(r.overallProgressPercent).toBe(70); // 0.5×40 + 0.5×100

    const weighted = evaluateGoalProgress(
      goal([rel('task', 't1')], { progressMode: 'hybrid', manualProgressPercent: 40, manualWeight: 0.25 }),
      [doneTask],
      []
    );
    expect(weighted.manualWeight).toBe(0.25);
    expect(weighted.overallProgressPercent).toBe(85); // 0.25×40 + 0.75×100
  });

  it('hybrid clamps the manual share to 0..1 and falls back to whichever side exists', () => {
    const clampHigh = evaluateGoalProgress(
      goal([rel('task', 't1')], { progressMode: 'hybrid', manualProgressPercent: 40, manualWeight: 2 }),
      [doneTask],
      []
    );
    expect(clampHigh.manualWeight).toBe(1);
    expect(clampHigh.overallProgressPercent).toBe(40);

    const clampLow = evaluateGoalProgress(
      goal([rel('task', 't1')], { progressMode: 'hybrid', manualProgressPercent: 40, manualWeight: -3 }),
      [doneTask],
      []
    );
    expect(clampLow.manualWeight).toBe(0);
    expect(clampLow.overallProgressPercent).toBe(100);

    const manualOnly = evaluateGoalProgress(goal([], { progressMode: 'hybrid', manualProgressPercent: 40 }), [], []);
    expect(manualOnly.overallProgressPercent).toBe(40);
    expect(manualOnly.hasProgressData).toBe(true);

    const autoOnly = evaluateGoalProgress(goal([rel('task', 't1')], { progressMode: 'hybrid' }), [doneTask], []);
    expect(autoOnly.overallProgressPercent).toBe(100);
    expect(autoOnly.hasProgressData).toBe(true);

    const neither = evaluateGoalProgress(goal([], { progressMode: 'hybrid' }), [], []);
    expect(neither.overallProgressPercent).toBe(0);
    expect(neither.hasProgressData).toBe(false);
  });
});

describe('defensive stored data', () => {
  it('clamps stored weights: 0 → 0.1, 999 → 10 and defaults NaN/strings to 1', () => {
    const tasks = [
      task({ id: 't1', priority: 1, status: 'completed', completedAt: localIso(today()) }), // base 1.5 → eff 0.15
      task({ id: 't2', priority: 3 }) // base 1 → eff 10
    ];
    const r = evaluateGoalProgress(
      goal([rel('task', 't1', { weight: 0 }), rel('task', 't2', { weight: 999 })]),
      tasks,
      []
    );
    const t1 = r.items.find((i) => i.entityId === 't1')!;
    const t2 = r.items.find((i) => i.entityId === 't2')!;
    expect(t1.weight).toBe(0.1);
    expect(t1.effectiveWeight).toBe(0.15);
    expect(t2.weight).toBe(10);
    expect(t2.effectiveWeight).toBe(10);
    expect(r.channels.execution?.percent).toBe(1); // 15 / 10.15 = 1.48%

    const nan = evaluateGoalProgress(goal([rel('task', 't1', { weight: Number.NaN })]), [tasks[0]], []);
    expect(nan.items[0].weight).toBe(1);
    expect(nan.items[0].effectiveWeight).toBe(1.5);

    const str = evaluateGoalProgress(goal([rel('task', 't1', { weight: '3' as unknown as number })]), [tasks[0]], []);
    expect(str.items[0].weight).toBe(1);
  });

  it('dedupes duplicated source relationships and drops unusable rows', () => {
    const done = doneTask();
    const r = evaluateGoalProgress(
      goal([
        rel('task', 't1', { weight: 2 }),
        rel('task', 't1', { weight: 5 }),
        { ...rel('task', 't2'), entityType: 'note' as never },
        rel('task', '   ')
      ]),
      [done],
      []
    );
    expect(r.items).toHaveLength(1);
    expect(r.items[0].weight).toBe(2);
    expect(r.channels.execution?.percent).toBe(100);
  });

  it('reopening a completed task or unchecking lessons lowers progress immediately (undo)', () => {
    const g = goal([rel('task', 't1'), rel('task', 't2')]);
    const both = [
      task({ id: 't1', priority: 3, status: 'completed', completedAt: localIso(today()) }),
      task({ id: 't2', priority: 3, status: 'completed', completedAt: localIso(today()) })
    ];
    expect(evaluateGoalProgress(g, both, []).overallProgressPercent).toBe(100);

    const oneReopened = [both[0], { ...both[1], status: 'todo' as const, completedAt: undefined }];
    const half = evaluateGoalProgress(g, oneReopened, []);
    expect(half.overallProgressPercent).toBe(50);
    expect(half.items.find((i) => i.entityId === 't2')).toMatchObject({ status: 'counted', progressPercent: 0 });

    const allReopened = oneReopened.map((t) => ({ ...t, status: 'todo' as const, completedAt: undefined }));
    const zero = evaluateGoalProgress(g, allReopened, []);
    expect(zero.overallProgressPercent).toBe(0);
    expect(zero.hasProgressData).toBe(true); // work exists and is genuinely 0%, not missing
    expect(zero.channels.execution?.percent).toBe(0);
  });
});

function doneTask(): Task {
  return task({ id: 't1', status: 'completed', completedAt: localIso(today()) });
}
