import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  isExternalFsSupported,
  isExternalFilePickerSupported,
  externalFsUnsupportedReason,
  pickVaultDirectory,
  pickExternalMarkdownFiles,
  queryHandlePermission,
  requestHandlePermission,
  listVaultMarkdownFiles,
  readExternalFile,
  writeExternalFile,
  registerExternalHandle,
  getExternalHandle,
  forgetExternalHandle,
  checkExternalFileChanged,
  resetExternalHandleRegistryForTests,
  type FsFileHandle,
  type FsDirectoryHandle
} from '../src/lib/journal/externalFs';
import { hashContent } from '../src/lib/journal/model';

interface FakeOptions {
  permission?: PermissionState;
  requestResult?: PermissionState;
  failRead?: boolean;
  failWrite?: boolean;
  noPermissionApi?: boolean;
}

function makeFakeFileHandle(
  name: string,
  initial: { content: string; modified?: number; type?: string },
  options: FakeOptions = {}
) {
  let content = initial.content;
  let modified = initial.modified ?? Date.parse('2026-01-01T00:00:00.000Z');
  const writableWrites: string[] = [];
  const state = {
    content: () => content,
    modified: () => modified,
    setDisk(newContent: string, newModified: number) {
      content = newContent;
      modified = newModified;
    },
    writes: writableWrites,
    queryCalls: [] as unknown[],
    requestCalls: [] as unknown[]
  };
  const handle: FsFileHandle = {
    kind: 'file',
    name,
    async getFile() {
      if (options.failRead) throw new Error('read failed');
      return new File([content], name, { type: initial.type ?? 'text/markdown', lastModified: modified });
    },
    async createWritable() {
      let pending = '';
      return {
        async write(data: string) {
          if (options.failWrite) throw new Error('disk full');
          pending += data;
          writableWrites.push(data);
        },
        async close() {
          content = pending;
          modified = modified + 1000;
        }
      };
    }
  };
  if (!options.noPermissionApi) {
    handle.queryPermission = async (descriptor) => {
      state.queryCalls.push(descriptor);
      return options.permission ?? 'granted';
    };
    handle.requestPermission = async (descriptor) => {
      state.requestCalls.push(descriptor);
      return options.requestResult ?? options.permission ?? 'granted';
    };
  }
  return { handle, state };
}

const dirHandle = (name: string, children: Array<FsFileHandle | FsDirectoryHandle>): FsDirectoryHandle => ({
  kind: 'directory',
  name,
  async *values() {
    for (const child of children) yield child;
  }
});

const textFileHandle = (name: string, content = '# Hello') => makeFakeFileHandle(name, { content }).handle;

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).showDirectoryPicker;
  delete (window as unknown as Record<string, unknown>).showOpenFilePicker;
});

beforeEach(() => {
  resetExternalHandleRegistryForTests();
});

