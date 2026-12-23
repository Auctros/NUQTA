import { useSyncExternalStore } from 'react';
import {
  DEFAULT_DOCK_PREFS,
  applyDockPresetToPreferences,
  mergeDockPreferences,
  normalizeDockPreferences,
  resetDockSection,
  type DockPreferences,
  type DockPresetId,
  type DockSection
} from './dockConfig';

/* ============================================================
   NUQTA — floating dock preference store
   ------------------------------------------------------------
   The dock is chrome, not a record, so its configuration lives in
   the `nuqta.ui.*` namespace. It must never use the `nuqta_`
   dataset prefix: the storage engine treats those keys as user
   data and would mirror/back them up.

   This is intentionally a small external store rather than a
   Zustand slice: App reads it at every route change, the settings
   studio writes it on every slider move, and the live preview must
   see the same object immediately. Putting chrome preferences in
   the data store would also make them part of backups.
   ============================================================ */

const KEY = 'nuqta.ui.dock';

export type DockPrefs = DockPreferences;
export { DEFAULT_DOCK_PREFS };

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null | undefined;
let cached: DockPreferences = DEFAULT_DOCK_PREFS;

function readRaw(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function notify(): void {
  for (const listener of listeners) listener();
}

/** Stable identity while the stored value is unchanged, as useSyncExternalStore requires. */
export function readDockPrefs(): DockPreferences {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      cached = raw ? normalizeDockPreferences(JSON.parse(raw)) : DEFAULT_DOCK_PREFS;
    } catch {
      cached = DEFAULT_DOCK_PREFS;
    }
  }
  return cached;
}

export function writeDockPrefs(next: DockPreferences): void {
  const safe = normalizeDockPreferences(next);
  const value = JSON.stringify(safe);
  try {
    localStorage.setItem(KEY, value);
  } catch {
    /* Storage unavailable: the choice still applies for this page session. */
  }
  cachedRaw = value;
  cached = safe;
  notify();
}

/** Any manual change becomes Custom; applying a preset writes through `applyDockPreset`. */
export function updateDockPrefs(patch: Partial<DockPreferences>): void {
  const next = mergeDockPreferences(readDockPrefs(), patch);
  const hasManualChange = Object.keys(patch).some((key) => key !== 'preset');
  writeDockPrefs({ ...next, preset: hasManualChange ? 'custom' : next.preset });
}

export function applyDockPreset(id: Exclude<DockPresetId, 'custom'>): void {
  writeDockPrefs(applyDockPresetToPreferences(readDockPrefs(), id));
}

export function resetDock(): void {
  // "Restore all dock defaults" includes the default three shortcuts.
  writeDockPrefs(DEFAULT_DOCK_PREFS);
}

export function resetDockSectionToDefault(section: DockSection): void {
  writeDockPrefs(resetDockSection(readDockPrefs(), section));
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useDockPrefs(): DockPreferences {
  return useSyncExternalStore(subscribe, readDockPrefs, () => DEFAULT_DOCK_PREFS);
}
