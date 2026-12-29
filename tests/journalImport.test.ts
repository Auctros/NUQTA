import { describe, it, expect, beforeEach } from 'vitest';
import {
  classifyImportFile,
  baseNameOf,
  foldersOfPath,
  sanitizeVaultSegment,
  detectLineEnding,
  decodeJournalText,
  readImportCandidate,
  collectDroppedEntries,
  isFileDrag,
  INTERNAL_DOC_DRAG_MIME
} from '../src/lib/journal/importer';
import {
  legacyHtmlToMarkdown,
  journalDocumentsFromLegacyPages,
  journalDocumentsFromLegacyEntries
} from '../src/lib/journal/migrate';
import { useNuqtaStore } from '../src/store/nuqtaStore';
import { NuqtaStorageEngine } from '../src/lib/storage';
import type { JournalEntry } from '../src/types';

const encode = (text: string): ArrayBuffer => {
  const bytes = new TextEncoder().encode(text);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
};

function makeFile(name: string, content: string | Uint8Array, type = ''): File {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
  return new File([bytes as BlobPart], name, { type });
}

function resetJournalStore() {
  useNuqtaStore.setState({ journalDocuments: [], journalFolders: [] });
}

beforeEach(() => {
  resetJournalStore();
});

describe('import classification and paths', () => {
  it('classifies markdown and text extensions case-insensitively', () => {
    expect(classifyImportFile('a.md')).toBe('markdown');
    expect(classifyImportFile('A.MARKDOWN')).toBe('markdown');
    expect(classifyImportFile('notes.txt')).toBe('text');
    expect(classifyImportFile('image.png')).toBeNull();
    expect(classifyImportFile('noext')).toBeNull();
  });

  it('extracts base names and folder segments from Windows/unix relative paths', () => {
    expect(baseNameOf('Vault\\Sub\\Note.md')).toBe('Note.md');
    expect(baseNameOf('Note.md')).toBe('Note.md');
    expect(foldersOfPath('Vault/Sub/Deep/Note.md')).toEqual(['Vault', 'Sub', 'Deep']);
    expect(foldersOfPath('Note.md')).toEqual([]);
    expect(foldersOfPath('//Vault//Note.md')).toEqual(['Vault']);
  });

  it('sanitises path traversal and reserved characters in folder names', () => {
    expect(sanitizeVaultSegment('..\\..\\etc')).not.toContain('..');
    expect(sanitizeVaultSegment('../secret')).toBe('secret');
    expect(sanitizeVaultSegment('..h')).toBe('h');
    expect(sanitizeVaultSegment('a:b*c?d"e<f>g|h')).not.toMatch(/[:*?"<>|]/);
    expect(sanitizeVaultSegment('   ')).toBe('');
    expect(sanitizeVaultSegment('x'.repeat(200)).length).toBe(80);
  });

  it('detects LF, CRLF and mixed line endings', () => {
    expect(detectLineEnding('a\nb\n')).toBe('lf');
    expect(detectLineEnding('a\r\nb\r\n')).toBe('crlf');
    expect(detectLineEnding('a\r\nb\n')).toBe('mixed');
    expect(detectLineEnding('single')).toBe('lf');
  });
});

describe('decodeJournalText', () => {
  it('strips a UTF-8 BOM, normalises CRLF to LF and records original metadata', () => {
    const buf = encode('\uFEFF# مرحبا\r\n\r\nسطر #وسم\r\n');
    const decoded = decodeJournalText(buf, 'Arabic.md', 'text/markdown');
    expect('error' in decoded).toBe(false);
    if ('error' in decoded) return;
    expect(decoded.content).toBe('# مرحبا\n\nسطر #وسم\n');
    expect(decoded.hadBom).toBe(true);
    expect(decoded.lineEnding).toBe('crlf');
    expect(decoded.metadata).toMatchObject({
      originalName: 'Arabic.md',
      mime: 'text/markdown',
      hadBom: true,
      lineEnding: 'crlf',
      sizeBytes: buf.byteLength
    });
  });

  it('rejects empty, NUL-byte/binary and oversized buffers instead of guessing', () => {
    expect(decodeJournalText(encode(''), 'a.md')).toEqual({ error: 'empty' });
    expect(decodeJournalText(encode('   \n\t'), 'a.md')).toEqual({ error: 'empty' });
    expect(decodeJournalText(encode('abc\u0000def'), 'a.md')).toEqual({ error: 'unreadable' });
    const huge = new ArrayBuffer(2 * 1024 * 1024 + 1);
    expect(decodeJournalText(huge, 'big.md')).toEqual({ error: 'too_large' });
  });

  it('readImportCandidate handles unsupported, unreadable and valid files', async () => {
    const unsupported = await readImportCandidate({ file: makeFile('a.bin', 'x'), path: 'a.bin' });
    expect(unsupported).toEqual({ error: 'unsupported' });

    const valid = await readImportCandidate({ file: makeFile('Note.md', 'Hello'), path: 'Folder/Note.md' });
    expect('error' in valid).toBe(false);
    if ('error' in valid) return;
    expect(valid.kind).toBe('markdown');
    expect(valid.decoded.content).toBe('Hello');
    expect(valid.decoded.metadata.originalName).toBe('Note.md');

    const failing = {
      name: 'broken.md',
      size: 10,
      type: 'text/markdown',
      arrayBuffer: () => Promise.reject(new Error('boom'))
    } as unknown as File;
    expect(await readImportCandidate({ file: failing, path: 'broken.md' })).toEqual({ error: 'unreadable' });
  });
});

describe('drag detection and dropped entries', () => {
  it('detects file drags and ignores internal doc drags', () => {
    expect(isFileDrag(null)).toBe(false);
    expect(isFileDrag({ types: ['Files'] } as unknown as DataTransfer)).toBe(true);
    expect(isFileDrag({ types: ['application/x-moz-file'] } as unknown as DataTransfer)).toBe(true);
    expect(isFileDrag({ types: [INTERNAL_DOC_DRAG_MIME, 'text/plain'] } as unknown as DataTransfer)).toBe(false);
  });

  it('falls back to flat dataTransfer.files when no directory entries are exposed', async () => {
    const files = [makeFile('a.md', 'A'), makeFile('b.txt', 'B')];
    const dt = {
      items: [],
      files
    } as unknown as DataTransfer;
    const candidates = await collectDroppedEntries(dt);
    expect(candidates.map((c) => c.path)).toEqual(['a.md', 'b.txt']);
    expect(candidates[1].file).toBe(files[1]);
  });

  it('walks directory entries recursively and yields batched readEntries until empty', async () => {
    const fileEntry = (name: string, content: string) => ({
      isFile: true,
      isDirectory: false,
      name,
      file: (ok: (f: File) => void) => ok(makeFile(name, content))
    });
    const nestedFile = fileEntry('inside.md', '# Inside');
    const readerCalls: number[] = [];
    const dirEntry = {
      isFile: false,
      isDirectory: true,
      name: 'Vault',
      createReader: () => {
        let call = 0;
        return {
          readEntries: (ok: (list: unknown[]) => void) => {
            readerCalls.push(call);
            if (call === 0) ok([fileEntry('root.md', 'root'), { isFile: false, isDirectory: true, name: 'Sub', createReader: () => { let sub = 0; return { readEntries: (cb: (l: unknown[]) => void) => { if (sub === 0) { sub += 1; cb([nestedFile]); } else cb([]); } }; } }]);
            else if (call === 1) ok([fileEntry('second.txt', 'two')]);
            else ok([]);
            call += 1;
          }
        };
      }
    };
    const dt = {
      items: [
        {
          kind: 'file',
          webkitGetAsEntry: () => dirEntry
        }
      ],
      files: []
    } as unknown as DataTransfer;
    const candidates = await collectDroppedEntries(dt);
    const paths = candidates.map((c) => c.path).sort();
    expect(paths).toEqual(['Vault/Sub/inside.md', 'Vault/root.md', 'Vault/second.txt']);
    expect(candidates.find((c) => c.path.endsWith('inside.md'))!.file.name).toBe('inside.md');
  });
});

describe('legacy HTML → Markdown conversion', () => {
  it('converts headings, inline marks, links, lists, quotes, code and tables', () => {
    const html = [
      '<h1>Title</h1>',
      '<p>Hello <strong>bold</strong> <em>italic</em> <u>under</u> <s>gone</s> <code>x=1</code> <a href="https://example.com">link</a></p>',
      '<ul><li>One<ul><li>Nested</li></ul></li><li>Two</li></ul>',
      '<ol><li>First</li><li>Second</li></ol>',
      '<blockquote><p>Quoted line</p></blockquote>',
      '<pre>const a = 1;</pre>',
      '<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>',
      '<hr>'
    ].join('');
    const md = legacyHtmlToMarkdown(html);
    expect(md).toContain('# Title');
    expect(md).toContain('**bold**');
    expect(md).toContain('*italic*');
    expect(md).toContain('~~gone~~');
    expect(md).toContain('`x=1`');
    expect(md).toContain('[link](https://example.com)');
    expect(md).toContain('- One\n  - Nested\n- Two');
    expect(md).toContain('1. First\n2. Second');
    expect(md).toContain('> Quoted line');
    expect(md).toContain('```\nconst a = 1;\n```');
    expect(md).toContain('| A | B |');
    expect(md).toContain('| --- | --- |');
    expect(md).toContain('---');
  });

  it('drops inline data-URI images instead of embedding base64', () => {
    const md = legacyHtmlToMarkdown('<p>Before <img src="data:image/png;base64,AAAA" alt="Pasted"> after</p>');
    expect(md).not.toContain('data:image');
    expect(md).toContain('Pasted');
    expect(legacyHtmlToMarkdown('')).toBe('');
  });

  it('converts legacy pages into prefixed markdown documents idempotently', () => {
    const pages = [
      { id: 'p1', title: 'Old Page', body: '<h2>Sub</h2><p>Hello <b>world</b></p>', updated: '2026-01-02T00:00:00.000Z', favorite: true },
      { id: 'p2', title: 'Second', body: '' }
    ];
    const docs = journalDocumentsFromLegacyPages(pages, [], '2026-06-01T00:00:00.000Z');
    expect(docs).toHaveLength(2);
    expect(docs[0]).toMatchObject({
      title: 'Old Page',
      sourceFormat: 'legacy-page',
      favorite: true,
      legacySourceId: 'page:p1',
      createdAt: '2026-01-02T00:00:00.000Z'
    });
    expect(docs[0].content).toBe('# Old Page\n\n## Sub\n\nHello **world**\n');
    expect(docs[1].content).toBe('# Second\n');
    const again = journalDocumentsFromLegacyPages(pages, docs, '2026-06-01T00:00:00.000Z');
    expect(again).toEqual([]);
  });

  it('converts legacy journal entries with sections, mood stars and daily date', () => {
    const entry: JournalEntry = {
      id: 'e1',
      date: '2026-04-05',
      whatWentWell: 'Finished the draft',
      whatDrainedEnergy: 'Late meeting',
      planForTomorrow: 'Review notes',
      gratitudeList: ['Family', ' ', 'Coffee'],
      mood: 4,
      isEncrypted: false,
      createdAt: '2026-04-05T20:00:00.000Z'
    };
    const docs = journalDocumentsFromLegacyEntries([entry], [], '2026-06-01T00:00:00.000Z');
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({
      title: 'Journal 2026-04-05',
      dailyDate: '2026-04-05',
      sourceFormat: 'legacy-entry',
      legacySourceId: 'entry:e1'
    });
    expect(docs[0].content).toContain('# 2026-04-05');
    expect(docs[0].content).toContain('Mood: ★★★★');
    expect(docs[0].content).toContain('## What went well\n\nFinished the draft');
    expect(docs[0].content).toContain('## What drained energy\n\nLate meeting');
    expect(docs[0].content).toContain('## Plan for tomorrow\n\nReview notes');
    expect(docs[0].content).toContain('## Gratitude\n\n- Family\n- Coffee');
    expect(journalDocumentsFromLegacyEntries([entry], docs, '2026-06-01T00:00:00.000Z')).toEqual([]);
  });
});

describe('store importJournalFiles', () => {
  it('imports Arabic markdown with BOM/CRLF, creates folder hierarchy and records metadata', async () => {
    const progress: Array<[number, number]> = [];
    const summary = await useNuqtaStore.getState().importJournalFiles(
      [
        { file: makeFile('ملاحظة.md', '\uFEFF---\r\ntitle: ملاحظة عربية\r\ntags: [عربي]\r\n---\r\nمرحبا #وسم'), path: 'Vault/Sub/ملاحظة.md' },
        { file: makeFile('plain.txt', 'plain text line1\nline2'), path: 'Vault/plain.txt' }
      ],
      { onProgress: (done, total) => progress.push([done, total]) }
    );
    expect(summary.cancelled).toBe(false);
    expect(summary.persisted).toBe(true);
    expect(summary.imported.map((i) => i.title)).toEqual(['ملاحظة عربية', 'plain']);
    expect(summary.foldersCreated).toBe(2);
    expect(progress).toEqual([
      [1, 2],
      [2, 2]
    ]);
    const state = useNuqtaStore.getState();
    expect(state.journalFolders.map((f) => f.name).sort()).toEqual(['Sub', 'Vault']);
    const arabic = state.journalDocuments.find((d) => d.title === 'ملاحظة عربية')!;
    expect(arabic.content).toBe('---\ntitle: ملاحظة عربية\ntags: [عربي]\n---\nمرحبا #وسم');
    expect(arabic.contentType).toBe('markdown');
    expect(arabic.sourceFormat).toBe('import-markdown');
    expect(arabic.tags).toEqual(['عربي', 'وسم']);
    expect(arabic.importMetadata).toMatchObject({
      originalName: 'ملاحظة.md',
      originalPath: 'Vault/Sub/ملاحظة.md',
      hadBom: true,
      lineEnding: 'crlf'
    });
    expect(arabic.folderId).toBe(state.journalFolders.find((f) => f.name === 'Sub')!.id);
    const plain = state.journalDocuments.find((d) => d.title === 'plain')!;
    expect(plain.contentType).toBe('text');
    expect(plain.sourceFormat).toBe('import-text');
    // Persisted to localStorage through the storage engine.
    expect(NuqtaStorageEngine.getJournalDocuments().some((d) => d.id === arabic.id)).toBe(true);
    expect(NuqtaStorageEngine.getJournalFolders().some((f) => f.name === 'Vault')).toBe(true);
  });

  it('skips unsupported, empty and too-large files and reports them', async () => {
    const oversized = {
      name: 'huge.md',
      size: 3 * 1024 * 1024,
      type: 'text/markdown',
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(0))
    } as unknown as File;
    const summary = await useNuqtaStore.getState().importJournalFiles([
      { file: makeFile('image.png', 'x', 'image/png'), path: 'image.png' },
      { file: makeFile('empty.md', ''), path: 'empty.md' },
      { file: oversized, path: 'huge.md' },
      { file: makeFile('binary.md', new Uint8Array([65, 0, 66])), path: 'binary.md' }
    ]);
    expect(summary.imported).toEqual([]);
    expect(summary.skipped).toEqual([
      { name: 'image.png', reason: 'unsupported' },
      { name: 'empty.md', reason: 'empty' },
      { name: 'huge.md', reason: 'too_large' },
      { name: 'binary.md', reason: 'unreadable' }
    ]);
    expect(useNuqtaStore.getState().journalDocuments).toEqual([]);
  });

  it('handles duplicate names with skip vs rename policies', async () => {
    await useNuqtaStore.getState().importJournalFiles([{ file: makeFile('Welcome.md', 'first'), path: 'Welcome.md' }]);
    const skip = await useNuqtaStore.getState().importJournalFiles(
      [{ file: makeFile('welcome.md', 'second'), path: 'welcome.md' }],
      { conflictPolicy: 'skip' }
    );
    expect(skip.imported).toEqual([]);
    expect(skip.skipped).toEqual([{ name: 'welcome.md', reason: 'duplicate' }]);

    const rename = await useNuqtaStore.getState().importJournalFiles([
      { file: makeFile('Welcome.md', 'third'), path: 'Welcome.md' }
    ]);
    expect(rename.imported[0]).toMatchObject({ title: 'Welcome (2)', renamed: true });
    expect(useNuqtaStore.getState().journalDocuments.map((d) => d.title).sort()).toEqual(['Welcome', 'Welcome (2)']);
  });

  it('honours the destination folder option and rejects unknown folder ids', async () => {
    const folder = useNuqtaStore.getState().createJournalFolder('Inbox')!;
    const summary = await useNuqtaStore.getState().importJournalFiles(
      [{ file: makeFile('a.md', 'A'), path: 'a.md' }],
      { folderId: folder.id }
    );
    expect(summary.imported).toHaveLength(1);
    expect(useNuqtaStore.getState().journalDocuments[0].folderId).toBe(folder.id);

    await useNuqtaStore.getState().importJournalFiles([{ file: makeFile('b.md', 'B'), path: 'b.md' }], { folderId: 'missing' });
    expect(useNuqtaStore.getState().journalDocuments.find((d) => d.title === 'b')!.folderId).toBeNull();
  });

  it('stops immediately when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const summary = await useNuqtaStore.getState().importJournalFiles(
      [{ file: makeFile('a.md', 'A'), path: 'a.md' }],
      { signal: controller.signal }
    );
    expect(summary.cancelled).toBe(true);
    expect(summary.imported).toEqual([]);
    expect(useNuqtaStore.getState().journalDocuments).toEqual([]);
  });

  it('migrates legacy journal data once during initializeStore without deleting legacy keys', () => {
    localStorage.clear();
    NuqtaStorageEngine.saveJournalEntries([
      {
        id: 'legacy-entry-1',
        date: '2026-03-03',
        whatWentWell: 'Legacy well',
        whatDrainedEnergy: '',
        planForTomorrow: '',
        gratitudeList: [],
        mood: 3,
        isEncrypted: false,
        createdAt: '2026-03-03T21:00:00.000Z'
      }
    ]);
    localStorage.setItem(
      'nuqta_notion_journal_v2',
      JSON.stringify([{ id: 'page-1', title: 'Legacy Page', body: '<p>Hello <b>there</b></p>' }])
    );
    useNuqtaStore.getState().initializeStore();
    const docs = useNuqtaStore.getState().journalDocuments;
    expect(docs.some((d) => d.legacySourceId === 'page:page-1' && d.content.includes('Hello **there**'))).toBe(true);
    expect(docs.some((d) => d.legacySourceId === 'entry:legacy-entry-1' && d.dailyDate === '2026-03-03')).toBe(true);
    expect(NuqtaStorageEngine.getJournalEntries()).toHaveLength(1);
    expect(localStorage.getItem('nuqta_notion_journal_v2')).toContain('Legacy Page');
    expect(NuqtaStorageEngine.getJournalMigrations()).toMatchObject({ legacyPagesMigrated: true, legacyEntriesMigrated: true });
    // A second boot must not duplicate the migrated copies.
    useNuqtaStore.getState().initializeStore();
    expect(useNuqtaStore.getState().journalDocuments).toHaveLength(2);
  });
});
