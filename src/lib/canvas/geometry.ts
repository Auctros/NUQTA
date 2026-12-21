/**
 * NUQTA Canvas — element geometry, hit testing and transforms (pure).
 *
 * Element boxes are world-space `{x, y, width, height}` with a rotation in
 * degrees around the box centre. `left`/`top` are physical coordinates, so none
 * of this math changes under RTL.
 */
import type {
  CanvasElement,
  CanvasPoint,
  FreedrawElement,
  LinearElement,
  ShapeElement
} from './model';
import type { CanvasRect } from './camera';
import { rectsIntersect } from './camera';

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export type SelectionHandleId = ResizeHandle | 'rotate';

export interface SelectionHandle {
  id: SelectionHandleId;
  x: number;
  y: number;
}

export const RESIZE_HANDLES: ResizeHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function rotateVector(v: CanvasPoint, radians: number): CanvasPoint {
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return { x: v.x * cos - v.y * sin, y: v.x * sin + v.y * cos };
}

export function normalizeDegrees(deg: number): number {
  let value = deg % 360;
  if (value > 180) value -= 360;
  if (value <= -180) value += 360;
  return Math.abs(value) < 0.0001 ? 0 : value;
}

export function rectFromPoints(a: CanvasPoint, b: CanvasPoint): CanvasRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) };
}

export function elementCenter(el: Pick<CanvasElement, 'x' | 'y' | 'width' | 'height'>): CanvasPoint {
  return { x: el.x + el.width / 2, y: el.y + el.height / 2 };
}

export function elementCorners(el: Pick<CanvasElement, 'x' | 'y' | 'width' | 'height' | 'rotation'>): CanvasPoint[] {
  const center = elementCenter(el);
  const rad = degToRad(el.rotation);
  const hw = el.width / 2;
  const hh = el.height / 2;
  return [
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh }
  ].map((corner) => {
    const rotated = rotateVector(corner, rad);
    return { x: center.x + rotated.x, y: center.y + rotated.y };
  });
}

