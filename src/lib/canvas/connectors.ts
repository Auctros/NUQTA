/**
 * NUQTA Canvas — shape-bound connectors (pure).
 *
 * A connector (`type: 'arrow'`) keeps its endpoints in the document, but when
 * `startBinding` / `endBinding` names a shape the endpoints are re-derived from
 * that shape's current geometry. Moving, resizing or rotating the target
 * therefore moves the arrow with it; deleting the target (or unbinding) freezes
 * the arrow at its last resolved geometry.
 */
import type { CanvasDocument, CanvasElement, CanvasPoint, LinearElement } from './model';
import { elementBounds, elementCenter, degToRad, rotateVector } from './geometry';
import type { CanvasRect } from './camera';

const BINDABLE_TYPES = new Set(['rect', 'ellipse', 'diamond', 'sticky', 'text', 'image']);

export function isBindableElement(el: CanvasElement): boolean {
  return BINDABLE_TYPES.has(el.type) && !el.locked;
}

/** A point on the target's outline aimed toward a world point. */
export function anchorPointOnElement(target: CanvasElement, towardWorld: CanvasPoint): CanvasPoint {
  const center = elementCenter(target);
  const rad = degToRad(target.rotation);
  const local = rotateVector({ x: towardWorld.x - center.x, y: towardWorld.y - center.y }, -rad);
  const hw = Math.max(1, target.width / 2);
  const hh = Math.max(1, target.height / 2);
  const ux = local.x / hw;
  const uy = local.y / hh;
  if (Math.abs(ux) < 1e-9 && Math.abs(uy) < 1e-9) return center;
  let k: number;
  switch (target.type) {
    case 'ellipse':
      k = 1 / Math.sqrt(ux * ux + uy * uy);
      break;
    case 'diamond':
      k = 1 / (Math.abs(ux) + Math.abs(uy));
      break;
    default:
      k = 1 / Math.max(Math.abs(ux), Math.abs(uy));
  }
  const offset = rotateVector({ x: local.x * k, y: local.y * k }, rad);
  return { x: center.x + offset.x, y: center.y + offset.y };
}

/** Resolve an arrow's world endpoints, honouring any bindings. */
export function resolveArrowEndpoints(
  arrow: LinearElement,
  byId: Map<string, CanvasElement>
): { start: CanvasPoint; end: CanvasPoint } {
  const startFree = { x: arrow.x + arrow.points[0].x, y: arrow.y + arrow.points[0].y };
  const endFree = { x: arrow.x + arrow.points[1].x, y: arrow.y + arrow.points[1].y };
  const startTarget = arrow.startBinding ? byId.get(arrow.startBinding) : undefined;
  const endTarget = arrow.endBinding ? byId.get(arrow.endBinding) : undefined;
  if (!startTarget && !endTarget) return { start: startFree, end: endFree };

  let start = startFree;
  let end = endFree;
  for (let pass = 0; pass < 3; pass += 1) {
    if (startTarget && endTarget) {
      if (startTarget.id === endTarget.id) {
        const b = elementBounds(startTarget);
        start = { x: b.x, y: b.y + b.height / 2 };
        end = { x: b.x + b.width, y: b.y + b.height / 2 };
      } else {
        start = anchorPointOnElement(startTarget, elementCenter(endTarget));
        end = anchorPointOnElement(endTarget, elementCenter(startTarget));
      }
    } else if (startTarget) {
      start = anchorPointOnElement(startTarget, end);
    } else if (endTarget) {
      end = anchorPointOnElement(endTarget, start);
    }
  }
  return { start, end };
}

export function withArrowEndpoints<T extends LinearElement>(
  arrow: T,
  start: CanvasPoint,
  end: CanvasPoint,
  now?: string
): T {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  const width = Math.abs(end.x - start.x);
  const height = Math.abs(end.y - start.y);
  return {
    ...arrow,
    x,
    y,
    width,
    height,
    points: [
      { x: start.x - x, y: start.y - y },
      { x: end.x - x, y: end.y - y }
    ],
    ...(now ? { updatedAt: now } : {})
  };
}

/** Re-derive one arrow's geometry from its bound targets. */
export function recomputeArrow<T extends LinearElement>(arrow: T, byId: Map<string, CanvasElement>, now?: string): T {
  const hasStart = !!arrow.startBinding && byId.has(arrow.startBinding);
  const hasEnd = !!arrow.endBinding && byId.has(arrow.endBinding);
  if (!hasStart && !hasEnd) {
    if ((arrow.startBinding && !hasStart) || (arrow.endBinding && !hasEnd)) {
      return {
        ...arrow,
        startBinding: hasStart ? arrow.startBinding : undefined,
        endBinding: hasEnd ? arrow.endBinding : undefined,
        ...(now ? { updatedAt: now } : {})
      };
    }
    return arrow;
  }
  const { start, end } = resolveArrowEndpoints(arrow, byId);
  return withArrowEndpoints(
    {
      ...arrow,
      startBinding: hasStart ? arrow.startBinding : undefined,
      endBinding: hasEnd ? arrow.endBinding : undefined
    },
    start,
    end,
    now
  );
}

/** Recompute every bound arrow after its targets changed. Pure, stable order. */
export function recomputeBoundArrows(doc: CanvasDocument, now?: string): CanvasDocument {
  const byId = new Map(doc.elements.map((el) => [el.id, el]));
  let changed = false;
  const elements = doc.elements.map((el) => {
    if (el.type !== 'arrow') return el;
    if (!el.startBinding && !el.endBinding) return el;
    const next = recomputeArrow(el, byId, now);
    if (next !== el) changed = true;
    return next;
  });
  return changed ? { ...doc, elements, updatedAt: now ?? doc.updatedAt } : doc;
}

/** Distance from a point to a rect (0 when inside). */
export function distanceToRect(point: CanvasPoint, rect: CanvasRect): number {
  const dx = Math.max(rect.x - point.x, 0, point.x - (rect.x + rect.width));
  const dy = Math.max(rect.y - point.y, 0, point.y - (rect.y + rect.height));
  return Math.hypot(dx, dy);
}

/**
 * Find the nearest bindable shape to a point within `threshold` world units.
 * Shapes whose box contains the point win over those merely nearby; later (top)
 * shapes win ties.
 */
export function findBindableTarget(
  elements: CanvasElement[],
  point: CanvasPoint,
  threshold: number,
  excludeIds?: Set<string>
): CanvasElement | null {
  let best: CanvasElement | null = null;
  let bestDistance = threshold;
  for (const el of elements) {
    if (!isBindableElement(el)) continue;
    if (excludeIds?.has(el.id)) continue;
    const distance = distanceToRect(point, elementBounds(el));
    if (distance <= bestDistance) {
      bestDistance = distance;
      best = el;
    }
  }
  return best;
}

/** The page/surface border for an arrow whose head is over a shape. */
export function previewBindingPoint(target: CanvasElement, other: CanvasPoint): CanvasPoint {
  return anchorPointOnElement(target, other);
}
