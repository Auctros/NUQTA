import { describe, it, expect } from 'vitest';
import { countTasksForViews, selectTasksForView } from '../src/lib/taskViews';
import type { Task } from '../src/types';

/* ============================================================
   Today keeps finished work in place until the local day rolls over.

   Completing a row mid-list used to make it vanish on the same tick,
   so the place the reader was working through shifted under the
   pointer. The rule now is: the write happens immediately, and only
   the *grouping* waits for midnight.

   These cases pin the boundary from both sides — still the same local
   day, and one local day later — because an off-by-one here is
   invisible for most of the day and obvious at 00:01.
   ============================================================ */

const TODAY = '2026-03-15';
const YESTERDAY = '2026-03-14';
const TOMORROW = '2026-03-16';

function task(overrides: Partial<Task> & { id: string }): Task {
  return {
    title: overrides.id,
    priority: 2,
    isTopThree: false,
    status: 'todo',
    tags: [],
    subtasks: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides
  } as Task;
}

/** A local-time instant on the given day, so tests never depend on the host zone. */
function atLocalNoon(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0).toISOString();
}

const ids = (tasks: Task[], view: Parameters<typeof selectTasksForView>[1], today = TODAY) =>
  selectTasksForView(tasks, view, today).map((t) => t.id);

describe('Today: completed work stays until rollover', () => {
  it('keeps a task completed today in Today', () => {
    const tasks = [
      task({ id: 'a', scheduledDate: TODAY }),
      task({ id: 'b', scheduledDate: TODAY, status: 'completed', completedAt: atLocalNoon(TODAY) })
    ];

    expect(ids(tasks, 'today')).toEqual(['a', 'b']);
  });

  it('holds the original position instead of appending to the end', () => {
    const tasks = [
      task({ id: 'first', scheduledDate: TODAY, priority: 1 }),
      task({ id: 'second', scheduledDate: TODAY, priority: 1, status: 'completed', completedAt: atLocalNoon(TODAY) }),
      task({ id: 'third', scheduledDate: TODAY, priority: 1 })
    ];

    // The selector preserves caller order; finishing 'second' must not move it.
    expect(ids(tasks, 'today')).toEqual(['first', 'second', 'third']);
  });

  it('keeps several completed tasks among the incomplete ones', () => {
    const tasks = [
      task({ id: 'a', scheduledDate: TODAY, status: 'completed', completedAt: atLocalNoon(TODAY) }),
      task({ id: 'b', scheduledDate: TODAY }),
      task({ id: 'c', scheduledDate: TODAY, status: 'completed', completedAt: atLocalNoon(TODAY) }),
      task({ id: 'd', scheduledDate: TODAY })
    ];

    expect(ids(tasks, 'today')).toEqual(['a', 'b', 'c', 'd']);
  });

  it('moves the row to Completed the next local day', () => {
    const tasks = [
      task({ id: 'a', scheduledDate: TODAY }),
      task({ id: 'b', scheduledDate: TODAY, status: 'completed', completedAt: atLocalNoon(TODAY) })
    ];

    expect(ids(tasks, 'today', TOMORROW)).toEqual(['a']);
    expect(ids(tasks, 'completed', TOMORROW)).toEqual(['b']);
  });

  it('never lists the same task in two views', () => {
    const tasks = [
      task({ id: 'pending', scheduledDate: TODAY }),
      task({ id: 'done-today', scheduledDate: TODAY, status: 'completed', completedAt: atLocalNoon(TODAY) }),
      task({ id: 'done-before', scheduledDate: YESTERDAY, status: 'completed', completedAt: atLocalNoon(YESTERDAY) }),
      task({ id: 'undated-done', status: 'completed', completedAt: atLocalNoon(TODAY) }),
      task({ id: 'future', scheduledDate: TOMORROW })
    ];

    const seen = new Map<string, string>();
    for (const view of ['today', 'upcoming', 'inbox', 'completed', 'archived'] as const) {
      for (const t of selectTasksForView(tasks, view, TODAY)) {
        expect(seen.has(t.id)).toBe(false);
        seen.set(t.id, view);
      }
    }
    expect(seen.size).toBe(tasks.length);
  });

  it('counts every task exactly once after a same-day completion', () => {
    const tasks = [
      task({ id: 'a', scheduledDate: TODAY }),
      task({ id: 'b', scheduledDate: TODAY, status: 'completed', completedAt: atLocalNoon(TODAY) })
    ];
    const counts = countTasksForViews(tasks, TODAY);

    expect(counts.today).toBe(2);
    expect(Object.values(counts).reduce((sum, n) => sum + n, 0)).toBe(2);
  });

  it('sends an undated task completed today to Completed, not nowhere', () => {
    const tasks = [task({ id: 'inbox-done', status: 'completed', completedAt: atLocalNoon(TODAY) })];

    expect(ids(tasks, 'today')).toEqual([]);
    expect(ids(tasks, 'completed')).toEqual(['inbox-done']);
  });

  it('does not hold a future-dated task completed early', () => {
    const tasks = [task({ id: 'early', scheduledDate: TOMORROW, status: 'completed', completedAt: atLocalNoon(TODAY) })];

    expect(ids(tasks, 'today')).toEqual([]);
    expect(ids(tasks, 'completed')).toEqual(['early']);
  });
});

