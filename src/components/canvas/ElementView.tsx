import React, { useEffect, useRef } from 'react';
import type { CanvasElement, LinearElement } from '../../lib/canvas/model';
import {
  canvasPalette,
  shapeFillColor,
  stickyBackgroundColor,
  stickyBorderColor,
  type CanvasThemeMode
} from '../../lib/canvas/palette';
import { fontStack } from '../../lib/canvas/export';
import { getCanvasAsset } from '../../lib/canvas/assets';
import type { CanvasStrings } from './strings';

function dashFor(strokeStyle: CanvasElement['style']['strokeStyle'], width: number): string | undefined {
  if (strokeStyle === 'solid') return undefined;
  const w = Math.max(1, width);
  return strokeStyle === 'dashed' ? `${w * 3} ${w * 2}` : `${w} ${w * 1.8}`;
}

/** `from` is the arrow tip; `to` is the point the shaft comes from. */
function arrowHeadPoints(from: { x: number; y: number }, to: { x: number; y: number }, size: number): string {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const spread = 0.5;
  const p2 = { x: from.x + Math.cos(angle + spread) * size, y: from.y + Math.sin(angle + spread) * size };
  const p3 = { x: from.x + Math.cos(angle - spread) * size, y: from.y + Math.sin(angle - spread) * size };
  return `${from.x},${from.y} ${p2.x},${p2.y} ${p3.x},${p3.y}`;
}

export interface InlineEditorProps {
  element: CanvasElement;
  draft: string;
  onDraftChange: (value: string) => void;
  onFinish: (value: string) => void;
  theme: CanvasThemeMode;
  placeholder: string;
}

/** In-place text editor that sits exactly where the object's text will be. */
export const InlineTextEditor: React.FC<InlineEditorProps> = ({
  element,
  draft,
  onDraftChange,
  onFinish,
  theme,
  placeholder
}) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const finishedRef = useRef(false);
  const valueRef = useRef(draft);
  valueRef.current = draft;

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.focus({ preventScroll: true });
    const length = node.value.length;
    try {
      if (length === 0) node.setSelectionRange(0, 0);
      else node.setSelectionRange(length, length);
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onFinish(valueRef.current);
  };

  // Grow the textarea for free text so wrapped lines never disappear mid-edit.
  useEffect(() => {
    const node = ref.current;
    if (!node || element.type !== 'text') return;
    node.style.height = 'auto';
    const next = Math.max(element.height, node.scrollHeight);
    node.style.height = `${next}px`;
  }, [draft, element]);

  const palette = canvasPalette(theme);
  const isSticky = element.type === 'sticky';
  const color = palette[element.style.stroke];

  return (
    <textarea
      ref={ref}
      className="nq-canvas-inline-editor"
      dir="auto"
      value={draft}
      placeholder={placeholder}
      spellCheck={false}
      aria-label={placeholder}
      onChange={(event) => onDraftChange(event.target.value)}
      onBlur={finish}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          finish();
        } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          finish();
        }
      }}
      style={{
        fontFamily: fontStack(element.style.fontFamily),
        fontSize: element.style.fontSize,
        lineHeight: 1.35,
        fontWeight: 500,
        textAlign: element.style.textAlign,
        color,
        padding: isSticky ? 18 : 2,
        height: isSticky ? '100%' : undefined,
        overflowY: isSticky ? 'auto' : 'hidden',
        caretColor: isSticky ? palette.ink : palette.accent
      }}
    />
  );
};

export interface ElementViewProps {
  element: CanvasElement;
  theme: CanvasThemeMode;
  strings: CanvasStrings;
  editing?: boolean;
  draft?: string;
  onDraftChange?: (value: string) => void;
  onFinishEdit?: (value: string) => void;
}

/**
 * One scene object rendered in world coordinates. Pointer interaction is handled
 * by the canvas surface (hit-testing in world space), except while its inline
 * text editor is focused.
 */
