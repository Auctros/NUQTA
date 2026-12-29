import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within, waitFor } from '@testing-library/react';
import { JournalView } from '../src/components/JournalView';
import { useNuqtaStore } from '../src/store/nuqtaStore';
import { localDateKey } from '../src/lib/dateKey';
import { dailyNoteTitle } from '../src/lib/journal/model';
import {
  DEFAULT_JOURNAL_PREFS,
  JOURNAL_PREFS_KEY,
  readJournalPrefs,
  writeJournalDrafts,
  writeJournalPrefs,
  type JournalPrefs
} from '../src/lib/journal/prefs';

const S = () => useNuqtaStore.getState();

function setPrefs(patch: Partial<JournalPrefs> = {}) {
  writeJournalPrefs({ ...DEFAULT_JOURNAL_PREFS, ...patch });
}

function seedDoc(overrides: { title?: string; content?: string; contentType?: 'markdown' | 'text' } = {}) {
  return S().createJournalDocument({
    title: overrides.title ?? 'Untitled',
    content: overrides.content ?? '',
    contentType: overrides.contentType ?? 'markdown'
  });
}

beforeEach(() => {
  localStorage.clear();
  S().initializeStore();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('JournalView – empty state and note creation', () => {
  it('shows the empty workspace and creates a Markdown note from the primary action', async () => {
    await act(async () => {
      render(<JournalView />);
    });
    expect(screen.getByRole('heading', { name: /Start writing/i })).toBeTruthy();
    expect(screen.getByText(/No note open/i)).toBeTruthy();

    const emptyActions = document.querySelector('.jv-empty-actions') as HTMLElement;
    await act(async () => {
      fireEvent.click(within(emptyActions).getByRole('button', { name: /^New note$/i }));
    });
    expect(S().journalDocuments).toHaveLength(1);
    const titleInput = screen.getByLabelText('Document title') as HTMLInputElement;
    expect(titleInput.value).toBe('Untitled');
    expect(await screen.findByLabelText('Journal document editor')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Untitled/i })).toBeTruthy();
  });

  it('creates today’s daily note from the toolbar and reuses it on a second click', async () => {
    await act(async () => {
      render(<JournalView />);
    });
    const todayKey = localDateKey();
    const topbar = document.querySelector('.jv-topbar') as HTMLElement;
    const dailyButton = within(topbar).getByRole('button', { name: /^Today$/i });
    await act(async () => {
      fireEvent.click(dailyButton);
    });
    expect(S().journalDocuments).toHaveLength(1);
    expect(S().journalDocuments[0].dailyDate).toBe(todayKey);
    expect(S().journalDocuments[0].title).toBe(dailyNoteTitle(todayKey));
    expect(screen.getAllByText(todayKey).length).toBeGreaterThan(0);

    await act(async () => {
      fireEvent.click(dailyButton);
    });
    expect(S().journalDocuments).toHaveLength(1);
  });

  it('persists the writing tools mode from the topbar popover', async () => {
    await act(async () => {
      render(<JournalView />);
    });
    const topbar = document.querySelector('.jv-topbar') as HTMLElement;
    await act(async () => {
      fireEvent.click(within(topbar).getByRole('button', { name: /Writing tools/i }));
    });
    const hybrid = screen.getByRole('radio', { name: /Hybrid/i });
    await act(async () => {
      fireEvent.click(hybrid);
    });
    expect(readJournalPrefs().writingTools).toBe('hybrid');
    expect(document.querySelector('.jv-writing-prefs-panel')).toBeNull();
  });
});

