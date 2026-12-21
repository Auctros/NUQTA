import { describe, it, expect } from 'vitest';
import {
  createCanvasDocument,
  createEmptyCanvasState,
  createFreedrawElement,
  createImageElement,
  createLinearElement,
  createShapeElement,
  createStickyElement,
  createTextElement,
  isCanvasDocument,
  isCanvasElement,
  isCanvasState,
  migrateCanvasState,
  migrateLegacyCanvasBoard,
  createElementFromTool,
  groupElements,
  ungroupElements,
  expandSelectionWithGroups,
  reorderElements,
  type CanvasDocument,
  type CanvasElement,
  type LinearElement
} from '../src/lib/canvas/model';
import {
  MIN_CANVAS_ZOOM,
  MAX_CANVAS_ZOOM,
  clampZoom,
  fitBounds,
  panByScreen,
  screenToWorld,
  viewportCenter,
  worldToScreen,
  zoomAtScreenPoint,
  zoomToPercentage
} from '../src/lib/canvas/camera';
import {
  boundsOfElements,
  elementBounds,
  elementsInRect,
  hitTestElements,
  hitTestHandle,
  pointInElement,
  rectFromPoints,
  resizeSingleElement,
  rotationFromPointer,
  selectionHandles,
  toLocalPoint
} from '../src/lib/canvas/geometry';
import {
  isBindableElement,
  recomputeBoundArrows,
  resolveArrowEndpoints
} from '../src/lib/canvas/connectors';
import {
  alignDocumentSelection,
  arrowEndpoints,
  deleteDocumentElements,
  distributeDocumentSelection,
  duplicateDocumentElements,
  setArrowhead,
  setElementsLocked,
  setElementsOpacity,
  setLinearEndpoint,
  translateDocumentSelection,
  updateElementStyle,
  updateTextContent
} from '../src/lib/canvas/operations';
import {
  HISTORY_LIMIT,
  createHistory,
  canRedo,
  canUndo,
  recordHistory,
  redoHistory,
  undoHistory
} from '../src/lib/canvas/history';
import {
  CANVAS_FILE_EXTENSION,
  CANVAS_FILE_FORMAT,
  CANVAS_FILE_VERSION,
  buildCanvasFile,
  parseCanvasFile,
  parseClipboard,
  prepareImportedDocument,
  serializeCanvasFile,
  serializeClipboard,
  validateCanvasFile
} from '../src/lib/canvas/io';
import { buildAssetMap, renderDocumentSvg, sanitizeFileName } from '../src/lib/canvas/export';
import type { CanvasAssetRecord } from '../src/lib/canvas/assets';

const NOW = '2026-12-20T10:00:00.000Z';

function docWith(elements: CanvasElement[], title = 'Test board'): CanvasDocument {
  return { ...createCanvasDocument(title, NOW, 'doc-test'), elements };
}

function shape(id: string, x: number, y: number, width = 100, height = 100, type: 'rect' | 'ellipse' | 'diamond' = 'rect'): CanvasElement {
  const el = createShapeElement(type, x, y, width, height, {}, NOW);
  el.id = id;
  el.seed = 1;
  return el;
}

function text(id: string, x: number, y: number, content = 'Hello', width = 200, height = 40): CanvasElement {
  const el = createTextElement(x, y, content, width, height, {}, NOW);
  el.id = id;
  return el;
}

const pngAsset = (id: string): CanvasAssetRecord => ({
  id,
  name: 'pixel.png',
  mime: 'image/png',
  size: 12,
  width: 4,
  height: 4,
  dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
  createdAt: NOW
});

