import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';
import { resolveProvider } from '@/lib/ai/providerAdapter';
import { buildContentGenPrompt, MAX_CONTENT_INSTRUCTIONS } from '@/lib/ai/prompts';
import { getVectorStore } from '@/lib/db/vector';
import {
  addTraceSignal,
  getDocumentById,
  recordUsage,
  recordActivity,
} from '@/lib/db/sql/client';
import { startTrace, type Trace } from '@/lib/observability/tracer';
import { v4 as uuidv4 } from 'uuid';
import { checkRateLimit } from '@/lib/rateLimit';
import { ContentType, Tone, Channel } from '@/lib/types';

export const runtime = 'nodejs';
// Batch generation produces one variant per channel.
// Vercel caps serverless functions at 10s by default (60s on Hobby without this,
// 300s on Pro); other platforms ignore it.
export const maxDuration = 300;

interface GenerateContentBody {
  documentId?: string;
  contentType?: ContentType;
  tone?: Tone;
  /** Single-channel (legacy) request. */
  channel?: Channel;
  /** Batch request: one output is generated per channel. Takes precedence over `channel`. */
  channels?: Channel[];
  /** When true, generation uses a higher temperature for a distinct alternative. */
  variation?: boolean;
  /** Free-text description of what to write. Required when contentType is 'custom'. */
  instructions?: string;
  /** Trace id of the output a regeneration replaces (recorded as an implicit negative signal). */
  replacesTraceId?: string;
}

interface ChannelResult {
  channel: Channel;
  output: string;
  traceId: string;
}

const MAX_CONTEXT_CHUNKS = 40;

const VALID_CONTENT_TYPES: ContentType[] = [
  'social-post',
  'blog-draft',
  'ad-copy',
  'email',
  'product-description',
  'sales-pitch',
  'custom',
];

const VALID_CHANNELS: Channel[] = [
  'linkedin',
  'x',
  'email',
  'landing-page',
  'blog',
  'ad-copy',
  'general',
];

