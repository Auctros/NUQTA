/**
 * NUQTA Canvas — versioned scene model and pure document helpers.
 *
 * This module is intentionally independent of React and persistence. It owns the
 * schema, validation, migration from the legacy single-board format, and small
 * immutable document operations used by the editor and tests.
 */

export const CANVAS_SCHEMA_VERSION = 2 as const;
export const CANVAS_GRID_SIZE_MIN = 8;
export const CANVAS_GRID_SIZE_MAX = 96;
export const CANVAS_MIN_SIZE = 8;

export const CANVAS_PALETTE = ['ink', 'muted', 'accent', 'blue', 'violet', 'amber', 'rose', 'green'] as const;
export type CanvasColor = (typeof CANVAS_PALETTE)[number];

export const CANVAS_ELEMENT_TYPES = [
  'rect',
  'ellipse',
  'diamond',
  'text',
  'sticky',
  'image',
  'freedraw',
  'line',
  'arrow'
] as const;
export type CanvasElementType = (typeof CANVAS_ELEMENT_TYPES)[number];

export const CANVAS_GRID_STYLES = ['none', 'dots', 'lines'] as const;
export type CanvasGridStyle = (typeof CANVAS_GRID_STYLES)[number];

export const TOOL_IDS = [
  'select',
  'hand',
  'freedraw',
  'rect',
  'roundRect',
  'ellipse',
  'diamond',
  'line',
  'arrow',
  'text',
  'sticky',
  'image',
  'eraser'
] as const;
export type CanvasTool = (typeof TOOL_IDS)[number];

export const CANVAS_FONT_FAMILIES = ['sans', 'serif', 'mono'] as const;
export type CanvasFontFamily = (typeof CANVAS_FONT_FAMILIES)[number];

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface CanvasStyle {
  stroke: CanvasColor;
  fill: CanvasColor | 'none';
  strokeWidth: number;
  strokeStyle: 'solid' | 'dashed' | 'dotted';
  fontFamily: CanvasFontFamily;
  fontSize: number;
  textAlign: 'left' | 'center' | 'right';
  roughness: 0 | 1 | 2;
}

export interface CanvasElementBase {
  id: string;
  type: CanvasElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  locked: boolean;
  groupId?: string;
  style: CanvasStyle;
  seed: number;
  createdAt: string;
  updatedAt: string;
}

export interface ShapeElement extends CanvasElementBase {
  type: 'rect' | 'ellipse' | 'diamond';
  cornerRadius?: number;
}

export interface TextElement extends CanvasElementBase {
  type: 'text';
  text: string;
}

export interface StickyElement extends CanvasElementBase {
  type: 'sticky';
  text: string;
}

export interface ImageElement extends CanvasElementBase {
  type: 'image';
  assetId: string;
  alt?: string;
}

export interface FreedrawElement extends CanvasElementBase {
  type: 'freedraw';
  points: CanvasPoint[];
}

export interface LinearElement extends CanvasElementBase {
  type: 'line' | 'arrow';
  points: [CanvasPoint, CanvasPoint];
  startBinding?: string;
  endBinding?: string;
  arrowhead?: 'none' | 'end' | 'both';
}

export type CanvasElement =
  | ShapeElement
  | TextElement
  | StickyElement
  | ImageElement
  | FreedrawElement
  | LinearElement;

export interface CanvasViewport {
  /** World coordinate shown at the top-left of the viewport. */
  x: number;
  y: number;
  zoom: number;
}

export interface CanvasSettings {
  grid: CanvasGridStyle;
  snapToGrid: boolean;
  gridSize: number;
}

export interface CanvasDocument {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  elements: CanvasElement[];
  viewport: CanvasViewport;
  settings: CanvasSettings;
}

export interface CanvasState {
  schemaVersion: typeof CANVAS_SCHEMA_VERSION;
  canvases: CanvasDocument[];
  activeCanvasId: string;
  updatedAt: string;
}

/** Legacy single-board format stored under `nuqta_canvas_v1`. */
export interface LegacyCanvasBoard {
  nodes: Array<{ id: string; x: number; y: number; title: string; body: string; color: string }>;
  edges: Array<{ id: string; from: string; to: string }>;
}

