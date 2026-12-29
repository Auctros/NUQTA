import { describe, it, expect, beforeEach } from 'vitest';
import {
  DEFAULT_JOURNAL_PREFS,
  JOURNAL_DRAFT_KEY,
  JOURNAL_DRAFTS_KEY,
  JOURNAL_PREFS_KEY,
  normalizeJournalPrefs,
  readJournalPrefs,
  writeJournalPrefs,
  readJournalDraft,
  writeJournalDraft,
  readJournalDrafts,
  writeJournalDrafts
} from '../src/lib/journal/prefs';
import {
  isJournalAssetRecord,
  createJournalAssetFromFile,
  getJournalAsset,
  registerJournalAssets,
  hydrateJournalAssets,
  saveJournalAsset,
  replaceJournalAssets,
  removeJournalAsset,
  resetJournalAssetCacheForTests,
  listCachedJournalAssets,
  isJournalImageMime,
  isJournalAttachmentMime
} from '../src/lib/journal/assets';
import { NuqtaIndexedDB, STORES } from '../src/lib/indexedDB';
import type { JournalAssetRecord } from '../src/types';

const asset = (id: string, extra: Partial<JournalAssetRecord> = {}): JournalAssetRecord => ({
  id,
  name: `${id}.png`,
  mime: 'image/png',
  size: 4,
  dataUrl: 'data:image/png;base64,AAAA',
  createdAt: '2026-01-01T00:00:00.000Z',
  kind: 'image',
  ...extra
});

beforeEach(() => {
  resetJournalAssetCacheForTests();
});

describe('journal preferences', () => {
  it('falls back to defaults for missing or invalid input', () => {
    expect(normalizeJournalPrefs(null)).toEqual(DEFAULT_JOURNAL_PREFS);
    expect(normalizeJournalPrefs('nope')).toEqual(DEFAULT_JOURNAL_PREFS);
    expect(normalizeJournalPrefs([])).toEqual(DEFAULT_JOURNAL_PREFS);
    expect(readJournalPrefs()).toEqual(DEFAULT_JOURNAL_PREFS);
  });

  it('validates enums, clamps widths, drops non-string list entries and caps the template', () => {
    const p = normalizeJournalPrefs({
      openTabIds: ['a', 5, null, 'b'],
      activeDocId: '',
      splitDocId: 's1',
      closedTabIds: 'not-a-list',
      explorerCollapsed: 1,
      rightPanelOpen: false,
      rightPanelTab: 'bogus',
      mode: 'reading',
      lineWrap: false,
      explorerWidth: 9999,
      rightWidth: 10,
      expandedFolders: ['f1'],
      collapsedTree: [1, 'x'],
      dailyTemplate: 't'.repeat(5000),
      direction: 'rtl',
      writingTools: 'hybrid'
    });
    expect(p.openTabIds).toEqual(['a', 'b']);
    expect(p.activeDocId).toBeNull();
    expect(p.splitDocId).toBe('s1');
    expect(p.closedTabIds).toEqual([]);
    expect(p.explorerCollapsed).toBe(false);
    expect(p.rightPanelOpen).toBe(false);
    expect(p.rightPanelTab).toBe('outline');
    expect(p.mode).toBe('reading');
    expect(p.lineWrap).toBe(false);
    expect(p.explorerWidth).toBe(480);
    expect(p.rightWidth).toBe(180);
    expect(p.collapsedTree).toEqual(['x']);
    expect(p.dailyTemplate).toHaveLength(4000);
    expect(p.direction).toBe('rtl');
    expect(p.writingTools).toBe('hybrid');
    expect(normalizeJournalPrefs({ writingTools: 'bogus' }).writingTools).toBe('always');
    expect(normalizeJournalPrefs({ explorerWidth: Number.NaN }).explorerWidth).toBe(264);
  });

  it('migrates the retired side-by-side live mode to WYSIWYG', () => {
    expect(normalizeJournalPrefs({ mode: 'live' }).mode).toBe('wysiwyg');
    expect(DEFAULT_JOURNAL_PREFS.mode).toBe('wysiwyg');
  });

  it('round-trips through localStorage under nuqta.ui.* and recovers from corrupt JSON', () => {
    const next = { ...DEFAULT_JOURNAL_PREFS, mode: 'source' as const, openTabIds: ['d1'], direction: 'ltr' as const };
    writeJournalPrefs(next);
    expect(localStorage.getItem(JOURNAL_PREFS_KEY)).toContain('"mode":"source"');
    expect(readJournalPrefs()).toMatchObject({ mode: 'source', openTabIds: ['d1'], direction: 'ltr' });
    // A change written by another tab is picked up when the raw string differs.
    localStorage.setItem(JOURNAL_PREFS_KEY, JSON.stringify({ ...next, mode: 'reading', rightWidth: 100 }));
    expect(readJournalPrefs()).toMatchObject({ mode: 'reading', rightWidth: 180 });
    localStorage.setItem(JOURNAL_PREFS_KEY, '{broken');
    expect(readJournalPrefs()).toEqual(DEFAULT_JOURNAL_PREFS);
  });
});

