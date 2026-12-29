import { describe, it, expect, beforeEach } from 'vitest';
import { useNuqtaStore } from '../src/store/nuqtaStore';
import { NuqtaStorageEngine } from '../src/lib/storage';
import { parseFrontmatter } from '../src/lib/journal/markdown';

const S = () => useNuqtaStore.getState();

beforeEach(() => {
  useNuqtaStore.setState({ journalDocuments: [], journalFolders: [] });
});

describe('document CRUD + autosave semantics', () => {
  it('creates documents with unique titles and persists them', () => {
    const first = S().createJournalDocument({ title: 'Note', content: 'Hello #tag' });
    const second = S().createJournalDocument({ title: 'note' });
    expect(second.title).toBe('note (2)');
    expect(first.tags).toEqual(['tag']);
    expect(S().journalDocuments).toHaveLength(2);
    expect(NuqtaStorageEngine.getJournalDocuments().map((d) => d.id)).toEqual([second.id, first.id]);
    expect(S().createJournalDocument({ title: '  ' }).title).toBe('Untitled');
  });

  it('creates and reuses a daily note with the template', () => {
    const daily = S().saveDailyNote('2026-12-29', '# {{date}}\n\n## Tasks\n');
    expect(daily).toMatchObject({ title: '2026-12-29', dailyDate: '2026-12-29', sourceFormat: 'daily' });
    expect(daily.content).toBe('# 2026-12-29\n\n## Tasks\n');
    const again = S().saveDailyNote('2026-12-29', 'other template');
    expect(again.id).toBe(daily.id);
    expect(S().journalDocuments).toHaveLength(1);
  });

  it('saves content, updates derived metadata and refuses stale writes with a conflict', () => {
    const created = S().createJournalDocument({ title: 'Doc', content: 'v1' });
    const ok = S().saveJournalDocumentContent(created.id, 'v2 #new', { expectedUpdatedAt: created.updatedAt });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    const saved = S().journalDocuments.find((d) => d.id === created.id)!;
    expect(saved.content).toBe('v2 #new');
    expect(saved.tags).toEqual(['new']);
    expect(saved.updatedAt).toBe(ok.updatedAt);

    // Saving identical content is a no-op success even with a stale timestamp.
    expect(S().saveJournalDocumentContent(created.id, 'v2 #new', { expectedUpdatedAt: '1999-01-01T00:00:00.000Z' })).toMatchObject({
      ok: true
    });

    // Any real write with an outdated base timestamp conflicts and leaves the stored text untouched.
    const conflict = S().saveJournalDocumentContent(created.id, 'stale write', { expectedUpdatedAt: created.updatedAt });
    expect(conflict).toEqual({ ok: false, conflict: true, updatedAt: ok.updatedAt });
    expect(S().journalDocuments.find((d) => d.id === created.id)!.content).toBe('v2 #new');
    expect(S().saveJournalDocumentContent('missing', 'x')).toEqual({ ok: false, error: 'not_found' });
  });

  it('rewrites backlinks when a frontmatter title change renames a document through autosave', () => {
    const target = S().createJournalDocument({ title: 'Guide', content: '---\ntitle: Guide\n---\nBody' });
    S().createJournalDocument({ title: 'Ref', content: 'See [[Guide]].' });
    const result = S().saveJournalDocumentContent(target.id, '---\ntitle: Handbook\n---\nBody');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.title).toBe('Handbook');
    expect(S().journalDocuments.find((d) => d.title === 'Ref')!.content).toBe('See [[Handbook]].');
  });

  it('renames a document, keeps titles unique, updates frontmatter title and rewrites links', () => {
    const target = S().createJournalDocument({ title: 'Old', content: '---\ntitle: Old\ncustom: kept\n---\nBody' });
    const other = S().createJournalDocument({ title: 'Other', content: 'Links [[Old#Part|shown]] and [[old]].' });
    S().createJournalDocument({ title: 'Taken' });
    expect(S().renameJournalDocument(target.id, 'Taken')).toBe(true);
    const renamed = S().journalDocuments.find((d) => d.id === target.id)!;
    expect(renamed.title).toBe('Taken (2)');
    expect(parseFrontmatter(renamed.content).data).toEqual({ title: 'Taken (2)', custom: 'kept' });
    expect(S().journalDocuments.find((d) => d.id === other.id)!.content).toBe(
      'Links [[Taken (2)#Part|shown]] and [[Taken (2)]].'
    );
    expect(S().renameJournalDocument(target.id, '   ')).toBe(false);
    expect(S().renameJournalDocument('missing', 'X')).toBe(false);
    // Renaming to the same normalized title is a successful no-op.
    expect(S().renameJournalDocument(target.id, 'Taken (2)')).toBe(true);
  });

  it('updates only allowed meta fields', () => {
    const d = S().createJournalDocument({ title: 'Meta', content: 'Body' });
    expect(
      S().updateJournalDocumentMeta(d.id, {
        favorite: true,
        pinned: true,
        direction: 'rtl',
        archivedAt: '2026-01-01T00:00:00.000Z',
        contentType: 'text',
        sourceFormat: 'import-text',
        // @ts-expect-error runtime guard check for a forbidden field
        content: 'hacked',
        title: 'hacked'
      })
    ).toBe(true);
    const updated = S().journalDocuments.find((x) => x.id === d.id)!;
    expect(updated).toMatchObject({
      favorite: true,
      pinned: true,
      direction: 'rtl',
      archivedAt: '2026-01-01T00:00:00.000Z',
      contentType: 'text',
      sourceFormat: 'import-text',
      content: 'Body',
      title: 'Meta'
    });
    expect(S().updateJournalDocumentMeta('missing', { favorite: true })).toBe(false);
  });

  it('moves, reorders, trashes, restores and purges documents', () => {
    const a = S().createJournalDocument({ title: 'A' });
    const b = S().createJournalDocument({ title: 'B' });
    const folder = S().createJournalFolder('Box')!;
    expect(S().moveJournalDocument(a.id, folder.id)).toBe(true);
    expect(S().journalDocuments.find((d) => d.id === a.id)!.folderId).toBe(folder.id);
    expect(S().moveJournalDocument(a.id, 'missing')).toBe(true);
    expect(S().journalDocuments.find((d) => d.id === a.id)!.folderId).toBeNull();

    expect(S().reorderJournalDocuments([a.id, b.id])).toBe(true);
    expect(S().journalDocuments.find((d) => d.id === a.id)!.sortOrder).toBe(0);
    expect(S().journalDocuments.find((d) => d.id === b.id)!.sortOrder).toBe(1);

    // A trashed doc frees its title for a new doc; restoring re-uniquifies.
    expect(S().trashJournalDocument(a.id)).toBe(true);
    expect(S().trashJournalDocument(a.id)).toBe(false);
    const replacement = S().createJournalDocument({ title: 'A' });
    expect(replacement.title).toBe('A');
    expect(S().restoreJournalDocument(a.id)).toBe(true);
    const restored = S().journalDocuments.find((d) => d.id === a.id)!;
    expect(restored.deletedAt).toBeNull();
    expect(restored.title).toBe('A (2)');

    expect(S().purgeJournalDocument(a.id)).toBe(true);
    expect(S().purgeJournalDocument(a.id)).toBe(false);
    expect(S().journalDocuments.some((d) => d.id === a.id)).toBe(false);
    S().trashJournalDocument(b.id);
    expect(S().emptyJournalTrash()).toBe(true);
    expect(S().journalDocuments.map((d) => d.id)).toEqual([replacement.id]);
  });

  it('edits one frontmatter field from the properties panel while preserving other fields', () => {
    const d = S().createJournalDocument({
      title: 'Props',
      content: '---\ntitle: Props\nstatus: active\ncustom-field: keep me\n---\nBody #tag'
    });
    expect(S().setJournalDocumentFrontmatter(d.id, 'status', 'done')).toBe(true);
    const updated = S().journalDocuments.find((x) => x.id === d.id)!;
    const fm = parseFrontmatter(updated.content);
    expect(fm.data).toMatchObject({ title: 'Props', status: 'done', 'custom-field': 'keep me' });
    expect(fm.body).toBe('Body #tag');
    expect(S().setJournalDocumentFrontmatter(d.id, 'tags', ['one', 'two'])).toBe(true);
    expect(S().journalDocuments.find((x) => x.id === d.id)!.tags).toEqual(['one', 'two', 'tag']);
    expect(S().setJournalDocumentFrontmatter('missing', 'status', 'x')).toBe(false);
    // Deleting a field with an empty value.
    S().setJournalDocumentFrontmatter(d.id, 'status', '');
    expect(parseFrontmatter(S().journalDocuments.find((x) => x.id === d.id)!.content).data.status).toBeUndefined();
  });
});

