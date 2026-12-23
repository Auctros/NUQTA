import React, {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState
} from 'react';
import { NuqtaIcon, type IconName } from '../NuqtaIcon';
import { ContextMenu, type ContextMenuItem } from '../motion/ContextMenu';
import { usePrefersReducedMotion, springStep } from '../../lib/useSpringValue';
import { dockSpringParams, type DockPreferences } from '../../lib/dockConfig';
import { dockSizeForDistance } from './dockMotion';
import { DockTooltip } from './DockTooltip';

export type DockItem<T extends string = string> = {
  id: T;
  label: string;
  dockLabel?: string;
  icon: IconName;
  count?: number;
  group?: string;
  groupLabel?: string;
};

export type AppDockMode = 'app' | 'preview';

type AppDockProps<T extends string> = {
  items: DockItem<T>[];
  activeId: T;
  onNavigate: (id: T) => void;
  isAr: boolean;
  prefs: DockPreferences;
  mode?: AppDockMode;
  onHideItem?: (id: T) => void;
  onCustomize?: () => void;
};

function readCoarsePointer(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(hover: none), (pointer: coarse)').matches;
}

function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState(readCoarsePointer);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(hover: none), (pointer: coarse)');
    const update = () => setCoarse(query.matches);
    update();
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);
  return coarse;
}

function readFullscreen(): boolean {
  return typeof document !== 'undefined' && Boolean(document.fullscreenElement);
}

