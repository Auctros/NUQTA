/**
 * Optional external filesystem access (File System Access API).
 *
 * Everything here is feature-detected and only runs after an explicit user gesture
 * (picking a folder / file). Imported internal documents are NEVER synced to disk:
 * an external document keeps `externalFileMetadata` and only writes back when the user
 * chooses "Save to file". Handles are held in memory for this session; after a reload
 * the text snapshot stays readable and the user can reconnect the folder.
 */
import type { JournalExternalFileMetadata } from '../../types';
import { JOURNAL_CONTENT_LIMITS, hashContent } from './model';
import { classifyImportFile, decodeJournalText, sanitizeVaultSegment } from './importer';

interface FsPermissionDescriptor {
  mode?: 'read' | 'readwrite';
}

export interface FsFileHandle {
  kind: 'file';
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
  queryPermission?(descriptor?: FsPermissionDescriptor): Promise<PermissionState>;
  requestPermission?(descriptor?: FsPermissionDescriptor): Promise<PermissionState>;
}

export interface FsDirectoryHandle {
  kind: 'directory';
  name: string;
  values(): AsyncIterableIterator<FsFileHandle | FsDirectoryHandle>;
  queryPermission?(descriptor?: FsPermissionDescriptor): Promise<PermissionState>;
  requestPermission?(descriptor?: FsPermissionDescriptor): Promise<PermissionState>;
  getFileHandle?(name: string, options?: { create?: boolean }): Promise<FsFileHandle>;
}

export interface FsPickerWindow {
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<FsDirectoryHandle>;
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<FsFileHandle[]>;
}

function pickerWindow(): FsPickerWindow | null {
  if (typeof window === 'undefined') return null;
  return window as unknown as FsPickerWindow;
}

export function isExternalFsSupported(): boolean {
  const w = pickerWindow();
  return Boolean(w && typeof w.showDirectoryPicker === 'function');
}

export function isExternalFilePickerSupported(): boolean {
  const w = pickerWindow();
  return Boolean(w && typeof w.showOpenFilePicker === 'function');
}

export function externalFsUnsupportedReason(isAr: boolean): string {
  return isAr
    ? 'متصفحك لا يدعم فتح المجلدات الخارجية مباشرة. يمكنك استيراد الملفات إلى NUQTA وتصديرها كملفات Markdown.'
    : 'This browser cannot link a local folder directly. You can import files into NUQTA and export them as Markdown instead.';
}

export async function pickVaultDirectory(): Promise<FsDirectoryHandle | null> {
  const w = pickerWindow();
  if (!w?.showDirectoryPicker) return null;
  try {
    return await w.showDirectoryPicker({ mode: 'readwrite' });
  } catch (error) {
    if ((error as { name?: string })?.name === 'AbortError') return null;
    throw error;
  }
}

export async function pickExternalMarkdownFiles(): Promise<FsFileHandle[]> {
  const w = pickerWindow();
  if (!w?.showOpenFilePicker) return [];
  try {
    return await w.showOpenFilePicker({
      multiple: true,
      types: [
        {
          description: 'Markdown / Text',
          accept: { 'text/markdown': ['.md', '.markdown'], 'text/plain': ['.txt'] }
        }
      ]
    });
  } catch (error) {
    if ((error as { name?: string })?.name === 'AbortError') return [];
    throw error;
  }
}

export type ExternalPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export async function queryHandlePermission(handle: FsFileHandle | FsDirectoryHandle): Promise<ExternalPermissionState> {
  if (!handle.queryPermission) return 'granted';
  try {
    return await handle.queryPermission({ mode: 'readwrite' });
  } catch {
    return 'denied';
  }
}

export async function requestHandlePermission(handle: FsFileHandle | FsDirectoryHandle): Promise<ExternalPermissionState> {
  if (!handle.requestPermission) return 'granted';
  try {
    return await handle.requestPermission({ mode: 'readwrite' });
  } catch {
    return 'denied';
  }
}

export interface VaultFileEntry {
  handle: FsFileHandle;
  relativePath: string;
  name: string;
}

const MAX_VAULT_DEPTH = 8;
const MAX_VAULT_FILES = 400;

/** Walk a chosen directory, collecting only Markdown/text files with safe relative paths. */
export async function listVaultMarkdownFiles(root: FsDirectoryHandle): Promise<VaultFileEntry[]> {
  const results: VaultFileEntry[] = [];
  const visit = async (dir: FsDirectoryHandle, prefix: string, depth: number): Promise<void> => {
    if (depth > MAX_VAULT_DEPTH || results.length >= MAX_VAULT_FILES) return;
    for await (const entry of dir.values()) {
      if (results.length >= MAX_VAULT_FILES) return;
      // Skip hidden/system folders (`.obsidian`, `.git`, …) without touching them.
      if (entry.name.startsWith('.')) continue;
      const safeName = sanitizeVaultSegment(entry.name);
      if (!safeName) continue;
      const relativePath = prefix ? `${prefix}/${safeName}` : safeName;
      if (entry.kind === 'directory') {
        await visit(entry as FsDirectoryHandle, relativePath, depth + 1);
      } else if (classifyImportFile(entry.name)) {
        results.push({ handle: entry as FsFileHandle, relativePath, name: entry.name });
      }
    }
  };
  await visit(root, '', 0);
  return results;
}

