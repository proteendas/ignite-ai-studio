'use client';

import { ReactNode, useLayoutEffect, useRef, useState } from 'react';
import clsx from 'clsx';

/**
 * Small dependency-free SVG charts for the observability dashboard.
 * Specs follow the dataviz method: thin marks (bars ≤ 24px, 4px rounded data
 * end, square at the baseline), 2px lines, hairline recessive grid, a legend
 * for ≥ 2 series, text in text tokens (never series colors), and a hover
 * tooltip on every chart.
 */

export interface Series {
  key: string;
  label: string;
  /** CSS color, e.g. 'var(--viz-1)'. */
  color: string;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.getBoundingClientRect().width);
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Rounds up to a clean axis maximum (1, 2, 2.5, 5 × 10ⁿ). */
function niceMax(v: number): number {
  if (v <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * exp;
}

const tickFmt = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-content-muted">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden="true" />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

function Tooltip({ x, width, children }: { x: number; width: number; children: ReactNode }) {
  const TIP_W = 168;
  // Sit beside the hovered position (never on top of the marks being read),
  // flipping to the left side near the right edge.
  const GAP = 14;
  const left = x + GAP + TIP_W <= width ? x + GAP : Math.max(0, x - GAP - TIP_W);
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute top-0 z-10 rounded-md border border-surface-3 bg-surface-2 px-2.5 py-2 text-xs text-content shadow-lg"
      style={{ left, width: TIP_W }}
    >
      {children}
    </div>
  );
}

const M = { top: 8, right: 8, bottom: 22, left: 40 };

/** Pick every k-th x label so labels never collide (~56px per label). */
function labelStep(n: number, innerW: number): number {
  return Math.max(1, Math.ceil(n / Math.max(1, Math.floor(innerW / 56))));
}

