'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { ProtectedShell } from '@/components/layout/ProtectedShell';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { BarList, ColumnChart, LineChart } from '@/components/observability/charts';
import { TraceDetailModal } from '@/components/observability/TraceDetailModal';
import {
  EMPTY_TRACE_FILTERS,
  TracesPanel,
  toQuery,
  type TraceListFilters,
} from '@/components/observability/TracesPanel';
import { fmtBucket, fmtCount, fmtDelta, fmtMs, fmtPct, fmtScore } from '@/lib/observability/format';
import {
  FEATURE_LABEL,
  FEEDBACK_TAG_LABEL,
  QUALITY_FLAGS,
  formatCost,
  type ObservabilityMetrics,
  type TimeRange,
  type TraceFeature,
} from '@/lib/observability/shared';

interface UsageSummary {
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalRequests: number;
  byProvider: { provider: string; promptTokens: number; completionTokens: number; requests: number }[];
}

type Tab = 'overview' | 'quality' | 'traces' | 'usage';

const TABS: { value: Tab; label: string; icon: string }[] = [
  { value: 'overview', label: 'Overview', icon: 'bi-speedometer2' },
  { value: 'quality', label: 'Quality', icon: 'bi-patch-check' },
  { value: 'traces', label: 'Traces', icon: 'bi-list-columns-reverse' },
  { value: 'usage', label: 'Usage & cost', icon: 'bi-coin' },
];

const RANGES: { value: TimeRange; label: string }[] = [
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
  { value: '90d', label: '90d' },
];

const RANGE_LONG: Record<TimeRange, string> = {
  '24h': 'previous 24 hours',
  '7d': 'previous 7 days',
  '30d': 'previous 30 days',
  '90d': 'previous 90 days',
};

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

function KpiTile({
  label,
  value,
  sub,
  delta,
  upIsGood = true,
  icon,
  onClick,
}: {
  label: string;
  value: string;
  sub?: string;
  delta?: { text: string; dir: -1 | 0 | 1 } | null;
  upIsGood?: boolean;
  icon: string;
  onClick?: () => void;
}) {
  const good = delta ? (delta.dir === 0 ? null : (delta.dir > 0) === upIsGood) : null;
  const Body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <dt className="text-xs text-content-muted">{label}</dt>
        <i className={`bi ${icon} text-content-muted`} aria-hidden="true" />
      </div>
      <dd className="mt-1.5 text-xl font-semibold tabular-nums text-content">{value}</dd>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-content-muted">
        {delta && (
          <span
            className={clsx(
              'inline-flex items-center gap-0.5 font-medium',
              good === null ? 'text-content-muted' : good ? 'text-emerald-400' : 'text-ignite-light'
            )}
          >
            <i
              className={`bi ${delta.dir > 0 ? 'bi-arrow-up-right' : delta.dir < 0 ? 'bi-arrow-down-right' : 'bi-dash'}`}
              aria-hidden="true"
            />
            {delta.text}
          </span>
        )}
        {sub && <span>{sub}</span>}
      </div>
    </>
  );
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className="focus-ignite rounded-lg border border-surface-3 bg-surface-1 p-4 text-left transition-colors hover:border-ignite/40"
    >
      {Body}
    </button>
  ) : (
    <div className="rounded-lg border border-surface-3 bg-surface-1 p-4">{Body}</div>
  );
}

function Panel({
  title,
  icon,
  subtitle,
  children,
  className,
}: {
  title: string;
  icon: string;
  subtitle?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={clsx('space-y-4 p-5', className)}>
      <div>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-content">
          <i className={`bi ${icon} text-ignite`} aria-hidden="true" />
          {title}
        </h2>
        {subtitle && <p className="mt-0.5 text-xs text-content-muted">{subtitle}</p>}
      </div>
      {children}
    </Card>
  );
}

