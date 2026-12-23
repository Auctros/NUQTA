/**
 * The dock is a shortcut layer, not a second navigation model. These tests pin
 * the promises that make it safe: it consumes the rail's registry, preserves
 * one current destination, stays keyboard reachable when auto-hidden, and the
 * studio preview/state writes are the same preferences the real dock reads.
 */
import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import App from '../src/App';
import { AppDock, type DockItem } from '../src/components/dock/AppDock';
import { useNuqtaStore } from '../src/store/nuqtaStore';
import { DEFAULT_DOCK_PREFS, readDockPrefs, writeDockPrefs } from '../src/lib/dockPrefs';
import { mergeDockPreferences } from '../src/lib/dockConfig';

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 80)); });

const dock = () => screen.getByRole('navigation', { name: /Quick navigation/i });
const rail = () => screen.getByRole('complementary', { name: /Primary navigation/i });
const dockButton = (name: string) => within(dock()).getByRole('button', { name });

const demoItems: DockItem[] = [
  { id: 'today', label: 'Overview', icon: 'grid' },
  { id: 'tasks', label: 'Tasks', icon: 'check-square' },
  { id: 'goals', label: 'Goals', icon: 'target' }
];

beforeEach(() => {
  localStorage.clear();
  useNuqtaStore.getState().initializeStore();
  useNuqtaStore.getState().setActiveNavTab('today');
  useNuqtaStore.getState().setLanguage('en');
  writeDockPrefs(DEFAULT_DOCK_PREFS);
});

