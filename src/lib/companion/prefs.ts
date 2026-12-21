import { useSyncExternalStore } from 'react';
import { SELECTABLE_COMPANION_ACTIVITIES, type CompanionActivity } from './state';

/* ============================================================
   NUQTA — companion preferences
   ------------------------------------------------------------
   UI state only, so it lives under `nuqta.ui.*` and never in the
   `nuqta_` dataset namespace. Every value is validated on read: a
   hand-edited or stale record falls back to the default instead of
   putting the companion into a state it cannot render.
   ============================================================ */

const KEY = 'nuqta.ui.companion';

export interface CompanionPrefs {
  visible: boolean;
  compact: boolean;
  animate: boolean;
  manualActivity: CompanionActivity | null;
}

export const DEFAULT_COMPANION_PREFS: CompanionPrefs = Object.freeze({
  visible: true,
  // A first run meets the character, not a panel. The full card is one tap away
  // and the choice is remembered.
  compact: true,
  animate: true,
  manualActivity: null
});

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null | undefined;
let cached: CompanionPrefs = DEFAULT_COMPANION_PREFS;

function readRaw(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function parse(raw: string | null): CompanionPrefs {
  if (!raw) return DEFAULT_COMPANION_PREFS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return DEFAULT_COMPANION_PREFS;
    const record = parsed as Record<string, unknown>;
    const manual = record.manualActivity;
    return {
      visible: typeof record.visible === 'boolean' ? record.visible : true,
      compact: typeof record.compact === 'boolean' ? record.compact : false,
      animate: typeof record.animate === 'boolean' ? record.animate : true,
      manualActivity:
        typeof manual === 'string' && (SELECTABLE_COMPANION_ACTIVITIES as readonly string[]).includes(manual)
          ? (manual as CompanionActivity)
          : null
    };
  } catch {
    return DEFAULT_COMPANION_PREFS;
  }
}

/** Stable identity while the stored value is unchanged, as useSyncExternalStore requires. */
export function readCompanionPrefs(): CompanionPrefs {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = parse(raw);
  }
  return cached;
}

function notify(): void {
  for (const listener of listeners) listener();
}

export function writeCompanionPrefs(next: CompanionPrefs): void {
  const value = JSON.stringify(next);
  try {
    localStorage.setItem(KEY, value);
  } catch {
    /* Storage unavailable: the preference still applies for this page session. */
  }
  cachedRaw = value;
  cached = next;
  notify();
}

export function updateCompanionPrefs(patch: Partial<CompanionPrefs>): void {
  writeCompanionPrefs({ ...readCompanionPrefs(), ...patch });
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCompanionPrefs(): CompanionPrefs {
  return useSyncExternalStore(subscribe, readCompanionPrefs, () => DEFAULT_COMPANION_PREFS);
}