function ExportMenu({ query }: { query: URLSearchParams }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const href = (format: string) => {
    const sp = new URLSearchParams(query);
    sp.set('format', format);
    return `/api/observability/export?${sp}`;
  };
  const items = [
    { format: 'jsonl', label: 'All traces (JSONL)', hint: 'Every field — for analysis & eval tooling', icon: 'bi-filetype-json' },
    { format: 'csv', label: 'All traces (CSV)', hint: 'Spreadsheet-friendly', icon: 'bi-filetype-csv' },
    { format: 'finetune', label: 'Fine-tuning dataset', hint: 'Chat JSONL from 👍 and curated responses', icon: 'bi-mortarboard' },
  ];
  return (
    <div className="relative" ref={ref}>
      <Button variant="secondary" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <i className="bi bi-download" aria-hidden="true" />
        Export
        <i className="bi bi-chevron-down text-xs" aria-hidden="true" />
      </Button>
      {open && (
        <div role="menu" className="absolute right-0 z-20 mt-1 w-72 overflow-hidden rounded-md border border-surface-3 bg-surface-2 py-1 shadow-glow-sm">
          {items.map((i) => (
            <a
              key={i.format}
              role="menuitem"
              href={href(i.format)}
              onClick={() => setOpen(false)}
              className="focus-ignite flex items-start gap-2.5 px-3 py-2 text-sm text-content transition-colors hover:bg-surface-3"
            >
              <i className={`bi ${i.icon} mt-0.5 text-content-muted`} aria-hidden="true" />
              <span>
                <span className="block">{i.label}</span>
                <span className="block text-xs text-content-muted">{i.hint}</span>
              </span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

function OverviewTab({
  m,
  onDrill,
}: {
  m: ObservabilityMetrics;
  onDrill: (f: Partial<TraceListFilters>) => void;
}) {
  const k = m.kpis;
  const p = m.previous;
  const success = k.requests - k.errors;
  const errorRate = k.requests ? k.errors / k.requests : 0;
  const prevErrorRate = p.requests ? p.errors / p.requests : null;
  const sat = k.rated ? k.up / k.rated : null;
  const prevSat = p.rated ? p.up / p.rated : null;
  const vsPrev = `vs ${RANGE_LONG[m.range]}`;

  const volume = m.series.map((b) => ({
    label: fmtBucket(b.bucket, m.granularity),
    values: [b.requests - b.errors, b.errors],
  }));
  const latency = m.series.map((b) => ({
    label: fmtBucket(b.bucket, m.granularity),
    values: [b.p50, b.p95],
  }));

  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <KpiTile label="Requests" icon="bi-activity" value={fmtCount(k.requests)} delta={fmtDelta(k.requests, p.requests)} sub={vsPrev} />
        <KpiTile
          label="Error rate"
          icon="bi-exclamation-octagon"
          value={fmtPct(k.errors, k.requests, 1)}
          sub={`${fmtCount(k.errors)} failed`}
          delta={prevErrorRate != null ? fmtDelta(errorRate, prevErrorRate) : null}
          upIsGood={false}
          onClick={k.errors ? () => onDrill({ status: 'error' }) : undefined}
        />
        <KpiTile
          label="p95 latency"
          icon="bi-stopwatch"
          value={fmtMs(k.p95LatencyMs)}
          sub={`p50 ${fmtMs(k.p50LatencyMs)}`}
          delta={fmtDelta(k.p95LatencyMs, p.p95LatencyMs)}
          upIsGood={false}
        />
        <KpiTile label="Time to first token" icon="bi-lightning-charge" value={fmtMs(k.avgTtftMs)} sub="average, streamed answers" />
        <KpiTile
          label="Satisfaction"
          icon="bi-hand-thumbs-up"
          value={sat == null ? '—' : `${Math.round(sat * 100)}%`}
          sub={`${fmtCount(k.up)} 👍 · ${fmtCount(k.down)} 👎`}
          delta={sat != null && prevSat != null ? fmtDelta(sat, prevSat) : null}
          onClick={k.down ? () => onDrill({ rating: 'down' }) : undefined}
        />
        <KpiTile
          label="Needs attention"
          icon="bi-flag"
          value={fmtCount(k.flagged)}
          sub={`${fmtPct(k.flagged, k.requests)} of responses flagged`}
          onClick={k.flagged ? () => onDrill({ flag: 'attention' }) : undefined}
        />
      </dl>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Request volume"
          icon="bi-bar-chart"
          subtitle={`${fmtCount(success)} succeeded, ${fmtCount(k.errors)} failed · per ${m.granularity}`}
        >
          <ColumnChart
            ariaLabel="Requests per period, split into succeeded and failed"
            series={[
              { key: 'ok', label: 'Succeeded', color: 'var(--viz-1)' },
              { key: 'err', label: 'Failed', color: 'var(--viz-critical)' },
            ]}
            data={volume}
          />
        </Panel>
        <Panel title="Latency" icon="bi-graph-up" subtitle={`Successful responses, per ${m.granularity}`}>
          <LineChart
            ariaLabel="Median and 95th percentile latency per period"
            series={[
              { key: 'p50', label: 'p50 (median)', color: 'var(--viz-1)' },
              { key: 'p95', label: 'p95', color: 'var(--viz-2)' },
            ]}
            data={latency}
            formatValue={fmtMs}
            formatTick={(v) => (v >= 1000 ? `${(v / 1000).toFixed(v % 1000 ? 1 : 0)}s` : `${v}ms`)}
          />
        </Panel>
      </div>

      <Panel title="By feature & route" icon="bi-diagram-3" subtitle="Where requests go, and how each path performs">
        {m.byRoute.length === 0 ? (
          <p className="text-sm text-content-muted">No requests in this period.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead>
                <tr className="border-b border-surface-3 text-xs text-content-muted">
                  <th className="py-2 pr-3 font-medium">Feature</th>
                  <th className="py-2 pr-3 font-medium">Route / type</th>
                  <th className="py-2 pr-3 text-right font-medium">Requests</th>
                  <th className="py-2 pr-3 text-right font-medium">Error rate</th>
                  <th className="py-2 pr-3 text-right font-medium">p95</th>
                  <th className="py-2 pr-3 text-right font-medium">Satisfaction</th>
                  <th className="py-2 text-right font-medium">Flagged</th>
                </tr>
              </thead>
              <tbody>
                {m.byRoute.map((r) => (
                  <tr key={`${r.feature}-${r.route}`} className="border-b border-surface-3/60">
                    <td className="py-2 pr-3 text-content">{FEATURE_LABEL[r.feature] ?? r.feature}</td>
                    <td className="py-2 pr-3 font-mono text-xs text-content-muted">{r.route}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-content">{fmtCount(r.requests)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-content-muted">{fmtPct(r.errors, r.requests, 1)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-content-muted">{fmtMs(r.p95)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-content-muted">
                      {r.up + r.down ? `${Math.round((r.up / (r.up + r.down)) * 100)}% (${r.up + r.down})` : '—'}
                    </td>
                    <td className="py-2 text-right tabular-nums text-content-muted">{fmtCount(r.flagged)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

function QualityTab({
  m,
  onDrill,
}: {
  m: ObservabilityMetrics;
  onDrill: (f: Partial<TraceListFilters>) => void;
}) {
  const k = m.kpis;
  const answeredGrounded = k.groundedAnswers;
  const histogram = Array.from({ length: 10 }, (_, i) => ({
    label: (i / 10).toFixed(1),
    tooltipTitle: `Top score ${(i / 10).toFixed(1)}–${((i + 1) / 10).toFixed(1)}`,
    values: [m.scoreHistogram.find((h) => h.bucket === i)?.count ?? 0],
  }));

  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <KpiTile
          label="Feedback coverage"
          icon="bi-chat-square-heart"
          value={fmtPct(k.rated, k.requests)}
          sub={`${fmtCount(k.rated)} of ${fmtCount(k.requests)} rated`}
        />
        <KpiTile
          label="Citation coverage"
          icon="bi-quote"
          value={fmtPct(k.citedAnswers, answeredGrounded)}
          sub={`${fmtCount(k.citedAnswers)} of ${fmtCount(answeredGrounded)} grounded answers`}
          onClick={() => onDrill({ flag: 'no_citations' })}
        />
        <KpiTile
          label="Declined to answer"
          icon="bi-question-circle"
          value={fmtPct(k.noAnswer, k.requests)}
          sub={`${fmtCount(k.noAnswer)} responses`}
          upIsGood={false}
          onClick={k.noAnswer ? () => onDrill({ flag: 'no_answer' }) : undefined}
        />
        <KpiTile label="Avg. top retrieval score" icon="bi-bullseye" value={fmtScore(k.avgTopScore)} sub="cosine similarity, 0–1" />
        <KpiTile
          label="Low-relevance context"
          icon="bi-binoculars"
          value={fmtPct(k.lowRetrieval, answeredGrounded || k.requests)}
          sub={`${fmtCount(k.lowRetrieval)} retrievals`}
          onClick={k.lowRetrieval ? () => onDrill({ flag: 'low_retrieval' }) : undefined}
        />
        <KpiTile
          label="Regenerated"
          icon="bi-arrow-repeat"
          value={fmtPct(k.regenerated, k.requests)}
          sub={`${fmtCount(k.copied)} copied · ${fmtCount(k.saved)} saved`}
        />
      </dl>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Automatic quality flags" icon="bi-flag" subtitle="Heuristic checks on every response — click one to review the traces">
          <BarList
            emptyText="No flags raised in this period."
            formatValue={fmtCount}
            rows={m.flags.map((f) => ({
              key: f.flag,
              label: QUALITY_FLAGS[f.flag]?.label ?? f.flag,
              value: f.count,
              hint: QUALITY_FLAGS[f.flag]?.description,
              trailing: (
                <Badge tone={QUALITY_FLAGS[f.flag]?.severity === 'high' ? 'danger' : QUALITY_FLAGS[f.flag]?.severity === 'medium' ? 'warning' : 'neutral'}>
                  {QUALITY_FLAGS[f.flag]?.severity ?? 'info'}
                </Badge>
              ),
              onClick: () => onDrill({ flag: f.flag }),
            }))}
          />
        </Panel>
        <Panel title="Why responses were rated down" icon="bi-hand-thumbs-down" subtitle="Reasons users picked on 👎 feedback">
          <BarList
            emptyText="No negative feedback reasons yet."
            formatValue={fmtCount}
            rows={m.feedbackTags.map((t) => ({
              key: t.tag,
              label: FEEDBACK_TAG_LABEL[t.tag] ?? t.tag,
              value: t.count,
              onClick: () => onDrill({ rating: 'down' }),
            }))}
          />
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Retrieval relevance"
          icon="bi-bar-chart-steps"
          subtitle="Best-chunk similarity per grounded request. Mass on the left means the knowledge base doesn't cover what users ask."
        >
          <ColumnChart
            ariaLabel="Distribution of top retrieval similarity scores"
            series={[{ key: 'n', label: 'Requests', color: 'var(--viz-1)' }]}
            data={histogram}
            height={170}
            emptyText="No retrieval in this period."
          />
        </Panel>
        <Panel title="Most retrieved documents" icon="bi-files" subtitle="How often each document fed an answer, and how well it matched">
          {m.topDocuments.length === 0 ? (
            <p className="text-sm text-content-muted">No retrieval in this period.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-surface-3 text-xs text-content-muted">
                  <th className="py-2 pr-3 font-medium">Document</th>
                  <th className="py-2 pr-3 text-right font-medium">Chunks retrieved</th>
                  <th className="py-2 text-right font-medium">Avg. score</th>
                </tr>
              </thead>
              <tbody>
                {m.topDocuments.map((d) => (
                  <tr key={d.filename} className="border-b border-surface-3/60">
                    <td className="max-w-[14rem] truncate py-2 pr-3 text-content" title={d.filename}>
                      {d.filename}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums text-content-muted">{fmtCount(d.hits)}</td>
                    <td className="py-2 text-right tabular-nums text-content-muted">{fmtScore(d.avgScore)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>

      <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
        <i className="bi bi-lightbulb text-xl text-ignite" aria-hidden="true" />
        <div className="flex-1 text-sm text-content-muted">
          <p className="font-medium text-content">Turning this into better responses</p>
          <p className="mt-0.5">
            Review 👎 and flagged traces, write the ideal response in the trace view, then export the{' '}
            <span className="text-content">fine-tuning dataset</span> or use it as an eval set. Low-relevance and
            declined answers point to documents worth adding to the knowledge base.
          </p>
        </div>
        <Button variant="secondary" onClick={() => onDrill({ rating: 'down' })}>
          Review 👎 traces
        </Button>
      </Card>
    </div>
  );
}

function UsageTab({ m, usage }: { m: ObservabilityMetrics; usage: UsageSummary }) {
  const k = m.kpis;
  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="Prompt tokens" icon="bi-box-arrow-in-right" value={fmtCount(k.promptTokens)} sub="estimated" />
        <KpiTile label="Completion tokens" icon="bi-box-arrow-right" value={fmtCount(k.completionTokens)} sub="estimated" />
        <KpiTile label="Embedding tokens" icon="bi-vector-pen" value={fmtCount(m.embeddingTokens)} sub="document ingestion" />
        <KpiTile label="Estimated cost" icon="bi-currency-dollar" value={formatCost(k.costUsd || null)} sub="billable providers only" />
      </dl>

      <Panel title="By model" icon="bi-cpu" subtitle="Compare providers and models on reliability, speed, size, cost, and user satisfaction">
        {m.byModel.length === 0 ? (
          <p className="text-sm text-content-muted">No model calls in this period.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] text-left text-sm">
              <thead>
                <tr className="border-b border-surface-3 text-xs text-content-muted">
                  <th className="py-2 pr-3 font-medium">Provider · model</th>
                  <th className="py-2 pr-3 text-right font-medium">Requests</th>
                  <th className="py-2 pr-3 text-right font-medium">Error rate</th>
                  <th className="py-2 pr-3 text-right font-medium">p50</th>
                  <th className="py-2 pr-3 text-right font-medium">p95</th>
                  <th className="py-2 pr-3 text-right font-medium">Avg tokens in / out</th>
                  <th className="py-2 pr-3 text-right font-medium">Cost</th>
                  <th className="py-2 text-right font-medium">Satisfaction</th>
                </tr>
              </thead>
              <tbody>
                {m.byModel.map((r) => (
                  <tr key={`${r.provider}-${r.model}`} className="border-b border-surface-3/60">
                    <td className="py-2 pr-3">
                      <span className="text-content">{r.provider}</span>
                      <span className="ml-1.5 font-mono text-xs text-content-muted">{r.model}</span>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums text-content">{fmtCount(r.requests)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-content-muted">{fmtPct(r.errors, r.requests, 1)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-content-muted">{fmtMs(r.p50)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-content-muted">{fmtMs(r.p95)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-content-muted">
                      {fmtCount(r.avgPromptTokens)} / {fmtCount(r.avgCompletionTokens)}
                    </td>
                    <td className="py-2 pr-3 text-right">
                      <Badge tone={r.costUsd > 0 ? 'brand' : 'success'}>{formatCost(r.costUsd > 0 ? r.costUsd : null)}</Badge>
                    </td>
                    <td className="py-2 text-right tabular-nums text-content-muted">
                      {r.up + r.down ? `${Math.round((r.up / (r.up + r.down)) * 100)}% (${r.up + r.down})` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="All-time token usage by provider" icon="bi-clock-history" subtitle="Includes embeddings and calls recorded before tracing was enabled">
        {usage.byProvider.length === 0 ? (
          <p className="text-sm text-content-muted">No usage recorded yet.</p>
        ) : (
          <BarList
            formatValue={fmtCount}
            rows={usage.byProvider.map((p) => ({
              key: p.provider,
              label: p.provider,
              value: p.promptTokens + p.completionTokens,
              hint: `${fmtCount(p.requests)} calls · ${fmtCount(p.promptTokens)} in / ${fmtCount(p.completionTokens)} out`,
            }))}
          />
        )}
        <p className="text-xs text-content-muted">
          Token counts are estimated from text length (≈4 characters per token); costs use list prices for billable
          providers and show &ldquo;Free tier&rdquo; otherwise.
        </p>
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function ObservabilityPage() {
  const [tab, setTab] = useState<Tab>('overview');
  const [range, setRange] = useState<TimeRange>('7d');
  const [feature, setFeature] = useState<'' | TraceFeature>('');
  const [provider, setProvider] = useState('');
  const [traceFilters, setTraceFilters] = useState<TraceListFilters>(EMPTY_TRACE_FILTERS);
  const [openTrace, setOpenTrace] = useState<string | null>(null);
  const [data, setData] = useState<{ metrics: ObservabilityMetrics; usage: UsageSummary } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  const base = useMemo(
    () => ({ range, feature: feature || undefined, provider: provider || undefined }),
    [range, feature, provider]
  );
  const query = useMemo(() => toQuery(base, tab === 'traces' ? traceFilters : undefined), [base, tab, traceFilters]);

  // Restore the last tab (per-viewer convenience only).
  useEffect(() => {
    try {
      const saved = localStorage.getItem('igniteai.obs-tab') as Tab | null;
      if (saved && TABS.some((t) => t.value === saved)) setTab(saved);
    } catch {
      /* storage unavailable */
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem('igniteai.obs-tab', tab);
    } catch {
      /* storage unavailable */
    }
  }, [tab]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/observability?${toQuery(base)}`);
      if (!res.ok) throw new Error(`Failed to load observability data (${res.status}).`);
      setData(await res.json());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load observability data.');
    } finally {
      setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const drill = useCallback((f: Partial<TraceListFilters>) => {
    setTraceFilters({ ...EMPTY_TRACE_FILTERS, ...f });
    setTab('traces');
  }, []);

  const m = data?.metrics;

  return (
    <ProtectedShell>
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-semibold text-content">
              <i className="bi bi-activity text-ignite" aria-hidden="true" />
              Model observability
            </h1>
            <p className="mt-1 text-sm text-content-muted">
              Track reliability, latency, cost, and response quality — and turn feedback into better answers.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div role="radiogroup" aria-label="Time range" className="flex rounded-md border border-surface-3 bg-surface-2 p-0.5">
              {RANGES.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  role="radio"
                  aria-checked={range === r.value}
                  onClick={() => setRange(r.value)}
                  className={clsx(
                    'focus-ignite rounded px-2.5 py-1 text-xs font-medium transition-colors',
                    range === r.value ? 'bg-surface-3 text-content' : 'text-content-muted hover:text-content'
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <Select
              aria-label="Feature"
              size="sm"
              value={feature}
              onChange={(v) => setFeature(v as '' | TraceFeature)}
              options={[
                { value: '', label: 'All features' },
                { value: 'chat', label: 'Chat', icon: 'bi-chat-dots' },
                { value: 'agent', label: 'Agent', icon: 'bi-robot' },
                { value: 'generate', label: 'Content generation', icon: 'bi-megaphone' },
              ]}
              className="w-44"
            />
            <Select
              aria-label="Provider"
              size="sm"
              value={provider}
              onChange={setProvider}
              options={[
                { value: '', label: 'All providers' },
                ...(m?.providers ?? []).map((p) => ({ value: p, label: p })),
              ]}
              className="w-40"
            />
            <Button
              variant="ghost"
              className="px-2.5"
              onClick={() => setRefreshKey((n) => n + 1)}
              aria-label="Refresh"
              title="Refresh"
            >
              <i className={clsx('bi bi-arrow-clockwise', loading && 'animate-spin-slow')} aria-hidden="true" />
            </Button>
            <ExportMenu query={query} />
          </div>
        </div>

        <div role="tablist" aria-label="Observability sections" className="flex gap-1 overflow-x-auto border-b border-surface-3">
          {TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={tab === t.value}
              onClick={() => setTab(t.value)}
              className={clsx(
                'focus-ignite -mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition-colors',
                tab === t.value
                  ? 'border-ignite text-ignite-light'
                  : 'border-transparent text-content-muted hover:text-content'
              )}
            >
              <i className={`bi ${t.icon}`} aria-hidden="true" />
              {t.label}
            </button>
          ))}
        </div>

        {error ? (
          <Card>
            <p className="text-sm text-ignite-light" role="alert">
              {error}
            </p>
          </Card>
        ) : tab === 'traces' ? (
          <Card className="p-5">
            <TracesPanel
              base={base}
              filters={traceFilters}
              onFiltersChange={setTraceFilters}
              onOpen={setOpenTrace}
              refreshKey={refreshKey}
            />
          </Card>
        ) : !m || !data ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-24 w-full" />
              ))}
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <Skeleton className="h-64 w-full" />
              <Skeleton className="h-64 w-full" />
            </div>
          </div>
        ) : (
          <>
            {m.kpis.requests === 0 && (
              <Card className="flex items-start gap-3 p-5">
                <i className="bi bi-info-circle text-lg text-ignite" aria-hidden="true" />
                <div className="text-sm text-content-muted">
                  <p className="font-medium text-content">No traced responses in this period</p>
                  <p className="mt-0.5">
                    Every chat, agent, and content-generation response is now traced with its latency, tokens, retrieval
                    context, quality flags, and user feedback. Use the app and the data will appear here.
                  </p>
                </div>
              </Card>
            )}
            {tab === 'overview' && <OverviewTab m={m} onDrill={drill} />}
            {tab === 'quality' && <QualityTab m={m} onDrill={drill} />}
            {tab === 'usage' && <UsageTab m={m} usage={data.usage} />}
          </>
        )}
      </div>

      <TraceDetailModal
        traceId={openTrace}
        onClose={() => setOpenTrace(null)}
        onUpdated={() => setRefreshKey((n) => n + 1)}
      />
    </ProtectedShell>
  );
}
