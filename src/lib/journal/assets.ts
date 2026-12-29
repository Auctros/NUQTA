/**
 * Journal attachment store.
 *
 * Binary data never enters the Markdown source or localStorage documents: a document
 * references `nuqta-asset://<id>` and the record (data URL + metadata) lives in
 * IndexedDB. Backup/restore handles these records explicitly.
 */
import { useSyncExternalStore } from 'react';
import type { JournalAssetRecord } from '../../types';
import { NuqtaIndexedDB, STORES } from '../indexedDB';
import { JOURNAL_CONTENT_LIMITS, journalId, nowIso } from './model';

export const JOURNAL_IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export const JOURNAL_FILE_MIMES = ['application/pdf', 'text/plain', 'text/markdown'] as const;

export function isJournalImageMime(mime: string): boolean {
  return (JOURNAL_IMAGE_MIMES as readonly string[]).includes(mime);
}

export function isJournalAttachmentMime(mime: string): boolean {
  return isJournalImageMime(mime) || (JOURNAL_FILE_MIMES as readonly string[]).includes(mime);
}

const DATA_URL_RE = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,[A-Za-z0-9+/=\s]+$/i;
const MAX_DATA_URL_LENGTH = Math.ceil((JOURNAL_CONTENT_LIMITS.maxAssetBytes * 4) / 3) + 1024;

export function isJournalAssetRecord(value: unknown): value is JournalAssetRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== 'string' || !/^[A-Za-z0-9_-]{4,128}$/.test(v.id)) return false;
  if (typeof v.name !== 'string' || v.name.length === 0 || v.name.length > 240) return false;
  if (typeof v.mime !== 'string' || !isJournalAttachmentMime(v.mime)) return false;
  if (typeof v.size !== 'number' || !Number.isFinite(v.size) || v.size < 0 || v.size > JOURNAL_CONTENT_LIMITS.maxAssetBytes) return false;
  if (typeof v.dataUrl !== 'string' || v.dataUrl.length > MAX_DATA_URL_LENGTH) return false;
  const match = DATA_URL_RE.exec(v.dataUrl);
  if (!match || match[1].toLowerCase() !== v.mime) return false;
  if (typeof v.createdAt !== 'string' || v.createdAt.length === 0) return false;
  if (v.kind !== undefined && v.kind !== 'image' && v.kind !== 'file') return false;
  return true;
}

export function readBlobAsDataUrl(blob: Blob): Promise<string | null> {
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

export interface JournalAssetReadResult {
  asset?: JournalAssetRecord;
  error?: 'too_large' | 'unsupported_type' | 'unreadable';
}

export async function createJournalAssetFromFile(file: File): Promise<JournalAssetReadResult> {
  const mime = String(file.type || '').toLowerCase();
  if (!isJournalAttachmentMime(mime)) return { error: 'unsupported_type' };
  if (file.size > JOURNAL_CONTENT_LIMITS.maxAssetBytes) return { error: 'too_large' };
  const dataUrl = await readBlobAsDataUrl(file);
  if (!dataUrl || dataUrl.length > MAX_DATA_URL_LENGTH) return { error: 'unreadable' };
  const record: JournalAssetRecord = {
    id: journalId('asset'),
    name: (file.name || (isJournalImageMime(mime) ? 'image' : 'attachment')).slice(0, 200),
    mime,
    size: file.size,
    dataUrl,
    createdAt: nowIso(),
    kind: isJournalImageMime(mime) ? 'image' : 'file'
  };
  if (!isJournalAssetRecord(record)) return { error: 'unreadable' };
  return { asset: record };
}

/** Stable Markdown reference for an attachment. */
export function journalAssetSrc(id: string): string {
  return `nuqta-asset://${id}`;
}

/** Extract the attachment id from a Markdown image/link target. */
export function journalAssetIdFromSrc(src?: string | null): string | null {
  if (typeof src !== 'string') return null;
  const match = /^nuqta-asset:\/\/([A-Za-z0-9_-]{4,128})$/.exec(src.trim());
  return match ? match[1] : null;
}

/**
 * Resolve an image target for display. Only local attachments are painted:
 * remote and inline data images stay inert, matching the Markdown preview's
 * privacy rule. The stable source is retained in the document either way.
 */
export function resolveJournalImageSrc(src?: string | null): string | null {
  const id = journalAssetIdFromSrc(src);
  if (id) return getJournalAsset(id)?.dataUrl ?? null;
  return null;
}

/* -------------------------------------------------- cache + IndexedDB mirror */

const assetCache = new Map<string, JournalAssetRecord>();
const listeners = new Set<() => void>();
let version = 0;
let hydratePromise: Promise<void> | null = null;

function emit(): void {
  version += 1;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useJournalAssetsVersion(): number {
  return useSyncExternalStore(subscribe, () => version, () => version);
}

/** Subscribe to attachment cache changes (used by the editor image node view). */
export function subscribeJournalAssets(listener: () => void): () => void {
  return subscribe(listener);
}

export function getJournalAsset(id: string): JournalAssetRecord | undefined {
  return assetCache.get(id);
}

export function listCachedJournalAssets(): JournalAssetRecord[] {
  return [...assetCache.values()];
}

export function registerJournalAssets(records: Iterable<JournalAssetRecord>, notify = true): void {
  let changed = false;
  for (const record of records) {
    if (!isJournalAssetRecord(record)) continue;
    const existing = assetCache.get(record.id);
    if (!existing || existing.dataUrl !== record.dataUrl) {
      assetCache.set(record.id, record);
      changed = true;
    }
  }
  if (changed && notify) emit();
}

export function hydrateJournalAssets(force = false): Promise<void> {
  if (hydratePromise && !force) return hydratePromise;
  hydratePromise = (async () => {
    try {
      const rows = await NuqtaIndexedDB.getAll<JournalAssetRecord>(STORES.JOURNAL_ASSETS);
      registerJournalAssets(rows);
    } catch {
      /* IndexedDB unavailable: documents render missing-attachment placeholders */
    }
  })();
  return hydratePromise;
}

export async function saveJournalAsset(record: JournalAssetRecord): Promise<boolean> {
  if (!isJournalAssetRecord(record)) return false;
  assetCache.set(record.id, record);
  emit();
  try {
    await NuqtaIndexedDB.put(STORES.JOURNAL_ASSETS, record);
    return true;
  } catch {
    return false;
  }
}

export async function replaceJournalAssets(records: JournalAssetRecord[]): Promise<boolean> {
  assetCache.clear();
  for (const record of records) if (isJournalAssetRecord(record)) assetCache.set(record.id, record);
  emit();
  try {
    return await NuqtaIndexedDB.replaceAll(STORES.JOURNAL_ASSETS, records.filter(isJournalAssetRecord));
  } catch {
    return false;
  }
}

export async function removeJournalAsset(id: string): Promise<void> {
  if (assetCache.delete(id)) emit();
  try {
    await NuqtaIndexedDB.deleteById(STORES.JOURNAL_ASSETS, id);
  } catch {
    /* ignore */
  }
}

/** Test helper. */
export function resetJournalAssetCacheForTests(): void {
  assetCache.clear();
  hydratePromise = null;
  listeners.clear();
  version = 0;
}