describe('Floating navigation dock', () => {
  it('offers the default three shortcuts, in order, with the app’s own labels', async () => {
    render(<App />);
    await settle();

    const items = Array.from(dock().querySelectorAll<HTMLButtonElement>('button[data-dock-item="true"]'));
    expect(items.map((btn) => btn.textContent?.trim())).toEqual(['Home', 'Tasks', 'Goals']);
    expect(items.every((btn) => btn.querySelector('.dock-icon svg'))).toBe(true);
  });

  it('navigates on click and marks the destination that is current', async () => {
    render(<App />);
    await settle();

    expect(dockButton('Overview').getAttribute('aria-current')).toBe('page');

    fireEvent.click(dockButton('Tasks'));
    await settle();

    expect(useNuqtaStore.getState().activeNavTab).toBe('tasks');
    expect(dockButton('Tasks').getAttribute('aria-current')).toBe('page');
    expect(dockButton('Overview').getAttribute('aria-current')).toBeNull();
    expect(within(rail()).getByRole('button', { name: 'Tasks' }).getAttribute('aria-current')).toBe('page');
  });

  it('follows navigation that starts in the rail', async () => {
    render(<App />);
    await settle();

    fireEvent.click(within(rail()).getByRole('button', { name: 'Goals' }));
    await settle();

    expect(dockButton('Goals').getAttribute('aria-current')).toBe('page');
  });

  it('highlights nothing when the current page is outside the dock', async () => {
    render(<App />);
    await settle();

    fireEvent.click(within(rail()).getByRole('button', { name: 'Projects' }));
    await settle();

    expect(Array.from(dock().querySelectorAll('[aria-current]'))).toHaveLength(0);
  });

  it('keeps the dock out of the rail’s destination list', async () => {
    render(<App />);
    await settle();

    expect(rail().querySelectorAll('button[data-sidebar-nav="true"]')).toHaveLength(20);
    expect(dock().querySelectorAll('button[data-sidebar-nav="true"]')).toHaveLength(0);
  });

  it('keeps every item in the tab order as a plain button', async () => {
    render(<App />);
    await settle();

    const items = Array.from(dock().querySelectorAll<HTMLButtonElement>('button[data-dock-item="true"]'));
    expect(items.every((btn) => btn.tagName === 'BUTTON' && btn.type === 'button')).toBe(true);
    expect(items.every((btn) => btn.tabIndex === 0)).toBe(true);

    items[1].focus();
    expect(document.activeElement).toBe(items[1]);
  });

  it('renders a portalled tooltip on hover without duplicating the accessible name', async () => {
    writeDockPrefs(mergeDockPreferences(DEFAULT_DOCK_PREFS, { tooltip: { ...DEFAULT_DOCK_PREFS.tooltip, delay: 0 } }));
    render(<App />);
    await settle();

    const overview = dockButton('Overview');
    fireEvent.pointerEnter(overview);
    await settle();

    const tip = screen.getByRole('tooltip');
    expect(tip.textContent).toBe('Overview');
    expect(overview.getAttribute('aria-describedby')).toBe(tip.id);
    expect(overview.getAttribute('aria-label')).toBe('Overview');

    fireEvent.pointerLeave(overview);
    await settle();
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('offers a contextual menu with navigation and customization actions', async () => {
    render(<App />);
    await settle();

    fireEvent.contextMenu(dockButton('Tasks'), { clientX: 80, clientY: 80 });
    await settle();

    expect(screen.getByRole('menu')).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /Open Tasks/i })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /Customize dock/i })).toBeTruthy();
  });

  it('does not magnify when reduced motion is requested', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false
    })) as unknown as typeof window.matchMedia;
    try {
      const prefs = mergeDockPreferences(DEFAULT_DOCK_PREFS, {
        magnification: true,
        animation: { ...DEFAULT_DOCK_PREFS.animation, enabled: true }
      });
      render(<AppDock items={demoItems} activeId="today" onNavigate={() => {}} isAr={false} prefs={prefs} />);
      await settle();
      const slot = dock().querySelector<HTMLElement>('[data-dock-slot-id="tasks"]');
      fireEvent.pointerMove(dock(), { clientX: 80, clientY: 700 });
      await settle();
      expect(slot?.style.getPropertyValue('--dock-icon-size')).toBe(`${DEFAULT_DOCK_PREFS.baseItemSize.toFixed(2)}px`);
    } finally {
      window.matchMedia = original;
    }
  });

  it('applies launch feedback only when the preference is enabled', async () => {
    const prefs = mergeDockPreferences(DEFAULT_DOCK_PREFS, { launchBounce: true, animation: { ...DEFAULT_DOCK_PREFS.animation, enabled: true } });
    const { rerender } = render(
      <AppDock items={demoItems} activeId="today" onNavigate={() => {}} isAr={false} prefs={prefs} />
    );
    const overview = within(screen.getByRole('navigation')).getByRole('button', { name: 'Overview' });
    fireEvent.click(overview);
    expect(overview.className).toContain('is-launching');

    rerender(<AppDock items={demoItems} activeId="today" onNavigate={() => {}} isAr={false} prefs={mergeDockPreferences(prefs, { launchBounce: false })} />);
    const quiet = within(screen.getByRole('navigation')).getByRole('button', { name: 'Overview' });
    fireEvent.click(quiet);
    expect(quiet.className).not.toContain('is-launching');
  });

  it('places the surface on any edge through the same preference object', () => {
    const { rerender } = render(
      <AppDock items={demoItems} activeId="today" onNavigate={() => {}} isAr={false} prefs={DEFAULT_DOCK_PREFS} />
    );
    expect(dock().getAttribute('data-position')).toBe('bottom');

    rerender(
      <AppDock items={demoItems} activeId="today" onNavigate={() => {}} isAr={false}
        prefs={mergeDockPreferences(DEFAULT_DOCK_PREFS, { position: 'left', alignment: 'start' })} />
    );
    expect(dock().getAttribute('data-position')).toBe('left');
    expect(dock().getAttribute('data-orientation')).toBe('vertical');
  });

  it('can be auto-hidden, leaves the tab order, and is revealed by its keyboard handle', async () => {
    const prefs = mergeDockPreferences(DEFAULT_DOCK_PREFS, { showOnStartup: false });
    render(<AppDock items={demoItems} activeId="today" onNavigate={() => {}} isAr={false} prefs={prefs} />);
    await settle();

    const hiddenNav = document.querySelector<HTMLElement>('nav.app-dock');
    expect(hiddenNav).not.toBeNull();
    expect(hiddenNav?.getAttribute('aria-hidden')).toBe('true');
    const buttons = Array.from(hiddenNav?.querySelectorAll<HTMLButtonElement>('button[data-dock-item="true"]') ?? []);
    expect(buttons.every((btn) => btn.tabIndex === -1)).toBe(true);

    const reveal = screen.getByRole('button', { name: /Show navigation dock/i });
    fireEvent.click(reveal);
    await settle();

    expect(document.querySelector('nav.app-dock')?.getAttribute('aria-hidden')).toBeNull();
    expect(within(screen.getByRole('navigation', { name: /Quick navigation/i })).getByRole('button', { name: 'Overview' }).tabIndex).toBe(0);
  });

  it('can be hidden and restored from the Dock Studio and stays hidden after remount', async () => {
    const first = render(<App />);
    await settle();

    fireEvent.click(screen.getByRole('button', { name: /Local profile/i }));
    await settle();
    expect(screen.getByText('Navigation Dock')).toBeTruthy();

    const toggle = screen.getByRole('checkbox', { name: 'Show dock' }) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    fireEvent.click(toggle);
    await settle();

    expect(readDockPrefs().visible).toBe(false);
    expect(document.querySelector('.app-dock[data-preview="false"]')).toBeNull();

    first.unmount();
    useNuqtaStore.getState().setActiveNavTab('profile');
    window.location.hash = '#/profile';
    render(<App />);
    await settle();
    expect(document.querySelector('.app-dock[data-preview="false"]')).toBeNull();

    const restore = screen.getByRole('checkbox', { name: 'Show dock' }) as HTMLInputElement;
    fireEvent.click(restore);
    await settle();
    expect(readDockPrefs().visible).toBe(true);
    expect(document.querySelector('.app-dock[data-preview="false"]')).not.toBeNull();
  });

  it('applies a studio preset and a live position change to the actual dock', async () => {
    render(<App />);
    await settle();

    fireEvent.click(screen.getByRole('button', { name: /Local profile/i }));
    await settle();

    fireEvent.click(screen.getByRole('button', { name: 'React Bits' }));
    await settle();
    expect(readDockPrefs().preset).toBe('reactbits');
    expect(readDockPrefs().launchBounce).toBe(true);

    fireEvent.click(screen.getByRole('tab', { name: 'Position & Layout' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Left' }));
    await settle();

    expect(readDockPrefs().position).toBe('left');
    expect(readDockPrefs().preset).toBe('custom');
    // The studio preview is the real component, reading the same prefs.
    expect(document.querySelector('.dock-preview-stage .app-dock')?.getAttribute('data-position')).toBe('left');
  });

  it('steps aside on Focus so it cannot cover the timer controls', async () => {
    render(<App />);
    await settle();

    fireEvent.click(within(rail()).getByRole('button', { name: 'Focus' }));
    await settle();
    expect(useNuqtaStore.getState().activeNavTab).toBe('focus');
    expect(screen.queryByRole('navigation', { name: /Quick navigation/i })).toBeNull();

    fireEvent.click(within(rail()).getByRole('button', { name: 'Overview' }));
    await settle();
    expect(screen.getByRole('navigation', { name: /Quick navigation/i })).toBeTruthy();
  });

  it('speaks Arabic when the app does, without reordering the items', async () => {
    useNuqtaStore.getState().setLanguage('ar');
    render(<App />);
    await settle();

    const arDock = screen.getByRole('navigation', { name: 'التنقل السريع' });
    const items = Array.from(arDock.querySelectorAll<HTMLButtonElement>('button[data-dock-item="true"]'));
    expect(items.map((btn) => btn.textContent?.trim())).toEqual(['الرئيسية', 'المهام', 'الأهداف']);
  });

  it('hides one destination from the item menu without touching the rail', async () => {
    render(<App />);
    await settle();

    fireEvent.contextMenu(dockButton('Goals'), { clientX: 100, clientY: 100 });
    await settle();
    fireEvent.click(screen.getByRole('menuitem', { name: /Hide from dock/i }));
    await settle();

    expect(readDockPrefs().visibleItems).not.toContain('goals');
    expect(within(dock()).queryByRole('button', { name: 'Goals' })).toBeNull();
    expect(within(rail()).getByRole('button', { name: 'Goals' })).toBeTruthy();
  });

  it('adds and removes a destination from the studio and keeps one navigation landmark', async () => {
    render(<App />);
    await settle();

    fireEvent.click(screen.getByRole('button', { name: /Local profile/i }));
    await settle();
    expect(screen.getAllByRole('navigation', { name: /Quick navigation/i })).toHaveLength(1);

    const studio = document.getElementById('dock-studio') as HTMLElement;
    fireEvent.click(within(studio).getByRole('tab', { name: 'Navigation Items' }));
    fireEvent.click(within(studio).getByRole('button', { name: /^Projects/ }));
    await settle();

    expect(readDockPrefs().visibleItems).toContain('projects');
    expect(dockButton('Projects')).toBeTruthy();

    fireEvent.click(within(studio).getByRole('button', { name: /Remove Projects/i }));
    await settle();
    expect(readDockPrefs().visibleItems).not.toContain('projects');
    expect(within(dock()).queryByRole('button', { name: 'Projects' })).toBeNull();
  });

  it('keeps every state rendered when animation is disabled', async () => {
    writeDockPrefs(mergeDockPreferences(DEFAULT_DOCK_PREFS, {
      animation: { ...DEFAULT_DOCK_PREFS.animation, enabled: false },
      launchBounce: true
    }));
    render(<App />);
    await settle();

    const overview = dockButton('Overview');
    expect(overview.getAttribute('aria-current')).toBe('page');
    fireEvent.click(overview);
    await settle();
    expect(screen.getByRole('navigation', { name: /Quick navigation/i })).toBeTruthy();
  });
});
