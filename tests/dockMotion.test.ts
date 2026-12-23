import { describe, expect, it } from 'vitest';
import {
  DOCK_MAX_SCALE,
  DOCK_PROXIMITY_RANGE,
  dockScaleForDistance
} from '../src/components/dock/dockMotion';

describe('Dock proximity curve', () => {
  it('peaks at the pointer and returns to rest at the edge of the range', () => {
    expect(dockScaleForDistance(0)).toBe(DOCK_MAX_SCALE);
    expect(dockScaleForDistance(DOCK_PROXIMITY_RANGE)).toBe(1);
    expect(dockScaleForDistance(DOCK_PROXIMITY_RANGE + 40)).toBe(1);
  });

  it('magnifies neighbours less than the hovered icon and never overshoots', () => {
    const near = dockScaleForDistance(20);
    const neighbour = dockScaleForDistance(70);
    expect(near).toBeGreaterThan(neighbour);
    expect(neighbour).toBeGreaterThan(1);
    expect(near).toBeLessThanOrEqual(DOCK_MAX_SCALE);
  });

  it('tolerates malformed input without poisoning the icon transform', () => {
    expect(dockScaleForDistance(Number.NaN)).toBe(1);
    expect(dockScaleForDistance(0, 1)).toBe(1);
    expect(dockScaleForDistance(0, 1.2, 0)).toBe(1);
  });
});
