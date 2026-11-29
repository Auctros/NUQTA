import { describe, expect, it, vi } from 'vitest';
import {
  buildCourseMenu,
  buildGoalMenu,
  buildProjectMenu,
  type CourseMenuContext,
  type GoalMenuContext,
  type ProjectMenuContext
} from '../src/components/motion/entityMenus';

const noop = () => {};

const ids = (items: { id: string; kind: string }[]) => items.map((i) => i.id);

describe('buildGoalMenu', () => {
  const base: GoalMenuContext = {
    isAr: false,
    onOpen: noop,
    onEdit: noop,
    onDelete: noop,
    onArchive: noop,
    onOpenTasks: noop,
    onOpenHabits: noop
  };

  it('offers inspect, edit and archive for an active goal', () => {
    const menu = buildGoalMenu(base);
    expect(ids(menu)).toContain('open');
    expect(ids(menu)).toContain('edit');
    expect(ids(menu)).toContain('archive');
    expect(ids(menu)).not.toContain('restore');
  });

  it('swaps archive for restore on an archived goal', () => {
    const menu = buildGoalMenu({ ...base, archived: true, onRestore: noop });
    expect(ids(menu)).toContain('restore');
    expect(ids(menu)).not.toContain('archive');
  });

  it('groups the linked-work jumps under a submenu', () => {
    const menu = buildGoalMenu(base);
    const sub = menu.find((i) => i.kind === 'submenu');
    expect(sub).toBeTruthy();
    expect(sub!.kind === 'submenu' && sub!.items.map((i) => i.id)).toEqual(['tasks', 'habits']);
  });

  it('omits the submenu when there is nowhere to jump', () => {
    const menu = buildGoalMenu({ ...base, onOpenTasks: undefined, onOpenHabits: undefined });
    expect(menu.some((i) => i.kind === 'submenu')).toBe(false);
  });

  it('marks delete as destructive', () => {
    const del = buildGoalMenu(base).find((i) => i.id === 'delete');
    expect(del && del.kind === 'item' && del.tone).toBe('danger');
  });

  it('calls the real handler when a row is chosen', () => {
    const onArchive = vi.fn();
    const menu = buildGoalMenu({ ...base, onArchive });
    const row = menu.find((i) => i.id === 'archive');
    if (row && row.kind === 'item') row.onSelect();
    expect(onArchive).toHaveBeenCalledOnce();
  });
});

describe('buildProjectMenu', () => {
  const base: ProjectMenuContext = {
    isAr: false,
    status: 'active',
    onOpen: noop,
    onSetStatus: noop,
    onDelete: noop
  };

  it('lists every other status as a transition and omits the current one', () => {
    const menu = buildProjectMenu(base);
    const sub = menu.find((i) => i.kind === 'submenu');
    expect(sub).toBeTruthy();
    const statusIds = sub!.kind === 'submenu' ? sub!.items.map((i) => i.id) : [];
    expect(statusIds).not.toContain('status-active');
    expect(statusIds).toContain('status-completed');
    expect(statusIds).toContain('status-archived');
    expect(statusIds).toHaveLength(4);
  });

  it('applies the chosen status through the real handler', () => {
    const onSetStatus = vi.fn();
    const menu = buildProjectMenu({ ...base, onSetStatus });
    const sub = menu.find((i) => i.kind === 'submenu');
    const row = sub!.kind === 'submenu' ? sub!.items.find((i) => i.id === 'status-completed') : undefined;
    if (row && row.kind === 'item') row.onSelect();
    expect(onSetStatus).toHaveBeenCalledWith('completed');
  });

  it('only shows the linked-goals jump when the project has goals', () => {
    expect(ids(buildProjectMenu(base))).not.toContain('goals');
    expect(ids(buildProjectMenu({ ...base, onOpenGoals: noop }))).toContain('goals');
  });
});

describe('buildCourseMenu', () => {
  const base: CourseMenuContext = {
    isAr: false,
    hasGoal: false,
    onOpen: noop,
    onRefresh: noop,
    onRemove: noop
  };

  it('never offers a completion toggle, because completion is derived', () => {
    const menu = buildCourseMenu(base);
    expect(ids(menu)).not.toContain('toggle');
  });

  it('only offers the goal jump when the course is linked to a goal', () => {
    expect(ids(buildCourseMenu(base))).not.toContain('goal');
    expect(ids(buildCourseMenu({ ...base, hasGoal: true, onOpenGoal: noop }))).toContain('goal');
  });

  it('marks removal as destructive', () => {
    const remove = buildCourseMenu(base).find((i) => i.id === 'remove');
    expect(remove && remove.kind === 'item' && remove.tone).toBe('danger');
  });

  it('localises labels', () => {
    const menu = buildCourseMenu({ ...base, isAr: true });
    const open = menu.find((i) => i.id === 'open');
    expect(open && open.kind === 'item' && open.label).toBe('فتح الدورة');
  });
});
