import type { Editor } from '@tiptap/core';
import type { TextRange } from './writingCommands';

export interface SlashCommandContext extends TextRange {
  query: string;
}

const SLASH_QUERY_MAX = 32;

/**
 * A slash command starts only at the beginning of a text block or after
 * whitespace. That keeps URLs (`https://`), fractions (`and/or`) and ordinary
 * prose from opening the menu. Code blocks and inline code are deliberately
 * excluded: a slash there belongs to the code.
 */
export function detectSlashCommand(editor: Editor): SlashCommandContext | null {
  const { state } = editor;
  const { selection } = state;
  if (!selection.empty) return null;

  const { $from } = selection;
  if ($from.parent.type.spec.code || $from.parent.type.name === 'codeBlock') return null;
  if ($from.marks().some((mark) => mark.type.name === 'code' || mark.type.name === 'link')) return null;

  const before = $from.parent.textBetween(0, $from.parentOffset, '\0', '\0');
  const match = /(?:^|[\s\u00a0])\/([^\s/]*)$/.exec(before);
  if (!match) return null;
  const query = match[1] ?? '';
  if (query.length > SLASH_QUERY_MAX) return null;

  const slashAt = before.lastIndexOf('/');
  if (slashAt < 0) return null;
  return {
    from: $from.start() + slashAt,
    to: $from.pos,
    query
  };
}

export function selectionIsInline(editor: Editor): boolean {
  const { selection } = editor.state;
  if (selection.empty) return false;
  const { $from, $to } = selection;
  // Node selections (images, tables) are not text selections; the image
  // inspector owns those instead of the inline formatting toolbar.
  if ('node' in selection && selection.node) return false;
  return (
    $from.parent.type.name !== 'codeBlock' &&
    $to.parent.type.name !== 'codeBlock' &&
    !editor.isActive('image')
  );
}
