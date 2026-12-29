/**
 * Writing studio UI preferences. Chrome only: stored under `nuqta.ui.*` so the storage
 * engine never mirrors or backs it up as user data.
 */
export type JournalMode = 'wysiwyg' | 'source' | 'reading';
export type JournalRightTab = 'outline' | 'backlinks' | 'properties';
export type JournalDirectionPref = 'auto' | 'rtl' | 'ltr';
export type JournalWritingToolsMode = 'always' | 'hybrid' | 'slash';

export interface JournalPrefs {
  openTabIds: string[];
  activeDocId: string | null;
  splitDocId: string | null;
  closedTabIds: string[];
  explorerCollapsed: boolean;
  rightPanelOpen: boolean;
  rightPanelTab: JournalRightTab;
  rightPanelUserPicked?: boolean;
  mode: JournalMode;
  lineWrap: boolean;
  explorerWidth: number;
  rightWidth: number;
  expandedFolders: string[];
  collapsedTree: string[];
  dailyTemplate: string;
  direction: JournalDirectionPref;
  writingTools: JournalWritingToolsMode;
}

export const JOURNAL_PREFS_KEY = 'nuqta.ui.journal.v1';
export const JOURNAL_DRAFT_KEY = 'nuqta.ui.journal.draft.v1';

export const DEFAULT_JOURNAL_PREFS: JournalPrefs = {
  openTabIds: [],
  activeDocId: null,
  splitDocId: null,
  closedTabIds: [],
  explorerCollapsed: false,
  rightPanelOpen: true,
  rightPanelTab: 'outline',
  mode: 'wysiwyg',
  lineWrap: true,
  explorerWidth: 264,
  rightWidth: 288,
  expandedFolders: [],
  collapsedTree: [],
  dailyTemplate: '# {{date}}\n\n',
  direction: 'auto',
  // Existing users keep the familiar permanent toolbar until they choose
  // otherwise. Slash commands remain available in every mode.
  writingTools: 'always'
};

function oneOf<T extends string>(value: unknown, list: readonly T[], fallback: T): T {
  return typeof value === 'string' && (list as readonly string[]).includes(value) ? (value as T) : fallback;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').slice(0, 200) : [];
}

function clampWidth(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(480, Math.max(180, Math.round(value)));
}

export function normalizeJournalPrefs(raw: unknown): JournalPrefs {
  const base = DEFAULT_JOURNAL_PREFS;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...base };
  const v = raw as Record<string, unknown>;
  return {
    openTabIds: stringList(v.openTabIds),
    activeDocId: typeof v.activeDocId === 'string' && v.activeDocId ? v.activeDocId : null,
    splitDocId: typeof v.splitDocId === 'string' && v.splitDocId ? v.splitDocId : null,
    closedTabIds: stringList(v.closedTabIds),
    explorerCollapsed: v.explorerCollapsed === true,
    rightPanelOpen: v.rightPanelOpen !== false,
    rightPanelTab: oneOf<JournalRightTab>(v.rightPanelTab, ['outline', 'backlinks', 'properties'], base.rightPanelTab),
    rightPanelUserPicked: v.rightPanelUserPicked === true,
    // `live` was the old side-by-side source/preview mode. It now means the
    // unified editor, so an existing preference upgrades instead of breaking.
    mode: v.mode === 'live' ? 'wysiwyg' : oneOf<JournalMode>(v.mode, ['wysiwyg', 'source', 'reading'], base.mode),
    lineWrap: v.lineWrap !== false,
    explorerWidth: clampWidth(v.explorerWidth, base.explorerWidth),
    rightWidth: clampWidth(v.rightWidth, base.rightWidth),
    expandedFolders: stringList(v.expandedFolders),
    collapsedTree: stringList(v.collapsedTree),
    dailyTemplate: typeof v.dailyTemplate === 'string' ? v.dailyTemplate.slice(0, 4000) : base.dailyTemplate,
    direction: oneOf<JournalDirectionPref>(v.direction, ['auto', 'rtl', 'ltr'], 'auto'),
    writingTools: oneOf<JournalWritingToolsMode>(v.writingTools, ['always', 'hybrid', 'slash'], base.writingTools)
  };
}

let cachedRaw: string | null | undefined;
let cached: JournalPrefs = DEFAULT_JOURNAL_PREFS;

export function readJournalPrefs(): JournalPrefs {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(JOURNAL_PREFS_KEY);
  } catch {
    raw = null;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      cached = raw ? normalizeJournalPrefs(JSON.parse(raw)) : { ...DEFAULT_JOURNAL_PREFS };
    } catch {
      cached = { ...DEFAULT_JOURNAL_PREFS };
    }
  }
  return cached;
}

export function writeJournalPrefs(next: JournalPrefs): void {
  const safe = normalizeJournalPrefs(next);
  cachedRaw = JSON.stringify(safe);
  cached = safe;
  try {
    localStorage.setItem(JOURNAL_PREFS_KEY, cachedRaw);
  } catch {
    /* preference writes may fail in private mode; in-memory state still works */
  }
}

export interface JournalDraftRecord {
  docId: string;
  content: string;
  savedAt: string;
}

export function readJournalDraft(): JournalDraftRecord | null {
  try {
    const raw = localStorage.getItem(JOURNAL_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.docId === 'string' && typeof parsed.content === 'string') {
      return { docId: parsed.docId, content: parsed.content, savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '' };
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function writeJournalDraft(draft: JournalDraftRecord | null): void {
  try {
    if (!draft) localStorage.removeItem(JOURNAL_DRAFT_KEY);
    else localStorage.setItem(JOURNAL_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* ignore */
  }
}

export const JOURNAL_DRAFTS_KEY = 'nuqta.ui.journal.drafts.v1';

/** All unsaved editor drafts, keyed by document id (for refresh recovery). */
export function readJournalDrafts(): Record<string, { content: string; savedAt: string }> {
  try {
    const raw = localStorage.getItem(JOURNAL_DRAFTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, { content: string; savedAt: string }> = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const entry = value as { content?: unknown; savedAt?: unknown };
      if (typeof entry.content === 'string') {
        out[id] = { content: entry.content, savedAt: typeof entry.savedAt === 'string' ? entry.savedAt : '' };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function writeJournalDrafts(drafts: Record<string, { content: string; savedAt: string }>): void {
  try {
    if (Object.keys(drafts).length === 0) localStorage.removeItem(JOURNAL_DRAFTS_KEY);
    else localStorage.setItem(JOURNAL_DRAFTS_KEY, JSON.stringify(drafts));
  } catch {
    /* ignore */
  }
}