describe('folders', () => {
  it('creates unique sibling names and supports nesting', () => {
    const work = S().createJournalFolder('Work')!;
    expect(S().createJournalFolder('work')!.name).toBe('work (2)');
    const child = S().createJournalFolder('Reports', work.id)!;
    expect(child.parentId).toBe(work.id);
    // Same name in a different parent is allowed.
    expect(S().createJournalFolder('Reports')!.name).toBe('Reports');
    // Invalid parent falls back to root.
    expect(S().createJournalFolder('Rooted', 'missing')!.parentId).toBeNull();
    expect(S().createJournalFolder('   ')!.name).toBe('New folder');
  });

  it('renames uniquely, reorders, prevents cyclic moves and deletes by lifting children', () => {
    const a = S().createJournalFolder('A')!;
    const sibling = S().createJournalFolder('Sibling', a.id)!;
    const b = S().createJournalFolder('B', a.id)!;
    const c = S().createJournalFolder('C', b.id)!;
    const docInC = S().createJournalDocument({ title: 'InC', folderId: c.id });
    const docInB = S().createJournalDocument({ title: 'InB', folderId: b.id });

    // Sibling names are unique under the same parent; a different parent is unaffected.
    expect(S().renameJournalFolder(sibling.id, 'B')).toBe(true);
    expect(S().journalFolders.find((f) => f.id === sibling.id)!.name).toBe('B (2)');
    expect(S().renameJournalFolder(b.id, 'A')).toBe(true);
    expect(S().journalFolders.find((f) => f.id === b.id)!.name).toBe('A');
    expect(S().renameJournalFolder(b.id, '  ')).toBe(false);
    expect(S().renameJournalFolder('missing', 'X')).toBe(false);
    S().renameJournalFolder(b.id, 'B');

    expect(S().moveJournalFolder(a.id, c.id)).toBe(false);
    expect(S().moveJournalFolder(b.id, null)).toBe(true);
    expect(S().journalFolders.find((f) => f.id === b.id)!.parentId).toBeNull();
    expect(S().moveJournalFolder(b.id, null)).toBe(true);

    expect(S().reorderJournalFolders([a.id, b.id, c.id])).toBe(true);
    expect(S().journalFolders.find((f) => f.id === a.id)!.sortOrder).toBe(0);

    expect(S().deleteJournalFolder(b.id)).toBe(true);
    // Delete lifts child folders and documents to the deleted folder's parent.
    const afterFolders = S().journalFolders.map((f) => f.id);
    expect(afterFolders.sort()).toEqual([a.id, c.id, sibling.id].sort());
    expect(S().journalFolders.find((f) => f.id === c.id)!.parentId).toBeNull();
    // The document directly inside the deleted folder is lifted to its parent.
    expect(S().journalDocuments.find((d) => d.id === docInB.id)!.folderId).toBeNull();
    // A document inside the nested folder stays in that folder.
    expect(S().journalDocuments.find((d) => d.id === docInC.id)!.folderId).toBe(c.id);
    // Deleting the parent folder first lifts its children to root, then they can be deleted.
    expect(S().deleteJournalFolder(a.id)).toBe(true);
    expect(S().journalFolders.find((f) => f.id === sibling.id)!.parentId).toBeNull();
    expect(S().deleteJournalFolder(c.id)).toBe(true);
    expect(S().journalDocuments.find((d) => d.id === docInC.id)!.folderId).toBeNull();
    expect(S().deleteJournalFolder('missing')).toBe(false);
    expect(S().journalDocuments).toHaveLength(2);
  });
});

