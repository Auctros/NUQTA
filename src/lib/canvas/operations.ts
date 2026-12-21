/**
 * NUQTA Canvas — document-level editing operations (pure).
 *
 * These wrap the low-level model helpers with connector healing so every caller
 * (UI gestures, toolbar buttons, keyboard shortcuts) leaves the scene in a
 * consistent state: bound arrows always match their targets' current geometry.
 */
import {
  autoSizeTextElement,
  cloneElementsWithNewIds,
  deleteElements,
  duplicateElements,
  nowIso,
  reorderElements,
  translateElements,
  updateElements,
  type CanvasDocument,
  type CanvasElement,
  type CanvasStyle,
  type LinearElement,
  type TextElement,
  type ZOrderAction
} from './model';
import {
  boundsOfElements,
  elementBounds,
  resizeElementGroup,
  resizeSingleElement,
  type ResizeHandle
} from './geometry';
import { recomputeBoundArrows, resolveArrowEndpoints, withArrowEndpoints } from './connectors';

export type AlignMode = 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom';
export type DistributeAxis = 'horizontal' | 'vertical';

export function findElement(doc: CanvasDocument, id: string): CanvasElement | null {
  return doc.elements.find((el) => el.id === id) ?? null;
}

export function translateDocumentSelection(
  doc: CanvasDocument,
  ids: Iterable<string>,
  dx: number,
  dy: number,
  now = nowIso()
): CanvasDocument {
  if (dx === 0 && dy === 0) return doc;
  const next = translateElements(doc, ids, dx, dy, now);
  if (next === doc) return doc;
  return recomputeBoundArrows(next, now);
}

export function resizeDocumentSelection(
  doc: CanvasDocument,
  ids: Iterable<string>,
  handle: ResizeHandle,
  pointerWorld: { x: number; y: number },
  options: { shiftKey?: boolean; minSize?: number } = {},
  now = nowIso()
): CanvasDocument {
  const selectedIds = new Set(ids);
  const selected = doc.elements.filter((el) => selectedIds.has(el.id));
  if (selected.length === 0) return doc;
  let updates: Map<string, CanvasElement>;
  if (selected.length === 1) {
    const el = selected[0];
    if (el.locked) return doc;
    updates = new Map([[el.id, resizeSingleElement(el, handle, pointerWorld, options)]]);
  } else {
    updates = resizeElementGroup(doc.elements, selectedIds, handle, pointerWorld, options);
  }
  if (updates.size === 0) return doc;
  const stamped = new Map<string, (el: CanvasElement) => CanvasElement>();
  for (const [id, next] of updates) {
    stamped.set(id, () => ({ ...next, updatedAt: now }));
  }
  const updated = updateElements(doc, stamped, now);
  return recomputeBoundArrows(updated, now);
}

export function rotateDocumentElement(
  doc: CanvasDocument,
  id: string,
  rotation: number,
  now = nowIso()
): CanvasDocument {
  const target = findElement(doc, id);
  if (!target || target.locked) return doc;
  const updated = updateElements(doc, new Map([[id, (el) => ({ ...el, rotation })]]), now);
  return recomputeBoundArrows(updated, now);
}

/** Delete elements and freeze arrows that were attached to them. */
export function deleteDocumentElements(
  doc: CanvasDocument,
  ids: Iterable<string>,
  now = nowIso()
): CanvasDocument {
  const remove = new Set(ids);
  if (remove.size === 0) return doc;
  const next = deleteElements(
    doc,
    remove,
    (arrow, byId) => resolveArrowEndpoints(arrow, byId),
    now
  );
  return recomputeBoundArrows(next, now);
}

export function duplicateDocumentElements(
  doc: CanvasDocument,
  ids: Iterable<string>,
  offset = 24,
  now = nowIso()
): { doc: CanvasDocument; newIds: string[] } {
  const result = duplicateElements(doc, ids, offset, now);
  if (result.newIds.length === 0) return { doc, newIds: [] };
  return { doc: recomputeBoundArrows(result.doc, now), newIds: result.newIds };
}

/** Paste cloned elements into a document as new objects (offset applied). */
export function pasteElements(
  doc: CanvasDocument,
  elements: CanvasElement[],
  offsetX = 0,
  offsetY = 0,
  now = nowIso()
): { doc: CanvasDocument; newIds: string[] } {
  if (elements.length === 0) return { doc, newIds: [] };
  const { elements: clones } = cloneElementsWithNewIds(elements, offsetX, offsetY, {
    dropExternalBindings: true,
    now
  });
  const appended = { ...doc, elements: [...doc.elements, ...clones], updatedAt: now };
  return { doc: recomputeBoundArrows(appended, now), newIds: clones.map((c) => c.id) };
}

