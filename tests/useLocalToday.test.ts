/**
 * The live local day.
 *
 * Section O of the spec asks for more than a correct filter: a tab left open past
 * midnight has to notice the day changed on its own, and a laptop that slept through
 * midnight has to catch up when it wakes. Both failures come from trusting a timer, so
 * these tests pin the two mechanisms that replace one: the poll that compares the day
 * key, and the focus/visibility listeners that fire on wake.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useLocalToday } from '../src/lib/useLocalToday';

/** A controllable clock: `setNow` moves local time, nothing else does. */
function useFakeClock(start: Date) {
  const state = { now: start };
  vi.setSystemTime(state.now);
  return {
    setNow(next: Date) {
      state.now = next;
      vi.setSystemTime(next);
    }
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useLocalToday', () => {
  it('starts on the current local day', () => {
    useFakeClock(new Date(2026, 4, 12, 9, 0, 0));
    const { result } = renderHook(() => useLocalToday());
    expect(result.current).toBe('2026-05-12');
  });

  it('rolls over to the new day without any user interaction', () => {
    const clock = useFakeClock(new Date(2026, 4, 12, 23, 59, 0));
    const { result } = renderHook(() => useLocalToday());
    expect(result.current).toBe('2026-05-12');

    clock.setNow(new Date(2026, 4, 13, 0, 0, 30));
    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    expect(result.current).toBe('2026-05-13');
  });

  it('catches up after a sleep that skipped midnight', () => {
    // Closed the laptop at 23:00, opened it at 09:00 the next morning. A timer
    // scheduled for "milliseconds until midnight" would fire late or not at all.
    const clock = useFakeClock(new Date(2026, 4, 12, 23, 0, 0));
    const { result } = renderHook(() => useLocalToday());

    clock.setNow(new Date(2026, 4, 13, 9, 0, 0));
    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    expect(result.current).toBe('2026-05-13');
  });

  it('re-reads the day when the tab becomes visible again', () => {
    const clock = useFakeClock(new Date(2026, 4, 12, 22, 0, 0));
    const { result } = renderHook(() => useLocalToday());

    clock.setNow(new Date(2026, 4, 13, 8, 0, 0));
    act(() => {
      // No timer advance: only the visibility signal fires, which is the case that
      // matters on a phone returning from the background.
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(result.current).toBe('2026-05-13');
  });

  it('re-reads the day on window focus', () => {
    const clock = useFakeClock(new Date(2026, 4, 12, 22, 0, 0));
    const { result } = renderHook(() => useLocalToday());

    clock.setNow(new Date(2026, 4, 14, 10, 0, 0));
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    expect(result.current).toBe('2026-05-14');
  });

  it('notices a manual clock change even without crossing midnight', () => {
    const clock = useFakeClock(new Date(2026, 4, 12, 12, 0, 0));
    const { result } = renderHook(() => useLocalToday());

    clock.setNow(new Date(2026, 5, 1, 12, 0, 0));
    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    expect(result.current).toBe('2026-06-01');
  });

  it('returns the same string while the day has not changed', () => {
    const clock = useFakeClock(new Date(2026, 4, 12, 8, 0, 0));
    let renders = 0;
    renderHook(() => {
      renders += 1;
      return useLocalToday();
    });

    const before = renders;
    clock.setNow(new Date(2026, 4, 12, 23, 59, 0));
    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    // The poll must be free: a re-render every 30 seconds would be a real cost on a
    // tab that sits open all day, and nothing on screen would have changed.
    expect(renders).toBe(before);
  });
});
