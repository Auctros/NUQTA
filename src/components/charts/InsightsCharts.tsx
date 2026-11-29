import React, { useState } from 'react';
import { NuqtaIcon } from '../NuqtaIcon';

/**
 * Chart primitives for the Insights center.
 *
 * These are deliberately decoupled from the Dashboard charts: Insights plots a
 * bucketed timeline (daily/weekly/monthly) with a "missing vs zero" distinction,
 * so a bucket with no record renders as a gap rather than a zero-height bar that
 * would read as a real decline.
 */

export interface ChartPoint {
  key: string;
  label: string;
  fullLabel: string;
  value: number | null;
  /** True when the bucket contains no record at all. */
  missing: boolean;
}

// ==========================================
// 1. Trend line / area chart
// ==========================================
interface TrendChartProps {
  points: ChartPoint[];
  color: string;
  unit: string;
  isAr: boolean;
  height?: number;
}

export const TrendChart: React.FC<TrendChartProps> = ({ points, color, unit, isAr, height = 160 }) => {
  const [hover, setHover] = useState<number | null>(null);
  const recorded = points.filter((p) => p.value !== null);
  if (recorded.length === 0) {
    return (
      <div className="p-6 text-center text-xs text-muted border border-dashed border-[var(--border-default)] rounded-xl">
        {isAr ? 'لا توجد قياسات كافية لرسم منحنى في هذه الفترة.' : 'Not enough recorded points to draw a trend.'}
      </div>
    );
  }

  const width = 640;
  const padX = 34;
  const padY = 24;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const max = Math.max(1, ...recorded.map((p) => p.value as number));
  const n = points.length;

  const xOf = (i: number) => padX + (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const yOf = (v: number) => height - padY - (v / max) * innerH;

  // Break the line across missing buckets instead of drawing a false segment.
  // Each run of consecutive recorded points becomes one filled area + one stroke.
  const runs: { i: number; v: number }[][] = [];
  let run: { i: number; v: number }[] = [];
  points.forEach((p, i) => {
    if (p.value === null) {
      if (run.length) runs.push(run);
      run = [];
      return;
    }
    run.push({ i, v: p.value });
  });
  if (run.length) runs.push(run);

  const strokeOf = (r: { i: number; v: number }[]) =>
    r.map((pt, k) => `${k === 0 ? 'M' : 'L'} ${xOf(pt.i)} ${yOf(pt.v)}`).join(' ');
  const areaOf = (r: { i: number; v: number }[]) => {
    const base = height - padY;
    return `${strokeOf(r)} L ${xOf(r[r.length - 1].i)} ${base} L ${xOf(r[0].i)} ${base} Z`;
  };

  return (
    <div className="space-y-2">
      <div className="relative">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full" preserveAspectRatio="none" style={{ height }}>
          {[0, 0.5, 1].map((t) => (
            <line
              key={t}
              x1={padX}
              x2={width - padX}
              y1={padY + t * innerH}
              y2={padY + t * innerH}
              stroke="var(--border-subtle)"
              strokeWidth={1}
            />
          ))}
          {runs.map((r, i) => (
            <path key={`f${i}`} d={areaOf(r)} fill={color} opacity={0.12} />
          ))}
          {runs.map((r, i) => (
            <path
              key={`s${i}`}
              d={strokeOf(r)}
              fill="none"
              stroke={color}
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          {points.map((p, i) =>
            p.value === null ? null : (
              <circle
                key={p.key}
                cx={xOf(i)}
                cy={yOf(p.value)}
                r={hover === i ? 4.5 : 2.6}
                fill={color}
                stroke="var(--surface-raised)"
                strokeWidth={1.4}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              />
            )
          )}
        </svg>
        {hover !== null && points[hover].value !== null && (
          <div
            className="absolute -top-1 px-2 py-1 rounded bg-[var(--surface-chip)] border border-[var(--border-strong)] shadow-lg text-[10px] font-mono text-[var(--text-primary)] whitespace-nowrap pointer-events-none"
            style={{
              left: `${(hover / Math.max(1, n - 1)) * 100}%`,
              transform: isAr ? 'translateX(20%)' : 'translateX(-50%)'
            }}
          >
            <strong style={{ color }}>{points[hover].value}</strong> {unit} · {points[hover].fullLabel}
          </div>
        )}
      </div>
      <div className="flex justify-between text-[10px] text-muted font-mono px-2">
        {points.map((p, i) => (
          <span key={p.key} className={i % Math.ceil(n / 8) === 0 || i === n - 1 ? '' : 'opacity-0'}>
            {p.label}
          </span>
        ))}
      </div>
    </div>
  );
};

// ==========================================
// 2. Bucketed bar series (proportional, marks gaps)
// ==========================================
interface BarSeriesProps {
  points: ChartPoint[];
  color: string;
  unit: string;
  isAr: boolean;
}

export const BarSeries: React.FC<BarSeriesProps> = ({ points, color, unit, isAr }) => {
  const [hover, setHover] = useState<number | null>(null);
  const recorded = points.filter((p) => p.value !== null && p.value > 0);
  if (recorded.length === 0) {
    return (
      <div className="p-6 text-center text-xs text-muted border border-dashed border-[var(--border-default)] rounded-xl">
        {isAr ? 'لا توجد بيانات في هذه الفترة.' : 'No data in this range.'}
      </div>
    );
  }
  const max = Math.max(...recorded.map((p) => p.value as number));

  return (
    <div className="h-40 flex items-end gap-1 sm:gap-2 pt-4 px-1 bg-[var(--surface-deep)] rounded-xl border border-[var(--border-subtle)]">
      {points.map((p, i) => {
        const val = p.value;
        const h = val && val > 0 ? Math.max(6, Math.round((val / max) * 84)) : 0;
        return (
          <div
            key={p.key}
            className="flex-1 flex flex-col items-center justify-end h-full relative group"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            {hover === i && (
              <div className="absolute -top-9 z-20 px-2 py-1 rounded bg-[var(--surface-chip)] border border-[var(--border-strong)] shadow-lg text-[10px] font-mono whitespace-nowrap pointer-events-none">
                {val === null ? (
                  <span className="text-muted">{isAr ? 'لا سجل' : 'no record'}</span>
                ) : (
                  <>
                    <strong style={{ color }}>{val}</strong> {unit} · {p.fullLabel}
                  </>
                )}
              </div>
            )}
            <span className="text-[9px] font-mono text-muted mb-1 opacity-70 group-hover:opacity-100">
              {val && val > 0 ? val : ''}
            </span>
            {p.missing ? (
              <div
                className="w-full max-w-[26px] rounded-t-md border border-dashed border-[var(--border-strong)]"
                style={{ height: '10%' }}
                title={isAr ? 'لا سجل لهذا اليوم' : 'no record'}
              />
            ) : (
              <div
                className="w-full max-w-[26px] rounded-t-md transition-all duration-300"
                style={{ height: `${h}%`, backgroundColor: hover === i ? 'var(--text-primary)' : color }}
              />
            )}
            <span className="text-[9px] text-muted font-mono mt-1 truncate w-full text-center">{p.label}</span>
          </div>
        );
      })}
    </div>
  );
};

// ==========================================
// 3. Horizontal magnitude bars (categories)
// ==========================================
interface HorizontalBarsProps {
  rows: { key: string; label: string; value: number; percent: number; color?: string }[];
  unit: string;
  isAr: boolean;
  emptyLabel?: string;
}

export const HorizontalBars: React.FC<HorizontalBarsProps> = ({ rows, unit, isAr, emptyLabel }) => {
  if (rows.length === 0) {
    return (
      <div className="p-5 text-center text-xs text-muted border border-dashed border-[var(--border-default)] rounded-xl">
        {emptyLabel ?? (isAr ? 'لا توجد بيانات.' : 'No data.')}
      </div>
    );
  }
  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div key={r.key} className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-muted">{r.label}</span>
            <span className="font-mono text-[var(--text-primary)]">
              {r.value} <span className="text-muted">{unit}</span>
              <span className="text-muted"> · {r.percent}%</span>
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-[var(--surface-chip)] overflow-hidden border border-[var(--border-default)]">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${Math.max(r.percent, r.value > 0 ? 4 : 0)}%`, backgroundColor: r.color ?? 'var(--brand)' }}
            />
          </div>
        </div>
      ))}
    </div>
  );
};

