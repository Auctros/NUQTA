import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CanvasDocument,
  CanvasElement,
  CanvasPoint,
  CanvasViewport,
  LinearElement
} from '../../lib/canvas/model';
import {
  createElementFromTool,
  createFreedrawElement,
  createLinearElement,
  expandSelectionWithGroups,
  updateElement
} from '../../lib/canvas/model';
import {
  boundsOfElements,
  degToRad,
  elementCenter,
  elementCorners,
  elementsInRect,
  angleFromElementCenter,
  hitTestElements,
  hitTestHandle,
  rectFromPoints,
  rotateVector,
  rotationFromPointer,
  selectionHandles,
  type ResizeHandle
} from '../../lib/canvas/geometry';
import {
  clampZoom,
  panByScreen,
  screenToWorld,
  type CanvasRect
} from '../../lib/canvas/camera';
import {
  arrowEndpoints,
  deleteDocumentElements,
  recomputeDocumentConnectors,
  resizeDocumentSelection,
  setLinearEndpoint,
  translateDocumentSelection
} from '../../lib/canvas/operations';
import { isBindableElement } from '../../lib/canvas/connectors';
import { useCanvasAssetVersion } from '../../lib/canvas/assets';
import { ElementView } from './ElementView';
import type { CanvasEditor } from './useCanvasEditor';

type DrawTool = 'freedraw' | 'rect' | 'roundRect' | 'ellipse' | 'diamond' | 'line' | 'arrow';
const SHAPE_TOOLS: DrawTool[] = ['rect', 'roundRect', 'ellipse', 'diamond', 'line', 'arrow'];

type Interaction =
  | { kind: 'pan'; pointerId: number; startClient: CanvasPoint; startViewport: CanvasViewport }
  | { kind: 'move'; pointerId: number; startWorld: CanvasPoint; startDoc: CanvasDocument; ids: string[] }
  | { kind: 'resize'; pointerId: number; handle: ResizeHandle; startDoc: CanvasDocument; ids: string[] }
  | { kind: 'rotate'; pointerId: number; elementId: string; startDoc: CanvasDocument; startAngle: number }
  | { kind: 'marquee'; pointerId: number; startWorld: CanvasPoint; additive: boolean; baseSelection: string[]; moved: boolean }
  | { kind: 'draw'; pointerId: number; tool: DrawTool; startWorld: CanvasPoint; lastWorld: CanvasPoint; points: CanvasPoint[]; moved: boolean }
  | { kind: 'endpoint'; pointerId: number; elementId: string; which: 'start' | 'end'; startDoc: CanvasDocument }
  | { kind: 'erase'; pointerId: number; erased: Set<string> }
  | {
      kind: 'place';
      pointerId: number;
      tool: 'text' | 'sticky';
      world: CanvasPoint;
      worldRaw: CanvasPoint;
    };

interface PinchState {
  idA: number;
  idB: number;
  startDist: number;
  startViewport: CanvasViewport;
  worldAtMid: CanvasPoint;
}

export interface CanvasSurfaceProps {
  editor: CanvasEditor;
  onPickImage: (world?: CanvasPoint) => void;
}

function snapValue(value: number, grid: number): number {
  return Math.round(value / grid) * grid;
}

function snapPoint(point: CanvasPoint, snap: boolean, grid: number): CanvasPoint {
  if (!snap) return point;
  return { x: snapValue(point.x, grid), y: snapValue(point.y, grid) };
}

function defaultElement(tool: DrawTool, start: CanvasPoint, style: CanvasEditor['currentStyle']): CanvasElement | null {
  switch (tool) {
    case 'rect':
    case 'roundRect':
      return createElementFromTool(tool, start.x, start.y, 180, 110, style);
    case 'ellipse':
    case 'diamond':
      return createElementFromTool(tool, start.x, start.y, 150, 110, style);
    case 'line':
    case 'arrow':
      return createLinearElement(tool, start, { x: start.x + 160, y: start.y }, style);
    default:
      return null;
  }
}

