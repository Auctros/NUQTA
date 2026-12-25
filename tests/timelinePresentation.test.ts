import { describe, it, expect } from 'vitest';
import { aggregateTimelineItems } from '../src/lib/timeline/aggregate';
import { dateAtTrackPosition, defaultRangeEnd, timeAtTrackPosition } from '../src/lib/timeline/creation';
import { layoutLane, TIMELINE_ROW_H } from '../src/lib/timeline/layout';
import { familyOf, isAggregate, itemMeta, itemTypeLabel, laneDescription } from '../src/lib/timeline/presentation';
import type { TimelineItem } from '../src/lib/timeline/types';

function item(overrides: Partial<TimelineItem> & Pick<TimelineItem, 'id' | 'title' | 'start'>): TimelineItem {
  return {
    domain: 'tasks',
    reality: 'planned',
    kind: 'point',
    allDay: true,
    entityId: overrides.id,
    source: 'tasks',
    ...overrides
  };
}

describe('Timeline 2.0 — presentation vocabulary', () => {
  it('names a record by its family and the active language', () => {
    expect(itemTypeLabel(item({ id: 't', title: 'Task', start: new Date(2026, 11, 1) }), false)).toBe('Task');
    expect(itemTypeLabel(item({ id: 'm', title: 'Milestone', start: new Date(2026, 11, 1), kind: 'milestone' }), false)).toBe(
      'Milestone'
    );
    expect(itemTypeLabel(item({ id: 'f', title: 'Focus', start: new Date(2026, 11, 1), domain: 'focus', reality: 'actual' }), true)).toBe(
      'تركيز'
    );
  });

  it('keeps planned and actual families visibly distinct', () => {
    expect(familyOf(item({ id: 'p', title: 'Planned', start: new Date(2026, 11, 1) }))).toBe('task');
    expect(
      familyOf(item({ id: 'a', title: 'Actual', start: new Date(2026, 11, 1), reality: 'actual', kind: 'span' }))
    ).toBe('event');
  });

  it('describes a lane in both languages and an aggregate flag from its count', () => {
    expect(laneDescription('goals', false)).toMatch(/Goals/);
    expect(laneDescription('goals', true)).toContain('أهداف');
    const aggregate: TimelineItem = {
      ...item({ id: 'agg', title: 'Habit', start: new Date(2026, 11, 1) }),
      aggregateCount: 4,
      aggregateLabel: '4 completed'
    };
    expect(isAggregate(aggregate)).toBe(true);
    expect(itemMeta(aggregate, false)).toBe('4 completed');
  });
});

describe('Timeline 2.0 — direct creation vocabulary', () => {
  it('snaps a click to a quarter hour at time zoom and to a day at a coarser zoom', () => {
    const origin = new Date(2026, 11, 1);
    const atTime = dateAtTrackPosition(30, origin, 1440, 'day');
    expect(atTime.getHours()).toBe(0);
    expect(atTime.getMinutes()).toBe(30);
    expect(timeAtTrackPosition(atTime, 'day')).toBe('00:30');
    expect(timeAtTrackPosition(atTime, 'week')).toBeUndefined();
    expect(dateAtTrackPosition(30, origin, 1440, 'week').getMinutes()).toBe(0);
  });

  it('creates a default range end without changing the chosen start', () => {
    expect(defaultRangeEnd(new Date(2026, 11, 1), 30)).toBe('2026-12-31');
  });
});

describe('Timeline 2.0 — readable layout', () => {
  it('clips a range that began before the window while keeping its end truthful', () => {
    const origin = new Date(2026, 11, 10);
    const placed = layoutLane(
      [item({ id: 'g', title: 'Long goal', start: new Date(2026, 11, 1), end: new Date(2026, 11, 20), kind: 'range' })],
      origin,
      100,
      { windowWidth: 1000 }
    ).placed[0];
    expect(placed.left).toBe(0);
    expect(placed.barLeft).toBe(0);
    expect(placed.barWidth).toBeGreaterThan(0);
    expect(placed.shape).toBe('bar');
  });

  it('connects point labels without letting them overlap silently', () => {
    const origin = new Date(2026, 11, 1);
    const placed = layoutLane(
      [
        item({ id: 'a', title: 'First task', start: new Date(2026, 11, 2) }),
        item({ id: 'b', title: 'Second task', start: new Date(2026, 11, 2) })
      ],
      origin,
      100,
      { windowWidth: 2000 }
    ).placed;
    expect(placed).toHaveLength(2);
    expect(placed[0].row).not.toBe(placed[1].row);
    expect(placed.every((p) => p.cardWidth > 0)).toBe(true);
  });

  it('reserves a stable row height for every label shape', () => {
    expect(TIMELINE_ROW_H).toBeGreaterThanOrEqual(40);
  });
});

describe('Timeline 2.0 — coarse aggregation', () => {
  it('summarises repeated sessions without mutating their ids', () => {
    const source = [
      item({ id: 's1', title: 'Read', start: new Date(2026, 11, 2), domain: 'reading', reality: 'actual', kind: 'span' }),
      item({ id: 's2', title: 'Read', start: new Date(2026, 11, 8), domain: 'reading', reality: 'actual', kind: 'span' })
    ];
    const result = aggregateTimelineItems(source, 'month', false);
    expect(result).toHaveLength(1);
    expect(result[0].aggregateCount).toBe(2);
    expect(result[0].id).toContain('aggregate');
    expect(source.map((s) => s.id)).toEqual(['s1', 's2']);
  });

  it('keeps a single record as itself rather than inventing a band', () => {
    const source = [item({ id: 'solo', title: 'Read', start: new Date(2026, 11, 2), domain: 'reading', reality: 'actual' })];
    expect(aggregateTimelineItems(source, 'month', false)).toEqual(source);
  });
});