/** Deduplicates while preserving first-seen order. */
function uniqueChannels(channels: Channel[]): Channel[] {
  const seen = new Set<Channel>();
  const out: Channel[] = [];
  for (const ch of channels) {
    if (!seen.has(ch)) {
      seen.add(ch);
      out.push(ch);
    }
  }
  return out;
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const ownerId = session.user.id;

  const rl = await checkRateLimit(`generate-content:${ownerId}`, { limit: 15, windowMs: 60_000 });
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded, try again shortly.' }, { status: 429 });
  }

  let body: GenerateContentBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const { documentId, contentType, tone, variation } = body;

  // A batch request is any request that supplies a `channels` array; the
  // response shape differs (results[] vs a single output) so legacy
  // single-`channel` callers keep working unchanged.
  const isBatch = Array.isArray(body.channels);
  const requestedChannels: Channel[] = isBatch
    ? (body.channels as Channel[])
    : body.channel
    ? [body.channel]
    : [];

  if (!documentId || !contentType || !tone || requestedChannels.length === 0) {
    return NextResponse.json(
      { error: 'documentId, contentType, tone, and at least one channel are required.' },
      { status: 400 }
    );
  }

  if (!VALID_CONTENT_TYPES.includes(contentType)) {
    return NextResponse.json({ error: `Unknown content type: ${contentType}.` }, { status: 400 });
  }

  const instructions = typeof body.instructions === 'string' ? body.instructions.trim() : '';
  if (instructions.length > MAX_CONTENT_INSTRUCTIONS) {
    return NextResponse.json(
      { error: `Instructions must be at most ${MAX_CONTENT_INSTRUCTIONS} characters.` },
      { status: 400 }
    );
  }
  if (contentType === 'custom' && !instructions) {
    return NextResponse.json(
      { error: 'Describe the content you need when using the Custom content type.' },
      { status: 400 }
    );
  }

  const channels = uniqueChannels(requestedChannels);
  const invalid = channels.filter((ch) => !VALID_CHANNELS.includes(ch));
  if (invalid.length > 0) {
    return NextResponse.json(
      { error: `Unknown channel(s): ${invalid.join(', ')}.` },
      { status: 400 }
    );
  }

  const doc = await getDocumentById(documentId);
  if (!doc || doc.ownerId !== ownerId) {
    return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
  }
  if (doc.status !== 'ready') {
    return NextResponse.json({ error: `Document is not ready (status: ${doc.status}).` }, { status: 409 });
  }

  let provider;
  try {
    provider = await resolveProvider(ownerId);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'No AI provider configured.';
    return NextResponse.json({ error: msg }, { status: 503 });
  }

  if (variation && typeof body.replacesTraceId === 'string' && body.replacesTraceId) {
    await addTraceSignal(body.replacesTraceId, ownerId, 'regenerated').catch(() => false);
  }

  let current: Trace | null = null;
  try {
    const vectorStore = getVectorStore();
    const allChunks = await vectorStore.getAllChunks(documentId, ownerId);

    if (allChunks.length === 0) {
      return NextResponse.json({ error: 'No content found for this document.' }, { status: 422 });
    }

    const usedChunks = allChunks.slice(0, MAX_CONTEXT_CHUNKS);
    const truncated = allChunks.length > MAX_CONTEXT_CHUNKS;

    // The document context is identical across channels, so build it once and
    // reuse it for every channel in the batch.
    const contextBlock = usedChunks
      .map((c) => `[doc:${c.filename}#${c.chunkIndex}]\n${c.text}`)
      .join('\n\n---\n\n');

    const temperature = variation ? 0.9 : 0.5;

    const results: ChannelResult[] = [];

    for (const channel of channels) {
      const trace = startTrace({
        ownerId,
        feature: 'generate',
        route: contentType,
        mode: channel,
        input:
          `Generate ${contentType} for ${channel} in a ${tone} tone from "${doc.filename}".` +
          (instructions ? `\n\nInstructions: ${instructions}` : ''),
        metadata: {
          contentType,
          channel,
          tone,
          documentId,
          filename: doc.filename,
          variation: !!variation,
          instructions: instructions || null,
          chunksUsed: usedChunks.length,
          chunksTruncated: truncated,
        },
      });
      current = trace;
      const systemPrompt = buildContentGenPrompt(contentType, tone, channel, instructions);
      const target =
        contentType === 'custom'
          ? `the content described in the instructions, for ${channel}`
          : `${contentType} for ${channel}`;

      const userPrompt = [
        `Source document: ${doc.filename}`,
        truncated
          ? `Note: only the first ${MAX_CONTEXT_CHUNKS} of ${allChunks.length} chunks are included below due to length.`
          : '',
        `Document content:\n${contextBlock}`,
        variation
          ? `Generate a fresh, distinctly different alternative: ${target}, in a ${tone} tone.`
          : `Generate: ${target}, in a ${tone} tone.`,
      ]
        .filter(Boolean)
        .join('\n\n');

      trace.set({
        provider: provider.id,
        model: provider.chatModel,
        temperature,
        systemPrompt,
      });
      const output = await trace.span('generation', () =>
        provider.chat(
          [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          { temperature }
        )
      );
      const promptTokens = Math.ceil((systemPrompt.length + userPrompt.length) / 4);
      const completionTokens = Math.ceil(output.length / 4);
      await trace.finish({ output, promptTokens, completionTokens });
      current = null;

      // Record usage + activity per channel so batch generations are fully
      // accounted for in the dashboard.
      await recordUsage({
        id: uuidv4(),
        ownerId,
        provider: provider.id,
        kind: 'generate',
        promptTokens,
        completionTokens,
      });
      await recordActivity({
        id: uuidv4(),
        ownerId,
        type: 'generate',
        summary: `Generated ${contentType} for ${channel} from "${doc.filename}"`,
      });

      results.push({ channel, output, traceId: trace.id });
    }

    if (isBatch) {
      return NextResponse.json({
        results,
        provider: provider.id,
        documentId,
        contentType,
        tone,
        chunksUsed: usedChunks.length,
        chunksTruncated: truncated,
      });
    }

    // Legacy single-channel response shape.
    const only = results[0];
    return NextResponse.json({
      output: only.output,
      traceId: only.traceId,
      provider: provider.id,
      documentId,
      contentType,
      tone,
      channel: only.channel,
      chunksUsed: usedChunks.length,
      chunksTruncated: truncated,
    });
  } catch (err) {
    console.error('Content generation failed:', err);
    const msg = err instanceof Error ? err.message : 'Unknown error.';
    if (current) await current.finish({ status: 'error', error: msg });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