export const CANVAS_PALETTE_VALUES: Record<CanvasColor, string> = {
  ink: '#1f2c26',
  muted: '#64746b',
  accent: '#278157',
  blue: '#3b82f6',
  violet: '#8b5cf6',
  amber: '#d97706',
  rose: '#e11d48',
  green: '#0d9488'
};

export const CANVAS_PALETTE_VALUES_DARK: Record<CanvasColor, string> = {
  ink: '#e7f2eb',
  muted: '#9db0a4',
  accent: '#59c98b',
  blue: '#7cb3ff',
  violet: '#b59cff',
  amber: '#f2b45c',
  rose: '#ff7d99',
  green: '#4bd1b8'
};

export function createCanvasId(prefix = 'cv'): string {
  const random = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${(performance.now?.() ?? 0).toFixed(0)}`;
  return `${prefix}-${random}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function defaultCanvasStyle(overrides: Partial<CanvasStyle> = {}): CanvasStyle {
  return {
    stroke: 'ink',
    fill: 'accent',
    strokeWidth: 2,
    strokeStyle: 'solid',
    fontFamily: 'sans',
    fontSize: 18,
    textAlign: 'center',
    roughness: 0,
    ...overrides
  };
}

export function defaultCanvasSettings(): CanvasSettings {
  return { grid: 'dots', snapToGrid: false, gridSize: 24 };
}

export function defaultCanvasViewport(): CanvasViewport {
  return { x: 0, y: 0, zoom: 1 };
}

export function createCanvasDocument(
  title = 'Untitled canvas',
  now = nowIso(),
  id = createCanvasId('canvas')
): CanvasDocument {
  return {
    id,
    title,
    createdAt: now,
    updatedAt: now,
    elements: [],
    viewport: defaultCanvasViewport(),
    settings: defaultCanvasSettings()
  };
}

export function createEmptyCanvasState(now = nowIso(), withDefaultCanvas = true): CanvasState {
  const doc = withDefaultCanvas ? createCanvasDocument('Untitled canvas', now) : null;
  return {
    schemaVersion: CANVAS_SCHEMA_VERSION,
    canvases: doc ? [doc] : [],
    activeCanvasId: doc ? doc.id : '',
    updatedAt: now
  };
}

function baseElement(
  type: CanvasElementType,
  x: number,
  y: number,
  width: number,
  height: number,
  style: Partial<CanvasStyle> = {},
  now = nowIso(),
  id = createCanvasId(type)
): CanvasElementBase {
  return {
    id,
    type,
    x,
    y,
    width: Math.max(0, width),
    height: Math.max(0, height),
    rotation: 0,
    opacity: 1,
    locked: false,
    style: defaultCanvasStyle(style),
    seed: hashString(id),
    createdAt: now,
    updatedAt: now
  };
}

export function createShapeElement(
  type: 'rect' | 'ellipse' | 'diamond',
  x: number,
  y: number,
  width: number,
  height: number,
  style: Partial<CanvasStyle> = {},
  now = nowIso()
): ShapeElement {
  return {
    ...baseElement(type, x, y, width, height, style, now),
    type,
    ...(type === 'rect' ? { cornerRadius: 0 } : {})
  } as ShapeElement;
}

export function createTextElement(
  x: number,
  y: number,
  text = '',
  width = 220,
  height = 48,
  style: Partial<CanvasStyle> = {},
  now = nowIso()
): TextElement {
  return {
    ...baseElement('text', x, y, width, height, { fill: 'none', textAlign: 'left', fontSize: 20, ...style }, now),
    type: 'text',
    text
  };
}

export function createStickyElement(
  x: number,
  y: number,
  text = '',
  style: Partial<CanvasStyle> = {},
  now = nowIso()
): StickyElement {
  return {
    ...baseElement('sticky', x, y, 220, 170, { stroke: 'ink', fill: 'amber', fontSize: 18, textAlign: 'left', ...style }, now),
    type: 'sticky',
    text
  };
}

export function createImageElement(
  x: number,
  y: number,
  assetId: string,
  width: number,
  height: number,
  alt = '',
  now = nowIso()
): ImageElement {
  return {
    ...baseElement('image', x, y, width, height, { stroke: 'muted', fill: 'none', strokeWidth: 1 }, now),
    type: 'image',
    assetId,
    alt
  };
}

export function createLinearElement(
  type: 'line' | 'arrow',
  start: CanvasPoint,
  end: CanvasPoint,
  style: Partial<CanvasStyle> = {},
  now = nowIso()
): LinearElement {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  const width = Math.max(1, Math.abs(end.x - start.x));
  const height = Math.max(1, Math.abs(end.y - start.y));
  return {
    ...baseElement(type, x, y, width, height, { fill: 'none', strokeWidth: 2, ...style }, now),
    type,
    points: [
      { x: start.x - x, y: start.y - y },
      { x: end.x - x, y: end.y - y }
    ],
    arrowhead: type === 'arrow' ? 'end' : 'none'
  };
}

export function createFreedrawElement(
  points: CanvasPoint[],
  style: Partial<CanvasStyle> = {},
  now = nowIso()
): FreedrawElement {
  const normalized = points.length > 0 ? points : [{ x: 0, y: 0 }];
  const xs = normalized.map((p) => p.x);
  const ys = normalized.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const width = Math.max(1, Math.max(...xs) - x);
  const height = Math.max(1, Math.max(...ys) - y);
  return {
    ...baseElement('freedraw', x, y, width, height, { fill: 'none', strokeWidth: 2.5, ...style }, now),
    type: 'freedraw',
    points: normalized.map((p) => ({ x: p.x - x, y: p.y - y }))
  };
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function isCanvasColor(value: unknown): value is CanvasColor {
  return typeof value === 'string' && (CANVAS_PALETTE as readonly string[]).includes(value);
}

export function isCanvasStyle(value: unknown): value is CanvasStyle {
  if (!isPlainObject(value)) return false;
  if (!isCanvasColor(value.stroke)) return false;
  if (value.fill !== 'none' && !isCanvasColor(value.fill)) return false;
  if (!isFiniteNumber(value.strokeWidth) || value.strokeWidth < 0.25 || value.strokeWidth > 64) return false;
  if (value.strokeStyle !== 'solid' && value.strokeStyle !== 'dashed' && value.strokeStyle !== 'dotted') return false;
  if (!(CANVAS_FONT_FAMILIES as readonly string[]).includes(String(value.fontFamily))) return false;
  if (!isFiniteNumber(value.fontSize) || value.fontSize < 6 || value.fontSize > 240) return false;
  if (value.textAlign !== 'left' && value.textAlign !== 'center' && value.textAlign !== 'right') return false;
  if (value.roughness !== 0 && value.roughness !== 1 && value.roughness !== 2) return false;
  return true;
}

export function isCanvasPoint(value: unknown): value is CanvasPoint {
  return isPlainObject(value) && isFiniteNumber(value.x) && isFiniteNumber(value.y);
}

function isCanvasElementBase(value: unknown): value is CanvasElementBase {
  if (!isPlainObject(value)) return false;
  if (!isNonEmptyString(value.id)) return false;
  if (!(CANVAS_ELEMENT_TYPES as readonly string[]).includes(String(value.type))) return false;
  if (!isFiniteNumber(value.x) || !isFiniteNumber(value.y)) return false;
  if (!isFiniteNumber(value.width) || value.width < 0 || value.width > 1_000_000) return false;
  if (!isFiniteNumber(value.height) || value.height < 0 || value.height > 1_000_000) return false;
  if (!isFiniteNumber(value.rotation)) return false;
  if (!isFiniteNumber(value.opacity) || value.opacity < 0 || value.opacity > 1) return false;
  if (typeof value.locked !== 'boolean') return false;
  if (value.groupId !== undefined && !isNonEmptyString(value.groupId)) return false;
  if (!isCanvasStyle(value.style)) return false;
  if (!isFiniteNumber(value.seed)) return false;
  if (typeof value.createdAt !== 'string' || typeof value.updatedAt !== 'string') return false;
  return true;
}

export function isCanvasElement(value: unknown): value is CanvasElement {
  if (!isCanvasElementBase(value)) return false;
  const el = value as unknown as Record<string, unknown>;
  switch (el.type) {
    case 'rect':
      if (el.cornerRadius !== undefined && (!isFiniteNumber(el.cornerRadius) || el.cornerRadius < 0)) return false;
      return true;
    case 'ellipse':
    case 'diamond':
      return true;
    case 'text':
    case 'sticky':
      return typeof el.text === 'string';
    case 'image':
      return isNonEmptyString(el.assetId) && (el.alt === undefined || typeof el.alt === 'string');
    case 'freedraw':
      return Array.isArray(el.points) && el.points.length > 0 && el.points.every(isCanvasPoint);
    case 'line':
    case 'arrow': {
      if (!Array.isArray(el.points) || el.points.length !== 2 || !el.points.every(isCanvasPoint)) return false;
      if (el.startBinding !== undefined && !isNonEmptyString(el.startBinding)) return false;
      if (el.endBinding !== undefined && !isNonEmptyString(el.endBinding)) return false;
      if (el.arrowhead !== undefined && el.arrowhead !== 'none' && el.arrowhead !== 'end' && el.arrowhead !== 'both') return false;
      return true;
    }
    default:
      return false;
  }
}

export function isCanvasViewport(value: unknown): value is CanvasViewport {
  return isPlainObject(value) && isFiniteNumber(value.x) && isFiniteNumber(value.y) && isFiniteNumber(value.zoom) && value.zoom >= 0.05 && value.zoom <= 20;
}

export function isCanvasSettings(value: unknown): value is CanvasSettings {
  return (
    isPlainObject(value) &&
    (CANVAS_GRID_STYLES as readonly string[]).includes(String(value.grid)) &&
    typeof value.snapToGrid === 'boolean' &&
    isFiniteNumber(value.gridSize) &&
    value.gridSize >= CANVAS_GRID_SIZE_MIN &&
    value.gridSize <= CANVAS_GRID_SIZE_MAX
  );
}

export function isCanvasDocument(value: unknown): value is CanvasDocument {
  if (!isPlainObject(value)) return false;
  if (!isNonEmptyString(value.id) || typeof value.title !== 'string') return false;
  if (typeof value.createdAt !== 'string' || typeof value.updatedAt !== 'string') return false;
  if (!Array.isArray(value.elements) || !value.elements.every(isCanvasElement)) return false;
  const ids = new Set<string>();
  for (const el of value.elements) {
    if (ids.has(el.id)) return false;
    ids.add(el.id);
  }
  for (const el of value.elements) {
    if (el.type !== 'arrow') continue;
    if (el.startBinding && (!ids.has(el.startBinding) || el.startBinding === el.id)) return false;
    if (el.endBinding && (!ids.has(el.endBinding) || el.endBinding === el.id)) return false;
  }
  return isCanvasViewport(value.viewport) && isCanvasSettings(value.settings);
}

export function isCanvasState(value: unknown): value is CanvasState {
  if (!isPlainObject(value) || value.schemaVersion !== CANVAS_SCHEMA_VERSION) return false;
  if (!Array.isArray(value.canvases) || !value.canvases.every(isCanvasDocument)) return false;
  if (typeof value.activeCanvasId !== 'string') return false;
  if (typeof value.updatedAt !== 'string') return false;
  const ids = new Set<string>();
  for (const doc of value.canvases) {
    if (ids.has(doc.id)) return false;
    ids.add(doc.id);
  }
  if (value.canvases.length === 0) return value.activeCanvasId === '';
  return ids.has(value.activeCanvasId);
}

export function isLegacyCanvasBoard(value: unknown): value is LegacyCanvasBoard {
  if (!isPlainObject(value) || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) return false;
  const ids = new Set<string>();
  for (const node of value.nodes) {
    if (!isPlainObject(node) || !isNonEmptyString(node.id) || ids.has(node.id)) return false;
    if (!isFiniteNumber(node.x) || !isFiniteNumber(node.y)) return false;
    if (typeof node.title !== 'string' || typeof node.body !== 'string' || typeof node.color !== 'string') return false;
    ids.add(node.id);
  }
  const edgeIds = new Set<string>();
  for (const edge of value.edges) {
    if (!isPlainObject(edge) || !isNonEmptyString(edge.id) || edgeIds.has(edge.id)) return false;
    if (!isNonEmptyString(edge.from) || !isNonEmptyString(edge.to) || !ids.has(edge.from) || !ids.has(edge.to)) return false;
    edgeIds.add(edge.id);
  }
  return true;
}

const LEGACY_COLOR_MAP: Record<string, CanvasColor> = {
  '#8b5cf6': 'violet',
  '#0d9488': 'green',
  '#d97706': 'amber',
  '#3b82f6': 'blue',
  '#e11d48': 'rose',
  '#64748b': 'muted',
  mint: 'accent',
  teal: 'green',
  amber: 'amber',
  blue: 'blue',
  rose: 'rose',
  slate: 'muted',
  violet: 'violet'
};

function legacyColor(color: string): CanvasColor {
  const normalized = color.trim().toLowerCase();
  if ((CANVAS_PALETTE as readonly string[]).includes(normalized)) return normalized as CanvasColor;
  if (LEGACY_COLOR_MAP[normalized]) return LEGACY_COLOR_MAP[normalized];
  return 'accent';
}

export function migrateLegacyCanvasBoard(board: LegacyCanvasBoard, now = nowIso()): CanvasState {
  const doc = createCanvasDocument('Ideas board', now, createCanvasId('canvas'));
  const usedIds = new Set<string>();
  const elements: CanvasElement[] = [];
  for (const node of board.nodes) {
    let id = node.id;
    if (!id) id = createCanvasId('sticky');
    while (usedIds.has(id)) id = createCanvasId('sticky');
    usedIds.add(id);
    const fill = legacyColor(node.color);
    const text = [node.title, node.body].filter((part) => part.trim().length > 0).join('\n\n');
    const height = Math.max(150, 116 + Math.ceil(text.length / 26) * 20);
    const sticky = createStickyElement(node.x, node.y, text, { fill, stroke: 'ink', fontSize: 17, textAlign: 'left' }, now);
    sticky.id = id;
    sticky.height = height;
    sticky.seed = hashString(id);
    elements.push(sticky);
  }
  for (const edge of board.edges) {
    if (!usedIds.has(edge.from) || !usedIds.has(edge.to)) continue;
    let id = edge.id;
    while (usedIds.has(id)) id = createCanvasId('arrow');
    usedIds.add(id);
    const arrow = createLinearElement('arrow', { x: 0, y: 0 }, { x: 80, y: 0 }, { stroke: 'accent', fill: 'none', strokeWidth: 2 }, now);
    arrow.id = id;
    arrow.seed = hashString(id);
    arrow.width = 1;
    arrow.height = 1;
    arrow.points = [{ x: 0, y: 0 }, { x: 1, y: 0 }];
    arrow.startBinding = edge.from;
    arrow.endBinding = edge.to;
    elements.push(arrow);
  }
  doc.elements = elements;
  doc.updatedAt = now;
  return {
    schemaVersion: CANVAS_SCHEMA_VERSION,
    canvases: [doc],
    activeCanvasId: doc.id,
    updatedAt: now
  };
}

export function migrateCanvasState(raw: unknown, now = nowIso()): CanvasState | null {
  if (isCanvasState(raw)) return raw;
  if (isLegacyCanvasBoard(raw)) {
    // An untouched legacy board carries no content: start with an empty library
    // instead of inventing an "Ideas board" the user never made.
    if (raw.nodes.length === 0 && raw.edges.length === 0) return createEmptyCanvasState(now, false);
    return migrateLegacyCanvasBoard(raw, now);
  }
  // Some callers wrap a single legacy board in { canvasBoard: ... }.
  if (isPlainObject(raw) && isLegacyCanvasBoard(raw.canvasBoard)) {
    if (raw.canvasBoard.nodes.length === 0 && raw.canvasBoard.edges.length === 0) {
      return createEmptyCanvasState(now, false);
    }
    return migrateLegacyCanvasBoard(raw.canvasBoard, now);
  }
  return null;
}

export function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) || 1;
}

