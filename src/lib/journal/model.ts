/**
 * Journal document model helpers: pure functions shared by the store, views and tests.
 */
import type {
  JournalDocument,
  JournalDocumentSource,
  JournalDocumentType,
  JournalFolder,
  JournalImportMetadata
} from '../../types';
import {
  excerptAround,
  extractInlineTags,
  extractWikiLinks,
  normalizeAliases,
  normalizeFrontmatterTags,
  parseFrontmatter,
  rewriteWikiLinks,
  WikiLinkMatch
} from './markdown';
import { localDateKey } from '../dateKey';

export const JOURNAL_CONTENT_LIMITS = {
  /** Large enough for long-form notes; prevents a huge drop from freezing the tab. */
  maxDocumentBytes: 2 * 1024 * 1024,
  maxDocumentsPerImport: 500,
  maxAssetBytes: 12 * 1024 * 1024,
  warnBytes: 512 * 1024
} as const;

export function journalId(prefix: 'doc' | 'folder' | 'asset'): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function normalizeDocName(value: string): string {
  return value
    .normalize('NFKC')
    .trim()
    .replace(/\.(md|markdown|txt)$/i, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function asDateString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (value instanceof Date && !Number.isNaN(value.getTime())) return localDateKey(value);
  return undefined;
}

export interface DerivedJournalMeta {
  title: string | null;
  aliases: string[];
  tags: string[];
  frontmatter: Record<string, unknown>;
  frontmatterError: string | null;
  created?: string;
  updated?: string;
  status?: string;
  category?: string;
}

export function deriveJournalMeta(content: string, fallbackTitle: string): DerivedJournalMeta {
  const split = parseFrontmatter(content);
  const fm = split.data;
  const fmTitle = typeof fm.title === 'string' && fm.title.trim() ? fm.title.trim() : null;
  const bodyTags = extractInlineTags(split.body);
  const tags: string[] = [];
  for (const tag of [...normalizeFrontmatterTags(fm.tags), ...bodyTags]) {
    if (!tags.includes(tag)) tags.push(tag);
  }
  return {
    title: fmTitle || null,
    aliases: normalizeAliases(fm.aliases),
    tags,
    frontmatter: fm,
    frontmatterError: split.error,
    created: asDateString(fm.created),
    updated: asDateString(fm.updated),
    status: typeof fm.status === 'string' && fm.status.trim() ? fm.status.trim() : undefined,
    category: typeof fm.category === 'string' && fm.category.trim() ? fm.category.trim() : undefined
  };
}

/** Re-derive searchable metadata after the Markdown source changes. */
/**
 * A monotonically increasing ISO timestamp for a document update. Two writes can
 * land inside the same millisecond; returning the same string would make a stale
 * autosave look current and silently overwrite the newer text.
 */
export function nextDocumentTimestamp(previous?: string, nowMs = Date.now()): string {
  const previousMs = previous ? Date.parse(previous) : Number.NaN;
  const ms = Number.isFinite(previousMs) && previousMs >= nowMs ? previousMs + 1 : nowMs;
  return new Date(ms).toISOString();
}

export function refreshDocumentMeta(
  doc: JournalDocument,
  content: string,
  updatedAt: string
): JournalDocument {
  const derived = deriveJournalMeta(content, doc.title);
  return {
    ...doc,
    content,
    // A frontmatter title is the document's canonical name; without one the explorer
    // title (filename / user-set title) stays authoritative.
    title: derived.title ?? doc.title,
    aliases: derived.aliases,
    tags: derived.tags,
    frontmatter: derived.frontmatter,
    updatedAt
  };
}

export function createJournalDocument(input: {
  title: string;
  content?: string;
  contentType?: JournalDocumentType;
  sourceFormat?: JournalDocumentSource;
  folderId?: string | null;
  sortOrder?: number;
  createdAt?: string;
  updatedAt?: string;
  dailyDate?: string;
  importMetadata?: JournalImportMetadata;
  legacySourceId?: string;
  id?: string;
}): JournalDocument {
  const createdAt = input.createdAt ?? nowIso();
  const updatedAt = input.updatedAt ?? createdAt;
  const content = input.content ?? '';
  const contentType = input.contentType ?? 'markdown';
  const derived = deriveJournalMeta(content, input.title);
  return {
    id: input.id ?? journalId('doc'),
    title: derived.title ?? (input.title.trim() || 'Untitled'),
    content,
    contentType,
    sourceFormat: input.sourceFormat ?? (contentType === 'text' ? 'import-text' : 'new'),
    folderId: input.folderId ?? null,
    sortOrder: input.sortOrder ?? 0,
    createdAt,
    updatedAt,
    tags: derived.tags,
    aliases: derived.aliases,
    frontmatter: derived.frontmatter,
    favorite: false,
    pinned: false,
    archivedAt: null,
    deletedAt: null,
    ...(input.dailyDate ? { dailyDate: input.dailyDate } : {}),
    ...(input.importMetadata ? { importMetadata: input.importMetadata } : {}),
    ...(input.legacySourceId ? { legacySourceId: input.legacySourceId } : {})
  };
}

export function plainTextOfDocument(doc: Pick<JournalDocument, 'content' | 'contentType'>): string {
  if (doc.contentType === 'text') return doc.content;
  return parseFrontmatter(doc.content).body;
}

/* ------------------------------------------------------------------ wiki links */

export interface WikiLinkTarget {
  id: string;
  title: string;
  aliases: string[];
  deletedAt: string | null;
}

export type WikiResolution =
  | { status: 'resolved'; id: string; title: string }
  | { status: 'ambiguous'; id: null; title: string }
  | { status: 'missing'; id: null; title: string };

export interface JournalResolver {
  (target: string): WikiResolution;
}

/**
 * Build a deterministic resolver. Resolution order:
 *  1. exact normalized title match (active docs win over trashed),
 *  2. exact normalized alias match,
 *  3. unique case-insensitive filename-ish match (already normalized above).
 * Multiple matches at the decisive tier => `ambiguous` (never silently pick one by order).
 */
export function buildJournalResolver(docs: JournalDocument[]): JournalResolver {
  const active = docs.filter((doc) => !doc.deletedAt);
  const trashed = docs.filter((doc) => doc.deletedAt);
  const pool = [...active, ...trashed];
  const byTitle = new Map<string, JournalDocument[]>();
  const byAlias = new Map<string, JournalDocument[]>();
  for (const doc of pool) {
    const key = normalizeDocName(doc.title);
    if (key) byTitle.set(key, [...(byTitle.get(key) || []), doc]);
    for (const alias of doc.aliases) {
      const aliasKey = normalizeDocName(alias);
      if (aliasKey) byAlias.set(aliasKey, [...(byAlias.get(aliasKey) || []), doc]);
    }
  }
  return (rawTarget: string): WikiResolution => {
    const target = normalizeDocName(rawTarget.replace(/#.*$/, ''));
    if (!target) return { status: 'missing', id: null, title: rawTarget };
    const titleMatches = byTitle.get(target) || [];
    if (titleMatches.length === 1) {
      const doc = titleMatches[0];
      return doc.deletedAt
        ? { status: 'missing', id: null, title: rawTarget }
        : { status: 'resolved', id: doc.id, title: doc.title };
    }
    if (titleMatches.length > 1) {
      const activeMatches = titleMatches.filter((doc) => !doc.deletedAt);
      if (activeMatches.length === 1) return { status: 'resolved', id: activeMatches[0].id, title: activeMatches[0].title };
      if (activeMatches.length > 1) return { status: 'ambiguous', id: null, title: rawTarget };
    }
    const aliasMatches = (byAlias.get(target) || []).filter((doc) => !doc.deletedAt);
    if (aliasMatches.length === 1) return { status: 'resolved', id: aliasMatches[0].id, title: aliasMatches[0].title };
    if (aliasMatches.length > 1) return { status: 'ambiguous', id: null, title: rawTarget };
    return { status: 'missing', id: null, title: rawTarget };
  };
}

export interface BacklinkEntry {
  sourceId: string;
  sourceTitle: string;
  excerpt: string;
  raw: string;
}

export function computeBacklinks(doc: JournalDocument, docs: JournalDocument[], resolver?: JournalResolver): BacklinkEntry[] {
  const resolve = resolver ?? buildJournalResolver(docs);
  const entries: BacklinkEntry[] = [];
  for (const source of docs) {
    if (source.deletedAt || source.id === doc.id) continue;
    const links = extractWikiLinks(parseFrontmatter(source.content).body);
    for (const link of links) {
      const resolved = resolve(link.target);
      if (resolved.status === 'resolved' && resolved.id === doc.id) {
        const body = parseFrontmatter(source.content).body;
        entries.push({
          sourceId: source.id,
          sourceTitle: source.title,
          excerpt: excerptAround(body, link.start, link.display.length || link.raw.length),
          raw: link.raw
        });
      }
    }
  }
  return entries;
}

/** Links from this document, resolved against the current workspace. */
export function outgoingWikiLinks(doc: JournalDocument, resolver: JournalResolver): Array<{ link: WikiLinkMatch; resolved: WikiResolution }> {
  return extractWikiLinks(parseFrontmatter(doc.content).body).map((link) => ({
    link,
    resolved: resolver(link.target)
  }));
}

/**
 * When a document is renamed, rewrite every wiki link in other documents that resolved
 * to it BEFORE the rename so links stay attached after moves/renames.
 */
export function rewriteLinksForRename(
  docs: JournalDocument[],
  renamedId: string,
  oldTitle: string,
  nextTitle: string
): JournalDocument[] {
  if (!nextTitle.trim()) return docs;
  // Rewrite both explicit old-title mentions and alias mentions that resolved to this doc.
  const resolverBefore = buildJournalResolver(docs);
  const doc = docs.find((d) => d.id === renamedId);
  const oldAliases = doc?.aliases ?? [];
  const oldKeys = new Set([normalizeDocName(oldTitle), ...oldAliases.map(normalizeDocName)].filter(Boolean));
  let changedCount = 0;
  const next = docs.map((other) => {
    if (other.id === renamedId || other.deletedAt) return other;
    const { content, changed } = rewriteWikiLinks(
      other.content,
      (link) => {
        const key = normalizeDocName(link.page);
        if (oldKeys.has(key)) {
          const resolved = resolverBefore(link.target);
          // Links that resolved to the renamed doc by its old title/alias move with it.
          return resolved.status === 'resolved' && resolved.id === renamedId;
        }
        return false;
      },
      nextTitle
    );
    if (!changed) return other;
    changedCount += 1;
    return { ...other, content, updatedAt: nowIso() };
  });
  return changedCount > 0 ? next : docs;
}

/* -------------------------------------------------------------------- folders */

export interface JournalFolderNode {
  folder: JournalFolder;
  children: JournalFolderNode[];
}

export function buildFolderTree(folders: JournalFolder[]): JournalFolderNode[] {
  const nodes = new Map<string, JournalFolderNode>();
  for (const folder of folders) nodes.set(folder.id, { folder, children: [] });
  const roots: JournalFolderNode[] = [];
  for (const folder of folders) {
    const node = nodes.get(folder.id)!;
    const parent = folder.parentId ? nodes.get(folder.parentId) : undefined;
    // Guard against cycles: a folder may not be attached under one of its own descendants.
    if (parent && parent !== node && !isDescendant(folders, folder.id, parent.folder.id)) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }
  const sort = (list: JournalFolderNode[]) => {
    list.sort((a, b) => a.folder.sortOrder - b.folder.sortOrder || a.folder.name.localeCompare(b.folder.name));
    list.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}

function isDescendant(folders: JournalFolder[], ancestorId: string, candidateId: string): boolean {
  let current = folders.find((f) => f.id === candidateId);
  const guard = new Set<string>();
  while (current?.parentId) {
    if (guard.has(current.id)) return true;
    guard.add(current.id);
    if (current.parentId === ancestorId) return true;
    current = folders.find((f) => f.id === current!.parentId);
  }
  return false;
}

/** All folder ids in the subtree rooted at folderId (including itself). */
export function folderSubtreeIds(folders: JournalFolder[], folderId: string): Set<string> {
  const ids = new Set<string>([folderId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const folder of folders) {
      if (folder.parentId && ids.has(folder.parentId) && !ids.has(folder.id)) {
        ids.add(folder.id);
        grew = true;
      }
    }
  }
  return ids;
}

export function folderPath(folders: JournalFolder[], folderId: string | null): string {
  if (!folderId) return '';
  const names: string[] = [];
  const guard = new Set<string>();
  let current = folders.find((f) => f.id === folderId);
  while (current && !guard.has(current.id)) {
    guard.add(current.id);
    names.unshift(current.name);
    current = current.parentId ? folders.find((f) => f.id === current!.parentId) : undefined;
  }
  return names.join(' / ');
}

/* --------------------------------------------------------------------- search */

export interface JournalSearchFilters {
  folderId?: string | null;
  /** Include nested folders when filtering by folder. */
  includeSubfolders?: boolean;
  tag?: string | null;
  type?: 'all' | 'markdown' | 'text' | 'daily' | 'external' | 'favorite' | 'trash';
  query?: string;
}

export interface JournalSearchResult {
  doc: JournalDocument;
  /** Highlighted matching fields; empty for a plain browse. */
  matches: Array<{ field: 'title' | 'tag' | 'alias' | 'body' | 'frontmatter'; snippet: string }>;
  score: number;
}

function tokenizeQuery(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

export function searchJournalDocuments(
  docs: JournalDocument[],
  folders: JournalFolder[],
  filters: JournalSearchFilters
): JournalSearchResult[] {
  const tokens = tokenizeQuery(filters.query || '');
  const type = filters.type ?? 'all';
  let allowedFolders: Set<string> | null = null;
  if (filters.folderId) {
    allowedFolders = filters.includeSubfolders === false
      ? new Set([filters.folderId])
      : folderSubtreeIds(folders, filters.folderId);
  }
  const tag = filters.tag ? filters.tag.replace(/^#/, '').toLowerCase() : null;
  const results: JournalSearchResult[] = [];

  for (const doc of docs) {
    if (type === 'trash') {
      if (!doc.deletedAt) continue;
    } else {
      if (doc.deletedAt || doc.archivedAt) continue;
      if (type === 'daily' && !doc.dailyDate) continue;
      if (type === 'markdown' && doc.contentType !== 'markdown') continue;
      if (type === 'text' && doc.contentType !== 'text') continue;
      if (type === 'external' && !doc.externalFileMetadata) continue;
      if (type === 'favorite' && !doc.favorite) continue;
    }
    if (allowedFolders) {
      if (filters.folderId && !allowedFolders.has(doc.folderId || '')) continue;
    }
    if (tag && !doc.tags.includes(tag)) continue;

    const matches: JournalSearchResult['matches'] = [];
    let score = doc.pinned ? 2 : 0;
    const titleLower = doc.title.toLowerCase();
    const body = plainTextOfDocument(doc);
    const bodyLower = body.toLowerCase();
    const aliasesLower = doc.aliases.map((a) => a.toLowerCase());
    const frontmatterText = Object.entries(doc.frontmatter)
      .filter(([key]) => !['title', 'aliases', 'tags'].includes(key))
      .map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value) ?? ''}`)
      .join(' ')
      .toLowerCase();

    // Match every token against at least one searchable field (AND semantics).
    let allTokensMatched = true;
    for (const token of tokens) {
      const inTitle = titleLower.includes(token);
      const inBody = bodyLower.includes(token);
      const inTag = doc.tags.some((t) => `#${t}`.includes(token) || t.includes(token));
      const inAlias = aliasesLower.some((a) => a.includes(token));
      const inFm = frontmatterText.includes(token);
      if (!(inTitle || inBody || inTag || inAlias || inFm)) {
        allTokensMatched = false;
        break;
      }
      score += inTitle ? 10 : 0;
      score += inTag ? 5 : 0;
      score += inAlias ? 4 : 0;
      if (inBody) {
        score += 1;
        if (matches.length < 2 && !matches.some((m) => m.field === 'body')) {
          const idx = bodyLower.indexOf(token);
          matches.push({ field: 'body', snippet: excerptAround(body, idx, token.length, 70) });
        }
      }
      if (inTitle && !matches.some((m) => m.field === 'title')) {
        matches.push({ field: 'title', snippet: doc.title });
      }
      if (inFm && !matches.some((m) => m.field === 'frontmatter')) {
        matches.push({ field: 'frontmatter', snippet: frontmatterText.slice(0, 120) });
      }
    }
    if (!allTokensMatched) continue;
    if (tokens.length === 0 && type === 'favorite') score += 1;
    results.push({ doc, matches, score });
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.doc.updatedAt.localeCompare(a.doc.updatedAt);
  });
  return results;
}

/* ----------------------------------------------------------------- daily notes */

export function dailyNoteTitle(dateKey: string): string {
  return dateKey;
}

export function findDailyNote(docs: JournalDocument[], dateKey: string): JournalDocument | undefined {
  return docs.find((doc) => !doc.deletedAt && doc.dailyDate === dateKey);
}

export function dailyNoteContent(dateKey: string, template?: string): string {
  const base = template?.trim() ? template : '# {{date}}\n\n';
  return base.replace(/\{\{date\}\}/g, dateKey).replace(/\{\{title\}\}/g, dateKey);
}

export function addDaysToDateKey(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  date.setDate(date.getDate() + delta);
  return localDateKey(date);
}

/* ---------------------------------------------------------------- asset refs */

const ASSET_REF_RE = /nuqta-asset:\/\/([A-Za-z0-9_-]+)/g;

export function extractAssetRefs(content: string): string[] {
  const ids = new Set<string>();
  let match: RegExpExecArray | null;
  ASSET_REF_RE.lastIndex = 0;
  while ((match = ASSET_REF_RE.exec(content)) !== null) ids.add(match[1]);
  return [...ids];
}

export function findOrphanAssetIds(assets: Array<{ id: string }>, docs: JournalDocument[]): string[] {
  const referenced = new Set<string>();
  for (const doc of docs) {
    if (doc.deletedAt) continue;
    for (const id of extractAssetRefs(doc.content)) referenced.add(id);
  }
  return assets.filter((asset) => !referenced.has(asset.id)).map((asset) => asset.id);
}

/** Unique non-empty title within the workspace; adds " (2)", " (3)"… */
export function uniqueDocumentTitle(docs: JournalDocument[], desired: string, ignoreId?: string): string {
  const base = desired.trim() || 'Untitled';
  const taken = new Set(
    docs
      .filter((doc) => !doc.deletedAt && doc.id !== ignoreId)
      .map((doc) => normalizeDocName(doc.title))
  );
  if (!taken.has(normalizeDocName(base))) return base;
  for (let i = 2; i < 10000; i += 1) {
    const candidate = `${base} (${i})`;
    if (!taken.has(normalizeDocName(candidate))) return candidate;
  }
  return `${base} (${Date.now()})`;
}

export function downloadTextFile(filename: string, content: string, mime = 'text/markdown;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Deterministic hash for external-file change detection. */
export function hashContent(content: string): string {
  let hash = 5381;
  for (let i = 0; i < content.length; i += 1) {
    hash = ((hash << 5) + hash + content.charCodeAt(i)) >>> 0;
  }
  return `${hash.toString(16)}-${content.length}`;
}

export function documentExtension(doc: Pick<JournalDocument, 'contentType'>): string {
  return doc.contentType === 'text' ? '.txt' : '.md';
}
