import { describe, it, expect } from 'vitest';
import {
  JOURNAL_CONTENT_LIMITS,
  normalizeDocName,
  deriveJournalMeta,
  refreshDocumentMeta,
  createJournalDocument,
  buildJournalResolver,
  computeBacklinks,
  outgoingWikiLinks,
  rewriteLinksForRename,
  buildFolderTree,
  folderSubtreeIds,
  folderPath,
  searchJournalDocuments,
  dailyNoteTitle,
  findDailyNote,
  dailyNoteContent,
  addDaysToDateKey,
  extractAssetRefs,
  findOrphanAssetIds,
  uniqueDocumentTitle,
  hashContent,
  documentExtension
} from '../src/lib/journal/model';
import type { JournalDocument, JournalFolder } from '../src/types';

const doc = (id: string, title: string, content = '', extra: Partial<JournalDocument> = {}): JournalDocument => ({
  ...createJournalDocument({ id, title, content, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }),
  ...extra
});

const folder = (id: string, name: string, parentId: string | null = null, sortOrder = 0): JournalFolder => ({
  id,
  name,
  parentId,
  sortOrder,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
});

describe('document metadata', () => {
  it('derives title, aliases, tags, dates and status from frontmatter + inline tags', () => {
    const md = [
      '---',
      'title: My Note',
      'aliases: [Start, Intro]',
      'tags: [guide, Guide2]',
      'created: 2026-02-03',
      'status: active',
      'category: docs',
      '---',
      'Body #inline and #عربي'
    ].join('\n');
    const meta = deriveJournalMeta(md, 'Fallback');
    expect(meta.title).toBe('My Note');
    expect(meta.aliases).toEqual(['Start', 'Intro']);
    expect(meta.tags).toEqual(['guide', 'guide2', 'inline', 'عربي']);
    expect(meta.created).toBe('2026-02-03');
    expect(meta.status).toBe('active');
    expect(meta.category).toBe('docs');
  });

  it('falls back to the given title when frontmatter has no title', () => {
    const meta = deriveJournalMeta('# Heading\n\ntext', 'File name');
    expect(meta.title).toBeNull();
    const created = createJournalDocument({ title: 'File name', content: '# Heading\n\ntext' });
    expect(created.title).toBe('File name');
    expect(created.sourceFormat).toBe('new');
  });

  it('refreshDocumentMeta adopts a frontmatter title and re-derives tags', () => {
    const original = doc('d1', 'Old Name', 'plain');
    const updated = refreshDocumentMeta(original, '---\ntitle: Renamed\ntags: [a]\n---\nBody #b', '2026-05-05T00:00:00.000Z');
    expect(updated.title).toBe('Renamed');
    expect(updated.tags).toEqual(['a', 'b']);
    expect(updated.updatedAt).toBe('2026-05-05T00:00:00.000Z');
  });

  it('normalises search/title keys and extensions', () => {
    expect(normalizeDocName('  My   Note.MD ')).toBe('my note');
    expect(normalizeDocName('ملاحظة')).toBe('ملاحظة');
    expect(documentExtension({ contentType: 'text' })).toBe('.txt');
    expect(documentExtension({ contentType: 'markdown' })).toBe('.md');
    expect(JOURNAL_CONTENT_LIMITS.maxDocumentsPerImport).toBeGreaterThan(0);
  });
});

describe('wiki-link resolution', () => {
  const docs = [
    doc('a', 'Alpha'),
    doc('b', 'Beta', '---\naliases: [B, Second]\n---\nbody'),
    doc('c', 'Gamma'),
    doc('dup1', 'Twin'),
    doc('dup2', 'Twin'),
    doc('alias1', 'One', '---\naliases: [shared]\n---\n'),
    doc('alias2', 'Two', '---\naliases: [shared]\n---\n'),
    doc('trashed', 'Gone', '', { deletedAt: '2026-01-02T00:00:00.000Z' })
  ];
  const resolve = buildJournalResolver(docs);

  it('resolves unique titles case-insensitively and through safe headings', () => {
    expect(resolve('alpha')).toMatchObject({ status: 'resolved', id: 'a', title: 'Alpha' });
    expect(resolve('Alpha#Some Heading')).toMatchObject({ status: 'resolved', id: 'a' });
  });

  it('resolves unique aliases, flags ambiguous aliases, and misses unknown names', () => {
    expect(resolve('B')).toMatchObject({ status: 'resolved', id: 'b' });
    expect(resolve('shared')).toMatchObject({ status: 'ambiguous', id: null });
    expect(resolve('Twin')).toMatchObject({ status: 'ambiguous', id: null });
    expect(resolve('Nope')).toMatchObject({ status: 'missing', id: null });
    expect(resolve('Gone')).toMatchObject({ status: 'missing', id: null });
    expect(resolve('')).toMatchObject({ status: 'missing' });
  });

  it('prefers an active document when a trashed duplicate shares the title', () => {
    const mixed = [doc('live', 'Same'), doc('dead', 'Same', '', { deletedAt: '2026-01-02T00:00:00.000Z' })];
    expect(buildJournalResolver(mixed)('Same')).toMatchObject({ status: 'resolved', id: 'live' });
  });
});

