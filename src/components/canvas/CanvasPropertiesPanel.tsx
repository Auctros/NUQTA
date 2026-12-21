import React from 'react';
import { CANVAS_PALETTE, type CanvasColor } from '../../lib/canvas/model';
import { canvasPalette } from '../../lib/canvas/palette';
import { NuqtaIcon, type IconName } from '../NuqtaIcon';
import { NuqtaSelect } from '../ui';
import type { CanvasEditor } from './useCanvasEditor';

const STROKE_WIDTHS = [1, 2, 4, 6];
const FONT_SIZES = [14, 18, 24, 32];

const COLOR_NAMES: Record<CanvasColor, { en: string; ar: string }> = {
  ink: { en: 'Ink', ar: 'حبر' },
  muted: { en: 'Muted', ar: 'هادئ' },
  accent: { en: 'Accent', ar: 'أساسي' },
  blue: { en: 'Blue', ar: 'أزرق' },
  violet: { en: 'Violet', ar: 'بنفسجي' },
  amber: { en: 'Amber', ar: 'كهرماني' },
  rose: { en: 'Rose', ar: 'وردي' },
  green: { en: 'Green', ar: 'أخضر' }
};

interface IconButtonProps {
  icon: IconName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  tone?: 'danger';
}

const IconButton: React.FC<IconButtonProps> = ({ icon, label, onClick, disabled, active, tone }) => (
  <button
    type="button"
    className={`nq-canvas-prop-icon${active ? ' is-active' : ''}${tone === 'danger' ? ' is-danger' : ''}`}
    title={label}
    aria-label={label}
    aria-pressed={active}
    disabled={disabled}
    onClick={onClick}
  >
    <NuqtaIcon name={icon} className="w-4 h-4" />
  </button>
);

interface SwatchProps {
  color: CanvasColor | 'none';
  swatchColor: string;
  label: string;
  active: boolean;
  onClick: () => void;
}

const Swatch: React.FC<SwatchProps> = ({ color, swatchColor, label, active, onClick }) => (
  <button
    type="button"
    className={`nq-canvas-swatch${active ? ' is-active' : ''}${color === 'none' ? ' is-none' : ''}`}
    title={label}
    aria-label={label}
    aria-pressed={active}
    onClick={onClick}
  >
    {color === 'none' ? null : <span className="nq-canvas-swatch-dot" style={{ background: swatchColor }} />}
  </button>
);

export interface CanvasPropertiesPanelProps {
  editor: CanvasEditor;
}

