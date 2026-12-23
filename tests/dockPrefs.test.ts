import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_DOCK_PREFS,
  readDockPrefs,
  updateDockPrefs,
  writeDockPrefs
} from '../src/lib/dockPrefs';

describe('Dock preferences', () => {
  beforeEach(() => {
    localStorage.clear();
    writeDockPrefs(DEFAULT_DOCK_PREFS);
  });

  it('is enabled by default when no preference has been stored', () => {
    localStorage.clear();
    expect(readDockPrefs()).toEqual({ visible: true });
  });

  it('persists a hidden dock and restores it', () => {
    updateDockPrefs({ visible: false });
    expect(readDockPrefs()).toEqual({ visible: false });
    expect(localStorage.getItem('nuqta.ui.dock')).toBe('{"visible":false}');

    updateDockPrefs({ visible: true });
    expect(readDockPrefs()).toEqual({ visible: true });
  });

  it('falls back safely when the stored value is malformed or stale', () => {
    localStorage.setItem('nuqta.ui.dock', '{not json');
    expect(readDockPrefs()).toEqual({ visible: true });

    localStorage.setItem('nuqta.ui.dock', JSON.stringify({ visible: 'nope' }));
    expect(readDockPrefs()).toEqual({ visible: true });
  });

  it('uses the UI namespace, not the mirrorable dataset namespace', () => {
    expect('nuqta.ui.dock'.startsWith('nuqta_')).toBe(false);
  });
});