describe('feature detection and pickers', () => {
  it('reports support only when the picker functions exist', () => {
    expect(isExternalFsSupported()).toBe(false);
    expect(isExternalFilePickerSupported()).toBe(false);
    expect(externalFsUnsupportedReason(false)).toContain('Markdown');
    expect(externalFsUnsupportedReason(true)).toContain('Markdown');

    (window as unknown as Record<string, unknown>).showDirectoryPicker = vi.fn();
    (window as unknown as Record<string, unknown>).showOpenFilePicker = vi.fn();
    expect(isExternalFsSupported()).toBe(true);
    expect(isExternalFilePickerSupported()).toBe(true);
  });

  it('returns null/[] for unsupported browsers and for user cancellation, and rethrows real errors', async () => {
    expect(await pickVaultDirectory()).toBeNull();
    expect(await pickExternalMarkdownFiles()).toEqual([]);

    const dir = dirHandle('Vault', []);
    const showDirectoryPicker = vi.fn().mockResolvedValueOnce(dir);
    (window as unknown as Record<string, unknown>).showDirectoryPicker = showDirectoryPicker;
    expect(await pickVaultDirectory()).toBe(dir);
    expect(showDirectoryPicker).toHaveBeenCalledWith({ mode: 'readwrite' });

    showDirectoryPicker.mockRejectedValueOnce(Object.assign(new Error('cancel'), { name: 'AbortError' }));
    expect(await pickVaultDirectory()).toBeNull();
    showDirectoryPicker.mockRejectedValueOnce(new Error('security'));
    await expect(pickVaultDirectory()).rejects.toThrow('security');

    const fileHandle = textFileHandle('a.md');
    const showOpenFilePicker = vi
      .fn()
      .mockResolvedValueOnce([fileHandle])
      .mockRejectedValueOnce(Object.assign(new Error('cancel'), { name: 'AbortError' }))
      .mockRejectedValueOnce(new Error('denied'));
    (window as unknown as Record<string, unknown>).showOpenFilePicker = showOpenFilePicker;
    expect(await pickExternalMarkdownFiles()).toEqual([fileHandle]);
    expect(showOpenFilePicker.mock.calls[0][0]).toMatchObject({ multiple: true });
    expect(await pickExternalMarkdownFiles()).toEqual([]);
    await expect(pickExternalMarkdownFiles()).rejects.toThrow('denied');
  });
});

describe('permission helpers', () => {
  it('queries and requests readwrite permission and tolerates missing APIs', async () => {
    const { handle, state } = makeFakeFileHandle('a.md', { content: 'x' }, { permission: 'prompt', requestResult: 'granted' });
    expect(await queryHandlePermission(handle)).toBe('prompt');
    expect(state.queryCalls[0]).toEqual({ mode: 'readwrite' });
    expect(await requestHandlePermission(handle)).toBe('granted');
    expect(state.requestCalls[0]).toEqual({ mode: 'readwrite' });

    const noApi = makeFakeFileHandle('b.md', { content: 'y' }, { noPermissionApi: true }).handle;
    expect(await queryHandlePermission(noApi)).toBe('granted');
    expect(await requestHandlePermission(noApi)).toBe('granted');

    const throwing: FsFileHandle = {
      kind: 'file',
      name: 'c.md',
      getFile: () => Promise.reject(new Error('x')),
      createWritable: () => Promise.reject(new Error('x')),
      queryPermission: () => Promise.reject(new Error('x')),
      requestPermission: () => Promise.reject(new Error('x'))
    };
    expect(await queryHandlePermission(throwing)).toBe('denied');
    expect(await requestHandlePermission(throwing)).toBe('denied');
  });
});

describe('listVaultMarkdownFiles', () => {
  it('walks nested folders, accepts only markdown/text files and skips hidden or unsafe entries', async () => {
    const root = dirHandle('Vault', [
      textFileHandle('root.md'),
      textFileHandle('notes.txt'),
      textFileHandle('image.png'),
      textFileHandle('noext'),
      dirHandle('.obsidian', [textFileHandle('hidden.md')]),
      dirHandle('..', [textFileHandle('evil.md')]),
      dirHandle('Notes', [
        textFileHandle('inside.md'),
        dirHandle('Deep', [textFileHandle('deep.markdown'), textFileHandle('sub.txt')]),
        dirHandle('.git', [textFileHandle('config.txt')])
      ])
    ]);
    const files = await listVaultMarkdownFiles(root);
    expect(files.map((f) => f.relativePath).sort()).toEqual([
      'Notes/Deep/deep.markdown',
      'Notes/Deep/sub.txt',
      'Notes/inside.md',
      'notes.txt',
      'root.md'
    ]);
    expect(files.every((f) => f.handle.kind === 'file' && f.name.endsWith('.md') || f.name.endsWith('.txt') || f.name.endsWith('.markdown'))).toBe(true);
    const hidden = files.find((f) => f.relativePath.includes('hidden') || f.relativePath.includes('.git') || f.relativePath.includes('evil'));
    expect(hidden).toBeUndefined();
  });

  it('stops walking once the file cap is reached', async () => {
    const many = Array.from({ length: 450 }, (_, index) => textFileHandle(`note-${index}.md`, '# x'));
    const files = await listVaultMarkdownFiles(dirHandle('Big', many));
    expect(files).toHaveLength(400);
  });
});

