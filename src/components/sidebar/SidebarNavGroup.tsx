import React, { useCallback, useEffect, useRef, useState } from 'react';
import { NuqtaIcon, IconName } from '../NuqtaIcon';
import { MovingHighlight, useMovingHighlight } from '../motion/MovingHighlight';

export type SidebarNavItem<T extends string = string> = {
  id: T;
  label: string;
  shortLabel?: string;
  icon: IconName;
  count?: number;
};

type SidebarNavGroupProps<T extends string> = {
  /** Stable group id; names the disclosure panel and the persisted expanded flag. */
  groupId?: string;
  /** Group heading. Omitted for a headerless group (the single home destination). */
  label?: string;
  items: SidebarNavItem<T>[];
  activeId: T;
  onNavigate: (id: T) => void;
  /** Id of the tooltip currently shown in the collapsed rail, if any. */
  tooltipId: string | null;
  onShowTooltip: (
    e: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>,
    id: string,
    label: string,
    badge?: string
  ) => void;
  onHideTooltip: () => void;
  /** Set with `onToggleExpanded` to turn the heading into a disclosure control. */
  expanded?: boolean;
  onToggleExpanded?: () => void;
  /** Icon-rail mode: no headings, no indentation, every destination stays reachable. */
  collapsed?: boolean;
};

/**
 * One highlight surface travels between the items of a group instead of each
 * item painting its own hover. It follows the pointer *and* keyboard focus, so
 * tabbing through the rail reads the same as pointing at it.
 *
 * The highlight is a decorative layer: it never receives the click, never
 * carries `aria-current`, and navigation still runs through the real buttons
 * beneath it. The active destination keeps its own persistent styling, so
 * "where hover is" and "where I am" stay separately legible.
 *
 * A group is one disclosure level: its heading expands or collapses the
 * destinations beneath it, and those destinations are the same pages the flat
 * rail listed. The tree models navigation only — never tasks, habits or folders.
 */
export function SidebarNavGroup<T extends string>({
  groupId,
  label,
  items,
  activeId,
  onNavigate,
  tooltipId,
  onShowTooltip,
  onHideTooltip,
  expanded,
  onToggleExpanded,
  collapsed = false
}: SidebarNavGroupProps<T>) {
  const navRef = useRef<HTMLElement | null>(null);
  const [hoveredIndex, setHoveredIndex] = useState(-1);
  const [focusedIndex, setFocusedIndex] = useState(-1);

  const collapsible = typeof expanded === 'boolean' && typeof onToggleExpanded === 'function';
  // A collapsed icon rail has no room for headings, so every destination stays
  // rendered there and the rail's own tooltips carry the labels.
  const showItems = collapsed || !collapsible || expanded;
  const containsActive = items.some((item) => item.id === activeId);
  const panelId = groupId ? `sidebar-group-${groupId}` : undefined;

  // Reveal a branch when navigation moves into it, but never on mount: a group
  // the person collapsed must stay collapsed across reloads.
  const previousActive = useRef(activeId);
  useEffect(() => {
    const moved = previousActive.current !== activeId;
    previousActive.current = activeId;
    if (!moved || collapsed || !collapsible || expanded) return;
    if (items.some((item) => item.id === activeId)) onToggleExpanded?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  // Focus wins over hover: with the keyboard in use, the row the user is on is
  // the one the highlight must explain, even if the mouse rests elsewhere.
  const activeIndex = focusedIndex >= 0 ? focusedIndex : hoveredIndex;

  const highlightRect = useMovingHighlight({
    containerRef: navRef,
    activeIndex,
    itemSelector: '[data-sidebar-nav="true"]'
  });

  const clearFocus = useCallback(() => setFocusedIndex(-1), []);

  return (
    <div className="nav-group">
      {collapsible && !collapsed && (
        <button
          type="button"
          className={`nav-group-toggle ${containsActive && !expanded ? 'is-active-branch' : ''}`}
          data-nav-group={groupId}
          aria-expanded={expanded}
          aria-controls={expanded ? panelId : undefined}
          onClick={onToggleExpanded}
        >
          <span className="nav-group-label">{label}</span>
          {containsActive && !expanded && <span className="nav-group-active-dot" aria-hidden="true" />}
          <NuqtaIcon name="chevronRight" className="nav-group-chevron w-3.5 h-3.5" />
        </button>
      )}

      {!collapsible && label && (
        <div className="nav-label">
          <span>{label}</span>
        </div>
      )}

      {(collapsible || showItems) && (
        <div
          className={`nav-disclosure ${collapsible ? 'is-collapsible' : ''}`}
          data-expanded={showItems}
          aria-hidden={collapsible && !showItems ? true : undefined}
          inert={collapsible && !showItems ? true : undefined}
        >
          <div className="nav-disclosure-inner">
            <nav
              id={panelId}
              className={`primary-nav relative ${label ? 'nav-children' : ''}`}
              aria-label={label ?? items[0]?.label ?? 'Navigation'}
              ref={navRef}
              onMouseLeave={() => setHoveredIndex(-1)}
              onBlur={(e) => {
                if (!navRef.current?.contains(e.relatedTarget as Node | null)) clearFocus();
              }}
            >
          <MovingHighlight rect={highlightRect} className="nav-hover-highlight" preset="bouncy" />
          {items.map((item, index) => {
            const isActive = activeId === item.id;
            const badgeText = item.count !== undefined && item.count > 0 ? String(item.count) : undefined;
            return (
              <button
                type="button"
                key={item.id}
                data-sidebar-nav="true"
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                aria-describedby={!isActive && tooltipId === item.id ? `sidebar-tip-${item.id}` : undefined}
                onClick={() => {
                  onHideTooltip();
                  onNavigate(item.id);
                }}
                onMouseEnter={(e) => {
                  setHoveredIndex(index);
                  if (!isActive) onShowTooltip(e, item.id, item.label, badgeText);
                }}
                onMouseLeave={onHideTooltip}
                onFocus={(e) => {
                  setFocusedIndex(index);
                  if (!isActive) onShowTooltip(e, item.id, item.label, badgeText);
                }}
                onBlur={onHideTooltip}
                className={`nav-item ${isActive ? 'active' : ''}`}
              >
                <span className="nav-icon" aria-hidden="true">
                  <NuqtaIcon name={item.icon} className="w-4 h-4" />
                </span>
                <span className="nav-item-label truncate flex-1">{item.label}</span>
                {item.count !== undefined && item.count > 0 && (
                  <span className="nav-trailing tabular-nums">{item.count}</span>
                )}
                {isActive && (
                  <span className="nav-active-mini-label" aria-hidden="true">
                    {item.shortLabel ?? item.label}
                  </span>
                )}
              </button>
            );
            })}
            </nav>
          </div>
        </div>
      )}
    </div>
  );
}
