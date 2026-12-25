/**
 * Task dependency helpers for the Timeline.
 *
 * `Task.blockedBy` is the only dependency relation NUQTA stores. The Timeline does
 * not add a second graph: these helpers read the canonical task list, validate a
 * proposed blocker, and answer the two questions the canvas and inspector need.
 */
import type { Task } from '../../types';

export interface TaskDependencyEdge {
  blocker: Task;
  dependent: Task;
}

/** Every dependency whose blocker still exists, in stable task order. */
export function taskDependencyEdges(tasks: Task[]): TaskDependencyEdge[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const edges: TaskDependencyEdge[] = [];
  for (const dependent of tasks) {
    for (const blockerId of dependent.blockedBy ?? []) {
      const blocker = byId.get(blockerId);
      if (!blocker || blocker.id === dependent.id) continue;
      edges.push({ blocker, dependent });
    }
  }
  return edges;
}

/** The names a task is waiting on, ignoring dangling ids. */
export function blockerNames(task: Task | undefined, tasks: Task[]): string[] {
  if (!task?.blockedBy?.length) return [];
  const byId = new Map(tasks.map((item) => [item.id, item]));
  return task.blockedBy
    .map((id) => byId.get(id)?.title)
    .filter((title): title is string => Boolean(title));
}

/** The tasks that name `taskId` as a blocker. */
export function dependentTasks(taskId: string, tasks: Task[]): Task[] {
  return tasks.filter((task) => task.blockedBy?.includes(taskId));
}

/**
 * Would adding `blockerId` to `taskId.blockedBy` close a cycle?
 *
 * A dependency cycle would make every task in it permanently blocked, so the UI
 * refuses it before writing. Self-dependencies are rejected by the same walk.
 */
export function wouldCreateDependencyCycle(taskId: string, blockerId: string, tasks: Task[]): boolean {
  if (!taskId || !blockerId || taskId === blockerId) return true;
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const seen = new Set<string>();
  const stack = [blockerId];
  while (stack.length) {
    const current = stack.pop()!;
    if (current === taskId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const next of byId.get(current)?.blockedBy ?? []) {
      if (!seen.has(next)) stack.push(next);
    }
  }
  return false;
}

/**
 * Normalise a proposed `blockedBy` list: only existing, distinct tasks, no self,
 * and no dependency that would close a cycle. The caller can then pass the result
 * to `updateTask` without introducing an invalid graph.
 */
export function sanitizeBlockedBy(taskId: string, proposed: string[] | undefined, tasks: Task[]): string[] {
  const ids = new Set(tasks.map((task) => task.id));
  const out: string[] = [];
  for (const id of proposed ?? []) {
    if (id === taskId || !ids.has(id) || out.includes(id)) continue;
    if (wouldCreateDependencyCycle(taskId, id, tasks)) continue;
    out.push(id);
  }
  return out;
}
