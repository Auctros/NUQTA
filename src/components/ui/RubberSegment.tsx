import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SPRING_RECT, useReducedMotion } from '../../lib/motion';
import { springParams, springStep } from '../../lib/useSpringValue';

/* ============================================================
   NUQTA — rubber segment
   ------------------------------------------------------------
   Reference: React Bits "Rubber Segment".

   This is *not* a sliding segmented control with a nicer easing. The thumb has
   physical movement:

   - the leading edge stretches toward the destination,
   - the trailing edge follows with a delay, so the thumb elongates in flight,
   - the thumb squashes when it lands,
   - the selected thumb can be dragged, and pointer velocity decides whether it
     flicks on or snaps back,
   - dragging past either end produces a rubber-band that resists and springs
     back,
   - reduced motion jumps straight to the target.

   Two independent springs (leading and trailing edge) are what produce the
   stretch. A single spring on `left`/`width` can only translate a rigid box, so
   the elongation would have to be faked with a scale transform, which distorts
   the label. Here the box genuinely changes width.

   Deliberately distinct from `SegmentedControl` (plain glide) and `LiquidTabs`
   (content-sized tabs, stretch along travel). The three must not converge.
   ============================================================ */

export interface RubberSegmentOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  disabled?: boolean;
  ariaLabel?: string;
}

export interface RubberSegmentProps<T extends string> {
  options: RubberSegmentOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  /** Equal-width segments; when false each segment hugs its content. */
  equal?: boolean;
  className?: string;
  remeasureKey?: string;
}

/** How far past either end the thumb may be dragged, as a fraction of its width. */
const RUBBER_LIMIT = 0.35;
/** A drag shorter than this is a tap, not a flick. */
const DRAG_THRESHOLD_PX = 6;

interface EdgeState {
  x: number;
  v: number;
}