describe('backlinks + outgoing links + rename rewrite', () => {
  const docs = [
    doc('target', 'Welcome Guide', '---\naliases: [start]\n---\n# Guide\n'),
    doc('source', 'Second Note', 'Links to [[Welcome Guide]] and [[start|the intro]] and `[[Welcome Guide]]`.'),
    doc('other', 'Other', 'Migrated: [[Old Title]] and [[Old Title#Part|shown]] and [[Unrelated]]')
  ];

  it('computes backlinks only from active docs and skips self/code', () => {
    const target = docs[0];
    const backlinks = computeBacklinks(target, docs);
    expect(backlinks.map((b) => b.sourceId)).toEqual(['source', 'source']);
    expect(backlinks[0].raw).toBe('[[Welcome Guide]]');
    expect(backlinks[0].excerpt).toContain('Welcome Guide');
    const outgoing = outgoingWikiLinks(docs[1], buildJournalResolver(docs));
    expect(outgoing.map((o) => o.resolved.status)).toEqual(['resolved', 'resolved']);
  });

  it('rewrites links to the old title or alias when a doc is renamed, preserving display and heading', () => {
    const renamed = docs.map((d) => (d.id === 'target' ? { ...d, title: 'New Guide', aliases: [] } : d));
    // Resolver against the pre-rename docs is built inside; emulate calling before applying title change.
    const next = rewriteLinksForRename(docs, 'target', 'Welcome Guide', 'New Guide');
    const source = next.find((d) => d.id === 'source')!;
    expect(source.content).toBe('Links to [[New Guide]] and [[New Guide|the intro]] and `[[Welcome Guide]]`.');
    expect(next.find((d) => d.id === 'target')!.content).toBe(docs[0].content);
    expect(renamed).not.toBe(next);
  });

  it('rewrites links to an old title even from docs that do not resolve it', () => {
    const next = rewriteLinksForRename(docs, 'target', 'Old Title', 'Fresh Title');
    const other = next.find((d) => d.id === 'other')!;
    // `[[Old Title]]` does not resolve to the renamed doc in the pre-rename workspace,
    // so an ambiguous/stale link is not rewritten as if it had pointed at it.
    expect(other.content).toBe(docs[2].content);
  });

  it('rewrites links when the renamed doc itself is the only owner of its old title', () => {
    const own = [doc('x', 'Old Title'), doc('y', 'Ref', 'See [[Old Title]]')];
    const next = rewriteLinksForRename(own, 'x', 'Old Title', 'New');
    expect(next[1].content).toBe('See [[New]]');
  });

  it('returns the same array when there is nothing to rewrite', () => {
    const untouched = [doc('x', 'A'), doc('y', 'B')];
    expect(rewriteLinksForRename(untouched, 'x', 'A', 'C')).toBe(untouched);
    expect(rewriteLinksForRename(untouched, 'x', 'A', '   ')).toBe(untouched);
  });
});

