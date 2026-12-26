import { useEffect } from 'react';

/**
 * A small registry for tabs with in-progress work.
 *
 * Tabs are managed outside the views that own drafts, so the view registers a
 * predicate and the tab bar asks it before closing. The predicate is deliberately
 * synchronous: the close button decides whether to show one confirmation dialog,
 * and the view keeps ownership of what "dirty" means.
 */
const guards = new Map<string, () => boolean>();

export function registerWorkspaceTabGuard(tabId: string, isDirty: () => boolean): () => void {
  guards.set(tabId, isDirty);
  return () => {
    if (guards.get(tabId) === isDirty) guards.delete(tabId);
  };
}

export function workspaceTabHasUnsavedWork(tabId: string | null): boolean {
  if (!tabId) return false;
  try {
    return guards.get(tabId)?.() ?? false;
  } catch {
    // A broken guard must not make a tab permanently unclosable.
    return false;
  }
}

/** Register for exactly as long as the view reports dirty work. */
export function useWorkspaceTabGuard(tabId: string, dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    return registerWorkspaceTabGuard(tabId, () => true);
  }, [tabId, dirty]);
}

export function resetWorkspaceTabGuardsForTests(): void {
  guards.clear();
}
