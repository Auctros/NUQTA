/**
 * The sidebar is a two-level tree: four disclosure groups over the same
 * destinations the flat rail used to list. These tests pin the parts that are
 * easy to break silently — one copy of each destination, a group that really
 * folds, state that survives a reload, and an active page that never becomes
 * invisible without a trace.
 */
import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import App from '../src/App';
import { useNuqtaStore } from '../src/store/nuqtaStore';

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 80)); });

const rail = () => screen.getByRole('complementary', { name: /Primary navigation/i });
const groupToggle = (name: string) => within(rail()).getByRole('button', { name });

beforeEach(() => {
  localStorage.clear();
  useNuqtaStore.getState().initializeStore();
  useNuqtaStore.getState().setActiveNavTab('today');
});

describe('Hierarchical sidebar', () => {
  it('opens every group by default and lists each destination exactly once', async () => {
    render(<App />);
    await settle();

    for (const name of ['Workspace', 'Planning', 'Habit Studios', 'Life & Self']) {
      expect(groupToggle(name).getAttribute('aria-expanded')).toBe('true');
    }

    const destinations = Array.from(
      rail().querySelectorAll<HTMLButtonElement>('button[data-sidebar-nav="true"]')
    ).map((btn) => btn.getAttribute('aria-label'));
    expect(destinations).toHaveLength(20);
    expect(new Set(destinations).size).toBe(20);
    expect(destinations[0]).toBe('Overview');
  });

  it('folds a group, drops its destinations and remembers the choice', async () => {
    render(<App />);
    await settle();

    fireEvent.click(groupToggle('Workspace'));
    await settle();

    expect(groupToggle('Workspace').getAttribute('aria-expanded')).toBe('false');
    expect(within(rail()).queryByRole('button', { name: 'Tasks' })).toBeNull();
    // The other groups are untouched.
    expect(within(rail()).getByRole('button', { name: 'Calendar' })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('nuqta.ui.sidebarGroups') ?? '{}')).toEqual({
      workspace: false
    });
  });

  it('restores the collapsed groups on mount', async () => {
    localStorage.setItem('nuqta.ui.sidebarGroups', JSON.stringify({ studios: false }));
    render(<App />);
    await settle();

    expect(groupToggle('Habit Studios').getAttribute('aria-expanded')).toBe('false');
    expect(within(rail()).queryByRole('button', { name: 'Quran Studio' })).toBeNull();
    expect(groupToggle('Workspace').getAttribute('aria-expanded')).toBe('true');
  });

  it('marks the folded group that holds the active page instead of hiding it silently', async () => {
    useNuqtaStore.getState().setActiveNavTab('tasks');
    render(<App />);
    await settle();

    const toggle = groupToggle('Workspace');
    fireEvent.click(toggle);
    await settle();

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.className).toContain('is-active-branch');
    expect(toggle.querySelector('.nav-group-active-dot')).not.toBeNull();
  });

  it('reveals the branch when navigation moves into a folded group', async () => {
    render(<App />);
    await settle();

    fireEvent.click(groupToggle('Life & Self'));
    await settle();
    expect(groupToggle('Life & Self').getAttribute('aria-expanded')).toBe('false');

    await act(async () => {
      useNuqtaStore.getState().setActiveNavTab('insights');
    });
    await settle();

    expect(groupToggle('Life & Self').getAttribute('aria-expanded')).toBe('true');
    const insights = within(rail()).getByRole('button', { name: 'Insights' });
    expect(insights.getAttribute('aria-current')).toBe('page');
  });

  it('keeps every destination reachable while the rail is collapsed to icons', async () => {
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1440 });
    render(<App />);
    await settle();

    fireEvent.click(within(rail()).getByRole('button', { name: /Collapse Sidebar/i }));
    await settle();

    expect(rail().querySelector('.nav-group-toggle')).toBeNull();
    const destinations = rail().querySelectorAll('button[data-sidebar-nav="true"]');
    expect(destinations).toHaveLength(20);
    expect(within(rail()).getByRole('button', { name: 'Archive & History' })).toBeTruthy();
  });
});
