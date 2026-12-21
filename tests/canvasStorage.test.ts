import { describe, it, expect } from 'vitest';
import { NuqtaStorageEngine } from '../src/lib/storage';
import { parseBackup } from '../src/lib/backupSchema';
import { NuqtaIndexedDB, STORES } from '../src/lib/indexedDB';
import {
  CANVAS_SCHEMA_VERSION,
  createCanvasDocument,
  createEmptyCanvasState,
  createImageElement,
  createShapeElement,
  createStickyElement,
  type CanvasState
} from '../src/lib/canvas/model';
import type { CanvasAssetRecord } from '../src/lib/canvas/assets';
import {
  getCanvasAssetDataUrl,
  hydrateCanvasAssets,
  listCachedCanvasAssets,
  registerCanvasAssets,
  resetCanvasAssetCacheForTests,
  saveCanvasAsset,
  subscribeCanvasAssets
} from '../src/lib/canvas/assets';

const NOW = '2026-12-20T10:00:00.000Z';
const tick = () => new Promise((resolve) => setTimeout(resolve, 50));

function sampleState(): CanvasState {
  const doc = createCanvasDocument('Research map', NOW, 'doc-research');
  const sticky = createStickyElement(40, 60, 'Question', { fill: 'amber' }, NOW);
  sticky.id = 'sticky-1';
  const img = createImageElement(300, 60, 'asset-1', 120, 80, 'pixel.png', NOW);
  img.id = 'img-1';
  doc.elements = [sticky, img];
  doc.viewport = { x: -50, y: 25, zoom: 1.25 };
  doc.settings = { grid: 'lines', snapToGrid: true, gridSize: 32 };
  return {
    schemaVersion: CANVAS_SCHEMA_VERSION,
    canvases: [doc, createCanvasDocument('Second board', NOW, 'doc-second')],
    activeCanvasId: 'doc-research',
    updatedAt: NOW
  };
}

const asset: CanvasAssetRecord = {
  id: 'asset-1',
  name: 'pixel.png',
  mime: 'image/png',
  size: 12,
  width: 4,
  height: 4,
  dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
  createdAt: NOW
};

const legacyBoard = {
  nodes: [{ id: 'n1', x: 12, y: 24, title: 'Idea', body: 'Notes', color: '#8b5cf6' }],
  edges: []
};

describe('Canvas v2 storage', () => {
  it('starts as an empty library without writing anything on read', () => {
    const state = NuqtaStorageEngine.getCanvasState();
    expect(state.canvases).toEqual([]);
    expect(state.activeCanvasId).toBe('');
    expect(localStorage.length).toBe(0);
    expect(NuqtaStorageEngine.isEmpty()).toBe(true);
  });

  it('saves and reloads multiple canvas documents with their own viewport and settings', () => {
    const state = sampleState();
    expect(NuqtaStorageEngine.saveCanvasState(state)).toBe(true);
    const loaded = NuqtaStorageEngine.getCanvasState();
    expect(loaded).toEqual(state);
    expect(loaded.canvases[0].viewport).toEqual({ x: -50, y: 25, zoom: 1.25 });
    expect(loaded.canvases[0].settings).toEqual({ grid: 'lines', snapToGrid: true, gridSize: 32 });
    expect(loaded.canvases[1].title).toBe('Second board');
    // Persisted under the existing v1 key so older installs/tools keep finding it.
    expect(localStorage.getItem('nuqta_canvas_v1')).toContain('"schemaVersion":2');
  });

  it('rejects malformed state without touching what is stored', () => {
    const state = sampleState();
    NuqtaStorageEngine.saveCanvasState(state);
    const before = localStorage.getItem('nuqta_canvas_v1');
    expect(NuqtaStorageEngine.saveCanvasState({ ...state, schemaVersion: 99 } as unknown as CanvasState)).toBe(false);
    expect(NuqtaStorageEngine.saveCanvasState({ ...state, canvases: [{ id: 'x' }] } as unknown as CanvasState)).toBe(false);
    expect(localStorage.getItem('nuqta_canvas_v1')).toBe(before);
  });

  it('migrates a legacy single board on read without rewriting storage', () => {
    NuqtaStorageEngine.saveCanvasBoard(legacyBoard);
    const rawBefore = localStorage.getItem('nuqta_canvas_v1');
    const state = NuqtaStorageEngine.getCanvasState();
    expect(state.canvases).toHaveLength(1);
    expect(state.canvases[0].title).toBe('Ideas board');
    expect(state.canvases[0].elements.some((el) => el.type === 'sticky')).toBe(true);
    expect(state.activeCanvasId).toBe(state.canvases[0].id);
    expect(localStorage.getItem('nuqta_canvas_v1')).toBe(rawBefore);
    // The legacy reader still sees the untouched legacy board.
    expect(NuqtaStorageEngine.getCanvasBoard()).toEqual(legacyBoard);
  });

  it('keeps the legacy board reader from misreading a v2 state', () => {
    NuqtaStorageEngine.saveCanvasState(sampleState());
    expect(NuqtaStorageEngine.getCanvasBoard()).toEqual({ nodes: [], edges: [] });
    expect(NuqtaStorageEngine.isEmpty()).toBe(false);
  });

  it('treats an untouched empty legacy board as an empty library', () => {
    NuqtaStorageEngine.saveCanvasBoard({ nodes: [], edges: [] });
    const state = NuqtaStorageEngine.getCanvasState();
    expect(state.canvases).toEqual([]);
    expect(NuqtaStorageEngine.isEmpty()).toBe(true);
  });
});

