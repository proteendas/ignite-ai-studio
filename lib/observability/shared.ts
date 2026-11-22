/**
 * Observability vocabulary shared by the server (tracing, aggregation) and the
 * client (feedback controls, dashboard). Keep this module free of server-only
 * imports so it can be bundled into client components.
 */

export type TraceFeature = 'chat' | 'agent' | 'generate';
export type TraceStatus = 'success' | 'error';

export const FEATURE_LABEL: Record<TraceFeature, string> = {
  chat: 'Chat',
  agent: 'Agent',
  generate: 'Content generation',
};

/** Reasons a user can attach to a thumbs-down. Stored as the `value`. */
export const FEEDBACK_TAGS: { value: string; label: string }[] = [
  { value: 'inaccurate', label: 'Inaccurate' },
  { value: 'hallucinated', label: 'Made things up' },
  { value: 'not_grounded', label: 'Not from my documents' },
  { value: 'bad_citations', label: 'Wrong / missing citations' },
  { value: 'incomplete', label: 'Incomplete' },
  { value: 'irrelevant', label: "Didn't answer the question" },
  { value: 'too_long', label: 'Too long' },
  { value: 'too_short', label: 'Too short' },
  { value: 'wrong_tone', label: 'Wrong tone' },
  { value: 'formatting', label: 'Poor formatting' },
  { value: 'slow', label: 'Too slow' },
  { value: 'other', label: 'Other' },
];

export const FEEDBACK_TAG_LABEL: Record<string, string> = Object.fromEntries(
  FEEDBACK_TAGS.map((t) => [t.value, t.label])
);

/** Implicit feedback signals the UI reports as the user interacts with a response. */
export const TRACE_SIGNALS = ['copied', 'regenerated', 'saved', 'exported'] as const;
export type TraceSignal = (typeof TRACE_SIGNALS)[number];

/**
 * Automatic quality flags computed when a trace is written (no extra model
 * calls). `severity` drives how prominently the dashboard surfaces them.
 */
export const QUALITY_FLAGS: Record<
  string,
  { label: string; description: string; severity: 'high' | 'medium' | 'low' }
> = {
  error: {
    label: 'Failed',
    description: 'The request errored before a complete response was produced.',
    severity: 'high',
  },
  empty_output: {
    label: 'Empty response',
    description: 'The model returned no usable text.',
    severity: 'high',
  },
  invalid_citation: {
    label: 'Invalid citation',
    description: 'The answer cites a document chunk that was not in the retrieved context — a likely hallucination.',
    severity: 'high',
  },
  no_citations: {
    label: 'Uncited answer',
    description: 'A grounded answer was given without any [doc:…] citation markers.',
    severity: 'medium',
  },
  no_retrieval: {
    label: 'No context retrieved',
    description: 'Retrieval returned nothing, so the model had no source material.',
    severity: 'medium',
  },
  low_retrieval: {
    label: 'Low relevance context',
    description: 'The best retrieved chunk scored below the relevance threshold — the knowledge base may not cover this question.',
    severity: 'medium',
  },
  no_answer: {
    label: 'Declined to answer',
    description: 'The model said the information is not in the documents. Often a coverage gap worth filling.',
    severity: 'low',
  },
  over_length: {
    label: 'Over channel limit',
    description: 'Generated copy exceeds the channel length limit (e.g. 280 characters for X).',
    severity: 'medium',
  },
  slow: {
    label: 'Slow response',
    description: 'Total latency exceeded the slow-response threshold.',
    severity: 'low',
  },
  clarification: {
    label: 'Asked to clarify',
    description: 'The question was judged ambiguous and the assistant asked a follow-up instead of answering.',
    severity: 'low',
  },
};

// ---------------------------------------------------------------------------
// Cost estimation
// ---------------------------------------------------------------------------

/**
 * Rough per-1M-token USD rates for providers that bill. Anything not listed is
 * treated as a free tier / community endpoint. Estimates only — override per
 * deployment if you have negotiated pricing.
 */
