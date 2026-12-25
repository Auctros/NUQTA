/**
 * The companion's decisions are pure: a task/tag classifier, a state machine
 * over the focus signal, and a tiny runtime channel. These tests pin the
 * promises the UI depends on, including the Arabic word-boundary case that a
 * naive substring match gets wrong.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  COMPANION_COMPLETION_MS,
  EMPTY_FOCUS_SIGNAL,
  classifyTaskActivity,
  companionLabel,
  companionMessage,
  companionReactionFor,
  companionReactionMessage,
  deriveCompanionActivity,
  formatCompanionClock,
  routeActivityFor,
  type FocusSignal
} from '../src/lib/companion/state';
import { getFocusSignal, publishFocusSignal, subscribeFocusSignal } from '../src/lib/companion/session';
import {
  DEFAULT_COMPANION_PREFS,
  readCompanionPrefs,
  updateCompanionPrefs,
  writeCompanionPrefs
} from '../src/lib/companion/prefs';

const runningFocus = (overrides: Partial<FocusSignal> = {}): FocusSignal => ({
  active: true,
  mode: 'focus',
  running: true,
  remaining: 1500,
  total: 1500,
  task: null,
  completedAt: null,
  ...overrides
});

const derive = (signal: FocusSignal, overrides: Partial<Parameters<typeof deriveCompanionActivity>[0]> = {}) =>
  deriveCompanionActivity({
    signal,
    route: 'today',
    manual: null,
    now: 1_000_000,
    preparingUntil: 0,
    ...overrides
  });

describe('task activity classification', () => {
  it('reads structured tags before the title', () => {
    expect(classifyTaskActivity({ title: 'Groceries', tags: ['health'] })).toBe('exercising');
    expect(classifyTaskActivity({ title: 'Read the report', tags: ['deepwork'] })).toBe('working');
    expect(classifyTaskActivity({ title: 'Anything', tags: ['activity:reading'] })).toBe('reading');
  });

  it('classifies English titles across every activity', () => {
    expect(classifyTaskActivity({ title: 'Review Quran memorization' })).toBe('studying');
    expect(classifyTaskActivity({ title: 'Read 20 pages of Deep Work' })).toBe('reading');
    expect(classifyTaskActivity({ title: 'Sketch a poster concept' })).toBe('creating');
    expect(classifyTaskActivity({ title: 'Evening walk' })).toBe('exercising');
    expect(classifyTaskActivity({ title: 'Fix the sync bug' })).toBe('working');
    expect(classifyTaskActivity({ title: 'Buy groceries' })).toBeNull();
  });

  it('classifies Arabic titles and does not confuse writing with a book', () => {
    expect(classifyTaskActivity({ title: 'مراجعة الحفظ' })).toBe('studying');
    expect(classifyTaskActivity({ title: 'قراءة كتاب' })).toBe('reading');
    expect(classifyTaskActivity({ title: 'كتابة تقرير' })).toBe('creating');
    expect(classifyTaskActivity({ title: 'رسم لوحة' })).toBe('creating');
    expect(classifyTaskActivity({ title: 'تمرين الصباح' })).toBe('exercising');
    expect(classifyTaskActivity({ title: 'شغل التقرير' })).toBe('working');
  });

  it('resolves the definite article and keeps the longer Arabic keyword', () => {
    expect(classifyTaskActivity({ title: 'الكتاب' })).toBe('reading');
    expect(classifyTaskActivity({ title: 'الكتابة' })).toBe('creating');
    expect(classifyTaskActivity({ title: 'المذاكرة' })).toBe('studying');
  });

  it('returns null for an empty task', () => {
    expect(classifyTaskActivity(null)).toBeNull();
    expect(classifyTaskActivity({ title: '   ' })).toBeNull();
  });
});

describe('route activity', () => {
  it('maps explicit activity sections and leaves browsing idle', () => {
    expect(routeActivityFor('quran')).toBe('studying');
    expect(routeActivityFor('reading')).toBe('reading');
    expect(routeActivityFor('courses')).toBe('reading');
    expect(routeActivityFor('workout')).toBe('exercising');
    expect(routeActivityFor('walking')).toBe('exercising');
    expect(routeActivityFor('drawing')).toBe('creating');
    expect(routeActivityFor('canvas')).toBe('creating');
    expect(routeActivityFor('journal')).toBe('creating');
    expect(routeActivityFor('projects')).toBe('working');
    expect(routeActivityFor('focus')).toBe('preparing');
    expect(routeActivityFor('today')).toBeNull();
    expect(routeActivityFor('insights')).toBeNull();
  });
});

describe('companion state machine', () => {
  it('shows the ready beat for the first 1.5s of a fresh session', () => {
    const signal = runningFocus();
    expect(derive(signal, { now: 10_000, preparingUntil: 11_500 })).toBe('preparing');
    expect(derive(signal, { now: 11_600, preparingUntil: 11_500 })).toBe('working');
  });

  it('uses the task activity, then the manual fallback, then working', () => {
    expect(derive(runningFocus({ task: { title: 'Study Quran' } }))).toBe('studying');
    expect(derive(runningFocus({ task: { title: 'Buy groceries' } }), { manual: 'reading' })).toBe('reading');
    expect(derive(runningFocus(), { manual: 'creating' })).toBe('creating');
    expect(derive(runningFocus())).toBe('working');
  });

  it('lets a linked task outrank a stale manual choice', () => {
    expect(derive(runningFocus({ task: { title: 'Read a chapter' } }), { manual: 'exercising' })).toBe('reading');
  });

  it('rests for any break mode, running or paused', () => {
    expect(derive(runningFocus({ mode: 'shortBreak' }))).toBe('resting');
    expect(derive(runningFocus({ mode: 'longBreak', running: false }))).toBe('resting');
  });

  it('pauses when a focus session has time on the clock', () => {
    expect(derive(runningFocus({ running: false, remaining: 900 }))).toBe('paused');
  });

  it('prepares on a fresh focus page with no elapsed time', () => {
    expect(derive(runningFocus({ running: false, remaining: 1500 }))).toBe('preparing');
  });

  it('celebrates for the completion window, then settles', () => {
    const signal = runningFocus({ running: false, completedAt: 1_000_000 });
    expect(derive(signal, { now: 1_000_000 })).toBe('completed');
    expect(derive(signal, { now: 1_000_000 + COMPANION_COMPLETION_MS - 1 })).toBe('completed');
    expect(derive(signal, { now: 1_000_000 + COMPANION_COMPLETION_MS })).toBe('idle');
  });

  it('lets a newly started session win over a recent celebration', () => {
    const signal = runningFocus({ completedAt: 1_000_000 });
    expect(derive(signal, { now: 1_001_000, preparingUntil: 0 })).toBe('working');
  });

  it('follows the current section when no session is running', () => {
    expect(derive(EMPTY_FOCUS_SIGNAL, { route: 'reading' })).toBe('reading');
    expect(derive(EMPTY_FOCUS_SIGNAL, { route: 'workout' })).toBe('exercising');
    expect(derive(EMPTY_FOCUS_SIGNAL, { route: 'today' })).toBe('idle');
  });
});

describe('localised companion copy', () => {
  it('labels every activity in both languages', () => {
    expect(companionLabel('studying', false)).toBe('Studying');
    expect(companionLabel('studying', true)).toBe('مذاكرة');
    expect(companionLabel('resting', false)).toBe('Resting');
    expect(companionLabel('resting', true)).toBe('استراحة');
  });

  it('rotates through non-empty messages without repeating the same one', () => {
    const first = companionMessage('working', false, 0);
    const second = companionMessage('working', false, 1);
    expect(first.length).toBeGreaterThan(0);
    expect(second.length).toBeGreaterThan(0);
    expect(second).not.toBe(first);
    expect(companionMessage('working', true, 0)).not.toBe(first);
  });

  it('answers a tap with a gesture that belongs to the activity', () => {
    expect(companionReactionFor('idle')).toBe('hop');
    expect(companionReactionFor('studying')).toBe('look');
    expect(companionReactionFor('exercising')).toBe('cheer');
    expect(companionReactionFor('resting')).toBe('yawn');
    expect(companionReactionFor('paused')).toBe('sip');
  });

  it('has a short, playful click reaction in both languages', () => {
    expect(companionReactionMessage('idle', false, 0)).toBe('Hi!');
    expect(companionReactionMessage('idle', true, 0)).toBe('أهلاً!');
    expect(companionReactionMessage('studying', false, 0)).not.toBe('Hi!');
  });
});

describe('complete activity vocabulary', () => {
  const activities = [
    'idle',
    'preparing',
    'studying',
    'working',
    'reading',
    'creating',
    'exercising',
    'resting',
    'paused',
    'completed'
  ] as const;

  it('gives every activity a label, messages and a gesture in both languages', () => {
    for (const activity of activities) {
      expect(companionLabel(activity, false).length).toBeGreaterThan(0);
      expect(companionLabel(activity, true).length).toBeGreaterThan(0);
      expect(companionMessage(activity, false, 0).length).toBeGreaterThan(0);
      expect(companionMessage(activity, true, 0).length).toBeGreaterThan(0);
      expect(companionReactionFor(activity)).toBeTruthy();
      expect(companionReactionMessage(activity, false, 0).length).toBeGreaterThan(0);
      expect(companionReactionMessage(activity, true, 0).length).toBeGreaterThan(0);
    }
  });
});

describe('clock formatting', () => {
  it('formats and clamps seconds', () => {
    expect(formatCompanionClock(1500)).toBe('25:00');
    expect(formatCompanionClock(65)).toBe('01:05');
    expect(formatCompanionClock(-4)).toBe('00:00');
  });
});

describe('focus signal channel', () => {
  beforeEach(() => publishFocusSignal(null));

  it('publishes a snapshot and notifies once for a real change', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeFocusSignal(listener);
    const signal = runningFocus();

    publishFocusSignal(signal);
    expect(getFocusSignal()).toEqual(signal);
    expect(listener).toHaveBeenCalledTimes(1);

    // A new object with identical fields is not a change: the timer publishes
    // every second, and only a changed field should re-render the companion.
    publishFocusSignal({ ...signal });
    expect(listener).toHaveBeenCalledTimes(1);

    publishFocusSignal({ ...signal, remaining: 1400 });
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    publishFocusSignal(null);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('clears to the empty signal', () => {
    publishFocusSignal(runningFocus());
    publishFocusSignal(null);
    expect(getFocusSignal()).toBe(EMPTY_FOCUS_SIGNAL);
  });
});

describe('companion preferences', () => {
  beforeEach(() => localStorage.clear());

  it('defaults to a visible, expanded, animated companion', () => {
    expect(readCompanionPrefs()).toEqual(DEFAULT_COMPANION_PREFS);
  });

  it('round-trips validated preferences', () => {
    writeCompanionPrefs({ visible: false, compact: true, animate: false, manualActivity: 'reading' });
    expect(readCompanionPrefs()).toEqual({
      visible: false,
      compact: true,
      animate: false,
      manualActivity: 'reading'
    });
    updateCompanionPrefs({ visible: true });
    expect(readCompanionPrefs().visible).toBe(true);
    expect(readCompanionPrefs().manualActivity).toBe('reading');
  });

  it('falls back to defaults for invalid or stale records', () => {
    localStorage.setItem('nuqta.ui.companion', '{not json');
    expect(readCompanionPrefs()).toEqual(DEFAULT_COMPANION_PREFS);

    localStorage.setItem('nuqta.ui.companion', JSON.stringify({ manualActivity: 'resting', animate: 'yes' }));
    expect(readCompanionPrefs().manualActivity).toBeNull();
    expect(readCompanionPrefs().animate).toBe(true);
  });
});
