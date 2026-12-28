import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../src/App';
import { useNuqtaStore } from '../src/store/nuqtaStore';
import { applyRoute, resetNavigationForTests } from '../src/lib/navigation';
import {
  WORKSPACE_TABS_KEY,
  resetWorkspaceTabsForTests
} from '../src/lib/workspaceTabs';
import { resetWorkspaceTabGuardsForTests } from '../src/lib/workspaceTabGuards';
import { refreshStudioRegistry } from '../src/lib/studioRegistryStore';
import { NuqtaStorageEngine } from '../src/lib/storage';
import { isStudioPackage, type StudioInstallation } from '../studio-marketplace/shared/schema';
import rituals from '../studio-marketplace/packages/rituals-1.0.1.json';

if (!isStudioPackage(rituals)) throw new Error('Rituals test package failed schema validation.');

const installation: StudioInstallation = {
  id: rituals.id,
  installedAt: '2026-12-16T00:00:00.000Z',
  source: 'marketplace',
  package: rituals
};

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 100)); });
const rail = () => screen.getByRole('complementary', { name: /Primary navigation/i });
const tablist = (): HTMLElement => {
  const element = document.querySelector<HTMLElement>('[data-workspace-tabs] [role="tablist"]');
  if (!element) throw new Error('Workspace tab list is not rendered.');
  return element;
};
const workspaceTabs = () => within(tablist()).getAllByRole('tab');
const tabByName = (name: string) => within(tablist()).getByRole('tab', { name });
const closeTab = (name: string) => within(tablist()).getByRole('button', { name: `Close ${name}` });
const openTab = (name: string) => workspaceTabs().find((tab) => tab.getAttribute('aria-selected') === 'true' && tab.textContent?.includes(name));

const clickRail = (name: string) => {
  fireEvent.click(within(rail()).getByRole('button', { name }));
};

const setup = () => {
  localStorage.clear();
  resetNavigationForTests();
  resetWorkspaceTabsForTests();
  resetWorkspaceTabGuardsForTests();
  window.history.replaceState(null, '', '/');
  useNuqtaStore.getState().initializeStore();
  useNuqtaStore.getState().setActiveNavTab('today');
  useNuqtaStore.getState().setLanguage('en');
  applyRoute({ tab: 'today', view: null }, { replace: true });
  refreshStudioRegistry([]);
};

beforeEach(setup);