export function findCanvas(state: CanvasState, canvasId = state.activeCanvasId): CanvasDocument | null {
  return state.canvases.find((doc) => doc.id === canvasId) ?? null;
}

export function withUpdatedCanvas(
  state: CanvasState,
  canvasId: string,
  updater: (doc: CanvasDocument) => CanvasDocument,
  now = nowIso()
): CanvasState {
  const canvases = state.canvases.map((doc) => (doc.id === canvasId ? { ...updater(doc), updatedAt: now } : doc));
  return { ...state, canvases, updatedAt: now };
}

export function createElementFromTool(
  tool: Exclude<CanvasTool, 'select' | 'hand' | 'image' | 'eraser'>,
  x: number,
  y: number,
  width = 0,
  height = 0,
  style: Partial<CanvasStyle> = {},
  now = nowIso()
): CanvasElement | null {
  switch (tool) {
    case 'rect':
      return createShapeElement('rect', x, y, Math.max(CANVAS_MIN_SIZE, width), Math.max(CANVAS_MIN_SIZE, height), style, now);
    case 'roundRect': {
      const el = createShapeElement('rect', x, y, Math.max(CANVAS_MIN_SIZE, width), Math.max(CANVAS_MIN_SIZE, height), style, now);
      el.cornerRadius = 18;
      return el;
    }
    case 'ellipse':
      return createShapeElement('ellipse', x, y, Math.max(CANVAS_MIN_SIZE, width), Math.max(CANVAS_MIN_SIZE, height), style, now);
    case 'diamond':
      return createShapeElement('diamond', x, y, Math.max(CANVAS_MIN_SIZE, width), Math.max(CANVAS_MIN_SIZE, height), style, now);
    case 'text':
      return createTextElement(x, y, '', Math.max(220, width), Math.max(48, height), style, now);
    case 'sticky':
      return createStickyElement(x, y, '', style, now);
    case 'freedraw':
      return createFreedrawElement([{ x, y }], style, now);
    case 'line':
      return createLinearElement('line', { x, y }, { x: x + 1, y: y }, style, now);
    case 'arrow':
      return createLinearElement('arrow', { x, y }, { x: x + 1, y: y }, style, now);
    default:
      return null;
  }
}