/** The dock's surface. Navigation state stays in App; this component owns presentation only. */
export function AppDock<T extends string>({
  items,
  activeId,
  onNavigate,
  isAr,
  prefs,
  mode = 'app',
  onHideItem,
  onCustomize
}: AppDockProps<T>) {
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef(new Map<string, HTMLDivElement>());
  const buttonRefs = useRef(new Map<string, HTMLButtonElement>());
  const sizes = useRef(new Map<string, { x: number; v: number }>());
  const targets = useRef(new Map<string, number>());
  const restCenters = useRef(new Map<string, number>());
  const frame = useRef<number | null>(null);
  const lastFrameAt = useRef(0);
  const pointerAxis = useRef<number | null>(null);
  const hideTimer = useRef<number | null>(null);
  const tooltipTimer = useRef<number | null>(null);
  const launchTimer = useRef<number | null>(null);
  const tooltipSeq = useId().replace(/:/g, '');
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const itemSignature = items.map((item) => item.id).join('|');

  const reduced = usePrefersReducedMotion();
  const coarse = useCoarsePointer();
  const [tracking, setTracking] = useState(false);
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [autoHidden, setAutoHidden] = useState(mode === 'app' && !prefs.showOnStartup);
  const [fullscreen, setFullscreen] = useState(readFullscreen);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tooltip, setTooltip] = useState<{
    id: string;
    label: string;
    anchor: DOMRect;
  } | null>(null);

  const orientation: 'horizontal' | 'vertical' =
    prefs.orientation === 'auto'
      ? prefs.position === 'left' || prefs.position === 'right'
        ? 'vertical'
        : 'horizontal'
      : prefs.orientation;

  const showLabels = prefs.labels === 'always' || (prefs.labels === 'auto' && coarse);
  const motionEnabled = prefs.magnification && prefs.animation.enabled && !reduced && !coarse;
  const springEnabled = prefs.animation.enabled && prefs.animation.hoverTransition && !reduced;
  const spring = dockSpringParams(prefs.animation);
  const fullscreenHidden = prefs.hideInFullscreen && fullscreen && mode === 'app';
  const hidden = autoHidden || fullscreenHidden;
  const showReveal = mode === 'app' && autoHidden && !fullscreenHidden;
  const tooltipId = `dock-tooltip-${tooltipSeq}`;

  const clearHideTimer = useCallback(() => {
    if (hideTimer.current !== null) {
      window.clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  }, []);

  const clearTooltipTimer = useCallback(() => {
    if (tooltipTimer.current !== null) {
      window.clearTimeout(tooltipTimer.current);
      tooltipTimer.current = null;
    }
  }, []);

  const hideTooltip = useCallback(() => {
    clearTooltipTimer();
    setTooltip(null);
  }, [clearTooltipTimer]);

  const showTooltipFor = useCallback(
    (id: string, label: string, el: HTMLElement | undefined) => {
      if (!prefs.tooltips || showLabels || hidden || !el) return;
      clearTooltipTimer();
      const reveal = () => {
        if (!el.isConnected) return;
        setTooltip({ id, label, anchor: el.getBoundingClientRect() });
      };
      if (prefs.tooltip.delay <= 0) reveal();
      else tooltipTimer.current = window.setTimeout(reveal, prefs.tooltip.delay);
    },
    [clearTooltipTimer, hidden, prefs.tooltip.delay, prefs.tooltips, showLabels]
  );

  const applyItemSize = useCallback(
    (id: string, size: number) => {
      const slot = itemRefs.current.get(id);
      if (!slot) return;
      const icon = Math.max(1, size);
      const slotSize = Math.max(icon, prefs.hitArea);
      const labelSpace = showLabels ? 15 + prefs.iconLabelGap : 0;
      slot.style.setProperty('--dock-icon-size', `${icon.toFixed(2)}px`);
      slot.style.setProperty('--dock-slot-width', `${slotSize.toFixed(2)}px`);
      slot.style.setProperty('--dock-slot-height', `${(slotSize + labelSpace).toFixed(2)}px`);
    },
    [prefs.hitArea, prefs.iconLabelGap, showLabels]
  );

  const applyBaseSizes = useCallback(() => {
    targets.current.clear();
    restCenters.current.clear();
    for (const item of itemsRef.current) {
      targets.current.set(item.id, prefs.baseItemSize);
      sizes.current.set(item.id, { x: prefs.baseItemSize, v: 0 });
      applyItemSize(item.id, prefs.baseItemSize);
    }
  }, [applyItemSize, prefs.baseItemSize]);

  const measureRestCenters = useCallback(() => {
    const vertical = orientation === 'vertical';
    for (const item of itemsRef.current) {
      const slot = itemRefs.current.get(item.id);
      if (!slot) continue;
      const rect = slot.getBoundingClientRect();
      restCenters.current.set(item.id, vertical ? rect.top + rect.height / 2 : rect.left + rect.width / 2);
    }
  }, [orientation]);

  const tick = useCallback(
    (now: number) => {
      frame.current = null;
      const elapsed = Math.min(0.064, Math.max(0, (now - lastFrameAt.current) / 1000));
      lastFrameAt.current = now;
      const steps = Math.max(1, Math.ceil(elapsed / (1 / 120)));
      const dt = elapsed > 0 ? elapsed / steps : 1 / 60;
      let moving = false;

      for (const item of itemsRef.current) {
        const state = sizes.current.get(item.id) ?? { x: prefs.baseItemSize, v: 0 };
        const target = targets.current.get(item.id) ?? prefs.baseItemSize;
        let next = state;
        if (!springEnabled) {
          next = { x: target, v: 0 };
        } else {
          for (let i = 0; i < steps; i += 1) {
            next = springStep(next, target, spring.omega, spring.zeta, dt);
          }
        }
        sizes.current.set(item.id, next);
        applyItemSize(item.id, next.x);
        if (Math.abs(next.x - target) > 0.12 || Math.abs(next.v) > 0.6) moving = true;
      }

      if (moving) {
        frame.current = requestAnimationFrame(tick);
      } else {
        for (const item of itemsRef.current) {
          const target = targets.current.get(item.id) ?? prefs.baseItemSize;
          sizes.current.set(item.id, { x: target, v: 0 });
          applyItemSize(item.id, target);
        }
      }
    },
    [applyItemSize, prefs.baseItemSize, spring.omega, spring.zeta, springEnabled]
  );

  const startLoop = useCallback(() => {
    if (frame.current !== null || !springEnabled) return;
    lastFrameAt.current = performance.now();
    frame.current = requestAnimationFrame(tick);
  }, [springEnabled, tick]);

  const cancelLoop = useCallback(() => {
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }
  }, []);

  const updateTargets = useCallback(
    (axis: number | null) => {
      if (axis === null || !motionEnabled) {
        for (const item of itemsRef.current) targets.current.set(item.id, prefs.baseItemSize);
      } else {
        if (restCenters.current.size !== itemsRef.current.length) measureRestCenters();
        for (const item of itemsRef.current) {
          const center = restCenters.current.get(item.id);
          targets.current.set(
            item.id,
            center === undefined
              ? prefs.baseItemSize
              : dockSizeForDistance(
                  axis - center,
                  prefs.baseItemSize,
                  prefs.maxItemSize,
                  prefs.influenceDistance,
                  prefs.magnificationStrength
                )
          );
        }
      }
      if (springEnabled) startLoop();
      else {
        for (const item of itemsRef.current) {
          const value = targets.current.get(item.id) ?? prefs.baseItemSize;
          sizes.current.set(item.id, { x: value, v: 0 });
          applyItemSize(item.id, value);
        }
      }
    },
    [
      applyItemSize,
      measureRestCenters,
      motionEnabled,
      prefs.baseItemSize,
      prefs.influenceDistance,
      prefs.magnificationStrength,
      prefs.maxItemSize,
      springEnabled,
      startLoop
    ]
  );

  const clearHide = clearHideTimer;

  const requestHide = useCallback(() => {
    clearHideTimer();
    if (mode !== 'app' || !prefs.autoHide || autoHidden) return;
    const delay = Math.max(1, prefs.autoHideDelay) * 1000;
    hideTimer.current = window.setTimeout(() => {
      const nav = navRef.current;
      if (!nav) return;
      if (menuOpen || nav.matches(':hover') || nav.contains(document.activeElement)) {
        hideTimer.current = null;
        requestHide();
        return;
      }
      hideTooltip();
      setAutoHidden(true);
      setTracking(false);
    }, delay);
  }, [autoHidden, clearHideTimer, hideTooltip, menuOpen, mode, prefs.autoHide, prefs.autoHideDelay]);

  useLayoutEffect(() => {
    cancelLoop();
    applyBaseSizes();
    setTracking(false);
    setLaunchingId(null);
  }, [applyBaseSizes, cancelLoop, itemSignature, orientation, showLabels]);

  useEffect(() => {
    if (!prefs.launchBounce || !prefs.animation.enabled || reduced) setLaunchingId(null);
  }, [prefs.animation.enabled, prefs.launchBounce, reduced]);

  useEffect(() => {
    if (mode !== 'app') return;
    const onFullscreen = () => setFullscreen(readFullscreen());
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => document.removeEventListener('fullscreenchange', onFullscreen);
  }, [mode]);

  const previousShowOnStartup = useRef(prefs.showOnStartup);
  useEffect(() => {
    // Turning startup reveal off should park the dock immediately; turning it back
    // on restores it. Tracking the transition keeps an explicit reveal from being
    // undone by the same effect.
    if (previousShowOnStartup.current && !prefs.showOnStartup && mode === 'app') {
      setAutoHidden(true);
    }
    previousShowOnStartup.current = prefs.showOnStartup;
  }, [mode, prefs.showOnStartup]);

  useEffect(() => {
    if (mode !== 'app' || !prefs.autoHide) {
      clearHideTimer();
      if (prefs.showOnStartup) setAutoHidden(false);
      return;
    }
    if (autoHidden) {
      clearHideTimer();
      return;
    }
    requestHide();
    return clearHideTimer;
  }, [autoHidden, clearHideTimer, mode, prefs.autoHide, prefs.showOnStartup, requestHide]);

  useEffect(() => {
    if (mode !== 'app' || !prefs.autoHide) return;
    const onMove = (event: PointerEvent) => {
      if (!autoHidden) return;
      const distance =
        prefs.position === 'bottom'
          ? window.innerHeight - event.clientY
          : prefs.position === 'top'
            ? event.clientY
            : prefs.position === 'left'
              ? event.clientX
              : window.innerWidth - event.clientX;
      if (distance <= 64) {
        setAutoHidden(false);
        setTracking(true);
      }
    };
    document.addEventListener('pointermove', onMove, { passive: true });
    return () => document.removeEventListener('pointermove', onMove);
  }, [autoHidden, mode, prefs.autoHide, prefs.position]);

  useEffect(() => {
    if (!hidden) return;
    hideTooltip();
  }, [hidden, hideTooltip]);

  useEffect(
    () => () => {
      clearHideTimer();
      clearTooltipTimer();
      if (launchTimer.current !== null) window.clearTimeout(launchTimer.current);
      cancelLoop();
    },
    [cancelLoop, clearHideTimer, clearTooltipTimer]
  );

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;

    const onPointerMove = (event: PointerEvent) => {
      if (!motionEnabled || hidden) return;
      pointerAxis.current = orientation === 'vertical' ? event.clientY : event.clientX;
      setAutoHidden(false);
      clearHide();
      setTracking(true);
      updateTargets(pointerAxis.current);
    };
    const onPointerEnter = () => {
      if (hidden) return;
      setAutoHidden(false);
      clearHide();
      restCenters.current.clear();
      measureRestCenters();
      setTracking(true);
    };
    const onPointerLeave = () => {
      pointerAxis.current = null;
      setTracking(false);
      updateTargets(null);
      requestHide();
    };
    const onFocusIn = () => {
      setAutoHidden(false);
      clearHide();
    };
    const onFocusOut = () => {
      window.setTimeout(requestHide, 0);
    };

    nav.addEventListener('pointermove', onPointerMove, { passive: true });
    nav.addEventListener('pointerenter', onPointerEnter, { passive: true });
    nav.addEventListener('pointerleave', onPointerLeave, { passive: true });
    nav.addEventListener('focusin', onFocusIn);
    nav.addEventListener('focusout', onFocusOut);
    return () => {
      nav.removeEventListener('pointermove', onPointerMove);
      nav.removeEventListener('pointerenter', onPointerEnter);
      nav.removeEventListener('pointerleave', onPointerLeave);
      nav.removeEventListener('focusin', onFocusIn);
      nav.removeEventListener('focusout', onFocusOut);
    };
  }, [clearHide, hidden, measureRestCenters, motionEnabled, orientation, requestHide, updateTargets]);

  useEffect(() => {
    const onResize = () => {
      cancelLoop();
      applyBaseSizes();
      restCenters.current.clear();
      if (pointerAxis.current !== null && motionEnabled) {
        measureRestCenters();
        updateTargets(pointerAxis.current);
      }
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, [applyBaseSizes, cancelLoop, measureRestCenters, motionEnabled, updateTargets]);

  const reveal = useCallback(() => {
    setAutoHidden(false);
    window.setTimeout(() => {
      const first = itemsRef.current[0] ? buttonRefs.current.get(itemsRef.current[0].id) : null;
      first?.focus({ preventScroll: true });
    }, 0);
  }, []);

  const activate = useCallback(
    (id: T) => {
      if (prefs.launchBounce && prefs.animation.enabled && !reduced) {
        setLaunchingId(id);
        if (launchTimer.current !== null) window.clearTimeout(launchTimer.current);
        launchTimer.current = window.setTimeout(
          () => setLaunchingId(null),
          Math.max(220, 460 / prefs.animation.speed)
        );
      }
      hideTooltip();
      onNavigate(id);
    },
    [hideTooltip, onNavigate, prefs.animation.enabled, prefs.animation.speed, prefs.launchBounce, reduced]
  );

  const menuItemsFor = (item: DockItem<T>): ContextMenuItem[] => [
    {
      kind: 'item',
      id: `dock-open-${item.id}`,
      label: isAr ? `فتح ${item.label}` : `Open ${item.label}`,
      icon: item.icon,
      onSelect: () => activate(item.id)
    },
    ...(onHideItem && items.length > 1
      ? [
          {
            kind: 'item' as const,
            id: `dock-hide-${item.id}`,
            label: isAr ? 'إخفاء من الشريط' : 'Hide from dock',
            icon: 'eyeOff' as IconName,
            onSelect: () => onHideItem(item.id)
          }
        ]
      : []),
    { kind: 'separator', id: `dock-sep-${item.id}` },
    {
      kind: 'item',
      id: `dock-customize-${item.id}`,
      label: isAr ? 'تخصيص الشريط' : 'Customize dock',
      icon: 'settings',
      onSelect: () => onCustomize?.()
    }
  ];

  const style = {
    '--dock-edge-offset': `${prefs.edgeOffset}px`,
    '--dock-panel-padding': `${prefs.panelPadding}px`,
    '--dock-gap': `${prefs.itemSpacing}px`,
    '--dock-radius': `${prefs.appearance.radius}px`,
    '--dock-opacity': `${prefs.appearance.opacity * 100}%`,
    '--dock-blur': `${prefs.appearance.blur}px`,
    '--dock-border-opacity': `${prefs.appearance.borderOpacity * 100}%`,
    '--dock-shadow-alpha': prefs.appearance.shadow * 0.55,
    '--dock-border-alpha': prefs.appearance.border ? prefs.appearance.borderOpacity * 0.9 : 0,
    '--dock-label-gap': `${prefs.iconLabelGap}px`,
    '--dock-tooltip-text-size': `${prefs.tooltip.textSize}px`,
    '--dock-animation-speed': prefs.animation.speed,
    '--dock-transition-duration': `${prefs.animation.enabled && prefs.animation.exit ? Math.max(80, Math.round(240 / prefs.animation.speed)) : 0}ms`,
    '--dock-entrance-duration': `${prefs.animation.enabled && prefs.animation.entrance ? Math.max(140, Math.round(360 / prefs.animation.speed)) : 0}ms`,
    '--dock-bounce-duration': `${Math.max(220, 460 / prefs.animation.speed)}ms`,
    '--dock-bounce-distance': `${Math.round(10 * prefs.animation.intensity)}px`,
    '--dock-max-width': prefs.maxWidth > 0 ? `${prefs.maxWidth}px` : 'none'
  } as React.CSSProperties;

  const nav = (
    <nav
      ref={navRef}
      className={`app-dock ${tracking ? 'is-magnifying' : ''}`}
      aria-label={isAr ? 'التنقل السريع' : 'Quick navigation'}
      aria-hidden={hidden || mode === 'preview' ? true : undefined}
      data-position={prefs.position}
      data-alignment={prefs.alignment}
      data-orientation={orientation}
      data-theme={prefs.appearance.theme}
      data-surface={prefs.appearance.style}
      data-icon-color={prefs.appearance.iconColor}
      data-active-indicator={prefs.appearance.activeIndicatorVisible ? prefs.appearance.activeIndicator : 'none'}
      data-labels={showLabels ? 'true' : 'false'}
      data-badges={prefs.badges ? 'true' : 'false'}
      data-tooltips={prefs.tooltips && !showLabels ? 'true' : 'false'}
      data-constrained={prefs.maxWidth > 0 ? 'true' : 'false'}
      data-animation={prefs.animation.enabled ? 'on' : 'off'}
      data-entrance={prefs.animation.entrance ? 'true' : 'false'}
      data-preview={mode === 'preview' ? 'true' : 'false'}
    >
      {items.map((item, index) => {
        const previous = items[index - 1];
        const separator = prefs.showSeparators && previous?.group && item.group && previous.group !== item.group;
        const count =
          prefs.badges && typeof item.count === 'number' && item.count > 0
            ? item.count > 99
              ? '99+'
              : String(item.count)
            : undefined;
        const isActive = item.id === activeId;
        const itemTooltipId = `${tooltipId}-${item.id}`;
        const button = (
          <button
            ref={(el) => {
              if (el) buttonRefs.current.set(item.id, el);
              else buttonRefs.current.delete(item.id);
            }}
            type="button"
            data-dock-item="true"
            data-dock-id={item.id}
            className={`dock-item ${isActive ? 'is-active' : ''} ${launchingId === item.id ? 'is-launching' : ''}`}
            aria-label={item.label}
            aria-current={isActive ? 'page' : undefined}
            aria-haspopup={prefs.contextMenu ? 'menu' : undefined}
            aria-describedby={tooltip?.id === item.id ? itemTooltipId : undefined}
            tabIndex={hidden || mode === 'preview' ? -1 : 0}
            onClick={() => activate(item.id)}
            onPointerEnter={() => showTooltipFor(item.id, item.label, buttonRefs.current.get(item.id))}
            onPointerLeave={hideTooltip}
            onFocus={(event) => {
              if (event.currentTarget.matches(':focus-visible')) {
                showTooltipFor(item.id, item.label, event.currentTarget);
              }
            }}
            onBlur={hideTooltip}
            onMouseDown={hideTooltip}
            onContextMenu={hideTooltip}
          >
            <span className="dock-icon" aria-hidden="true">
              <span className="dock-icon-frame">
                <NuqtaIcon name={item.icon} className="w-5 h-5" />
                {count && <span className="dock-badge" data-count={count} />}
              </span>
            </span>
            <span className="dock-label" aria-hidden="true">
              {item.dockLabel ?? item.label}
            </span>
            {prefs.appearance.activeIndicatorVisible && (
              <span className="dock-indicator" aria-hidden="true" />
            )}
          </button>
        );

        return (
          <Fragment key={item.id}>
            {separator && <span className="dock-separator" aria-hidden="true" />}
            <div
              className="dock-slot"
              data-dock-slot-id={item.id}
              ref={(el) => {
                if (el) itemRefs.current.set(item.id, el);
                else itemRefs.current.delete(item.id);
              }}
            >
              {prefs.contextMenu ? (
                <ContextMenu
                  items={menuItemsFor(item)}
                  ariaLabel={isAr ? `خيارات ${item.label}` : `${item.label} options`}
                  onOpenChange={(open) => {
                    setMenuOpen(open);
                    if (open) hideTooltip();
                  }}
                >
                  {button}
                </ContextMenu>
              ) : (
                button
              )}
            </div>
          </Fragment>
        );
      })}
    </nav>
  );

  return (
    <div
      ref={anchorRef}
      className="dock-anchor"
      data-position={prefs.position}
      data-alignment={prefs.alignment}
      data-orientation={orientation}
      data-hidden={hidden ? 'true' : 'false'}
      data-preview={mode === 'preview' ? 'true' : 'false'}
      style={style}
    >
      {showReveal && (
        <button
          type="button"
          className="dock-reveal"
          aria-label={isAr ? 'إظهار شريط التنقل' : 'Show navigation dock'}
          onClick={reveal}
          onFocus={reveal}
        >
          <span className="dock-reveal-grip" aria-hidden="true" />
        </button>
      )}
      {nav}
      {tooltip && (
        <DockTooltip
          id={`${tooltipId}-${tooltip.id}`}
          label={tooltip.label}
          anchor={tooltip.anchor}
          dockPosition={prefs.position}
          configuredPosition={prefs.tooltip.position}
          background={prefs.tooltip.background}
          textSize={prefs.tooltip.textSize}
          isRtl={isAr}
          theme={prefs.appearance.theme}
        />
      )}
    </div>
  );
}
