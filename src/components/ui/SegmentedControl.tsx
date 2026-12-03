import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SPRING_RECT, useReducedMotion } from '../../lib/motion';
import { springParams, springStep } from '../../lib/useSpringValue';

/* ============================================================
   NUQTA — segmented control
   ------------------------------------------------------------
   Reference: interior.dev "Segmented Control".

   One shared thumb glides between equal-width options; the labels never move.
   This is the *plain* segmented control: the thumb keeps its shape and only
   its position is animated.

   Deliberately distinct from `LiquidTabs` and from `RubberSegment`:
   - `LiquidTabs` stretches the indicator along its travel (a liquid surface),
     and is used where the indicator must hug content-sized tabs.
   - `RubberSegment` gives the thumb real drag physics.
   - this one is the quiet glide the spec asks for on ordinary view switches.

   Accessibility follows the WAI-ARIA radio-group pattern used by segmented
   controls: roving tabindex, arrows (RTL-aware), Home/End, disabled options
   skipped, and no change event when the selected option is re-picked.
   ============================================================ */

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  disabled?: boolean;
  /** Accessible name when `label` is an icon only. */
  ariaLabel?: string;
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  /** Accessible name for the group. */
  ariaLabel: string;
  /** Stretch to the container instead of hugging the labels. */
  block?: boolean;
  className?: string;
  /** Re-measure when labels or the writing direction change. */
  remeasureKey?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  block = false,
  className = '',
  remeasureKey
}: SegmentedControlProps<T>): React.ReactElement {
  const reduced = useReducedMotion();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLSpanElement | null>(null);
  const buttonRefs = useRef<Map<T, HTMLButtonElement>>(new Map());
  const frameRef = useRef<number | null>(null);
  const [ready, setReady] = useState(false);

  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );

  const targetRect = useCallback((): { x: number; width: number } | null => {
    const root = rootRef.current;
    const button = buttonRefs.current.get(value);
    if (!root || !button) return null;
    const rootBox = root.getBoundingClientRect();
    const box = button.getBoundingClientRect();
    // Measured against the real boxes so RTL needs no special case: `left`
    // already reflects the visual order.
    return { x: box.left - rootBox.left, width: box.width };
  }, [value]);

  // The thumb is driven by a local spring integrator, the same foundation the
  // travelling highlight uses, so the glide decelerates instead of easing out.
  useEffect(() => {
    const thumb = thumbRef.current;
    const target = targetRect();
    if (!thumb || !target) return;

    if (reduced) {
      thumb.style.transform = `translateX(${target.x}px)`;
      thumb.style.width = `${target.width}px`;
      setReady(true);
      return;
    }

    const { omega, zeta } = springParams(SPRING_RECT.bouncy);
    let current = { x: target.x, v: 0 };
    let currentWidth = { x: target.width, v: 0 };

    const tick = () => {
      const dt = 1 / 60;
      current = springStep(current, target.x, omega, zeta, dt);
      currentWidth = springStep(currentWidth, target.width, omega, zeta, dt);
      thumb.style.transform = `translateX(${current.x}px)`;
      thumb.style.width = `${currentWidth.x}px`;
      const settled =
        Math.abs(current.x - target.x) < 0.4 && Math.abs(current.v) < 4 &&
        Math.abs(currentWidth.x - target.width) < 0.4 && Math.abs(currentWidth.v) < 4;
      if (settled) {
        thumb.style.transform = `translateX(${target.x}px)`;
        thumb.style.width = `${target.width}px`;
        frameRef.current = null;
        return;
      }
      frameRef.current = requestAnimationFrame(tick);
    };

    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(tick);
    setReady(true);

    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
  }, [targetRect, reduced, remeasureKey]);

  // Fonts and container width both change the target box without a state change.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const target = targetRect();
      const thumb = thumbRef.current;
      if (target && thumb) {
        thumb.style.transform = `translateX(${target.x}px)`;
        thumb.style.width = `${target.width}px`;
      }
    });
    observer.observe(root);
    buttonRefs.current.forEach((b) => observer.observe(b));
    return () => observer.disconnect();
  }, [targetRect]);

  const pick = (next: T) => {
    // Re-picking the active option is a no-op: firing `onChange` would make
    // callers think the selection moved when nothing changed.
    if (next === value) return;
    onChange(next);
  };

  const enabled = options.filter((o) => !o.disabled);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const keys = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    if (enabled.length === 0) return;

    const rtl = window.getComputedStyle(event.currentTarget).direction === 'rtl';
    const forward = event.key === 'ArrowDown' || (rtl ? event.key === 'ArrowLeft' : event.key === 'ArrowRight');
    const backward = event.key === 'ArrowUp' || (rtl ? event.key === 'ArrowRight' : event.key === 'ArrowLeft');

    const currentPos = enabled.findIndex((o) => o.value === value);
    let nextPos = currentPos;
    if (event.key === 'Home') nextPos = 0;
    else if (event.key === 'End') nextPos = enabled.length - 1;
    else if (forward) nextPos = (currentPos + 1) % enabled.length;
    else if (backward) nextPos = (currentPos - 1 + enabled.length) % enabled.length;

    if (nextPos === currentPos) return;
    event.preventDefault();
    const nextValue = enabled[nextPos].value;
    onChange(nextValue);
    buttonRefs.current.get(nextValue)?.focus();
  };

  return (
    <div
      ref={rootRef}
      role="radiogroup"
      aria-label={ariaLabel}
      data-segmented-ready={ready ? 'true' : 'false'}
      onKeyDown={onKeyDown}
      className={`segmented-control ${block ? 'is-block' : ''} ${className}`.trim()}
    >
      <span ref={thumbRef} className="segmented-thumb" aria-hidden="true" />
      {options.map((option, index) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            ref={(node) => {
              if (node) buttonRefs.current.set(option.value, node);
              else buttonRefs.current.delete(option.value);
            }}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={option.ariaLabel}
            disabled={option.disabled}
            // Roving tabindex: Tab reaches the group once, arrows move inside it.
            tabIndex={active ? 0 : index === selectedIndex ? 0 : -1}
            data-active={active ? 'true' : 'false'}
            onClick={() => pick(option.value)}
            className="segmented-option"
          >
            {option.icon}
            {option.label !== undefined && <span>{option.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