function shiftElementsByMap(
  doc: CanvasDocument,
  deltas: Map<string, { dx: number; dy: number }>,
  now: string
): CanvasDocument {
  if (deltas.size === 0) return doc;
  const updates = new Map<string, (el: CanvasElement) => CanvasElement>();
  for (const [id, delta] of deltas) {
    if (delta.dx === 0 && delta.dy === 0) continue;
    updates.set(id, (el) => ({ ...el, x: el.x + delta.dx, y: el.y + delta.dy }));
  }
  const updated = updateElements(doc, updates, now);
  return recomputeBoundArrows(updated, now);
}

export function alignDocumentSelection(
  doc: CanvasDocument,
  ids: Iterable<string>,
  mode: AlignMode,
  now = nowIso()
): CanvasDocument {
  const selectedIds = new Set(ids);
  const selected = doc.elements.filter((el) => selectedIds.has(el.id) && !el.locked);
  if (selected.length < 2) return doc;
  const bounds = boundsOfElements(selected);
  if (!bounds) return doc;
  const deltas = new Map<string, { dx: number; dy: number }>();
  for (const el of selected) {
    const b = elementBounds(el);
    let dx = 0;
    let dy = 0;
    switch (mode) {
      case 'left':
        dx = bounds.x - b.x;
        break;
      case 'right':
        dx = bounds.x + bounds.width - (b.x + b.width);
        break;
      case 'center-x':
        dx = bounds.x + bounds.width / 2 - (b.x + b.width / 2);
        break;
      case 'top':
        dy = bounds.y - b.y;
        break;
      case 'bottom':
        dy = bounds.y + bounds.height - (b.y + b.height);
        break;
      case 'center-y':
        dy = bounds.y + bounds.height / 2 - (b.y + b.height / 2);
        break;
    }
    if (dx !== 0 || dy !== 0) deltas.set(el.id, { dx, dy });
  }
  return shiftElementsByMap(doc, deltas, now);
}

export function distributeDocumentSelection(
  doc: CanvasDocument,
  ids: Iterable<string>,
  axis: DistributeAxis,
  now = nowIso()
): CanvasDocument {
  const selectedIds = new Set(ids);
  const selected = doc.elements.filter((el) => selectedIds.has(el.id) && !el.locked);
  if (selected.length < 3) return doc;
  const entries = selected.map((el) => ({ el, bounds: elementBounds(el) }));
  entries.sort((a, b) => (axis === 'horizontal' ? a.bounds.x - b.bounds.x : a.bounds.y - b.bounds.y));
  const first = entries[0].bounds;
  const last = entries[entries.length - 1].bounds;
  const start = axis === 'horizontal' ? first.x : first.y;
  const end = axis === 'horizontal' ? last.x + last.width : last.y + last.height;
  const totalSize = entries.reduce((sum, e) => sum + (axis === 'horizontal' ? e.bounds.width : e.bounds.height), 0);
  const gap = (end - start - totalSize) / (entries.length - 1);
  let cursor = start;
  const deltas = new Map<string, { dx: number; dy: number }>();
  for (const entry of entries) {
    const current = axis === 'horizontal' ? entry.bounds.x : entry.bounds.y;
    const delta = cursor - current;
    if (Math.abs(delta) > 0.0001) {
      deltas.set(entry.el.id, axis === 'horizontal' ? { dx: delta, dy: 0 } : { dx: 0, dy: delta });
    }
    cursor += (axis === 'horizontal' ? entry.bounds.width : entry.bounds.height) + gap;
  }
  return shiftElementsByMap(doc, deltas, now);
}

export function updateElementStyle(
  doc: CanvasDocument,
  ids: Iterable<string>,
  patch: Partial<CanvasStyle>,
  now = nowIso()
): CanvasDocument {
  const selectedIds = new Set(ids);
  if (selectedIds.size === 0) return doc;
  const updates = new Map<string, (el: CanvasElement) => CanvasElement>();
  for (const id of selectedIds) {
    updates.set(id, (el) => {
      const nextStyle = { ...el.style, ...patch };
      if (el.type === 'text') {
        return autoSizeTextElement({ ...(el as TextElement), style: nextStyle, text: el.text });
      }
      if (el.type === 'sticky') {
        return { ...el, style: { ...nextStyle, fill: patch.fill ?? nextStyle.fill } };
      }
      return { ...el, style: nextStyle };
    });
  }
  const updated = updateElements(doc, updates, now);
  return recomputeBoundArrows(updated, now);
}

