/**
 * NUQTA Canvas — image asset store.
 *
 * Binary image data never lives inside scene records: an `image` element only
 * stores an `assetId`, and the asset record (a data URL plus dimensions) lives
 * in IndexedDB. This keeps localStorage scenes small and makes backup/export
 * explicit.
 */
import { useSyncExternalStore } from 'react';
import { NuqtaIndexedDB, STORES } from '../indexedDB';
import { createCanvasId, isFiniteNumber, nowIso } from './model';

export const CANVAS_ASSET_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/svg+xml'
] as const;

export const MAX_CANVAS_ASSET_BYTES = 8 * 1024 * 1024;
const MAX_ASSET_DATA_URL_LENGTH = 12 * 1024 * 1024;

export interface CanvasAssetRecord {
  id: string;
  name: string;
  mime: string;
  size: number;
  width: number;
  height: number;
  dataUrl: string;
  createdAt: string;
}

const DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/i;

export function isCanvasAssetRecord(value: unknown): value is CanvasAssetRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== 'string' || v.id.trim().length === 0) return false;
  if (typeof v.name !== 'string') return false;
  if (typeof v.mime !== 'string' || !(CANVAS_ASSET_MIME_TYPES as readonly string[]).includes(v.mime)) return false;
  if (!isFiniteNumber(v.size) || v.size < 0 || v.size > MAX_CANVAS_ASSET_BYTES) return false;
  if (!isFiniteNumber(v.width) || v.width <= 0 || v.width > 20000) return false;
  if (!isFiniteNumber(v.height) || v.height <= 0 || v.height > 20000) return false;
  if (typeof v.dataUrl !== 'string' || v.dataUrl.length > MAX_ASSET_DATA_URL_LENGTH) return false;
  if (!DATA_URL_RE.test(v.dataUrl)) return false;
  if (typeof v.createdAt !== 'string' || v.createdAt.length === 0) return false;
  return true;
}

export function isCanvasMimeType(mime: string): boolean {
  return (CANVAS_ASSET_MIME_TYPES as readonly string[]).includes(mime);
}

function readBlobAsDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Get natural dimensions. Resolves `null` when the image cannot be decoded
 * (e.g. a renamed non-image file). SVG without intrinsic dimensions falls back
 * to 320×240 — it still scales to the element box.
 */
export function measureImageDataUrl(dataUrl: string, mime: string): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(mime === 'image/svg+xml' ? { width: 320, height: 240 } : null);
      return;
    }
    const img = new Image();
    let settled = false;
    const finish = (value: { width: number; height: number } | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (width > 0 && height > 0) finish({ width: Math.min(20000, width), height: Math.min(20000, height) });
      else if (mime === 'image/svg+xml') finish({ width: 320, height: 240 });
      else finish(null);
    };
    img.onerror = () => {
      if (mime === 'image/svg+xml') finish({ width: 320, height: 240 });
      else finish(null);
    };
    // jsdom never loads images; image decode is a real-browser requirement.
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) {
      finish(mime === 'image/svg+xml' ? { width: 320, height: 240 } : null);
      return;
    }
    img.src = dataUrl;
  });
}

export interface AssetReadError {
  code: 'too_large' | 'unsupported_type' | 'unreadable' | 'invalid_image';
}

/** Read a picked/dropped image file into a persistable asset record. */
export async function createCanvasAssetFromFile(
  file: File
): Promise<{ asset: CanvasAssetRecord } | { error: AssetReadError['code'] }> {
  if (!isCanvasMimeType(file.type)) return { error: 'unsupported_type' };
  if (file.size > MAX_CANVAS_ASSET_BYTES) return { error: 'too_large' };
  const dataUrl = await readBlobAsDataUrl(file);
  if (!dataUrl || !DATA_URL_RE.test(dataUrl) || dataUrl.length > MAX_ASSET_DATA_URL_LENGTH) {
    return { error: 'unreadable' };
  }
  const mime = String(file.type).toLowerCase();
  const dimensions = await measureImageDataUrl(dataUrl, mime);
  if (!dimensions) return { error: 'invalid_image' };
  return {
    asset: {
      id: createCanvasId('asset'),
      name: file.name || 'image',
      mime,
      size: file.size,
      width: dimensions.width,
      height: dimensions.height,
      dataUrl,
      createdAt: nowIso()
    }
  };
}