export const CanvasPropertiesPanel: React.FC<CanvasPropertiesPanelProps> = ({ editor }) => {
  const { strings, selectedElements, isAr, canvasTheme } = editor;
  if (selectedElements.length === 0) return null;

  const primary = selectedElements[0];
  const style = primary.style;
  const palette = canvasPalette(canvasTheme);
  const locked = selectedElements.every((el) => el.locked);
  const colorName = (color: CanvasColor) => (isAr ? COLOR_NAMES[color].ar : COLOR_NAMES[color].en);

  const hasText = selectedElements.some((el) => el.type === 'text' || el.type === 'sticky');
  const hasShape = selectedElements.some(
    (el) => el.type === 'rect' || el.type === 'ellipse' || el.type === 'diamond' || el.type === 'sticky'
  );
  const hasSticky = selectedElements.some((el) => el.type === 'sticky');
  const hasRect = selectedElements.some((el) => el.type === 'rect');
  const hasArrow = selectedElements.some((el) => el.type === 'arrow');
  const hasStrokePaint = selectedElements.some((el) => el.type !== 'image' && el.type !== 'sticky');
  const hasFill = hasShape;
  const hasStrokeWidth = selectedElements.some(
    (el) => el.type === 'rect' || el.type === 'ellipse' || el.type === 'diamond' || el.type === 'freedraw' || el.type === 'line' || el.type === 'arrow'
  );
  const hasStrokeStyle = selectedElements.some(
    (el) => el.type === 'rect' || el.type === 'ellipse' || el.type === 'diamond' || el.type === 'line' || el.type === 'arrow'
  );
  const hasCorner = hasRect;
  const primaryRect = selectedElements.find((el) => el.type === 'rect');
  const rounded = !!(primaryRect && primaryRect.type === 'rect' && (primaryRect.cornerRadius ?? 0) > 0);
  const primaryArrowhead =
    primary.type === 'arrow' ? primary.arrowhead ?? 'end' : 'end';

  const canGroup = selectedElements.length >= 2;
  const canUngroup = selectedElements.some((el) => !!el.groupId);
  const canAlign = selectedElements.length >= 2;
  const canDistribute = selectedElements.length >= 3;

  return (
    <aside className="nq-canvas-props" aria-label={strings.properties}>
      <div className="nq-canvas-props-head">
        <div>
          <strong>{strings.properties}</strong>
          <span>{strings.selectionCount(selectedElements.length)}</span>
        </div>
        <button
          type="button"
          className="nq-canvas-prop-icon"
          title={strings.deselect}
          aria-label={strings.deselect}
          onClick={() => editor.clearSelection()}
        >
          <NuqtaIcon name="close" className="w-4 h-4" />
        </button>
      </div>

      {locked ? (
        <p className="nq-canvas-props-hint">
          <NuqtaIcon name="lock" className="w-3.5 h-3.5" />
          <span>{strings.lockedHint}</span>
        </p>
      ) : null}

      {hasStrokePaint ? (
        <section className="nq-canvas-prop-section">
          <h3>{primary.type === 'text' ? strings.textColorLabel : strings.strokeLabel}</h3>
          <div className="nq-canvas-swatches" role="group" aria-label={primary.type === 'text' ? strings.textColorLabel : strings.strokeLabel}>
            {CANVAS_PALETTE.map((color) => (
              <Swatch
                key={color}
                color={color}
                swatchColor={palette[color]}
                label={`${primary.type === 'text' ? strings.textColorLabel : strings.strokeLabel} — ${colorName(color)}`}
                active={style.stroke === color}
                onClick={() => editor.patchStyle({ stroke: color })}
              />
            ))}
          </div>
        </section>
      ) : null}

      {hasSticky ? (
        <section className="nq-canvas-prop-section">
          <h3>{strings.stickyColorLabel}</h3>
          <div className="nq-canvas-swatches" role="group" aria-label={strings.stickyColorLabel}>
            {CANVAS_PALETTE.map((color) => (
              <button
                key={color}
                type="button"
                className={`nq-canvas-swatch nq-canvas-swatch--sticky${(style.fill === 'none' ? 'amber' : style.fill) === color ? ' is-active' : ''}`}
                title={`${strings.stickyColorLabel} — ${colorName(color)}`}
                aria-label={`${strings.stickyColorLabel} — ${colorName(color)}`}
                aria-pressed={(style.fill === 'none' ? 'amber' : style.fill) === color}
                onClick={() => editor.patchStyle({ fill: color })}
              >
                <span className="nq-canvas-swatch-dot" style={{ background: palette[color] }} />
              </button>
            ))}
          </div>
          <h3>{strings.textColorLabel}</h3>
          <div className="nq-canvas-swatches" role="group" aria-label={strings.textColorLabel}>
            {CANVAS_PALETTE.map((color) => (
              <Swatch
                key={color}
                color={color}
                swatchColor={palette[color]}
                label={`${strings.textColorLabel} — ${colorName(color)}`}
                active={style.stroke === color}
                onClick={() => editor.patchStyle({ stroke: color })}
              />
            ))}
          </div>
        </section>
      ) : null}

      {hasFill && !hasSticky ? (
        <section className="nq-canvas-prop-section">
          <h3>{strings.fillLabel}</h3>
          <div className="nq-canvas-swatches" role="group" aria-label={strings.fillLabel}>
            <Swatch
              color="none"
              swatchColor="transparent"
              label={`${strings.fillLabel} — ${strings.noneLabel}`}
              active={style.fill === 'none'}
              onClick={() => editor.patchStyle({ fill: 'none' })}
            />
            {CANVAS_PALETTE.map((color) => (
              <Swatch
                key={color}
                color={color}
                swatchColor={palette[color]}
                label={`${strings.fillLabel} — ${colorName(color)}`}
                active={style.fill === color}
                onClick={() => editor.patchStyle({ fill: color })}
              />
            ))}
          </div>
        </section>
      ) : null}

      {hasStrokeWidth ? (
        <section className="nq-canvas-prop-section">
          <h3>{strings.strokeWidthLabel}</h3>
          <div className="nq-canvas-seg nq-canvas-seg--wide" role="group" aria-label={strings.strokeWidthLabel}>
            {STROKE_WIDTHS.map((width) => (
              <button
                key={width}
                type="button"
                className={`nq-canvas-seg-btn nq-canvas-seg-btn--stroke${Math.abs(style.strokeWidth - width) < 0.01 ? ' is-active' : ''}`}
                title={`${strings.strokeWidthLabel} ${width}`}
                aria-label={`${strings.strokeWidthLabel} ${width}`}
                aria-pressed={Math.abs(style.strokeWidth - width) < 0.01}
                onClick={() => editor.patchStyle({ strokeWidth: width })}
              >
                <span className="nq-canvas-stroke-sample" style={{ height: Math.max(1, width) }} />
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {hasStrokeStyle ? (
        <section className="nq-canvas-prop-section">
          <h3>{strings.strokeStyleLabel}</h3>
          <div className="nq-canvas-seg nq-canvas-seg--wide" role="group" aria-label={strings.strokeStyleLabel}>
            {(['solid', 'dashed', 'dotted'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                className={`nq-canvas-seg-btn${style.strokeStyle === mode ? ' is-active' : ''}`}
                aria-pressed={style.strokeStyle === mode}
                onClick={() => editor.patchStyle({ strokeStyle: mode })}
              >
                {mode === 'solid' ? strings.solid : mode === 'dashed' ? strings.dashed : strings.dotted}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {hasCorner ? (
        <section className="nq-canvas-prop-section">
          <h3>{strings.cornerLabel}</h3>
          <div className="nq-canvas-seg nq-canvas-seg--wide" role="group" aria-label={strings.cornerLabel}>
            <button
              type="button"
              className={`nq-canvas-seg-btn${!rounded ? ' is-active' : ''}`}
              aria-pressed={!rounded}
              onClick={() => editor.setRectCornerRadius(false)}
            >
              <NuqtaIcon name="square" className="w-3.5 h-3.5" />
              <span>{strings.cornerSharp}</span>
            </button>
            <button
              type="button"
              className={`nq-canvas-seg-btn${rounded ? ' is-active' : ''}`}
              aria-pressed={rounded}
              onClick={() => editor.setRectCornerRadius(true)}
            >
              <NuqtaIcon name="rounded-square" className="w-3.5 h-3.5" />
              <span>{strings.cornerRound}</span>
            </button>
          </div>
        </section>
      ) : null}

      {hasArrow ? (
        <section className="nq-canvas-prop-section">
          <h3>{strings.arrowheadLabel}</h3>
          <div className="nq-canvas-seg nq-canvas-seg--wide" role="group" aria-label={strings.arrowheadLabel}>
            {(['none', 'end', 'both'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                className={`nq-canvas-seg-btn${primaryArrowhead === mode ? ' is-active' : ''}`}
                aria-pressed={primaryArrowhead === mode}
                onClick={() => editor.applyArrowhead(mode)}
              >
                {mode === 'none' ? strings.arrowNone : mode === 'end' ? strings.arrowEnd : strings.arrowBoth}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {hasText ? (
        <section className="nq-canvas-prop-section">
          <h3>{strings.fontLabel}</h3>
          <NuqtaSelect
            value={style.fontFamily}
            ariaLabel={strings.fontLabel}
            size="sm"
            className="w-full"
            onChange={(event) => {
              const value = event.target.value;
              if (value === 'sans' || value === 'serif' || value === 'mono') {
                editor.patchStyle({ fontFamily: value });
              }
            }}
          >
            <option value="sans">{strings.fontSans}</option>
            <option value="serif">{strings.fontSerif}</option>
            <option value="mono">{strings.fontMono}</option>
          </NuqtaSelect>

          <h3 className="nq-canvas-prop-subhead">{strings.fontSizeLabel}</h3>
          <div className="nq-canvas-seg nq-canvas-seg--wide" role="group" aria-label={strings.fontSizeLabel}>
            {FONT_SIZES.map((size) => (
              <button
                key={size}
                type="button"
                className={`nq-canvas-seg-btn${Math.abs(style.fontSize - size) < 0.01 ? ' is-active' : ''}`}
                title={`${strings.fontSizeLabel} ${size}`}
                aria-label={`${strings.fontSizeLabel} ${size}`}
                aria-pressed={Math.abs(style.fontSize - size) < 0.01}
                onClick={() => editor.patchStyle({ fontSize: size })}
              >
                {size}
              </button>
            ))}
          </div>

          <h3 className="nq-canvas-prop-subhead">{strings.textAlignLabel}</h3>
          <div className="nq-canvas-prop-row" role="group" aria-label={strings.textAlignLabel}>
            <IconButton
              icon="align-left"
              label={strings.alignLeft}
              active={style.textAlign === 'left'}
              onClick={() => editor.patchStyle({ textAlign: 'left' })}
            />
            <IconButton
              icon="align-center"
              label={strings.alignCenter}
              active={style.textAlign === 'center'}
              onClick={() => editor.patchStyle({ textAlign: 'center' })}
            />
            <IconButton
              icon="align-right"
              label={strings.alignRight}
              active={style.textAlign === 'right'}
              onClick={() => editor.patchStyle({ textAlign: 'right' })}
            />
          </div>
        </section>
      ) : null}

      <section className="nq-canvas-prop-section">
        <h3>{strings.opacityLabel}</h3>
        <div className="nq-canvas-opacity">
          <input
            type="range"
            className="nq-canvas-range"
            min={10}
            max={100}
            step={5}
            value={Math.round((primary.opacity ?? 1) * 100)}
            aria-label={strings.opacityLabel}
            onPointerDown={() => editor.beginGesture()}
            onPointerUp={() => editor.endGesture()}
            onKeyDown={(event) => {
              if (
                ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(
                  event.key
                )
              ) {
                editor.beginGesture();
              }
            }}
            onKeyUp={() => editor.endGesture()}
            onBlur={() => editor.endGesture()}
            onChange={(event) => editor.applySelectionOpacity(Number(event.target.value) / 100, true)}
          />
          <span>{Math.round((primary.opacity ?? 1) * 100)}%</span>
        </div>
      </section>

      {canAlign ? (
        <section className="nq-canvas-prop-section">
          <h3>{strings.alignLabel}</h3>
          <div className="nq-canvas-prop-grid" role="group" aria-label={strings.alignLabel}>
            <IconButton icon="align-left" label={strings.alignLeftEdge} onClick={() => editor.alignSelection('left')} />
            <IconButton icon="align-center" label={strings.alignCenterX} onClick={() => editor.alignSelection('center-x')} />
            <IconButton icon="align-right" label={strings.alignRightEdge} onClick={() => editor.alignSelection('right')} />
            <IconButton icon="align-top" label={strings.alignTopEdge} onClick={() => editor.alignSelection('top')} />
            <IconButton icon="align-middle" label={strings.alignCenterY} onClick={() => editor.alignSelection('center-y')} />
            <IconButton icon="align-bottom" label={strings.alignBottomEdge} onClick={() => editor.alignSelection('bottom')} />
            {canDistribute ? (
              <>
                <IconButton
                  icon="distribute-h"
                  label={strings.distributeH}
                  onClick={() => editor.distributeSelection('horizontal')}
                />
                <IconButton
                  icon="distribute-v"
                  label={strings.distributeV}
                  onClick={() => editor.distributeSelection('vertical')}
                />
              </>
            ) : null}
          </div>
        </section>
      ) : null}

      <section className="nq-canvas-prop-section">
        <h3>{strings.actionsLabel}</h3>
        <div className="nq-canvas-prop-grid" role="group" aria-label={strings.actionsLabel}>
          <IconButton icon="duplicate" label={strings.duplicate} onClick={() => editor.duplicateSelection()} />
          <IconButton
            icon={canUngroup ? 'ungroup' : 'group'}
            label={canUngroup ? strings.ungroup : strings.group}
            disabled={!canUngroup && !canGroup}
            onClick={() => (canUngroup ? editor.ungroupSelection() : editor.groupSelection())}
          />
          <IconButton icon="front" label={strings.bringFront} onClick={() => editor.reorderSelection('front')} />
          <IconButton icon="forward" label={strings.bringForward} onClick={() => editor.reorderSelection('forward')} />
          <IconButton icon="backward" label={strings.sendBackward} onClick={() => editor.reorderSelection('backward')} />
          <IconButton icon="back" label={strings.sendBack} onClick={() => editor.reorderSelection('back')} />
          <IconButton
            icon={locked ? 'unlock' : 'lock'}
            label={locked ? strings.unlock : strings.lock}
            active={locked}
            onClick={() => editor.lockSelection(!locked)}
          />
          <IconButton icon="trash" label={strings.deleteAction} tone="danger" onClick={() => editor.deleteSelection()} />
        </div>
      </section>
    </aside>
  );
};