export function updateElement(
  doc: CanvasDocument,
  id: string,
  patch: Partial<CanvasElement> | ((element: CanvasElement) => CanvasElement),
  now = nowIso()
): CanvasDocument {
  let changed = false;
  const elements = doc.elements.map((el) => {
    if (el.id !== id) return el;
    changed = true;
    return typeof patch === 'function'
      ? { ...patch(el), updatedAt: now }
      : ({ ...el, ...patch, id: el.id, type: el.type, updatedAt: now } as CanvasElement);
  });
  return changed ? { ...doc, elements, updatedAt: now } : doc;
}

export function updateElements(
  doc: CanvasDocument,
  updates: Map<string, (element: CanvasElement) => CanvasElement>,
  now = nowIso()
): CanvasDocument {
  let changed = false;
  const elements = doc.elements.map((el) => {
    const updater = updates.get(el.id);
    if (!updater) return el;
    changed = true;
    return { ...updater(el), updatedAt: now };
  });
  return changed ? { ...doc, elements, updatedAt: now } : doc;
}

export function addElements(doc: CanvasDocument, added: CanvasElement[], now = nowIso()): CanvasDocument {
  if (added.length === 0) return doc;
  return { ...doc, elements: [...doc.elements, ...added], updatedAt: now };
}

/**
 * Delete elements and keep connectors sane: arrows bound to a deleted shape are
 * frozen at their last resolved geometry instead of becoming dangling references.
 */