/* ----------------------------------------------------------------------------
   In-memory cache + IndexedDB persistence (shared across the Canvas view)
   ---------------------------------------------------------------------------- */

const assetCache = new Map<string, CanvasAssetRecord>();
const assetListeners = new Set<() => void>();
let assetVersion = 0;
let hydratePromise: Promise<void> | null = null;

function emitAssets(): void {
  assetVersion += 1;
  for (const listener of assetListeners) listener();
}

export function subscribeCanvasAssets(listener: () => void): () => void {
  assetListeners.add(listener);
  return () => assetListeners.delete(listener);
}

export function getCanvasAssetVersion(): number {
  return assetVersion;
}

/** React hook: re-render when assets are hydrated or added. */
export function useCanvasAssetVersion(): number {
  return useSyncExternalStore(subscribeCanvasAssets, getCanvasAssetVersion, getCanvasAssetVersion);
}

export function getCanvasAsset(id: string): CanvasAssetRecord | undefined {
  return assetCache.get(id);
}

export function getCanvasAssetDataUrl(id: string): string | null {
  return assetCache.get(id)?.dataUrl ?? null;
}

export function listCachedCanvasAssets(): CanvasAssetRecord[] {
  return [...assetCache.values()];
}

/** Register assets without writing to IndexedDB (used when hydrating/tests). */
export function registerCanvasAssets(records: Iterable<CanvasAssetRecord>, emit = true): void {
  let changed = false;
  for (const record of records) {
    if (!isCanvasAssetRecord(record)) continue;
    const existing = assetCache.get(record.id);
    if (!existing || existing.dataUrl !== record.dataUrl) {
      assetCache.set(record.id, record);
      changed = true;
    }
  }
  if (changed && emit) emitAssets();
}

/** Load every persisted asset into memory once (idempotent, retryable on failure). */
export function hydrateCanvasAssets(force = false): Promise<void> {
  if (hydratePromise && !force) return hydratePromise;
  hydratePromise = (async () => {
    try {
      const rows = await NuqtaIndexedDB.getAll<CanvasAssetRecord>(STORES.CANVAS_ASSETS);
      // Notify subscribers: a Canvas that painted before hydration finished is showing
      // placeholders and must re-render with the real images.
      registerCanvasAssets(rows);
    } catch {
      /* IndexedDB unavailable: an empty cache renders placeholders */
    }
  })();
  return hydratePromise;
}

/** Persist one asset to IndexedDB and the in-memory cache. */
export async function saveCanvasAsset(record: CanvasAssetRecord): Promise<boolean> {
  if (!isCanvasAssetRecord(record)) return false;
  assetCache.set(record.id, record);
  emitAssets();
  try {
    await NuqtaIndexedDB.put(STORES.CANVAS_ASSETS, record);
    return true;
  } catch {
    return false;
  }
}

export async function saveCanvasAssets(records: Iterable<CanvasAssetRecord>): Promise<boolean> {
  const valid: CanvasAssetRecord[] = [];
  for (const record of records) {
    if (!isCanvasAssetRecord(record)) continue;
    assetCache.set(record.id, record);
    valid.push(record);
  }
  if (valid.length === 0) return true;
  emitAssets();
  try {
    await NuqtaIndexedDB.bulkPut(STORES.CANVAS_ASSETS, valid);
    return true;
  } catch {
    return false;
  }
}

export async function replaceCanvasAssets(records: CanvasAssetRecord[]): Promise<boolean> {
  assetCache.clear();
  for (const record of records) if (isCanvasAssetRecord(record)) assetCache.set(record.id, record);
  emitAssets();
  try {
    return await NuqtaIndexedDB.replaceAll(STORES.CANVAS_ASSETS, records.filter(isCanvasAssetRecord));
  } catch {
    return false;
  }
}

export async function removeCanvasAsset(id: string): Promise<void> {
  if (assetCache.delete(id)) emitAssets();
  try {
    await NuqtaIndexedDB.deleteById(STORES.CANVAS_ASSETS, id);
  } catch {
    /* ignore */
  }
}

/** Test helper. */
export function resetCanvasAssetCacheForTests(): void {
  assetCache.clear();
  hydratePromise = null;
  assetListeners.clear();
  assetVersion = 0;
}