describe('JournalView – editing, autosave, Ctrl+S and drafts', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('autosaves the draft after the debounce and saves immediately on Ctrl+S', async () => {
    const doc = seedDoc({ title: 'Draft note', content: 'Start' });
    setPrefs({ openTabIds: [doc.id], activeDocId: doc.id, mode: 'source' });
    await act(async () => {
      render(<JournalView />);
    });
    const textarea = screen.getByLabelText('Markdown source editor') as HTMLTextAreaElement;
    expect(textarea.value).toBe('Start');

    await act(async () => {
      fireEvent.change(textarea, { target: { value: '# Heading\nAutosaved body' } });
    });
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(S().journalDocuments[0].content).toBe('Start');

    await act(async () => {
      vi.advanceTimersByTime(950);
    });
    expect(S().journalDocuments[0].content).toBe('# Heading\nAutosaved body');
    expect(screen.getByText('Saved')).toBeTruthy();

    // Ctrl+S flushes without waiting for the debounce.
    await act(async () => {
      fireEvent.change(textarea, { target: { value: '# Heading\nManual save' } });
      fireEvent.keyDown(textarea, { key: 's', ctrlKey: true });
    });
    expect(S().journalDocuments[0].content).toBe('# Heading\nManual save');
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('recovers an unsaved draft after reload and can save or discard it', async () => {
    const doc = seedDoc({ title: 'Recover me', content: 'Saved version' });
    setPrefs({ openTabIds: [doc.id], activeDocId: doc.id, mode: 'source' });
    writeJournalDrafts({
      [doc.id]: { content: 'Unsaved work from last session', savedAt: new Date().toISOString() }
    });
    await act(async () => {
      render(<JournalView />);
    });
    await act(async () => {
      vi.advanceTimersByTime(5);
    });
    expect(screen.getByText(/Recovered 1 unsaved draft/i)).toBeTruthy();
    expect((screen.getByLabelText('Markdown source editor') as HTMLTextAreaElement).value).toBe(
      'Unsaved work from last session'
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Save recovered/i }));
      vi.advanceTimersByTime(5);
    });
    expect(S().journalDocuments[0].content).toBe('Unsaved work from last session');
    expect(screen.queryByText(/Recovered 1 unsaved draft/i)).toBeNull();
  });

  it('shows a conflict banner when the stored note changed underneath the draft', async () => {
    const doc = seedDoc({ title: 'Conflict note', content: 'Original' });
    setPrefs({ openTabIds: [doc.id], activeDocId: doc.id, mode: 'source' });
    await act(async () => {
      render(<JournalView />);
    });
    const textarea = screen.getByLabelText('Markdown source editor') as HTMLTextAreaElement;
    await act(async () => {
      fireEvent.change(textarea, { target: { value: 'My local draft' } });
    });
    // Another context (e.g. a second tab) saves a different revision first.
    await act(async () => {
      vi.setSystemTime(Date.now() + 5000);
      S().saveJournalDocumentContent(doc.id, 'Changed elsewhere');
    });
    await act(async () => {
      vi.advanceTimersByTime(950);
    });
    expect(screen.getByRole('alert').textContent).toMatch(/changed elsewhere/i);
    expect(S().journalDocuments[0].content).toBe('Changed elsewhere');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Overwrite with my draft/i }));
      vi.advanceTimersByTime(5);
    });
    expect(S().journalDocuments[0].content).toBe('My local draft');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('JournalView – tabs, search and links', () => {
  it('opens, closes, and reopens tabs', async () => {
    const first = seedDoc({ title: 'First note', content: 'One' });
    const second = seedDoc({ title: 'Second note', content: 'Two' });
    setPrefs({ openTabIds: [first.id, second.id], activeDocId: first.id, mode: 'source' });
    await act(async () => {
      render(<JournalView />);
    });
    const tablist = screen.getByRole('tablist', { name: 'Open notes' });
    expect(within(tablist).getAllByRole('tab')).toHaveLength(2);
    expect(screen.getByLabelText('Document title')).toHaveProperty('value', 'First note');

    await act(async () => {
      fireEvent.click(within(tablist).getByRole('tab', { name: /Second note/i }));
    });
    expect(screen.getByLabelText('Document title')).toHaveProperty('value', 'Second note');

    const reopen = screen.getByRole('button', { name: 'Reopen closed tab' }) as HTMLButtonElement;
    expect(reopen.disabled).toBe(true);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Close Second note' }));
    });
    expect(within(tablist).getAllByRole('tab')).toHaveLength(1);
    expect(reopen.disabled).toBe(false);

    await act(async () => {
      fireEvent.click(reopen);
    });
    expect(within(tablist).getAllByRole('tab')).toHaveLength(2);
    expect(S().journalDocuments).toHaveLength(2);
    // Closing a tab never deletes the note.
    expect(S().journalDocuments.some((d) => d.id === second.id && !d.deletedAt)).toBe(true);
  });

  it('filters the explorer with full-text search and surfaces matching snippets', async () => {
    const alpha = seedDoc({ title: 'Alpha', content: 'The quick brown fox jumps.' });
    seedDoc({ title: 'Beta', content: 'Nothing relevant here.' });
    setPrefs({ openTabIds: [alpha.id], activeDocId: alpha.id, mode: 'source' });
    await act(async () => {
      render(<JournalView />);
    });
    const search = screen.getByLabelText('Search documents') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(search, { target: { value: 'brown fox' } });
    });
    const explorer = screen.getByRole('complementary', { name: 'Document explorer' });
    expect(within(explorer).getByText('Alpha')).toBeTruthy();
    expect(within(explorer).queryByText('Beta')).toBeNull();
    // Highlight <mark> nodes split the snippet text, so assert on its content.
    expect(explorer.textContent).toMatch(/quick brown fox/i);
  });

  it('opens a wiki-link target from the reading preview and lists backlinks', async () => {
    const target = seedDoc({ title: 'Target Note', content: '# Target\nBody of target.' });
    const source = seedDoc({ title: 'Source Note', content: 'See [[Target Note]] for details.' });
    setPrefs({
      openTabIds: [source.id],
      activeDocId: source.id,
      mode: 'reading',
      rightPanelOpen: true,
      rightPanelTab: 'backlinks'
    });
    await act(async () => {
      render(<JournalView />);
    });
    const preview = document.querySelector('.jv-preview') as HTMLElement;
    const wiki = preview.querySelector('a[data-wikilink]') as HTMLAnchorElement;
    expect(wiki).toBeTruthy();
    expect(wiki.getAttribute('data-wikilink-status')).toBe('resolved');
    expect(wiki.getAttribute('data-wikilink')).toBe('Target Note');

    await act(async () => {
      fireEvent.click(wiki);
    });
    expect(screen.getByLabelText('Document title')).toHaveProperty('value', 'Target Note');
    // The right panel now shows Source Note as a backlink to Target Note.
    const panel = screen.getByRole('complementary', { name: 'Document details' });
    const backlink = within(panel).getByRole('button', { name: /Source Note/ });
    expect(backlink).toBeTruthy();
    await act(async () => {
      fireEvent.click(backlink);
    });
    expect(screen.getByLabelText('Document title')).toHaveProperty('value', 'Source Note');
  });

  it('edits frontmatter properties while preserving unknown fields', async () => {
    const doc = seedDoc({
      title: 'Properties note',
      content: '---\ntitle: Properties note\ntags:\n  - alpha\ncustomField: keep me\n---\nBody'
    });
    setPrefs({
      openTabIds: [doc.id],
      activeDocId: doc.id,
      mode: 'source',
      rightPanelOpen: true,
      rightPanelTab: 'properties'
    });
    await act(async () => {
      render(<JournalView />);
    });
    expect(S().journalDocuments[0].frontmatter?.customField).toBe('keep me');

    const panel = screen.getByRole('complementary', { name: 'Document details' });
    const customInput = within(panel).getByLabelText('customField') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(customInput, { target: { value: 'updated value' } });
      fireEvent.blur(customInput);
    });
    const updated = S().journalDocuments[0];
    expect(updated.frontmatter?.customField).toBe('updated value');
    expect(updated.frontmatter?.title).toBe('Properties note');
    expect(updated.content).toContain('customField: updated value');
  });
});

