/**
 * The floating dock is a shortcut layer, not a second navigation model. These
 * tests pin the promises that make that safe: exactly three destinations, the
 * active mark follows whatever the app says is current (from either surface),
 * a page outside the dock highlights nothing, and the rail keeps every
 * available destination, including installed studio contributions.
 */
import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import App from '../src/App';
import { useNuqtaStore } from '../src/store/nuqtaStore';
import { DEFAULT_DOCK_PREFS, readDockPrefs, writeDockPrefs } from '../src/lib/dockPrefs';

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 80)); });

const dock = () => screen.getByRole('navigation', { name: /Quick navigation/i });
const rail = () => screen.getByRole('complementary', { name: /Primary navigation/i });
const dockButton = (name: string) => within(dock()).getByRole('button', { name });

beforeEach(() => {
  localStorage.clear();
  useNuqtaStore.getState().initializeStore();
  useNuqtaStore.getState().setActiveNavTab('today');
  useNuqtaStore.getState().setLanguage('en');
  writeDockPrefs(DEFAULT_DOCK_PREFS);
});

describe('Floating navigation dock', () => {
  it('offers exactly the three shortcuts, in order, with the app’s own labels', async () => {
    render(<App />);
    await settle();

    const items = Array.from(dock().querySelectorAll<HTMLButtonElement>('button[data-dock-item="true"]'));
    expect(items.map((btn) => btn.textContent?.trim())).toEqual(['Overview', 'Tasks', 'Goals']);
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
    // The rail agrees: one destination is current, not two different ones.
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

    const marked = Array.from(dock().querySelectorAll('[aria-current]'));
    expect(marked).toHaveLength(0);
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

  it('renders a visual tooltip for every item without duplicating the accessible name', async () => {
    render(<App />);
    await settle();

    const slots = Array.from(dock().querySelectorAll<HTMLElement>('.dock-slot'));
    expect(slots).toHaveLength(3);
    expect(slots.map((slot) => slot.querySelector('.dock-tooltip')?.textContent)).toEqual([
      'Overview',
      'Tasks',
      'Goals'
    ]);
    expect(slots.every((slot) => slot.querySelector('.dock-tooltip')?.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(dockButton('Overview').getAttribute('aria-label')).toBe('Overview');
  });

  it('can be hidden and restored from Profile, and stays hidden after a remount', async () => {
    const first = render(<App />);
    await settle();

    fireEvent.click(screen.getByRole('button', { name: /Local profile/i }));
    await settle();
    expect(screen.getByText('Navigation Dock')).toBeTruthy();

    const toggle = screen.getByRole('checkbox', { name: /Show navigation dock/i }) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    fireEvent.click(toggle);
    await settle();

    expect(readDockPrefs().visible).toBe(false);
    expect(screen.queryByRole('navigation', { name: /Quick navigation/i })).toBeNull();
    expect(document.querySelector('.app-dock')).toBeNull();

    first.unmount();
    useNuqtaStore.getState().setActiveNavTab('profile');
    window.location.hash = '#/profile';
    render(<App />);
    await settle();
    expect(screen.queryByRole('navigation', { name: /Quick navigation/i })).toBeNull();

    const restore = screen.getByRole('checkbox', { name: /Show navigation dock/i }) as HTMLInputElement;
    fireEvent.click(restore);
    await settle();
    expect(readDockPrefs().visible).toBe(true);
    expect(screen.getByRole('navigation', { name: /Quick navigation/i })).toBeTruthy();
  });

  it('steps aside on Focus so it cannot cover the timer controls', async () => {
    render(<App />);
    await settle();

    fireEvent.click(within(rail()).getByRole('button', { name: 'Focus' }));
    await settle();
    expect(useNuqtaStore.getState().activeNavTab).toBe('focus');
    expect(screen.queryByRole('navigation', { name: /Quick navigation/i })).toBeNull();
    expect(document.querySelector('.app-dock')).toBeNull();

    fireEvent.click(within(rail()).getByRole('button', { name: 'Overview' }));
    await settle();
    expect(screen.getByRole('navigation', { name: /Quick navigation/i })).toBeTruthy();
  });

  it('speaks Arabic when the app does, without reordering the items', async () => {
    useNuqtaStore.getState().setLanguage('ar');
    render(<App />);
    await settle();

    // Direction flips the visual order in CSS; the DOM keeps Today → Tasks → Goals.
    const arDock = screen.getByRole('navigation', { name: 'التنقل السريع' });
    const items = Array.from(arDock.querySelectorAll<HTMLButtonElement>('button[data-dock-item="true"]'));
    expect(items.map((btn) => btn.textContent?.trim())).toEqual(['نظرة عامة', 'المهام', 'الأهداف']);
  });
});
