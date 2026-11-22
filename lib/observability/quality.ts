import type { RetrievedChunk, TraceFeature, TraceStatus } from './shared';

/**
 * Heuristic, zero-cost quality checks run on every trace as it is written.
 * They are deliberately conservative: each flag is a pointer for a human to
 * review, not a verdict.
 */

/** Cosine similarity below which the best retrieved chunk counts as weak context. */
export const LOW_RETRIEVAL_SCORE = Number(process.env.OBS_LOW_RETRIEVAL_SCORE ?? 0.35);
/** Total latency (ms) above which a response is flagged slow. */
export const SLOW_RESPONSE_MS = Number(process.env.OBS_SLOW_RESPONSE_MS ?? 20_000);

const CHANNEL_CHAR_LIMITS: Record<string, number> = { x: 280 };

const NO_ANSWER_PATTERNS = [
  /i don['’]t have (that|this|enough) information/i,
  /(not|isn['’]t) (found |present |available |contained )?in the (provided )?(documents?|context)/i,
  /the (provided )?(documents?|context) (do(es)? not|don['’]t) (contain|mention|include)/i,
  /i (could not|couldn['’]t|cannot|can['’]t) find (any )?(relevant )?information/i,
];

const CITATION_RE = /[[【]doc:([^\]】\n]+?)#(\d+)[\]】]/g;

export function isNoAnswer(output: string): boolean {
  return NO_ANSWER_PATTERNS.some((re) => re.test(output));
}

export function extractCitations(output: string): { filename: string; chunkIndex: number }[] {
  const out: { filename: string; chunkIndex: number }[] = [];
  for (const m of output.matchAll(CITATION_RE)) {
    out.push({ filename: m[1].trim(), chunkIndex: Number(m[2]) });
  }
  return out;
}

export function computeQualityFlags(t: {
  feature: TraceFeature;
  route?: string | null;
  status: TraceStatus;
  output: string;
  retrieval?: RetrievedChunk[] | null;
  latencyMs: number;
  metadata?: Record<string, unknown>;
}): string[] {
  const flags = new Set<string>();
  if (t.status === 'error') flags.add('error');
  if (t.route === 'clarification') flags.add('clarification');

  const output = t.output.trim();
  if (t.status === 'success' && t.route !== 'clarification' && output.length < 2) {
    flags.add('empty_output');
  }

  const noAnswer = output.length > 0 && isNoAnswer(output);
  if (noAnswer) flags.add('no_answer');

  // Grounded document answers: retrieval + citation checks.
  if (t.feature === 'chat' && t.route === 'document' && t.status === 'success') {
    const retrieval = t.retrieval ?? [];
    if (retrieval.length === 0) {
      flags.add('no_retrieval');
    } else {
      const top = Math.max(...retrieval.map((r) => r.score));
      if (top < LOW_RETRIEVAL_SCORE) flags.add('low_retrieval');

      const cited = extractCitations(output);
      if (cited.length === 0 && !noAnswer && output.length > 0) flags.add('no_citations');

      const known = new Set(retrieval.map((r) => `${r.filename}#${r.chunkIndex}`));
      if (cited.some((c) => !known.has(`${c.filename}#${c.chunkIndex}`))) {
        flags.add('invalid_citation');
      }
    }
  }

  if (t.feature === 'generate') {
    const channel = typeof t.metadata?.channel === 'string' ? t.metadata.channel : '';
    const limit = CHANNEL_CHAR_LIMITS[channel];
    if (limit && output.length > limit) flags.add('over_length');
  }

  if (t.latencyMs > SLOW_RESPONSE_MS) flags.add('slow');
  return Array.from(flags);
}
