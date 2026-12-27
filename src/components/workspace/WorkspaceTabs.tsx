import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { NuqtaIcon, type IconName } from '../NuqtaIcon';
import { dialogs } from '../ui/dialogController';
import { isTopmostOverlay, popOverlay, pushOverlay } from '../../lib/overlayStack';
import {
  addWorkspaceTab,
  closeAllWorkspaceTabs,
  closeOtherWorkspaceTabs,
  closeTab,
  closeTabsToRight,
  closeWorkspaceTab,
  closeWorkspaceTabsToRight,
  cycleTab,
  readWorkspaceTabs,
  reorderWorkspaceTabs,
  useWorkspaceTabs,
  workspacePanelId,
  workspaceTabButtonId,
  type WorkspacePage
} from '../../lib/workspaceTabs';
import { workspaceTabHasUnsavedWork } from '../../lib/workspaceTabGuards';

export interface WorkspaceTabsProps {
  pages: WorkspacePage[];
  activeId: string;
  isAr: boolean;
  onNavigate: (pageId: string) => void;
}

interface MenuPosition {
  x: number;
  y: number;
  id: string;
}

interface PopoverProps {
  x: number;
  y: number;
  isAr: boolean;
  label: string;
  className?: string;
  onClose: () => void;
  children: React.ReactNode;
}

/** A portal popover that participates in the shared overlay stack. */
const TabsPopover: React.FC<PopoverProps> = ({ x, y, isAr, label, className, onClose, children }) => {
  const nodeRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const node = nodeRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const pad = 8;
    setPosition({
      left: Math.max(pad, Math.min(x, window.innerWidth - rect.width - pad)),
      top: Math.max(pad, Math.min(y, window.innerHeight - rect.height - pad))
    });
  }, [x, y]);

  useEffect(() => {
    const node = nodeRef.current;
    const token = pushOverlay(() => node);
    node?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (!isTopmostOverlay(token, node)) return;
      event.preventDefault();
      onClose();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (node && event.target instanceof Node && node.contains(event.target)) return;
      onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
      popOverlay(token);
    };
  }, [onClose]);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={nodeRef}
      className={`workspace-tabs-popover ${className ?? ''}`}
      style={{ left: position.left, top: position.top }}
      role="menu"
      aria-label={label}
      dir={isAr ? 'rtl' : 'ltr'}
    >
      {children}
    </div>,
    document.body
  );
};