describe('JournalView – import and attachments entry points', () => {
  it('imports a Markdown file chosen in the import modal and opens it', async () => {
    await act(async () => {
      render(<JournalView />);
    });
    const topbar = document.querySelector('.jv-topbar') as HTMLElement;
    await act(async () => {
      fireEvent.click(within(topbar).getByRole('button', { name: /^Import$/i }));
    });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Import files into Journal')).toBeTruthy();

    const fileInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['# Imported Heading\n\nHello from disk.'], 'From Disk.md', {
      type: 'text/markdown',
      lastModified: Date.parse('2026-05-01T10:00:00.000Z')
    });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [file] } });
    });
    const importButton = within(dialog).getByRole('button', { name: /Import 1 file/i });
    await act(async () => {
      fireEvent.click(importButton);
    });
    await waitFor(() => {
      expect(S().journalDocuments).toHaveLength(1);
    });
    const imported = S().journalDocuments[0];
    expect(imported.content).toContain('# Imported Heading');
    expect(imported.content).toContain('Hello from disk.');
    expect(imported.importMetadata?.originalName).toBe('From Disk.md');
    expect(imported.sourceFormat).toBe('import-markdown');
    expect(screen.getByLabelText('Document title')).toHaveProperty('value', imported.title);
    expect(localStorage.getItem(JOURNAL_PREFS_KEY)).toContain(imported.id);
  });
});