describe('readExternalFile', () => {
  it('reads a file, normalises CRLF/BOM and returns metadata with a content hash', async () => {
    const { handle } = makeFakeFileHandle('Note.md', {
      content: '\uFEFF# Title\r\n\r\nBody\r\n',
      modified: Date.parse('2026-04-01T10:00:00.000Z'),
      type: 'text/markdown'
    });
    const result = await readExternalFile(handle, 'MyVault', 'Notes/Note.md');
    expect('error' in result).toBe(false);
    if ('error' in result) return;
    expect(result.content).toBe('# Title\n\nBody\n');
    expect(result.hash).toBe(hashContent('# Title\n\nBody\n'));
    expect(result.lastModified).toBe('2026-04-01T10:00:00.000Z');
    expect(result.sizeBytes).toBeGreaterThan(0);
    expect(result.metadata).toMatchObject({
      vaultName: 'MyVault',
      relativePath: 'Notes/Note.md',
      lastSyncedHash: result.hash,
      lastKnownModified: '2026-04-01T10:00:00.000Z'
    });
    expect(typeof result.metadata.lastSyncedAt).toBe('string');
  });

  it('reports unreadable, empty, too_large and binary files', async () => {
    const failing = makeFakeFileHandle('x.md', { content: 'x' }, { failRead: true }).handle;
    expect(await readExternalFile(failing, 'V', 'x.md')).toEqual({ error: 'unreadable' });

    const empty = textFileHandle('empty.md', '');
    expect(await readExternalFile(empty, 'V', 'empty.md')).toEqual({ error: 'empty' });

    const binary = textFileHandle('bin.md', 'abc\u0000def');
    expect(await readExternalFile(binary, 'V', 'bin.md')).toEqual({ error: 'unreadable' });

    const hugeFile = new File(['x'], 'huge.md');
    Object.defineProperty(hugeFile, 'size', { value: 3 * 1024 * 1024 });
    const hugeHandle: FsFileHandle = {
      kind: 'file',
      name: 'huge.md',
      getFile: async () => hugeFile,
      createWritable: () => Promise.reject(new Error('nope'))
    };
    expect(await readExternalFile(hugeHandle, 'V', 'huge.md')).toEqual({ error: 'too_large' });
  });
});

