import { useSyncExternalStore } from 'react';
import { EMPTY_FOCUS_SIGNAL, type FocusSignal } from './state';

/* ============================================================
   NUQTA — focus-session signal
   ------------------------------------------------------------
   FocusView owns the timer. The companion only needs to see what
   that timer is doing, so the view publishes a snapshot here and
   the floating companion subscribes.

   This is deliberately a one-way runtime channel: nothing in the
   companion can mutate a session, and nothing here is persisted.
   Navigating away clears the signal, which is honest — the timer
   really does unmount with the view.
   ============================================================ */

type Listener = () => void;

let current: FocusSignal = EMPTY_FOCUS_SIGNAL;
const listeners = new Set<Listener>();

function sameTask(a: FocusSignal['task'], b: FocusSignal['task']): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.title !== b.title) return false;
  const aTags = a.tags ?? [];
  const bTags = b.tags ?? [];
  if (aTags.length !== bTags.length) return false;
  return aTags.every((tag, index) => tag === bTags[index]);
}

function sameSignal(a: FocusSignal, b: FocusSignal): boolean {
  return (
    a.active === b.active &&
    a.mode === b.mode &&
    a.running === b.running &&
    a.remaining === b.remaining &&
    a.total === b.total &&
    a.completedAt === b.completedAt &&
    sameTask(a.task, b.task)
  );
}

export function publishFocusSignal(next: FocusSignal | null): void {
  const value = next ?? EMPTY_FOCUS_SIGNAL;
  if (sameSignal(current, value)) return;
  current = value;
  for (const listener of listeners) listener();
}

export function getFocusSignal(): FocusSignal {
  return current;
}

export function subscribeFocusSignal(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useFocusSignal(): FocusSignal {
  return useSyncExternalStore(subscribeFocusSignal, getFocusSignal, () => EMPTY_FOCUS_SIGNAL);
}