export const ElementView: React.FC<ElementViewProps> = ({
  element,
  theme,
  strings,
  editing = false,
  draft = '',
  onDraftChange,
  onFinishEdit
}) => {
  const palette = canvasPalette(theme);
  const stroke = palette[element.style.stroke];
  const strokeWidth = element.style.strokeWidth;
  const strokeStyle = element.style.strokeStyle;
  const dashArray = dashFor(strokeStyle, strokeWidth);
  const style = element.style;

  const wrapperStyle: React.CSSProperties = {
    left: element.x,
    top: element.y,
    width: element.width,
    height: element.height,
    transform: `rotate(${element.rotation}deg)`,
    opacity: element.opacity
  };

  let body: React.ReactNode = null;

  if (editing && (element.type === 'text' || element.type === 'sticky') && onDraftChange && onFinishEdit) {
    body = (
      <InlineTextEditor
        element={element}
        draft={draft}
        theme={theme}
        onDraftChange={onDraftChange}
        onFinish={onFinishEdit}
        placeholder={element.type === 'sticky' ? strings.stickyPlaceholder : strings.textPlaceholder}
      />
    );
  } else {
    switch (element.type) {
      case 'rect': {
        const radius = Math.min(element.cornerRadius ?? 0, element.width / 2, element.height / 2);
        body = (
          <div
            className="nq-canvas-shape-box"
            style={{
              borderRadius: radius,
              borderWidth: strokeWidth,
              borderStyle: strokeStyle,
              borderColor: stroke,
              background: style.fill === 'none' ? 'transparent' : shapeFillColor(style.fill, theme)
            }}
          />
        );
        break;
      }
      case 'ellipse': {
        body = (
          <div
            className="nq-canvas-shape-box"
            style={{
              borderRadius: '50%',
              borderWidth: strokeWidth,
              borderStyle: strokeStyle,
              borderColor: stroke,
              background: style.fill === 'none' ? 'transparent' : shapeFillColor(style.fill, theme)
            }}
          />
        );
        break;
      }
      case 'diamond': {
        const w = Math.max(1, element.width);
        const h = Math.max(1, element.height);
        body = (
          <svg className="nq-canvas-shape-svg" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" overflow="visible">
            <polygon
              points={`${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}`}
              fill={style.fill === 'none' ? 'none' : shapeFillColor(style.fill, theme)}
              stroke={stroke}
              strokeWidth={strokeWidth}
              strokeDasharray={dashArray}
              strokeLinejoin="round"
            />
          </svg>
        );
        break;
      }
      case 'sticky': {
        const fill = style.fill === 'none' ? 'amber' : style.fill;
        body = (
          <>
            <div
              className="nq-canvas-sticky-bg"
              style={{
                background: stickyBackgroundColor(fill, theme),
                borderColor: stickyBorderColor(fill, theme)
              }}
            />
            <div
              className="nq-canvas-text nq-canvas-text--sticky"
              dir="auto"
              style={{
                fontFamily: fontStack(style.fontFamily),
                fontSize: style.fontSize,
                textAlign: style.textAlign,
                color: stroke
              }}
            >
              {element.text}
            </div>
          </>
        );
        break;
      }
      case 'text': {
        body = (
          <div
            className="nq-canvas-text"
            dir="auto"
            style={{
              fontFamily: fontStack(style.fontFamily),
              fontSize: style.fontSize,
              textAlign: style.textAlign,
              color: stroke
            }}
          >
            {element.text}
          </div>
        );
        break;
      }
      case 'freedraw': {
        const w = Math.max(1, element.width);
        const h = Math.max(1, element.height);
        const points = element.points.map((p) => `${p.x},${p.y}`).join(' ');
        body = (
          <svg className="nq-canvas-shape-svg" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" overflow="visible">
            {element.points.length === 1 ? (
              <circle cx={element.points[0].x} cy={element.points[0].y} r={Math.max(1, strokeWidth / 2)} fill={stroke} />
            ) : (
              <polyline
                points={points}
                fill="none"
                stroke={stroke}
                strokeWidth={strokeWidth}
                strokeDasharray={dashArray}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </svg>
        );
        break;
      }
      case 'line':
      case 'arrow': {
        const linear: LinearElement = element;
        const w = Math.max(1, element.width);
        const h = Math.max(1, element.height);
        const [a, b] = linear.points;
        const headSize = Math.max(10, strokeWidth * 4 + 4);
        const mode = linear.arrowhead ?? (linear.type === 'arrow' ? 'end' : 'none');
        body = (
          <svg className="nq-canvas-shape-svg" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" overflow="visible">
            <line
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={stroke}
              strokeWidth={strokeWidth}
              strokeDasharray={dashArray}
              strokeLinecap="round"
            />
            {linear.type === 'arrow' && (mode === 'end' || mode === 'both') ? (
              <polygon points={arrowHeadPoints(b, a, headSize)} fill={stroke} />
            ) : null}
            {linear.type === 'arrow' && mode === 'both' ? (
              <polygon points={arrowHeadPoints(a, b, headSize)} fill={stroke} />
            ) : null}
          </svg>
        );
        break;
      }
      case 'image': {
        const asset = getCanvasAsset(element.assetId);
        if (asset?.dataUrl) {
          body = <img className="nq-canvas-image" src={asset.dataUrl} alt={element.alt || asset.name} draggable={false} />;
        } else {
          body = (
            <div className="nq-canvas-image-missing" style={{ borderColor: palette.muted, color: palette.muted }}>
              {strings.imageUnavailable}
            </div>
          );
        }
        break;
      }
    }
  }

  return (
    <div className="nq-canvas-el" data-el-id={element.id} data-el-type={element.type} style={wrapperStyle}>
      {body}
    </div>
  );
};
