import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';
import { exportTraces } from '@/lib/db/sql/client';
import { parseTraceFilters } from '@/lib/observability/filters';
import type { TraceDetail } from '@/lib/observability/shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ExportFormat = 'jsonl' | 'csv' | 'finetune';

function csvCell(value: unknown): string {
  const s = value == null ? '' : Array.isArray(value) ? value.join('|') : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const CSV_COLUMNS: [string, (t: TraceDetail) => unknown][] = [
  ['id', (t) => t.id],
  ['created_at', (t) => t.createdAt],
  ['feature', (t) => t.feature],
  ['route', (t) => t.route],
  ['mode', (t) => t.mode],
  ['provider', (t) => t.provider],
  ['model', (t) => t.model],
  ['status', (t) => t.status],
  ['latency_ms', (t) => t.latencyMs],
  ['ttft_ms', (t) => t.ttftMs],
  ['prompt_tokens', (t) => t.promptTokens],
  ['completion_tokens', (t) => t.completionTokens],
  ['cost_usd', (t) => t.costUsd],
  ['top_retrieval_score', (t) => t.topScore],
  ['flags', (t) => t.flags],
  ['rating', (t) => t.rating],
  ['feedback_tags', (t) => t.feedbackTags],
  ['feedback_comment', (t) => t.feedbackComment],
  ['input', (t) => t.input],
  ['output', (t) => t.output],
  ['expected_output', (t) => t.expectedOutput],
  ['error', (t) => t.error],
];

/**
 * GET /api/observability/export?format=jsonl|csv|finetune&<filters>
 *
 * - jsonl: every field of every matching trace (for analysis / eval tooling).
 * - csv: flat spreadsheet view.
 * - finetune: chat-format JSONL ({messages:[system,user,assistant]}) built only
 *   from positively rated traces or traces with a curated expected output,
 *   preferring the expected output as the assistant turn.
 */
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const sp = req.nextUrl.searchParams;
  const format = (['jsonl', 'csv', 'finetune'].includes(sp.get('format') ?? '')
    ? sp.get('format')
    : 'jsonl') as ExportFormat;

  const traces = await exportTraces(session.user.id, parseTraceFilters(sp));
  const stamp = new Date().toISOString().slice(0, 10);
  let body: string;
  let type: string;
  let ext: string;

  if (format === 'csv') {
    body = [
      CSV_COLUMNS.map(([h]) => h).join(','),
      ...traces.map((t) => CSV_COLUMNS.map(([, get]) => csvCell(get(t))).join(',')),
    ].join('\r\n');
    type = 'text/csv; charset=utf-8';
    ext = 'csv';
  } else if (format === 'finetune') {
    body = traces
      .filter((t) => t.status === 'success' && (t.expectedOutput || t.rating === 1))
      .map((t) =>
        JSON.stringify({
          messages: [
            ...(t.systemPrompt ? [{ role: 'system', content: t.systemPrompt }] : []),
            { role: 'user', content: t.input },
            { role: 'assistant', content: t.expectedOutput || t.output },
          ],
          metadata: {
            trace_id: t.id,
            source: t.expectedOutput ? 'curated' : 'rated_good',
            feature: t.feature,
            route: t.route,
            model: t.model,
          },
        })
      )
      .join('\n');
    type = 'application/x-ndjson; charset=utf-8';
    ext = 'jsonl';
  } else {
    body = traces.map((t) => JSON.stringify(t)).join('\n');
    type = 'application/x-ndjson; charset=utf-8';
    ext = 'jsonl';
  }

  const name = `${format === 'finetune' ? 'finetune-dataset' : 'model-traces'}-${stamp}.${ext}`;
  return new Response(body, {
    headers: {
      'Content-Type': type,
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'no-store',
    },
  });
}
