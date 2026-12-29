/**
 * The floating companion is tested through the DOM: the accessible state,
 * the fold/hide controls, the manual fallback, and the lifecycle the Focus
 * view publishes. The pure decisions live in companionState.test.ts.
 */
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { ActivityCompanion } from '../src/components/ActivityCompanion';
import { Mascot } from '../src/components/companion/Mascot';
import { useNuqtaStore } from '../src/store/nuqtaStore';
import { publishFocusSignal } from '../src/lib/companion/session';
import { readCompanionPrefs, updateCompanionPrefs } from '../src/lib/companion/prefs';
import type { FocusSignal } from '../src/lib/companion/state';

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
const companion = () => screen.getByRole('complementary', { name: /NUQTA companion|رفيق نقطة/ });
const statusText = () => within(companion()).getByRole('status').textContent ?? '';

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

function setMedia({ reduce = false, narrow = false } = {}) {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion') ? reduce : query.includes('max-width') ? narrow : false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false
  })) as unknown as typeof window.matchMedia;
  return () => {
    window.matchMedia = original;
  };
}

beforeEach(() => {
  localStorage.clear();
  useNuqtaStore.getState().initializeStore();
  useNuqtaStore.getState().setLanguage('en');
  useNuqtaStore.getState().setActiveNavTab('reading');
  updateCompanionPrefs({ compact: false });
  publishFocusSignal(null);
});

afterEach(() => {
  vi.useRealTimers();
  publishFocusSignal(null);
});