const WorkspaceTabsComponent: React.FC<WorkspaceTabsProps> = ({ pages, activeId, isAr, onNavigate }) => {
  const state = useWorkspaceTabs();
  const [menu, setMenu] = useState<MenuPosition | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropId, setDropId] = useState<string | null>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const tabStripRef = useRef<HTMLDivElement>(null);
  const menuReturnRef = useRef<HTMLButtonElement | null>(null);
  const pagesById = useMemo(() => new Map(pages.map((page) => [page.id, page])), [pages]);

  const tabs = state.tabs.length ? state.tabs : [activeId];
  const labelFor = (id: string) => pagesById.get(id)?.label ?? id;
  const iconFor = (id: string): IconName => pagesById.get(id)?.icon ?? 'square';

  const revealActiveTab = useCallback(() => {
    const strip = tabStripRef.current;
    const tab = document.querySelector<HTMLElement>('.workspace-tab.is-active');
    if (!strip || !tab) return;
    const stripRect = strip.getBoundingClientRect();
    const tabRect = tab.getBoundingClientRect();
    const margin = 6;
    // Keep the page still and move only the strip. `scrollIntoView({inline:'nearest'})`
    // leaves an RTL tab clipped against the inline-start edge in Chromium.
    const pastStart = stripRect.left + margin - tabRect.left;
    if (pastStart > 0) strip.scrollLeft -= pastStart;
    const pastEnd = tabRect.right + margin - stripRect.right;
    if (pastEnd > 0) strip.scrollLeft += pastEnd;
  }, []);

  useEffect(() => {
    revealActiveTab();
    window.addEventListener('resize', revealActiveTab);
    return () => window.removeEventListener('resize', revealActiveTab);
  }, [revealActiveTab, activeId, tabs.length, isAr]);

  const focusTab = useCallback((id: string) => {
    window.setTimeout(() => {
      document.getElementById(workspaceTabButtonId(id))?.focus({ preventScroll: true });
    }, 0);
  }, []);

  const confirmClose = useCallback(
    async (ids: string[]) => {
      const dirty = ids.filter((id) => workspaceTabHasUnsavedWork(id));
      if (dirty.length === 0) return true;
      return dialogs.confirm({
        title: dirty.length > 1
          ? (isAr ? 'إغلاق تبويبات بها عمل غير محفوظ؟' : 'Close tabs with unsaved work?')
          : (isAr ? 'إغلاق تبويب به عمل غير محفوظ؟' : 'Close a tab with unsaved work?'),
        description: dirty.length > 1
          ? (isAr
              ? 'سيتم فقدان المسودات أو التغييرات غير المحفوظة في هذه التبويبات.'
              : 'The drafts or unsaved changes in these tabs will be lost.')
          : (isAr
              ? 'سيتم فقدان المسودة أو التغييرات غير المحفوظة في هذا التبويب.'
              : 'The draft or unsaved changes in this tab will be lost.'),
        confirmLabel: isAr ? 'إغلاق' : 'Close tab',
        cancelLabel: isAr ? 'إبقاء' : 'Keep open',
        tone: 'warning',
        icon: 'alert'
      });
    },
    [isAr]
  );

  const closeOne = useCallback(
    async (id: string) => {
      if (!(await confirmClose([id]))) return;
      const before = readWorkspaceTabs();
      const next = closeTab(before.tabs, id, before.activeId);
      closeWorkspaceTab(id);
      if (id === activeId) {
        onNavigate(next.activeId ?? 'today');
      }
      if (next.activeId) focusTab(next.activeId);
    },
    [activeId, confirmClose, focusTab, onNavigate]
  );

  const closeOthers = useCallback(
    async (id: string) => {
      const others = readWorkspaceTabs().tabs.filter((tab) => tab !== id);
      if (!(await confirmClose(others))) return;
      closeOtherWorkspaceTabs(id);
      if (activeId !== id) onNavigate(id);
      focusTab(id);
    },
    [activeId, confirmClose, focusTab, onNavigate]
  );

  const closeRight = useCallback(
    async (id: string) => {
      const before = readWorkspaceTabs();
      const index = before.tabs.indexOf(id);
      if (index < 0) return;
      const removed = before.tabs.slice(index + 1);
      if (!(await confirmClose(removed))) return;
      const next = closeTabsToRight(before.tabs, id, before.activeId);
      closeWorkspaceTabsToRight(id);
      if (activeId !== next.activeId && next.activeId) onNavigate(next.activeId);
      else if (!next.activeId) onNavigate('today');
    },
    [activeId, confirmClose, onNavigate]
  );

  const closeAll = useCallback(async () => {
    const ids = readWorkspaceTabs().tabs;
    if (!(await confirmClose(ids))) return;
    closeAllWorkspaceTabs();
    onNavigate('today');
  }, [confirmClose, onNavigate]);

  const selectTab = useCallback(
    (id: string) => {
      setMenu(null);
      if (id !== activeId) onNavigate(id);
    },
    [activeId, onNavigate]
  );

  const moveTab = useCallback(
    (id: string, delta: number) => {
      const current = readWorkspaceTabs().tabs;
      const index = current.indexOf(id);
      const target = current[index + delta];
      if (index < 0 || !target) return;
      reorderWorkspaceTabs(id, target);
      focusTab(id);
    },
    [focusTab]
  );

  const openAddPage = useCallback(
    (id: string) => {
      addWorkspaceTab(id);
      setAddOpen(false);
      addButtonRef.current?.focus({ preventScroll: true });
      onNavigate(id);
    },
    [onNavigate]
  );

  // Ctrl/Cmd+Tab cycles tabs and Ctrl/Cmd+W closes the current one. Typing in any
  // editor keeps the key: dispatches from an input must never close a workspace.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey) return;
      if (!(event.ctrlKey || event.metaKey)) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      const editable =
        !!target &&
        ((!!tag && ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) || target.isContentEditable);
      if (editable) return;
      if (document.querySelector('[aria-modal="true"]')) return;

      if (event.key === 'Tab') {
        event.preventDefault();
        const next = cycleTab(tabs, activeId, event.shiftKey ? -1 : 1);
        if (next && next !== activeId) {
          onNavigate(next);
          focusTab(next);
        }
        return;
      }
      if ((event.key === 'w' || event.key === 'W') && !event.shiftKey) {
        event.preventDefault();
        void closeOne(activeId);
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [activeId, closeOne, focusTab, onNavigate, tabs]);

  const openContextMenu = (event: React.MouseEvent<HTMLElement>, id: string) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    menuReturnRef.current = event.currentTarget.querySelector<HTMLButtonElement>('[role="tab"]') ?? null;
    setMenu({ x: event.clientX || rect.left, y: event.clientY || rect.bottom, id });
  };

  const closeContextMenu = useCallback(() => {
    setMenu(null);
    const opener = menuReturnRef.current;
    menuReturnRef.current = null;
    opener?.focus({ preventScroll: true });
  }, []);

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    let nextIndex = index;
    if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = tabs.length - 1;
    else {
      const direction = isAr ? -1 : 1;
      const delta = event.key === 'ArrowRight' ? direction : -direction;
      nextIndex = (index + delta + tabs.length) % tabs.length;
    }
    const next = tabs[nextIndex];
    if (!next) return;
    focusTab(next);
    onNavigate(next);
  };

  const menuPage = menu ? pagesById.get(menu.id) : undefined;
  const menuIndex = menu ? tabs.indexOf(menu.id) : -1;
  const hasOthers = tabs.length > 1;
  const hasRight = menuIndex >= 0 && menuIndex < tabs.length - 1;
  const canMoveEarlier = menuIndex > 0;
  const canMoveLater = menuIndex >= 0 && menuIndex < tabs.length - 1;

  return (
    <div className="workspace-tabs" data-workspace-tabs="true" dir={isAr ? 'rtl' : 'ltr'}>
      <div
        className="workspace-tabs-strip"
        role="tablist"
        aria-label={isAr ? 'تبويبات مساحة العمل' : 'Workspace tabs'}
        ref={tabStripRef}
      >
        {tabs.map((id, index) => {
          const active = id === activeId;
          const page = pagesById.get(id);
          return (
            <div
              key={id}
              className={`workspace-tab${active ? ' is-active' : ''}${draggingId === id ? ' is-dragging' : ''}${dropId === id && draggingId !== id ? ' is-drop-target' : ''}`}
              draggable
              onDragStart={(event) => {
                setDraggingId(id);
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', id);
              }}
              onDragOver={(event) => {
                if (!draggingId || draggingId === id) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                setDropId(id);
              }}
              onDragLeave={() => setDropId((current) => (current === id ? null : current))}
              onDrop={(event) => {
                event.preventDefault();
                if (draggingId && draggingId !== id) reorderWorkspaceTabs(draggingId, id);
                setDraggingId(null);
                setDropId(null);
              }}
              onDragEnd={() => {
                setDraggingId(null);
                setDropId(null);
              }}
              onAuxClick={(event) => {
                if (event.button !== 1) return;
                event.preventDefault();
                void closeOne(id);
              }}
              onContextMenu={(event) => openContextMenu(event, id)}
              onDoubleClick={() => {
                if (!active) selectTab(id);
              }}
            >
              <button
                id={workspaceTabButtonId(id)}
                type="button"
                role="tab"
                className="workspace-tab-button"
                aria-selected={active}
                aria-controls={workspacePanelId(id)}
                tabIndex={active ? 0 : -1}
                title={page?.label ?? id}
                onClick={() => selectTab(id)}
                onKeyDown={(event) => onTabKeyDown(event, index)}
              >
                <NuqtaIcon name={iconFor(id)} className="workspace-tab-icon" />
                <span className="workspace-tab-label">{labelFor(id)}</span>
              </button>
              <button
                type="button"
                className="workspace-tab-close"
                aria-label={isAr ? `إغلاق ${labelFor(id)}` : `Close ${labelFor(id)}`}
                title={isAr ? 'إغلاق التبويب' : 'Close tab'}
                onPointerDown={(event) => {
                  // Keep a draft's focus until the guard has decided whether the
                  // tab can close; blurring first would auto-commit or cancel it.
                  event.preventDefault();
                }}
                onClick={(event) => {
                  event.stopPropagation();
                  void closeOne(id);
                }}
              >
                <NuqtaIcon name="close" className="w-2.5 h-2.5" />
              </button>
            </div>
          );
        })}
      </div>

      <button
        ref={addButtonRef}
        type="button"
        className="workspace-tabs-add"
        aria-label={isAr ? 'فتح صفحة في تبويب جديد' : 'Open a page in a new tab'}
        title={isAr ? 'فتح صفحة' : 'Open a page'}
        aria-expanded={addOpen}
        aria-haspopup="menu"
        onClick={() => setAddOpen((open) => !open)}
      >
        <NuqtaIcon name="plus" className="w-3.5 h-3.5" />
      </button>

      {menu && menuPage && (
        <TabsPopover
          x={menu.x}
          y={menu.y}
          isAr={isAr}
          label={isAr ? `إجراءات ${menuPage.label}` : `${menuPage.label} tab actions`}
          className="workspace-tabs-context"
          onClose={closeContextMenu}
        >
          <span className="workspace-tabs-popover-caption">{menuPage.label}</span>
          <button
            type="button"
            role="menuitem"
            className="workspace-tabs-menu-item"
            disabled={!canMoveEarlier}
            onClick={() => {
              closeContextMenu();
              moveTab(menu.id, -1);
            }}
          >
            {isAr ? 'نقل التبويب سابقًا' : 'Move tab earlier'}
          </button>
          <button
            type="button"
            role="menuitem"
            className="workspace-tabs-menu-item"
            disabled={!canMoveLater}
            onClick={() => {
              closeContextMenu();
              moveTab(menu.id, 1);
            }}
          >
            {isAr ? 'نقل التبويب لاحقًا' : 'Move tab later'}
          </button>
          <span className="workspace-tabs-menu-separator" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="workspace-tabs-menu-item"
            onClick={() => {
              closeContextMenu();
              void closeOne(menu.id);
            }}
          >
            {isAr ? 'إغلاق التبويب' : 'Close tab'}
          </button>
          <button
            type="button"
            role="menuitem"
            className="workspace-tabs-menu-item"
            disabled={!hasOthers}
            onClick={() => {
              closeContextMenu();
              void closeOthers(menu.id);
            }}
          >
            {isAr ? 'إغلاق التبويبات الأخرى' : 'Close other tabs'}
          </button>
          <button
            type="button"
            role="menuitem"
            className="workspace-tabs-menu-item"
            disabled={!hasRight}
            onClick={() => {
              closeContextMenu();
              void closeRight(menu.id);
            }}
          >
            {isAr ? 'إغلاق التبويبات إلى اليمين' : 'Close tabs to the right'}
          </button>
          <button
            type="button"
            role="menuitem"
            className="workspace-tabs-menu-item"
            onClick={() => {
              closeContextMenu();
              void closeAll();
            }}
          >
            {isAr ? 'إغلاق كل التبويبات' : 'Close all tabs'}
          </button>
        </TabsPopover>
      )}

      {addOpen && (
        <TabsPopover
          x={addButtonRef.current ? addButtonRef.current.getBoundingClientRect().left : 16}
          y={addButtonRef.current ? addButtonRef.current.getBoundingClientRect().bottom + 6 : 80}
          isAr={isAr}
          label={isAr ? 'الصفحات المتاحة' : 'Available pages'}
          className="workspace-tabs-add-menu"
          onClose={() => {
            setAddOpen(false);
            addButtonRef.current?.focus({ preventScroll: true });
          }}
        >
          <span className="workspace-tabs-popover-caption">
            {isAr ? 'فتح صفحة' : 'Open a page'}
          </span>
          <div className="workspace-tabs-add-list">
            {pages.map((page) => {
              const open = tabs.includes(page.id);
              return (
                <button
                  key={page.id}
                  type="button"
                  role="menuitem"
                  className={`workspace-tabs-add-item${open ? ' is-open' : ''}`}
                  aria-current={page.id === activeId ? 'page' : undefined}
                  onClick={() => openAddPage(page.id)}
                >
                  <NuqtaIcon name={page.icon} className="w-3.5 h-3.5" />
                  <span className="workspace-tabs-add-label">{page.label}</span>
                  <span className="workspace-tabs-add-group">{page.group}</span>
                  {open && <span className="workspace-tabs-add-open">{isAr ? 'مفتوحة' : 'Open'}</span>}
                </button>
              );
            })}
          </div>
        </TabsPopover>
      )}
    </div>
  );
};

export const WorkspaceTabs = React.memo(WorkspaceTabsComponent);
export default WorkspaceTabs;