describe('external vault registration', () => {
  it('registers vault files once, creates folders, resolves title collisions and skips duplicates', () => {
    const result = S().registerExternalJournalDocuments('MyVault', [
      {
        relativePath: 'Notes/Guide.md',
        title: 'Guide',
        content: '# Guide',
        contentType: 'markdown',
        externalFileMetadata: { vaultName: 'MyVault', relativePath: 'Notes/Guide.md' }
      },
      {
        relativePath: 'Other/Guide.md',
        title: 'Guide',
        content: '# Other guide',
        contentType: 'markdown',
        externalFileMetadata: { vaultName: 'MyVault', relativePath: 'Other/Guide.md' }
      }
    ]);
    expect(result.created).toHaveLength(2);
    expect(result.foldersCreated).toBe(2);
    expect(result.persisted).toBe(true);
    expect(S().journalFolders.map((f) => f.name).sort()).toEqual(['Notes', 'Other']);
    expect(S().journalDocuments.map((d) => d.title).sort()).toEqual(['Guide', 'Guide (2)']);
    expect(S().journalDocuments.find((d) => d.content === '# Other guide')!.title).toBe('Guide (2)');

    // Re-registering the same vault path is skipped as a duplicate.
    const duplicate = S().registerExternalJournalDocuments('MyVault', [
      {
        relativePath: 'Notes/Guide.md',
        title: 'Guide',
        content: 'changed',
        contentType: 'markdown',
        externalFileMetadata: { vaultName: 'MyVault', relativePath: 'Notes/Guide.md' }
      }
    ]);
    expect(duplicate.created).toEqual([]);
    expect(duplicate.skipped).toEqual([{ relativePath: 'Notes/Guide.md', reason: 'duplicate' }]);
    expect(duplicate.foldersCreated).toBe(0);
    expect(duplicate.persisted).toBe(true);
    expect(S().journalDocuments.some((d) => d.content === 'changed')).toBe(false);

    // Same relative path in a different vault is a distinct document.
    const otherVault = S().registerExternalJournalDocuments('OtherVault', [
      {
        relativePath: 'Notes/Guide.md',
        title: 'Guide',
        content: 'from another vault',
        contentType: 'markdown',
        externalFileMetadata: { vaultName: 'OtherVault', relativePath: 'Notes/Guide.md' }
      }
    ]);
    expect(otherVault.created).toHaveLength(1);
    expect(otherVault.foldersCreated).toBe(0);
    expect(otherVault.persisted).toBe(true);
  });
});