export const COST_RATES: Record<string, { in: number; out: number }> = {
  openai: { in: 0.15, out: 0.6 },
  'azure-openai': { in: 0.15, out: 0.6 },
  mistral: { in: 0.2, out: 0.6 },
  gemini: { in: 0.075, out: 0.3 },
  cohere: { in: 0.15, out: 0.6 },
};

/** Estimated USD cost, or null when the provider is a free tier. */
export function estimateCostUsd(
  provider: string | null | undefined,
  promptTokens: number,
  completionTokens: number
): number | null {
  const rate = provider ? COST_RATES[provider] : undefined;
  if (!rate) return null;
  return (promptTokens / 1_000_000) * rate.in + (completionTokens / 1_000_000) * rate.out;
}

export function formatCost(usd: number | null | undefined): string {
  if (usd == null) return 'Free tier';
  if (usd <= 0) return '$0.00';
  if (usd < 0.01) return '< $0.01';
  return `$${usd.toFixed(2)}`;
}

// ---------------------------------------------------------------------------
// API shapes
// ---------------------------------------------------------------------------

export type TimeRange = '24h' | '7d' | '30d' | '90d';

export interface TraceFilters {
  range: TimeRange;
  feature?: TraceFeature;
  provider?: string;
  status?: TraceStatus;
  rating?: 'up' | 'down' | 'unrated' | 'rated';
  flag?: string;
  q?: string;
}

export interface RetrievedChunk {
  documentId: string;
  filename: string;
  chunkIndex: number;
  score: number;
  snippet?: string;
}

export interface TraceSpan {
  name: string;
  startMs: number;
  ms: number;
}

export interface TraceSummary {
  id: string;
  feature: TraceFeature;
  route: string | null;
  mode: string | null;
  provider: string | null;
  model: string | null;
  inputPreview: string;
  outputPreview: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  ttftMs: number | null;
  costUsd: number | null;
  status: TraceStatus;
  flags: string[];
  rating: -1 | 1 | null;
  feedbackTags: string[];
  topScore: number | null;
  signals: Partial<Record<TraceSignal, number>>;
  createdAt: string;
}

export interface TraceDetail extends Omit<TraceSummary, 'inputPreview' | 'outputPreview'> {
  threadId: string | null;
  temperature: number | null;
  input: string;
  output: string;
  systemPrompt: string | null;
  retrieval: RetrievedChunk[];
  spans: TraceSpan[];
  metadata: Record<string, unknown>;
  error: string | null;
  feedbackComment: string | null;
  expectedOutput: string | null;
  feedbackAt: string | null;
}

export interface TimeBucket {
  bucket: string;
  requests: number;
  errors: number;
  p50: number | null;
  p95: number | null;
  up: number;
  down: number;
}

export interface ObservabilityMetrics {
  range: TimeRange;
  granularity: 'hour' | 'day';
  kpis: {
    requests: number;
    errors: number;
    p50LatencyMs: number | null;
    p95LatencyMs: number | null;
    avgTtftMs: number | null;
    promptTokens: number;
    completionTokens: number;
    costUsd: number;
    rated: number;
    up: number;
    down: number;
    flagged: number;
    groundedAnswers: number;
    citedAnswers: number;
    noAnswer: number;
    avgTopScore: number | null;
    lowRetrieval: number;
    regenerated: number;
    copied: number;
    saved: number;
  };
  previous: { requests: number; errors: number; p95LatencyMs: number | null; up: number; rated: number };
  series: TimeBucket[];
  byModel: {
    provider: string;
    model: string;
    requests: number;
    errors: number;
    p50: number | null;
    p95: number | null;
    avgPromptTokens: number;
    avgCompletionTokens: number;
    costUsd: number;
    up: number;
    down: number;
  }[];
  byRoute: {
    feature: TraceFeature;
    route: string;
    requests: number;
    errors: number;
    p95: number | null;
    up: number;
    down: number;
    flagged: number;
  }[];
  flags: { flag: string; count: number }[];
  feedbackTags: { tag: string; count: number }[];
  scoreHistogram: { bucket: number; count: number }[];
  topDocuments: { filename: string; hits: number; avgScore: number }[];
  providers: string[];
  embeddingTokens: number;
}
