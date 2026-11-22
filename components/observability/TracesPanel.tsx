'use client';

import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatDateTime } from '@/lib/datetime';
import { fmtCount, fmtMs } from '@/lib/observability/format';
import {
  FEATURE_LABEL,
  QUALITY_FLAGS,
  type TraceFilters,
  type TraceSummary,
} from '@/lib/observability/shared';

const PAGE_SIZE = 25;

export interface TraceListFilters {
  status: '' | 'success' | 'error';
  rating: '' | 'up' | 'down' | 'unrated' | 'rated';
  flag: string;
  q: string;
}

export const EMPTY_TRACE_FILTERS: TraceListFilters = { status: '', rating: '', flag: '', q: '' };

export function toQuery(base: Pick<TraceFilters, 'range' | 'feature' | 'provider'>, extra?: Partial<TraceListFilters>) {
  const sp = new URLSearchParams({ range: base.range });
  if (base.feature) sp.set('feature', base.feature);
  if (base.provider) sp.set('provider', base.provider);
  if (extra?.status) sp.set('status', extra.status);
  if (extra?.rating) sp.set('rating', extra.rating);
  if (extra?.flag) sp.set('flag', extra.flag);
  if (extra?.q?.trim()) sp.set('q', extra.q.trim());
  return sp;
}