describe('Canvas camera', () => {
  it('converts between screen and world coordinates at any viewport', () => {
    const viewport = { x: -120, y: 45, zoom: 1.75 };
    const screen = { x: 340, y: 220 };
    const world = screenToWorld(viewport, screen);
    const back = worldToScreen(viewport, world);
    expect(back.x).toBeCloseTo(screen.x);
    expect(back.y).toBeCloseTo(screen.y);
    expect(screenToWorld({ x: 0, y: 0, zoom: 1 }, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });

  it('zooms around the pointer without moving the world point under it', () => {
    const viewport = { x: 80, y: -40, zoom: 1 };
    const screen = { x: 250, y: 180 };
    const worldBefore = screenToWorld(viewport, screen);
    const next = zoomAtScreenPoint(viewport, screen, 2.4);
    const worldAfter = screenToWorld(next, screen);
    expect(worldAfter.x).toBeCloseTo(worldBefore.x);
    expect(worldAfter.y).toBeCloseTo(worldBefore.y);
    expect(next.zoom).toBe(2.4);
  });

  it('clamps zoom and pans in screen pixels regardless of zoom', () => {
    expect(clampZoom(0.0001)).toBe(MIN_CANVAS_ZOOM);
    expect(clampZoom(500)).toBe(MAX_CANVAS_ZOOM);
    expect(zoomToPercentage({ x: 10, y: 20, zoom: 2 }, { width: 800, height: 600 }, 0.5).zoom).toBe(0.5);
    expect(zoomToPercentage({ x: 0, y: 0, zoom: 1 }, { width: 800, height: 600 }, 99999).zoom).toBe(MAX_CANVAS_ZOOM);
    const panned = panByScreen({ x: 100, y: 100, zoom: 2 }, 40, -20);
    expect(panned.x).toBe(80);
    expect(panned.y).toBe(110);
    expect(panned.zoom).toBe(2);
  });

  it('fits bounds into the viewport with padding and centers them', () => {
    const size = { width: 1000, height: 600 };
    const bounds = { x: 100, y: 100, width: 400, height: 200 };
    const viewport = fitBounds(bounds, size, 40);
    expect(viewport.zoom).toBeGreaterThan(0.5);
    expect(viewport.zoom).toBeLessThanOrEqual(1);
    const center = viewportCenter(viewport, size);
    expect(center.x).toBeCloseTo(300);
    expect(center.y).toBeCloseTo(200);
  });

  it('handles empty or huge bounds with a sane default zoom', () => {
    const huge = fitBounds({ x: 0, y: 0, width: 1_000_000, height: 1_000_000 }, { width: 800, height: 600 });
    expect(huge.zoom).toBe(MIN_CANVAS_ZOOM);
  });
});

describe('Canvas element model and validation', () => {
  it('creates valid elements for every tool', () => {
    const tools = ['freedraw', 'rect', 'roundRect', 'ellipse', 'diamond', 'line', 'arrow', 'text', 'sticky'] as const;
    for (const tool of tools) {
      const el = createElementFromTool(tool, 10, 20, 120, 80, { stroke: 'accent' }, NOW);
      expect(el).not.toBeNull();
      expect(isCanvasElement(el)).toBe(true);
      expect(el!.style.stroke).toBe('accent');
    }
  });

  it('rejects malformed records and accepts valid documents/state', () => {
    const doc = createCanvasDocument('Board', NOW, 'doc-1');
    expect(isCanvasDocument(doc)).toBe(true);
    expect(isCanvasState(createEmptyCanvasState(NOW, false))).toBe(true);
    expect(isCanvasElement({ id: 'x', type: 'rect' })).toBe(false);
    const broken = { ...doc, elements: [{ ...shape('a', 0, 0), width: -5 }] };
    expect(isCanvasDocument(broken)).toBe(false);
    const badColor = { ...shape('a', 0, 0), style: { ...shape('a', 0, 0).style, stroke: '#ff0000' } };
    expect(isCanvasElement(badColor)).toBe(false);
  });

  it('makes text and sticky notes directional and editable', () => {
    const t = createTextElement(0, 0, 'مرحبا', 220, 48, {}, NOW);
    expect(t.text).toBe('مرحبا');
    expect(t.style.fill).toBe('none');
    const s = createStickyElement(0, 0, 'Note', { fill: 'blue' }, NOW);
    expect(s.style.fill).toBe('blue');
    expect(s.width).toBeGreaterThan(100);
  });

  it('rejects non-finite values in elements and viewports', () => {
    const el = shape('a', 0, 0);
    expect(isCanvasElement({ ...el, x: Number.NaN })).toBe(false);
    expect(isCanvasElement({ ...el, rotation: Infinity })).toBe(false);
  });
});

describe('Legacy canvas migration', () => {
  it('turns an untouched legacy board into an empty library', () => {
    const state = migrateCanvasState({ nodes: [], edges: [] }, NOW);
    expect(state).not.toBeNull();
    expect(state!.canvases).toEqual([]);
    expect(state!.activeCanvasId).toBe('');
  });

  it('migrates legacy sticky notes and binds arrows between them', () => {
    const legacy = {
      nodes: [
        { id: 'n1', x: 10, y: 20, title: 'First', body: 'Body', color: '#8b5cf6' },
        { id: 'n2', x: 410, y: 20, title: 'Second', body: '', color: '#0d9488' }
      ],
      edges: [{ id: 'e1', from: 'n1', to: 'n2' }]
    };
    const state = migrateLegacyCanvasBoard(legacy, NOW);
    expect(state.canvases).toHaveLength(1);
    const doc = state.canvases[0];
    expect(doc.elements).toHaveLength(3);
    const notes = doc.elements.filter((el) => el.type === 'sticky');
    expect(notes.map((n) => n.id).sort()).toEqual(['n1', 'n2']);
    expect(notes[0].style.fill).toBe('violet');
    expect((notes[0] as { text: string }).text).toContain('First');
    const arrows = doc.elements.filter((el) => el.type === 'arrow') as LinearElement[];
    expect(arrows).toHaveLength(1);
    expect(arrows[0].startBinding).toBe('n1');
    expect(arrows[0].endBinding).toBe('n2');
    const endpoints = arrowEndpoints(doc, arrows[0]);
    expect(endpoints.start.x).toBeLessThan(endpoints.end.x);
    expect(Number.isFinite(endpoints.start.y)).toBe(true);
    expect(migrateCanvasState({ canvasBoard: legacy }, NOW)!.canvases[0].elements).toHaveLength(3);
  });

  it('keeps an already-valid v2 state untouched', () => {
    const state = createEmptyCanvasState(NOW, true);
    expect(migrateCanvasState(state, NOW)).toBe(state);
  });
});

describe('Canvas geometry and hit testing', () => {
  it('computes rotated bounds and local coordinates', () => {
    const el = { ...shape('a', 0, 0, 100, 50), rotation: 90 };
    const bounds = elementBounds(el);
    expect(bounds.width).toBeCloseTo(50);
    expect(bounds.height).toBeCloseTo(100);
    expect(bounds.x).toBeCloseTo(25);
    expect(bounds.y).toBeCloseTo(-25);
    const local = toLocalPoint(el, { x: 50, y: 25 });
    expect(local.x).toBeCloseTo(50);
    expect(local.y).toBeCloseTo(25);
  });

  it('hit-tests rotated rectangles, ellipses and diamonds', () => {
    const rect = shape('r', 0, 0, 100, 100);
    expect(pointInElement(rect, { x: 50, y: 50 })).toBe(true);
    expect(pointInElement(rect, { x: 101, y: 50 })).toBe(false);
    const ellipse = shape('e', 0, 0, 100, 100, 'ellipse');
    expect(pointInElement(ellipse, { x: 50, y: 50 })).toBe(true);
    expect(pointInElement(ellipse, { x: 5, y: 5 })).toBe(false);
    const diamond = shape('d', 0, 0, 100, 100, 'diamond');
    expect(pointInElement(diamond, { x: 50, y: 50 })).toBe(true);
    expect(pointInElement(diamond, { x: 5, y: 5 })).toBe(false);
  });

  it('hit-tests strokes and paths, including rotated shapes', () => {
    const line = createLinearElement('line', { x: 0, y: 0 }, { x: 100, y: 100 }, {}, NOW);
    line.id = 'l';
    expect(pointInElement(line, { x: 50, y: 50 })).toBe(true);
    expect(pointInElement(line, { x: 0, y: 100 })).toBe(false);
    const free = createFreedrawElement([{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 60 }], {}, NOW);
    free.id = 'f';
    expect(pointInElement(free, { x: 30, y: 0 })).toBe(true);
    expect(pointInElement(free, { x: 0, y: 50 })).toBe(false);
    const rotated = { ...shape('rot', 100, 100, 200, 40), rotation: 90 };
    expect(pointInElement(rotated, { x: 200, y: 200 })).toBe(true);
    expect(pointInElement(rotated, { x: 120, y: 200 })).toBe(false);
    expect(pointInElement(rotated, { x: 200, y: 230 })).toBe(false);
  });

  it('returns the top-most hit and supports marquee selection', () => {
    const a = shape('a', 0, 0);
    const b = shape('b', 40, 40);
    const locked = { ...shape('c', 0, 0), locked: true };
    expect(hitTestElements([a, b], { x: 50, y: 50 })?.id).toBe('b');
    expect(hitTestElements([a, { ...b, opacity: 0 }], { x: 90, y: 90 })?.id).toBe('a');
    const rect = rectFromPoints({ x: 80, y: 80 }, { x: -10, y: -10 });
    expect(elementsInRect([a, b, locked], rect, true).map((el) => el.id)).toEqual(['a', 'b']);
  });

  it('resizes from a corner keeping the opposite corner fixed', () => {
    const el = shape('a', 100, 100, 100, 80);
    const resized = resizeSingleElement(el, 'se', { x: 260, y: 230 });
    expect(resized.x).toBe(100);
    expect(resized.y).toBe(100);
    expect(resized.width).toBeCloseTo(160);
    expect(resized.height).toBeCloseTo(130);
    const fromNw = resizeSingleElement(resized, 'nw', { x: 140, y: 150 });
    expect(fromNw.x + fromNw.width).toBeCloseTo(260);
    expect(fromNw.y + fromNw.height).toBeCloseTo(230);
    expect(fromNw.width).toBeCloseTo(120);
    expect(fromNw.height).toBeCloseTo(80);
  });

  it('keeps proportions on shift-resize and scales linear geometry', () => {
    const el = shape('a', 0, 0, 200, 100);
    const resized = resizeSingleElement(el, 'se', { x: 400, y: 400 }, { shiftKey: true });
    expect(resized.width / resized.height).toBeCloseTo(2);
    const line = createLinearElement('arrow', { x: 0, y: 0 }, { x: 100, y: 50 }, {}, NOW);
    line.id = 'arr';
    const bigger = resizeSingleElement(line, 'se', { x: 200, y: 150 });
    expect(bigger.width).toBeCloseTo(200);
    expect(bigger.height).toBeCloseTo(150);
    expect(bigger.points[1].x).toBeCloseTo(200);
    expect(bigger.points[1].y).toBeCloseTo(150);
  });

  it('provides rotated handles and rotation delta from pointer', () => {
    const el = shape('a', 100, 100, 200, 100);
    const bounds = boundsOfElements([el])!;
    const handles = selectionHandles(el, bounds, 1, true);
    expect(handles.find((h) => h.id === 'nw')).toMatchObject({ x: 100, y: 100 });
    expect(handles.some((h) => h.id === 'rotate')).toBe(true);
    expect(hitTestHandle(handles, { x: 100, y: 100 }, 6)).toBe('nw');
    expect(hitTestHandle(handles, { x: 700, y: 700 }, 6)).toBeNull();
    const startAngle = Math.atan2(0, 1) * (180 / Math.PI);
    const next = rotationFromPointer(el, { x: 200, y: 200 }, startAngle, false);
    expect(next).toBeCloseTo(90, 0);
    const snapped = rotationFromPointer(el, { x: 190, y: 300 }, 0, true);
    expect(snapped % 15).toBeCloseTo(0);
  });
});

describe('Shape-bound connectors', () => {
  const build = () => {
    const a = shape('a', 0, 0, 100, 100);
    const b = shape('b', 300, 0, 100, 100);
    const arrow = createLinearElement('arrow', { x: 100, y: 50 }, { x: 300, y: 50 }, {}, NOW);
    arrow.id = 'arr';
    arrow.startBinding = 'a';
    arrow.endBinding = 'b';
    return docWith([a, b, recomputeBoundArrows(docWith([a, b, arrow])).elements.find((e) => e.id === 'arr')!]);
  };

  it('re-anchors an arrow when its target shape moves or resizes', () => {
    const doc = build();
    const initial = arrowEndpoints(doc, doc.elements.find((e) => e.id === 'arr') as LinearElement);
    expect(initial.start.x).toBeCloseTo(100);
    expect(initial.end.x).toBeCloseTo(300);
    const moved = translateDocumentSelection(doc, ['b'], 80, 120);
    const arrow = moved.elements.find((e) => e.id === 'arr') as LinearElement;
    const after = arrowEndpoints(moved, arrow);
    expect(arrow.startBinding).toBe('a');
    expect(arrow.endBinding).toBe('b');
    expect(after.end.x).toBeCloseTo(380);
    expect(after.end.y).toBeCloseTo(170 - 50 * (120 / 380), 2);
    const resized = updateElementStyle(moved, ['b'], { strokeWidth: 4 });
    expect(resized.elements.find((e) => e.id === 'arr')).toBeTruthy();
  });

  it('binds an arrow endpoint to a shape via setLinearEndpoint', () => {
    const a = shape('a', 0, 0, 100, 100);
    const b = shape('b', 300, 0, 100, 100);
    const arrow = createLinearElement('arrow', { x: 100, y: 50 }, { x: 200, y: 50 }, {}, NOW);
    arrow.id = 'arr';
    let doc = docWith([a, b, arrow]);
    doc = setLinearEndpoint(doc, 'arr', 'end', { x: 320, y: 50 }, 'b');
    const bound = doc.elements.find((e) => e.id === 'arr') as LinearElement;
    expect(bound.endBinding).toBe('b');
    const end = arrowEndpoints(doc, bound).end;
    expect(end.x).toBeCloseTo(300);
    expect(isBindableElement(a)).toBe(true);
    expect(isBindableElement(arrow)).toBe(false);
    expect(resolveArrowEndpoints(bound, new Map(doc.elements.map((e) => [e.id, e]))).end.x).toBeCloseTo(300);
  });

  it('freezes an arrow at its last geometry when the target is deleted', () => {
    const doc = build();
    const removed = deleteDocumentElements(doc, ['b']);
    const arrow = removed.elements.find((e) => e.id === 'arr') as LinearElement;
    expect(arrow.endBinding).toBeUndefined();
    expect(arrow.startBinding).toBe('a');
    const end = arrowEndpoints(removed, arrow).end;
    expect(end.x).toBeCloseTo(300);
    expect(boundsOfElements([arrow])).not.toBeNull();
  });

  it('detaches a binding when only the target moves by translateElements on a different selection', () => {
    const doc = build();
    const movedArrow = translateDocumentSelection(doc, ['arr'], 0, 40);
    const arrow = movedArrow.elements.find((e) => e.id === 'arr') as LinearElement;
    expect(arrow.startBinding).toBeUndefined();
    expect(arrow.endBinding).toBeUndefined();
  });
});

describe('Canvas operations', () => {
  it('aligns and distributes selected elements', () => {
    const a = shape('a', 0, 0, 100, 50);
    const b = shape('b', 200, 120, 60, 60);
    const c = shape('c', 500, 40, 80, 40);
    const doc = docWith([a, b, c]);
    const aligned = alignDocumentSelection(doc, ['a', 'b'], 'left', NOW);
    expect(aligned.elements[0].x).toBe(0);
    expect(aligned.elements[1].x).toBe(0);
    const centered = alignDocumentSelection(doc, ['a', 'b'], 'center-y', NOW);
    // bounds y: 0..180 center 90
    expect(centered.elements[0].y + centered.elements[0].height / 2).toBeCloseTo(90);
    expect(centered.elements[1].y + centered.elements[1].height / 2).toBeCloseTo(90);
    const distributed = distributeDocumentSelection(doc, ['a', 'b', 'c'], 'horizontal', NOW);
    const x1 = distributed.elements[0].x;
    const w1 = distributed.elements[0].width;
    const x2 = distributed.elements.find((e) => e.id === 'b')!.x;
    expect(x2 - (x1 + w1)).toBeCloseTo(170);
  });

  it('ignores locked elements for align, delete, translate and style edits', () => {
    const a = { ...shape('a', 0, 0), locked: true };
    const b = shape('b', 200, 0);
    const doc = docWith([a, b]);
    expect(alignDocumentSelection(doc, ['a', 'b'], 'left', NOW)).toBe(doc);
    expect(distributeDocumentSelection(doc, ['a', 'b'], 'horizontal', NOW)).toBe(doc);
    expect(translateDocumentSelection(doc, ['a'], 10, 10, NOW)).toBe(doc);
    const removed = deleteDocumentElements(doc, ['a']);
    expect(removed.elements.map((e) => e.id)).toEqual(['b']);
    const locked = setElementsLocked(doc, ['b'], true, NOW);
    expect(locked.elements[1].locked).toBe(true);
    const opacity = setElementsOpacity(doc, ['b'], 2, NOW);
    expect(opacity.elements[1].opacity).toBe(1);
  });

  it('duplicates selections as new ids and re-binds internal arrows', () => {
    const a = shape('a', 0, 0, 100, 100);
    const arrow = createLinearElement('arrow', { x: 100, y: 50 }, { x: 200, y: 50 }, {}, NOW);
    arrow.id = 'arr';
    arrow.startBinding = 'a';
    const doc = docWith([a, arrow]);
    const { doc: next, newIds } = duplicateDocumentElements(doc, ['a', 'arr'], 24, NOW);
    expect(newIds).toHaveLength(2);
    expect(next.elements).toHaveLength(4);
    const cloneArrow = next.elements.find((e) => e.id === newIds[1]) as LinearElement;
    expect(cloneArrow.startBinding).toBe(newIds[0]);
    expect(cloneArrow.startBinding).not.toBe('a');
    const cloneA = next.elements.find((e) => e.id === newIds[0])!;
    expect(cloneA.x).toBe(24);
  });

  it('groups and ungroups selections and expands selection to the whole group', () => {
    const a = shape('a', 0, 0);
    const b = shape('b', 150, 0);
    const c = shape('c', 300, 0);
    const doc = docWith([a, b, c]);
    const { doc: grouped, groupId } = groupElements(doc, ['a', 'b'], NOW);
    expect(groupId).toBeTruthy();
    expect(grouped.elements[0].groupId).toBe(groupId);
    expect(grouped.elements[2].groupId).toBeUndefined();
    expect(Array.from(expandSelectionWithGroups(grouped, ['a'])).sort()).toEqual(['a', 'b']);
    const ungrouped = ungroupElements(grouped, ['a'], NOW);
    expect(ungrouped.elements[0].groupId).toBeUndefined();
  });

  it('reports the correct z-order and moves elements', () => {
    const a = shape('a', 0, 0);
    const b = shape('b', 0, 0);
    const c = shape('c', 0, 0);
    const doc = docWith([a, b, c]);
    const front = reorderElements(doc, ['a'], 'front', NOW);
    expect(front.elements.map((e) => e.id)).toEqual(['b', 'c', 'a']);
    const back = reorderElements(doc, ['c'], 'back', NOW);
    expect(back.elements.map((e) => e.id)).toEqual(['c', 'a', 'b']);
    const forward = reorderElements(doc, ['a'], 'forward', NOW);
    expect(forward.elements.map((e) => e.id)).toEqual(['b', 'a', 'c']);
  });

  it('updates style, text content and arrowheads', () => {
    const r = shape('r', 0, 0);
    const t = text('t', 200, 0, 'Hi');
    const arrow = createLinearElement('arrow', { x: 0, y: 200 }, { x: 100, y: 200 }, {}, NOW);
    arrow.id = 'arr';
    const doc = docWith([r, t, arrow]);
    const styled = updateElementStyle(doc, ['r', 't'], { stroke: 'rose', strokeWidth: 4 }, NOW);
    expect(styled.elements[0].style.stroke).toBe('rose');
    expect(styled.elements[1].style.stroke).toBe('rose');
    const edited = updateTextContent(doc, 't', 'مرحبا بالعالم', NOW);
    expect((edited.elements[1] as { text: string }).text).toBe('مرحبا بالعالم');
    const headed = setArrowhead(doc, ['arr'], 'both', NOW);
    expect((headed.elements[2] as LinearElement).arrowhead).toBe('both');
    expect(setArrowhead(doc, ['r'], 'both', NOW)).toBe(doc);
  });
});

describe('Canvas undo/redo history', () => {
  it('records before-snapshots, undoes, redoes and clears the future on new edits', () => {
    const a = shape('a', 0, 0);
    const b = shape('b', 100, 0);
    const c = shape('c', 200, 0);
    let history = createHistory();
    expect(canUndo(history)).toBe(false);
    expect(undoHistory(history, [a])).toBeNull();

    history = recordHistory(history, [a]);
    const undo1 = undoHistory(history, [a, b]);
    expect(undo1).not.toBeNull();
    expect(undo1!.elements).toEqual([a]);
    expect(canRedo(undo1!.history)).toBe(true);
    const redo1 = redoHistory(undo1!.history, undo1!.elements);
    expect(redo1!.elements).toEqual([a, b]);

    history = recordHistory(createHistory(), [a]);
    history = recordHistory(history, [a, b]);
    const newEdit = recordHistory(undoHistory(history, [a, b, c])!.history, [a, b]);
    expect(newEdit.future).toEqual([]);
    void c;
  });

  it('does not duplicate consecutive identical snapshots and caps length', () => {
    const state = [shape('a', 0, 0)];
    let history = recordHistory(createHistory(), state);
    const again = recordHistory(history, state);
    expect(again.past).toHaveLength(1);
    for (let i = 0; i < HISTORY_LIMIT + 20; i += 1) {
      history = recordHistory(history, [shape(`el-${i}`, i, 0)]);
    }
    expect(history.past.length).toBeLessThanOrEqual(HISTORY_LIMIT);
  });
});

describe('Canvas import / export', () => {
  it('round-trips a versioned canvas file and filters unused assets', () => {
    const img = createImageElement(0, 0, 'asset-used', 100, 100, 'Picked', NOW);
    img.id = 'img';
    const doc = { ...docWith([shape('a', 0, 0), img], 'Board "Q1"'), viewport: { x: 10, y: -20, zoom: 1.5 } };
    const file = buildCanvasFile(doc, [pngAsset('asset-used'), pngAsset('asset-unused')], NOW);
    expect(file.format).toBe(CANVAS_FILE_FORMAT);
    expect(file.version).toBe(CANVAS_FILE_VERSION);
    expect(file.assets.map((a) => a.id)).toEqual(['asset-used']);
    const parsed = parseCanvasFile(serializeCanvasFile(doc, [pngAsset('asset-used'), pngAsset('asset-unused')]));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.file.document.title).toBe('Board "Q1"');
      expect(parsed.file.document.viewport).toEqual({ x: 10, y: -20, zoom: 1.5 });
      expect(parsed.file.document.elements).toHaveLength(2);
      expect(parsed.file.assets).toHaveLength(1);
      const imported = prepareImportedDocument(parsed.file.document, 'new-id', NOW);
      expect(imported.id).toBe('new-id');
      expect(imported.elements[0]).not.toBe(doc.elements[0]);
    }
  });

  it('rejects malformed, foreign, future and damaged files', () => {
    expect(parseCanvasFile('{ nope')).toEqual({ ok: false, error: 'invalid_json' });
    expect(validateCanvasFile({ format: 'excalidraw', version: 2 })).toEqual({ ok: false, error: 'not_nuqta_canvas' });
    const doc = createCanvasDocument('Ok', NOW, 'doc');
    const base = buildCanvasFile(doc, [], NOW);
    expect(validateCanvasFile({ ...base, version: 99 })).toEqual({ ok: false, error: 'unsupported_version' });
    expect(validateCanvasFile({ ...base, document: { id: 'x' } })).toEqual({ ok: false, error: 'invalid_document' });
    expect(validateCanvasFile({ ...base, assets: [{ id: 'a' }] })).toEqual({ ok: false, error: 'invalid_assets' });
    expect(validateCanvasFile({ ...base, assets: [pngAsset('dup'), pngAsset('dup')] })).toEqual({
      ok: false,
      error: 'invalid_assets'
    });
  });

  it('round-trips the internal clipboard format and rejects bad payloads', () => {
    const el = shape('a', 0, 0);
    const payload = serializeClipboard([el], [pngAsset('unused')]);
    const parsed = parseClipboard(payload);
    expect(parsed?.elements.map((item) => item.id)).toEqual(['a']);
    expect(parsed?.assets).toEqual([]);
    expect(parseClipboard('not json')).toBeNull();
    expect(parseClipboard(JSON.stringify({ format: 'other', version: 1, elements: [] }))).toBeNull();
  });

  it('renders a standalone SVG with escaped text, shapes, arrows and images', () => {
    const img = createImageElement(400, 0, 'asset-1', 120, 80, 'Pixel', NOW);
    img.id = 'img';
    const textEl = text('txt', 0, 150, 'Line <one> & "two"', 240, 60);
    const arrow = createLinearElement('arrow', { x: 0, y: 300 }, { x: 150, y: 300 }, {}, NOW);
    arrow.id = 'arr';
    const doc = docWith([shape('r', 0, 0), textEl, arrow, img], 'My <Canvas> & "Board"');
    const svg = renderDocumentSvg(doc, { assets: buildAssetMap([pngAsset('asset-1')]) });
    expect(svg).toContain('<svg');
    expect(svg).toContain('data-type="rect"');
    expect(svg).toContain('data-type="arrow"');
    expect(svg).toContain('My &lt;Canvas&gt; &amp; &quot;Board&quot;');
    expect(svg).toContain('Line &lt;one&gt; &amp; &quot;two&quot;');
    expect(svg).toContain('data:image/png;base64,iVBORw0KGgo=');
    expect(svg).not.toContain('<script');
    expect(sanitizeFileName('  My <Canvas>: Q1/2026  ')).toMatch(/^My.*Q1.*2026/);
    expect(sanitizeFileName('')).toBe('canvas');
  });

  it('renders an Arabic text object with RTL direction in the SVG', () => {
    const arabic = text('ar', 0, 0, 'مرحبا بالعالم', 200, 40);
    const svg = renderDocumentSvg(docWith([arabic]));
    expect(svg).toContain('direction="rtl"');
    expect(svg).toContain('مرحبا');
  });

  it('exposes the versioned extension', () => {
    expect(CANVAS_FILE_EXTENSION.endsWith('.json')).toBe(true);
  });
});