function YAxis({ max, innerW, innerH, format }: { max: number; innerW: number; innerH: number; format: (v: number) => string }) {
  const ticks = [0, max / 2, max];
  return (
    <g>
      {ticks.map((t) => {
        const y = M.top + innerH - (t / max) * innerH;
        return (
          <g key={t}>
            <line x1={M.left} x2={M.left + innerW} y1={y} y2={y} stroke="var(--viz-grid)" strokeWidth={1} />
            <text x={M.left - 6} y={y} dy="0.32em" textAnchor="end" className="fill-content-muted text-[10px]">
              {format(t)}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** Rounded-top bar path (4px radius at the data end, square at the baseline). */
function barPath(x: number, y: number, w: number, h: number, roundTop: boolean): string {
  if (h <= 0) return '';
  const r = roundTop ? Math.min(4, w / 2, h) : 0;
  return `M${x},${y + h} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${y + h} Z`;
}

/**
 * Columns, optionally stacked. `values[i]` aligns with `series[i]`; series are
 * stacked bottom→top in order with a 2px surface gap between segments.
 */
export function ColumnChart({
  series,
  data,
  height = 180,
  ariaLabel,
  formatValue = (v) => tickFmt.format(v),
  emptyText = 'No data in this period.',
}: {
  series: Series[];
  data: { label: string; values: number[]; tooltipTitle?: string }[];
  height?: number;
  ariaLabel: string;
  formatValue?: (v: number) => string;
  emptyText?: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const total = (d: { values: number[] }) => d.values.reduce((a, b) => a + b, 0);
  const max = niceMax(Math.max(0, ...data.map(total)));
  const innerW = Math.max(0, width - M.left - M.right);
  const innerH = height - M.top - M.bottom;
  const band = data.length ? innerW / data.length : 0;
  const barW = Math.max(2, Math.min(24, band * 0.7));
  const step = labelStep(data.length, innerW);
  const empty = data.every((d) => total(d) === 0);

  return (
    <div className="space-y-2">
      <Legend series={series} />
      <div ref={ref} className="relative" style={{ height }}>
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
            <YAxis max={max} innerW={innerW} innerH={innerH} format={(v) => tickFmt.format(v)} />
            {data.map((d, i) => {
              const x = M.left + i * band + (band - barW) / 2;
              let acc = 0;
              const nonZero = d.values.map((v, k) => (v > 0 ? k : -1)).filter((k) => k >= 0);
              const topK = nonZero[nonZero.length - 1];
              return (
                <g key={i} opacity={hover === null || hover === i ? 1 : 0.55}>
                  {d.values.map((v, k) => {
                    if (v <= 0) return null;
                    const h = (v / max) * innerH;
                    const gap = acc > 0 ? 2 : 0;
                    const y = M.top + innerH - acc - h;
                    acc += h;
                    return (
                      <path
                        key={k}
                        d={barPath(x, y, barW, Math.max(0, h - gap), k === topK)}
                        fill={series[k]?.color}
                      />
                    );
                  })}
                  {i % step === 0 && (
                    <text
                      x={M.left + i * band + band / 2}
                      y={height - 6}
                      textAnchor="middle"
                      className="fill-content-muted text-[10px]"
                    >
                      {d.label}
                    </text>
                  )}
                  <rect
                    x={M.left + i * band}
                    y={M.top}
                    width={band}
                    height={innerH}
                    fill="transparent"
                    onMouseEnter={() => setHover(i)}
                  />
                </g>
              );
            })}
          </svg>
        )}
        {empty && width > 0 && (
          <p className="absolute inset-0 flex items-center justify-center text-xs text-content-muted">{emptyText}</p>
        )}
        {hover !== null && data[hover] && !empty && (
          <Tooltip x={M.left + hover * band + band / 2} width={width}>
            <p className="mb-1 font-medium">{data[hover].tooltipTitle ?? data[hover].label}</p>
            {series.map((s, k) => (
              <p key={s.key} className="flex items-center justify-between gap-2 text-content-muted">
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 rounded-sm" style={{ background: s.color }} aria-hidden="true" />
                  {s.label}
                </span>
                <span className="font-medium tabular-nums text-content">{formatValue(data[hover].values[k] ?? 0)}</span>
              </p>
            ))}
          </Tooltip>
        )}
      </div>
    </div>
  );
}

/** Multi-series line chart with a crosshair tooltip. `null` values break the line. */
export function LineChart({
  series,
  data,
  height = 180,
  ariaLabel,
  formatValue = (v) => tickFmt.format(v),
  formatTick = (v) => tickFmt.format(v),
  emptyText = 'No data in this period.',
}: {
  series: Series[];
  data: { label: string; values: (number | null)[]; tooltipTitle?: string }[];
  height?: number;
  ariaLabel: string;
  formatValue?: (v: number) => string;
  formatTick?: (v: number) => string;
  emptyText?: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const all = data.flatMap((d) => d.values.filter((v): v is number => v != null));
  const max = niceMax(Math.max(0, ...all));
  const innerW = Math.max(0, width - M.left - M.right);
  const innerH = height - M.top - M.bottom;
  const n = data.length;
  const xAt = (i: number) => M.left + (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const yAt = (v: number) => M.top + innerH - (v / max) * innerH;
  const step = labelStep(n, innerW);
  const empty = all.length === 0;

  const pathFor = (k: number) => {
    let d = '';
    let pen = false;
    data.forEach((row, i) => {
      const v = row.values[k];
      if (v == null) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${xAt(i)},${yAt(v)} `;
      pen = true;
    });
    return d;
  };

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left - M.left;
    if (n === 0) return;
    const i = n <= 1 ? 0 : Math.round((x / innerW) * (n - 1));
    setHover(Math.min(Math.max(i, 0), n - 1));
  };

  return (
    <div className="space-y-2">
      <Legend series={series} />
      <div ref={ref} className="relative" style={{ height }}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={ariaLabel}
            onMouseMove={onMove}
            onMouseLeave={() => setHover(null)}
          >
            <YAxis max={max} innerW={innerW} innerH={innerH} format={formatTick} />
            {data.map((d, i) =>
              i % step === 0 ? (
                <text
                  key={i}
                  x={xAt(i)}
                  y={height - 6}
                  // Edge labels anchor inward so they are never clipped by the plot edge.
                  textAnchor={i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'}
                  className="fill-content-muted text-[10px]"
                >
                  {d.label}
                </text>
              ) : null
            )}
            {hover !== null && (
              <line x1={xAt(hover)} x2={xAt(hover)} y1={M.top} y2={M.top + innerH} stroke="var(--viz-grid)" strokeWidth={1} />
            )}
            {series.map((s, k) => (
              <g key={s.key}>
                <path d={pathFor(k)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {/* Isolated points (neighbours null) would be invisible as a path — draw a dot. */}
                {data.map((row, i) => {
                  const v = row.values[k];
                  const isolated = v != null && row && data[i - 1]?.values[k] == null && data[i + 1]?.values[k] == null;
                  const hovered = hover === i && v != null;
                  return isolated || hovered ? (
                    <circle
                      key={i}
                      cx={xAt(i)}
                      cy={yAt(v as number)}
                      r={4}
                      fill={s.color}
                      stroke="rgb(var(--c-surface-1))"
                      strokeWidth={2}
                    />
                  ) : null;
                })}
              </g>
            ))}
          </svg>
        )}
        {empty && width > 0 && (
          <p className="absolute inset-0 flex items-center justify-center text-xs text-content-muted">{emptyText}</p>
        )}
        {hover !== null && data[hover] && !empty && (
          <Tooltip x={xAt(hover)} width={width}>
            <p className="mb-1 font-medium">{data[hover].tooltipTitle ?? data[hover].label}</p>
            {series.map((s, k) => {
              const v = data[hover].values[k];
              return (
                <p key={s.key} className="flex items-center justify-between gap-2 text-content-muted">
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-0.5 w-3 rounded" style={{ background: s.color }} aria-hidden="true" />
                    {s.label}
                  </span>
                  <span className="font-medium tabular-nums text-content">{v == null ? '—' : formatValue(v)}</span>
                </p>
              );
            })}
          </Tooltip>
        )}
      </div>
    </div>
  );
}

/** Ranked horizontal bars with the value at the bar tip. Single series. */
export function BarList({
  rows,
  formatValue = (v) => tickFmt.format(v),
  color = 'var(--viz-1)',
  emptyText = 'Nothing to show yet.',
}: {
  rows: { key: string; label: ReactNode; value: number; hint?: string; onClick?: () => void; trailing?: ReactNode }[];
  formatValue?: (v: number) => string;
  color?: string;
  emptyText?: string;
}) {
  if (rows.length === 0) return <p className="text-sm text-content-muted">{emptyText}</p>;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => {
        const body = (
          <>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate text-content">{r.label}</span>
              <span className="flex shrink-0 items-center gap-2">
                {r.trailing}
                <span className="tabular-nums text-content-muted">{formatValue(r.value)}</span>
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-surface-3/50">
              <div
                className="h-full rounded-full"
                style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: color }}
              />
            </div>
            {r.hint && <p className="mt-1 text-xs text-content-muted">{r.hint}</p>}
          </>
        );
        return (
          <li key={r.key}>
            {r.onClick ? (
              <button
                type="button"
                onClick={r.onClick}
                className={clsx('focus-ignite block w-full rounded-md p-1 -m-1 text-left transition-colors hover:bg-surface-2')}
              >
                {body}
              </button>
            ) : (
              body
            )}
          </li>
        );
      })}
    </ul>
  );
}
