import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { NuqtaIcon, type IconName } from '../NuqtaIcon';
import { isTopmostOverlay, popOverlay, pushOverlay } from '../../lib/overlayStack';

export interface TimelineMenuAction {
  id: string;
  label: string;
  icon?: IconName;
  onSelect: () => void;
  disabled?: boolean;
  hint?: string;
}

export interface TimelineContextMenuProps {
  x: number;
  y: number;
  isAr: boolean;
  label: string;
  actions: TimelineMenuAction[];
  onClose: () => void;
}

const MENU_WIDTH = 238;
const MENU_PAD = 8;
const ITEM_H = 38;

/**
 * A portal-rendered context menu for the timeline.
 *
 * The canvas scrolls inside a clipped surface, so a menu rendered in the lane
 * would be cut off at the edge. It is positioned from the pointer and clamped to
 * the viewport, then focuses its first action so the keyboard can drive it.
 */
export const TimelineContextMenu: React.FC<TimelineContextMenuProps> = ({
  x,
  y,
  isAr,
  label,
  actions,
  onClose
}) => {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = menuRef.current;
    const token = pushOverlay(() => node);
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (!isTopmostOverlay(token, node)) return;
      event.preventDefault();
      onClose();
    };
    const onPointer = (event: PointerEvent) => {
      if (node && event.target instanceof Node && node.contains(event.target)) return;
      onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer, true);
      popOverlay(token);
    };
  }, [onClose]);

  if (typeof document === 'undefined') return null;

  const height = Math.min(actions.length * ITEM_H + MENU_PAD * 2 + 28, window.innerHeight - 16);
  const left = Math.max(8, Math.min(x, window.innerWidth - MENU_WIDTH - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - height - 8));

  return createPortal(
    <div
      ref={menuRef}
      className="tl-menu"
      style={{ left, top, width: MENU_WIDTH }}
      role="menu"
      aria-label={label}
      dir={isAr ? 'rtl' : 'ltr'}
    >
      <span className="tl-menu-caption">{label}</span>
      {actions.map((action) => (
        <button
          key={action.id}
          type="button"
          role="menuitem"
          className="tl-menu-item"
          disabled={action.disabled}
          title={action.hint}
          onClick={() => {
            if (action.disabled) return;
            action.onSelect();
            onClose();
          }}
        >
          {action.icon && <NuqtaIcon name={action.icon} className="w-3.5 h-3.5" />}
          <span>{action.label}</span>
        </button>
      ))}
    </div>,
    document.body
  );
};

export default TimelineContextMenu;
