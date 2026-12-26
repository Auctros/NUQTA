import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_WORKSPACE_TABS,
  WORKSPACE_TABS_KEY,
  addWorkspaceTab,
  closeAllWorkspaceTabs,
  closeOtherTabs,
  closeOtherWorkspaceTabs,
  closeTab,
  closeTabsToRight,
  closeWorkspaceTab,
  closeWorkspaceTabsToRight,
  cycleTab,
  normalizeWorkspaceTabs,
  openTab,
  pruneWorkspaceTabs,
  readWorkspaceTabs,
  reorderTabs,
  reorderWorkspaceTabs,
  resetWorkspaceTabsForTests,
  routeForTabId,
  setActiveWorkspaceTab,
  setWorkspaceTabsEnabled,
  tabIdForRoute,
  updateWorkspaceTabs
} from '../src/lib/workspaceTabs';
import { registerWorkspaceTabGuard, resetWorkspaceTabGuardsForTests, workspaceTabHasUnsavedWork } from '../src/lib/workspaceTabGuards';

beforeEach(() => {
  localStorage.clear();
  resetWorkspaceTabsForTests();
  resetWorkspaceTabGuardsForTests();
});

describe('workspace tab identity', () => {
  it('uses stable ids for native pages and studios', () => {
    expect(tabIdForRoute({ tab: 'tasks', view: null })).toBe('tasks');
    expect(tabIdForRoute({ tab: 'workout', view: 'programs' })).toBe('workout');
    expect(tabIdForRoute({ tab: 'studio', view: 'rituals' })).toBe('studio:rituals');
    expect(routeForTabId('studio:rituals')).toEqual({ tab: 'studio', view: 'rituals' });
    expect(routeForTabId('tasks')).toEqual({ tab: 'tasks', view: null });
    expect(routeForTabId('studio')).toBeNull();
    expect(routeForTabId('not-a-page')).toBeNull();
  });
});

describe('workspace tab operations', () => {
  it('opens a page once and preserves insertion order', () => {
    expect(openTab(['today'], 'tasks')).toEqual(['today', 'tasks']);
    expect(openTab(['today', 'tasks'], 'tasks')).toEqual(['today', 'tasks']);
    expect(openTab(['today'], 'not-a-page')).toEqual(['today']);
  });

  it('closes an inactive tab without changing the active tab', () => {
    expect(closeTab(['today', 'tasks', 'goals'], 'tasks', 'goals')).toEqual({
      tabs: ['today', 'goals'],
      activeId: 'goals'
    });
  });

  it('closes the active tab into its right neighbour, then its left', () => {
    expect(closeTab(['today', 'tasks', 'goals'], 'tasks', 'tasks')).toEqual({
      tabs: ['today', 'goals'],
      activeId: 'goals'
    });
    expect(closeTab(['today', 'tasks', 'goals'], 'goals', 'goals')).toEqual({
      tabs: ['today', 'tasks'],
      activeId: 'tasks'
    });
    expect(closeTab(['today'], 'today', 'today')).toEqual({ tabs: [], activeId: null });
  });

  it('closes other tabs and tabs to the right', () => {
    expect(closeOtherTabs(['today', 'tasks', 'goals'], 'tasks', 'today')).toEqual({
      tabs: ['tasks'],
      activeId: 'tasks'
    });
    expect(closeTabsToRight(['today', 'tasks', 'goals', 'habits'], 'tasks', 'goals')).toEqual({
      tabs: ['today', 'tasks'],
      activeId: 'tasks'
    });
    expect(closeTabsToRight(['today', 'tasks'], 'tasks', 'tasks')).toEqual({
      tabs: ['today', 'tasks'],
      activeId: 'tasks'
    });
  });

  it('cycles in both directions and reorders by id', () => {
    expect(cycleTab(['a', 'b', 'c'], 'b', 1)).toBe('c');
    expect(cycleTab(['a', 'b', 'c'], 'b', -1)).toBe('a');
    expect(cycleTab(['a', 'b', 'c'], 'c', 1)).toBe('a');
    expect(reorderTabs(['today', 'tasks', 'goals'], 'goals', 'today')).toEqual([
      'goals',
      'today',
      'tasks'
    ]);
  });
});

