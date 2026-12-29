import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Editor } from '@tiptap/core';
import { createJournalExtensions } from '../src/components/journal/editorExtensions';
import { JournalSelectionToolbar } from '../src/components/journal/JournalSelectionToolbar';

let editor: Editor | null = null;

afterEach(() => {
  editor?.destroy();
  editor = null;
});

describe('journal selection toolbar', () => {
  it('renders inline commands in a portalled toolbar and reports the chosen command', () => {
    editor = new Editor({ extensions: createJournalExtensions(false), content: 'Selected text', contentType: 'markdown' });
    const chosen: string[] = [];
    render(
      <JournalSelectionToolbar
        editor={editor}
        isAr={false}
        placement={{ left: 120, top: 80, placement: 'above' }}
        onRun={(command) => chosen.push(command.id)}
      />
    );
    const toolbar = screen.getByRole('toolbar', { name: 'Format selected text' });
    expect(toolbar.getAttribute('data-placement')).toBe('above');
    expect((toolbar as HTMLElement).style.left).toBe('120px');
    expect((toolbar as HTMLElement).style.top).toBe('80px');
    fireEvent.click(screen.getByRole('button', { name: /^Bold/ }));
    expect(chosen).toEqual(['bold']);
  });

  it('localises its accessible name in Arabic', () => {
    editor = new Editor({ extensions: createJournalExtensions(true), content: 'نص', contentType: 'markdown' });
    render(
      <JournalSelectionToolbar
        editor={editor}
        isAr
        placement={{ left: 100, top: 60, placement: 'below' }}
        onRun={() => {}}
      />
    );
    expect(screen.getByRole('toolbar', { name: 'تنسيق النص المحدد' })).toBeTruthy();
  });
});
