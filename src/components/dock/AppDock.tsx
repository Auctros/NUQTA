import React, { useEffect, useRef, useState } from 'react';
import { NuqtaIcon, IconName } from '../NuqtaIcon';
import { usePrefersReducedMotion } from '../../lib/useSpringValue';
import { dockScaleForDistance } from './dockMotion';

export type DockItem<T extends string = string> = {
  id: T;
  label: string;
  shortLabel?: string;
  icon: IconName;
  count?: number;
};

type AppDockProps<T extends string> = {
  items: DockItem<T>[];
  activeId: T;
  onNavigate: (id: T) => void;
  isAr: boolean;
};

/**
 * The floating dock is a shortcut layer, not a second navigation model: it
 * repeats a handful of destinations from the rail, so the most-used pages stay
 * one click away while the rail is folded or behind the mobile drawer.
 *
 * It owns no navigation state. The active item is whatever the router already
 * says is current, and clicks go through the same `onNavigate` the rail uses.
 *
 * Pointer proximity is written straight to the icon nodes in a single rAF
 * callback. That keeps a 60fps magnify gesture out of React's render path; the
 * only re-render is the one that toggles the tracking class on enter/leave.
 */
export function AppDock<T extends string>({ items, activeId, onNavigate, isAr }: AppDockProps<T>) {
  const navRef = useRef<HTMLElement | null>(null);
  const [tracking, setTracking] = useState(false);
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;

    const icons = () => Array.from(nav.querySelectorAll<HTMLElement>('.dock-icon'));
    const reset = () => {
      for (const icon of icons()) icon.style.removeProperty('--dock-scale');
    };

    const finePointer =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(hover: hover) and (pointer: fine)').matches;

    if (reducedMotion || !finePointer) {
      reset();
      setTracking(false);
      return;
    }

    let frame: number | null = null;
    let pointerX = 0;

    const apply = () => {
      frame = null;
      const buttons = Array.from(nav.querySelectorAll<HTMLElement>('[data-dock-item="true"]'));
      for (const button of buttons) {
        const rect = button.getBoundingClientRect();
        const center = rect.left + rect.width / 2;
        const icon = button.querySelector<HTMLElement>('.dock-icon');
        icon?.style.setProperty('--dock-scale', dockScaleForDistance(pointerX - center).toFixed(3));
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      pointerX = event.clientX;
      if (frame === null) frame = requestAnimationFrame(apply);
    };
    const onPointerLeave = () => {
      if (frame !== null) {
        cancelAnimationFrame(frame);
        frame = null;
      }
      setTracking(false);
      reset();
    };
    const onPointerEnter = () => setTracking(true);
    const onViewportChange = () => reset();

    nav.addEventListener('pointermove', onPointerMove);
    nav.addEventListener('pointerenter', onPointerEnter);
    nav.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('resize', onViewportChange);
    return () => {
      nav.removeEventListener('pointermove', onPointerMove);
      nav.removeEventListener('pointerenter', onPointerEnter);
      nav.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('resize', onViewportChange);
      if (frame !== null) cancelAnimationFrame(frame);
      reset();
    };
  }, [reducedMotion]);

  return (
    <nav
      ref={navRef}
      className={`app-dock ${tracking ? 'is-tracking' : ''}`}
      aria-label={isAr ? 'التنقل السريع' : 'Quick navigation'}
    >
      {items.map((item) => {
        const isActive = item.id === activeId;
        const count =
          typeof item.count === 'number' && item.count > 0
            ? item.count > 99
              ? '99+'
              : String(item.count)
            : undefined;
        return (
          <div className="dock-slot" key={item.id}>
            <button
              type="button"
              data-dock-item="true"
              className={`dock-item ${isActive ? 'is-active' : ''}`}
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onNavigate(item.id)}
            >
              <span className="dock-icon" aria-hidden="true">
                <span className="dock-icon-frame">
                  <NuqtaIcon name={item.icon} className="w-5 h-5" />
                  {count && <span className="dock-badge" data-count={count} aria-hidden="true" />}
                </span>
              </span>
              <span className="dock-label" aria-hidden="true">
                {item.shortLabel ?? item.label}
              </span>
              <span className="dock-indicator" aria-hidden="true" />
            </button>
            <span className="dock-tooltip" aria-hidden="true">
              {item.label}
            </span>
          </div>
        );
      })}
    </nav>
  );
}
