import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { NuqtaIcon, type IconName } from '../NuqtaIcon';
import {
  ALIGN_MENU_IDS,
  BLOCK_MENU_IDS,
  HYBRID_COMMANDS,
  INSERT_MENU_IDS,
  INLINE_MENU_IDS,
  LIST_MENU_IDS,
  writingCommand,
  type WritingCommand
} from '../../lib/journal/writingCommands';
import type { JournalWritingToolsMode } from '../../lib/journal/prefs';

interface ToolbarProps {
  editor: Editor;
  isAr: boolean;
  mode: Exclude<JournalWritingToolsMode, 'slash'>;
  onRun: (command: WritingCommand) => void;
  onFind: () => void;
  onSave: () => void;
  findOpen: boolean;
}

const t = (isAr: boolean, en: string, ar: string) => (isAr ? ar : en);

export function commandTitle(command: WritingCommand, isAr: boolean): string {
  const label = isAr ? command.label.ar : command.label.en;
  return command.shortcut ? `${label} (${command.shortcut})` : label;
}

export const CommandGlyph: React.FC<{ command: WritingCommand; className?: string }> = ({ command, className = '' }) => {
  if (command.id === 'underline') {
    return <span className={`jv-command-glyph jv-command-glyph--underline ${className}`}>U</span>;
  }
  if (command.id.startsWith('heading')) {
    return (
      <span className={`jv-command-glyph jv-command-glyph--heading ${className}`}>
        <NuqtaIcon name={command.icon} className="w-3.5 h-3.5" />
        <span>{command.id.slice(-1)}</span>
      </span>
    );
  }
  return <NuqtaIcon name={command.icon} className={`w-3.5 h-3.5 ${className}`} />;
};

export const WritingCommandButton: React.FC<{
  command: WritingCommand;
  isAr: boolean;
  onRun: (command: WritingCommand) => void;
  active?: boolean;
  className?: string;
  label?: string;
  editor?: Editor;
}> = ({ command, isAr, onRun, active, className = '', label, editor }) => {
  const disabled = command.isEnabled && editor ? !command.isEnabled(editor) : false;
  return (
    <button
      type="button"
      className={`jv-btn jv-command-btn ${active ? 'is-active' : ''} ${className}`}
      aria-label={commandTitle(command, isAr)}
      aria-pressed={active ? true : undefined}
      title={commandTitle(command, isAr)}
      disabled={disabled}
      data-command-id={command.id}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onRun(command)}
    >
      <CommandGlyph command={command} />
      {label ? <span className="jv-command-label">{label}</span> : null}
    </button>
  );
};