describe('Canvas backup and restore', () => {
  it('exports the v2 canvas state and image assets, and restores them all-or-nothing', async () => {
    const state = sampleState();
    NuqtaStorageEngine.saveCanvasState(state);
    registerCanvasAssets([asset], false);

    const file = NuqtaStorageEngine.exportFullBackup();
    const parsed = parseBackup(file);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.version).toBe(8);
    expect(parsed.data.canvas).toEqual(state);
    expect(parsed.data.canvasAssets).toEqual([asset]);
    expect(parsed.data.canvasBoard).toBeUndefined();

    // Wipe in memory, then restore from the backup.
    NuqtaStorageEngine.saveCanvasState(createEmptyCanvasState(NOW, false));
    resetCanvasAssetCacheForTests();
    expect(NuqtaStorageEngine.getCanvasState().canvases).toEqual([]);
    expect(listCachedCanvasAssets()).toEqual([]);

    expect(NuqtaStorageEngine.importBackup(file)).toMatchObject({ ok: true, version: 8 });
    const restored = NuqtaStorageEngine.getCanvasState();
    expect(restored).toEqual(state);
    expect(getCanvasAssetDataUrl('asset-1')).toBe(asset.dataUrl);
    await tick();
    expect(await NuqtaIndexedDB.getAll<CanvasAssetRecord>(STORES.CANVAS_ASSETS)).toEqual([asset]);
  });

  it('accepts an older backup that only carries the legacy canvas board', () => {
    const legacyFile = JSON.stringify({
      app: 'nuqta',
      version: 7,
      exportedAt: NOW,
      data: { tasks: [], habits: [], goals: [], canvasBoard: legacyBoard }
    });
    expect(parseBackup(legacyFile).ok).toBe(true);
    expect(NuqtaStorageEngine.importBackup(legacyFile)).toMatchObject({ ok: true, version: 7 });
    expect(NuqtaStorageEngine.getCanvasBoard()).toEqual(legacyBoard);
    const migrated = NuqtaStorageEngine.getCanvasState();
    expect(migrated.canvases).toHaveLength(1);
    expect(migrated.canvases[0].elements.length).toBeGreaterThan(0);
  });

  it('rejects a backup whose canvas or canvasAssets section is invalid, changing nothing', () => {
    NuqtaStorageEngine.saveTasks([] as never);
    NuqtaStorageEngine.saveCanvasState(sampleState());
    const before = JSON.stringify(Object.entries(localStorage).sort());
    const base = { app: 'nuqta', version: 8, exportedAt: NOW };

    const badCanvas = JSON.stringify({ ...base, data: { canvas: { schemaVersion: 2, canvases: [{ id: 'x' }], activeCanvasId: 'x' } } });
    expect(NuqtaStorageEngine.importBackup(badCanvas)).toMatchObject({ ok: false, error: 'invalid_section', section: 'canvas' });

    const danglingActive = JSON.stringify({
      ...base,
      data: { canvas: { ...sampleState(), activeCanvasId: 'missing' } }
    });
    expect(NuqtaStorageEngine.importBackup(danglingActive)).toMatchObject({ ok: false, error: 'invalid_section', section: 'canvas' });

    const badAsset = JSON.stringify({ ...base, data: { canvasAssets: [{ ...asset, mime: 'text/html' }] } });
    expect(NuqtaStorageEngine.importBackup(badAsset)).toMatchObject({ ok: false, error: 'invalid_section', section: 'canvasAssets' });

    const duplicateAsset = JSON.stringify({ ...base, data: { canvasAssets: [asset, { ...asset }] } });
    expect(NuqtaStorageEngine.importBackup(duplicateAsset)).toMatchObject({ ok: false, error: 'invalid_section', section: 'canvasAssets' });

    expect(JSON.stringify(Object.entries(localStorage).sort())).toBe(before);
  });
});

