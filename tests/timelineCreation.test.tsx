/**
 * Timeline creation and direct editing.
 *
 * The Timeline is a projection, not a second database. These tests create through
 * the rendered panel and then assert the canonical store, so a future refactor
 * cannot quietly introduce a Timeline-only record or bypass validation.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { TimelineWorkspace } from '../src/components/timeline/TimelineWorkspace';
import { useNuqtaStore } from '../src/store/nuqtaStore';
import { localDateKey } from '../src/lib/dateKey';

const S = () => useNuqtaStore.getState();

function dayKey(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return localDateKey(d);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-11T10:00:00'));
  localStorage.clear();
  S().initializeStore();
});

afterEach(() => {
  vi.useRealTimers();
});

const renderTimeline = async () => {
  await act(async () => {
    render(<TimelineWorkspace />);
  });
};

const openCreate = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'New item' }));
  });
};

describe('Timeline — unified creation writes canonical records', () => {
  it('creates a task in the Tasks store and shows it on the axis', async () => {
    await renderTimeline();
    await openCreate();

    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: 'Plan the launch' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Create$/ }));
    });

    const task = S().tasks.find((t) => t.title === 'Plan the launch');
    expect(task).toBeTruthy();
    expect(task!.scheduledDate).toBe(dayKey(0));
    expect(screen.getByRole('button', { name: /Plan the launch — planned/i })).toBeTruthy();
  });

  it('creates a goal with its real date range', async () => {
    await renderTimeline();
    await openCreate();

    fireEvent.click(screen.getByRole('tab', { name: 'Goal' }));
    fireEvent.change(screen.getByLabelText(/^Goal title/), { target: { value: 'Finish the portfolio' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Create$/ }));
    });

    const goal = S().goals.find((g) => g.title === 'Finish the portfolio');
    expect(goal).toBeTruthy();
    expect(goal!.startDate).toBe(dayKey(0));
    expect(screen.getByRole('button', { name: /Finish the portfolio — planned/i })).toBeTruthy();
  });

  it('creates a recurring habit once, then projects its occurrences into the window', async () => {
    await renderTimeline();
    await openCreate();

    fireEvent.click(screen.getByRole('tab', { name: 'Habit' }));
    fireEvent.change(screen.getByLabelText(/^Habit name/), { target: { value: 'Read daily' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Create$/ }));
    });

    expect(S().habits.filter((h) => h.name === 'Read daily')).toHaveLength(1);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Daily / weekly' }));
    });

    // The habit is one record; the occurrences are a projection for the visible window.
    expect(screen.getAllByRole('button', { name: /Read daily — planned/i }).length).toBeGreaterThan(0);
  });

  it('creates a project through the canonical project action', async () => {
    await renderTimeline();
    await openCreate();

    fireEvent.click(screen.getByRole('tab', { name: 'Project' }));
    fireEvent.change(screen.getByLabelText(/^Project name/), { target: { value: 'Launch the studio' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Create$/ }));
    });

    const project = S().projects.find((p) => p.title === 'Launch the studio');
    expect(project).toBeTruthy();
    expect(screen.getByRole('button', { name: /Launch the studio — planned/i })).toBeTruthy();
  });

  it('creates a milestone under a chosen goal', async () => {
    await act(async () => {
      S().createGoal({ title: 'Parent goal', startDate: dayKey(0), deadline: dayKey(20), keyResults: [] });
    });
    await renderTimeline();
    await openCreate();

    fireEvent.click(screen.getByRole('tab', { name: 'Milestone' }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Parent goal' }));
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Parent goal' }));
    fireEvent.change(screen.getByLabelText(/^Milestone title/), { target: { value: 'First checkpoint' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Create$/ }));
    });

    const goal = S().goals.find((g) => g.title === 'Parent goal')!;
    expect(goal.milestones?.some((m) => m.title === 'First checkpoint')).toBe(true);
    expect(screen.getByRole('button', { name: /First checkpoint — planned/i })).toBeTruthy();
  });
});

describe('Timeline — inspector edits the owning record', () => {
  it('renames a planned task through the inspector', async () => {
    await act(async () => {
      S().createTask({ title: 'Old title', scheduledDate: dayKey(0) });
    });
    await renderTimeline();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Old title — planned/i }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    });
    fireEvent.change(screen.getByDisplayValue('Old title'), { target: { value: 'New title' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
    });

    expect(S().tasks.some((task) => task.title === 'New title')).toBe(true);
    expect(S().tasks.some((task) => task.title === 'Old title')).toBe(false);
  });

  it('renders a connector for a real blockedBy relationship', async () => {
    await act(async () => {
      S().createTask({ title: 'Blocker', scheduledDate: dayKey(0) });
      const blocker = S().tasks[0];
      S().createTask({ title: 'Waiting', scheduledDate: dayKey(2) });
      const waiting = S().tasks[0];
      S().updateTask(waiting.id, { blockedBy: [blocker.id] });
    });
    await renderTimeline();

    expect(document.querySelector('.tl-dep-line')).toBeTruthy();
  });
});

describe('Timeline 2.0 — creation directly on the track', () => {
  const taskTrack = () => document.querySelector('.tl-lane-track[data-domain="tasks"]') as HTMLElement;

  it('opens a draft from a click on an empty lane and commits with Enter', async () => {
    await renderTimeline();
    fireEvent.click(taskTrack(), { clientX: 260, clientY: 20 });

    const input = screen.getByLabelText('New item title');
    fireEvent.change(input, { target: { value: 'Created on the track' } });
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
    });

    expect(S().tasks.some((task) => task.title === 'Created on the track')).toBe(true);
    expect(document.querySelector('.tl-draft')).toBeNull();
  });

  it('closes the draft on Escape without writing a record', async () => {
    await renderTimeline();
    fireEvent.click(taskTrack(), { clientX: 260, clientY: 20 });
    const input = screen.getByLabelText('New item title');
    fireEvent.change(input, { target: { value: 'Never mind' } });
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(S().tasks.some((task) => task.title === 'Never mind')).toBe(false);
    expect(document.querySelector('.tl-draft')).toBeNull();
  });

  it('keeps a typed draft while a modal is asking whether the tab can close', async () => {
    await renderTimeline();
    fireEvent.click(taskTrack(), { clientX: 260, clientY: 20 });
    const input = screen.getByLabelText('New item title');
    fireEvent.change(input, { target: { value: 'Keep this draft' } });

    const modal = document.createElement('div');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
    fireEvent.blur(input);

    expect(screen.getByLabelText('New item title')).toBeTruthy();
    expect(S().tasks.some((task) => task.title === 'Keep this draft')).toBe(false);

    modal.remove();
    fireEvent.blur(input);
    expect(S().tasks.some((task) => task.title === 'Keep this draft')).toBe(true);
  });

  it('offers lane actions from a context menu instead of hiding them behind the old modal', async () => {
    await renderTimeline();
    fireEvent.contextMenu(taskTrack(), { clientX: 300, clientY: 180 });

    expect(screen.getByRole('menu')).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /Add task here/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: /Add task here/ }));
    expect(screen.getByLabelText('New item title')).toBeTruthy();
  });
});

describe('Timeline 2.0 — direct manipulation of planned records', () => {
  it('moves a task one day from its context menu', async () => {
    await act(async () => {
      S().createTask({ title: 'Nudge me', scheduledDate: dayKey(0) });
    });
    await renderTimeline();

    fireEvent.contextMenu(screen.getByRole('button', { name: /Nudge me — planned/i }), {
      clientX: 320,
      clientY: 220
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Move one day later' }));
    });

    expect(S().tasks.find((task) => task.title === 'Nudge me')!.scheduledDate).toBe(dayKey(1));
  });

  it('moves a focused task with the arrow keys', async () => {
    await act(async () => {
      S().createTask({ title: 'Keyboard task', scheduledDate: dayKey(0) });
    });
    await renderTimeline();

    const item = screen.getByRole('button', { name: /Keyboard task — planned/i });
    await act(async () => {
      item.focus();
      fireEvent.keyDown(item, { key: 'ArrowRight' });
    });

    expect(S().tasks.find((task) => task.title === 'Keyboard task')!.scheduledDate).toBe(dayKey(1));
  });
});