export interface ExternalReadResult {
  content: string;
  metadata: JournalExternalFileMetadata;
  lastModified: string;
  hash: string;
  sizeBytes: number;
}

export async function readExternalFile(
  handle: FsFileHandle,
  vaultName: string,
  relativePath: string
): Promise<ExternalReadResult | { error: 'too_large' | 'empty' | 'unreadable' }> {
  let file: File;
  try {
    file = await handle.getFile();
  } catch {
    return { error: 'unreadable' };
  }
  if (file.size > JOURNAL_CONTENT_LIMITS.maxDocumentBytes) return { error: 'too_large' };
  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    return { error: 'unreadable' };
  }
  const decoded = decodeJournalText(buffer, file.name, file.type);
  if ('error' in decoded) return decoded;
  const lastModified = new Date(file.lastModified || Date.now()).toISOString();
  return {
    content: decoded.content,
    metadata: {
      vaultName,
      relativePath,
      lastSyncedHash: hashContent(decoded.content),
      lastKnownModified: lastModified,
      lastSyncedAt: new Date().toISOString()
    },
    lastModified,
    hash: hashContent(decoded.content),
    sizeBytes: file.size
  };
}

export type ExternalWriteResult =
  | { ok: true; metadata: JournalExternalFileMetadata }
  | { ok: false; error: 'permission' | 'conflict' | 'write_failed' | 'not_linked' };

/** Write back explicitly; refuses when the file changed on disk since it was read. */
export async function writeExternalFile(
  handle: FsFileHandle,
  source: { vaultName: string; relativePath: string; lastSyncedHash?: string; lastKnownModified?: string },
  content: string,
  allowOverwrite = false
): Promise<ExternalWriteResult> {
  let permission = await queryHandlePermission(handle);
  if (permission === 'prompt') permission = await requestHandlePermission(handle);
  if (permission !== 'granted') return { ok: false, error: 'permission' };
  try {
    const current = await handle.getFile();
    const currentModified = new Date(current.lastModified || Date.now()).toISOString();
    if (source.lastKnownModified && currentModified !== source.lastKnownModified) {
      const text = await current.text();
      const currentHash = hashContent(text.replace(/\r\n?/g, '\n'));
      if (currentHash !== source.lastSyncedHash && !allowOverwrite) {
        return { ok: false, error: 'conflict' };
      }
    }
    const writable = await handle.createWritable();
    await writable.write(content);
    await writable.close();
    const after = await handle.getFile();
    return {
      ok: true,
      metadata: {
        vaultName: source.vaultName,
        relativePath: source.relativePath,
        lastSyncedHash: hashContent(content),
        lastKnownModified: new Date(after.lastModified || Date.now()).toISOString(),
        lastSyncedAt: new Date().toISOString()
      }
    };
  } catch {
    return { ok: false, error: 'write_failed' };
  }
}

/* ---------------------------------------------------------- session handle map */

const handleRegistry = new Map<string, { handle: FsFileHandle; vaultName: string; relativePath: string }>();

export function registerExternalHandle(docId: string, handle: FsFileHandle, vaultName: string, relativePath: string): void {
  handleRegistry.set(docId, { handle, vaultName, relativePath });
}

export function getExternalHandle(docId: string): FsFileHandle | null {
  return handleRegistry.get(docId)?.handle ?? null;
}

export function forgetExternalHandle(docId: string): void {
  handleRegistry.delete(docId);
}

export async function checkExternalFileChanged(
  docId: string,
  lastSyncedHash?: string
): Promise<'unchanged' | 'changed' | 'missing' | 'permission'> {
  const entry = handleRegistry.get(docId);
  if (!entry) return 'missing';
  const permission = await queryHandlePermission(entry.handle);
  if (permission !== 'granted') return 'permission';
  try {
    const file = await entry.handle.getFile();
    const text = (await file.text()).replace(/\r\n?/g, '\n');
    if (!lastSyncedHash) return 'changed';
    return hashContent(text) === lastSyncedHash ? 'unchanged' : 'changed';
  } catch {
    return 'missing';
  }
}

export function resetExternalHandleRegistryForTests(): void {
  handleRegistry.clear();
}
