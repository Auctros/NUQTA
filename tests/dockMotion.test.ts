import { describe, expect, it } from 'vitest';
import {
  DOCK_MAX_SCALE,
  DOCK_PROXIMITY_RANGE,
  dockProximity,
  dockScaleForDistance,
  dockSizeForDistance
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

  it('interpolates the item size itself, not just a transform', () => {
    expect(dockSizeForDistance(0, 40, 60, 120)).toBe(60);
    expect(dockSizeForDistance(120, 40, 60, 120)).toBe(40);
    expect(dockSizeForDistance(Number.NaN, 40, 60, 120)).toBe(40);
  });

  it('lets strength bend the curve while keeping the influence radius', () => {
    const flat = dockProximity(60, 120, 0.5);
    const eager = dockProximity(60, 120, 1.8);
    expect(eager).toBeGreaterThan(flat);
    expect(dockProximity(180, 120, 2)).toBe(0);
  });
});