export const CanvasSurface: React.FC<CanvasSurfaceProps> = ({ editor, onPickImage }) => {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef(editor);
  editorRef.current = editor;
  // Re-render whenever IndexedDB hydration brings image assets into the cache.
  useCanvasAssetVersion();

  const interactionRef = useRef<Interaction | null>(null);
  const pointersRef = useRef<Map<number, CanvasPoint>>(new Map());
  const pinchRef = useRef<PinchState | null>(null);
  const spaceRef = useRef(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [draftEl, setDraftEl] = useState<CanvasElement | null>(null);
  const [marquee, setMarquee] = useState<CanvasRect | null>(null);
  const [bindTargetId, setBindTargetId] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);

  const doc = editor.doc;
  const viewport = doc?.viewport ?? { x: 0, y: 0, zoom: 1 };
  const zoom = viewport.zoom;
  const strings = editor.strings;
  const theme = editor.canvasTheme;

  /* ---------------------------------------------------------- surface size */
  useEffect(() => {
    const el = surfaceRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      editorRef.current.setSurfaceSize({
        width: Math.max(1, Math.round(rect.width)),
        height: Math.max(1, Math.round(rect.height))
      });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onBlur = () => {
      if (!spaceRef.current) return;
      spaceRef.current = false;
      setSpaceHeld(false);
    };
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, []);

  /* ---------------------------------------------------------------- wheel */
  useEffect(() => {
    const el = surfaceRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      const current = editorRef.current;
      if (!current.doc) return;
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const screen = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      if (event.ctrlKey || event.metaKey) {
        const factor = Math.exp(-event.deltaY * 0.0015);
        if (!Number.isFinite(factor) || Math.abs(factor - 1) < 0.0001) return;
        current.zoomBy(factor, screen);
      } else {
        let dx = -event.deltaX;
        let dy = -event.deltaY;
        if (event.shiftKey && Math.abs(dx) < 0.01) {
          dx = dy;
          dy = 0;
        }
        current.panViewport(dx, dy);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const screenPoint = useCallback((clientX: number, clientY: number): CanvasPoint => {
    const el = surfaceRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }, []);

  const toWorld = useCallback(
    (clientX: number, clientY: number): CanvasPoint => {
      const current = editorRef.current;
      const active = current.currentDoc();
      const screen = screenPoint(clientX, clientY);
      return active ? screenToWorld(active.viewport, screen) : screen;
    },
    [screenPoint]
  );

  const clearTransient = useCallback(() => {
    setDraftEl(null);
    setMarquee(null);
    setBindTargetId(null);
  }, []);

  /* ------------------------------------------------------------ pointerdown */
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button === 2) return;
    const root = surfaceRef.current;
    if (!root) return;
    const current = editorRef.current;
    if (!current.currentDoc()) return;

    root.focus({ preventScroll: true });
    try {
      root.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    const screen = screenPoint(event.clientX, event.clientY);
    pointersRef.current.set(event.pointerId, screen);

    // Two fingers → pinch zoom + pan. Drop whatever the first finger began.
    if (pointersRef.current.size === 2) {
      const activeDoc = current.currentDoc();
      if (!activeDoc) return;
      interactionRef.current = null;
      current.cancelGesture();
      clearTransient();
      const entries = Array.from(pointersRef.current.entries());
      const [idA, a] = entries[0];
      const [idB, b] = entries[1];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      pinchRef.current = {
        idA,
        idB,
        startDist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        startViewport: activeDoc.viewport,
        worldAtMid: screenToWorld(activeDoc.viewport, mid)
      };
      return;
    }
    if (pointersRef.current.size > 2) return;
    if (interactionRef.current) return;

    if (current.editingId) current.commitEditingIfAny();
    const activeDoc = current.currentDoc();
    if (!activeDoc) return;

    const settings = activeDoc.settings;
    const worldRaw = screenToWorld(activeDoc.viewport, screen);
    const world = snapPoint(worldRaw, settings.snapToGrid, settings.gridSize);
    const tool = current.tool;
    const tolerance = 6 / Math.max(0.05, activeDoc.viewport.zoom);

    // Pan: hand tool, middle mouse, or Space held.
    if (tool === 'hand' || event.button === 1 || spaceRef.current) {
      if (event.button === 1) event.preventDefault();
      interactionRef.current = {
        kind: 'pan',
        pointerId: event.pointerId,
        startClient: { x: event.clientX, y: event.clientY },
        startViewport: activeDoc.viewport
      };
      return;
    }

    if (tool === 'image') {
      onPickImage(worldRaw);
      current.setTool('select');
      return;
    }

    if (tool === 'text' || tool === 'sticky') {
      // Wait for pointerup before creating the text box: the compatibility
      // mousedown that follows pointerdown would focus the surface and blur the
      // freshly mounted inline editor, which would commit it as empty.
      interactionRef.current = {
        kind: 'place',
        pointerId: event.pointerId,
        tool,
        world,
        worldRaw
      };
      return;
    }

    if (SHAPE_TOOLS.includes(tool as DrawTool) || tool === 'freedraw') {
      const drawTool = tool as DrawTool;
      interactionRef.current = {
        kind: 'draw',
        pointerId: event.pointerId,
        tool: drawTool,
        startWorld: world,
        lastWorld: world,
        points: drawTool === 'freedraw' ? [worldRaw] : [],
        moved: false
      };
      return;
    }

    if (tool === 'eraser') {
      current.beginGesture();
      const interaction: Interaction = { kind: 'erase', pointerId: event.pointerId, erased: new Set() };
      interactionRef.current = interaction;
      const hit = hitTestElements(activeDoc.elements, worldRaw, 8 / activeDoc.viewport.zoom);
      if (hit && !hit.locked) {
        interaction.erased.add(hit.id);
        current.applyDoc((d) => deleteDocumentElements(d, [hit.id]), { history: false });
      }
      return;
    }

    /* -------------------------------- select tool ------------------------- */
    const selected = activeDoc.elements.filter((el) => current.selectedIds.includes(el.id));
    const selectedUnlocked = selected.filter((el) => !el.locked);

    // 1. Single linear element: endpoint handles.
    if (selected.length === 1 && (selected[0].type === 'line' || selected[0].type === 'arrow')) {
      const linear = selected[0] as LinearElement;
      if (!linear.locked) {
        const endpoints = arrowEndpoints(activeDoc, linear);
        const endpointRadius = 11 / activeDoc.viewport.zoom;
        const startDist = Math.hypot(endpoints.start.x - worldRaw.x, endpoints.start.y - worldRaw.y);
        const endDist = Math.hypot(endpoints.end.x - worldRaw.x, endpoints.end.y - worldRaw.y);
        const which = endDist <= endpointRadius && endDist <= startDist ? 'end' : startDist <= endpointRadius ? 'start' : null;
        if (which) {
          current.beginGesture();
          interactionRef.current = {
            kind: 'endpoint',
            pointerId: event.pointerId,
            elementId: linear.id,
            which,
            startDoc: activeDoc
          };
          return;
        }
      }
    }

    // 2. Resize / rotate handles for a non-linear selection.
    const isLinearSelection =
      selected.length === 1 && (selected[0].type === 'line' || selected[0].type === 'arrow');
    if (!isLinearSelection && selectedUnlocked.length > 0) {
      const single = selected.length === 1 ? selected[0] : null;
      const bounds = boundsOfElements(selected);
      if (bounds) {
        const handles = selectionHandles(single, bounds, activeDoc.viewport.zoom, !!single && !single.locked);
        const handle = hitTestHandle(handles, worldRaw, 11 / activeDoc.viewport.zoom);
        if (handle === 'rotate' && single && !single.locked) {
          current.beginGesture();
          interactionRef.current = {
            kind: 'rotate',
            pointerId: event.pointerId,
            elementId: single.id,
            startDoc: activeDoc,
            startAngle: angleFromElementCenter(single, worldRaw)
          };
          return;
        }
        if (handle && handle !== 'rotate') {
          current.beginGesture();
          interactionRef.current = {
            kind: 'resize',
            pointerId: event.pointerId,
            handle: handle as ResizeHandle,
            startDoc: activeDoc,
            ids: selected.map((el) => el.id)
          };
          return;
        }
      }
    }

    // 3. Hit an element → select and prepare to move.
    const hit = hitTestElements(activeDoc.elements, worldRaw, tolerance);
    if (hit) {
      const groupIds = expandSelectionWithGroups(activeDoc, [hit.id]);
      const groupList = Array.from(groupIds);
      let nextSelection: string[];
      if (event.shiftKey) {
        const allSelected = groupList.every((id) => current.selectedIds.includes(id));
        nextSelection = allSelected
          ? current.selectedIds.filter((id) => !groupIds.has(id))
          : Array.from(new Set([...current.selectedIds, ...groupList]));
      } else if (!current.selectedIds.includes(hit.id)) {
        nextSelection = groupList;
      } else {
        nextSelection = current.selectedIds;
      }
      current.updateSelection(nextSelection);
      const movable = activeDoc.elements.filter((el) => nextSelection.includes(el.id) && !el.locked);
      if (movable.length > 0) {
        current.beginGesture();
        interactionRef.current = {
          kind: 'move',
          pointerId: event.pointerId,
          startWorld: worldRaw,
          startDoc: activeDoc,
          ids: movable.map((el) => el.id)
        };
      }
      return;
    }

    // 4. Empty canvas → marquee.
    const baseSelection = event.shiftKey ? current.selectedIds.slice() : [];
    if (!event.shiftKey && current.selectedIds.length > 0) current.clearSelection();
    interactionRef.current = {
      kind: 'marquee',
      pointerId: event.pointerId,
      startWorld: worldRaw,
      additive: event.shiftKey,
      baseSelection,
      moved: false
    };
  };

  /* -------------------------------------------------------------- pointermove */
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const screen = screenPoint(event.clientX, event.clientY);
    if (pointersRef.current.has(event.pointerId)) pointersRef.current.set(event.pointerId, screen);

    const pinch = pinchRef.current;
    if (pinch) {
      const a = pointersRef.current.get(pinch.idA);
      const b = pointersRef.current.get(pinch.idB);
      if (!a || !b) return;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const nextZoom = clampZoom(pinch.startViewport.zoom * (dist / pinch.startDist));
      editorRef.current.setViewport({
        x: pinch.worldAtMid.x - mid.x / nextZoom,
        y: pinch.worldAtMid.y - mid.y / nextZoom,
        zoom: nextZoom
      });
      return;
    }

    const interaction = interactionRef.current;
    if (!interaction || interaction.pointerId !== event.pointerId) return;
    const current = editorRef.current;
    const activeDoc = current.currentDoc();
    if (!activeDoc) return;
    const viewZoom = Math.max(0.05, activeDoc.viewport.zoom);
    const gridSnap = activeDoc.settings.snapToGrid;
    const gridSize = activeDoc.settings.gridSize;
    const worldRaw = toWorld(event.clientX, event.clientY);
    const world = snapPoint(worldRaw, gridSnap, gridSize);

    switch (interaction.kind) {
      case 'pan': {
        const next = panByScreen(
          interaction.startViewport,
          event.clientX - interaction.startClient.x,
          event.clientY - interaction.startClient.y
        );
        current.setViewport(next);
        break;
      }
      case 'move': {
        let dx = worldRaw.x - interaction.startWorld.x;
        let dy = worldRaw.y - interaction.startWorld.y;
        if (gridSnap) {
          const anchor = interaction.startDoc.elements.find((el) => el.id === interaction.ids[0]);
          if (anchor) {
            dx = snapValue(anchor.x + dx, gridSize) - anchor.x;
            dy = snapValue(anchor.y + dy, gridSize) - anchor.y;
          }
        }
        if (dx === 0 && dy === 0) break;
        current.applyDoc(
          () => translateDocumentSelection(interaction.startDoc, interaction.ids, dx, dy),
          { history: false }
        );
        break;
      }
      case 'resize': {
        const pt = snapPoint(worldRaw, gridSnap, gridSize);
        current.applyDoc(
          () =>
            resizeDocumentSelection(interaction.startDoc, interaction.ids, interaction.handle, pt, {
              shiftKey: event.shiftKey
            }),
          { history: false }
        );
        break;
      }
      case 'rotate': {
        const el = interaction.startDoc.elements.find((item) => item.id === interaction.elementId);
        if (!el) break;
        const nextRotation = rotationFromPointer(el, worldRaw, interaction.startAngle, event.shiftKey);
        const updated = recomputeDocumentConnectors(
          updateElement(interaction.startDoc, interaction.elementId, (cur) => ({ ...cur, rotation: nextRotation }))
        );
        current.applyDoc(() => updated, { history: false });
        break;
      }
      case 'endpoint': {
        const pt = snapPoint(worldRaw, gridSnap, gridSize);
        const others = interaction.startDoc.elements.filter(
          (el) => el.id !== interaction.elementId && isBindableElement(el)
        );
        const hit = hitTestElements(others, worldRaw, 8 / viewZoom);
        setBindTargetId(hit?.id ?? null);
        const updated = setLinearEndpoint(interaction.startDoc, interaction.elementId, interaction.which, pt, hit?.id);
        current.applyDoc(() => updated, { history: false });
        break;
      }
      case 'marquee': {
        const distance = Math.hypot(worldRaw.x - interaction.startWorld.x, worldRaw.y - interaction.startWorld.y);
        if (distance < 3 / viewZoom) break;
        interaction.moved = true;
        const rect = rectFromPoints(interaction.startWorld, worldRaw);
        setMarquee(rect);
        const hits = elementsInRect(activeDoc.elements, rect, true);
        const expanded = expandSelectionWithGroups(activeDoc, hits.map((el) => el.id));
        const ids = interaction.additive
          ? Array.from(new Set([...interaction.baseSelection, ...expanded]))
          : Array.from(expanded);
        current.updateSelection(ids);
        break;
      }
      case 'draw': {
        interaction.moved = true;
        const drawWorld = interaction.tool === 'freedraw' ? worldRaw : world;
        interaction.lastWorld = drawWorld;
        if (interaction.tool === 'freedraw') {
          const last = interaction.points[interaction.points.length - 1];
          if (!last || Math.hypot(worldRaw.x - last.x, worldRaw.y - last.y) >= 1.4 / viewZoom) {
            interaction.points.push(worldRaw);
            setDraftEl(createFreedrawElement(interaction.points, current.currentStyle));
          }
          break;
        }
        const a = interaction.startWorld;
        const b = drawWorld;
        if (interaction.tool === 'line' || interaction.tool === 'arrow') {
          setDraftEl(createLinearElement(interaction.tool, a, b, current.currentStyle));
        } else {
          const x = Math.min(a.x, b.x);
          const y = Math.min(a.y, b.y);
          const w = Math.max(2, Math.abs(b.x - a.x));
          const h = Math.max(2, Math.abs(b.y - a.y));
          setDraftEl(createElementFromTool(interaction.tool, x, y, w, h, current.currentStyle));
        }
        break;
      }
      case 'erase': {
        const hit = hitTestElements(activeDoc.elements, worldRaw, 8 / viewZoom);
        if (hit && !hit.locked && !interaction.erased.has(hit.id)) {
          interaction.erased.add(hit.id);
          current.applyDoc((d) => deleteDocumentElements(d, [hit.id]), { history: false });
        }
        break;
      }
    }
  };

  /* -------------------------------------------------------------- pointerup */
  const completeDraw = (interaction: Extract<Interaction, { kind: 'draw' }>) => {
    const current = editorRef.current;
    const activeDoc = current.currentDoc();
    if (!activeDoc) return;
    const settings = activeDoc.settings;
    const start = interaction.startWorld;
    const endPoint = snapPoint(interaction.lastWorld, settings.snapToGrid, settings.gridSize);
    let element: CanvasElement | null = null;

    if (interaction.tool === 'freedraw') {
      if (interaction.points.length === 0) return;
      element = createFreedrawElement(interaction.points, current.currentStyle);
    } else if (interaction.tool === 'line' || interaction.tool === 'arrow') {
      const distance = Math.hypot(endPoint.x - start.x, endPoint.y - start.y);
      if (!interaction.moved || distance < 4 / Math.max(0.05, activeDoc.viewport.zoom)) {
        element = defaultElement(interaction.tool, start, current.currentStyle);
      } else {
        const linear = createLinearElement(interaction.tool, start, endPoint, current.currentStyle);
        if (interaction.tool === 'arrow') {
          const tolerance = 8 / activeDoc.viewport.zoom;
          const startTarget = hitTestElements(
            activeDoc.elements.filter(isBindableElement),
            start,
            tolerance
          );
          const endTarget = hitTestElements(
            activeDoc.elements.filter(isBindableElement),
            endPoint,
            tolerance
          );
          if (startTarget) linear.startBinding = startTarget.id;
          if (endTarget) linear.endBinding = endTarget.id;
        }
        element = linear;
      }
    } else {
      const x = Math.min(start.x, endPoint.x);
      const y = Math.min(start.y, endPoint.y);
      const width = Math.max(2, Math.abs(endPoint.x - start.x));
      const height = Math.max(2, Math.abs(endPoint.y - start.y));
      const big = interaction.moved && width > 4 && height > 4;
      element = big
        ? createElementFromTool(interaction.tool, x, y, width, height, current.currentStyle)
        : defaultElement(interaction.tool, start, current.currentStyle);
    }

    if (!element) return;
    const created = element;
    current.applyDoc((d) => recomputeDocumentConnectors({ ...d, elements: [...d.elements, created] }));
    current.updateSelection([created.id]);
    current.setTool('select');
  };

  const finishInteraction = (event: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const current = editorRef.current;
    const interaction = interactionRef.current;
    interactionRef.current = null;
    setBindTargetId(null);
    if (!interaction || interaction.pointerId !== event.pointerId) return;

    switch (interaction.kind) {
      case 'pan':
        break;
      case 'move':
      case 'resize':
      case 'rotate':
      case 'endpoint':
      case 'erase':
        current.endGesture();
        break;
      case 'marquee':
        setMarquee(null);
        break;
      case 'draw':
        if (cancelled) {
          setDraftEl(null);
        } else {
          completeDraw(interaction);
          setDraftEl(null);
        }
        break;
      case 'place':
        if (!cancelled) {
          current.startNewText(
            interaction.tool,
            interaction.tool === 'sticky' ? interaction.worldRaw : interaction.world
          );
          current.setTool('select');
        }
        break;
    }
    // Capture is released automatically on pointerup; release defensively for cancel.
    try {
      surfaceRef.current?.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
  };

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(event.pointerId);
    if (pinchRef.current) {
      if (pointersRef.current.size < 2) pinchRef.current = null;
      try {
        surfaceRef.current?.releasePointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
      return;
    }
    finishInteraction(event, false);
  };

  const onPointerCancel = (event: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(event.pointerId);
    if (pinchRef.current) {
      pinchRef.current = null;
      return;
    }
    finishInteraction(event, true);
  };

  /* ---------------------------------------------------------------- dblclick */
  const onDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const current = editorRef.current;
    const activeDoc = current.currentDoc();
    if (!activeDoc || current.tool !== 'select') return;
    const world = toWorld(event.clientX, event.clientY);
    const hit = hitTestElements(activeDoc.elements, world, 8 / Math.max(0.05, activeDoc.viewport.zoom));
    if (hit && !hit.locked && (hit.type === 'text' || hit.type === 'sticky')) {
      current.beginEditing(hit.id);
    }
  };

  /* ---------------------------------------------------------------- keyboard */
  const handlePaste = useCallback(async () => {
    const current = editorRef.current;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        if (text && current.pasteText(text)) return;
      }
    } catch {
      /* clipboard permission denied — fall back to the in-app clipboard */
    }
    current.pasteFromInternal();
  }, []);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target && target.closest('input, textarea, select, [contenteditable="true"]')) return;
    const current = editorRef.current;
    if (!current.currentDoc()) return;

    if (event.code === 'Space') {
      event.preventDefault();
      if (!spaceRef.current) {
        spaceRef.current = true;
        setSpaceHeld(true);
      }
      return;
    }

    if (event.ctrlKey || event.metaKey) {
      const code = event.code;
      if (code === 'KeyZ') {
        event.preventDefault();
        if (event.shiftKey) current.redo();
        else current.undo();
      } else if (code === 'KeyY') {
        event.preventDefault();
        current.redo();
      } else if (code === 'KeyA') {
        event.preventDefault();
        current.selectAll();
      } else if (code === 'KeyC') {
        event.preventDefault();
        current.copySelection();
      } else if (code === 'KeyX') {
        event.preventDefault();
        current.cutSelection();
      } else if (code === 'KeyV') {
        event.preventDefault();
        void handlePaste();
      } else if (code === 'KeyD') {
        event.preventDefault();
        current.duplicateSelection();
      } else if (code === 'KeyG') {
        event.preventDefault();
        if (event.shiftKey) current.ungroupSelection();
        else current.groupSelection();
      } else if (code === 'BracketRight') {
        event.preventDefault();
        current.reorderSelection(event.shiftKey ? 'front' : 'forward');
      } else if (code === 'BracketLeft') {
        event.preventDefault();
        current.reorderSelection(event.shiftKey ? 'back' : 'backward');
      }
      return;
    }

    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (current.selectedIds.length === 0) return;
      event.preventDefault();
      current.deleteSelection();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      if (current.editingId) current.commitEditingIfAny();
      else if (current.selectedIds.length > 0) current.clearSelection();
      else current.setTool('select');
      return;
    }
    if (event.key.startsWith('Arrow')) {
      if (current.selectedIds.length === 0) return;
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
      current.nudgeSelection(dx, dy);
      return;
    }
    if (event.altKey) return;

    const code = event.code;
    if (code === 'KeyV') current.setTool('select');
    else if (code === 'KeyH') current.setTool('hand');
    else if (code === 'KeyP') current.setTool('freedraw');
    else if (code === 'KeyR') current.setTool(event.shiftKey ? 'roundRect' : 'rect');
    else if (code === 'KeyO') current.setTool('ellipse');
    else if (code === 'KeyD') current.setTool('diamond');
    else if (code === 'KeyL') current.setTool('line');
    else if (code === 'KeyA') current.setTool('arrow');
    else if (code === 'KeyT') current.setTool('text');
    else if (code === 'KeyS') current.setTool('sticky');
    else if (code === 'KeyE') current.setTool('eraser');
    else if (code === 'KeyI') {
      current.setTool('select');
      onPickImage();
    } else if (code === 'Equal' || code === 'NumpadAdd') {
      event.preventDefault();
      current.zoomBy(1.25);
    } else if (code === 'Minus' || code === 'NumpadSubtract') {
      event.preventDefault();
      current.zoomBy(0.8);
    } else if (code === 'Digit0') {
      event.preventDefault();
      current.resetView();
    } else if (code === 'Digit1') {
      event.preventDefault();
      if (event.shiftKey) current.fitContent();
      else current.zoomToPercent(100);
    } else if (code === 'Digit2' && event.shiftKey) {
      event.preventDefault();
      current.zoomToSelection();
    }
  };

  /* ------------------------------------------------------------------- grid */
  const gridStyle = useMemo<React.CSSProperties>(() => {
    if (!doc) return {};
    const { grid, gridSize } = doc.settings;
    if (grid === 'none') return {};
    const z = doc.viewport.zoom;
    let step = gridSize * z;
    if (step <= 0) return {};
    while (step < 12) step *= 2;
    const originX = -doc.viewport.x * z;
    const originY = -doc.viewport.y * z;
    const ox = ((originX % step) + step) % step;
    const oy = ((originY % step) + step) % step;
    if (grid === 'dots') {
      return {
        backgroundImage: 'radial-gradient(circle at 1px 1px, var(--canvas-grid-dot) 1.1px, transparent 1.5px)',
        backgroundSize: `${step}px ${step}px`,
        backgroundPosition: `${ox}px ${oy}px`
      };
    }
    return {
      backgroundImage:
        'linear-gradient(to right, var(--canvas-grid-line) 1px, transparent 1px), linear-gradient(to bottom, var(--canvas-grid-line) 1px, transparent 1px)',
      backgroundSize: `${step}px ${step}px`,
      backgroundPosition: `${ox}px ${oy}px`
    };
  }, [doc]);

  /* -------------------------------------------------------------- selection */
  const selectionOverlay = useMemo(() => {
    if (!doc) return null;
    const selected = doc.elements.filter((el) => editor.selectedIds.includes(el.id));
    if (selected.length === 0) return null;
    const z = Math.max(0.05, doc.viewport.zoom);
    const handlesEnabled = selected.some((el) => !el.locked);
    const isLinear = selected.length === 1 && (selected[0].type === 'line' || selected[0].type === 'arrow');

    if (isLinear) {
      const linear = selected[0] as LinearElement;
      const endpoints = arrowEndpoints(doc, linear);
      const r = 7 / z;
      return (
        <>
          {handlesEnabled && !linear.locked ? (
            <>
              <HandleCircle
                x={endpoints.start.x}
                y={endpoints.start.y}
                r={r}
                zoom={z}
                className={`nq-canvas-endpoint${linear.startBinding ? ' is-bound' : ''}`}
              />
              <HandleCircle
                x={endpoints.end.x}
                y={endpoints.end.y}
                r={r}
                zoom={z}
                className={`nq-canvas-endpoint${linear.endBinding ? ' is-bound' : ''}`}
              />
            </>
          ) : null}
        </>
      );
    }

    const single = selected.length === 1 ? selected[0] : null;
    const bounds = boundsOfElements(selected);
    if (!bounds) return null;
    const handles = handlesEnabled ? selectionHandles(single, bounds, z, !!single && !single.locked) : [];
    let outline: React.ReactNode;
    if (single) {
      const corners = elementCorners(single)
        .map((p) => `${p.x},${p.y}`)
        .join(' ');
      outline = <polygon className="nq-canvas-selection-outline" points={corners} strokeWidth={1.5 / z} />;
    } else {
      outline = (
        <rect
          className="nq-canvas-selection-outline"
          x={bounds.x}
          y={bounds.y}
          width={bounds.width}
          height={bounds.height}
          strokeWidth={1.5 / z}
        />
      );
    }
    let rotateStem: React.ReactNode = null;
    const rotateHandle = handles.find((h) => h.id === 'rotate');
    if (single && rotateHandle) {
      const center = elementCenter(single);
      const topLocal = rotateVector({ x: 0, y: -single.height / 2 }, degToRad(single.rotation));
      rotateStem = (
        <line
          className="nq-canvas-rotate-stem"
          x1={center.x + topLocal.x}
          y1={center.y + topLocal.y}
          x2={rotateHandle.x}
          y2={rotateHandle.y}
          strokeWidth={1.25 / z}
        />
      );
    }
    return (
      <>
        {outline}
        {rotateStem}
        {handles.map((handle) =>
          handle.id === 'rotate' ? (
            <HandleCircle
              key={handle.id}
              x={handle.x}
              y={handle.y}
              r={5.5 / z}
              zoom={z}
              className="nq-canvas-handle nq-canvas-handle--rotate"
            />
          ) : (
            <rect
              key={handle.id}
              className="nq-canvas-handle"
              x={handle.x - 4.5 / z}
              y={handle.y - 4.5 / z}
              width={9 / z}
              height={9 / z}
              rx={2 / z}
              strokeWidth={1.25 / z}
            />
          )
        )}
      </>
    );
  }, [doc, editor.selectedIds]);

  const boundTarget = useMemo(() => {
    if (!bindTargetId || !doc) return null;
    const target = doc.elements.find((el) => el.id === bindTargetId);
    if (!target) return null;
    return elementCorners(target)
      .map((p) => `${p.x},${p.y}`)
      .join(' ');
  }, [bindTargetId, doc]);

  if (!doc) return null;

  const cursorClass = spaceHeld ? 'is-space-pan' : `nq-tool-${editor.tool}`;

  return (
    <div
      ref={surfaceRef}
      className={`nq-canvas-surface ${cursorClass}`}
      style={gridStyle}
      role="application"
      aria-label={strings.surfaceAria}
      tabIndex={0}
      data-testid="canvas-surface"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onDoubleClick={onDoubleClick}
      onKeyDown={onKeyDown}
      onKeyUp={(event) => {
        if (event.code === 'Space') {
          spaceRef.current = false;
          setSpaceHeld(false);
        }
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer?.types?.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        if (!dropping) setDropping(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setDropping(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDropping(false);
        const files = Array.from(event.dataTransfer?.files ?? []);
        if (files.length === 0) return;
        const world = toWorld(event.clientX, event.clientY);
        void editorRef.current.addFiles(files, world);
      }}
    >
      <div
        className="nq-canvas-world"
        style={{
          transform: `translate(${-viewport.x * zoom}px, ${-viewport.y * zoom}px) scale(${zoom})`,
          transformOrigin: '0 0'
        }}
      >
        {doc.elements.map((el) => (
          <ElementView
            key={el.id}
            element={el}
            theme={theme}
            strings={strings}
            editing={editor.editingId === el.id}
            draft={editor.draft}
            onDraftChange={editor.setDraftValue}
            onFinishEdit={editor.finishEditing}
          />
        ))}
        {draftEl ? (
          <ElementView element={draftEl} theme={theme} strings={strings} />
        ) : null}
        <svg className="nq-canvas-overlay" width="1" height="1" aria-hidden="true" style={{ overflow: 'visible' }}>
          {selectionOverlay}
          {boundTarget ? <polygon className="nq-canvas-bind-target" points={boundTarget} strokeWidth={2 / zoom} /> : null}
          {marquee ? (
            <rect
              className="nq-canvas-marquee"
              x={marquee.x}
              y={marquee.y}
              width={marquee.width}
              height={marquee.height}
              strokeWidth={1 / zoom}
            />
          ) : null}
        </svg>
      </div>

      {doc.elements.length === 0 && !draftEl ? (
        <div className="nq-canvas-empty-hint" aria-hidden="true">
          {strings.canvasEmptyHint}
        </div>
      ) : null}

      {dropping ? (
        <div className="nq-canvas-drop-hint" aria-hidden="true">
          {strings.dropHint}
        </div>
      ) : null}
    </div>
  );
};

const HandleCircle: React.FC<{
  x: number;
  y: number;
  r: number;
  zoom: number;
  className: string;
}> = ({ x, y, r, zoom, className }) => (
  <circle className={className} cx={x} cy={y} r={r} strokeWidth={1.5 / zoom} />
);