// ==========================================
// 4. Dual bar chart (income vs expense by month)
// ==========================================
interface DualBarsProps {
  points: { key: string; label: string; a: number; b: number }[];
  colorA: string;
  colorB: string;
  labelA: string;
  labelB: string;
  isAr: boolean;
}

export const DualBars: React.FC<DualBarsProps> = ({ points, colorA, colorB, labelA, labelB, isAr }) => {
  const max = Math.max(1, ...points.flatMap((p) => [p.a, p.b]));
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3 text-[10px] text-muted">
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: colorA }} /> {labelA}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: colorB }} /> {labelB}
        </span>
      </div>
      <div className="h-40 flex items-end gap-3 pt-3 px-1 bg-[var(--surface-deep)] rounded-xl border border-[var(--border-subtle)]">
        {points.map((p) => (
          <div key={p.key} className="flex-1 flex flex-col items-center justify-end h-full">
            <div className="flex items-end gap-1 h-full w-full justify-center">
              <div
                className="w-3 sm:w-4 rounded-t-sm transition-all duration-300"
                style={{ height: `${Math.max(3, (p.a / max) * 88)}%`, backgroundColor: colorA }}
                title={`${labelA}: ${p.a}`}
              />
              <div
                className="w-3 sm:w-4 rounded-t-sm transition-all duration-300"
                style={{ height: `${Math.max(3, (p.b / max) * 88)}%`, backgroundColor: colorB }}
                title={`${labelB}: ${p.b}`}
              />
            </div>
            <span className="text-[9px] text-muted font-mono mt-1">{p.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

// ==========================================
// 5. Weekday rhythm strip (Sat..Fri)
// ==========================================
interface WeekdayStripProps {
  days: { dow: number; label: string; rate: number | null; dueCount: number }[];
  isAr: boolean;
}

export const WeekdayStrip: React.FC<WeekdayStripProps> = ({ days, isAr }) => {
  const colorFor = (rate: number | null) => {
    if (rate === null) return 'var(--surface-chip)';
    if (rate >= 80) return 'var(--tone-success)';
    if (rate >= 50) return 'var(--tone-warning)';
    return 'var(--tone-danger)';
  };
  return (
    <div className="grid grid-cols-7 gap-1.5">
      {days.map((d) => (
        <div key={d.dow} className="flex flex-col items-center gap-1">
          <span className="text-[10px] text-muted font-mono">{d.label}</span>
          <div
            className="w-full h-12 rounded-md border border-[var(--border-default)] flex items-end justify-center overflow-hidden relative"
            style={{ backgroundColor: 'var(--surface-inset)' }}
            title={
              d.rate === null
                ? isAr
                  ? 'لا عادات مستحقة'
                  : 'no habits due'
                : `${d.rate}% (${d.dueCount} ${isAr ? 'مستحق' : 'due'})`
            }
          >
            <div
              className="w-full transition-all duration-300"
              style={{ height: d.rate === null ? '0%' : `${d.rate}%`, backgroundColor: colorFor(d.rate) }}
            />
            <span className="absolute inset-0 flex items-center justify-center text-[10px] font-mono text-[var(--text-primary)]">
              {d.rate === null ? '—' : `${d.rate}%`}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
};

// ==========================================
// 6. Shared metric card
// ==========================================
interface MetricCardProps {
  icon: Parameters<typeof NuqtaIcon>[0]['name'];
  label: string;
  value: React.ReactNode;
  unit?: string;
  sub?: React.ReactNode;
  delta?: { percent: number | null; direction: 'up' | 'down' | 'flat' | 'none' } | null;
  accent?: string;
  isAr: boolean;
}

export const MetricCard: React.FC<MetricCardProps> = ({ icon, label, value, unit, sub, delta, accent, isAr }) => {
  const renderDelta = () => {
    if (!delta || delta.direction === 'none' || delta.percent === null) return null;
    const up = delta.direction === 'up';
    const flat = delta.direction === 'flat';
    const tone = flat
      ? 'text-muted bg-[var(--surface-chip)] border-[var(--border-default)]'
      : up
      ? 'text-[var(--tone-success)] bg-[var(--tone-success-wash)] border-[var(--tone-success-line)]'
      : 'text-[var(--tone-danger)] bg-[var(--tone-danger-wash)] border-[var(--tone-danger-line)]';
    return (
      <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border flex items-center gap-0.5 ${tone}`}>
        {!flat && <NuqtaIcon name={up ? 'trending-up' : 'trending-down'} className="w-3 h-3" />}
        <span>{flat ? (isAr ? 'مستقر' : 'flat') : `${Math.abs(delta.percent)}%`}</span>
      </span>
    );
  };

  return (
    <div className="panel p-4 border border-[var(--border-default)] bg-[var(--surface-raised)] rounded-xl flex flex-col justify-between gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted flex items-center gap-1.5 min-w-0">
          <NuqtaIcon name={icon} className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{label}</span>
        </span>
        {renderDelta()}
      </div>
      <div>
        <div className="flex items-baseline gap-1.5">
          <strong className="text-2xl font-mono font-bold" style={{ color: accent ?? 'var(--text-primary)' }}>
            {value}
          </strong>
          {unit && <span className="text-[11px] text-muted">{unit}</span>}
        </div>
        {sub && <div className="text-[11px] text-muted mt-0.5">{sub}</div>}
      </div>
    </div>
  );
};

// ==========================================
// 7. Spark bars
// ==========================================
interface SparkBarsProps {
  points: ChartPoint[];
  color: string;
  unit: string;
  isAr: boolean;
  /** Accessible name for the whole series. */
  label: string;
}

/**
 * Compact bar strip for a secondary metric, where the shape of the series
 * matters more than reading each value.
 *
 * Bars grow in with a short stagger on mount and whenever the series changes
 * identity (metric or range), so switching metrics reads as new data arriving
 * rather than the old bars silently resizing. A bucket with no record renders
 * as a hairline baseline gap, never as a zero-height bar: "no record" and
 * "recorded zero" are different facts and must not look alike.
 */
export const SparkBars: React.FC<SparkBarsProps> = ({ points, color, unit, isAr, label }) => {
  const [hover, setHover] = useState<number | null>(null);
  const recorded = points.filter((p) => !p.missing && p.value !== null);
  const max = Math.max(1, ...recorded.map((p) => p.value as number));
  const seriesKey = `${points[0]?.key ?? ''}:${points.length}`;

  return (
    <div className="relative" role="img" aria-label={`${label}: ${recorded.length}/${points.length}`}>
      <div className="flex items-end gap-[3px] h-12" aria-hidden="true">
        {points.map((p, i) => {
          const val = p.value;
          const known = !p.missing && val !== null;
          const h = known ? Math.max(3, Math.round(((val as number) / max) * 100)) : 0;
          return (
            <div
              key={`${seriesKey}:${p.key}`}
              className="flex-1 relative flex items-end h-full rounded-[2px] bg-[var(--surface-track)]/40"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              data-missing={known ? 'false' : 'true'}
            >
              {known ? (
                <span
                  className="w-full rounded-[2px] origin-bottom"
                  style={{
                    height: `${h}%`,
                    background: color,
                    opacity: hover === null || hover === i ? 1 : 0.45,
                    // Stagger is capped so a 30-bar strip finishes in ~200ms
                    // instead of making the last bar arrive after the user has
                    // already looked away.
                    animation: `spark-rise var(--dur-base) var(--ease-out) ${Math.min(i * 12, 180)}ms both`,
                    transition: 'opacity var(--dur-fast) var(--ease-standard)'
                  }}
                />
              ) : (
                <span className="w-full h-[2px] rounded-full bg-[var(--border-strong)]/60" />
              )}
            </div>
          );
        })}
      </div>
      {hover !== null && (
        <div className="absolute -top-7 z-20 px-2 py-1 rounded bg-[var(--surface-chip)] border border-[var(--border-strong)] shadow-lg text-[10px] font-mono whitespace-nowrap pointer-events-none">
          {points[hover].missing || points[hover].value === null ? (
            <span className="text-muted">{isAr ? 'لا سجل' : 'no record'}</span>
          ) : (
            <>
              <strong style={{ color }}>{points[hover].value}</strong> {unit} · {points[hover].fullLabel}
            </>
          )}
        </div>
      )}
    </div>
  );
};

// ==========================================
// 8. Quota ring
// ==========================================
interface QuotaRingProps {
  value: number;
  target: number;
  unit: string;
  label: string;
  isAr: boolean;
  size?: number;
  stroke?: number;
  color?: string;
}

/**
 * A ring for progress against a target the user actually set.
 *
 * Only use this where a real denominator exists (a daily ayah target, a savings
 * target, a focus session's planned minutes). `target <= 0` is not "0%" — it
 * means there is no quota to measure against, and the ring says so instead of
 * drawing an empty circle that implies the user is behind.
 */
export const QuotaRing: React.FC<QuotaRingProps> = ({
  value,
  target,
  unit,
  label,
  isAr,
  size = 92,
  stroke = 7,
  color = 'var(--brand-strong)'
}) => {
  const hasTarget = Number.isFinite(target) && target > 0;
  const pct = hasTarget ? Math.max(0, (value / target) * 100) : 0;
  const shown = Math.min(100, pct);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const exceeded = hasTarget && value > target;

  return (
    <div className="flex items-center gap-3">
      <div className="relative inline-grid place-items-center shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} stroke="var(--surface-track)" />
          {hasTarget && (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              strokeWidth={stroke}
              strokeLinecap="round"
              stroke={exceeded ? 'var(--tone-success)' : color}
              strokeDasharray={c}
              strokeDashoffset={c - (shown / 100) * c}
              style={{ transition: 'stroke-dashoffset var(--dur-slow) var(--ease-standard), stroke var(--dur-base) var(--ease-standard)' }}
            />
          )}
        </svg>
        <div className="absolute inset-0 grid place-items-center text-center leading-none">
          {hasTarget ? (
            <span className="font-mono font-bold text-sm" style={{ color: exceeded ? 'var(--tone-success)' : 'var(--text-primary)' }}>
              {Math.round(pct)}%
            </span>
          ) : (
            <span className="text-[10px] text-muted px-1">{isAr ? 'بلا هدف' : 'no target'}</span>
          )}
        </div>
      </div>
      <div className="min-w-0">
        <div className="text-[11px] text-muted truncate">{label}</div>
        <div className="font-mono text-sm font-bold">
          {value}
          <span className="text-muted font-normal text-[11px]">
            {' / '}
            {hasTarget ? target : '—'} {unit}
          </span>
        </div>
        {exceeded && (
          <div className="text-[10px] text-[var(--tone-success)] mt-0.5">
            {isAr ? `تجاوز الهدف بـ ${value - target}` : `${value - target} over target`}
          </div>
        )}
      </div>
    </div>
  );
};

// ==========================================
// 9. Segment meter
// ==========================================
export interface MeterSegment {
  key: string;
  label: string;
  value: number;
  color: string;
}

interface SegmentMeterProps {
  segments: MeterSegment[];
  isAr: boolean;
  /** Value to show next to each segment; usually a count or a percentage. */
  formatValue?: (segment: MeterSegment) => string;
  emptyLabel?: string;
}

/**
 * A single track split into proportional segments, for showing how one real
 * total divides up (completion quality, task status mix, focus vs rest).
 *
 * Segments are proportional to their values, so the meter is only honest when
 * every segment belongs to the same whole. Zero-total renders the empty state,
 * not a full grey bar that could be mistaken for a measured result.
 */
export const SegmentMeter: React.FC<SegmentMeterProps> = ({ segments, isAr, formatValue, emptyLabel }) => {
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);

  if (total <= 0) {
    return (
      <div className="p-4 text-center text-xs text-muted border border-dashed border-[var(--border-default)] rounded-xl">
        {emptyLabel ?? (isAr ? 'لا توجد بيانات.' : 'No data.')}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-track)]" role="img"
        aria-label={segments.map((s) => `${s.label} ${s.value}`).join(', ')}>
        {segments.filter((s) => s.value > 0).map((s) => (
          <span
            key={s.key}
            className="h-full first:rounded-s-full last:rounded-e-full"
            style={{
              width: `${(Math.max(0, s.value) / total) * 100}%`,
              background: s.color,
              transition: 'width var(--dur-slow) var(--ease-standard)'
            }}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {segments.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5 text-[11px] text-muted">
            <span className="w-2 h-2 rounded-[2px] shrink-0" style={{ background: s.color }} />
            <span>{s.label}</span>
            <strong className="font-mono text-[var(--text-primary)]">
              {formatValue ? formatValue(s) : s.value}
            </strong>
          </span>
        ))}
      </div>
    </div>
  );
};