describe('Activity companion', () => {
  it('follows the current section when no session is running', async () => {
    render(<ActivityCompanion />);
    await settle();

    expect(statusText()).toBe('Reading');
    expect(within(companion()).getByText(/reading my own little book|quiet page|read for a bit/i)).toBeTruthy();
    expect(within(companion()).queryByLabelText('Session time remaining')).toBeNull();
    expect(within(companion()).getByRole('button', { name: 'Interact with the companion' })).toBeTruthy();
  });

  it('localises the character and its message in Arabic', async () => {
    useNuqtaStore.getState().setLanguage('ar');
    useNuqtaStore.getState().setActiveNavTab('quran');
    render(<ActivityCompanion />);
    await settle();

    expect(screen.getByRole('complementary', { name: 'رفيق نقطة' })).toBeTruthy();
    expect(statusText()).toBe('مذاكرة');
    expect(within(companion()).getByText(/أنا براجع معاك|صفحة واحدة|نراجع سوا/)).toBeTruthy();
  });

  it('folds to a character button and remembers the choice', async () => {
    render(<ActivityCompanion />);
    await settle();

    fireEvent.click(within(companion()).getByRole('button', { name: 'Collapse companion' }));
    await settle();

    expect(readCompanionPrefs().compact).toBe(true);
    const peek = within(companion()).getByRole('button', { name: /Open companion/ });
    expect(peek.getAttribute('aria-expanded')).toBe('false');
    expect(within(companion()).queryByRole('button', { name: 'Collapse companion' })).toBeNull();

    fireEvent.click(peek);
    await settle();
    expect(readCompanionPrefs().compact).toBe(false);
    expect(within(companion()).getByRole('button', { name: 'Collapse companion' })).toBeTruthy();
  });

  it('can be hidden and stays out of the DOM', async () => {
    render(<ActivityCompanion />);
    await settle();

    fireEvent.click(within(companion()).getByRole('button', { name: /Hide companion/ }));
    await settle();

    expect(readCompanionPrefs().visible).toBe(false);
    expect(screen.queryByRole('complementary', { name: /NUQTA companion/ })).toBeNull();
  });

  it('reacts to a tap with a tiny gesture and a short message', async () => {
    render(<ActivityCompanion />);
    await settle();

    fireEvent.click(within(companion()).getByRole('button', { name: 'Interact with the companion' }));
    await settle();

    expect(companion().querySelector('.mascot')?.getAttribute('data-reaction')).toBe('look');
    expect(within(companion()).getByText(/Peeking over the page|A lovely line/)).toBeTruthy();
  });

  it('shows the session clock, the linked task and the running activity', async () => {
    vi.useFakeTimers();
    publishFocusSignal(runningFocus({ task: { title: 'Study Quran', tags: ['study'] } }));
    render(<ActivityCompanion />);

    expect(statusText()).toBe('Getting ready');
    act(() => vi.advanceTimersByTime(1700));

    expect(statusText()).toBe('Studying');
    expect(within(companion()).getByLabelText('Session time remaining').textContent).toBe('25:00');
    expect(within(companion()).getByText('Study Quran')).toBeTruthy();
  });

  it('lets a session without a task choose its activity by hand', async () => {
    vi.useFakeTimers();
    publishFocusSignal(runningFocus());
    render(<ActivityCompanion />);
    act(() => vi.advanceTimersByTime(1700));

    expect(statusText()).toBe('Working');
    fireEvent.click(within(companion()).getByRole('combobox', { name: 'Companion activity' }));
    await act(async () => {});

    fireEvent.mouseDown(screen.getByRole('option', { name: 'Reading' }));
    await act(async () => {});

    expect(readCompanionPrefs().manualActivity).toBe('reading');
    expect(statusText()).toBe('Reading');
  });

  it('offers a manual activity when a linked task has no activity clue', async () => {
    vi.useFakeTimers();
    publishFocusSignal(runningFocus({ task: { title: 'Buy groceries' } }));
    render(<ActivityCompanion />);
    act(() => vi.advanceTimersByTime(1700));

    expect(statusText()).toBe('Working');
    fireEvent.click(within(companion()).getByRole('combobox', { name: 'Companion activity' }));
    await act(async () => {});
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Reading' }));
    await act(async () => {});

    expect(readCompanionPrefs().manualActivity).toBe('reading');
    expect(statusText()).toBe('Reading');
  });

  it('follows pause, break and completion', async () => {
    vi.useFakeTimers();
    publishFocusSignal(runningFocus({ task: { title: 'Study Quran' } }));
    render(<ActivityCompanion />);
    act(() => vi.advanceTimersByTime(1700));
    expect(statusText()).toBe('Studying');

    act(() => publishFocusSignal(runningFocus({ running: false, remaining: 1200 })));
    expect(statusText()).toBe('Paused');

    act(() => publishFocusSignal(runningFocus({ mode: 'shortBreak', remaining: 300, total: 300 })));
    expect(statusText()).toBe('Resting');
    expect(within(companion()).getByLabelText('Session time remaining').textContent).toBe('05:00');

    act(() =>
      publishFocusSignal(
        runningFocus({ running: false, remaining: 1500, total: 1500, completedAt: Date.now() })
      )
    );
    expect(statusText()).toBe('Done');

    act(() => vi.advanceTimersByTime(9100));
    expect(statusText()).toBe('Here with you');
    expect(within(companion()).queryByLabelText('Session time remaining')).toBeNull();
  });

  it('honours the animation switch and the system reduced-motion preference', async () => {
    updateCompanionPrefs({ animate: false });
    const restore = setMedia({ reduce: true });
    try {
      render(<ActivityCompanion />);
      await settle();
      expect(companion().getAttribute('data-animate')).toBe('off');
      expect(companion().getAttribute('data-reduced-motion')).toBe('true');
    } finally {
      restore();
    }
  });

  it('meets a first run as a folded character', async () => {
    updateCompanionPrefs({ compact: true });
    render(<ActivityCompanion />);
    await settle();

    expect(within(companion()).getByRole('button', { name: /Open companion/ })).toBeTruthy();
    expect(within(companion()).queryByRole('button', { name: 'Collapse companion' })).toBeNull();
  });

  it('keeps the activity visible when folded', async () => {
    updateCompanionPrefs({ compact: true });
    render(<ActivityCompanion />);
    await settle();

    expect(companion().querySelector('.companion-peek-icon svg')).not.toBeNull();
    expect(companion().querySelector('.companion-peek-status')).not.toBeNull();
  });

  it('starts folded on a phone and opens on request', async () => {
    const restore = setMedia({ narrow: true });
    try {
      render(<ActivityCompanion />);
      await settle();

      const peek = within(companion()).getByRole('button', { name: /Open companion/ });
      expect(within(companion()).queryByRole('button', { name: 'Interact with the companion' })).toBeNull();

      fireEvent.click(peek);
      await settle();
      expect(within(companion()).getByRole('button', { name: 'Interact with the companion' })).toBeTruthy();
    } finally {
      restore();
    }
  });
});

describe('Mascot scenes', () => {
  it('renders an activity-specific scene clue without changing the silhouette', () => {
    const { container, rerender } = render(<Mascot activity="studying" />);
    expect(container.querySelector('.mascot')?.getAttribute('data-activity')).toBe('studying');
    expect(container.querySelector('[data-scene="studying"] .mascot-book-stack')).not.toBeNull();
    expect(container.querySelector('.mascot-body')).not.toBeNull();

    rerender(<Mascot activity="resting" />);
    expect(container.querySelector('[data-scene="resting"] .mascot-moon')).not.toBeNull();
    expect(container.querySelector('.mascot-body')).not.toBeNull();

    rerender(<Mascot activity="completed" />);
    expect(container.querySelectorAll('.mascot-confetti-bit')).toHaveLength(6);
  });

  it('does not render scene props in the compact peek', () => {
    const { container } = render(<Mascot activity="reading" compact />);
    expect(container.querySelector('.mascot-scene')).toBeNull();
    expect(container.querySelector('.mascot')).not.toBeNull();
  });
});
