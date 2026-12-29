import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { createJournalExtensions } from '../src/components/journal/editorExtensions';
import {
  BLOCK_MENU_IDS,
  HYBRID_COMMANDS,
  SELECTION_COMMANDS,
  SLASH_COMMANDS,
  nextCommandIndex,
  orderSlashCommands,
  searchWritingCommands,
  writingCommand
} from '../src/lib/journal/writingCommands';
import { detectSlashCommand, selectionIsInline } from '../src/lib/journal/slashCommands';

function makeEditor(markdown: string) {
  return new Editor({
    extensions: createJournalExtensions(false),
    content: markdown,
    contentType: 'markdown'
  });
}

function placeAtEnd(editor: Editor) {
  editor.commands.setTextSelection(editor.state.doc.content.size - 1);
}

describe('writing command registry', () => {
  it('finds commands by English label, Arabic label and aliases', () => {
    expect(searchWritingCommands('heading').map((command) => command.id)).toEqual(
      expect.arrayContaining(['heading1', 'heading2', 'heading3'])
    );
    expect(searchWritingCommands('عنوان').map((command) => command.id)).toEqual(
      expect.arrayContaining(['heading1', 'heading2', 'heading3'])
    );
    expect(searchWritingCommands('checklist')[0]?.id).toBe('taskList');
    expect(searchWritingCommands('zzzzzz')).toEqual([]);
  });

  it('orders the slash menu by category and wraps keyboard selection', () => {
    const ordered = orderSlashCommands();
    expect(ordered.length).toBe(SLASH_COMMANDS.length);
    expect(ordered[0].id).toBe('paragraph');
    expect(ordered[ordered.length - 1].category).toBe('journal');
    expect(nextCommandIndex(0, 4, -1)).toBe(3);
    expect(nextCommandIndex(3, 4, 1)).toBe(0);
    expect(nextCommandIndex(0, 0, 1)).toBe(0);
  });

  it('keeps the permanent, hybrid and selection toolbars on real commands', () => {
    expect(BLOCK_MENU_IDS.every((id) => writingCommand(id))).toBe(true);
    expect(HYBRID_COMMANDS.length).toBeGreaterThan(0);
    expect(SELECTION_COMMANDS.length).toBeGreaterThan(0);
    expect(writingCommand('missing-command')).toBeUndefined();
  });
});

describe('slash command detection', () => {
  it('detects an empty slash at the caret', () => {
    const editor = makeEditor('/');
    placeAtEnd(editor);
    expect(detectSlashCommand(editor)).toEqual({ from: 1, to: 2, query: '' });
    editor.destroy();
  });

  it('detects a query after the slash and supports Arabic labels', () => {
    const editor = makeEditor('/عنوان');
    placeAtEnd(editor);
    const context = detectSlashCommand(editor);
    expect(context?.query).toBe('عنوان');
    expect(context?.from).toBe(1);
    editor.destroy();
  });

  it('does not open inside URLs, fractions, code or a non-empty selection', () => {
    const url = makeEditor('https://example.com');
    placeAtEnd(url);
    expect(detectSlashCommand(url)).toBeNull();
    url.destroy();

    const fraction = makeEditor('and/or');
    placeAtEnd(fraction);
    expect(detectSlashCommand(fraction)).toBeNull();
    fraction.destroy();

    const code = makeEditor('```\n/\n```');
    code.commands.setTextSelection(4);
    expect(detectSlashCommand(code)).toBeNull();
    code.destroy();

    const selected = makeEditor('Hello /head');
    selected.commands.setTextSelection({ from: 1, to: 4 });
    expect(detectSlashCommand(selected)).toBeNull();
    selected.destroy();
  });

  it('only offers the selection toolbar for inline text selections', () => {
    const editor = makeEditor('Hello world');
    editor.commands.setTextSelection({ from: 1, to: 6 });
    expect(selectionIsInline(editor)).toBe(true);
    editor.commands.setTextSelection({ from: 1, to: 1 });
    expect(selectionIsInline(editor)).toBe(false);
    editor.destroy();
  });
});
