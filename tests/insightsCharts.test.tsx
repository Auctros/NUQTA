import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QuotaRing, SegmentMeter, SparkBars, type ChartPoint } from '../src/components/charts/InsightsCharts';

const points = (values: (number | null)[]): ChartPoint[] =>
  values.map((value, i) => ({
    key: `k${i}`,
    label: `L${i}`,
    fullLabel: `Label ${i}`,
    value,
    missing: value === null
  }));

describe('SparkBars', () => {
  it('counts only recorded buckets in its accessible label', () => {
    render(<SparkBars points={points([3, null, 7, 0])} color="red" unit="pages" isAr={false} label="Pages" />);
    // 3 recorded values (3, 7, 0); the null bucket is "no record", not a value.
    expect(screen.getByRole('img', { name: 'Pages: 3/4' })).toBeTruthy();
  });

  it('marks a no-record bucket as missing so it cannot read as a zero', () => {
    const { container } = render(
      <SparkBars points={points([5, null])} color="red" unit="pages" isAr={false} label="Pages" />
    );
    const cells = container.querySelectorAll('[data-missing]');
    expect(cells[0].getAttribute('data-missing')).toBe('false');
    expect(cells[1].getAttribute('data-missing')).toBe('true');
  });

  it('shows "no record" in the tooltip for a missing bucket', () => {
    const { container } = render(
      <SparkBars points={points([null])} color="red" unit="pages" isAr={false} label="Pages" />
    );
    fireEvent.mouseEnter(container.querySelector('[data-missing="true"]')!);
    expect(screen.getByText('no record')).toBeTruthy();
  });
});

describe('QuotaRing', () => {
  it('shows the real percentage against a user-set target', () => {
    render(<QuotaRing value={4} target={10} unit="ayahs" label="Recited today" isAr={false} />);
    expect(screen.getByText('40%')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
  });

  it('says "no target" instead of drawing a 0% ring when there is no quota', () => {
    render(<QuotaRing value={4} target={0} unit="ayahs" label="Recited today" isAr={false} />);
    expect(screen.getByText('no target')).toBeTruthy();
    expect(screen.queryByText('0%')).toBeNull();
  });

  it('reports the overage rather than clamping silently', () => {
    render(<QuotaRing value={13} target={10} unit="ayahs" label="Recited today" isAr={false} />);
    expect(screen.getByText('3 over target')).toBeTruthy();
  });
});

describe('SegmentMeter', () => {
  const segments = [
    { key: 'a', label: 'Excellent', value: 3, color: 'green' },
    { key: 'b', label: 'Good', value: 1, color: 'blue' }
  ];

  it('renders each segment with its value', () => {
    render(<SegmentMeter segments={segments} isAr={false} />);
    expect(screen.getByText('Excellent')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText('Good')).toBeTruthy();
  });

  it('renders the empty state for a zero total instead of a full track', () => {
    render(
      <SegmentMeter
        segments={segments.map((s) => ({ ...s, value: 0 }))}
        isAr={false}
        emptyLabel="Nothing recorded."
      />
    );
    expect(screen.getByText('Nothing recorded.')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('can format each segment value', () => {
    render(
      <SegmentMeter segments={segments} isAr={false} formatValue={(s) => `${s.value}/4`} />
    );
    expect(screen.getByText('3/4')).toBeTruthy();
    expect(screen.getByText('1/4')).toBeTruthy();
  });
});
