import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isTopmostOverlay, popOverlay, pushOverlay } from '../../lib/overlayStack';
import { useReducedMotion } from '../../lib/motion';

/* ============================================================
   NUQTA — create menu
   ------------------------------------------------------------
   Reference: uselayouts.com "Create Menu".

   The sidebar's Quick Capture button used to do one thing: open Tasks. That is
   the wrong shape for a "create" affordance — the app supports tasks, habits,
   goals, projects, spending and journal entries, and the person had to know
   which screen owned each one before they could start.

   This is a real menu over those flows. Every option dispatches the same
   `nuqta:create` event the owning view already listens for, so an item never
   pretends to create something the view cannot.

   Behaviour the spec asks for:
   - opens from the keyboard (`C`, or the standard menu keys) and closes on
     Escape / outside pointer / focus leaving the menu;
   - roving focus with Up/Down/Home/End, and type-ahead is left to the browser's
     own focus order because the list is short;
   - anchored to the trigger, flipping above it when there is no room below;
   - under reduced motion the popover appears without the scale transition.
   ============================================================ */

export type CreateKind = 'task' | 'habit' | 'goal' | 'project' | 'expense' | 'journal';

export interface CreateMenuOption {
  kind: CreateKind;
  label: string;
  hint?: string;
  icon: React.ReactNode;
}

export const CREATE_EVENT = 'nuqta:create';

/** Dispatch the event a view listens for. Kept here so the contract has one home. */
export function requestCreate(kind: CreateKind): void {
  window.dispatchEvent(new CustomEvent<CreateKind>(CREATE_EVENT, { detail: kind }));
}

/**
 * Run `onRequest` when the create menu asks for this kind. The listener is
 * re-bound only when the kind or the handler changes, so a view can pass an
 * inline arrow without re-subscribing on every render.
 */
export function useCreateIntent(kind: CreateKind, onRequest: () => void): void {
  const handlerRef = useRef(onRequest);
  handlerRef.current = onRequest;

  useEffect(() => {
    const onEvent = (event: Event) => {
      if ((event as CustomEvent<CreateKind>).detail !== kind) return;
      handlerRef.current();
    };
    window.addEventListener(CREATE_EVENT, onEvent);
    return () => window.removeEventListener(CREATE_EVENT, onEvent);
  }, [kind]);
}

export interface CreateMenuProps {
  options: CreateMenuOption[];
  label: string;
  /** Rendered inside the trigger, next to the plus. */
  triggerText?: string;
  isAr?: boolean;
  className?: string;
  /**
   * Called after the menu closes. Defaults to dispatching `nuqta:create`; the
   * app overrides it to navigate to the owning screen before dispatching, since
   * an option for a screen that is not mounted would otherwise do nothing.
   */
  onSelect?: (kind: CreateKind) => void;
}

