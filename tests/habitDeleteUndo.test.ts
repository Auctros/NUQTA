/**
 * Deleting a habit is destructive in two places at once: the habit goes, and every
 * goal that referenced it loses the link. Undo therefore has to restore both, or it
 * quietly leaves the goals in a state the person never chose.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { HabitDeleteSnapshot, useNuqtaStore } from '../src/store/nuqtaStore';

const S = () => useNuqtaStore.getState();

beforeEach(() => {
  localStorage.clear();
  S().initializeStore();
});

const seedHabitAndGoal = () => {
  S().createHabit({ name: 'Morning walk', category: 'health' } as any);
  const habit = S().habits[0];
  S().createGoal({ title: 'Health goal', linkedHabitIds: [habit.id] } as any);
  const goal = S().goals[0];
  return { habit, goal };
};

describe('habit delete — undo', () => {
  it('removes the habit and prunes its goal link on delete', () => {
    const { habit, goal } = seedHabitAndGoal();
    S().deleteHabit(habit.id);
    expect(S().habits).toHaveLength(0);
    expect(S().goals.find((g) => g.id === goal.id)!.linkedHabitIds).toEqual([]);
  });

  it('restores the habit and the pruned goal link on undo', () => {
    const { habit } = seedHabitAndGoal();
    const snapshot: HabitDeleteSnapshot = { habit, goals: S().goals };

    S().deleteHabit(habit.id);
    const restoredGoals = S().undoDeleteHabit(snapshot);

    expect(S().habits.map((h) => h.id)).toEqual([habit.id]);
    expect(S().goals[0].linkedHabitIds).toEqual([habit.id]);
    expect(restoredGoals).toBe(1);
  });

  it('does not duplicate a habit that already exists again', () => {
    const { habit } = seedHabitAndGoal();
    const snapshot: HabitDeleteSnapshot = { habit, goals: S().goals };

    // Undo is not offered twice, but a stale snapshot must still be harmless.
    expect(S().undoDeleteHabit(snapshot)).toBe(0);
    expect(S().habits.filter((h) => h.id === habit.id)).toHaveLength(1);
  });

  it('keeps links that were re-added after the delete', () => {
    const { habit, goal } = seedHabitAndGoal();
    const snapshot: HabitDeleteSnapshot = { habit, goals: S().goals };

    S().deleteHabit(habit.id);
    S().updateGoal(goal.id, { linkedHabitIds: [habit.id] } as any);

    S().undoDeleteHabit(snapshot);
    expect(S().goals[0].linkedHabitIds).toEqual([habit.id]);
  });
});
