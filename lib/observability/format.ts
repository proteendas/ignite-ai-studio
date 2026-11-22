/** Display formatters for the observability UI. */

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const full = new Intl.NumberFormat('en-US');

export function fmtCount(n: number): string {
  return Math.abs(n) >= 10_000 ? compact.format(n) : full.format(Math.round(n));
}

export function fmtMs(ms: number | null | undefined): string {
  if (ms == null || Number.isNaN(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
  return `${(ms / 60_000).toFixed(1)} min`;
}

export function fmtPct(part: number, whole: number, digits = 0): string {
  if (!whole) return '—';
  return `${((part / whole) * 100).toFixed(digits)}%`;
}

export function fmtScore(s: number | null | undefined): string {
  return s == null ? '—' : s.toFixed(2);
}

/** Bucket label for the time-series x axis. Day buckets are UTC-truncated server-side. */
export function fmtBucket(iso: string, granularity: 'hour' | 'day'): string {
  const d = new Date(iso);
  return granularity === 'hour'
    ? d.toLocaleTimeString('en-US', { hour: 'numeric' })
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** Relative change, as a signed percentage string, or null when not meaningful. */
export function fmtDelta(cur: number | null, prev: number | null): { text: string; dir: -1 | 0 | 1 } | null {
  if (cur == null || prev == null || prev === 0) return null;
  const change = (cur - prev) / prev;
  if (!Number.isFinite(change)) return null;
  const dir = Math.abs(change) < 0.005 ? 0 : change > 0 ? 1 : -1;
  return { text: `${change > 0 ? '+' : ''}${(change * 100).toFixed(0)}%`, dir };
}