describe('writeExternalFile', () => {
  const baseSource = {
    vaultName: 'Vault',
    relativePath: 'Note.md',
    lastKnownModified: '2026-01-01T00:00:00.000Z',
    lastSyncedHash: hashContent('old')
  };

  it('refuses when permission is denied and prompts when permission is in the prompt state', async () => {
    const denied = makeFakeFileHandle('Note.md', { content: 'old' }, { permission: 'denied' });
    expect(await writeExternalFile(denied.handle, baseSource, 'new')).toEqual({ ok: false, error: 'permission' });
    expect(denied.state.writes).toEqual([]);

    const promptThenGrant = makeFakeFileHandle('Note.md', { content: 'old' }, { permission: 'prompt', requestResult: 'granted' });
    const result = await writeExternalFile(promptThenGrant.handle, baseSource, 'new');
    expect(result.ok).toBe(true);
    expect(promptThenGrant.state.requestCalls).toHaveLength(1);
    expect(promptThenGrant.state.content()).toBe('new');
  });

  it('writes explicitly, bumps metadata and ignores mtime changes when content is unchanged', async () => {
    const { handle, state } = makeFakeFileHandle('Note.md', { content: 'old', modified: Date.parse('2026-01-01T00:00:00.000Z') });
    // Touched on disk (mtime changed) but bytes are the same: not a conflict.
    state.setDisk('old', Date.parse('2026-01-02T00:00:00.000Z'));
    const result = await writeExternalFile(handle, baseSource, '# Updated\nLine two');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(state.content()).toBe('# Updated\nLine two');
    expect(result.metadata).toMatchObject({
      vaultName: 'Vault',
      relativePath: 'Note.md',
      lastSyncedHash: hashContent('# Updated\nLine two')
    });
    expect(result.metadata.lastKnownModified).not.toBe('2026-01-01T00:00:00.000Z');
  });

  it('flags an external change as a conflict unless overwrite is explicitly allowed', async () => {
    const { handle, state } = makeFakeFileHandle('Note.md', { content: 'old', modified: Date.parse('2026-01-01T00:00:00.000Z') });
    state.setDisk('edited elsewhere', Date.parse('2026-02-01T00:00:00.000Z'));
    expect(await writeExternalFile(handle, baseSource, 'mine')).toEqual({ ok: false, error: 'conflict' });
    expect(state.content()).toBe('edited elsewhere');
    expect(state.writes).toEqual([]);

    const forced = await writeExternalFile(handle, baseSource, 'mine', true);
    expect(forced.ok).toBe(true);
    expect(state.content()).toBe('mine');
  });

  it('treats CRLF on disk as equal to the saved LF hash', async () => {
    const { handle, state } = makeFakeFileHandle('Note.md', { content: 'old\n', modified: Date.parse('2026-01-01T00:00:00.000Z') });
    state.setDisk('old\r\n', Date.parse('2026-02-01T00:00:00.000Z'));
    const result = await writeExternalFile(handle, { ...baseSource, lastSyncedHash: hashContent('old\n') }, 'old\nnew');
    expect(result.ok).toBe(true);
  });

  it('returns write_failed when the writable stream throws', async () => {
    const { handle } = makeFakeFileHandle('Note.md', { content: 'old' }, { failWrite: true });
    expect(await writeExternalFile(handle, baseSource, 'new')).toEqual({ ok: false, error: 'write_failed' });
  });
});

describe('session handle registry + external change checks', () => {
  it('registers, looks up and forgets handles for the session only', () => {
    const handle = textFileHandle('a.md');
    expect(getExternalHandle('doc-1')).toBeNull();
    registerExternalHandle('doc-1', handle, 'Vault', 'a.md');
    expect(getExternalHandle('doc-1')).toBe(handle);
    forgetExternalHandle('doc-1');
    expect(getExternalHandle('doc-1')).toBeNull();
  });

  it('classifies unchanged, changed, missing and permission states', async () => {
    expect(await checkExternalFileChanged('missing-doc')).toBe('missing');

    const granted = makeFakeFileHandle('a.md', { content: 'hello\nworld' }, { permission: 'granted' });
    registerExternalHandle('doc-a', granted.handle, 'Vault', 'a.md');
    expect(await checkExternalFileChanged('doc-a', hashContent('hello\nworld'))).toBe('unchanged');
    // CRLF on disk normalises back to the same LF hash.
    granted.state.setDisk('hello\r\nworld', Date.parse('2026-03-01T00:00:00.000Z'));
    expect(await checkExternalFileChanged('doc-a', hashContent('hello\nworld'))).toBe('unchanged');
    granted.state.setDisk('changed', Date.parse('2026-03-02T00:00:00.000Z'));
    expect(await checkExternalFileChanged('doc-a', hashContent('hello\nworld'))).toBe('changed');
    // Without a baseline hash any readable file counts as changed (never silently overwrite).
    expect(await checkExternalFileChanged('doc-a')).toBe('changed');

    const prompt = makeFakeFileHandle('b.md', { content: 'x' }, { permission: 'prompt' });
    registerExternalHandle('doc-b', prompt.handle, 'Vault', 'b.md');
    expect(await checkExternalFileChanged('doc-b', hashContent('x'))).toBe('permission');

    const unreadable = makeFakeFileHandle('c.md', { content: 'x' }, { failRead: true });
    registerExternalHandle('doc-c', unreadable.handle, 'Vault', 'c.md');
    expect(await checkExternalFileChanged('doc-c', hashContent('x'))).toBe('missing');
  });
});
