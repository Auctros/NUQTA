import type { ContextMenuItem } from './ContextMenu';
import type { Task } from '../../types';
import { PROJECT_STATUSES, type ProjectStatus } from '../../types/projects';
import { isTaskDone } from '../../lib/taskStatus';

/* ============================================================
   NUQTA — entity context menus
   ------------------------------------------------------------
   Menu definitions built from actions that already exist in the
   store. Nothing here invents a capability: every row either calls
   an existing action or is a link into an existing view.

   Rows are filtered by the entity's *current state*, so a task
   offers "Reopen" only when it is done, "Archive" only when it is
   not archived, and "Restore" only when it is.
   ============================================================ */

export interface TaskMenuContext {
  task: Task;
  isAr: boolean;
  onOpen: () => void;
  onToggle: () => void;
  onArchive: () => void;
  onRestore?: () => void;
  onDelete: () => void;
  onLinkGoal?: () => void;
  onOpenProject?: () => void;
  /** Goal titles for the "Link to goal" submenu; empty hides the row. */
  goals?: { id: string; title: string; linked: boolean }[];
  onToggleGoalLink?: (goalId: string, linked: boolean) => void;
}

export function buildTaskMenu(ctx: TaskMenuContext): ContextMenuItem[] {
  const { task, isAr } = ctx;
  const done = isTaskDone(task);
  const archived = Boolean(task.isArchived);
  const T = (en: string, ar: string) => (isAr ? ar : en);

  const items: ContextMenuItem[] = [
    {
      kind: 'item',
      id: 'open',
      label: T('Open', 'فتح'),
      icon: 'edit',
      onSelect: ctx.onOpen
    },
    {
      kind: 'item',
      id: 'toggle',
      label: done ? T('Reopen', 'إعادة فتح') : T('Mark complete', 'إتمام'),
      icon: done ? 'undo' : 'check',
      onSelect: ctx.onToggle
    }
  ];

  if (ctx.onOpenProject && task.projectId) {
    items.push({
      kind: 'item',
      id: 'project',
      label: T('Go to project', 'الانتقال إلى المشروع'),
      icon: 'layers',
      onSelect: ctx.onOpenProject
    });
  }

  if (ctx.onToggleGoalLink && ctx.goals && ctx.goals.length > 0) {
    items.push({
      kind: 'submenu',
      id: 'link-goal',
      label: T('Link to goal', 'ربط بهدف'),
      icon: 'target',
      items: ctx.goals.map<ContextMenuItem>((goal) => ({
        kind: 'checkbox',
        id: `goal-${goal.id}`,
        label: goal.title,
        checked: goal.linked,
        onSelect: () => ctx.onToggleGoalLink?.(goal.id, goal.linked)
      }))
    });
  }

  items.push({ kind: 'separator', id: 'sep-1' });

  if (archived) {
    if (ctx.onRestore) {
      items.push({
        kind: 'item',
        id: 'restore',
        label: T('Restore', 'استعادة'),
        icon: 'restore',
        onSelect: ctx.onRestore
      });
    }
  } else {
    items.push({
      kind: 'item',
      id: 'archive',
      label: T('Archive', 'أرشفة'),
      icon: 'archive',
      onSelect: ctx.onArchive
    });
  }

  items.push({
    kind: 'item',
    id: 'delete',
    label: T('Delete', 'حذف'),
    icon: 'trash',
    tone: 'danger',
    onSelect: ctx.onDelete
  });

  return items;
}

export interface BasicEntityMenuContext {
  isAr: boolean;
  done: boolean;
  archived?: boolean;
  onOpen: () => void;
  onToggle: () => void;
  onArchive?: () => void;
  onRestore?: () => void;
  onDelete: () => void;
}

