/** The dock's pointer-proximity maths. Pure so the wave shape can be tested without layout. */
export const DOCK_MAX_SCALE = 1.28;
export const DOCK_PROXIMITY_RANGE = 116;

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

/**
 * Distance -> 0..1 proximity with a smoothstep shoulder.
 * `strength` bends the curve without changing the influence radius: values above 1
 * make the wave more eager near the pointer, values below 1 make it flatter.
 */
export function dockProximity(distance: number, range: number, strength = 1): number {
  if (!Number.isFinite(distance) || range <= 0) return 0;
  const ratio = clamp01(1 - Math.abs(distance) / range);
  const eased = ratio * ratio * (3 - 2 * ratio);
  return clamp01(Math.pow(eased, 1 / Math.max(0.1, strength)));
}

/** Interpolate a size (not a transform scale) so the item itself can grow in the flex row. */
export function dockSizeForDistance(
  distance: number,
  baseSize: number,
  maxSize: number,
  range: number,
  strength = 1
): number {
  if (!Number.isFinite(distance) || range <= 0 || maxSize <= baseSize) return baseSize;
  return baseSize + (maxSize - baseSize) * dockProximity(distance, range, strength);
}

/** Kept for the sidebar-like callers and the motion test: size expressed as a scale. */
export function dockScaleForDistance(
  distance: number,
  maxScale = DOCK_MAX_SCALE,
  range = DOCK_PROXIMITY_RANGE,
  strength = 1
): number {
  if (!Number.isFinite(distance) || range <= 0 || maxScale <= 1) return 1;
  return 1 + (maxScale - 1) * dockProximity(distance, range, strength);
}