export function deleteElements(
  doc: CanvasDocument,
  ids: Iterable<string>,
  resolver?: (arrow: LinearElement, byId: Map<string, CanvasElement>) => { start: CanvasPoint; end: CanvasPoint },
  now = nowIso()
): CanvasDocument {
  const remove = new Set(ids);
  if (remove.size === 0) return doc;
  const byId = new Map(doc.elements.map((el) => [el.id, el]));
  const elements: CanvasElement[] = [];
  for (const el of doc.elements) {
    if (remove.has(el.id)) continue;
    if (el.type === 'arrow' && (el.startBinding || el.endBinding)) {
      const startRemoved = el.startBinding ? remove.has(el.startBinding) : false;
      const endRemoved = el.endBinding ? remove.has(el.endBinding) : false;
      if (startRemoved || endRemoved) {
        if (resolver) {
          const resolved = resolver(el, byId);
          const x = Math.min(resolved.start.x, resolved.end.x);
          const y = Math.min(resolved.start.y, resolved.end.y);
          const width = Math.max(1, Math.abs(resolved.end.x - resolved.start.x));
          const height = Math.max(1, Math.abs(resolved.end.y - resolved.start.y));
          elements.push({
            ...el,
            x,
            y,
            width,
            height,
            points: [
              { x: resolved.start.x - x, y: resolved.start.y - y },
              { x: resolved.end.x - x, y: resolved.end.y - y }
            ],
            startBinding: startRemoved ? undefined : el.startBinding,
            endBinding: endRemoved ? undefined : el.endBinding,
            updatedAt: now
          });
        } else {
          elements.push({
            ...el,
            startBinding: startRemoved ? undefined : el.startBinding,
            endBinding: endRemoved ? undefined : el.endBinding,
            updatedAt: now
          });
        }
        continue;
      }
    }
    elements.push(el);
  }
  return { ...doc, elements, updatedAt: now };
}