describe('workspace tab persistence', () => {
  it('starts enabled and empty', () => {
    expect(readWorkspaceTabs()).toEqual(DEFAULT_WORKSPACE_TABS);
  });

  it('adds, activates, reorders, closes and persists tabs', () => {
    addWorkspaceTab('today');
    addWorkspaceTab('tasks');
    addWorkspaceTab('goals');
    addWorkspaceTab('tasks');
    expect(readWorkspaceTabs().tabs).toEqual(['today', 'tasks', 'goals']);
    expect(readWorkspaceTabs().activeId).toBe('tasks');

    setActiveWorkspaceTab('goals');
    expect(readWorkspaceTabs().activeId).toBe('goals');

    reorderWorkspaceTabs('goals', 'today');
    expect(readWorkspaceTabs().tabs).toEqual(['goals', 'today', 'tasks']);

    closeWorkspaceTab('goals');
    expect(readWorkspaceTabs()).toMatchObject({
      tabs: ['today', 'tasks'],
      activeId: 'today'
    });

    closeOtherWorkspaceTabs('tasks');
    expect(readWorkspaceTabs()).toMatchObject({ tabs: ['tasks'], activeId: 'tasks' });

    closeAllWorkspaceTabs();
    expect(readWorkspaceTabs()).toMatchObject({ enabled: true, tabs: [], activeId: null });
  });

  it('fixes close-right active state when the current tab was removed', () => {
    addWorkspaceTab('today');
    addWorkspaceTab('tasks');
    addWorkspaceTab('goals');
    setActiveWorkspaceTab('goals');
    closeWorkspaceTabsToRight('tasks');
    expect(readWorkspaceTabs()).toMatchObject({ tabs: ['today', 'tasks'], activeId: 'tasks' });
  });

  it('keeps the saved session while the feature is disabled', () => {
    addWorkspaceTab('today');
    addWorkspaceTab('tasks');
    setWorkspaceTabsEnabled(false);
    expect(readWorkspaceTabs().enabled).toBe(false);
    expect(readWorkspaceTabs().tabs).toEqual(['today', 'tasks']);
    setWorkspaceTabsEnabled(true);
    expect(readWorkspaceTabs()).toMatchObject({ enabled: true, tabs: ['today', 'tasks'] });
  });

  it('drops unknown, duplicate and stale ids from corrupt storage', () => {
    localStorage.setItem(
      WORKSPACE_TABS_KEY,
      JSON.stringify({
        enabled: false,
        tabs: ['tasks', 'tasks', 'nope', 42, 'studio:deleted-studio', 'today'],
        activeId: 'missing'
      })
    );
    expect(readWorkspaceTabs()).toEqual({
      enabled: false,
      tabs: ['tasks', 'studio:deleted-studio', 'today'],
      activeId: 'tasks'
    });
  });

  it('degrades malformed data to the defaults', () => {
    localStorage.setItem(WORKSPACE_TABS_KEY, 'not json');
    expect(readWorkspaceTabs()).toEqual(DEFAULT_WORKSPACE_TABS);
    localStorage.setItem(WORKSPACE_TABS_KEY, JSON.stringify({ tabs: 'tasks' }));
    expect(readWorkspaceTabs()).toEqual(DEFAULT_WORKSPACE_TABS);
  });

  it('prunes tabs the live studio registry can no longer resolve', () => {
    addWorkspaceTab('today');
    addWorkspaceTab('studio:gone');
    setActiveWorkspaceTab('studio:gone');
    pruneWorkspaceTabs(new Set(['today', 'tasks']));
    expect(readWorkspaceTabs()).toMatchObject({ tabs: ['today'], activeId: 'today' });
  });

  it('normalizes a bounded, de-duplicated list', () => {
    const raw = { enabled: true, tabs: Array(40).fill('tasks'), activeId: 'tasks' };
    expect(normalizeWorkspaceTabs(raw).tabs).toEqual(['tasks']);
    expect(normalizeWorkspaceTabs(null)).toEqual(DEFAULT_WORKSPACE_TABS);
  });

  it('supports explicit updater mutations', () => {
    addWorkspaceTab('today');
    updateWorkspaceTabs((state) => ({ ...state, tabs: [...state.tabs, 'tasks'], activeId: 'tasks' }));
    expect(readWorkspaceTabs()).toMatchObject({ tabs: ['today', 'tasks'], activeId: 'tasks' });
  });
});

describe('workspace tab guards', () => {
  it('reports dirty tabs and clears a disposed guard', () => {
    const dispose = registerWorkspaceTabGuard('timeline', () => true);
    expect(workspaceTabHasUnsavedWork('timeline')).toBe(true);
    expect(workspaceTabHasUnsavedWork('tasks')).toBe(false);
    dispose();
    expect(workspaceTabHasUnsavedWork('timeline')).toBe(false);
  });
});
