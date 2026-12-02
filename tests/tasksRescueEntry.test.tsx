/**
 * Rescue Mode's only entry point used to be the dashboard's overload banner. It
 * lives on the Tasks screen now, under the same trigger: present when the load
 * justifies it, absent when the day is light. The flow itself is unchanged.
 */
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { TasksView } from '../src/components/TasksView';
import { useNuqtaStore } from '../src/store/nuqtaStore';
import { NuqtaStorageEngine } from '../src/lib/storage';
import { addDaysToKey, localDateKey } from '../src/lib/dateKey';
import type { Task } from '../src/types';

vi.mock('canvas-confetti', () => ({ default: () => {} }));

const task = (id: string, overrides: Partial<Task> = {}): Task =>
  ({
    id,
    title: id,
    status: 'todo',
    priority: 2,
    isTopThree: false,
    tags: [],
    subtasks: [],
    scheduledDate: localDateKey(),
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
    ...overrides
  }) as Task;

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 80)); });

const rescueButton = () => screen.queryByRole('button', { name: /Rescue Mode|وضع الإنقاذ/i });

beforeEach(() => {
  localStorage.clear();
  useNuqtaStore.getState().initializeStore();
});

afterEach(() => {
  cleanup();
  useNuqtaStore.setState({ isRescueModeOpen: false });
});

describe('Rescue Mode entry point on the Tasks screen', () => {
  it('appears once two tasks are overdue and opens the real flow', async () => {
    NuqtaStorageEngine.saveTasks([
      task('late-1', { scheduledDate: addDaysToKey(localDateKey(), -1) }),
      task('late-2', { scheduledDate: addDaysToKey(localDateKey(), -3) }),
      task('today-1')
    ]);
    useNuqtaStore.getState().initializeStore();

    render(<TasksView />);
    await settle();

    const entry = rescueButton();
    expect(entry).not.toBeNull();

    fireEvent.click(entry!);
    await settle();
    expect(useNuqtaStore.getState().isRescueModeOpen).toBe(true);
  });

  it('appears when today alone holds five pending tasks', async () => {
    NuqtaStorageEngine.saveTasks(
      ['a', 'b', 'c', 'd', 'e'].map((id) => task(id, { scheduledDate: localDateKey() }))
    );
    useNuqtaStore.getState().initializeStore();

    render(<TasksView />);
    await settle();

    expect(rescueButton()).not.toBeNull();
  });

  it('stays out of the header when the load is light', async () => {
    NuqtaStorageEngine.saveTasks([task('only', { scheduledDate: localDateKey() })]);
    useNuqtaStore.getState().initializeStore();

    render(<TasksView />);
    await settle();

    expect(rescueButton()).toBeNull();
  });
});