describe('Today: local calendar day, not UTC', () => {
  it('treats a late-evening completion as today, not tomorrow', () => {
    const [y, m, d] = TODAY.split('-').map(Number);
    // 23:30 local. In any zone east of UTC this instant is already the next UTC day,
    // which is exactly the off-by-one that slicing an ISO string would introduce.
    const lateEvening = new Date(y, m - 1, d, 23, 30, 0).toISOString();

    const tasks = [
      task({ id: 'late', scheduledDate: TODAY, status: 'completed', completedAt: lateEvening })
    ];

    expect(ids(tasks, 'today')).toEqual(['late']);
    expect(ids(tasks, 'completed')).toEqual([]);
  });

  it('treats just-after-midnight as the new day', () => {
    const [y, m, d] = TODAY.split('-').map(Number);
    const justAfterMidnight = new Date(y, m - 1, d, 0, 15, 0).toISOString();

    const tasks = [
      task({ id: 'soon', scheduledDate: YESTERDAY, status: 'completed', completedAt: justAfterMidnight })
    ];

    // Finished today, so Today still holds it even though it was due yesterday.
    expect(ids(tasks, 'today')).toEqual(['soon']);
    expect(ids(tasks, 'completed')).toEqual([]);
  });
});

describe('Today: existing overdue behaviour is preserved', () => {
  it('still carries unfinished overdue work into Today', () => {
    const tasks = [
      task({ id: 'overdue', scheduledDate: '2026-03-01' }),
      task({ id: 'overdue-done', scheduledDate: '2026-03-01', status: 'completed', completedAt: atLocalNoon(YESTERDAY) })
    ];

    // Overdue pending work is still in Today; work finished on an earlier day is not.
    expect(ids(tasks, 'today')).toEqual(['overdue']);
    expect(ids(tasks, 'completed')).toEqual(['overdue-done']);
  });

  it('keeps undated and future work out of Today', () => {
    const tasks = [
      task({ id: 'undated' }),
      task({ id: 'future', scheduledDate: TOMORROW })
    ];

    expect(ids(tasks, 'today')).toEqual([]);
    expect(ids(tasks, 'inbox')).toEqual(['undated']);
    expect(ids(tasks, 'upcoming')).toEqual(['future']);
  });

  it('excludes archived and cancelled work from both views', () => {
    const tasks = [
      task({ id: 'arch', scheduledDate: TODAY, status: 'archived', isArchived: true, completedAt: atLocalNoon(TODAY) }),
      task({ id: 'canc', scheduledDate: TODAY, status: 'cancelled' })
    ];

    expect(ids(tasks, 'today')).toEqual([]);
    expect(ids(tasks, 'completed')).toEqual([]);
  });
});

describe('Today: reload and reopen', () => {
  it('regroups from persisted state alone, with no in-memory history', () => {
    // A reload throws away every runtime structure; only the stored record survives.
    const persisted = [
      task({ id: 'a', scheduledDate: TODAY }),
      task({ id: 'b', scheduledDate: TODAY, status: 'completed', completedAt: atLocalNoon(TODAY) })
    ];

    // Same local day: the row is still in Today.
    expect(ids(persisted, 'today', TODAY)).toContain('b');
    // Opened the next morning: it has moved on.
    expect(ids(persisted, 'today', TOMORROW)).not.toContain('b');
    expect(ids(persisted, 'completed', TOMORROW)).toContain('b');
  });
});