/**
 * Deep-enough copy of a set of elements with fresh ids. Bindings are remapped to
 * the cloned targets when both ends are part of the set; optionally external
 * bindings are dropped (paste/import into another document).
 */
export function cloneElementsWithNewIds(
  elements: CanvasElement[],
  offsetX = 0,
  offsetY = 0,
  options: { dropExternalBindings?: boolean; now?: string } = {}
): { elements: CanvasElement[]; idMap: Map<string, string> } {
  const now = options.now ?? nowIso();
  const idMap = new Map<string, string>();
  const groupMap = new Map<string, string>();
  for (const el of elements) {
    idMap.set(el.id, createCanvasId(el.type));
    if (el.groupId && !groupMap.has(el.groupId)) groupMap.set(el.groupId, createCanvasId('group'));
  }
  const clones = elements.map((el) => {
    const clone = {
      ...el,
      id: idMap.get(el.id) as string,
      x: el.x + offsetX,
      y: el.y + offsetY,
      groupId: el.groupId ? groupMap.get(el.groupId) : undefined,
      style: { ...el.style },
      createdAt: now,
      updatedAt: now
    } as CanvasElement;
    if (clone.type === 'line' || clone.type === 'arrow') {
      if (clone.startBinding) {
        if (idMap.has(clone.startBinding)) clone.startBinding = idMap.get(clone.startBinding);
        else if (options.dropExternalBindings) clone.startBinding = undefined;
      }
      if (clone.endBinding) {
        if (idMap.has(clone.endBinding)) clone.endBinding = idMap.get(clone.endBinding);
        else if (options.dropExternalBindings) clone.endBinding = undefined;
      }
    }
    if ('points' in clone && Array.isArray(clone.points)) {
      clone.points = clone.points.map((p) => ({ ...p })) as never;
    }
    return clone;
  });
  return { elements: clones, idMap };
}

