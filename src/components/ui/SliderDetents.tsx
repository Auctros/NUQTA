import React, { useCallback, useRef, useState } from 'react';
import { useReducedMotion } from '../../lib/motion';

/* ============================================================
   NUQTA — slider with detents
   ------------------------------------------------------------
   Reference: interior.dev "Slider Detents".

   A native range input still owns the value: pointer capture, touch, keyboard
   and form semantics all come from the platform. This wrapper adds only the
   two things the spec asks for that an `<input type="range">` cannot express:

   1. Marked detents drawn on the track, so a meaningful value is visible
      before you drag to it.
   2. A light magnetic pull toward the nearest detent while dragging. The pull
      is a *display* effect only — `onChange` always receives the real value
      under the pointer, so a caller never gets a value the user did not ask
      for. Committing on release is the browser's job.

   The detents must be values the domain actually considers meaningful (in the
   What-If engine they are the labelled brackets 30/70/85/100). Do not pass an
   arbitrary tick list — an invented detent is the same lie as an invented
   denominator.
   ============================================================ */

export interface SliderDetent {
  value: number;
  label: string;
  /** Extra emphasis — used by the What-If engine for real named milestones. */
  accent?: boolean;
}

export interface SliderDetentsProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (next: number) => void;
  /** Values that are meaningful in the domain. Rendered as marks on the track. */
  detents: SliderDetent[];
  /** Accessible name for the input. */
  label: string;
  /** Screen-reader text mapping the value to its bracket, e.g. "85% (High Craft)". */
  valueText?: (value: number) => string;
  isAr?: boolean;
  className?: string;
  /** Binds the caller's `<label htmlFor>` to the real input. */
  id?: string;
}

/** Distance, in slider units, at which the magnetic pull starts to fade in. */
const PULL_RADIUS = 6;

export const SliderDetents: React.FC<SliderDetentsProps> = ({
  value,
  min,
  max,
  step = 1,
  onChange,
  detents,
  label,
  valueText,
  isAr = false,
  className = '',
  id
}) => {
  const reduced = useReducedMotion();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hovered, setHovered] = useState<number | null>(null);

  const span = Math.max(1, max - min);
  const pct = (v: number) => ((v - min) / span) * 100;

  // The pull is a transform on the knob, never a different value: on release
  // the knob snaps back onto the true position, so what you see cannot drift
  // away from what is stored.
  const nearest = detents.reduce<SliderDetent | null>((best, d) => {
    if (!best) return d;
    return Math.abs(d.value - value) < Math.abs(best.value - value) ? d : best;
  }, null);

  const pull = (() => {
    if (reduced || !dragging || !nearest) return 0;
    const distance = Math.abs(nearest.value - value);
    if (distance === 0 || distance > PULL_RADIUS) return 0;
    const strength = 1 - distance / PULL_RADIUS;
    // Pixels at the current width; a fixed px pull on a wide track reads as
    // nothing, and on a narrow one would overshoot the neighbouring detent.
    const width = inputRef.current?.getBoundingClientRect().width ?? 0;
    const pxPerUnit = width / span;
    const maxPull = pxPerUnit * Math.min(4, PULL_RADIUS / 2);
    return Math.sign(nearest.value - value) * maxPull * strength * strength;
  })();

  const handleChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => onChange(Number(event.target.value)),
    [onChange]
  );

  return (
    <div
      className={`slider-detents ${className}`.trim()}
      data-dragging={dragging ? 'true' : 'false'}
      dir={isAr ? 'rtl' : 'ltr'}
    >
      <div className="slider-detents-track">
        <input
          ref={inputRef}
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={handleChange}
          onPointerDown={() => setDragging(true)}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
          onBlur={() => setDragging(false)}
          aria-label={label}
          aria-valuetext={valueText ? valueText(value) : undefined}
          className="slider-detents-input"
          style={pull ? { transform: `translateX(${pull}px)` } : undefined}
        />

        {/* Marks sit after the input so the pull cannot move them. */}
        <div className="slider-detents-marks" aria-hidden="true">
          {detents.map((d) => (
            <span
              key={d.value}
              className="slider-detents-mark"
              data-accent={d.accent ? 'true' : 'false'}
              data-reached={value >= d.value ? 'true' : 'false'}
              style={{ insetInlineStart: `${pct(d.value)}%` }}
            />
          ))}
        </div>
      </div>

      <div className="slider-detents-labels">
        {detents.map((d) => (
          <button
            key={d.value}
            type="button"
            className="slider-detents-label"
            data-active={value === d.value ? 'true' : 'false'}
            data-near={hovered === d.value ? 'true' : 'false'}
            style={{ insetInlineStart: `${pct(d.value)}%` }}
            onMouseEnter={() => setHovered(d.value)}
            onMouseLeave={() => setHovered(null)}
            onFocus={() => setHovered(d.value)}
            onBlur={() => setHovered(null)}
            // A detent label is also a shortcut: picking a named bracket is the
            // whole reason the brackets exist.
            onClick={() => onChange(d.value)}
          >
            {d.label}
          </button>
        ))}
      </div>
    </div>
  );
};
