import { useSyncExternalStore } from 'react';

/* ============================================================
   NUQTA — floating dock preferences
   ------------------------------------------------------------
   The dock is chrome, not a record, so its visibility lives in
   the `nuqta.ui.*` namespace. It must never use the `nuqta_`
   dataset prefix: the storage engine treats those keys as user
   data and would mirror/back them up.
   ============================================================ */

const KEY = 'nuqta.ui.dock';

export interface DockPrefs {
  visible: boolean;
}

export const DEFAULT_DOCK_PREFS: DockPrefs = Object.freeze({ visible: true });

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null | undefined;
let cached: DockPrefs = DEFAULT_DOCK_PREFS;

function readRaw(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function parse(raw: string | null): DockPrefs {
  if (!raw) return DEFAULT_DOCK_PREFS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return DEFAULT_DOCK_PREFS;
    }
    const record = parsed as Record<string, unknown>;
    return { visible: typeof record.visible === 'boolean' ? record.visible : true };
  } catch {
    return DEFAULT_DOCK_PREFS;
  }
}

/** Stable identity while the stored value is unchanged, as useSyncExternalStore requires. */
export function readDockPrefs(): DockPrefs {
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

export function writeDockPrefs(next: DockPrefs): void {
  const value = JSON.stringify(next);
  try {
    localStorage.setItem(KEY, value);
  } catch {
    /* Storage unavailable: the choice still applies for this page session. */
  }
  cachedRaw = value;
  cached = next;
  notify();
}

export function updateDockPrefs(patch: Partial<DockPrefs>): void {
  writeDockPrefs({ ...readDockPrefs(), ...patch });
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useDockPrefs(): DockPrefs {
  return useSyncExternalStore(subscribe, readDockPrefs, () => DEFAULT_DOCK_PREFS);
}
