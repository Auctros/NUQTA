/**
 * NUQTA Canvas — versioned scene file + clipboard formats.
 *
 * This is NUQTA's own interchange format. It is NOT tldraw's or Excalidraw's
 * file format, and never claims to read theirs.
 */
import {
  isCanvasDocument,
  isCanvasElement,
  nowIso,
  type CanvasDocument,
  type CanvasElement
} from './model';
import { isCanvasAssetRecord, type CanvasAssetRecord } from './assets';

export const CANVAS_FILE_FORMAT = 'nuqta-canvas';
export const CANVAS_FILE_VERSION = 1;
export const CANVAS_CLIPBOARD_FORMAT = 'nuqta-canvas-clip';
export const CANVAS_CLIPBOARD_VERSION = 1;
export const CANVAS_FILE_EXTENSION = '.nuqta-canvas.json';

export interface CanvasFile {
  format: typeof CANVAS_FILE_FORMAT;
  version: typeof CANVAS_FILE_VERSION;
  exportedAt: string;
  document: CanvasDocument;
  assets: CanvasAssetRecord[];
}

export type CanvasFileParseError =
  | 'invalid_json'
  | 'not_nuqta_canvas'
  | 'unsupported_version'
  | 'invalid_document'
  | 'invalid_assets';

export type CanvasFileParseResult =
  | { ok: true; file: CanvasFile }
  | { ok: false; error: CanvasFileParseError };

export function buildCanvasFile(
  doc: CanvasDocument,
  assets: Iterable<CanvasAssetRecord> = [],
  exportedAt = nowIso()
): CanvasFile {
  const used = usedAssetIds(doc);
  const list = [...assets].filter((a) => isCanvasAssetRecord(a) && (used.size === 0 || used.has(a.id)));
  return {
    format: CANVAS_FILE_FORMAT,
    version: CANVAS_FILE_VERSION,
    exportedAt,
    document: doc,
    assets: list
  };
}

export function serializeCanvasFile(doc: CanvasDocument, assets: Iterable<CanvasAssetRecord> = []): string {
  return JSON.stringify(buildCanvasFile(doc, assets), null, 2);
}

export function usedAssetIds(doc: CanvasDocument): Set<string> {
  const ids = new Set<string>();
  for (const el of doc.elements) if (el.type === 'image') ids.add(el.assetId);
  return ids;
}

export function parseCanvasFile(text: string): CanvasFileParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'invalid_json' };
  }
  return validateCanvasFile(raw);
}

export function validateCanvasFile(raw: unknown): CanvasFileParseResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'not_nuqta_canvas' };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.format !== CANVAS_FILE_FORMAT) return { ok: false, error: 'not_nuqta_canvas' };
  if (obj.version !== CANVAS_FILE_VERSION) return { ok: false, error: 'unsupported_version' };
  if (!isCanvasDocument(obj.document)) return { ok: false, error: 'invalid_document' };
  const assets = obj.assets ?? [];
  if (!Array.isArray(assets) || !assets.every(isCanvasAssetRecord)) {
    return { ok: false, error: 'invalid_assets' };
  }
  const assetIds = new Set<string>();
  for (const asset of assets) {
    if (assetIds.has(asset.id)) return { ok: false, error: 'invalid_assets' };
    assetIds.add(asset.id);
  }
  return {
    ok: true,
    file: {
      format: CANVAS_FILE_FORMAT,
      version: CANVAS_FILE_VERSION,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : nowIso(),
      document: obj.document,
      assets: assets as CanvasAssetRecord[]
    }
  };
}

/** Prepare an imported document for appending as a new canvas. */
export function prepareImportedDocument(
  doc: CanvasDocument,
  newId: string,
  now = nowIso()
): CanvasDocument {
  return {
    ...doc,
    id: newId,
    title: doc.title.trim() || 'Imported canvas',
    createdAt: now,
    updatedAt: now,
    elements: doc.elements.map((el) => ({
      ...el,
      style: { ...el.style },
      ...('points' in el && Array.isArray(el.points) ? { points: el.points.map((p) => ({ ...p })) } : {})
    })) as CanvasElement[],
    viewport: { ...doc.viewport },
    settings: { ...doc.settings }
  };
}

/* ---------------------------------------------------------------- clipboard */

export interface CanvasClipboardPayload {
  format: typeof CANVAS_CLIPBOARD_FORMAT;
  version: typeof CANVAS_CLIPBOARD_VERSION;
  elements: CanvasElement[];
  assets: CanvasAssetRecord[];
}

export function serializeClipboard(elements: CanvasElement[], assets: Iterable<CanvasAssetRecord> = []): string {
  const assetIds = new Set<string>();
  for (const el of elements) if (el.type === 'image') assetIds.add(el.assetId);
  const payload: CanvasClipboardPayload = {
    format: CANVAS_CLIPBOARD_FORMAT,
    version: CANVAS_CLIPBOARD_VERSION,
    elements,
    assets: [...assets].filter((a) => isCanvasAssetRecord(a) && assetIds.has(a.id))
  };
  return JSON.stringify(payload);
}

export function parseClipboard(text: string): { elements: CanvasElement[]; assets: CanvasAssetRecord[] } | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.format !== CANVAS_CLIPBOARD_FORMAT || obj.version !== CANVAS_CLIPBOARD_VERSION) return null;
  if (!Array.isArray(obj.elements) || !obj.elements.every(isCanvasElement)) return null;
  const assets = obj.assets ?? [];
  if (!Array.isArray(assets) || !assets.every(isCanvasAssetRecord)) return null;
  return { elements: obj.elements as CanvasElement[], assets: assets as CanvasAssetRecord[] };
}

/* ---------------------------------------------------------------- download */

export function downloadBlob(blob: Blob, filename: string): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return false;
  }
  try {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* ignore */
      }
    }, 1000);
    return true;
  } catch {
    return false;
  }
}

export function downloadTextFile(text: string, filename: string, mime = 'application/json'): boolean {
  return downloadBlob(new Blob([text], { type: mime }), filename);
}

export function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    try {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(reader.error ?? new Error('read_failed'));
      reader.readAsText(file);
    } catch (e) {
      reject(e);
    }
  });
}

export function hasCanvasFileExtension(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith('.json') || lower.endsWith(CANVAS_FILE_EXTENSION);
}