/** Habit / project / course / book share this shape: open, toggle, archive, delete. */
export function buildBasicMenu(ctx: BasicEntityMenuContext): ContextMenuItem[] {
  const T = (en: string, ar: string) => (ctx.isAr ? ar : en);
  const items: ContextMenuItem[] = [
    { kind: 'item', id: 'open', label: T('Open', 'فتح'), icon: 'edit', onSelect: ctx.onOpen },
    {
      kind: 'item',
      id: 'toggle',
      label: ctx.done ? T('Reopen', 'إعادة فتح') : T('Mark complete', 'إتمام'),
      icon: ctx.done ? 'undo' : 'check',
      onSelect: ctx.onToggle
    },
    { kind: 'separator', id: 'sep-1' }
  ];

  if (ctx.archived && ctx.onRestore) {
    items.push({
      kind: 'item',
      id: 'restore',
      label: T('Restore', 'استعادة'),
      icon: 'restore',
      onSelect: ctx.onRestore
    });
  } else if (ctx.onArchive) {
    items.push({
      kind: 'item',
      id: 'archive',
      label: T('Archive', 'أرشفة'),
      icon: 'archive',
      onSelect: ctx.onArchive
    });
  }

  items.push({
    kind: 'item',
    id: 'delete',
    label: T('Delete', 'حذف'),
    icon: 'trash',
    tone: 'danger',
    onSelect: ctx.onDelete
  });

  return items;
}

/* ============================================================
   Goal menu
   ------------------------------------------------------------
   Goals have no complete/reopen toggle — a goal is finished by its
   milestones and key results, not by a checkbox — so this menu offers the
   operations the goal engine actually supports: inspect, edit, archive or
   restore, jump to the views where its linked work lives, and delete.
   ============================================================ */

export interface GoalMenuContext {
  isAr: boolean;
  archived?: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onArchive?: () => void;
  onRestore?: () => void;
  onDelete: () => void;
  onOpenTasks?: () => void;
  onOpenHabits?: () => void;
}

export function buildGoalMenu(ctx: GoalMenuContext): ContextMenuItem[] {
  const T = (en: string, ar: string) => (ctx.isAr ? ar : en);

  const items: ContextMenuItem[] = [
    { kind: 'item', id: 'open', label: T('Inspect intel', 'تفاصيل المؤشرات'), icon: 'chart', onSelect: ctx.onOpen },
    { kind: 'item', id: 'edit', label: T('Edit goal', 'تعديل الهدف'), icon: 'edit', onSelect: ctx.onEdit },
    { kind: 'separator', id: 'sep-1' }
  ];

  // Jump rows only appear when there is somewhere to jump to.
  if (ctx.onOpenTasks || ctx.onOpenHabits) {
    items.push({
      kind: 'submenu',
      id: 'linked',
      label: T('Linked work', 'العمل المرتبط'),
      icon: 'layers',
      items: [
        ...(ctx.onOpenTasks
          ? [{ kind: 'item' as const, id: 'tasks', label: T('Open tasks', 'فتح المهام'), icon: 'check-square' as const, onSelect: ctx.onOpenTasks }]
          : []),
        ...(ctx.onOpenHabits
          ? [{ kind: 'item' as const, id: 'habits', label: T('Open habits', 'فتح العادات'), icon: 'repeat' as const, onSelect: ctx.onOpenHabits }]
          : [])
      ]
    });
    items.push({ kind: 'separator', id: 'sep-2' });
  }

  if (ctx.archived && ctx.onRestore) {
    items.push({ kind: 'item', id: 'restore', label: T('Restore', 'استعادة'), icon: 'restore', onSelect: ctx.onRestore });
  } else if (ctx.onArchive) {
    items.push({ kind: 'item', id: 'archive', label: T('Archive goal', 'أرشفة الهدف'), icon: 'archive', onSelect: ctx.onArchive });
  }

  items.push({
    kind: 'item',
    id: 'delete',
    label: T('Delete goal', 'حذف الهدف'),
    icon: 'trash',
    tone: 'danger',
    onSelect: ctx.onDelete
  });

  return items;
}

/* ============================================================
   Project menu
   ------------------------------------------------------------
   Status is the project's own state machine (`planned → active → on_hold →
   completed → archived`), so the submenu offers every other status as a real
   transition. Only the transitions the store accepts are listed; the current
   one is omitted rather than shown as a no-op.
   ============================================================ */

