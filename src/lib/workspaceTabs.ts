import { useSyncExternalStore } from 'react';
import { isNavTab, type NavTab } from './navigation';
import { isStudioId } from './studioRegistry';
import type { IconName } from '../components/NuqtaIcon';

/* ============================================================
   NUQTA — workspace tabs
   ------------------------------------------------------------
   Tabs are a view of the routes already open, not a second navigation
   model. The route (store + hash) remains the source of truth for the
   active page; this module only remembers which destinations are open,
   their order and whether the tab bar is enabled.

   Persistent state is chrome, not user data, so it lives in the
   `nuqta.ui.*` namespace. NuqtaStorageEngine mirrors every `nuqta_`
   key, and a tab list is not a record.
   ============================================================ */

export type WorkspaceTabId = string;

export interface WorkspacePageRoute {
  tab: NavTab;
  view: string | null;
}

export interface WorkspacePage extends WorkspacePageRoute {
  /** Stable page id. Native sections use the NavTab; studios use `studio:<id>`. */
  id: WorkspaceTabId;
  label: string;
  icon: IconName;
  group: string;
}

export interface WorkspaceTabsState {
  enabled: boolean;
  tabs: WorkspaceTabId[];
  /**
   * Stored for session restoration and diagnostics. The UI always derives the
   * active tab from the live route, so a stale value can never fight navigation.
   */
  activeId: WorkspaceTabId | null;
}

export const WORKSPACE_TABS_KEY = 'nuqta.ui.workspaceTabs';
export const MAX_WORKSPACE_TABS = 24;

export const DEFAULT_WORKSPACE_TABS: WorkspaceTabsState = {
  enabled: true,
  tabs: [],
  activeId: null
};

const STUDIO_PREFIX = 'studio:';

/** The stable tab id for a live route. */
export function tabIdForRoute(route: WorkspacePageRoute): WorkspaceTabId {
  return route.tab === 'studio' && route.view ? `${STUDIO_PREFIX}${route.view}` : route.tab;
}

/** Parse a persisted id without needing the live page registry. */
export function routeForTabId(id: unknown): WorkspacePageRoute | null {
  if (typeof id !== 'string' || !id) return null;
  if (id.startsWith(STUDIO_PREFIX)) {
    const studioId = id.slice(STUDIO_PREFIX.length);
    return isStudioId(studioId) ? { tab: 'studio', view: studioId } : null;
  }
  return isNavTab(id) && id !== 'studio' ? { tab: id, view: null } : null;
}

export function isWorkspaceTabId(id: unknown): id is WorkspaceTabId {
  return routeForTabId(id) !== null;
}

export function workspacePanelId(id: string): string {
  return `workspace-page-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

export function workspaceTabButtonId(id: string): string {
  return `workspace-tab-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/**
 * Validate everything read from storage. Unknown ids, duplicates and a stale
 * active id are dropped rather than trusted, so corrupted data degrades to an
 * empty session instead of rendering a broken tab.
 */
export function normalizeWorkspaceTabs(raw: unknown): WorkspaceTabsState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return DEFAULT_WORKSPACE_TABS;
  const record = raw as Record<string, unknown>;
  const enabled = typeof record.enabled === 'boolean' ? record.enabled : true;
  const seen = new Set<string>();
  const tabs: string[] = [];
  for (const id of asStringArray(record.tabs)) {
    if (!isWorkspaceTabId(id) || seen.has(id)) continue;
    seen.add(id);
    tabs.push(id);
    if (tabs.length >= MAX_WORKSPACE_TABS) break;
  }
  const requestedActive = typeof record.activeId === 'string' ? record.activeId : null;
  const activeId = requestedActive && tabs.includes(requestedActive) ? requestedActive : tabs[0] ?? null;
  return { enabled, tabs, activeId };
}

/* ---------- pure operations ---------- */

export function openTab(tabs: readonly string[], id: string): string[] {
  if (!isWorkspaceTabId(id) || tabs.includes(id)) return [...tabs];
  return [...tabs, id].slice(-MAX_WORKSPACE_TABS);
}

