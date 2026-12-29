import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NuqtaStorageEngine } from '../src/lib/storage';
import { NuqtaIndexedDB, STORES } from '../src/lib/indexedDB';
import { parseBackup } from '../src/lib/backupSchema';
import {
  createJournalDocument,
  buildJournalResolver
} from '../src/lib/journal/model';
import {
  getJournalAsset,
  registerJournalAssets,
  resetJournalAssetCacheForTests,
  saveJournalAsset
} from '../src/lib/journal/assets';
import type { JournalAssetRecord, JournalFolder } from '../src/types';

const folder: JournalFolder = {
  id: 'folder-1',
  name: 'Notes',
  parentId: null,
  sortOrder: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
};

const asset: JournalAssetRecord = {
  id: 'asset-saved',
  name: 'diagram.png',
  mime: 'image/png',
  size: 4,
  dataUrl: 'data:image/png;base64,AAAA',
  createdAt: '2026-01-01T00:00:00.000Z',
  kind: 'image'
};

beforeEach(() => {
  resetJournalAssetCacheForTests();
});

describe('journal storage engine', () => {
  it('persists documents, folders and migration flags to localStorage and mirrors them in IndexedDB', async () => {
    const doc = createJournalDocument({
      id: 'doc-1',
      title: 'Welcome',
      content: '---\ntitle: Welcome\ntags: [guide]\n---\n# Welcome\n\nLink [[Other]]',
      folderId: folder.id,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    });
    expect(NuqtaStorageEngine.saveJournalDocuments([doc])).toBe(true);
    expect(NuqtaStorageEngine.saveJournalFolders([folder])).toBe(true);
    expect(NuqtaStorageEngine.saveJournalMigrations({ legacyPagesMigrated: true })).toBe(true);

    expect(NuqtaStorageEngine.getJournalDocuments()).toEqual([doc]);
    expect(NuqtaStorageEngine.getJournalFolders()).toEqual([folder]);
    expect(NuqtaStorageEngine.getJournalMigrations()).toEqual({ legacyPagesMigrated: true });
    expect(localStorage.getItem('nuqta_journal_documents_v1')).toContain('Welcome');
    expect(localStorage.getItem('nuqta_journal_folders_v1')).toContain('Notes');
    expect(localStorage.getItem('nuqta_journal_migrations_v1')).toContain('legacyPagesMigrated');

    // Corrupt or wrong-shaped stored values read back as empty, never throw.
    localStorage.setItem('nuqta_journal_documents_v1', '{not json');
    expect(NuqtaStorageEngine.getJournalDocuments()).toEqual([]);
    localStorage.setItem('nuqta_journal_folders_v1', JSON.stringify([{ nope: true }]));
    expect(NuqtaStorageEngine.getJournalFolders()).toEqual([]);

    // IndexedDB mirror receives the records (async fire-and-forget).
    const mirror = await new Promise<Array<{ id: string; title: string }>>((resolve) => {
      const started = Date.now();
      const poll = async () => {
        const rows = await NuqtaIndexedDB.getAll<{ id: string; title: string }>(STORES.JOURNAL_DOCUMENTS);
        if (rows.some((r) => r.id === 'doc-1') || Date.now() - started > 2000) resolve(rows);
        else setTimeout(poll, 20);
      };
      void poll();
    });
    expect(mirror.some((r) => r.id === 'doc-1')).toBe(true);
  });

  it('reads legacy Notion journal pages from their own key without migrating them', () => {
    localStorage.setItem(
      'nuqta_notion_journal_v2',
      JSON.stringify([{ id: 'p1', title: 'Old', body: '<p>x</p>' }, null, 'bad'])
    );
    expect(NuqtaStorageEngine.getLegacyNotionJournalPages()).toEqual([{ id: 'p1', title: 'Old', body: '<p>x</p>' }]);
    localStorage.setItem('nuqta_notion_journal_v2', '{broken');
    expect(NuqtaStorageEngine.getLegacyNotionJournalPages()).toEqual([]);
  });
});

describe('IndexedDB journal stores (v12)', () => {
  it('creates and round-trips journal_documents, journal_folders and journal_assets', async () => {
    const doc = createJournalDocument({ id: 'doc-idb', title: 'IDB', content: '# IDB' });
    await NuqtaIndexedDB.replaceAll(STORES.JOURNAL_DOCUMENTS, [doc]);
    await NuqtaIndexedDB.replaceAll(STORES.JOURNAL_FOLDERS, [folder]);
    await NuqtaIndexedDB.replaceAll(STORES.JOURNAL_ASSETS, [asset]);

    expect(await NuqtaIndexedDB.getAll<{ id: string }>(STORES.JOURNAL_DOCUMENTS)).toEqual([expect.objectContaining({ id: 'doc-idb', content: '# IDB' })]);
    expect(await NuqtaIndexedDB.getAll<{ id: string }>(STORES.JOURNAL_FOLDERS)).toEqual([expect.objectContaining({ id: 'folder-1' })]);
    expect(await NuqtaIndexedDB.getAll<{ id: string }>(STORES.JOURNAL_ASSETS)).toEqual([expect.objectContaining({ id: 'asset-saved' })]);

    await NuqtaIndexedDB.deleteById(STORES.JOURNAL_ASSETS, 'asset-saved');
    expect(await NuqtaIndexedDB.getAll(STORES.JOURNAL_ASSETS)).toEqual([]);
  });

  it('upgrades a v11 database to v12 preserving existing records and adding the journal stores', async () => {
    vi.resetModules();
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('nuqta_local_db', 11);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const name of ['tasks', 'habits', 'goals', 'projects', 'focus_sessions', 'health_metrics', 'expenses', 'savings_goals', 'journal_entries', 'profile', 'sunday_reviews', 'history_audit', 'notifications', 'courses', 'canvas', 'studio_installs', 'studio_user_data', 'language_lab', 'canvas_assets', 'google_calendar', 'meta']) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('tasks', 'readwrite');
        tx.objectStore('tasks').put({ id: 'task-keep', title: 'Keep me' });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    const loaded = await import('../src/lib/indexedDB');
    const db = await loaded.openNuqtaDB();
    expect(db.version).toBe(12);
    expect(db.objectStoreNames.contains(loaded.STORES.JOURNAL_DOCUMENTS)).toBe(true);
    expect(db.objectStoreNames.contains(loaded.STORES.JOURNAL_FOLDERS)).toBe(true);
    expect(db.objectStoreNames.contains(loaded.STORES.JOURNAL_ASSETS)).toBe(true);
    expect(await loaded.NuqtaIndexedDB.getAll<{ id: string }>(loaded.STORES.TASKS)).toEqual([
      { id: 'task-keep', title: 'Keep me' }
    ]);
    db.close();
  });
});

