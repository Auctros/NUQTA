import React, { forwardRef, useEffect, useRef } from 'react';
import { NuqtaIcon } from '../NuqtaIcon';
import { CommandGlyph } from './JournalWritingToolbar';
import {
  slashCommandsByCategory,
  type WritingCommand
} from '../../lib/journal/writingCommands';

export interface SlashMenuPlacement {
  left: number;
  top?: number;
  bottom?: number;
  maxHeight?: number;
  placement: 'above' | 'below';
}

interface SlashMenuProps {
  commands: readonly WritingCommand[];
  query: string;
  selectedIndex: number;
  isAr: boolean;
  placement: SlashMenuPlacement;
  onSelect: (command: WritingCommand) => void;
  onHover: (index: number) => void;
}

const t = (isAr: boolean, en: string, ar: string) => (isAr ? ar : en);

export const JournalSlashMenu = forwardRef<HTMLDivElement, SlashMenuProps>(function JournalSlashMenu(
  { commands, query, selectedIndex, isAr, placement, onSelect, onHover },
  ref
) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const groups = slashCommandsByCategory(commands);
  let optionIndex = 0;

  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>('[data-selected="true"]');
    active?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, query]);

  return (
    <div
      ref={ref}
      className="jv-slash-menu"
      role="listbox"
      aria-label={t(isAr, 'Insert block or command', 'إدراج كتلة أو أمر')}
      dir={isAr ? 'rtl' : 'ltr'}
      data-placement={placement.placement}
      style={{
        left: placement.left,
        top: placement.top,
        bottom: placement.bottom,
        maxHeight: placement.maxHeight
      }}
      onMouseDown={(event) => event.preventDefault()}
    >
      <div className="jv-slash-menu-head">
        <span className="jv-slash-menu-mark"><NuqtaIcon name="slash" className="w-3.5 h-3.5" /></span>
        <span className="jv-slash-menu-title">{t(isAr, 'Blocks & commands', 'كتل وأوامر')}</span>
        <span className="jv-slash-menu-query" dir="auto">{query ? `/${query}` : '/'}</span>
      </div>
      <div className="jv-slash-menu-list" ref={listRef}>
        {commands.length === 0 ? (
          <div className="jv-slash-empty" role="status">
            <NuqtaIcon name="search" className="w-4 h-4" />
            <span>{t(isAr, 'No matching commands', 'لا توجد أوامر مطابقة')}</span>
          </div>
        ) : (
          groups.map((group) => (
            <div className="jv-slash-group" key={group.category} role="group" aria-label={isAr ? group.label.ar : group.label.en}>
              <div className="jv-slash-group-label">{isAr ? group.label.ar : group.label.en}</div>
              {group.commands.map((command) => {
                const index = optionIndex;
                optionIndex += 1;
                const selected = index === selectedIndex;
                return (
                  <button
                    key={command.id}
                    id={`jv-slash-option-${command.id}`}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    data-selected={selected ? 'true' : 'false'}
                    data-command-id={command.id}
                    className={`jv-slash-option ${selected ? 'is-selected' : ''}`}
                    onMouseEnter={() => onHover(index)}
                    onClick={() => onSelect(command)}
                  >
                    <span className="jv-slash-option-icon"><CommandGlyph command={command} /></span>
                    <span className="jv-slash-option-copy">
                      <span className="jv-slash-option-label">{isAr ? command.label.ar : command.label.en}</span>
                      {command.description ? (
                        <span className="jv-slash-option-description">
                          {isAr ? command.description.ar : command.description.en}
                        </span>
                      ) : null}
                    </span>
                    {command.shortcut ? <kbd>{command.shortcut}</kbd> : null}
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>
      <div className="jv-slash-menu-foot">
        <span><kbd>↑</kbd><kbd>↓</kbd> {t(isAr, 'navigate', 'تنقّل')}</span>
        <span><kbd>Enter</kbd> {t(isAr, 'insert', 'إدراج')}</span>
        <span><kbd>Esc</kbd> {t(isAr, 'close', 'إغلاق')}</span>
      </div>
    </div>
  );
});