export function updateTextContent(
  doc: CanvasDocument,
  id: string,
  text: string,
  now = nowIso()
): CanvasDocument {
  const target = findElement(doc, id);
  if (!target || (target.type !== 'text' && target.type !== 'sticky')) return doc;
  const updated = updateElements(
    doc,
    new Map([
      [
        id,
        (el) =>
          el.type === 'text'
            ? autoSizeTextElement({ ...el, text })
            : { ...el, text } as CanvasElement
      ]
    ]),
    now
  );
  return recomputeBoundArrows(updated, now);
}

export function setArrowhead(
  doc: CanvasDocument,
  ids: Iterable<string>,
  arrowhead: 'none' | 'end' | 'both',
  now = nowIso()
): CanvasDocument {
  const selected = new Set(ids);
  let changed = false;
  const elements = doc.elements.map((el) => {
    if (!selected.has(el.id) || el.type !== 'arrow') return el;
    if ((el.arrowhead ?? 'end') === arrowhead) return el;
    changed = true;
    return { ...el, arrowhead, updatedAt: now } as CanvasElement;
  });
  return changed ? { ...doc, elements, updatedAt: now } : doc;
}

export function setElementsOpacity(
  doc: CanvasDocument,
  ids: Iterable<string>,
  opacity: number,
  now = nowIso()
): CanvasDocument {
  const clamped = Math.min(1, Math.max(0, opacity));
  const updates = new Map<string, (el: CanvasElement) => CanvasElement>();
  for (const id of ids) updates.set(id, (el) => ({ ...el, opacity: clamped }));
  return updateElements(doc, updates, now);
}

export function setElementsLocked(
  doc: CanvasDocument,
  ids: Iterable<string>,
  locked: boolean,
  now = nowIso()
): CanvasDocument {
  const updates = new Map<string, (el: CanvasElement) => CanvasElement>();
  for (const id of ids) updates.set(id, (el) => ({ ...el, locked }));
  return updateElements(doc, updates, now);
}

export function reorderDocumentElements(
  doc: CanvasDocument,
  ids: Iterable<string>,
  action: ZOrderAction,
  now = nowIso()
): CanvasDocument {
  return reorderElements(doc, ids, action, now);
}

export function recomputeDocumentConnectors(doc: CanvasDocument, now = nowIso()): CanvasDocument {
  return recomputeBoundArrows(doc, now);
}

/**
 * Drag one endpoint of a line/arrow. Passing a `bindingId` attaches that end to
 * a shape (arrows only); `undefined` frees it. Bound ends are re-derived from
 * the target outline, unbound ends land exactly on `world`.
 */
export function setLinearEndpoint(
  doc: CanvasDocument,
  id: string,
  which: 'start' | 'end',
  world: { x: number; y: number },
  bindingId?: string,
  now = nowIso()
): CanvasDocument {
  const target = findElement(doc, id);
  if (!target || target.locked || (target.type !== 'line' && target.type !== 'arrow')) return doc;
  const byId = new Map(doc.elements.map((el) => [el.id, el]));
  const endpoints = resolveArrowEndpoints(target, byId);
  const start = which === 'start' ? world : endpoints.start;
  const end = which === 'end' ? world : endpoints.end;
  const validBinding = target.type === 'arrow' && bindingId && bindingId !== id && byId.has(bindingId) ? bindingId : undefined;
  const next = withArrowEndpoints(
    {
      ...target,
      startBinding: which === 'start' ? validBinding : target.startBinding,
      endBinding: which === 'end' ? validBinding : target.endBinding
    },
    start,
    end,
    now
  );
  const updated = updateElements(doc, new Map([[id, () => next]]), now);
  return recomputeBoundArrows(updated, now);
}

/** Arrow world endpoints for rendering overlays / hit markers. */
export function arrowEndpoints(doc: CanvasDocument, arrow: LinearElement) {
  const byId = new Map(doc.elements.map((el) => [el.id, el]));
  return resolveArrowEndpoints(arrow, byId);
}
