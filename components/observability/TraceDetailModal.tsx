'use client';

import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { Spinner } from '@/components/ui/Spinner';
import { useToast } from '@/components/ui/Toaster';
import { MarkdownContent } from '@/components/chat/MarkdownContent';
import { formatDateTime } from '@/lib/datetime';
import { sendTraceFeedback } from '@/lib/observability/client';
import { fmtCount, fmtMs, fmtScore } from '@/lib/observability/format';
import {
  FEATURE_LABEL,
  FEEDBACK_TAGS,
  QUALITY_FLAGS,
  formatCost,
  type TraceDetail,
} from '@/lib/observability/shared';

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-content-muted">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-md border border-surface-3 bg-surface-2 px-3 py-2">
      <dt className="text-[11px] text-content-muted">{label}</dt>
      <dd className="mt-0.5 truncate text-sm font-medium text-content">{value}</dd>
    </div>
  );
}

const CITE_RE = /[[【]doc:([^\]】\n]+?)#(\d+)[\]】]/g;

export function TraceDetailModal({
  traceId,
  onClose,
  onUpdated,
}: {
  traceId: string | null;
  onClose: () => void;
  onUpdated?: () => void;
}) {
  const { toast } = useToast();
  const [trace, setTrace] = useState<TraceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rating, setRating] = useState<-1 | 0 | 1>(0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [expected, setExpected] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!traceId) return;
    let cancelled = false;
    setTrace(null);
    setError(null);
    fetch(`/api/observability/traces/${encodeURIComponent(traceId)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(res.status === 404 ? 'Trace not found.' : 'Could not load trace.');
        return ((await res.json()) as { trace: TraceDetail }).trace;
      })
      .then((t) => {
        if (cancelled) return;
        setTrace(t);
        setRating(t.rating ?? 0);
        setTags(t.feedbackTags);
        setComment(t.feedbackComment ?? '');
        setExpected(t.expectedOutput ?? '');
      })
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : 'Could not load trace.'));
    return () => {
      cancelled = true;
    };
  }, [traceId]);

  const cited = useMemo(() => {
    const set = new Set<string>();
    if (trace) for (const m of trace.output.matchAll(CITE_RE)) set.add(`${m[1].trim()}#${m[2]}`);
    return set;
  }, [trace]);

  const dirty =
    !!trace &&
    (rating !== (trace.rating ?? 0) ||
      tags.join() !== trace.feedbackTags.join() ||
      comment !== (trace.feedbackComment ?? '') ||
      expected !== (trace.expectedOutput ?? ''));

  const save = async () => {
    if (!trace) return;
    setSaving(true);
    const ok = await sendTraceFeedback(trace.id, {
      rating,
      tags: rating === -1 ? tags : [],
      comment: comment.trim() || null,
      expectedOutput: expected.trim() || null,
    });
    setSaving(false);
    if (!ok) {
      toast('Could not save feedback.', 'error');
      return;
    }
    toast('Feedback saved.', 'success');
    setTrace({
      ...trace,
      rating: rating === 0 ? null : rating,
      feedbackTags: rating === -1 ? tags : [],
      feedbackComment: comment.trim() || null,
      expectedOutput: expected.trim() || null,
    });
    if (rating !== -1) setTags([]);
    onUpdated?.();
  };

  const total = trace ? Math.max(trace.latencyMs, ...trace.spans.map((s) => s.startMs + s.ms), 1) : 1;
  const maxScore = trace ? Math.max(...trace.retrieval.map((r) => r.score), 0.0001) : 1;

  return (
    <Modal
      open={!!traceId}
      onClose={onClose}
      size="lg"
      title={trace ? `${FEATURE_LABEL[trace.feature]}${trace.route ? ` · ${trace.route}` : ''}` : 'Trace'}
      header={
        trace && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-content-muted">
            <Badge tone={trace.status === 'success' ? 'success' : 'danger'}>
              <i className={`bi ${trace.status === 'success' ? 'bi-check-circle' : 'bi-x-octagon'}`} aria-hidden="true" />
              {trace.status === 'success' ? 'Success' : 'Error'}
            </Badge>
            {trace.flags.map((f) => (
              <Badge key={f} tone={QUALITY_FLAGS[f]?.severity === 'low' ? 'neutral' : 'warning'}>
                <i className="bi bi-flag" aria-hidden="true" />
                {QUALITY_FLAGS[f]?.label ?? f}
              </Badge>
            ))}
            <span>{formatDateTime(trace.createdAt)}</span>
            <span className="font-mono text-[11px]">{trace.id.slice(0, 8)}</span>
          </div>
        )
      }
      footer={
        trace && (
          <>
            <span className="mr-auto text-xs text-content-muted">
              {trace.feedbackAt ? `Feedback updated ${formatDateTime(trace.feedbackAt)}` : 'No feedback yet'}
            </span>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            <Button onClick={() => void save()} disabled={!dirty || saving}>
              {saving ? <Spinner /> : <i className="bi bi-check2" aria-hidden="true" />}
              Save feedback
            </Button>
          </>
        )
      }
    >
      {error ? (
        <p className="text-sm text-ignite-light" role="alert">
          {error}
        </p>
      ) : !trace ? (
        <div className="space-y-3">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        <div className="space-y-6">
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Model" value={<span title={trace.model ?? ''}>{trace.provider ?? '—'} · {trace.model ?? '—'}</span>} />
            <Stat label="Latency" value={fmtMs(trace.latencyMs)} />
            <Stat label="Time to first token" value={fmtMs(trace.ttftMs)} />
            <Stat label="Tokens (in / out)" value={`${fmtCount(trace.promptTokens)} / ${fmtCount(trace.completionTokens)}`} />
            <Stat label="Est. cost" value={formatCost(trace.costUsd)} />
            <Stat label="Temperature" value={trace.temperature ?? '—'} />
            <Stat label="Top retrieval score" value={fmtScore(trace.topScore)} />
            <Stat
              label="User signals"
              value={
                Object.keys(trace.signals).length
                  ? Object.entries(trace.signals)
                      .map(([k, v]) => `${k}${v && v > 1 ? ` ×${v}` : ''}`)
                      .join(', ')
                  : '—'
              }
            />
          </dl>

          {trace.flags.length > 0 && (
            <Section title="Quality flags">
              <ul className="space-y-1.5">
                {trace.flags.map((f) => (
                  <li key={f} className="flex gap-2 text-sm">
                    <i className="bi bi-flag mt-0.5 text-ignite-light" aria-hidden="true" />
                    <span>
                      <span className="font-medium text-content">{QUALITY_FLAGS[f]?.label ?? f}.</span>{' '}
                      <span className="text-content-muted">{QUALITY_FLAGS[f]?.description}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {trace.spans.length > 0 && (
            <Section title="Timeline">
              <ul className="space-y-1.5">
                {trace.spans.map((s, i) => (
                  <li key={i} className="grid grid-cols-[8rem_1fr_4.5rem] items-center gap-2 text-xs">
                    <span className="truncate text-content-muted">{s.name}</span>
                    <div className="relative h-2.5 rounded-full bg-surface-3/40">
                      <div
                        className="absolute h-full rounded-full"
                        style={{
                          left: `${(s.startMs / total) * 100}%`,
                          width: `${Math.max(1, (s.ms / total) * 100)}%`,
                          background: s.name === 'generation' ? 'var(--viz-1)' : 'var(--viz-2)',
                        }}
                      />
                    </div>
                    <span className="text-right tabular-nums text-content">{fmtMs(s.ms)}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Input">
            <p className="whitespace-pre-wrap rounded-md border border-surface-3 bg-surface-2 p-3 text-sm text-content">
              {trace.input || '—'}
            </p>
          </Section>

          <Section title={trace.status === 'error' && !trace.output ? 'Error' : 'Output'}>
            {trace.error && (
              <p className="rounded-md border border-ignite/40 bg-ignite/10 p-3 text-sm text-ignite-light">{trace.error}</p>
            )}
            {trace.output && (
              <div className="max-h-96 overflow-y-auto rounded-md border border-surface-3 bg-surface-2 p-3 text-sm text-content">
                <MarkdownContent content={trace.output} preserveLineBreaks />
              </div>
            )}
          </Section>

          {trace.retrieval.length > 0 && (
            <Section title={`Retrieved context (${trace.retrieval.length})`}>
              <ul className="space-y-2">
                {trace.retrieval.map((r, i) => {
                  const key = `${r.filename}#${r.chunkIndex}`;
                  return (
                    <li key={`${key}-${i}`} className="rounded-md border border-surface-3 bg-surface-2 p-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-medium text-content">{key}</span>
                        {cited.has(key) ? (
                          <Badge tone="success">
                            <i className="bi bi-quote" aria-hidden="true" />
                            Cited
                          </Badge>
                        ) : (
                          <Badge tone="neutral">Not cited</Badge>
                        )}
                        <span className="ml-auto flex items-center gap-2 text-content-muted">
                          <span className="inline-block h-1.5 w-20 overflow-hidden rounded-full bg-surface-3/60">
                            <span
                              className="block h-full rounded-full"
                              style={{ width: `${(r.score / maxScore) * 100}%`, background: 'var(--viz-1)' }}
                            />
                          </span>
                          <span className="tabular-nums text-content">{fmtScore(r.score)}</span>
                        </span>
                      </div>
                      {r.snippet && <p className="mt-1.5 line-clamp-3 text-xs text-content-muted">{r.snippet}</p>}
                    </li>
                  );
                })}
              </ul>
            </Section>
          )}

          {trace.systemPrompt && (
            <details className="group rounded-md border border-surface-3 bg-surface-2">
              <summary className="focus-ignite cursor-pointer list-none px-3 py-2 text-xs font-semibold uppercase tracking-wide text-content-muted">
                <i className="bi bi-chevron-right mr-1.5 inline-block transition-transform group-open:rotate-90" aria-hidden="true" />
                System prompt
              </summary>
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap border-t border-surface-3 p-3 font-mono text-xs text-content">
                {trace.systemPrompt}
              </pre>
            </details>
          )}

          {Object.keys(trace.metadata).length > 0 && (
            <details className="group rounded-md border border-surface-3 bg-surface-2">
              <summary className="focus-ignite cursor-pointer list-none px-3 py-2 text-xs font-semibold uppercase tracking-wide text-content-muted">
                <i className="bi bi-chevron-right mr-1.5 inline-block transition-transform group-open:rotate-90" aria-hidden="true" />
                Metadata
              </summary>
              <dl className="grid grid-cols-1 gap-x-4 gap-y-1 border-t border-surface-3 p-3 text-xs sm:grid-cols-2">
                {Object.entries(trace.metadata).map(([k, v]) => (
                  <div key={k} className="flex gap-2">
                    <dt className="text-content-muted">{k}</dt>
                    <dd className="min-w-0 break-words text-content">
                      {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
          )}

          <Section title="Review & annotate">
            <div className="space-y-3 rounded-md border border-surface-3 bg-surface-2 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-content">Rating</span>
                {(
                  [
                    { v: 1, label: 'Good', icon: 'bi-hand-thumbs-up' },
                    { v: -1, label: 'Bad', icon: 'bi-hand-thumbs-down' },
                  ] as const
                ).map((o) => (
                  <button
                    key={o.v}
                    type="button"
                    aria-pressed={rating === o.v}
                    onClick={() => setRating(rating === o.v ? 0 : o.v)}
                    className={clsx(
                      'focus-ignite inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors',
                      rating === o.v
                        ? o.v === 1
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-400'
                          : 'border-ignite bg-ignite/15 text-ignite-light'
                        : 'border-surface-3 text-content-muted hover:text-content'
                    )}
                  >
                    <i className={`bi ${o.icon}${rating === o.v ? '-fill' : ''}`} aria-hidden="true" />
                    {o.label}
                  </button>
                ))}
              </div>

              {rating === -1 && (
                <div className="flex flex-wrap gap-1.5">
                  {FEEDBACK_TAGS.map((t) => {
                    const active = tags.includes(t.value);
                    return (
                      <button
                        key={t.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setTags((prev) => (active ? prev.filter((x) => x !== t.value) : [...prev, t.value]))
                        }
                        className={clsx(
                          'focus-ignite rounded-full border px-2.5 py-0.5 text-xs transition-colors',
                          active
                            ? 'border-ignite bg-ignite/15 text-ignite-light'
                            : 'border-surface-3 text-content-muted hover:border-ignite/50 hover:text-content'
                        )}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              )}

              <label className="block space-y-1">
                <span className="text-xs text-content-muted">Reviewer notes</span>
                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value.slice(0, 2000))}
                  rows={2}
                  placeholder="What is wrong or right about this response?"
                  className="focus-ignite w-full resize-y rounded-md border border-surface-3 bg-surface-1 p-2 text-sm text-content placeholder:text-content-muted/70"
                />
              </label>

              <label className="block space-y-1">
                <span className="flex items-center justify-between text-xs text-content-muted">
                  <span>Ideal response</span>
                  {trace.output && !expected && (
                    <button
                      type="button"
                      onClick={() => setExpected(trace.output)}
                      className="focus-ignite rounded text-xs text-ignite-light hover:underline"
                    >
                      Start from model output
                    </button>
                  )}
                </span>
                <textarea
                  value={expected}
                  onChange={(e) => setExpected(e.target.value.slice(0, 20000))}
                  rows={4}
                  placeholder="Write the answer the model should have given. Curated responses are used in the fine-tuning dataset export and as eval references."
                  className="focus-ignite w-full resize-y rounded-md border border-surface-3 bg-surface-1 p-2 font-mono text-xs text-content placeholder:font-sans placeholder:text-content-muted/70"
                />
              </label>
            </div>
          </Section>
        </div>
      )}
    </Modal>
  );
}
