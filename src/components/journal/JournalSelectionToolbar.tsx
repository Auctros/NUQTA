import React from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/core';
import { SELECTION_COMMANDS, type WritingCommand } from '../../lib/journal/writingCommands';
import { WritingCommandButton } from './JournalWritingToolbar';

export interface SelectionToolbarPlacement {
  left: number;
  top: number;
  placement: 'above' | 'below';
}

interface SelectionToolbarProps {
  editor: Editor;
  isAr: boolean;
  placement: SelectionToolbarPlacement;
  onRun: (command: WritingCommand) => void;
}

export const JournalSelectionToolbar: React.FC<SelectionToolbarProps> = ({ editor, isAr, placement, onRun }) => {
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="jv-selection-toolbar"
      role="toolbar"
      aria-label={isAr ? 'تنسيق النص المحدد' : 'Format selected text'}
      dir={isAr ? 'rtl' : 'ltr'}
      data-placement={placement.placement}
      style={{ left: placement.left, top: placement.top }}
      onMouseDown={(event) => event.preventDefault()}
    >
      {SELECTION_COMMANDS.map((command) => (
        <WritingCommandButton
          key={command.id}
          command={command}
          isAr={isAr}
          editor={editor}
          active={command.isActive?.(editor)}
          onRun={onRun}
        />
      ))}
    </div>,
    document.body
  );
};
