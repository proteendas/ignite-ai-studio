import type { TimeRange, TraceFeature, TraceFilters, TraceStatus } from './shared';

const RANGES: TimeRange[] = ['24h', '7d', '30d', '90d'];
const FEATURES: TraceFeature[] = ['chat', 'agent', 'generate'];
const STATUSES: TraceStatus[] = ['success', 'error'];
const RATINGS = ['up', 'down', 'unrated', 'rated'] as const;

/** Parses dashboard/trace filters from a query string, dropping anything unknown. */
export function parseTraceFilters(sp: URLSearchParams): TraceFilters {
  const pick = <T extends string>(key: string, allowed: readonly T[]): T | undefined => {
    const v = sp.get(key);
    return v && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
  };
  const provider = sp.get('provider')?.trim();
  const flag = sp.get('flag')?.trim();
  const q = sp.get('q')?.trim();
  return {
    range: pick('range', RANGES) ?? '7d',
    feature: pick('feature', FEATURES),
    provider: provider ? provider.slice(0, 64) : undefined,
    status: pick('status', STATUSES),
    rating: pick('rating', RATINGS),
    flag: flag && /^[a-z_]{1,40}$/.test(flag) ? flag : undefined,
    q: q ? q.slice(0, 200) : undefined,
  };
}
