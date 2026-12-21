/**
 * NUQTA Canvas — transaction-level undo/redo (pure).
 *
 * Each entry is a snapshot of a document's `elements` array taken BEFORE a
 * mutation. Elements are immutable records, so snapshots can share untouched
 * element objects without copying. Viewport / selection / title changes are not
 * undoable history.
 */
import type { CanvasElement } from './model';

export const HISTORY_LIMIT = 100;

export interface CanvasHistory {
  past: CanvasElement[][];
  future: CanvasElement[][];
}

export function createHistory(): CanvasHistory {
  return { past: [], future: [] };
}

/**
 * Record the state before a mutation. Returns the same history when nothing
 * would change (already identical top snapshot) or when the transaction is a
 * no-op. Any new edit clears the redo stack.
 */
export function recordHistory(history: CanvasHistory, before: CanvasElement[]): CanvasHistory {
  if (history.past.length > 0 && history.past[history.past.length - 1] === before) {
    return history.future.length === 0 ? history : { past: history.past, future: [] };
  }
  const past = [...history.past, before];
  if (past.length > HISTORY_LIMIT) past.splice(0, past.length - HISTORY_LIMIT);
  return { past, future: [] };
}

export interface HistoryStepResult {
  history: CanvasHistory;
  elements: CanvasElement[];
}

export function undoHistory(
  history: CanvasHistory,
  current: CanvasElement[]
): HistoryStepResult | null {
  if (history.past.length === 0) return null;
  const previous = history.past[history.past.length - 1];
  return {
    history: {
      past: history.past.slice(0, -1),
      future: [current, ...history.future].slice(0, HISTORY_LIMIT)
    },
    elements: previous
  };
}

export function redoHistory(
  history: CanvasHistory,
  current: CanvasElement[]
): HistoryStepResult | null {
  if (history.future.length === 0) return null;
  const next = history.future[0];
  return {
    history: {
      past: [...history.past, current].slice(-HISTORY_LIMIT),
      future: history.future.slice(1)
    },
    elements: next
  };
}

export function canUndo(history: CanvasHistory): boolean {
  return history.past.length > 0;
}

export function canRedo(history: CanvasHistory): boolean {
  return history.future.length > 0;
}
