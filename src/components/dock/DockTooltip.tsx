import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DockPosition, DockTooltipBackground, DockTooltipPosition } from '../../lib/dockConfig';

const GAP = 10;
const EDGE = 8;

type TooltipSide = 'above' | 'below' | 'start' | 'end';

function resolveSide(
  configured: DockTooltipPosition,
  dockPosition: DockPosition,
  isRtl: boolean
): TooltipSide {
  if (configured !== 'auto') return configured;
  if (dockPosition === 'top') return 'below';
  if (dockPosition === 'bottom') return 'above';
  if (dockPosition === 'left') return isRtl ? 'start' : 'end';
  return isRtl ? 'end' : 'start';
}

export interface DockTooltipProps {
  id: string;
  label: string;
  anchor: DOMRect;
  dockPosition: DockPosition;
  configuredPosition: DockTooltipPosition;
  background: DockTooltipBackground;
  textSize: number;
  isRtl: boolean;
  theme: 'auto' | 'dark' | 'light';
}

/** Portalled so a dock at the viewport edge can never clip its own label. */
export const DockTooltip: React.FC<DockTooltipProps> = ({
  id,
  label,
  anchor,
  dockPosition,
  configuredPosition,
  background,
  textSize,
  isRtl,
  theme
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const side = resolveSide(configuredPosition, dockPosition, isRtl);
  const [style, setStyle] = useState<React.CSSProperties>({
    position: 'fixed',
    left: 0,
    top: 0,
    visibility: 'hidden',
    opacity: 0
  });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    let left = anchor.left + anchor.width / 2 - box.width / 2;
    let top = anchor.top - box.height - GAP;

    if (side === 'below') top = anchor.bottom + GAP;
    else if (side === 'above') top = anchor.top - box.height - GAP;
    else if (side === 'start') {
      left = isRtl ? anchor.right + GAP : anchor.left - box.width - GAP;
      top = anchor.top + anchor.height / 2 - box.height / 2;
    } else {
      left = isRtl ? anchor.left - box.width - GAP : anchor.right + GAP;
      top = anchor.top + anchor.height / 2 - box.height / 2;
    }

    left = Math.max(EDGE, Math.min(window.innerWidth - box.width - EDGE, left));
    top = Math.max(EDGE, Math.min(window.innerHeight - box.height - EDGE, top));
    setStyle({ position: 'fixed', left, top, visibility: 'visible', opacity: 1 });
  }, [anchor, isRtl, side]);

  return createPortal(
    <div
      ref={ref}
      id={id}
      role="tooltip"
      dir={isRtl ? 'rtl' : 'ltr'}
      className="dock-floating-tooltip"
      data-side={side}
      data-background={background}
      data-theme={theme}
      style={{ ...style, '--dock-tooltip-text-size': `${textSize}px` } as React.CSSProperties}
    >
      {label}
    </div>,
    document.body
  );
};
