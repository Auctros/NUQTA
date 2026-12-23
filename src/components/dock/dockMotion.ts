/** The dock's pointer-proximity curve. Pure so the shape can be tested without layout. */
export const DOCK_MAX_SCALE = 1.28;
export const DOCK_PROXIMITY_RANGE = 116;

export function dockScaleForDistance(
  distance: number,
  maxScale = DOCK_MAX_SCALE,
  range = DOCK_PROXIMITY_RANGE
): number {
  if (!Number.isFinite(distance) || range <= 0 || maxScale <= 1) return 1;
  const ratio = Math.max(0, Math.min(1, 1 - Math.abs(distance) / range));
  // Smoothstep keeps the centre plateau soft and the edge of the range continuous.
  const eased = ratio * ratio * (3 - 2 * ratio);
  return 1 + (maxScale - 1) * eased;
}
