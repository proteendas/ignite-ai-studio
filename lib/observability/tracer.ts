import { v4 as uuidv4 } from 'uuid';
import { insertTrace, recordErrorLog } from '@/lib/db/sql/client';
import { computeQualityFlags } from './quality';
import {
  estimateCostUsd,
  type RetrievedChunk,
  type TraceFeature,
  type TraceSpan,
  type TraceStatus,
} from './shared';

/** Hard caps so one huge prompt can't bloat the trace table. */
const MAX_TEXT_CHARS = 20_000;
const MAX_SYSTEM_PROMPT_CHARS = 8_000;

function clip(text: string | null | undefined, max: number): string | null {
  if (text == null) return null;
  return text.length > max ? `${text.slice(0, max)}\n…[truncated ${text.length - max} chars]` : text;
}

export interface TraceInit {
  ownerId: string;
  feature: TraceFeature;
  input: string;
  threadId?: string | null;
  route?: string | null;
  mode?: string | null;
  metadata?: Record<string, unknown>;
}

export interface TraceUpdate {
  route?: string | null;
  mode?: string | null;
  provider?: string | null;
  model?: string | null;
  temperature?: number | null;
  systemPrompt?: string | null;
  retrieval?: RetrievedChunk[] | null;
  metadata?: Record<string, unknown>;
}

export interface TraceFinish {
  output?: string;
  status?: TraceStatus;
  error?: string | null;
  promptTokens?: number;
  completionTokens?: number;
}

/**
 * Collects one model response's observability record. Create it as early as
 * the request is understood, wrap pipeline stages in `span()`, call
 * `firstToken()` when streaming starts, and `finish()` exactly once.
 *
 * Tracing must never break the user's request: `finish()` swallows and logs
 * its own failures.
 */
export class Trace {
  readonly id = uuidv4();
  private readonly t0 = Date.now();
  private ttft: number | null = null;
  private spans: TraceSpan[] = [];
  private data: TraceInit & TraceUpdate;
  private finished = false;

  constructor(init: TraceInit) {
    this.data = { ...init, metadata: { ...(init.metadata ?? {}) } };
  }

  set(update: TraceUpdate): this {
    const { metadata, ...rest } = update;
    Object.assign(this.data, rest);
    if (metadata) this.data.metadata = { ...this.data.metadata, ...metadata };
    return this;
  }

  /** Times an async pipeline stage; the span is recorded even if `fn` throws. */
  async span<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const start = Date.now();
    try {
      return await fn();
    } finally {
      this.spans.push({ name, startMs: start - this.t0, ms: Date.now() - start });
    }
  }

  firstToken(): void {
    if (this.ttft === null) this.ttft = Date.now() - this.t0;
  }

  get elapsedMs(): number {
    return Date.now() - this.t0;
  }

  async finish(result: TraceFinish = {}): Promise<void> {
    if (this.finished) return;
    this.finished = true;

    const status: TraceStatus = result.status ?? 'success';
    const output = result.output ?? '';
    const latencyMs = Date.now() - this.t0;
    const promptTokens = result.promptTokens ?? 0;
    const completionTokens = result.completionTokens ?? 0;
    const d = this.data;

    const flags = computeQualityFlags({
      feature: d.feature,
      route: d.route,
      status,
      output,
      retrieval: d.retrieval,
      latencyMs,
      metadata: d.metadata,
    });

    try {
      await insertTrace({
        id: this.id,
        ownerId: d.ownerId,
        feature: d.feature,
        threadId: d.threadId ?? null,
        route: d.route ?? null,
        mode: d.mode ?? null,
        provider: d.provider ?? null,
        model: d.model ?? null,
        temperature: d.temperature ?? null,
        input: clip(d.input, MAX_TEXT_CHARS) ?? '',
        output: clip(output, MAX_TEXT_CHARS) ?? '',
        systemPrompt: clip(d.systemPrompt, MAX_SYSTEM_PROMPT_CHARS),
        retrieval: d.retrieval ?? null,
        spans: this.spans,
        metadata: d.metadata ?? {},
        promptTokens,
        completionTokens,
        latencyMs,
        ttftMs: this.ttft,
        costUsd: estimateCostUsd(d.provider, promptTokens, completionTokens),
        status,
        error: result.error ?? null,
        flags,
      });
      if (status === 'error') {
        await recordErrorLog({
          id: uuidv4(),
          ownerId: d.ownerId,
          route: `${d.feature}${d.route ? `:${d.route}` : ''}`,
          message: (result.error ?? 'Unknown error').slice(0, 1000),
        });
      }
    } catch (err) {
      console.error('[observability] failed to record trace:', err);
    }
  }
}

export function startTrace(init: TraceInit): Trace {
  return new Trace(init);
}

/** Rough token estimate (≈4 chars/token) used across the app. */
export function estimateTokensFromText(text: string): number {
  return Math.ceil(text.length / 4);
}