export const CreateMenu: React.FC<CreateMenuProps> = ({
  options,
  label,
  triggerText,
  isAr = false,
  className = '',
  onSelect
}) => {
  const reduced = useReducedMotion();
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [placement, setPlacement] = useState<{ top: number; left: number; up: boolean } | null>(null);

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  const openMenu = useCallback(() => {
    setActiveIndex(0);
    setOpen(true);
  }, []);

  /**
   * The sidebar is a scrolling, overflow-hidden rail, so an absolutely
   * positioned popover would be clipped. Position it fixed against the trigger
   * instead, opening upward when there is no room below, and re-measure on
   * scroll and resize while it is open.
   */
  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const box = trigger.getBoundingClientRect();
      const up = window.innerHeight - box.bottom < 300;
      const width = 240;
      // The app sets `dir` on its shell element, not on <html>, so read it from
      // the trigger rather than the document.
      const rtl = window.getComputedStyle(trigger).direction === 'rtl';
      const left = rtl ? box.right - width : box.left;
      setPlacement({
        top: up ? box.top - 8 : box.bottom + 6,
        left: Math.max(8, Math.min(left, window.innerWidth - width - 8)),
        up
      });
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (observer && rootRef.current) observer.observe(rootRef.current);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // Focus moves into the menu so keyboard users are not left on the trigger
    // with a list they cannot reach. `preventScroll` matters: the popover lives
    // in a portal, so letting focus scroll the sidebar would slide the trigger
    // out from under a fixed-positioned menu.
    itemRefs.current[0]?.focus({ preventScroll: true });

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      // The popover is portaled to <body>, so it is not inside rootRef.
      if (rootRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      close(false);
    };
    // Every dismissible surface registers, so one Escape unwinds one layer at a
    // time. Without the token this menu would close at the same time as the
    // dialog behind it, because all listeners see the same key event.
    const token = pushOverlay(() => popoverRef.current);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (!isTopmostOverlay(token, popoverRef.current)) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      popOverlay(token);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, close]);

  // Global shortcut, matching the sidebar's old "Q" affordance but for create.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key.toLowerCase() !== 'c') return;
      event.preventDefault();
      openMenu();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openMenu]);

  const move = (delta: number) => {
    const next = (activeIndex + delta + options.length) % options.length;
    setActiveIndex(next);
    itemRefs.current[next]?.focus();
  };

  const onListKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    // Vertical only, and RTL-neutral: the list is a column in both directions.
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        move(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        move(-1);
        break;
      case 'Home':
        event.preventDefault();
        setActiveIndex(0);
        itemRefs.current[0]?.focus();
        break;
      case 'End':
        event.preventDefault();
        setActiveIndex(options.length - 1);
        itemRefs.current[options.length - 1]?.focus();
        break;
      case 'Tab':
        // Tabbing out of the menu closes it; it must not trap focus.
        close(false);
        break;
      default:
        break;
    }
  };

  const pick = (option: CreateMenuOption) => {
    close(false);
    if (onSelect) onSelect(option.kind);
    else requestCreate(option.kind);
  };

  return (
    <div className={`create-menu ${className}`.trim()} ref={rootRef} dir={isAr ? 'rtl' : 'ltr'}>
      <button
        ref={triggerRef}
        type="button"
        className="create-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        onClick={() => (open ? close() : openMenu())}
      >
        <span className="create-menu-plus" aria-hidden="true">
          +
        </span>
        {triggerText && <span className="create-menu-trigger-text truncate">{triggerText}</span>}
      </button>

      {open &&
        createPortal(
        <div
          ref={popoverRef}
          id={menuId}
          role="menu"
          aria-label={label}
          aria-orientation="vertical"
          dir={isAr ? 'rtl' : 'ltr'}
          className="create-menu-popover"
          data-flip={placement?.up ? 'up' : 'down'}
          data-reduced={reduced ? 'true' : 'false'}
          style={
            placement
              ? {
                  top: placement.up ? undefined : placement.top,
                  bottom: placement.up ? window.innerHeight - placement.top : undefined,
                  left: placement.left
                }
              : undefined
          }
          onKeyDown={onListKeyDown}
        >
          <div className="create-menu-heading" aria-hidden="true">
            {isAr ? 'إنشاء' : 'Create'}
          </div>
          {options.map((option, index) => (
            <button
              key={option.kind}
              ref={(node) => {
                itemRefs.current[index] = node;
              }}
              type="button"
              role="menuitem"
              className="create-menu-item"
              data-active={index === activeIndex ? 'true' : 'false'}
              tabIndex={index === activeIndex ? 0 : -1}
              onFocus={() => setActiveIndex(index)}
              onClick={() => pick(option)}
            >
              <span className="create-menu-item-icon" aria-hidden="true">
                {option.icon}
              </span>
              <span className="create-menu-item-body">
                <span className="create-menu-item-label">{option.label}</span>
                {option.hint && <span className="create-menu-item-hint">{option.hint}</span>}
              </span>
            </button>
          ))}
        </div>,
          document.body
        )}
    </div>
  );
};