const ToolbarMenu: React.FC<{
  label: string;
  icon: IconName;
  commands: readonly WritingCommand[];
  isAr: boolean;
  onRun: (command: WritingCommand) => void;
  editor: Editor;
  active?: boolean;
  triggerLabel?: string;
}> = ({ label, icon, commands, isAr, onRun, editor, active, triggerLabel }) => {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [panelLeft, setPanelLeft] = useState(0);
  const [panelAbove, setPanelAbove] = useState(false);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const trigger = triggerRef.current;
      const root = rootRef.current;
      if (!trigger || !root) return;
      const triggerRect = trigger.getBoundingClientRect();
      const rootRect = root.getBoundingClientRect();
      const viewportWidth = window.visualViewport?.width ?? window.innerWidth;
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
      const panelWidth = 232;
      const margin = 8;
      const minLeft = margin - rootRect.left;
      const maxLeft = viewportWidth - margin - panelWidth - rootRect.left;
      const preferred = viewportWidth - triggerRect.left - margin >= panelWidth
        ? triggerRect.left - rootRect.left
        : triggerRect.right - panelWidth - rootRect.left;
      setPanelLeft(Math.min(Math.max(preferred, minLeft), Math.max(minLeft, maxLeft)));
      setPanelAbove(triggerRect.bottom + 240 > viewportHeight);
    };
    place();
    window.addEventListener('resize', place);
    window.visualViewport?.addEventListener('resize', place);
    return () => {
      window.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('resize', place);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const first = itemRefs.current.find((item) => item && !item.disabled);
    first?.focus({ preventScroll: true });
  }, [open]);

  const close = (restore = false) => {
    setOpen(false);
    if (restore) triggerRef.current?.focus({ preventScroll: true });
  };

  const focusItem = (index: number) => {
    const items = itemRefs.current.filter((item): item is HTMLButtonElement => Boolean(item && !item.disabled));
    if (items.length === 0) return;
    const safe = ((index % items.length) + items.length) % items.length;
    items[safe].focus({ preventScroll: true });
  };

  const moveFocus = (delta: number) => {
    const items = itemRefs.current.filter((item): item is HTMLButtonElement => Boolean(item && !item.disabled));
    focusItem(items.indexOf(document.activeElement as HTMLButtonElement) + delta);
  };

  return (
    <div className={`jv-toolbar-menu ${open ? 'is-open' : ''}`} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`jv-btn jv-toolbar-menu-trigger ${active ? 'is-active' : ''}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title={label}
        data-toolbar-menu={label}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (!next) triggerRef.current?.focus({ preventScroll: true });
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setOpen(true);
          } else if (event.key === 'Escape') {
            close(true);
          }
        }}
      >
        <NuqtaIcon name={icon} className="w-3.5 h-3.5" />
        {triggerLabel ? <span className="jv-toolbar-menu-label">{triggerLabel}</span> : null}
        <NuqtaIcon name="chevronDown" className="jv-toolbar-menu-chevron w-3 h-3" />
      </button>
      {open && (
        <div
          className="jv-toolbar-menu-panel"
          id={menuId}
          role="menu"
          aria-label={label}
          data-placement={panelAbove ? 'above' : 'below'}
          style={{ left: panelLeft }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              close(true);
            } else if (event.key === 'ArrowDown') {
              event.preventDefault();
              moveFocus(1);
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              moveFocus(-1);
            } else if (event.key === 'Home') {
              event.preventDefault();
              focusItem(0);
            } else if (event.key === 'End') {
              event.preventDefault();
              const items = itemRefs.current.filter((item): item is HTMLButtonElement => Boolean(item && !item.disabled));
              focusItem(items.length - 1);
            }
          }}
        >
          {commands.map((command, index) => {
            const commandActive = command.isActive?.(editor) ?? false;
            const commandDisabled = command.isEnabled ? !command.isEnabled(editor) : false;
            return (
              <button
                key={command.id}
                ref={(node) => {
                  itemRefs.current[index] = node;
                }}
                type="button"
                role="menuitem"
                className={`jv-toolbar-menu-item ${commandActive ? 'is-active' : ''}`}
                disabled={commandDisabled}
                data-command-id={command.id}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onRun(command);
                  close();
                }}
              >
                <CommandGlyph command={command} />
                <span className="jv-toolbar-menu-item-label">{isAr ? command.label.ar : command.label.en}</span>
                {command.shortcut ? <kbd>{command.shortcut}</kbd> : null}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

function currentBlockLabel(editor: Editor, isAr: boolean): string {
  for (const level of [1, 2, 3] as const) {
    if (editor.isActive('heading', { level })) return isAr ? `عنوان ${level}` : `Heading ${level}`;
  }
  if (editor.isActive('blockquote')) return isAr ? 'اقتباس' : 'Quote';
  if (editor.isActive('codeBlock')) return isAr ? 'كتلة كود' : 'Code block';
  if (editor.isActive('bulletList')) return isAr ? 'قائمة نقطية' : 'Bulleted list';
  if (editor.isActive('orderedList')) return isAr ? 'قائمة مرقّمة' : 'Numbered list';
  if (editor.isActive('taskList')) return isAr ? 'قائمة مهام' : 'Task list';
  return isAr ? 'فقرة' : 'Paragraph';
}

function isAnyActive(editor: Editor, commands: readonly WritingCommand[]) {
  return commands.some((command) => command.isActive?.(editor));
}

function commandById(id: string): WritingCommand {
  const command = writingCommand(id);
  if (!command) throw new Error(`Unknown writing command: ${id}`);
  return command;
}

export const JournalWritingToolbar: React.FC<ToolbarProps> = ({ editor, isAr, mode, onRun, onFind, onSave, findOpen }) => {
  const blockCommands = BLOCK_MENU_IDS.map(commandById);
  const insertCommands = INSERT_MENU_IDS.map(commandById);
  const listCommands = LIST_MENU_IDS.map(commandById);
  const alignCommands = ALIGN_MENU_IDS.map(commandById);
  const inlineCommands = INLINE_MENU_IDS.map(commandById);

  if (mode === 'hybrid') {
    const hybrid = HYBRID_COMMANDS;
    return (
      <div className="jv-toolbar jv-writing-toolbar jv-writing-toolbar--hybrid" role="toolbar" aria-label={t(isAr, 'Writing tools', 'أدوات الكتابة')} data-toolbar-mode="hybrid">
        <ToolbarMenu
          label={t(isAr, 'Block type', 'نوع الفقرة')}
          icon="text"
          commands={blockCommands}
          isAr={isAr}
          onRun={onRun}
          editor={editor}
          active={isAnyActive(editor, blockCommands)}
          triggerLabel={currentBlockLabel(editor, isAr)}
        />
        <span className="jv-toolbar-sep" />
        {hybrid.map((command) => (
          <WritingCommandButton
            key={command.id}
            command={command}
            isAr={isAr}
            onRun={onRun}
            editor={editor}
            active={command.isActive?.(editor)}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="jv-toolbar jv-writing-toolbar jv-writing-toolbar--full" role="toolbar" aria-label={t(isAr, 'Writing tools', 'أدوات الكتابة')} data-toolbar-mode="always">
      <ToolbarMenu
        label={t(isAr, 'Block type', 'نوع الفقرة')}
        icon="text"
        commands={blockCommands}
        isAr={isAr}
        onRun={onRun}
        editor={editor}
        active={isAnyActive(editor, blockCommands)}
        triggerLabel={currentBlockLabel(editor, isAr)}
      />
      <span className="jv-toolbar-sep" />
      {inlineCommands.map((command) => (
        <WritingCommandButton
          key={command.id}
          command={command}
          isAr={isAr}
          onRun={onRun}
          editor={editor}
          active={command.isActive?.(editor)}
        />
      ))}
      <span className="jv-toolbar-sep" />
      <WritingCommandButton command={commandById('link')} isAr={isAr} onRun={onRun} editor={editor} active={editor.isActive('link')} />
      <ToolbarMenu
        label={t(isAr, 'Insert', 'إدراج')}
        icon="plus"
        commands={insertCommands}
        isAr={isAr}
        onRun={onRun}
        editor={editor}
      />
      <ToolbarMenu
        label={t(isAr, 'Lists', 'قوائم')}
        icon="list"
        commands={listCommands}
        isAr={isAr}
        onRun={onRun}
        editor={editor}
        active={isAnyActive(editor, listCommands)}
      />
      <ToolbarMenu
        label={t(isAr, 'Alignment', 'محاذاة')}
        icon="align-left"
        commands={alignCommands}
        isAr={isAr}
        onRun={onRun}
        editor={editor}
        active={isAnyActive(editor, alignCommands)}
      />
      <span className="jv-toolbar-spacer" />
      <WritingCommandButton command={commandById('undo')} isAr={isAr} onRun={onRun} editor={editor} active={false} />
      <WritingCommandButton command={commandById('redo')} isAr={isAr} onRun={onRun} editor={editor} active={false} />
      <button
        type="button"
        className={`jv-btn jv-command-btn ${findOpen ? 'is-active' : ''}`}
        aria-label={t(isAr, 'Find and replace (Ctrl+F)', 'بحث واستبدال (Ctrl+F)')}
        aria-pressed={findOpen || undefined}
        title={t(isAr, 'Find and replace (Ctrl+F)', 'بحث واستبدال (Ctrl+F)')}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onFind}
      >
        <NuqtaIcon name="search" className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        className="jv-btn jv-command-btn"
        aria-label={t(isAr, 'Save now (Ctrl+S)', 'حفظ الآن (Ctrl+S)')}
        title={t(isAr, 'Save now (Ctrl+S)', 'حفظ الآن (Ctrl+S)')}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onSave}
      >
        <NuqtaIcon name="save" className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