describe('Workspace tabs', () => {
  it('opens a tab from the sidebar and does not duplicate an open page', async () => {
    render(<App />);
    await waitFor(() => expect(tablist()).toBeTruthy());
    expect(workspaceTabs()).toHaveLength(1);

    clickRail('Tasks');
    await settle();
    clickRail('Tasks');
    await settle();
    expect(workspaceTabs()).toHaveLength(2);
    expect(openTab('Tasks')).toBeTruthy();
    expect(window.location.hash).toBe('#/tasks');
  });

  it('switches pages by clicking tabs and moves the active mark', async () => {
    render(<App />);
    await waitFor(() => expect(tablist()).toBeTruthy());
    clickRail('Tasks');
    await settle();
    clickRail('Goals');
    await settle();

    fireEvent.click(tabByName('Tasks'));
    await settle();
    expect(openTab('Tasks')).toBeTruthy();
    expect(window.location.hash).toBe('#/tasks');

    fireEvent.click(tabByName('Goals'));
    await settle();
    expect(openTab('Goals')).toBeTruthy();
  });

  it('reorders a tab from its context menu without changing the active page', async () => {
    render(<App />);
    await waitFor(() => expect(tablist()).toBeTruthy());
    clickRail('Tasks');
    await settle();
    clickRail('Goals');
    await settle();

    fireEvent.contextMenu(tabByName('Tasks'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move tab later' }));
    await settle();

    expect(workspaceTabs().map((tab) => tab.textContent)).toEqual(['Overview', 'Goals', 'Tasks']);
    expect(openTab('Goals')).toBeTruthy();
    expect(window.location.hash).toBe('#/goals');
  });

  it('closes an inactive tab without changing the current page', async () => {
    render(<App />);
    await waitFor(() => expect(tablist()).toBeTruthy());
    clickRail('Tasks');
    await settle();
    clickRail('Goals');
    await settle();

    fireEvent.click(closeTab('Tasks'));
    await settle();
    expect(within(tablist()).queryByRole('tab', { name: 'Tasks' })).toBeNull();
    expect(openTab('Goals')).toBeTruthy();
    expect(window.location.hash).toBe('#/goals');
  });

  it('keeps the shell header inside the main panel and page content below it', async () => {
    render(<App />);
    await waitFor(() => expect(tablist()).toBeTruthy());

    expect(document.querySelector('.workspace-panel-frame > .workspace-tabs')).toBeTruthy();
    expect(document.querySelector('.workspace-panel > .topbar')).toBeTruthy();
    expect(document.querySelector('.workspace-panel > .page-content')).toBeNull();
    expect(document.querySelector('.main-area > .workspace-panel-frame + .page-content')).toBeTruthy();
    expect(document.querySelector('.main-area > .topbar')).toBeNull();
  });

  it('returns focus to a tab after closing an inactive tab', async () => {
    render(<App />);
    await waitFor(() => expect(tablist()).toBeTruthy());
    clickRail('Tasks');
    await settle();
    clickRail('Goals');
    await settle();

    fireEvent.click(closeTab('Tasks'));
    await settle();
    expect(document.activeElement).toBe(tabByName('Goals'));
  });

  it('closes the active tab into a neighbour and closes the last tab to the home page', async () => {
    render(<App />);
    await waitFor(() => expect(tablist()).toBeTruthy());
    clickRail('Tasks');
    await settle();
    clickRail('Goals');
    await settle();

    fireEvent.click(closeTab('Goals'));
    await settle();
    expect(openTab('Tasks')).toBeTruthy();
    expect(window.location.hash).toBe('#/tasks');

    fireEvent.click(closeTab('Tasks'));
    await settle();
    fireEvent.click(closeTab('Overview'));
    await settle();
    expect(openTab('Overview')).toBeTruthy();
  });

  it('offers the context menu actions and closes tabs to the right', async () => {
    render(<App />);
    await waitFor(() => expect(tablist()).toBeTruthy());
    clickRail('Tasks');
    await settle();
    clickRail('Goals');
    await settle();

    fireEvent.contextMenu(tabByName('Tasks'));
    expect(screen.getByRole('menuitem', { name: 'Close other tabs' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Close tabs to the right' }));
    await settle();
    expect(within(tablist()).queryByRole('tab', { name: 'Goals' })).toBeNull();
    expect(openTab('Tasks')).toBeTruthy();
  });

  it('closes other tabs from the context menu', async () => {
    render(<App />);
    await waitFor(() => expect(tablist()).toBeTruthy());
    clickRail('Tasks');
    await settle();
    clickRail('Goals');
    await settle();

    fireEvent.contextMenu(tabByName('Tasks'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Close other tabs' }));
    await settle();
    expect(workspaceTabs()).toHaveLength(1);
    expect(openTab('Tasks')).toBeTruthy();
  });

  it('closes a tab with a middle click', async () => {
    render(<App />);
    await waitFor(() => expect(tablist()).toBeTruthy());
    clickRail('Tasks');
    await settle();
    clickRail('Goals');
    await settle();

    fireEvent(tabByName('Tasks'), new MouseEvent('auxclick', { bubbles: true, button: 1 }));
    await settle();
    expect(within(tablist()).queryByRole('tab', { name: 'Tasks' })).toBeNull();
    expect(openTab('Goals')).toBeTruthy();
  });
});

describe('Workspace tabs setting', () => {
  it('hides the bar while keeping the saved tabs and restores them on re-enable', async () => {
    render(<App />);
    await waitFor(() => expect(tablist()).toBeTruthy());
    clickRail('Tasks');
    await settle();
    clickRail('Goals');
    await settle();

    fireEvent.click(screen.getByRole('button', { name: 'Local profile' }));
    await settle();
    const toggle = screen.getByRole('checkbox', { name: 'Workspace Tabs' });
    fireEvent.click(toggle);
    await settle();
    expect(screen.queryByRole('tablist', { name: 'Workspace tabs' })).toBeNull();
    expect(JSON.parse(localStorage.getItem(WORKSPACE_TABS_KEY) || '{}')).toMatchObject({ enabled: false });
    expect(JSON.parse(localStorage.getItem(WORKSPACE_TABS_KEY) || '{}').tabs).toEqual(
      expect.arrayContaining(['today', 'tasks', 'goals'])
    );

    clickRail('Tasks');
    await settle();
    expect(window.location.hash).toBe('#/tasks');

    fireEvent.click(screen.getByRole('button', { name: 'Local profile' }));
    await settle();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Workspace Tabs' }));
    await settle();
    expect(tablist()).toBeTruthy();
    expect(within(tablist()).getByRole('tab', { name: 'Goals' })).toBeTruthy();
  });
});

describe('Workspace tabs across refresh and shortcuts', () => {
  it('restores the saved tab order from local storage', async () => {
    localStorage.setItem(
      WORKSPACE_TABS_KEY,
      JSON.stringify({ enabled: true, tabs: ['tasks', 'goals'], activeId: 'goals' })
    );
    useNuqtaStore.getState().setActiveNavTab('tasks');
    window.history.replaceState(null, '', '/#/tasks');
    resetNavigationForTests();
    render(<App />);
    await waitFor(() => expect(tablist()).toBeTruthy());
    expect(within(tablist()).getByRole('tab', { name: 'Tasks' })).toBeTruthy();
    expect(within(tablist()).getByRole('tab', { name: 'Goals' })).toBeTruthy();
    expect(openTab('Tasks')).toBeTruthy();
  });

  it('ignores corrupt stored tabs and keeps the active page', async () => {
    localStorage.setItem(WORKSPACE_TABS_KEY, '{broken');
    render(<App />);
    await waitFor(() => expect(tablist()).toBeTruthy());
    expect(within(tablist()).getByRole('tab', { name: 'Overview' })).toBeTruthy();
  });

  it('cycles with Ctrl+Tab and closes with Ctrl+W, but not while typing', async () => {
    render(<App />);
    await waitFor(() => expect(tablist()).toBeTruthy());
    clickRail('Tasks');
    await settle();
    clickRail('Goals');
    await settle();

    fireEvent.keyDown(document.body, { key: 'Tab', ctrlKey: true });
    await settle();
    expect(openTab('Overview')).toBeTruthy();

    const before = workspaceTabs().length;
    const input = document.getElementById('quick-capture-input') as HTMLInputElement;
    if (input) {
      fireEvent.keyDown(input, { key: 'w', ctrlKey: true });
      await settle();
      expect(workspaceTabs()).toHaveLength(before);
    }

    fireEvent.keyDown(document.body, { key: 'w', ctrlKey: true });
    await settle();
    expect(workspaceTabs().length).toBeLessThan(before);
  });

  it('shows installed studios in the + menu and opens them as tabs', async () => {
    NuqtaStorageEngine.saveStudioInstallations([installation]);
    refreshStudioRegistry();
    render(<App />);
    await waitFor(() => expect(tablist()).toBeTruthy());

    const add = screen.getByRole('button', { name: 'Open a page in a new tab' });
    fireEvent.click(add);
    const item = await screen.findByRole('menuitem', { name: /Rituals Studio/ });
    fireEvent.click(item);
    await settle();
    expect(within(tablist()).getByRole('tab', { name: 'Rituals Studio' })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(WORKSPACE_TABS_KEY) || '{}').tabs).toContain('studio:rituals');
  });

  it('renders the bar in the active language direction', async () => {
    useNuqtaStore.getState().setLanguage('ar');
    render(<App />);
    await waitFor(() => expect(tablist()).toBeTruthy());
    expect(tablist().closest('.workspace-tabs')?.getAttribute('dir')).toBe('rtl');
    expect(within(tablist()).getByRole('tab', { name: 'نظرة عامة' })).toBeTruthy();
  });
});
