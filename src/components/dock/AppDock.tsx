import React from 'react';
import { NuqtaIcon, IconName } from '../NuqtaIcon';

export type DockItem<T extends string = string> = {
  id: T;
  label: string;
  icon: IconName;
};

type AppDockProps<T extends string> = {
  items: DockItem<T>[];
  activeId: T;
  onNavigate: (id: T) => void;
  isAr: boolean;
};

/**
 * The floating dock is a shortcut layer, not a second navigation model: it
 * repeats three destinations that also live in the rail, so the most-used pages
 * stay one click away when the rail is folded to icons or parked behind the
 * mobile drawer. It owns no state — the active item is whatever the router
 * already says is current, which keeps the dock and the rail in lockstep.
 *
 * Interaction is deliberately plain: buttons in the tab order, Enter/Space to
 * activate, `aria-current="page"` on the active destination. No roving tabindex,
 * no magnification, no drag — the rail stays the place where navigation is
 * organised.
 */
export function AppDock<T extends string>({ items, activeId, onNavigate, isAr }: AppDockProps<T>) {
  return (
    <nav className="app-dock" aria-label={isAr ? 'التنقل السريع' : 'Quick navigation'}>
      {items.map((item) => {
        const isActive = item.id === activeId;
        return (
          <button
            type="button"
            key={item.id}
            data-dock-item="true"
            className={`dock-item ${isActive ? 'is-active' : ''}`}
            aria-current={isActive ? 'page' : undefined}
            onClick={() => onNavigate(item.id)}
          >
            <span className="dock-icon" aria-hidden="true">
              <NuqtaIcon name={item.icon} className="w-5 h-5" />
            </span>
            <span className="dock-label">{item.label}</span>
            <span className="dock-indicator" aria-hidden="true" />
          </button>
        );
      })}
    </nav>
  );
}
