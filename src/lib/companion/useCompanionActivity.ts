import { useEffect, useReducer, useRef, useState } from 'react';
import type { NavTab } from '../navigation';
import {
  COMPANION_COMPLETION_MS,
  COMPANION_PREPARE_MS,
  COMPANION_RESUME_MS,
  deriveCompanionActivity,
  type CompanionActivity,
  type FocusSignal
} from './state';

/**
 * Turns the published session signal into the one activity on screen.
 *
 * The two pieces of timing the pure function cannot own live here:
 * a short "getting ready" beat after a start/resume, and the timer that
 * ends the completion celebration. Both are one-shot timeouts, so the
 * companion is idle between events instead of re-rendering on a tick.
 */
export function useCompanionActivity(
  signal: FocusSignal,
  route: NavTab,
  manual: CompanionActivity | null
): CompanionActivity {
  const [preparingUntil, setPreparingUntil] = useState(0);
  const prevRunning = useRef(false);
  const signalRef = useRef(signal);
  signalRef.current = signal;

  useEffect(() => {
    if (!signal.running) {
      prevRunning.current = false;
      setPreparingUntil(0);
      return;
    }
    if (prevRunning.current) return;

    const snapshot = signalRef.current;
    const resuming = snapshot.remaining < snapshot.total;
    const duration = resuming ? COMPANION_RESUME_MS : COMPANION_PREPARE_MS;
    setPreparingUntil(Date.now() + duration);
    prevRunning.current = true;

    const timer = window.setTimeout(() => setPreparingUntil(0), duration);
    return () => window.clearTimeout(timer);
  }, [signal.running]);

  // The celebration is derived from the timestamp; this only forces the render
  // that observes it has expired, so there is no permanent interval.
  const [, tick] = useReducer((value: number) => value + 1, 0);
  useEffect(() => {
    if (signal.completedAt === null) return;
    const elapsed = Date.now() - signal.completedAt;
    if (elapsed >= COMPANION_COMPLETION_MS) return;
    const timer = window.setTimeout(tick, COMPANION_COMPLETION_MS - elapsed);
    return () => window.clearTimeout(timer);
  }, [signal.completedAt]);

  return deriveCompanionActivity({
    signal,
    route,
    manual,
    now: Date.now(),
    preparingUntil
  });
}