describe('backup v9 journal round-trip', () => {
  it('exports journal documents, folders and assets and restores them all together', async () => {
    const doc = createJournalDocument({
      id: 'doc-backup',
      title: 'Backup Note',
      content: '---\ntitle: Backup Note\n---\nSee [[Backup Note]].\n\n![Shot](nuqta-asset://asset-saved)',
      folderId: folder.id
    });
    NuqtaStorageEngine.saveJournalDocuments([doc]);
    NuqtaStorageEngine.saveJournalFolders([folder]);
    await saveJournalAsset(asset);

    const json = NuqtaStorageEngine.exportFullBackup();
    const parsed = parseBackup(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.version).toBe(9);
    expect(parsed.data.journalDocuments).toHaveLength(1);
    expect(parsed.data.journalFolders).toEqual([folder]);
    expect(parsed.data.journalAssets).toEqual([asset]);
    expect(parsed.data.journalDocuments![0].content).toContain('nuqta-asset://asset-saved');

    // Overwrite with different data, then restore the backup.
    NuqtaStorageEngine.saveJournalDocuments([]);
    NuqtaStorageEngine.saveJournalFolders([]);
    resetJournalAssetCacheForTests();
    expect(NuqtaStorageEngine.getJournalDocuments()).toEqual([]);

    const restored = NuqtaStorageEngine.importBackup(json);
    expect(restored).toMatchObject({ ok: true, version: 9 });
    const docs = NuqtaStorageEngine.getJournalDocuments();
    expect(docs.map((d) => d.id)).toEqual(['doc-backup']);
    expect(buildJournalResolver(docs)('Backup Note')).toMatchObject({ status: 'resolved', id: 'doc-backup' });
    expect(NuqtaStorageEngine.getJournalFolders()).toEqual([folder]);
    // Assets are registered in memory immediately on restore.
    expect(getJournalAsset('asset-saved')?.dataUrl).toBe(asset.dataUrl);
  });

  it('rejects malformed journal sections and duplicate ids without touching stored data', () => {
    const doc = createJournalDocument({ id: 'doc-1', title: 'Keep', content: 'keep me' });
    NuqtaStorageEngine.saveJournalDocuments([doc]);
    const base = JSON.parse(NuqtaStorageEngine.exportFullBackup());

    const badDoc = JSON.parse(JSON.stringify(base));
    badDoc.data.journalDocuments[0].content = 42;
    const badDocResult = parseBackup(JSON.stringify(badDoc));
    expect(badDocResult).toMatchObject({ ok: false, error: 'invalid_section', section: 'journalDocuments' });

    const duplicate = JSON.parse(JSON.stringify(base));
    duplicate.data.journalDocuments.push({ ...duplicate.data.journalDocuments[0] });
    expect(parseBackup(JSON.stringify(duplicate))).toMatchObject({
      ok: false,
      error: 'invalid_section',
      section: 'journalDocuments'
    });

    const badFolder = JSON.parse(JSON.stringify(base));
    badFolder.data.journalFolders = [{ id: 'f1', name: 123 }];
    expect(parseBackup(JSON.stringify(badFolder))).toMatchObject({
      ok: false,
      error: 'invalid_section',
      section: 'journalFolders'
    });

    const badAsset = JSON.parse(JSON.stringify(base));
    badAsset.data.journalAssets = [{ ...asset, mime: 'text/html' }];
    expect(parseBackup(JSON.stringify(badAsset))).toMatchObject({
      ok: false,
      error: 'invalid_section',
      section: 'journalAssets'
    });

    const badMigration = JSON.parse(JSON.stringify(base));
    badMigration.data.journalDocuments[0].contentType = 'html';
    expect(parseBackup(JSON.stringify(badMigration)).ok).toBe(false);

    // Failed imports leave the stored document intact and must not restore a partial backup.
    expect(NuqtaStorageEngine.importBackup(JSON.stringify(badDoc))).toMatchObject({ ok: false });
    expect(NuqtaStorageEngine.getJournalDocuments().map((d) => d.content)).toEqual(['keep me']);
  });

  it('accepts an older backup that omits journal fields and treats them as absent', () => {
    const base = JSON.parse(NuqtaStorageEngine.exportFullBackup());
    delete base.data.journalDocuments;
    delete base.data.journalFolders;
    delete base.data.journalAssets;
    base.version = 8;
    const parsed = parseBackup(JSON.stringify(base));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.journalDocuments).toBeUndefined();
    expect(parsed.data.journalFolders).toBeUndefined();
    expect(parsed.data.journalAssets).toBeUndefined();
  });
});
