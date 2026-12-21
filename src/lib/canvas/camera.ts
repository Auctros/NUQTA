/**
 * NUQTA Canvas — viewport / camera math (pure, no React).
 *
 * A viewport is `{ x, y, zoom }` where `(x, y)` is the WORLD coordinate shown at
 * the top-left of the canvas surface. All world coordinates are independent of
 * writing direction; `left`/`top` math never flips for RTL.
 */
import type { CanvasPoint, CanvasViewport } from './model';

export const MIN_CANVAS_ZOOM = 0.05;
export const MAX_CANVAS_ZOOM = 8;
export const ZOOM_STEP = 1.25;

export interface CanvasSize {
  width: number;
  height: number;
}

export interface CanvasRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_CANVAS_ZOOM, Math.max(MIN_CANVAS_ZOOM, zoom));
}

export function defaultViewport(): CanvasViewport {
  return { x: 0, y: 0, zoom: 1 };
}

/** Convert a point relative to the canvas surface into world coordinates. */
export function screenToWorld(viewport: CanvasViewport, screen: CanvasPoint): CanvasPoint {
  return {
    x: viewport.x + screen.x / viewport.zoom,
    y: viewport.y + screen.y / viewport.zoom
  };
}

/** Convert a world point into a point relative to the canvas surface. */
export function worldToScreen(viewport: CanvasViewport, world: CanvasPoint): CanvasPoint {
  return {
    x: (world.x - viewport.x) * viewport.zoom,
    y: (world.y - viewport.y) * viewport.zoom
  };
}

/** Zoom to `nextZoom` while keeping the world point under `anchor` fixed. */
export function zoomAtScreenPoint(
  viewport: CanvasViewport,
  anchor: CanvasPoint,
  nextZoom: number
): CanvasViewport {
  const zoom = clampZoom(nextZoom);
  if (zoom === viewport.zoom) return viewport;
  const world = screenToWorld(viewport, anchor);
  return {
    x: world.x - anchor.x / zoom,
    y: world.y - anchor.y / zoom,
    zoom
  };
}

/** Scroll the view by a screen-space delta (drag panning). */
export function panByScreen(viewport: CanvasViewport, dx: number, dy: number): CanvasViewport {
  if (dx === 0 && dy === 0) return viewport;
  return {
    ...viewport,
    x: viewport.x - dx / viewport.zoom,
    y: viewport.y - dy / viewport.zoom
  };
}

export function viewportCenter(viewport: CanvasViewport, size: CanvasSize): CanvasPoint {
  return screenToWorld(viewport, { x: size.width / 2, y: size.height / 2 });
}

export function zoomAroundCenter(
  viewport: CanvasViewport,
  size: CanvasSize,
  factor: number
): CanvasViewport {
  return zoomAtScreenPoint(viewport, { x: size.width / 2, y: size.height / 2 }, viewport.zoom * factor);
}

export function zoomToPercentage(
  viewport: CanvasViewport,
  size: CanvasSize,
  zoom: number
): CanvasViewport {
  return zoomAtScreenPoint(viewport, { x: size.width / 2, y: size.height / 2 }, zoom);
}

export function rectUnion(a: CanvasRect, b: CanvasRect): CanvasRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const right = Math.max(a.x + a.width, b.x + b.width);
  const bottom = Math.max(a.y + a.height, b.y + b.height);
  return { x, y, width: right - x, height: bottom - y };
}

/**
 * Fit a world rect into the surface with padding. Used by "fit" and "zoom to
 * selection". Zoom never exceeds 100% for "fit" unless explicitly allowed.
 */
export function fitBounds(
  bounds: CanvasRect,
  size: CanvasSize,
  padding = 56,
  maxZoom = 1
): CanvasViewport {
  if (size.width <= 0 || size.height <= 0) return defaultViewport();
  const safeWidth = Math.max(1, bounds.width);
  const safeHeight = Math.max(1, bounds.height);
  const availableWidth = Math.max(40, size.width - padding * 2);
  const availableHeight = Math.max(40, size.height - padding * 2);
  const zoom = clampZoom(Math.min(availableWidth / safeWidth, availableHeight / safeHeight, maxZoom));
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;
  return {
    x: centerX - size.width / 2 / zoom,
    y: centerY - size.height / 2 / zoom,
    zoom
  };
}

export interface VisibleWorldBounds extends CanvasRect {}

export function visibleWorldBounds(viewport: CanvasViewport, size: CanvasSize): VisibleWorldBounds {
  return {
    x: viewport.x,
    y: viewport.y,
    width: size.width / viewport.zoom,
    height: size.height / viewport.zoom
  };
}

export function rectsIntersect(a: CanvasRect, b: CanvasRect): boolean {
  return a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y;
}

export function formatZoom(zoom: number): string {
  return `${Math.round(zoom * 100)}%`;
}