export function TracesPanel({
  base,
  filters,
  onFiltersChange,
  onOpen,
  refreshKey,
}: {
  base: Pick<TraceFilters, 'range' | 'feature' | 'provider'>;
  filters: TraceListFilters;
  onFiltersChange: (f: TraceListFilters) => void;
  onOpen: (id: string) => void;
  refreshKey: number;
}) {
  const [traces, setTraces] = useState<TraceSummary[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState(filters.q);

  // Debounce free-text search into the shared filters.
  useEffect(() => {
    const t = setTimeout(() => {
      if (search !== filters.q) onFiltersChange({ ...filters, q: search });
    }, 300);
    return () => clearTimeout(t);
  }, [search, filters, onFiltersChange]);

  useEffect(() => setSearch(filters.q), [filters.q]);
  useEffect(() => setPage(0), [base.range, base.feature, base.provider, filters]);

  const load = useCallback(async () => {
    setError(null);
    const sp = toQuery(base, filters);
    sp.set('limit', String(PAGE_SIZE));
    sp.set('offset', String(page * PAGE_SIZE));
    try {
      const res = await fetch(`/api/observability/traces?${sp}`);
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { traces: TraceSummary[]; total: number };
      setTraces(data.traces);
      setTotal(data.total);
    } catch {
      setError('Could not load traces.');
    }
  }, [base, filters, page]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1">
          <i className="bi bi-search pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-content-muted" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search prompts and responses…"
            aria-label="Search traces"
            className="focus-ignite w-full rounded-md border border-surface-3 bg-surface-2 py-2 pl-8 pr-3 text-sm text-content placeholder:text-content-muted/70"
          />
        </div>
        <Select
          aria-label="Status"
          size="sm"
          value={filters.status}
          onChange={(v) => onFiltersChange({ ...filters, status: v as TraceListFilters['status'] })}
          options={[
            { value: '', label: 'Any status' },
            { value: 'success', label: 'Success' },
            { value: 'error', label: 'Errors' },
          ]}
          className="w-36"
        />
        <Select
          aria-label="Feedback"
          size="sm"
          value={filters.rating}
          onChange={(v) => onFiltersChange({ ...filters, rating: v as TraceListFilters['rating'] })}
          options={[
            { value: '', label: 'Any feedback' },
            { value: 'down', label: 'Thumbs down', icon: 'bi-hand-thumbs-down' },
            { value: 'up', label: 'Thumbs up', icon: 'bi-hand-thumbs-up' },
            { value: 'rated', label: 'Has feedback' },
            { value: 'unrated', label: 'No feedback' },
          ]}
          className="w-40"
        />
        <Select
          aria-label="Quality flag"
          size="sm"
          value={filters.flag}
          onChange={(v) => onFiltersChange({ ...filters, flag: v })}
          options={[
            { value: '', label: 'Any flag' },
            { value: 'attention', label: 'Needs attention (any)', icon: 'bi-flag' },
            ...Object.entries(QUALITY_FLAGS).map(([k, f]) => ({ value: k, label: f.label })),
          ]}
          className="w-48"
        />
        {(filters.status || filters.rating || filters.flag || filters.q) && (
          <Button variant="ghost" className="px-2 py-1.5 text-xs" onClick={() => onFiltersChange(EMPTY_TRACE_FILTERS)}>
            Clear
          </Button>
        )}
      </div>

      {error ? (
        <p className="text-sm text-ignite-light" role="alert">
          {error}
        </p>
      ) : traces === null ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : traces.length === 0 ? (
        <p className="rounded-md border border-dashed border-surface-3 p-6 text-center text-sm text-content-muted">
          No traces match these filters.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[52rem] text-left text-sm">
            <thead>
              <tr className="border-b border-surface-3 text-xs text-content-muted">
                <th className="py-2 pr-3 font-medium">Time</th>
                <th className="py-2 pr-3 font-medium">Request</th>
                <th className="py-2 pr-3 font-medium">Model</th>
                <th className="py-2 pr-3 text-right font-medium">Latency</th>
                <th className="py-2 pr-3 text-right font-medium">Tokens</th>
                <th className="py-2 pr-3 font-medium">Quality</th>
                <th className="py-2 font-medium">Feedback</th>
              </tr>
            </thead>
            <tbody>
              {traces.map((t) => (
                <tr
                  key={t.id}
                  onClick={() => onOpen(t.id)}
                  className="cursor-pointer border-b border-surface-3/60 align-top transition-colors hover:bg-surface-2"
                >
                  <td className="whitespace-nowrap py-2.5 pr-3 text-xs text-content-muted">{formatDateTime(t.createdAt)}</td>
                  <td className="max-w-[22rem] py-2.5 pr-3">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(t.id);
                      }}
                      className="focus-ignite block w-full rounded text-left"
                    >
                      <span className="mb-0.5 flex items-center gap-1.5 text-[11px] text-content-muted">
                        <span>{FEATURE_LABEL[t.feature]}</span>
                        {t.route && <span>· {t.route}</span>}
                        {t.mode && t.feature === 'generate' && <span>· {t.mode}</span>}
                      </span>
                      <span className="line-clamp-1 text-content">{t.inputPreview || '—'}</span>
                      <span className="line-clamp-1 text-xs text-content-muted">{t.outputPreview}</span>
                    </button>
                  </td>
                  <td className="py-2.5 pr-3 text-xs">
                    <span className="block text-content">{t.provider ?? '—'}</span>
                    <span className="block max-w-[10rem] truncate text-content-muted" title={t.model ?? ''}>
                      {t.model ?? ''}
                    </span>
                  </td>
                  <td className="whitespace-nowrap py-2.5 pr-3 text-right tabular-nums text-content">{fmtMs(t.latencyMs)}</td>
                  <td className="whitespace-nowrap py-2.5 pr-3 text-right tabular-nums text-content-muted">
                    {fmtCount(t.promptTokens + t.completionTokens)}
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="flex max-w-[14rem] flex-wrap gap-1">
                      {t.status === 'error' && <Badge tone="danger">Error</Badge>}
                      {t.flags
                        .filter((f) => f !== 'error')
                        .map((f) => (
                          <Badge key={f} tone={QUALITY_FLAGS[f]?.severity === 'low' ? 'neutral' : 'warning'}>
                            {QUALITY_FLAGS[f]?.label ?? f}
                          </Badge>
                        ))}
                      {t.status === 'success' && t.flags.length === 0 && (
                        <span className="text-xs text-content-muted">—</span>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5">
                    {t.rating === 1 ? (
                      <i className="bi bi-hand-thumbs-up-fill text-emerald-400" aria-label="Thumbs up" />
                    ) : t.rating === -1 ? (
                      <span className="flex items-center gap-1 text-xs text-ignite-light">
                        <i className="bi bi-hand-thumbs-down-fill" aria-label="Thumbs down" />
                        {t.feedbackTags.length > 0 && <span>{t.feedbackTags.length}</span>}
                      </span>
                    ) : (
                      <span className={clsx('text-xs text-content-muted')}>—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {traces && total > 0 && (
        <div className="flex items-center justify-between text-xs text-content-muted">
          <span>
            {fmtCount(page * PAGE_SIZE + 1)}–{fmtCount(Math.min(total, (page + 1) * PAGE_SIZE))} of {fmtCount(total)}
          </span>
          <div className="flex items-center gap-1">
            <Button variant="ghost" className="px-2 py-1" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
              <i className="bi bi-chevron-left" aria-hidden="true" />
            </Button>
            <span className="tabular-nums">
              {page + 1} / {pages}
            </span>
            <Button variant="ghost" className="px-2 py-1" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
              <i className="bi bi-chevron-right" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