export function RubberSegment<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  equal = true,
  className = '',
  remeasureKey
}: RubberSegmentProps<T>): React.ReactElement {
  const reduced = useReducedMotion();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLSpanElement | null>(null);
  const buttonRefs = useRef<Map<T, HTMLButtonElement>>(new Map());
  const frameRef = useRef<number | null>(null);

  // Leading edge = the side the thumb is travelling toward; trailing edge lags.
  const leadRef = useRef<EdgeState>({ x: 0, v: 0 });
  const trailRef = useRef<EdgeState>({ x: 0, v: 0 });
  const [ready, setReady] = useState(false);
  const [dragging, setDragging] = useState(false);

  const suppressClickRef = useRef(false);

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    lastX: number;
    lastT: number;
    velocity: number;
    moved: boolean;
    baseLeft: number;
    baseWidth: number;
  } | null>(null);

  const geometryFor = useCallback(
    (target: T): { left: number; width: number } | null => {
      const root = rootRef.current;
      const button = buttonRefs.current.get(target);
      if (!root || !button) return null;
      const rootBox = root.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      return { left: box.left - rootBox.left, width: box.width };
    },
    []
  );

  const settle = useCallback(
    (left: number, width: number, instant: boolean) => {
      const thumb = thumbRef.current;
      if (!thumb) return;
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;

      if (instant) {
        leadRef.current = { x: left, v: 0 };
        trailRef.current = { x: left + width, v: 0 };
        thumb.style.transform = `translateX(${left}px)`;
        thumb.style.width = `${width}px`;
        setReady(true);
        return;
      }

      // The edge in the direction of travel must be the one that gets there
      // first. Assigning the faster spring to the *leading* edge — rather than to
      // the left edge — is what stops the two edges crossing, which would pinch
      // the thumb to a line instead of stretching it.
      const fast = springParams({ visualDuration: 0.18, bounce: 0.3 });
      const slow = springParams({ visualDuration: 0.21, bounce: 0.16 });
      const targetTrail = left + width;
      const movingRight = left >= leadRef.current.x;
      const leftSpring = movingRight ? slow : fast;
      const rightSpring = movingRight ? fast : slow;
      const dt = 1 / 60;

      const tick = () => {
        // leftEdge/rightEdge: `leadRef` holds the left edge, `trailRef` the right.
        leadRef.current = springStep(leadRef.current, left, leftSpring.omega, leftSpring.zeta, dt);
        trailRef.current = springStep(trailRef.current, targetTrail, rightSpring.omega, rightSpring.zeta, dt);

        const x = leadRef.current.x;
        // Floor and cap the width. The gap between the edges grows with the
        // distance travelled, so a long jump would otherwise smear the thumb
        // across half the track. Capping it keeps the stretch readable as a
        // material property rather than a size change; the floor stops the edges
        // crossing and pinching the thumb to a sliver on landing.
        const w = Math.min(width * 1.45, Math.max(width * 0.55, trailRef.current.x - leadRef.current.x));
        const thumb = thumbRef.current;
        if (thumb) {
          thumb.style.transform = `translateX(${x}px)`;
          thumb.style.width = `${w}px`;
        }

        const settled =
          Math.abs(leadRef.current.x - left) < 0.4 &&
          Math.abs(leadRef.current.v) < 6 &&
          Math.abs(trailRef.current.x - targetTrail) < 0.4 &&
          Math.abs(trailRef.current.v) < 6;

        if (settled) {
          leadRef.current = { x: left, v: 0 };
          trailRef.current = { x: targetTrail, v: 0 };
          if (thumb) {
            thumb.style.transform = `translateX(${left}px)`;
            thumb.style.width = `${width}px`;
          }
          frameRef.current = null;
          return;
        }
        frameRef.current = requestAnimationFrame(tick);
      };

      frameRef.current = requestAnimationFrame(tick);
      setReady(true);
    },
    []
  );

  // Geometry the thumb was last told to occupy. The resize observer compares
  // against it so a re-measure only repositions when the box genuinely changed;
  // otherwise every selection change would also trigger an "instant" settle and
  // cut the travel animation short.
  const appliedRef = useRef<{ left: number; width: number } | null>(null);
  const firstMeasureRef = useRef(true);
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    const g = geometryFor(value);
    if (!g) return;
    // First paint has nothing to travel from, so it must not fly in from the
    // left edge; afterwards the selection change is a real move.
    const instant = reduced || firstMeasureRef.current;
    firstMeasureRef.current = false;
    appliedRef.current = g;
    settle(g.left, g.width, instant);
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
  }, [value, reduced, settle, geometryFor, remeasureKey]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (dragRef.current) return;
      const g = geometryFor(valueRef.current);
      if (!g) return;
      const applied = appliedRef.current;
      const changed =
        !applied || Math.abs(applied.left - g.left) > 0.5 || Math.abs(applied.width - g.width) > 0.5;
      if (!changed) return;
      appliedRef.current = g;
      settle(g.left, g.width, true);
    });
    observer.observe(root);
    buttonRefs.current.forEach((b) => observer.observe(b));
    return () => observer.disconnect();
  }, [geometryFor, settle]);

  const enabled = options.filter((o) => !o.disabled);

  const pick = (next: T) => {
    // A drag ends with a click on whichever label it finished over. That click
    // is part of the gesture, not a separate selection, so it must not fire.
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (next === value) return;
    onChange(next);
  };

  /* ---------- drag ---------- */

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (reduced) return;
    const root = rootRef.current;
    const thumb = thumbRef.current;
    if (!root || !thumb) return;

    // The labels sit above the thumb, so a press always lands on a button and
    // never on the thumb itself. Dragging is therefore allowed only when the
    // pressed segment is the selected one — the thumb is where you are already
    // touching. Pressing a different segment is a tap, which selects it.
    const pressed = (event.target as HTMLElement).closest('.rubber-segment-option');
    const activeButton = buttonRefs.current.get(value);
    if (!pressed || pressed !== activeButton) return;

    const thumbBox0 = thumb.getBoundingClientRect();
    const insideThumb =
      event.clientX >= thumbBox0.left - 2 &&
      event.clientX <= thumbBox0.right + 2 &&
      event.clientY >= thumbBox0.top - 2 &&
      event.clientY <= thumbBox0.bottom + 2;
    if (!insideThumb) return;

    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;

    const rootBox = root.getBoundingClientRect();
    const thumbBox = thumb.getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      lastX: event.clientX,
      lastT: performance.now(),
      velocity: 0,
      moved: false,
      baseLeft: thumbBox.left - rootBox.left,
      baseWidth: thumbBox.width
    };
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const root = rootRef.current;
    const thumb = thumbRef.current;
    if (!root || !thumb) return;

    const dx = event.clientX - drag.startX;
    if (Math.abs(dx) > DRAG_THRESHOLD_PX) drag.moved = true;

    const rootBox = root.getBoundingClientRect();
    const minLeft = 0;
    const maxLeft = Math.max(0, rootBox.width - drag.baseWidth);
    let next = drag.baseLeft + dx;

    // Rubber band past either end: the further out, the less it follows.
    if (next < minLeft) {
      const over = minLeft - next;
      next = minLeft - (1 - 1 / (over / (drag.baseWidth * RUBBER_LIMIT) + 1)) * drag.baseWidth * RUBBER_LIMIT;
    } else if (next > maxLeft) {
      const over = next - maxLeft;
      next = maxLeft + (1 - 1 / (over / (drag.baseWidth * RUBBER_LIMIT) + 1)) * drag.baseWidth * RUBBER_LIMIT;
    }

    thumb.style.transform = `translateX(${next}px)`;
    thumb.style.width = `${drag.baseWidth}px`;

    const now = performance.now();
    const dt = Math.max(1, now - drag.lastT);
    drag.velocity = ((event.clientX - drag.lastX) / dt) * 1000;
    drag.lastX = event.clientX;
    drag.lastT = now;
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (drag.moved) suppressClickRef.current = true;

    if (cancelled) {
      const g = geometryFor(value);
      if (g) settle(g.left, g.width, reduced);
      return;
    }

    // A tap without movement keeps the current selection; a drag picks the
    // segment under the thumb's centre.
    if (!drag.moved) {
      const g = geometryFor(value);
      if (g) settle(g.left, g.width, reduced);
      return;
    }

    const root = rootRef.current;
    const thumb = thumbRef.current;
    if (!root || !thumb) return;
    const rootBox = root.getBoundingClientRect();
    const thumbBox = thumb.getBoundingClientRect();
    const centre = thumbBox.left - rootBox.left + thumbBox.width / 2;

    let closest: T | null = null;
    let closestDist = Infinity;
    enabled.forEach((option) => {
      const g = geometryFor(option.value);
      if (!g) return;
      const optionCentre = g.left + g.width / 2;
      const dist = Math.abs(optionCentre - centre);
      if (dist < closestDist) {
        closestDist = dist;
        closest = option.value;
      }
    });

    if (closest && closest !== value) {
      onChange(closest);
    } else {
      const g = geometryFor(value);
      if (g) {
        appliedRef.current = g;
        settle(g.left, g.width, reduced);
      }
    }
  };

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

  const selectedIndex = Math.max(0, options.findIndex((o) => o.value === value));

  return (
    <div
      ref={rootRef}
      role="radiogroup"
      aria-label={ariaLabel}
      data-rubber-ready={ready ? 'true' : 'false'}
      data-dragging={dragging ? 'true' : 'false'}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => endDrag(e, false)}
      onPointerCancel={(e) => endDrag(e, true)}
      onLostPointerCapture={(e) => endDrag(e, true)}
      className={`rubber-segment ${equal ? 'is-equal' : 'is-hug'} ${className}`.trim()}
    >
      <span ref={thumbRef} className="rubber-segment-thumb" aria-hidden="true" />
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
            tabIndex={active ? 0 : index === selectedIndex ? 0 : -1}
            data-active={active ? 'true' : 'false'}
            onClick={() => pick(option.value)}
            className="rubber-segment-option"
          >
            {option.icon}
            {option.label !== undefined && <span>{option.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