export function duplicateElements(
  doc: CanvasDocument,
  ids: Iterable<string>,
  offset = 24,
  now = nowIso()
): { doc: CanvasDocument; newIds: string[] } {
  const selected = new Set(ids);
  const originals = doc.elements.filter((el) => selected.has(el.id));
  if (originals.length === 0) return { doc, newIds: [] };
  const { elements: clones } = cloneElementsWithNewIds(originals, offset, offset, { dropExternalBindings: false, now });
  return { doc: addElements(doc, clones, now), newIds: clones.map((c) => c.id) };
}

/**
 * Move the selected elements by a world delta. An arrow bound to a target that
 * is NOT moving detaches that end so it can be placed freely; an arrow bound to a
 * target that moves with it keeps the binding (the connector pass re-anchors it).
 */
export function translateElements(
  doc: CanvasDocument,
  ids: Iterable<string>,
  dx: number,
  dy: number,
  now = nowIso()
): CanvasDocument {
  if (dx === 0 && dy === 0) return doc;
  const selected = new Set(ids);
  let moved = false;
  const elements = doc.elements.map((el) => {
    if (!selected.has(el.id) || el.locked) return el;
    moved = true;
    if (el.type === 'line' || el.type === 'arrow') {
      const linear = { ...el, x: el.x + dx, y: el.y + dy, updatedAt: now } as LinearElement;
      if (linear.type === 'arrow') {
        if (linear.startBinding && !selected.has(linear.startBinding)) linear.startBinding = undefined;
        if (linear.endBinding && !selected.has(linear.endBinding)) linear.endBinding = undefined;
      }
      return linear;
    }
    return { ...el, x: el.x + dx, y: el.y + dy, updatedAt: now } as CanvasElement;
  });
  return moved ? { ...doc, elements, updatedAt: now } : doc;
}

/** Approximate wrapped line count for text sizing (works without layout). */
export function estimateWrappedLineCount(text: string, width: number, fontSize: number): number {
  const usable = Math.max(fontSize, width - 4);
  const perLine = Math.max(1, Math.floor(usable / (fontSize * 0.54)));
  let lines = 0;
  for (const paragraph of text.split('\n')) {
    if (paragraph.length === 0) {
      lines += 1;
      continue;
    }
    lines += Math.ceil(paragraph.length / perLine);
  }
  return Math.max(1, lines);
}

