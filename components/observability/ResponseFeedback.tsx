'use client';

import { useState } from 'react';
import clsx from 'clsx';
import { useToast } from '@/components/ui/Toaster';
import { sendTraceFeedback, sendTraceSignal } from '@/lib/observability/client';
import { FEEDBACK_TAGS } from '@/lib/observability/shared';

const iconBtn =
  'focus-ignite inline-flex h-7 w-7 items-center justify-center rounded-md text-content-muted transition-colors hover:bg-surface-3 hover:text-content disabled:cursor-not-allowed disabled:opacity-50';

/**
 * Thumbs up / down (+ reasons on thumbs-down) for one model response, keyed by
 * its observability trace id. Optionally renders a copy button that also
 * reports the "copied" implicit signal.
 */
export function ResponseFeedback({
  traceId,
  copyText,
  className,
}: {
  traceId?: string;
  copyText?: string;
  className?: string;
}) {
  const { toast } = useToast();
  const [rating, setRating] = useState<-1 | 0 | 1>(0);
  const [panelOpen, setPanelOpen] = useState(false);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const rate = async (next: -1 | 1) => {
    if (!traceId) return;
    const value = rating === next ? 0 : next;
    const prev = rating;
    setRating(value);
    setPanelOpen(value === -1);
    setSubmitted(false);
    const ok = await sendTraceFeedback(traceId, {
      rating: value,
      ...(value !== -1 ? { tags: [], comment: null } : {}),
    });
    if (!ok) {
      setRating(prev);
      setPanelOpen(false);
      toast('Could not record feedback.', 'error');
    }
  };

  const submitReasons = async () => {
    if (!traceId) return;
    setSubmitting(true);
    const ok = await sendTraceFeedback(traceId, { tags, comment: comment.trim() || null });
    setSubmitting(false);
    if (ok) {
      setSubmitted(true);
      setPanelOpen(false);
    } else {
      toast('Could not record feedback.', 'error');
    }
  };

  const copy = async () => {
    if (!copyText) return;
    try {
      await navigator.clipboard.writeText(copyText);
      toast('Copied to clipboard.', 'success');
      sendTraceSignal(traceId, 'copied');
    } catch {
      toast('Could not copy to clipboard.', 'error');
    }
  };

  return (
    <div className={clsx('space-y-2', className)}>
      <div className="flex items-center gap-0.5">
        {copyText !== undefined && (
          <button type="button" onClick={() => void copy()} className={iconBtn} aria-label="Copy response" title="Copy">
            <i className="bi bi-clipboard" aria-hidden="true" />
          </button>
        )}
        {traceId && (
          <>
            <button
              type="button"
              onClick={() => void rate(1)}
              aria-pressed={rating === 1}
              aria-label="Good response"
              title="Good response"
              className={clsx(iconBtn, rating === 1 && 'text-emerald-400 hover:text-emerald-400')}
            >
              <i className={`bi ${rating === 1 ? 'bi-hand-thumbs-up-fill' : 'bi-hand-thumbs-up'}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void rate(-1)}
              aria-pressed={rating === -1}
              aria-label="Bad response"
              title="Bad response"
              className={clsx(iconBtn, rating === -1 && 'text-ignite-light hover:text-ignite-light')}
            >
              <i className={`bi ${rating === -1 ? 'bi-hand-thumbs-down-fill' : 'bi-hand-thumbs-down'}`} aria-hidden="true" />
            </button>
            {submitted && (
              <span className="ml-1 text-xs text-content-muted">Thanks — feedback recorded.</span>
            )}
            {rating === -1 && !panelOpen && !submitted && (
              <button
                type="button"
                onClick={() => setPanelOpen(true)}
                className="focus-ignite ml-1 rounded text-xs text-content-muted underline-offset-2 hover:text-content hover:underline"
              >
                Tell us why
              </button>
            )}
          </>
        )}
      </div>

      {panelOpen && traceId && (
        <div className="rounded-md border border-surface-3 bg-surface-1 p-3">
          <p className="mb-2 text-xs font-medium text-content">What went wrong?</p>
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
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value.slice(0, 2000))}
            rows={2}
            placeholder="Optional: what should the answer have said?"
            className="focus-ignite mt-2 w-full resize-y rounded-md border border-surface-3 bg-surface-2 p-2 text-xs text-content placeholder:text-content-muted/70"
          />
          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPanelOpen(false)}
              className="focus-ignite rounded-md px-2.5 py-1 text-xs text-content-muted hover:text-content"
            >
              Skip
            </button>
            <button
              type="button"
              disabled={submitting || (tags.length === 0 && !comment.trim())}
              onClick={() => void submitReasons()}
              className="focus-ignite rounded-md bg-ignite px-2.5 py-1 text-xs font-medium text-white hover:bg-ignite-dark disabled:cursor-not-allowed disabled:bg-ignite/40"
            >
              {submitting ? 'Sending…' : 'Send feedback'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
