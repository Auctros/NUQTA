/**
 * Goal relationship UI — contextual linking, goal detail breakdown, and honest goal cards.
 *
 * Every test renders the real component over the real Zustand store so the assertions
 * cover the path a user actually takes: open the picker beside a source, search, link
 * (multi-goal), configure weight/mode/prior/scope, unlink, create-and-link, and watch
 * the goal's figures, groups and history change in place.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
// Completing tasks/habits fires confetti; jsdom has no canvas backend.
vi.mock('canvas-confetti', () => ({ default: () => {} }));
import { GoalLinkControl, getEntityGoalLinks, RelationshipConfigPanel } from '../src/components/GoalLinkControl';
import { GoalDetailModal } from '../src/components/GoalDetailModal';
import { GoalsView } from '../src/components/GoalsView';
import { useNuqtaStore } from '../src/store/nuqtaStore';
import { getActiveDialog, settleDialog } from '../src/components/ui/dialogController';
import { relationshipIdFor } from '../src/lib/goalRelationships';
import type { Goal, GoalEntityType, Habit, Task } from '../src/types';

const S = () => useNuqtaStore.getState();

// Role/name queries over the full goal modal walk a large DOM; give the heavier cases room
// under full-suite CPU contention without changing app behaviour.
vi.setConfig({ testTimeout: 20000 });

const flushExit = () => {
  act(() => {
    vi.advanceTimersByTime(1000);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-11T10:00:00Z'));
  localStorage.clear();
  let pending = getActiveDialog();
  while (pending) {
    settleDialog(pending.id, false);
    pending = getActiveDialog();
  }
  S().initializeStore();
});

afterEach(() => {
  // Settle any modal still registered so the next test starts with a clean overlay queue.
  let pending = getActiveDialog();
  while (pending) {
    settleDialog(pending.id, false);
    pending = getActiveDialog();
  }
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const freshGoal = (draft: Partial<Goal> = {}): Goal => {
  const before = new Set(S().goals.map((g) => g.id));
  S().createGoal({ title: 'Goal', category: 'personal', timeframe: 'quarterly', ...draft });
  const created = S().goals.find((g) => !before.has(g.id));
  if (!created) throw new Error('goal was not created');
  return created;
};

const liveGoal = (id: string): Goal => S().goals.find((g) => g.id === id)!;

const makeTask = (title: string): Task => {
  S().createTask({ title });
  const task = S().tasks.find((t) => t.title === title);
  if (!task) throw new Error(`task ${title} was not created`);
  return task;
};

const makeHabit = (name: string): Habit => {
  S().createHabit({ name });
  const habit = S().habits.find((h) => h.name === name);
  if (!habit) throw new Error(`habit ${name} was not created`);
  return habit;
};

const link = (goalId: string, entityType: GoalEntityType, entityId: string) => {
  const res = S().addGoalRelationship(goalId, { entityType, entityId });
  if (!res.ok) throw new Error(`link failed: ${res.error}`);
  return res.relationshipId!;
};

const openLinkDialogForTask = (task: Task, extra: Partial<React.ComponentProps<typeof GoalLinkControl>> = {}) => {
  render(
    <GoalLinkControl entityType="task" entityId={task.id} entityTitle={task.title} isAr={false} {...extra} />
  );
  fireEvent.click(screen.getByRole('button', { name: /Link task to a goal|Linked to \d+ goal/ }));
  return screen.getByRole('dialog');
};

// ---------------------------------------------------------------------------
// getEntityGoalLinks
// ---------------------------------------------------------------------------

describe('getEntityGoalLinks', () => {
  it('reads canonical relationships when present, including an explicit empty list', () => {
    const goal = freshGoal({ title: 'Canonical' });
    const task = makeTask('Work');
    const relId = link(goal.id, 'task', task.id);
    const links = getEntityGoalLinks(S().goals, 'task', task.id);
    expect(links).toHaveLength(1);
    expect(links[0].goal.id).toBe(goal.id);
    expect(links[0].backed).toBe(true);
    expect(links[0].relationship.id).toBe(relId);

    // `relationships: []` is authoritative — legacy arrays must not resurrect a link.
    S().updateGoal(goal.id, { linkedTaskIds: [task.id] });
    S().removeGoalRelationship(goal.id, relId);
    expect(getEntityGoalLinks(S().goals, 'task', task.id)).toEqual([]);
  });

  it('falls back to legacy arrays for pre-migration goals and to legacyGoalId for unmirrored sources', () => {
    const legacyGoal = {
      id: 'g-legacy',
      title: 'Legacy goal',
      category: 'personal',
      timeframe: 'quarterly',
      status: 'active',
      keyResults: [],
      linkedTaskIds: ['t-1'],
      createdAt: '2026-10-01T00:00:00.000Z'
    } as unknown as Goal;
    const other = freshGoal({ title: 'Other' });

    const fromArray = getEntityGoalLinks([legacyGoal], 'task', 't-1');
    expect(fromArray).toHaveLength(1);
    expect(fromArray[0].goal.id).toBe('g-legacy');
    expect(fromArray[0].backed).toBe(true);
    expect(fromArray[0].relationship).toMatchObject({ entityType: 'task', entityId: 't-1', weight: 1 });

    const fromReverse = getEntityGoalLinks([legacyGoal, other], 'task', 't-unmirrored', other.id);
    expect(fromReverse).toHaveLength(1);
    expect(fromReverse[0].goal.id).toBe(other.id);
    expect(fromReverse[0].backed).toBe(false);

    expect(getEntityGoalLinks([legacyGoal], 'task', '')).toEqual([]);
    expect(getEntityGoalLinks([legacyGoal], 'task', 'missing')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// GoalLinkControl — picker behaviour
// ---------------------------------------------------------------------------

describe('GoalLinkControl — opening, search and linkage state', () => {
  it('opens in place with a searchable goal list, status badges and linked-first ordering', () => {
    const linked = freshGoal({ title: 'Zeta linked goal', status: 'active' });
    freshGoal({ title: 'Alpha active goal', status: 'active' });
    freshGoal({ title: 'Mid paused goal', status: 'paused' });
    freshGoal({ title: 'Beta completed goal', status: 'completed' });
    const task = makeTask('Write the spec');
    link(linked.id, 'task', task.id);

    render(<GoalLinkControl entityType="task" entityId={task.id} entityTitle="Write the spec" isAr={false} />);
    const trigger = screen.getByRole('button', { name: 'Linked to 1 goal — manage links' });
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.textContent).toContain('1');

    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Link task to a goal' });
    expect(dialog.textContent).toContain('"Write the spec"');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const items = within(dialog).getAllByRole('listitem');
    // Linked goal first, then active → paused → completed.
    expect(items.map((li) => li.querySelector('span.font-semibold')?.textContent)).toEqual([
      'Zeta linked goal',
      'Alpha active goal',
      'Mid paused goal',
      'Beta completed goal'
    ]);
    expect(within(items[0]).getByRole('checkbox', { name: 'Unlink from Zeta linked goal' }).getAttribute('aria-checked')).toBe('true');
    expect(within(items[0]).getByText('Active')).toBeTruthy();
    expect(within(items[0]).getByText('1×')).toBeTruthy();
    expect(within(items[0]).getByText('Weighted')).toBeTruthy();
    expect(within(items[1]).getByRole('checkbox', { name: 'Link to Alpha active goal' }).getAttribute('aria-checked')).toBe('false');
    expect(within(items[2]).getByText('Paused')).toBeTruthy();
    expect(within(items[3]).getByText('Completed')).toBeTruthy();

    // Search narrows the list; a miss shows an empty state with a clear action.
    const search = within(dialog).getByRole('textbox', { name: 'Search goals' });
    fireEvent.change(search, { target: { value: 'alpha' } });
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(1);
    expect(within(dialog).getByText('Alpha active goal')).toBeTruthy();

    fireEvent.change(search, { target: { value: 'nothing matches this' } });
    expect(within(dialog).queryByRole('listitem')).toBeNull();
    expect(within(dialog).getByText('No goals match your search')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Clear search' }));
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(4);
  });

  it('shows an honest empty state with direct create-goal-and-link', () => {
    const task = makeTask('Solo task');
    render(<GoalLinkControl entityType="task" entityId={task.id} entityTitle="Solo task" isAr={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Link task to a goal' }));
    const dialog = screen.getByRole('dialog', { name: 'Link task to a goal' });
    expect(within(dialog).getByText('No goals yet')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Create a goal and link it' }));
    const titleInput = within(dialog).getByLabelText('New goal title');
    fireEvent.change(titleInput, { target: { value: 'Run a marathon' } });
    fireEvent.change(within(dialog).getByLabelText('Goal category'), { target: { value: 'health' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create & link' }));

    const created = S().goals.find((g) => g.title === 'Run a marathon')!;
    expect(created).toBeDefined();
    expect(created.category).toBe('health');
    expect(created.relationships).toHaveLength(1);
    expect(created.relationships![0]).toMatchObject({ entityType: 'task', entityId: task.id });
    expect(S().tasks.find((t) => t.id === task.id)).toBeDefined();

    // Immediate visible saved confirmation in a polite status region, plus the new row.
    const status = within(dialog).getByRole('status');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.textContent).toContain('Saved — created "Run a marathon" and linked this item.');
    expect(within(dialog).getByRole('checkbox', { name: 'Unlink from Run a marathon' }).getAttribute('aria-checked')).toBe('true');
    // The form closed after creating.
    expect(within(dialog).queryByLabelText('New goal title')).toBeNull();
    // The trigger badge reflects the new count.
    expect(screen.getByRole('button', { name: 'Linked to 1 goal — manage links' }).textContent).toContain('1');
  });

  it('links one source to multiple goals with independent weights, persists confirmation, and shows links on reopen', () => {
    const g1 = freshGoal({ title: 'Goal one' });
    const g2 = freshGoal({ title: 'Goal two' });
    const task = makeTask('Shared task');
    const dialog = openLinkDialogForTask(task);

    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Link to Goal one' }));
    let status = within(dialog).getByRole('status');
    expect(status.textContent).toContain('Saved — linked to "Goal one".');
    expect(within(dialog).getByRole('checkbox', { name: 'Unlink from Goal one' }).getAttribute('aria-checked')).toBe('true');

    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Link to Goal two' }));
    status = within(dialog).getByRole('status');
    expect(status.textContent).toContain('Saved — linked to "Goal two".');

    expect(liveGoal(g1.id).relationships).toHaveLength(1);
    expect(liveGoal(g2.id).relationships).toHaveLength(1);
    expect(liveGoal(g1.id).relationships![0].id).toBe(relationshipIdFor(g1.id, 'task', task.id));
    expect(liveGoal(g2.id).relationships![0].id).toBe(relationshipIdFor(g2.id, 'task', task.id));
    // The source itself is untouched; linking is a relationship, not a copy.
    expect(S().tasks.filter((t) => t.title === 'Shared task')).toHaveLength(1);

    // Close and reopen: the same selections are shown.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    flushExit();
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Linked to 2 goals — manage links' }));
    const reopened = screen.getByRole('dialog', { name: 'Link task to a goal' });
    expect(within(reopened).getByRole('checkbox', { name: 'Unlink from Goal one' }).getAttribute('aria-checked')).toBe('true');
    expect(within(reopened).getByRole('checkbox', { name: 'Unlink from Goal two' }).getAttribute('aria-checked')).toBe('true');
    expect(within(reopened).getByText(/Currently linked to 2 goals/)).toBeTruthy();

    // Unlinking one goal leaves the other relationship and the source intact.
    fireEvent.click(within(reopened).getByRole('checkbox', { name: 'Unlink from Goal one' }));
    const unlinkStatus = within(reopened).getByRole('status');
    expect(unlinkStatus.textContent).toContain('Saved — unlinked from "Goal one".');
    expect(liveGoal(g1.id).relationships).toEqual([]);
    expect(liveGoal(g2.id).relationships).toHaveLength(1);
    expect(S().tasks.find((t) => t.id === task.id)).toBeDefined();
    expect(liveGoal(g1.id).progressHistory![0]).toMatchObject({ type: 'relationship_removed' });
    expect(liveGoal(g2.id).progressHistory![0]).toMatchObject({ type: 'relationship_added' });
    // The trigger (a sibling of the dialog) reflects the remaining count.
    expect(screen.getByRole('button', { name: 'Linked to 1 goal — manage links' }).textContent).toContain('1');
  });

  it('re-renders the picker when the same source is linked elsewhere while the dialog stays open', () => {
    const goal = freshGoal({ title: 'Shared goal' });
    const other = freshGoal({ title: 'Other goal' });
    const task = makeTask('Task');
    const dialog = openLinkDialogForTask(task);
    expect(within(dialog).getByRole('checkbox', { name: 'Link to Shared goal' }).getAttribute('aria-checked')).toBe('false');

    // Another surface (e.g. the goal page) links the same source while this picker is open.
    let relId = '';
    act(() => {
      relId = link(goal.id, 'task', task.id);
    });
    // The open dialog reads the same canonical store and flips to "linked" without a refresh.
    expect(within(dialog).getByRole('checkbox', { name: 'Unlink from Shared goal' }).getAttribute('aria-checked')).toBe('true');
    expect(relId).toBe(relationshipIdFor(goal.id, 'task', task.id));
    expect(liveGoal(goal.id).relationships).toHaveLength(1);
    expect(liveGoal(goal.id).progressHistory).toHaveLength(1);
    expect(within(dialog).getByRole('checkbox', { name: 'Link to Other goal' }).getAttribute('aria-checked')).toBe('false');
  });

  it('offers Open goal for a linked goal and closes the picker first', () => {
    const goal = freshGoal({ title: 'Openable goal' });
    const task = makeTask('Task');
    link(goal.id, 'task', task.id);
    const onOpenGoal = vi.fn();

    const dialog = openLinkDialogForTask(task, { variant: 'button', onOpenGoal });
    const trigger = screen.getByRole('button', { name: 'Linked to 1 goal — manage links' });
    expect(trigger.textContent).toContain('1 linked goal');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Open goal' }));
    flushExit();
    expect(onOpenGoal).toHaveBeenCalledWith(goal.id);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows links from pre-migration goal arrays and unlinks them through canonical actions', () => {
    // A goal with no `relationships` (pre-migration record) lists the task in legacy ids.
    const legacyGoal = {
      id: 'g-legacy',
      title: 'Legacy goal',
      category: 'personal',
      timeframe: 'quarterly',
      status: 'active',
      keyResults: [],
      linkedTaskIds: ['t-legacy'],
      createdAt: '2026-10-01T00:00:00.000Z'
    } as unknown as Goal;
    useNuqtaStore.setState({
      goals: [legacyGoal],
      tasks: [{ ...makeTask('Legacy task'), id: 't-legacy', linkedGoalId: 'g-legacy' }]
    });

    render(<GoalLinkControl entityType="task" entityId="t-legacy" entityTitle="Legacy task" isAr={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Linked to 1 goal — manage links' }));
    const dialog = screen.getByRole('dialog', { name: 'Link task to a goal' });
    expect(within(dialog).getByText('Legacy goal')).toBeTruthy();
    expect(within(dialog).getByRole('checkbox', { name: 'Unlink from Legacy goal' }).getAttribute('aria-checked')).toBe('true');

    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Unlink from Legacy goal' }));
    const goal = liveGoal('g-legacy');
    expect(goal.relationships).toEqual([]);
    expect(goal.linkedTaskIds).toEqual([]);
    expect(S().tasks.find((t) => t.id === 't-legacy')).toBeDefined();
    expect(goal.progressHistory![0]).toMatchObject({ type: 'relationship_removed' });
    expect(within(dialog).getByRole('checkbox', { name: 'Link to Legacy goal' }).getAttribute('aria-checked')).toBe('false');
    expect(within(dialog).queryByText('Legacy link')).toBeNull();
  });

  it('shows a reverse-only legacy link as "Legacy link" and unlinks it', () => {
    // The source carries `linkedGoalId`, but the goal has neither a canonical relationship
    // nor the task in its legacy list (the oldest kind of link).
    const goal = freshGoal({ title: 'Reverse goal' });
    const task = makeTask('Reverse task');
    useNuqtaStore.setState({
      tasks: S().tasks.map((t) => (t.id === task.id ? { ...t, linkedGoalId: goal.id } : t))
    });
    const renderControl = (legacyGoalId: string | undefined) => (
      <GoalLinkControl
        entityType="task"
        entityId={task.id}
        entityTitle={task.title}
        isAr={false}
        legacyGoalId={legacyGoalId}
      />
    );
    const { rerender } = render(renderControl(goal.id));
    fireEvent.click(screen.getByRole('button', { name: 'Linked to 1 goal — manage links' }));
    let dialog = screen.getByRole('dialog', { name: 'Link task to a goal' });
    expect(within(dialog).getByText('Legacy link')).toBeTruthy();
    expect(within(dialog).getByRole('checkbox', { name: 'Unlink from Reverse goal' }).getAttribute('aria-checked')).toBe('true');

    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Unlink from Reverse goal' }));
    const stored = liveGoal(goal.id);
    expect(stored.relationships).toEqual([]);
    expect(S().tasks.find((t) => t.id === task.id)).toBeDefined();
    // Unlinking records exactly one removal; materialising the legacy link is silent
    // bookkeeping, not a fabricated "added" event.
    expect((stored.progressHistory ?? []).map((e) => e.type)).toEqual(['relationship_removed']);

    // In the app the prop comes from the live source record, whose legacy reverse field
    // canonical actions have now cleared. Re-render with that live value.
    expect(S().tasks.find((t) => t.id === task.id)!.linkedGoalId).toBeUndefined();
    rerender(renderControl(undefined));
    dialog = screen.getByRole('dialog', { name: 'Link task to a goal' });
    expect(within(dialog).queryByText('Legacy link')).toBeNull();
    expect(within(dialog).getByRole('checkbox', { name: 'Link to Reverse goal' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('button', { name: 'Link task to a goal' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('renders in Arabic with localized trigger, dialog, search and confirmation', () => {
    const goal = freshGoal({ title: 'هدف القراءة' });
    const task = makeTask('قراءة فصل');
    render(<GoalLinkControl entityType="task" entityId={task.id} entityTitle="قراءة فصل" isAr />);
    fireEvent.click(screen.getByRole('button', { name: 'ربط مهمة بهدف' }));
    const dialog = screen.getByRole('dialog', { name: 'ربط مهمة بهدف' });
    expect(within(dialog).getByRole('textbox', { name: 'بحث في الأهداف' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'ربط بـ هدف القراءة' }));
    expect(within(dialog).getByRole('status').textContent).toContain('تم الحفظ — رُبط بـ "هدف القراءة".');
    expect(liveGoal(goal.id).relationships).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// RelationshipConfigPanel (through GoalLinkControl)
// ---------------------------------------------------------------------------

describe('GoalLinkControl — in-place link configuration', () => {
  const setup = () => {
    const goal = freshGoal({ title: 'Configurable goal' });
    const task = makeTask('Config task');
    link(goal.id, 'task', task.id);
    const dialog = openLinkDialogForTask(task);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Link settings' }));
    return { goal, task, dialog };
  };

  it('expands and commits weight, contribution mode, inclusion and prior-progress policy', () => {
    const { goal, dialog } = setup();
    const weightInput = within(dialog).getByLabelText('Link weight');
    expect((weightInput as HTMLInputElement).value).toBe('1');

    // Weight: valid edit saves and appends a truthful event.
    fireEvent.change(weightInput, { target: { value: '2.5' } });
    fireEvent.blur(weightInput);
    let rel = liveGoal(goal.id).relationships![0];
    expect(rel.weight).toBe(2.5);
    expect(within(dialog).getByRole('status').textContent).toContain('Saved — Weight 2.5× on "Configurable goal".');
    expect(liveGoal(goal.id).progressHistory![0]).toMatchObject({ type: 'relationship_updated' });
    expect(liveGoal(goal.id).progressHistory![0].summaryEn).toContain('weight 2.5×');

    // Invalid weight is rejected with a visible error and no mutation.
    const eventsBefore = liveGoal(goal.id).progressHistory!.length;
    fireEvent.change(weightInput, { target: { value: '0' } });
    fireEvent.blur(weightInput);
    expect(within(dialog).getByRole('alert').textContent).toBe('Weight must be a number between 0.1 and 10.');
    expect(liveGoal(goal.id).relationships![0].weight).toBe(2.5);
    expect(liveGoal(goal.id).progressHistory).toHaveLength(eventsBefore);

    fireEvent.change(weightInput, { target: { value: '11' } });
    fireEvent.keyDown(weightInput, { key: 'Enter' });
    expect(within(dialog).getByRole('alert').textContent).toBe('Weight must be a number between 0.1 and 10.');
    expect(liveGoal(goal.id).relationships![0].weight).toBe(2.5);

    // Contribution mode toggle.
    const weightedBtn = within(dialog).getByRole('button', { name: 'Weighted' });
    const infoBtn = within(dialog).getByRole('button', { name: 'Informational' });
    expect(weightedBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(infoBtn);
    expect(infoBtn.getAttribute('aria-pressed')).toBe('true');
    expect(weightedBtn.getAttribute('aria-pressed')).toBe('false');
    rel = liveGoal(goal.id).relationships![0];
    expect(rel.contributionMode).toBe('informational');
    expect(within(dialog).getByRole('status').textContent).toContain('Saved — Informational mode saved on "Configurable goal".');
    // The list badge reflects the canonical record immediately.
    expect(within(dialog).getByText('Informational', { selector: 'span' })).toBeTruthy();
    fireEvent.click(weightedBtn);
    expect(liveGoal(goal.id).relationships![0].contributionMode).toBe('weighted');

    // Exclusion toggle.
    const included = within(dialog).getByRole('checkbox', { name: 'Include this link in progress' });
    expect(included.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(included);
    expect(liveGoal(goal.id).relationships![0].included).toBe(false);
    expect(within(dialog).getByRole('status').textContent).toContain('Saved — Excluded from progress on "Configurable goal".');
    expect(within(dialog).getByText('Excluded')).toBeTruthy();

    // Prior progress toggle.
    const prior = within(dialog).getByRole('checkbox', { name: 'Count progress completed before linking' });
    expect(prior.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(prior);
    expect(liveGoal(goal.id).relationships![0].includePriorProgress).toBe(false);
    expect(within(dialog).getByRole('status').textContent).toContain('Saved — Only progress after linking on "Configurable goal".');
    expect(within(dialog).getByText('After linking only')).toBeTruthy();
  });

  it('commits an optional scope note through the same canonical action and trims whitespace', () => {
    const { goal, dialog } = setup();
    const note = within(dialog).getByLabelText('Scope note');
    fireEvent.change(note, { target: { value: '  phase two only  ' } });
    fireEvent.blur(note);
    expect(liveGoal(goal.id).relationships![0].scope).toEqual({ note: 'phase two only' });
    expect(within(dialog).getByRole('status').textContent).toContain('Saved — Scope saved on "Configurable goal".');
    expect(liveGoal(goal.id).progressHistory![0].type).toBe('relationship_updated');

    // Clearing the note removes the scope object entirely.
    fireEvent.change(note, { target: { value: '   ' } });
    fireEvent.keyDown(note, { key: 'Enter' });
    expect(liveGoal(goal.id).relationships![0].scope).toBeUndefined();
    expect(liveGoal(goal.id).progressHistory![0].type).toBe('relationship_updated');
  });

  it('renders the standalone panel with Arabic labels and the base-weight explanation', () => {
    const goal = freshGoal({ title: 'هدف' });
    const task = makeTask('مهمة');
    const relId = link(goal.id, 'task', task.id);
    const onSaved = vi.fn();
    render(
      <RelationshipConfigPanel
        goal={liveGoal(goal.id)}
        relationship={liveGoal(goal.id).relationships![0]}
        isAr
        onSaved={onSaved}
      />
    );
    expect(screen.getByLabelText('وزن الارتباط')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'مرجّح' }).getAttribute('aria-pressed')).toBe('true');
    const weight = screen.getByLabelText('وزن الارتباط');
    fireEvent.change(weight, { target: { value: '3' } });
    fireEvent.blur(weight);
    expect(onSaved).toHaveBeenCalledWith('الوزن 3×');
    expect(liveGoal(goal.id).relationships!.find((r) => r.id === relId)!.weight).toBe(3);

    fireEvent.change(weight, { target: { value: '-1' } });
    fireEvent.blur(weight);
    expect(screen.getByRole('alert').textContent).toBe('يجب أن يكون الوزن رقماً بين 0.1 و10.');
    expect(liveGoal(goal.id).relationships!.find((r) => r.id === relId)!.weight).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// GoalDetailModal — overall progress, modes, linked work, history
// ---------------------------------------------------------------------------

describe('GoalDetailModal — honest empty state and progress modes', () => {
  it('shows — and an explanation instead of 0% before any measurable plan exists', () => {
    const goal = freshGoal({ title: 'Blank goal' });
    render(<GoalDetailModal goal={goal} onClose={vi.fn()} onEditGoal={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Blank goal' });

    expect(dialog.querySelector('span[aria-live="polite"]')?.textContent).toBe('—');
    expect(within(dialog).getByText('No measurable plan or evidence yet')).toBeTruthy();
    expect(within(dialog).getByText(/0% is not shown as if work had started/)).toBeTruthy();

    // Mode buttons are a labelled pressable group; automatic is active by default.
    const group = within(dialog).getByRole('group', { name: 'Progress mode' });
    const auto = within(group).getByRole('button', { name: 'Automatic' });
    const manual = within(group).getByRole('button', { name: 'Manual' });
    const hybrid = within(group).getByRole('button', { name: 'Hybrid' });
    expect(auto.getAttribute('aria-pressed')).toBe('true');
    expect(manual.getAttribute('aria-pressed')).toBe('false');
    expect(hybrid.getAttribute('aria-pressed')).toBe('false');
    expect(within(dialog).getByText('Derived from real records only.')).toBeTruthy();

    // Empty linked work tab with an honest message.
    expect(within(dialog).getByRole('tab', { name: 'Linked Work (0)' }).getAttribute('aria-selected')).toBe('true');
    expect(within(dialog).getByText('No work linked to this goal yet')).toBeTruthy();
    expect(within(dialog).getByRole('tab', { name: 'Key Results (0)' })).toBeTruthy();
    expect(within(dialog).getByRole('tab', { name: 'Milestones (0)' })).toBeTruthy();

    // Timeline: no fabricated history.
    fireEvent.click(within(dialog).getByRole('tab', { name: /History & Timeline/ }));
    expect(within(dialog).getByText('Goal history')).toBeTruthy();
    expect(within(dialog).getByText('No history events recorded yet. Events are never backfilled for old records.')).toBeTruthy();
    expect(dialog.querySelector('span[aria-live="polite"]')?.textContent).toBe('—');
  });

  it('switches auto → manual → hybrid, validates manual entry, and clears back to the empty state', () => {
    const goal = freshGoal({ title: 'Mode goal' });
    render(<GoalDetailModal goal={goal} onClose={vi.fn()} onEditGoal={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Mode goal' });
    const overall = () => dialog.querySelector('span[aria-live="polite"]')?.textContent;

    // Manual mode without a number still refuses to invent progress.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Manual' }));
    expect(liveGoal(goal.id).progressMode).toBe('manual');
    expect(within(dialog).getByRole('button', { name: 'Manual' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(dialog).getByText('Manual mode shows no progress until you enter a manual percentage.')).toBeTruthy();
    expect(overall()).toBe('—');

    const manualInput = within(dialog).getByLabelText('Manual progress percentage');
    fireEvent.change(manualInput, { target: { value: '150' } });
    fireEvent.blur(manualInput);
    expect(within(dialog).getByRole('alert').textContent).toBe('Enter a percentage between 0 and 100.');
    expect(liveGoal(goal.id).manualProgressPercent).toBeUndefined();

    fireEvent.change(manualInput, { target: { value: '40' } });
    fireEvent.blur(manualInput);
    expect(liveGoal(goal.id).manualProgressPercent).toBe(40);
    expect(overall()).toBe('40%');
    expect(within(dialog).queryByRole('alert')).toBeNull();
    // History logs the truthful manual change and mode switch.
    const types = liveGoal(goal.id).progressHistory!.map((e) => e.type);
    expect(types).toContain('progress_mode_changed');
    expect(types).toContain('manual_progress_changed');
    expect(within(dialog).getByText('Uses only your manual percentage; automatic estimates never overwrite it.')).toBeTruthy();

    // Hybrid reveals the share input and reports the blend.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hybrid' }));
    expect(liveGoal(goal.id).progressMode).toBe('hybrid');
    const share = within(dialog).getByLabelText('Manual progress share');
    expect((share as HTMLInputElement).value).toBe('50');
    expect(within(dialog).getByText(/No automatic progress is available yet, so the manual value is used alone\./)).toBeTruthy();
    expect(overall()).toBe('40%');

    fireEvent.change(share, { target: { value: '25' } });
    fireEvent.blur(share);
    expect(liveGoal(goal.id).manualWeight).toBe(0.25);
    expect(liveGoal(goal.id).progressHistory![0]).toMatchObject({ type: 'manual_weight_changed' });
    // Flipping back to automatic restores the computed (empty) state without erasing manual data.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Automatic' }));
    expect(liveGoal(goal.id).progressMode).toBe('auto');
    expect(liveGoal(goal.id).manualProgressPercent).toBe(40);
    expect(overall()).toBe('—');
    expect(within(dialog).getByText('No measurable plan or evidence yet')).toBeTruthy();

    // Manual + Clear manual.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Manual' }));
    expect(overall()).toBe('40%');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Clear manual' }));
    expect(liveGoal(goal.id).manualProgressPercent).toBeUndefined();
    expect(overall()).toBe('—');
    expect(within(dialog).getByText('No measurable plan or evidence yet')).toBeTruthy();
  });
});

describe('GoalDetailModal — linked work groups, live recomputation, configuration and history', () => {
  const setup = () => {
    const goal = freshGoal({ title: 'Ship feature' });
    const done = makeTask('Write report');
    const open = makeTask('Review report');
    S().toggleTaskStatus(done.id);
    link(goal.id, 'task', done.id);
    link(goal.id, 'task', open.id);
    render(<GoalDetailModal goal={goal} onClose={vi.fn()} onEditGoal={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Ship feature' });
    return { goal, done, open, dialog };
  };

  it('groups linked work by entity, explains each item, and recomputes immediately when a source changes', () => {
    const { goal, done, open, dialog } = setup();
    const overall = () => dialog.querySelector('span[aria-live="polite"]')?.textContent;

    expect(overall()).toBe('50%');
    expect(within(dialog).getByRole('tab', { name: 'Linked Work (2)' }).getAttribute('aria-selected')).toBe('true');

    // Grouped heading with counts.
    const heading = within(dialog).getByRole('heading', { name: /Tasks/ });
    expect(heading.textContent).toContain('Tasks');
    expect(heading.textContent).toContain('(2)');
    expect(within(dialog).getByText('2 contributing · avg 50%')).toBeTruthy();

    // Each item: explanation, weight arithmetic, points and share.
    const doneArticle = within(dialog).getByText('Write report').closest('article')!;
    const openArticle = within(dialog).getByText('Review report').closest('article')!;
    expect(doneArticle.textContent).toContain('Task completed on 2026-11-11');
    expect(doneArticle.textContent).toContain('Subtasks are not counted separately.');
    expect(doneArticle.textContent).toContain('100%');
    // weightedPoints = effectiveWeight × progressPercent; channelShare = weight / total weight.
    expect(doneArticle.textContent).toContain('100 pts · 50% of execution');
    expect(doneArticle.textContent).toContain('Weight: base 1 × configured 1 = 1');
    expect(openArticle.textContent).toContain('Task is still open (0%).');
    expect(openArticle.textContent).toContain('0 pts · 50% of execution');

    // Channels: execution = 50%, others have no data; overlapping-free explanation is shown.
    expect(within(dialog).getByText('Execution')).toBeTruthy();
    expect(within(dialog).getByText('2 sources · channel weight 1× (equal across channels)')).toBeTruthy();
    expect(within(dialog).getAllByText('No sources in this channel')).toHaveLength(2);
    expect(within(dialog).getByText(/Automatic progress is a weighted average P = Σ\(wᵢ·pᵢ\) \/ Σwᵢ/)).toBeTruthy();
    expect(within(dialog).getByText(/Raw automatic progress: 50%\./)).toBeTruthy();

    // Completing the open task in the source updates the open modal live — no refresh.
    act(() => {
      S().toggleTaskStatus(open.id);
    });
    expect(overall()).toBe('100%');
    expect(within(openArticle).getByText('Task completed on 2026-11-11. Subtasks are not counted separately.')).toBeTruthy();
    expect(within(dialog).getByText('2 contributing · avg 100%')).toBeTruthy();
    // The modal edits the store, never the snapshot it was rendered with.
    expect(goal.relationships ?? []).toHaveLength(0);
    expect(liveGoal(goal.id).relationships).toHaveLength(2);

    // Reopening the first task lowers progress and is reflected in its explanation.
    act(() => {
      S().toggleTaskStatus(done.id);
    });
    expect(overall()).toBe('50%');
    expect(within(dialog).getByText('Task is still open (0%). Subtasks never double-count: the task itself is the unit.')).toBeTruthy();
  });

  it('links existing work and creates a new linked task/habit from the goal modal', () => {
    const goal = freshGoal({ title: 'Grow goal' });
    const existing = makeTask('Existing open task');
    render(<GoalDetailModal goal={goal} onClose={vi.fn()} onEditGoal={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Grow goal' });
    const overall = () => dialog.querySelector('span[aria-live="polite"]')?.textContent;

    // Nothing measurable yet; the Link action is disabled until a candidate is chosen.
    expect(overall()).toBe('—');
    const linkBtn = within(dialog).getByRole('button', { name: '+ Link' });
    expect(linkBtn.hasAttribute('disabled')).toBe(true);

    // Pick the existing task from the custom listbox (portalled to document.body).
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Choose an item to link' }));
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Task · Existing open task' }));
    flushExit();
    expect(within(dialog).getByRole('button', { name: '+ Link' }).hasAttribute('disabled')).toBe(false);

    fireEvent.click(within(dialog).getByRole('button', { name: '+ Link' }));
    const status = within(dialog).getByRole('status');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.textContent).toContain('Saved — linked "Task · Existing open task" at 1× (counts prior progress).');
    expect(liveGoal(goal.id).relationships).toHaveLength(1);
    expect(liveGoal(goal.id).relationships![0]).toMatchObject({
      entityType: 'task',
      entityId: existing.id,
      weight: 1,
      includePriorProgress: true
    });
    expect(overall()).toBe('0%'); // an open task is a real 0%, not missing data.
    expect(dialog.querySelector('span[aria-live="polite"]')?.textContent).toBe('0%');
    expect(within(dialog).getByRole('heading', { name: /Tasks/ }).textContent).toContain('(1)');
    // The candidate disappears from the unlinked picker once linked.
    const picker = within(dialog).queryByRole('combobox', { name: 'Choose an item to link' });
    expect(picker).toBeNull();

    // Quick-create a task that is linked to this goal immediately.
    fireEvent.click(within(dialog).getByRole('button', { name: '+ New task' }));
    fireEvent.change(within(dialog).getByLabelText('New task title'), { target: { value: 'Fresh linked task' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add & link' }));
    const createdTask = S().tasks.find((t) => t.title === 'Fresh linked task')!;
    expect(createdTask).toBeDefined();
    expect(createdTask.linkedGoalId).toBe(goal.id);
    expect(liveGoal(goal.id).relationships!.map((r) => r.entityId)).toContain(createdTask.id);
    expect(within(dialog).getByRole('status').textContent).toContain('Task created and linked to this goal.');
    expect(within(dialog).getByText('Fresh linked task')).toBeTruthy();
    expect(overall()).toBe('0%'); // two open tasks at 0.
    expect(within(dialog).getByRole('tab', { name: 'Linked Work (2)' })).toBeTruthy();

    // Quick-create a habit too (default priority/date are applied by the handler).
    fireEvent.click(within(dialog).getByRole('button', { name: '+ New habit' }));
    fireEvent.change(within(dialog).getByLabelText('New habit name'), { target: { value: 'Evening stretch' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add & link' }));
    const createdHabit = S().habits.find((h) => h.name === 'Evening stretch')!;
    expect(createdHabit).toBeDefined();
    expect(createdHabit.linkedGoalId).toBe(goal.id);
    expect(liveGoal(goal.id).relationships!.some((r) => r.entityType === 'habit' && r.entityId === createdHabit.id)).toBe(true);
    expect(within(dialog).getByRole('status').textContent).toContain('Habit created and linked to this goal.');
    expect(within(dialog).getByRole('heading', { name: /Habits/ }).textContent).toContain('(1)');
    expect(within(dialog).getByRole('heading', { name: /Tasks/ }).textContent).toContain('(2)');
    expect(overall()).toBe('0%'); // execution 0% and consistency 0% → average 0%, but data exists.
    expect(within(dialog).queryByText('No measurable plan or evidence yet')).toBeNull();
  });

  it('configures a link inline (weight/mode/inclusion/scope) and unlinks without deleting the source', () => {
    const { goal, done, open, dialog } = setup();
    const overall = () => dialog.querySelector('span[aria-live="polite"]')?.textContent;
    const openArticle = () => within(dialog).getByText('Review report').closest('article')!;

    fireEvent.click(within(openArticle()).getByRole('button', { name: 'Configure link' }));
    const weight = within(openArticle()).getByLabelText('Link weight');
    fireEvent.change(weight, { target: { value: '3' } });
    fireEvent.blur(weight);

    // Weighted: 1×100 + 3×0 over 4 → 25%.
    expect(overall()).toBe('25%');
    expect(liveGoal(goal.id).progressHistory![0]).toMatchObject({ type: 'relationship_updated' });
    const status = within(dialog).getByRole('status');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.textContent).toContain('Saved — Weight 3×');
    expect(within(openArticle()).getByText(/Weight: base 1 × configured 3 = 3/)).toBeTruthy();

    // Switching to informational removes it from the arithmetic but keeps it visible.
    fireEvent.click(within(openArticle()).getByRole('button', { name: 'Informational' }));
    expect(overall()).toBe('100%');
    expect(within(openArticle()).getAllByText('Informational').length).toBeGreaterThan(0);
    expect(openArticle().textContent).toContain('Not counted');

    // Back to weighted, then exclude from progress.
    fireEvent.click(within(openArticle()).getByRole('button', { name: 'Weighted' }));
    expect(overall()).toBe('25%');
    fireEvent.click(within(openArticle()).getByRole('checkbox', { name: 'Include this link in progress' }));
    expect(overall()).toBe('100%');
    // The status badge and the "Excluded" chip both state the exclusion.
    expect(within(openArticle()).getAllByText('Excluded').length).toBeGreaterThanOrEqual(1);
    expect(within(openArticle()).getByText('Not counted')).toBeTruthy();

    // Scope note appears as a chip on the item.
    const note = within(openArticle()).getByLabelText('Scope note');
    fireEvent.change(note, { target: { value: 'final week only' } });
    fireEvent.blur(note);
    expect(within(openArticle()).getByText('final week only')).toBeTruthy();
    expect(liveGoal(goal.id).relationships!.find((r) => r.entityId === open.id)!.scope).toEqual({ note: 'final week only' });

    // No-op edit reports nothing new and adds no event.
    const eventsBefore = liveGoal(goal.id).progressHistory!.length;
    fireEvent.click(within(openArticle()).getByRole('button', { name: 'Hide settings' }));
    expect(within(openArticle()).queryByLabelText('Link weight')).toBeNull();
    expect(liveGoal(goal.id).progressHistory).toHaveLength(eventsBefore);

    // Unlink removes only the relationship; the task remains a real record.
    fireEvent.click(within(openArticle()).getByRole('button', { name: 'Unlink' }));
    expect(liveGoal(goal.id).relationships!.map((r) => r.entityId)).toEqual([done.id]);
    expect(S().tasks.find((t) => t.id === open.id)).toBeDefined();
    expect(within(dialog).getByRole('status').textContent).toContain(
      'Saved — unlinked "Review report". The source record was not deleted.'
    );
    expect(within(dialog).queryByText('Review report')).toBeNull();
    expect(overall()).toBe('100%');
    expect(within(dialog).getByRole('tab', { name: 'Linked Work (1)' })).toBeTruthy();
  });

  it('shows persisted history events and contribution audit trail on the timeline tab', () => {
    const { goal, open, dialog } = setup();
    act(() => {
      S().updateGoalRelationship(goal.id, relationshipIdFor(goal.id, 'task', open.id), { weight: 2 });
    });
    // Also create a manual-mode event after the relationship edits.
    act(() => {
      S().setGoalManualProgress(goal.id, 33);
    });

    fireEvent.click(within(dialog).getByRole('tab', { name: /History & Timeline/ }));
    expect(within(dialog).getByRole('tab', { name: /History & Timeline/ }).getAttribute('aria-selected')).toBe('true');
    expect(within(dialog).getByText('Goal history')).toBeTruthy();

    const historyItems = within(dialog).getAllByRole('listitem');
    const summaries = historyItems.map((li) => li.textContent ?? '');
    expect(summaries.some((t) => t.includes('Manual progress set to 33%'))).toBe(true);
    expect(summaries.some((t) => t.includes('Link updated for Review report: weight 2×'))).toBe(true);
    expect(summaries.some((t) => t.includes('Linked task: Write report'))).toBe(true);
    // Mode and raw progress shown honestly in the pacing card.
    expect(within(dialog).getByText('Mode: Automatic')).toBeTruthy();
    // Contribution audit trail sits below the persisted history.
    expect(within(dialog).getByText('Activity Contribution Audit Trail')).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// GoalsView — honest cards
// ---------------------------------------------------------------------------

describe('GoalsView — goal cards show honest empty state, mode and real channel figures', () => {
  it('shows — with an explicit explanation for a goal with no plan or evidence', () => {
    freshGoal({ title: 'Blank goal' });
    render(<GoalsView />);
    const card = screen.getByText('Blank goal').closest('article')!;
    expect(within(card).getByLabelText('Overall progress').textContent).toBe('—');
    expect(within(card).getByText('Auto')).toBeTruthy();
    expect(
      within(card).getByText('No plan or evidence yet — add Key Results or milestones, or link real work.')
    ).toBeTruthy();
    expect(within(card).queryByText('Execution: 0%')).toBeNull();
    expect(within(card).queryByText('Outcome: 0%')).toBeNull();
  });

  it('shows real channel percentages for linked work and a measured overall figure', () => {
    const goal = freshGoal({ title: 'Launch goal' });
    const done = makeTask('Done task');
    const open = makeTask('Open task');
    S().toggleTaskStatus(done.id);
    link(goal.id, 'task', done.id);
    link(goal.id, 'task', open.id);

    render(<GoalsView />);
    const card = screen.getByText('Launch goal').closest('article')!;
    expect(within(card).getByLabelText('Overall progress').textContent).toBe('50%');
    expect(within(card).getByText('Auto')).toBeTruthy();
    expect(within(card).getByText('Outcome: —')).toBeTruthy();
    expect(within(card).getByText('Execution: 50%')).toBeTruthy();
    expect(within(card).queryByText(/no measurable data yet/)).toBeNull();
  });

  it('shows the linked-work-without-measurable-data message instead of 0%', () => {
    const goal = freshGoal({ title: 'Idle project goal' });
    const project = S().createProject({ title: 'Empty project' });
    link(goal.id, 'project', project.id);

    render(<GoalsView />);
    const card = screen.getByText('Idle project goal').closest('article')!;
    expect(within(card).getByLabelText('Overall progress').textContent).toBe('—');
    expect(
      within(card).getByText('Work is linked, but there is no measurable data yet — 0% is not shown as progress.')
    ).toBeTruthy();
  });

  it('labels manual and hybrid goals distinctly without overwriting manual progress', () => {
    const manualGoal = freshGoal({ title: 'Manual goal', manualProgressPercent: 30 });
    const hybridGoal = freshGoal({ title: 'Hybrid goal', progressMode: 'hybrid', manualProgressPercent: 80, manualWeight: 0.5 });
    const task = makeTask('Half done');
    link(hybridGoal.id, 'task', task.id);

    render(<GoalsView />);
    const manualCard = screen.getByText('Manual goal').closest('article')!;
    expect(within(manualCard).getByLabelText('Overall progress').textContent).toBe('30%');
    expect(within(manualCard).getByText('Manual')).toBeTruthy();

    // Hybrid: 50% manual share × 80 + 50% auto (single open task = 0) = 40%.
    const hybridCard = screen.getByText('Hybrid goal').closest('article')!;
    expect(within(hybridCard).getByLabelText('Overall progress').textContent).toBe('40%');
    expect(within(hybridCard).getByText('Hybrid')).toBeTruthy();
    expect(within(hybridCard).getByText('Execution: 0%')).toBeTruthy();
  });

  it('opens the goal detail modal from the card and shows its linked-work breakdown', () => {
    const goal = freshGoal({ title: 'Inspect me' });
    const habit = makeHabit('Morning walk');
    link(goal.id, 'habit', habit.id);
    // Complete today's occurrence at the source; the modal must show the live result.
    S().toggleHabitToday(habit.id);
    render(<GoalsView />);

    fireEvent.click(screen.getByText('Inspect me').closest('article')!);
    const dialog = screen.getByRole('dialog', { name: 'Inspect me' });
    expect(dialog.querySelector('span[aria-live="polite"]')?.textContent).toBe('100%');
    expect(within(dialog).getByRole('tab', { name: 'Linked Work (1)' })).toBeTruthy();
    expect(within(dialog).getByRole('heading', { name: /Habits/ }).textContent).toContain('(1)');
    const article = within(dialog).getByText('Morning walk').closest('article')!;
    expect(article.textContent).toContain('100%');
    expect(article.textContent).toContain('of consistency');
    expect(article.textContent).toContain('Schedule-aware rolling window');
  });
});