/** Grow/shrink a text element's height to fit its wrapped content. */
export function autoSizeTextElement(el: TextElement): TextElement {
  const lineHeight = el.style.fontSize * 1.35;
  const lines = estimateWrappedLineCount(el.text, el.width, el.style.fontSize);
  const height = Math.max(lineHeight + 10, lines * lineHeight + 10);
  if (Math.abs(height - el.height) < 0.5) return el;
  return { ...el, height };
}

export function groupElements(doc: CanvasDocument, ids: Iterable<string>, now = nowIso()): { doc: CanvasDocument; groupId: string | null } {
  const selected = new Set(ids);
  if (selected.size < 2) return { doc, groupId: null };
  const groupId = createCanvasId('group');
  const elements = doc.elements.map((el) => (selected.has(el.id) ? { ...el, groupId, updatedAt: now } : el));
  return { doc: { ...doc, elements, updatedAt: now }, groupId };
}

export function ungroupElements(doc: CanvasDocument, ids: Iterable<string>, now = nowIso()): CanvasDocument {
  const selected = new Set(ids);
  const groupIds = new Set<string>();
  for (const el of doc.elements) {
    if (selected.has(el.id) && el.groupId) groupIds.add(el.groupId);
  }
  if (groupIds.size === 0) return doc;
  const elements = doc.elements.map((el) =>
    (el.groupId && groupIds.has(el.groupId)) ? { ...el, groupId: undefined, updatedAt: now } : el
  );
  return { ...doc, elements, updatedAt: now };
}

export function expandSelectionWithGroups(doc: CanvasDocument, ids: Iterable<string>): Set<string> {
  const selected = new Set(ids);
  const groups = new Set<string>();
  for (const el of doc.elements) {
    if (selected.has(el.id) && el.groupId) groups.add(el.groupId);
  }
  if (groups.size > 0) {
    for (const el of doc.elements) {
      if (el.groupId && groups.has(el.groupId)) selected.add(el.id);
    }
  }
  return selected;
}

export type ZOrderAction = 'forward' | 'backward' | 'front' | 'back';

export function reorderElements(doc: CanvasDocument, ids: Iterable<string>, action: ZOrderAction, now = nowIso()): CanvasDocument {
  const selected = new Set(ids);
  if (selected.size === 0) return doc;
  const elements = [...doc.elements];
  const selectedIndices = elements.map((el, index) => (selected.has(el.id) ? index : -1)).filter((i) => i >= 0);
  if (selectedIndices.length === 0) return doc;

  if (action === 'front') {
    const picked = elements.filter((el) => selected.has(el.id));
    const rest = elements.filter((el) => !selected.has(el.id));
    return { ...doc, elements: [...rest, ...picked], updatedAt: now };
  }
  if (action === 'back') {
    const picked = elements.filter((el) => selected.has(el.id));
    const rest = elements.filter((el) => !selected.has(el.id));
    return { ...doc, elements: [...picked, ...rest], updatedAt: now };
  }
  const step = action === 'forward' ? 1 : -1;
  if (step > 0) {
    for (let i = elements.length - 2; i >= 0; i -= 1) {
      if (selected.has(elements[i].id) && !selected.has(elements[i + 1].id)) {
        [elements[i], elements[i + 1]] = [elements[i + 1], elements[i]];
      }
    }
  } else {
    for (let i = 1; i < elements.length; i += 1) {
      if (selected.has(elements[i].id) && !selected.has(elements[i - 1].id)) {
        [elements[i], elements[i - 1]] = [elements[i - 1], elements[i]];
      }
    }
  }
  return { ...doc, elements, updatedAt: now };
}

export function remapCanvasDocument(doc: CanvasDocument): CanvasDocument {
  // Used by import-as-new-canvas: keep element ids isolated per canvas only if needed.
  // Current schema scopes ids per document, so a structural clone is enough and preserves bindings.
  return {
    ...doc,
    elements: doc.elements.map((el) => ({
      ...el,
      style: { ...el.style },
      ...('points' in el && Array.isArray(el.points) ? { points: el.points.map((p) => ({ ...p })) } : {})
    } as CanvasElement))
  };
}
