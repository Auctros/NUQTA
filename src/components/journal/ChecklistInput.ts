import { Extension, InputRule } from '@tiptap/core';

/**
 * Markdown-style checklist input. Tiptap's task-list extension parses and
 * serializes `- [ ]` but does not ship an input rule, so typing the marker
 * would otherwise leave literal brackets inside a bullet. Handles both a
 * fresh paragraph (`[ ] `) and a bullet item (`- [ ] `).
 */
export const ChecklistInput = Extension.create({
  name: 'checklistInput',

  addInputRules() {
    return [
      new InputRule({
        find: /^\s*(?:[-*+]\s+)?\[([ xX])\]\s$/,
        handler: ({ range, chain, match }) => {
          const checked = (match[1] || '').toLowerCase() === 'x';
          chain().deleteRange(range).toggleTaskList().updateAttributes('taskItem', { checked }).run();
        }
      })
    ];
  }
});