describe('journal drafts', () => {
  it('stores, reads and clears the single legacy draft and the per-document draft map', () => {
    expect(readJournalDraft()).toBeNull();
    writeJournalDraft({ docId: 'd1', content: 'unsaved', savedAt: '2026-01-01T00:00:00.000Z' });
    expect(readJournalDraft()).toEqual({ docId: 'd1', content: 'unsaved', savedAt: '2026-01-01T00:00:00.000Z' });
    writeJournalDraft(null);
    expect(localStorage.getItem(JOURNAL_DRAFT_KEY)).toBeNull();

    expect(readJournalDrafts()).toEqual({});
    writeJournalDrafts({
      d1: { content: 'a', savedAt: 't1' },
      d2: { content: 'b', savedAt: '' }
    });
    expect(JSON.parse(localStorage.getItem(JOURNAL_DRAFTS_KEY)!)).toHaveProperty('d1.content', 'a');
    expect(readJournalDrafts()).toEqual({
      d1: { content: 'a', savedAt: 't1' },
      d2: { content: 'b', savedAt: '' }
    });
    // Invalid entries are dropped instead of crashing recovery.
    localStorage.setItem(JOURNAL_DRAFTS_KEY, JSON.stringify({ ok: { content: 'x' }, bad: { content: 5 }, nil: null }));
    expect(readJournalDrafts()).toEqual({ ok: { content: 'x', savedAt: '' } });
    localStorage.setItem(JOURNAL_DRAFTS_KEY, 'not json');
    expect(readJournalDrafts()).toEqual({});
    writeJournalDrafts({});
    expect(localStorage.getItem(JOURNAL_DRAFTS_KEY)).toBeNull();
  });
});

describe('journal assets', () => {
  it('validates asset records strictly', () => {
    expect(isJournalAssetRecord(asset('asset-1'))).toBe(true);
    expect(isJournalAssetRecord(asset('asset-1', { kind: undefined }))).toBe(true);
    expect(isJournalAssetRecord(null)).toBe(false);
    expect(isJournalAssetRecord(asset('a'))).toBe(false); // id too short
    expect(isJournalAssetRecord(asset('asset-1', { name: '' }))).toBe(false);
    expect(isJournalAssetRecord(asset('asset-1', { mime: 'text/html' }))).toBe(false);
    expect(isJournalAssetRecord(asset('asset-1', { mime: 'application/pdf' }))).toBe(false); // dataUrl mime mismatch
    expect(isJournalAssetRecord(asset('asset-1', { dataUrl: 'data:image/png;base64,AAAA', mime: 'image/png', kind: 'other' as never }))).toBe(false);
    expect(isJournalAssetRecord(asset('asset-1', { size: 100 * 1024 * 1024 }))).toBe(false);
    expect(isJournalAssetRecord(asset('asset-1', { dataUrl: 'data:image/svg+xml;base64,AAAA' }))).toBe(false);
    expect(isJournalImageMime('image/webp')).toBe(true);
    expect(isJournalAttachmentMime('application/pdf')).toBe(true);
    expect(isJournalAttachmentMime('application/x-msdownload')).toBe(false);
  });

  it('creates an image asset from a File and rejects unsupported or oversized files', async () => {
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const file = new File([pngBytes], 'shot.png', { type: 'image/png' });
    const created = await createJournalAssetFromFile(file);
    expect(created.error).toBeUndefined();
    const record = created.asset!;
    expect(record).toMatchObject({ name: 'shot.png', mime: 'image/png', size: 8, kind: 'image' });
    expect(record.id).toMatch(/^asset-/);
    expect(record.dataUrl.startsWith('data:image/png;base64,')).toBe(true);

    const pdf = await createJournalAssetFromFile(new File(['%PDF-1.4'], 'doc.pdf', { type: 'application/pdf' }));
    expect(pdf.asset).toMatchObject({ name: 'doc.pdf', kind: 'file', mime: 'application/pdf' });

    expect(await createJournalAssetFromFile(new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' }))).toEqual({
      error: 'unsupported_type'
    });
    const huge = { name: 'huge.png', type: 'image/png', size: 13 * 1024 * 1024 } as unknown as File;
    expect(await createJournalAssetFromFile(huge)).toEqual({ error: 'too_large' });
  });

  it('saves to the cache and IndexedDB, hydrates into a fresh cache and removes orphan blobs', async () => {
    const first = asset('asset-one');
    const second = asset('asset-two');
    expect(await saveJournalAsset(first)).toBe(true);
    expect(await saveJournalAsset(second)).toBe(true);
    expect(getJournalAsset('asset-one')?.dataUrl).toBe(first.dataUrl);
    expect(listCachedJournalAssets().map((a) => a.id).sort()).toEqual(['asset-one', 'asset-two']);
    expect((await NuqtaIndexedDB.getAll<JournalAssetRecord>(STORES.JOURNAL_ASSETS)).map((a) => a.id).sort()).toEqual([
      'asset-one',
      'asset-two'
    ]);
    expect(await saveJournalAsset(asset('bad', { mime: 'text/html' }))).toBe(false);

    resetJournalAssetCacheForTests();
    expect(getJournalAsset('asset-one')).toBeUndefined();
    await hydrateJournalAssets();
    expect(listCachedJournalAssets().map((a) => a.id).sort()).toEqual(['asset-one', 'asset-two']);

    // Register only adds valid records and ignores identical repeats.
    registerJournalAssets([asset('asset-three'), asset('x'), first]);
    expect(listCachedJournalAssets().map((a) => a.id).sort()).toEqual(['asset-one', 'asset-three', 'asset-two']);

    await removeJournalAsset('asset-three');
    expect(getJournalAsset('asset-three')).toBeUndefined();
    expect((await NuqtaIndexedDB.getAll<JournalAssetRecord>(STORES.JOURNAL_ASSETS)).map((a) => a.id).sort()).toEqual([
      'asset-one',
      'asset-two'
    ]);

    // Full replace is used when restoring a backup: stale rows disappear.
    expect(await replaceJournalAssets([asset('asset-four')])).toBe(true);
    expect(listCachedJournalAssets().map((a) => a.id)).toEqual(['asset-four']);
    expect((await NuqtaIndexedDB.getAll<JournalAssetRecord>(STORES.JOURNAL_ASSETS)).map((a) => a.id)).toEqual([
      'asset-four'
    ]);
  });
});
