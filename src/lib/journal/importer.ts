/**
 * Journal import helpers: decode dropped/picked text files and walk dropped folders.
 */
import type { JournalImportMetadata } from '../../types';
import { JOURNAL_CONTENT_LIMITS } from './model';

export type JournalImportKind = 'markdown' | 'text';

export interface JournalImportCandidate {
  file: File;
  /** Relative path inside a chosen/dropped folder; `file.name` for a flat pick. */
  path: string;
}

export interface DecodedJournalFile {
  content: string;
  metadata: JournalImportMetadata;
  lineEnding: 'lf' | 'crlf' | 'mixed';
  hadBom: boolean;
}

export function classifyImportFile(name: string): JournalImportKind | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'markdown';
  if (lower.endsWith('.txt')) return 'text';
  return null;
}

export function baseNameOf(path: string): string {
  const clean = path.replace(/\\/g, '/');
  const part = clean.split('/').filter(Boolean).pop() || clean;
  return part;
}

/** Directory segments of a relative path, excluding the file name. */
export function foldersOfPath(path: string): string[] {
  const clean = path.replace(/\\/g, '/');
  const parts = clean.split('/').filter(Boolean);
  parts.pop();
  return parts.map((part) => sanitizeVaultSegment(part)).filter(Boolean);
}

/** Defend against path traversal / reserved characters in folder names from dropped paths. */
export function sanitizeVaultSegment(segment: string): string {
  const cleaned = segment
    .replace(/[\u0000-\u001f<>:"|?*\\/]/g, ' ')
    .split(/\s+/)
    .map((part) => part.replace(/\.{2,}/g, '.').replace(/^\.+|\.+$/g, ''))
    .filter((part) => part && part !== '.')
    .join(' ')
    .slice(0, 80)
    .trim();
  return cleaned;
}

export function detectLineEnding(text: string): 'lf' | 'crlf' | 'mixed' {
  const crlf = (text.match(/\r\n/g) || []).length;
  const lf = (text.match(/(?<!\r)\n/g) || []).length;
  if (crlf > 0 && lf > 0) return 'mixed';
  if (crlf > 0) return 'crlf';
  return 'lf';
}

export function decodeJournalText(buffer: ArrayBuffer, originalName: string, mime?: string): DecodedJournalFile | { error: 'too_large' | 'empty' | 'unreadable' } {
  if (buffer.byteLength > JOURNAL_CONTENT_LIMITS.maxDocumentBytes) return { error: 'too_large' };
  if (buffer.byteLength === 0) return { error: 'empty' };
  let decoded: string;
  try {
    // `ignoreBOM: true` keeps the mark in the string so we can record `hadBom`
    // (the default decoder silently strips it) before removing it ourselves.
    decoded = new TextDecoder('utf-8', { fatal: false, ignoreBOM: true }).decode(buffer);
  } catch {
    return { error: 'unreadable' };
  }
  const hadBom = decoded.charCodeAt(0) === 0xfeff;
  if (hadBom) decoded = decoded.slice(1);
  if (decoded.includes('\u0000')) return { error: 'unreadable' };
  if (decoded.trim().length === 0) return { error: 'empty' };
  const lineEnding = detectLineEnding(decoded);
  // Normalise to LF for editing; the original ending is recorded in metadata.
  const content = decoded.replace(/\r\n?/g, '\n');
  const kind = classifyImportFile(originalName);
  return {
    content,
    lineEnding,
    hadBom,
    metadata: {
      originalName,
      importedAt: new Date().toISOString(),
      mime: mime || (kind === 'markdown' ? 'text/markdown' : 'text/plain'),
      sizeBytes: buffer.byteLength,
      hadBom,
      lineEnding
    }
  };
}

export async function readImportCandidate(candidate: JournalImportCandidate): Promise<{ kind: JournalImportKind; decoded: DecodedJournalFile } | { error: 'unsupported' | 'too_large' | 'empty' | 'unreadable' }> {
  const kind = classifyImportFile(candidate.file.name || candidate.path);
  if (!kind) return { error: 'unsupported' };
  if (candidate.file.size > JOURNAL_CONTENT_LIMITS.maxDocumentBytes) return { error: 'too_large' };
  let buffer: ArrayBuffer;
  try {
    buffer = await candidate.file.arrayBuffer();
  } catch {
    return { error: 'unreadable' };
  }
  const decoded = decodeJournalText(buffer, baseNameOf(candidate.path || candidate.file.name), candidate.file.type);
  if ('error' in decoded) return decoded;
  return { kind, decoded };
}

/**
 * Collect dropped files/folders, preserving relative paths when the browser exposes
 * directory entries (Chromium). Falls back to flat `dataTransfer.files` otherwise.
 */
export async function collectDroppedEntries(dataTransfer: DataTransfer): Promise<JournalImportCandidate[]> {
  const out: JournalImportCandidate[] = [];
  const items = dataTransfer.items ? Array.from(dataTransfer.items) : [];
  const entries: FileSystemEntry[] = [];
  for (const item of items) {
    if (item.kind !== 'file') continue;
    const anyItem = item as DataTransferItem & {
      webkitGetAsEntry?: () => FileSystemEntry | null;
    };
    const entry = typeof anyItem.webkitGetAsEntry === 'function' ? anyItem.webkitGetAsEntry() : null;
    if (entry) entries.push(entry);
  }
  if (entries.length > 0) {
    const walk = async (entry: FileSystemEntry, parentPath: string): Promise<void> => {
      if (out.length >= JOURNAL_CONTENT_LIMITS.maxDocumentsPerImport) return;
      if (entry.isFile) {
        const fileEntry = entry as FileSystemFileEntry;
        const file = await new Promise<File | null>((resolve) => {
          fileEntry.file((f) => resolve(f), () => resolve(null));
        });
        if (file) out.push({ file, path: parentPath ? `${parentPath}/${entry.name}` : entry.name });
        return;
      }
      if (entry.isDirectory) {
        const reader = (entry as FileSystemDirectoryEntry).createReader();
        const dirPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
        // readEntries yields batches (often 100); keep reading until empty.
        for (let guard = 0; guard < 100; guard += 1) {
          const batch = await new Promise<FileSystemEntry[]>((resolve) => {
            reader.readEntries((list) => resolve(list), () => resolve([]));
          });
          if (batch.length === 0) break;
          for (const child of batch) {
            if (out.length >= JOURNAL_CONTENT_LIMITS.maxDocumentsPerImport) break;
            await walk(child, dirPath);
          }
          if (out.length >= JOURNAL_CONTENT_LIMITS.maxDocumentsPerImport) break;
        }
      }
    };
    for (const entry of entries) await walk(entry, '');
    if (out.length > 0) return out;
  }
  return Array.from(dataTransfer.files || []).map((file) => ({ file, path: file.name }));
}

/** True when a drag carries operating-system files (not internal drags/text). */
export function isFileDrag(dataTransfer: DataTransfer | null): boolean {
  if (!dataTransfer) return false;
  if (dataTransfer.types && Array.from(dataTransfer.types).includes('Files')) return true;
  return Array.from(dataTransfer.types || []).includes('application/x-moz-file');
}

export const INTERNAL_DOC_DRAG_MIME = 'application/x-nuqta-journal-doc';