export function reorderTabs(tabs: readonly string[], fromId: string, toId: string): string[] {
  const from = tabs.indexOf(fromId);
  const to = tabs.indexOf(toId);
  if (from < 0 || to < 0 || from === to) return [...tabs];
  const next = [...tabs];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/**
 * Close one tab. When it was active, the tab to its right becomes active;
 * otherwise the one to its left. Closing the only tab leaves `null`, and the
 * caller sends the person to the home page.
 */
export function closeTab(
  tabs: readonly string[],
  id: string,
  activeId: string | null
): { tabs: string[]; activeId: string | null } {
  const index = tabs.indexOf(id);
  if (index < 0) return { tabs: [...tabs], activeId };
  const next = tabs.filter((tab) => tab !== id);
  if (activeId !== id) return { tabs: next, activeId };
  return { tabs: next, activeId: next[index] ?? next[index - 1] ?? null };
}

export function closeOtherTabs(
  tabs: readonly string[],
  keepId: string,
  activeId: string | null
): { tabs: string[]; activeId: string | null } {
  if (!tabs.includes(keepId)) return { tabs: [...tabs], activeId };
  return { tabs: [keepId], activeId: activeId === keepId ? activeId : keepId };
}

export function closeTabsToRight(
  tabs: readonly string[],
  id: string,
  activeId: string | null
): { tabs: string[]; activeId: string | null } {
  const index = tabs.indexOf(id);
  if (index < 0) return { tabs: [...tabs], activeId };
  const next = tabs.slice(0, index + 1);
  return { tabs: next, activeId: activeId && next.includes(activeId) ? activeId : id };
}

export function cycleTab(tabs: readonly string[], activeId: string | null, delta: number): string | null {
  if (tabs.length === 0) return null;
  const current = activeId ? tabs.indexOf(activeId) : -1;
  if (current < 0) return delta > 0 ? tabs[0] : tabs[tabs.length - 1];
  const next = (current + delta + tabs.length) % tabs.length;
  return tabs[next] ?? null;
}

/* ---------- external store ---------- */

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null | undefined;
let cached: WorkspaceTabsState = DEFAULT_WORKSPACE_TABS;

function readRaw(): string | null {
  try {
    return localStorage.getItem(WORKSPACE_TABS_KEY);
  } catch {
    return null;
  }
}

function notify(): void {
  for (const listener of listeners) listener();
}

/** Stable identity while the stored value is unchanged, as useSyncExternalStore requires. */
export function readWorkspaceTabs(): WorkspaceTabsState {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      cached = raw ? normalizeWorkspaceTabs(JSON.parse(raw)) : DEFAULT_WORKSPACE_TABS;
    } catch {
      cached = DEFAULT_WORKSPACE_TABS;
    }
  }
  return cached;
}

function persist(next: WorkspaceTabsState): WorkspaceTabsState {
  const safe = normalizeWorkspaceTabs(next);
  const value = JSON.stringify(safe);
  try {
    localStorage.setItem(WORKSPACE_TABS_KEY, value);
  } catch {
    /* Storage unavailable: tabs still work for this page session. */
  }
  cachedRaw = value;
  cached = safe;
  notify();
  return safe;
}

export function updateWorkspaceTabs(
  mutate: (state: WorkspaceTabsState) => WorkspaceTabsState
): WorkspaceTabsState {
  return persist(mutate(readWorkspaceTabs()));
}

export function addWorkspaceTab(id: string): WorkspaceTabsState {
  const state = readWorkspaceTabs();
  if (!isWorkspaceTabId(id)) return state;
  if (state.tabs.includes(id)) {
    return state.activeId === id ? state : persist({ ...state, activeId: id });
  }
  return persist({ ...state, tabs: openTab(state.tabs, id), activeId: id });
}

export function setActiveWorkspaceTab(id: string | null): WorkspaceTabsState {
  const state = readWorkspaceTabs();
  if (id !== null && !state.tabs.includes(id)) return state;
  if (state.activeId === id) return state;
  return persist({ ...state, activeId: id });
}

export function setWorkspaceTabsEnabled(enabled: boolean): WorkspaceTabsState {
  const state = readWorkspaceTabs();
  if (state.enabled === enabled) return state;
  return persist({ ...state, enabled });
}

/** Keep only ids the live page registry can still resolve (e.g. after an uninstall). */
export function pruneWorkspaceTabs(validIds: ReadonlySet<string>): WorkspaceTabsState {
  const state = readWorkspaceTabs();
  const tabs = state.tabs.filter((id) => validIds.has(id));
  if (tabs.length === state.tabs.length) return state;
  const activeId = state.activeId && tabs.includes(state.activeId) ? state.activeId : tabs[0] ?? null;
  return persist({ ...state, tabs, activeId });
}

export function reorderWorkspaceTabs(fromId: string, toId: string): WorkspaceTabsState {
  const state = readWorkspaceTabs();
  const tabs = reorderTabs(state.tabs, fromId, toId);
  if (tabs === state.tabs || tabs.every((id, index) => id === state.tabs[index])) return state;
  return persist({ ...state, tabs });
}

export function closeWorkspaceTab(id: string): WorkspaceTabsState {
  const state = readWorkspaceTabs();
  const next = closeTab(state.tabs, id, state.activeId);
  return persist({ ...state, tabs: next.tabs, activeId: next.activeId });
}

export function closeOtherWorkspaceTabs(keepId: string): WorkspaceTabsState {
  const state = readWorkspaceTabs();
  const next = closeOtherTabs(state.tabs, keepId, state.activeId);
  return persist({ ...state, tabs: next.tabs, activeId: next.activeId });
}

export function closeWorkspaceTabsToRight(id: string): WorkspaceTabsState {
  const state = readWorkspaceTabs();
  const next = closeTabsToRight(state.tabs, id, state.activeId);
  return persist({ ...state, tabs: next.tabs, activeId: next.activeId });
}

export function closeAllWorkspaceTabs(): WorkspaceTabsState {
  const state = readWorkspaceTabs();
  return persist({ ...state, tabs: [], activeId: null });
}

/** Test seam: clear the module cache when a test replaces localStorage. */
export function resetWorkspaceTabsForTests(): void {
  cachedRaw = undefined;
  cached = DEFAULT_WORKSPACE_TABS;
  listeners.clear();
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useWorkspaceTabs(): WorkspaceTabsState {
  return useSyncExternalStore(subscribe, readWorkspaceTabs, () => DEFAULT_WORKSPACE_TABS);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== WORKSPACE_TABS_KEY && event.key !== null) return;
    cachedRaw = undefined;
    notify();
  });
}