describe('Canvas mirror recovery', () => {
  it('recovers a v2 canvas state from IndexedDB when its localStorage key is missing', async () => {
    const state = sampleState();
    NuqtaStorageEngine.saveCanvasState(state);
    await tick();
    localStorage.removeItem('nuqta_canvas_v1');

    expect(await NuqtaStorageEngine.recoverCanvasFromMirrorIfNeeded()).toBe(true);
    expect(NuqtaStorageEngine.getCanvasState()).toEqual(state);
  });

  it('still recovers a legacy mirrored board as a legacy board', async () => {
    NuqtaStorageEngine.saveCanvasBoard(legacyBoard);
    await tick();
    localStorage.removeItem('nuqta_canvas_v1');

    expect(await NuqtaStorageEngine.recoverCanvasFromMirrorIfNeeded()).toBe(true);
    expect(NuqtaStorageEngine.getCanvasBoard()).toEqual(legacyBoard);
  });

  it('does not overwrite a present v2 canvas key from the mirror', async () => {
    const state = sampleState();
    NuqtaStorageEngine.saveCanvasState(state);
    await tick();
    const empty = createEmptyCanvasState(NOW, false);
    localStorage.setItem('nuqta_canvas_v1', JSON.stringify(empty));

    expect(await NuqtaStorageEngine.recoverCanvasFromMirrorIfNeeded()).toBe(false);
    expect(NuqtaStorageEngine.getCanvasState()).toEqual(empty);
  });
});

describe('Canvas image assets', () => {
  it('persists assets in their own IndexedDB store, never inside the scene record', async () => {
    const state = sampleState();
    expect(NuqtaStorageEngine.saveCanvasState(state)).toBe(true);
    const rawScene = localStorage.getItem('nuqta_canvas_v1') ?? '';
    expect(rawScene).toContain('asset-1');
    expect(rawScene).not.toContain('data:image/png;base64');

    expect(await saveCanvasAsset(asset)).toBe(true);
    expect(getCanvasAssetDataUrl('asset-1')).toBe(asset.dataUrl);
    expect(NuqtaStorageEngine.getCanvasAssets()).toEqual([asset]);
    expect(await NuqtaIndexedDB.getAll<CanvasAssetRecord>(STORES.CANVAS_ASSETS)).toEqual([asset]);
  });

  it('notifies subscribers when hydration loads assets after first paint', async () => {
    resetCanvasAssetCacheForTests();
    await NuqtaIndexedDB.put(STORES.CANVAS_ASSETS, asset);
    expect(listCachedCanvasAssets()).toEqual([]);
    let notified = 0;
    const unsubscribe = subscribeCanvasAssets(() => {
      notified += 1;
    });
    await hydrateCanvasAssets();
    unsubscribe();
    await tick();
    expect(notified).toBe(1);
    expect(getCanvasAssetDataUrl('asset-1')).toBe(asset.dataUrl);
  });

  it('refuses unsupported or oversized asset records', async () => {
    expect(await saveCanvasAsset({ ...asset, id: 'bad-mime', mime: 'text/html' })).toBe(false);
    expect(await saveCanvasAsset({ ...asset, id: 'bad-url', dataUrl: 'https://example.com/a.png' })).toBe(false);
    expect(getCanvasAssetDataUrl('bad-mime')).toBeNull();
  });

  it('is ignored by the legacy shape factory and keeps shape elements valid', () => {
    const shape = createShapeElement('rect', 0, 0, 50, 50, {}, NOW);
    expect(shape.type).toBe('rect');
    expect(shape.style.stroke).toBe('ink');
  });
});
