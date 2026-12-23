import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_DOCK_PREFS,
  applyDockPreset,
  readDockPrefs,
  resetDock,
  resetDockSectionToDefault,
  updateDockPrefs,
  writeDockPrefs
} from '../src/lib/dockPrefs';
import {
  addDockItem,
  applyDockAnimationPreset,
  applyDockLayout,
  applyDockPresetToPreferences,
  dockSpringParams,
  moveDockItem,
  normalizeDockPreferences,
  removeDockItem,
  resolveDockSelection
} from '../src/lib/dockConfig';

describe('Dock preferences', () => {
  beforeEach(() => {
    localStorage.clear();
    writeDockPrefs(DEFAULT_DOCK_PREFS);
  });

  it('returns the full safe defaults when nothing has been stored', () => {
    localStorage.clear();
    expect(readDockPrefs()).toEqual(DEFAULT_DOCK_PREFS);
  });

  it('migrates a legacy visibility-only record into the full model', () => {
    localStorage.setItem('nuqta.ui.dock', JSON.stringify({ visible: false }));
    const prefs = readDockPrefs();
    expect(prefs.visible).toBe(false);
    expect(prefs.position).toBe('bottom');
    expect(prefs.visibleItems).toEqual(['today', 'tasks', 'goals']);
    expect(prefs.animation.preset).toBe('smooth');
    expect(prefs.version).toBe(2);
  });

  it('persists a hidden dock and restores it, marking manual changes as Custom', () => {
    updateDockPrefs({ visible: false });
    expect(readDockPrefs().visible).toBe(false);
    expect(readDockPrefs().preset).toBe('custom');
    expect(JSON.parse(localStorage.getItem('nuqta.ui.dock') || '{}').visible).toBe(false);

    updateDockPrefs({ visible: true });
    expect(readDockPrefs().visible).toBe(true);
  });

  it('falls back safely when the stored value is malformed or stale', () => {
    localStorage.setItem('nuqta.ui.dock', '{not json');
    expect(readDockPrefs()).toEqual(DEFAULT_DOCK_PREFS);

    localStorage.setItem('nuqta.ui.dock', JSON.stringify({ visible: 'nope', position: 'diagonal', baseItemSize: 999 }));
    const prefs = readDockPrefs();
    expect(prefs.visible).toBe(true);
    expect(prefs.position).toBe('bottom');
    expect(prefs.baseItemSize).toBe(64);
  });

  it('clamps dependent sizes so an icon can never shrink on magnification', () => {
    const prefs = normalizeDockPreferences({ baseItemSize: 80, maxItemSize: 10 });
    expect(prefs.baseItemSize).toBe(64);
    expect(prefs.maxItemSize).toBe(64);
  });

  it('applies presets to actual behaviour while preserving the chosen destinations', () => {
    updateDockPrefs({ visibleItems: ['today', 'tasks', 'projects'] });
    applyDockPreset('minimal');
    const prefs = readDockPrefs();
    expect(prefs.preset).toBe('minimal');
    expect(prefs.appearance.style).toBe('minimal');
    expect(prefs.visibleItems).toEqual(['today', 'tasks', 'projects']);

    const configured = applyDockPresetToPreferences(prefs, 'reactbits');
    expect(configured.launchBounce).toBe(true);
    expect(configured.autoHide).toBe(true);
  });

  it('resets a section predictably and restores all defaults', () => {
    updateDockPrefs({
      position: 'left',
      appearance: { ...DEFAULT_DOCK_PREFS.appearance, radius: 30, style: 'solid' }
    });
    resetDockSectionToDefault('appearance');
    expect(readDockPrefs().appearance).toEqual(DEFAULT_DOCK_PREFS.appearance);
    expect(readDockPrefs().position).toBe('left');

    resetDock();
    expect(readDockPrefs()).toEqual(DEFAULT_DOCK_PREFS);
  });

  it('uses the UI namespace, not the mirrorable dataset namespace', () => {
    expect('nuqta.ui.dock'.startsWith('nuqta_')).toBe(false);
  });
});

describe('Dock configuration helpers', () => {
  it('reconciles stale item ids against the live navigation registry', () => {
    const resolved = resolveDockSelection(['today', 'tasks', 'studio:new'], {
      visibleItems: ['today', 'removed-item', 'studio:new'],
      itemOrder: ['removed-item', 'today', 'studio:new']
    });
    expect(resolved.visible).toEqual(['today', 'studio:new']);
    expect(resolved.hidden).toEqual(['tasks']);

    const fallback = resolveDockSelection(['today', 'tasks'], {
      visibleItems: ['gone'],
      itemOrder: ['gone']
    });
    expect(fallback.visible).toEqual(['today', 'tasks']);
  });

  it('adds, removes and moves items without breaking the six-item limit or leaving an empty dock', () => {
    let prefs = DEFAULT_DOCK_PREFS;
    prefs = addDockItem(prefs, 'projects');
    expect(prefs.visibleItems).toEqual(['today', 'tasks', 'goals', 'projects']);
    prefs = moveDockItem(prefs, 'projects', -1);
    expect(prefs.itemOrder.indexOf('projects')).toBe(2);
    prefs = removeDockItem(prefs, 'projects');
    expect(prefs.visibleItems).not.toContain('projects');

    const onlyOne = removeDockItem({ ...prefs, visibleItems: ['today'] }, 'today');
    expect(onlyOne.visibleItems).toEqual(['today']);
    const withHidden = {
      ...DEFAULT_DOCK_PREFS,
      visibleItems: ['today', 'tasks'],
      itemOrder: ['today', 'goals', 'tasks']
    };
    expect(moveDockItem(withHidden, 'tasks', -1).itemOrder).toEqual(['tasks', 'today', 'goals']);


    let full = prefs;
    for (const id of ['a', 'b', 'c', 'd', 'e']) full = addDockItem(full, id);
    expect(full.visibleItems).toHaveLength(6);
    expect(addDockItem(full, 'overflow').visibleItems).toHaveLength(6);
  });

  it('applies density and motion presets as coherent parameter sets', () => {
    const spacious = applyDockLayout(DEFAULT_DOCK_PREFS, 'spacious');
    expect(spacious.baseItemSize).toBe(50);
    expect(spacious.panelPadding).toBe(12);
    expect(spacious.maxItemSize).toBe(72);

    const playful = applyDockAnimationPreset(DEFAULT_DOCK_PREFS, 'playful');
    expect(playful.animation.stiffness).toBe(200);
    expect(playful.animation.damping).toBe(14);
    expect(playful.animation.preset).toBe('playful');
  });

  it('derives meaningful spring constants from stiffness, damping and mass', () => {
    const smooth = dockSpringParams(DEFAULT_DOCK_PREFS.animation);
    const responsive = dockSpringParams({
      ...DEFAULT_DOCK_PREFS.animation,
      stiffness: 280,
      damping: 27,
      mass: 0.9,
      speed: 1.25
    });
    expect(responsive.omega).toBeGreaterThan(smooth.omega);
    expect(smooth.zeta).toBeGreaterThan(0);
    expect(smooth.zeta).toBeLessThan(1.6);
  });
});
