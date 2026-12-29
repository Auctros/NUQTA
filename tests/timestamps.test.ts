import { describe, expect, it } from 'vitest';
import { nextIsoTimestamp } from '../src/lib/timestamps';

describe('nextIsoTimestamp', () => {
  it('moves forward when two writes share a millisecond', () => {
    const at = Date.parse('2026-12-29T10:00:00.000Z');
    const first = nextIsoTimestamp(undefined, at);
    const second = nextIsoTimestamp(first, at);
    expect(first).toBe('2026-12-29T10:00:00.000Z');
    expect(second).toBe('2026-12-29T10:00:00.001Z');
  });

  it('keeps the clock value when it is already later than the previous write', () => {
    const now = Date.parse('2026-12-29T10:00:05.000Z');
    expect(nextIsoTimestamp('2026-12-29T10:00:00.000Z', now)).toBe('2026-12-29T10:00:05.000Z');
  });

  it('ignores an unreadable previous timestamp', () => {
    const now = Date.parse('2026-12-29T10:00:00.000Z');
    expect(nextIsoTimestamp('not-a-date', now)).toBe('2026-12-29T10:00:00.000Z');
  });
});
