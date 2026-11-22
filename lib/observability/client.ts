import type { TraceSignal } from './shared';

/**
 * Browser helpers for reporting feedback on a model response. Failures are
 * swallowed: feedback must never interrupt the user's flow.
 */

export async function sendTraceFeedback(
  traceId: string,
  body: { rating?: -1 | 0 | 1; tags?: string[]; comment?: string | null; expectedOutput?: string | null }
): Promise<boolean> {
  try {
    const res = await fetch(`/api/observability/traces/${encodeURIComponent(traceId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Fire-and-forget implicit signal (copied, exported, …). */
export function sendTraceSignal(traceId: string | undefined, signal: TraceSignal): void {
  if (!traceId) return;
  void fetch(`/api/observability/traces/${encodeURIComponent(traceId)}/signal`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ signal }),
    keepalive: true,
  }).catch(() => undefined);
}