export function elementBounds(el: CanvasElement): CanvasRect {
  const corners = elementCorners(el);
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

export function boundsOfElements(elements: CanvasElement[]): CanvasRect | null {
  if (elements.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of elements) {
    const b = elementBounds(el);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** World-space points of a linear/freedraw element. */
export function elementWorldPoints(el: LinearElement | FreedrawElement): CanvasPoint[] {
  return el.points.map((p) => ({ x: el.x + p.x, y: el.y + p.y }));
}

export function toLocalPoint(el: Pick<CanvasElement, 'x' | 'y' | 'width' | 'height' | 'rotation'>, p: CanvasPoint): CanvasPoint {
  const center = elementCenter(el);
  const local = rotateVector({ x: p.x - center.x, y: p.y - center.y }, -degToRad(el.rotation));
  return { x: local.x + el.width / 2, y: local.y + el.height / 2 };
}

function pointToSegmentDistance(p: CanvasPoint, a: CanvasPoint, b: CanvasPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/** Distance from a world point to an element's stroke, or 0 when inside. */
export function pointInElement(el: CanvasElement, point: CanvasPoint, tolerance = 0): boolean {
  const local = toLocalPoint(el, point);
  const hw = el.width / 2;
  const hh = el.height / 2;
  const lx = local.x - hw;
  const ly = local.y - hh;
  switch (el.type) {
    case 'ellipse': {
      const rx = Math.max(1, hw + tolerance);
      const ry = Math.max(1, hh + tolerance);
      return (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) <= 1;
    }
    case 'diamond': {
      const rx = Math.max(1, hw + tolerance);
      const ry = Math.max(1, hh + tolerance);
      return Math.abs(lx) / rx + Math.abs(ly) / ry <= 1;
    }
    case 'freedraw': {
      // Local points are stored relative to the element's box top-left (0..width, 0..height).
      const points = el.points;
      const slop = Math.max(4, el.style.strokeWidth / 2 + tolerance);
      if (points.length === 1) {
        return Math.hypot(local.x - points[0].x, local.y - points[0].y) <= slop;
      }
      for (let i = 1; i < points.length; i += 1) {
        if (pointToSegmentDistance(local, points[i - 1], points[i]) <= slop) return true;
      }
      return false;
    }
    case 'line':
    case 'arrow': {
      const [a, b] = el.points;
      const slop = Math.max(5, el.style.strokeWidth / 2 + tolerance);
      return pointToSegmentDistance(local, a, b) <= slop;
    }
    default:
      return Math.abs(lx) <= hw + tolerance && Math.abs(ly) <= hh + tolerance;
  }
}

/** Top-most element under a world point, or null. */
export function hitTestElements(elements: CanvasElement[], point: CanvasPoint, tolerance = 0): CanvasElement | null {
  for (let i = elements.length - 1; i >= 0; i -= 1) {
    const el = elements[i];
    if (el.opacity <= 0) continue;
    if (pointInElement(el, point, tolerance)) return el;
  }
  return null;
}

/** Elements whose rotated AABB intersects a marquee rect. */
export function elementsInRect(elements: CanvasElement[], rect: CanvasRect, excludeLocked = false): CanvasElement[] {
  return elements.filter((el) => {
    if (excludeLocked && el.locked) return false;
    const b = elementBounds(el);
    return rectsIntersect(b, rect);
  });
}

/** Handle positions in world coordinates. For a rotated single selection they
 * rotate with the element; for a multi-selection bounds are axis-aligned. */
export function selectionHandles(
  element: CanvasElement | null,
  bounds: CanvasRect,
  zoom: number,
  allowRotate: boolean
): SelectionHandle[] {
  const handleOffset = 26 / Math.max(0.05, zoom);
  if (element) {
    const center = elementCenter(element);
    const rad = degToRad(element.rotation);
    const hw = element.width / 2;
    const hh = element.height / 2;
    const local: Array<[SelectionHandleId, number, number]> = [
      ['nw', -hw, -hh],
      ['n', 0, -hh],
      ['ne', hw, -hh],
      ['e', hw, 0],
      ['se', hw, hh],
      ['s', 0, hh],
      ['sw', -hw, hh],
      ['w', -hw, 0]
    ];
    if (allowRotate) local.push(['rotate', 0, -hh - handleOffset]);
    return local.map(([id, x, y]) => {
      const rotated = rotateVector({ x, y }, rad);
      return { id, x: center.x + rotated.x, y: center.y + rotated.y };
    });
  }
  const left = bounds.x;
  const right = bounds.x + bounds.width;
  const top = bounds.y;
  const bottom = bounds.y + bounds.height;
  const midX = bounds.x + bounds.width / 2;
  const midY = bounds.y + bounds.height / 2;
  return [
    { id: 'nw', x: left, y: top },
    { id: 'n', x: midX, y: top },
    { id: 'ne', x: right, y: top },
    { id: 'e', x: right, y: midY },
    { id: 'se', x: right, y: bottom },
    { id: 's', x: midX, y: bottom },
    { id: 'sw', x: left, y: bottom },
    { id: 'w', x: left, y: midY }
  ];
}

export function hitTestHandle(handles: SelectionHandle[], point: CanvasPoint, radius: number): SelectionHandleId | null {
  let best: SelectionHandleId | null = null;
  let bestDistance = radius;
  for (const handle of handles) {
    const distance = Math.hypot(handle.x - point.x, handle.y - point.y);
    if (distance <= bestDistance) {
      bestDistance = distance;
      best = handle.id;
    }
  }
  return best;
}

function handleDirections(handle: ResizeHandle): { sx: number; sy: number } {
  const sx = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0;
  const sy = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0;
  return { sx, sy };
}

function scaleElementPoints<T extends CanvasElement>(el: T, scaleX: number, scaleY: number): T {
  if (el.type === 'freedraw') {
    return {
      ...el,
      points: el.points.map((p) => ({ x: p.x * scaleX, y: p.y * scaleY }))
    };
  }
  if (el.type === 'line' || el.type === 'arrow') {
    return {
      ...el,
      points: [
        { x: el.points[0].x * scaleX, y: el.points[0].y * scaleY },
        { x: el.points[1].x * scaleX, y: el.points[1].y * scaleY }
      ] as [CanvasPoint, CanvasPoint]
    };
  }
  return el;
}

/**
 * Resize a single (possibly rotated) element by dragging one of its handles.
 * The opposite corner/edge stays fixed in world space.
 */
export function resizeSingleElement<T extends CanvasElement>(
  el: T,
  handle: ResizeHandle,
  pointerWorld: CanvasPoint,
  options: { shiftKey?: boolean; minSize?: number } = {}
): T {
  const minSize = options.minSize ?? 8;
  const { sx, sy } = handleDirections(handle);
  const center = elementCenter(el);
  const rad = degToRad(el.rotation);
  const fixedLocal = { x: (-sx * el.width) / 2, y: (-sy * el.height) / 2 };
  const fixedWorldOffset = rotateVector(fixedLocal, rad);
  const fixedWorld = { x: center.x + fixedWorldOffset.x, y: center.y + fixedWorldOffset.y };
  const deltaLocal = rotateVector({ x: pointerWorld.x - fixedWorld.x, y: pointerWorld.y - fixedWorld.y }, -rad);

  let newWidth = el.width;
  let newHeight = el.height;
  if (sx !== 0) newWidth = Math.max(minSize, sx * deltaLocal.x);
  if (sy !== 0) newHeight = Math.max(minSize, sy * deltaLocal.y);

  if (options.shiftKey && sx !== 0 && sy !== 0 && el.width > 0 && el.height > 0) {
    const ratio = el.width / el.height;
    if (newWidth / newHeight > ratio) newHeight = Math.max(minSize, newWidth / ratio);
    else newWidth = Math.max(minSize, newHeight * ratio);
  }

  const offsetLocal = { x: (sx * newWidth) / 2, y: (sy * newHeight) / 2 };
  const offsetWorld = rotateVector(offsetLocal, rad);
  const nextCenter = { x: fixedWorld.x + offsetWorld.x, y: fixedWorld.y + offsetWorld.y };
  const scaleX = el.width > 0 ? newWidth / el.width : 1;
  const scaleY = el.height > 0 ? newHeight / el.height : 1;
  const scaled = scaleElementPoints(el, scaleX, scaleY);

  let patch: Partial<CanvasElement> = {
    x: nextCenter.x - newWidth / 2,
    y: nextCenter.y - newHeight / 2,
    width: newWidth,
    height: newHeight
  };
  if (scaled !== el) patch = { ...patch, points: (scaled as LinearElement | FreedrawElement).points } as Partial<CanvasElement>;
  if (el.type === 'rect' && (el as ShapeElement).cornerRadius) {
    const scaledRadius = (el as ShapeElement).cornerRadius! * Math.min(scaleX, scaleY);
    patch = { ...patch, cornerRadius: Math.max(0, Math.min(scaledRadius, newWidth / 2, newHeight / 2)) } as Partial<CanvasElement>;
  }
  return { ...el, ...patch } as T;
}

/** Resize every selected element proportionally inside an axis-aligned bounds. */
export function resizeElementGroup(
  elements: CanvasElement[],
  selectedIds: Set<string>,
  handle: ResizeHandle,
  pointerWorld: CanvasPoint,
  options: { shiftKey?: boolean; minSize?: number } = {}
): Map<string, CanvasElement> {
  const selected = elements.filter((el) => selectedIds.has(el.id) && !el.locked);
  const bounds = boundsOfElements(selected);
  const updates = new Map<string, CanvasElement>();
  if (!bounds || bounds.width <= 0.0001 || bounds.height <= 0.0001) return updates;
  const minSize = options.minSize ?? 8;
  const { sx, sy } = handleDirections(handle);
  const anchor = {
    x: sx > 0 ? bounds.x : sx < 0 ? bounds.x + bounds.width : bounds.x,
    y: sy > 0 ? bounds.y : sy < 0 ? bounds.y + bounds.height : bounds.y
  };
  let nextWidth = bounds.width;
  let nextHeight = bounds.height;
  if (sx > 0) nextWidth = Math.max(minSize, pointerWorld.x - bounds.x);
  if (sx < 0) nextWidth = Math.max(minSize, bounds.x + bounds.width - pointerWorld.x);
  if (sy > 0) nextHeight = Math.max(minSize, pointerWorld.y - bounds.y);
  if (sy < 0) nextHeight = Math.max(minSize, bounds.y + bounds.height - pointerWorld.y);
  if (options.shiftKey && sx !== 0 && sy !== 0) {
    const ratio = bounds.width / bounds.height;
    if (nextWidth / nextHeight > ratio) nextHeight = Math.max(minSize, nextWidth / ratio);
    else nextWidth = Math.max(minSize, nextHeight * ratio);
  }
  const scaleX = nextWidth / bounds.width;
  const scaleY = nextHeight / bounds.height;
  for (const el of selected) {
    const center = elementCenter(el);
    const nextCenter = {
      x: anchor.x + (center.x - anchor.x) * scaleX,
      y: anchor.y + (center.y - anchor.y) * scaleY
    };
    const width = Math.max(1, el.width * scaleX);
    const height = Math.max(1, el.height * scaleY);
    const scaled = scaleElementPoints(el, scaleX, scaleY);
    updates.set(el.id, {
      ...scaled,
      x: nextCenter.x - width / 2,
      y: nextCenter.y - height / 2,
      width,
      height
    } as CanvasElement);
  }
  return updates;
}

export function angleFromElementCenter(el: Pick<CanvasElement, 'x' | 'y' | 'width' | 'height'>, pointer: CanvasPoint): number {
  const center = elementCenter(el);
  return radToDeg(Math.atan2(pointer.y - center.y, pointer.x - center.x));
}

export function rotationFromPointer(
  el: CanvasElement,
  pointer: CanvasPoint,
  startPointerAngle: number,
  snap: boolean
): number {
  const current = angleFromElementCenter(el, pointer);
  const next = el.rotation + (current - startPointerAngle);
  return normalizeDegrees(snap ? Math.round(next / 15) * 15 : next);
}

/** AABB of the rotated shape used for anchor finding. */
export function shapeBounds(el: CanvasElement): CanvasRect {
  return elementBounds(el);
}