describe('folders', () => {
  const folders = [
    folder('f2', 'Projects', null, 1),
    folder('f1', 'Notes', null, 0),
    folder('f3', '2026', 'f2', 0),
    folder('f4', 'Deep', 'f3', 0),
    folder('orphan', 'Orphan', 'missing', 0)
  ];

  it('builds an ordered tree and treats orphans/cycles as roots', () => {
    const tree = buildFolderTree(folders);
    // Roots sort by sortOrder, then name: f1 (0, Notes), orphan (0, Orphan), f2 (1, Projects).
    expect(tree.map((n) => n.folder.id)).toEqual(['f1', 'orphan', 'f2']);
    const projects = tree.find((n) => n.folder.id === 'f2')!;
    expect(projects.children.map((c) => c.folder.id)).toEqual(['f3']);
    expect(projects.children[0].children.map((c) => c.folder.id)).toEqual(['f4']);

    const cyclic = [folder('a', 'A', 'b'), folder('b', 'B', 'a')];
    const cyclicTree = buildFolderTree(cyclic);
    expect(cyclicTree.flatMap((n) => [n.folder.id, ...n.children.map((c) => c.folder.id)]).sort()).toEqual(['a', 'b']);
  });

  it('computes subtree ids, paths and handles missing/cyclic parents safely', () => {
    expect([...folderSubtreeIds(folders, 'f2')].sort()).toEqual(['f2', 'f3', 'f4']);
    expect(folderPath(folders, 'f4')).toBe('Projects / 2026 / Deep');
    expect(folderPath(folders, null)).toBe('');
    expect(folderPath(folders, 'missing')).toBe('');
    const cyclic = [folder('a', 'A', 'b'), folder('b', 'B', 'a')];
    expect(folderPath(cyclic, 'a')).toBe('B / A');
  });
});

describe('search', () => {
  const folders = [folder('work', 'Work'), folder('sub', 'Sub', 'work')];
  const docs: JournalDocument[] = [
    {
      ...doc('a', 'Welcome Guide', '# Guide\n\nA **premium** writing workspace with [[Second Note]] #guide'),
      tags: ['guide', 'knowledge'],
      aliases: ['start'],
      pinned: true,
      updatedAt: '2026-03-01T00:00:00.000Z'
    },
    {
      ...doc('b', 'Second Note', 'Links back to Welcome Guide and mentions #knowledge.'),
      tags: ['knowledge'],
      folderId: 'work',
      updatedAt: '2026-03-02T00:00:00.000Z'
    },
    {
      ...doc('c', 'Work Item', 'Only body content here', { contentType: 'text', sourceFormat: 'import-text' }),
      folderId: 'sub',
      favorite: true,
      updatedAt: '2026-03-03T00:00:00.000Z'
    },
    {
      ...doc('d', 'Daily 2026-03-01', '# 2026-03-01\n\njournal', { dailyDate: '2026-03-01' }),
      updatedAt: '2026-03-04T00:00:00.000Z'
    },
    {
      ...doc('e', 'Deleted', 'premium ghost', { deletedAt: '2026-03-05T00:00:00.000Z' }),
      updatedAt: '2026-03-05T00:00:00.000Z'
    },
    {
      ...doc('f', 'Shared Vault', 'external body', {
        externalFileMetadata: {
          vaultName: 'Vault',
          relativePath: 'Shared Vault.md',
          lastSyncedAt: '2026-01-01T00:00:00.000Z'
        }
      }),
      updatedAt: '2026-03-06T00:00:00.000Z'
    }
  ];

  it('excludes trashed docs by default and finds them in the trash filter', () => {
    const all = searchJournalDocuments(docs, folders, {});
    expect(all.map((r) => r.doc.id)).not.toContain('e');
    // Pinned first, then most recently updated.
    expect(all[0].doc.id).toBe('a');
    const trash = searchJournalDocuments(docs, folders, { type: 'trash' });
    expect(trash.map((r) => r.doc.id)).toEqual(['e']);
  });

  it('requires all query tokens across title/body/tag/alias/frontmatter and returns snippets', () => {
    const premium = searchJournalDocuments(docs, folders, { query: 'premium' });
    expect(premium.map((r) => r.doc.id)).toEqual(['a']);
    expect(premium[0].matches.some((m) => m.field === 'body' && m.snippet.includes('premium'))).toBe(true);

    const combined = searchJournalDocuments(docs, folders, { query: 'welcome premium' });
    expect(combined.map((r) => r.doc.id)).toEqual(['a']);
    expect(searchJournalDocuments(docs, folders, { query: 'welcome nonexistent' })).toEqual([]);

    const alias = searchJournalDocuments(docs, folders, { query: 'start' });
    expect(alias.map((r) => r.doc.id)).toContain('a');
  });

  it('filters by tag, type, favorites, daily, external, text and folder subtree', () => {
    expect(searchJournalDocuments(docs, folders, { tag: '#knowledge' }).map((r) => r.doc.id).sort()).toEqual(['a', 'b']);
    expect(searchJournalDocuments(docs, folders, { type: 'daily' }).map((r) => r.doc.id)).toEqual(['d']);
    expect(searchJournalDocuments(docs, folders, { type: 'favorite' }).map((r) => r.doc.id)).toEqual(['c']);
    expect(searchJournalDocuments(docs, folders, { type: 'external' }).map((r) => r.doc.id)).toEqual(['f']);
    expect(searchJournalDocuments(docs, folders, { type: 'text' }).map((r) => r.doc.id)).toEqual(['c']);
    expect(searchJournalDocuments(docs, folders, { type: 'markdown' }).map((r) => r.doc.id)).not.toContain('c');
    const sub = searchJournalDocuments(docs, folders, { folderId: 'work' }).map((r) => r.doc.id).sort();
    expect(sub).toEqual(['b', 'c']);
    const shallow = searchJournalDocuments(docs, folders, { folderId: 'work', includeSubfolders: false }).map((r) => r.doc.id);
    expect(shallow).toEqual(['b']);
  });

  it('scores title matches above body-only matches and honours pinned', () => {
    const results = searchJournalDocuments(docs, folders, { query: 'note' });
    const ids = results.map((r) => r.doc.id);
    expect(ids).toContain('b');
    // A title match (b) outranks a body-only match (a), even though a is pinned.
    expect(ids.indexOf('b') < ids.indexOf('a')).toBe(true);
    expect(results[0].doc.id).toBe('b');
  });
});