export interface ProjectMenuContext {
  isAr: boolean;
  status: ProjectStatus;
  onOpen: () => void;
  onSetStatus: (status: ProjectStatus) => void;
  onDelete: () => void;
  onOpenGoals?: () => void;
}

const PROJECT_STATUS_LABELS: Record<ProjectStatus, { en: string; ar: string }> = {
  planned: { en: 'Planned', ar: 'مخطط' },
  active: { en: 'Active', ar: 'نشط' },
  on_hold: { en: 'On hold', ar: 'معلّق' },
  completed: { en: 'Completed', ar: 'مكتمل' },
  archived: { en: 'Archived', ar: 'مؤرشف' }
};

export function buildProjectMenu(ctx: ProjectMenuContext): ContextMenuItem[] {
  const T = (en: string, ar: string) => (ctx.isAr ? ar : en);
  const others = PROJECT_STATUSES.filter((s) => s !== ctx.status);

  const items: ContextMenuItem[] = [
    { kind: 'item', id: 'open', label: T('Open workspace', 'فتح مساحة العمل'), icon: 'layers', onSelect: ctx.onOpen },
    {
      kind: 'submenu',
      id: 'status',
      label: T('Change status', 'تغيير الحالة'),
      icon: 'activity',
      items: others.map((s) => ({
        kind: 'item' as const,
        id: `status-${s}`,
        label: T(PROJECT_STATUS_LABELS[s].en, PROJECT_STATUS_LABELS[s].ar),
        onSelect: () => ctx.onSetStatus(s)
      }))
    }
  ];

  if (ctx.onOpenGoals) {
    items.push({
      kind: 'item',
      id: 'goals',
      label: T('Go to linked goals', 'الانتقال إلى الأهداف المرتبطة'),
      icon: 'target',
      onSelect: ctx.onOpenGoals
    });
  }

  items.push({ kind: 'separator', id: 'sep-1' });
  items.push({
    kind: 'item',
    id: 'delete',
    label: T('Delete project', 'حذف المشروع'),
    icon: 'trash',
    tone: 'danger',
    onSelect: ctx.onDelete
  });

  return items;
}

/* ============================================================
   Course menu
   ------------------------------------------------------------
   A course's real operations are: open it, refresh its snapshot from YouTube,
   jump to the goal it is linked to, and remove it. "Mark complete" is
   deliberately absent — completion is derived from watched lessons, so a menu
   row that set a flag would create a second, contradicting source of truth.
   ============================================================ */

export interface CourseMenuContext {
  isAr: boolean;
  hasGoal: boolean;
  onOpen: () => void;
  onRefresh: () => void;
  onOpenGoal?: () => void;
  onRemove: () => void;
}

export function buildCourseMenu(ctx: CourseMenuContext): ContextMenuItem[] {
  const T = (en: string, ar: string) => (ctx.isAr ? ar : en);

  const items: ContextMenuItem[] = [
    { kind: 'item', id: 'open', label: T('Open course', 'فتح الدورة'), icon: 'play', onSelect: ctx.onOpen },
    { kind: 'item', id: 'refresh', label: T('Refresh from YouTube', 'تحديث من يوتيوب'), icon: 'undo', onSelect: ctx.onRefresh }
  ];

  if (ctx.hasGoal && ctx.onOpenGoal) {
    items.push({
      kind: 'item',
      id: 'goal',
      label: T('Go to linked goal', 'الانتقال إلى الهدف المرتبط'),
      icon: 'target',
      onSelect: ctx.onOpenGoal
    });
  }

  items.push({ kind: 'separator', id: 'sep-1' });
  items.push({
    kind: 'item',
    id: 'remove',
    label: T('Remove from library', 'إزالة من المكتبة'),
    icon: 'trash',
    tone: 'danger',
    onSelect: ctx.onRemove
  });

  return items;
}
