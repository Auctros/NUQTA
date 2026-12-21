import React, { useEffect, useMemo, useRef } from 'react';
import type { CanvasDocument, CanvasPoint, CanvasViewport } from '../../lib/canvas/model';
import { visibleWorldBounds, type CanvasSize } from '../../lib/canvas/camera';
import { boundsOfElements, elementBounds } from '../../lib/canvas/geometry';
import { canvasPalette, shapeFillColor, stickyBackgroundColor, type CanvasThemeMode } from '../../lib/canvas/palette';

const MINI_W = 168;
const MINI_H = 112;
const MINI_PAD = 8;

export interface MinimapProps {
  doc: CanvasDocument;
  viewport: CanvasViewport;
  surfaceSize: CanvasSize;
  theme: CanvasThemeMode;
  ariaLabel: string;
  onCenterWorld: (world: CanvasPoint) => void;
}

export const Minimap: React.FC<MinimapProps> = ({ doc, viewport, surfaceSize, theme, ariaLabel, onCenterWorld }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);
  const frameRef = useRef<number | null>(null);
  const latestPointerRef = useRef<{ x: number; y: number } | null>(null);
  const palette = canvasPalette(theme);

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    []
  );

  const layout = useMemo(() => {
    const visible = visibleWorldBounds(viewport, surfaceSize.width > 0 ? surfaceSize : { width: 800, height: 600 });
    const elementsBounds = boundsOfElements(doc.elements);
    let minX = visible.x;
    let minY = visible.y;
    let maxX = visible.x + visible.width;
    let maxY = visible.y + visible.height;
    if (elementsBounds) {
      minX = Math.min(minX, elementsBounds.x);
      minY = Math.min(minY, elementsBounds.y);
      maxX = Math.max(maxX, elementsBounds.x + elementsBounds.width);
      maxY = Math.max(maxY, elementsBounds.y + elementsBounds.height);
    }
    const worldWidth = Math.max(1, maxX - minX);
    const worldHeight = Math.max(1, maxY - minY);
    const innerW = MINI_W - MINI_PAD * 2;
    const innerH = MINI_H - MINI_PAD * 2;
    const scale = Math.min(innerW / worldWidth, innerH / worldHeight);
    const offsetX = (MINI_W - worldWidth * scale) / 2;
    const offsetY = (MINI_H - worldHeight * scale) / 2;
    return {
      bounds: { x: minX, y: minY, width: worldWidth, height: worldHeight },
      scale,
      offsetX,
      offsetY,
      visible
    };
  }, [doc.elements, viewport, surfaceSize]);

  const toMini = (x: number, y: number): { x: number; y: number } => ({
    x: (x - layout.bounds.x) * layout.scale + layout.offsetX,
    y: (y - layout.bounds.y) * layout.scale + layout.offsetY
  });

  const centerFromEvent = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const px = ((clientX - rect.left) / rect.width) * MINI_W;
    const py = ((clientY - rect.top) / rect.height) * MINI_H;
    const worldX = (px - layout.offsetX) / layout.scale + layout.bounds.x;
    const worldY = (py - layout.offsetY) / layout.scale + layout.bounds.y;
    onCenterWorld({ x: worldX, y: worldY });
  };

  const schedule = (clientX: number, clientY: number) => {
    // Always remember the newest pointer position so a drag cannot leave the
    // viewport behind the pointer while a frame is already queued.
    latestPointerRef.current = { x: clientX, y: clientY };
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      const point = latestPointerRef.current;
      if (point) centerFromEvent(point.x, point.y);
    });
  };

  const onKeyDown = (event: React.KeyboardEvent<SVGSVGElement>) => {
    const visible = layout.visible;
    const cx = visible.x + visible.width / 2;
    const cy = visible.y + visible.height / 2;
    const stepX = Math.max(40, visible.width * 0.1);
    const stepY = Math.max(40, visible.height * 0.1);
    let dx = 0;
    let dy = 0;
    if (event.key === 'ArrowLeft') dx = -1;
    else if (event.key === 'ArrowRight') dx = 1;
    else if (event.key === 'ArrowUp') dy = -1;
    else if (event.key === 'ArrowDown') dy = 1;
    else if (event.key === 'Home') {
      event.preventDefault();
      event.stopPropagation();
      if (doc.elements.length > 0) {
        const bounds = boundsOfElements(doc.elements);
        if (bounds) {
          onCenterWorld({ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 });
          return;
        }
      }
      onCenterWorld({ x: cx, y: cy });
      return;
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onCenterWorld({ x: cx + dx * stepX, y: cy + dy * stepY });
  };

  const rendered = doc.elements.slice(0, 400);

  const vx1 = toMini(layout.visible.x, layout.visible.y);
  const vx2 = toMini(layout.visible.x + layout.visible.width, layout.visible.y + layout.visible.height);

  return (
    <div className="nq-canvas-minimap" aria-hidden={false}>
      <svg
        ref={svgRef}
        className="nq-canvas-minimap-svg"
        viewBox={`0 0 ${MINI_W} ${MINI_H}`}
        role="application"
        aria-label={ariaLabel}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
          draggingRef.current = true;
          latestPointerRef.current = { x: event.clientX, y: event.clientY };
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            /* ignore */
          }
          centerFromEvent(event.clientX, event.clientY);
        }}
        onPointerMove={(event) => {
          if (!draggingRef.current) return;
          event.stopPropagation();
          schedule(event.clientX, event.clientY);
        }}
        onPointerUp={(event) => {
          draggingRef.current = false;
          if (frameRef.current !== null) {
            cancelAnimationFrame(frameRef.current);
            frameRef.current = null;
          }
          latestPointerRef.current = null;
          // Flush the final pointer position the frame throttle may have dropped.
          centerFromEvent(event.clientX, event.clientY);
          try {
            event.currentTarget.releasePointerCapture(event.pointerId);
          } catch {
            /* ignore */
          }
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
          latestPointerRef.current = null;
        }}
      >
        {rendered.map((el) => {
          const b = elementBounds(el);
          const p = toMini(b.x, b.y);
          const w = Math.max(1.5, b.width * layout.scale);
          const h = Math.max(1.5, b.height * layout.scale);
          const strokeColor = palette[el.style.stroke];
          if (el.type === 'ellipse') {
            return (
              <ellipse
                key={el.id}
                cx={p.x + w / 2}
                cy={p.y + h / 2}
                rx={w / 2}
                ry={h / 2}
                fill={el.style.fill === 'none' ? 'none' : shapeFillColor(el.style.fill, theme)}
                stroke={strokeColor}
                strokeWidth={1}
              />
            );
          }
          if (el.type === 'diamond') {
            return (
              <polygon
                key={el.id}
                points={`${p.x + w / 2},${p.y} ${p.x + w},${p.y + h / 2} ${p.x + w / 2},${p.y + h} ${p.x},${p.y + h / 2}`}
                fill={el.style.fill === 'none' ? 'none' : shapeFillColor(el.style.fill, theme)}
                stroke={strokeColor}
                strokeWidth={1}
              />
            );
          }
          if (el.type === 'line' || el.type === 'arrow' || el.type === 'freedraw') {
            const [first, ...rest] = el.points;
            const start = toMini(el.x + first.x, el.y + first.y);
            const last = rest.length > 0 ? rest[rest.length - 1] : first;
            const end = toMini(el.x + last.x, el.y + last.y);
            return (
              <line
                key={el.id}
                x1={start.x}
                y1={start.y}
                x2={end.x}
                y2={end.y}
                stroke={strokeColor}
                strokeWidth={1.4}
                strokeLinecap="round"
              />
            );
          }
          const isSticky = el.type === 'sticky';
          const fill = isSticky
            ? stickyBackgroundColor(el.style.fill === 'none' ? 'amber' : el.style.fill, theme)
            : el.type === 'image'
              ? palette.muted
              : el.style.fill === 'none'
                ? 'none'
                : shapeFillColor(el.style.fill, theme);
          return (
            <rect
              key={el.id}
              x={p.x}
              y={p.y}
              width={w}
              height={h}
              rx={isSticky ? 2 : 1}
              fill={fill}
              fillOpacity={el.type === 'image' ? 0.45 : 1}
              stroke={el.type === 'text' ? 'none' : strokeColor}
              strokeWidth={el.type === 'text' ? 0 : 1}
            />
          );
        })}
        <rect
          className="nq-canvas-minimap-viewport"
          x={vx1.x}
          y={vx1.y}
          width={Math.max(2, vx2.x - vx1.x)}
          height={Math.max(2, vx2.y - vx1.y)}
          rx={2}
        />
      </svg>
    </div>
  );
};