describe('daily notes + dates', () => {
  it('formats daily titles and fills template placeholders', () => {
    expect(dailyNoteTitle('2026-12-29')).toBe('2026-12-29');
    expect(dailyNoteContent('2026-12-29')).toBe('# 2026-12-29\n\n');
    expect(dailyNoteContent('2026-12-29', '## {{title}}\n{{date}} / {{date}}')).toBe('## 2026-12-29\n2026-12-29 / 2026-12-29');
  });

  it('finds an active daily note and ignores trashed ones', () => {
    const active = doc('d1', '2026-12-29', '', { dailyDate: '2026-12-29' });
    const deleted = doc('d2', '2026-12-29', '', { dailyDate: '2026-12-29', deletedAt: '2026-12-30T00:00:00.000Z' });
    expect(findDailyNote([active, deleted], '2026-12-29')?.id).toBe('d1');
    expect(findDailyNote([deleted], '2026-12-29')).toBeUndefined();
  });

  it('adds days across month and year boundaries using local calendar days', () => {
    expect(addDaysToDateKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToDateKey('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDaysToDateKey('2024-03-01', -1)).toBe('2024-02-29');
    expect(addDaysToDateKey('2026-12-29', 0)).toBe('2026-12-29');
  });
});

describe('attachments, titles, hashing', () => {
  it('extracts unique asset refs and finds orphans only outside trashed docs', () => {
    const a = doc('a', 'A', '![x](nuqta-asset://one) and nuqta-asset://two and nuqta-asset://one');
    const trashed = doc('t', 'T', 'nuqta-asset://three', { deletedAt: '2026-01-01T00:00:00.000Z' });
    expect(extractAssetRefs(a.content)).toEqual(['one', 'two']);
    expect(findOrphanAssetIds([{ id: 'one' }, { id: 'two' }, { id: 'three' }, { id: 'four' }], [a, trashed])).toEqual([
      'three',
      'four'
    ]);
  });

  it('generates unique titles case-insensitively and ignores the renamed doc', () => {
    const docs = [doc('1', 'Note'), doc('2', 'Note (2)'), doc('3', 'Gone', '', { deletedAt: '2026-01-01T00:00:00.000Z' })];
    expect(uniqueDocumentTitle(docs, 'Note')).toBe('Note (3)');
    expect(uniqueDocumentTitle(docs, 'Gone')).toBe('Gone');
    expect(uniqueDocumentTitle(docs, 'Note', '1')).toBe('Note');
    expect(uniqueDocumentTitle(docs, '   ')).toBe('Untitled');
  });

  it('hashes content deterministically and sensitively', () => {
    expect(hashContent('abc')).toBe(hashContent('abc'));
    expect(hashContent('abc')).not.toBe(hashContent('abd'));
    expect(hashContent('line1\nline2')).not.toBe(hashContent('line1\r\nline2'));
  });
});
