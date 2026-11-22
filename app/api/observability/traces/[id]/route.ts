import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';
import { getTrace, updateTraceFeedback } from '@/lib/db/sql/client';
import { FEEDBACK_TAGS } from '@/lib/observability/shared';

export const runtime = 'nodejs';

const VALID_TAGS = new Set(FEEDBACK_TAGS.map((t) => t.value));
const MAX_COMMENT = 2000;
const MAX_EXPECTED = 20_000;

/** GET /api/observability/traces/[id] — full trace detail (owner-scoped). */
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const trace = await getTrace(params.id, session.user.id);
  if (!trace) return NextResponse.json({ error: 'Trace not found.' }, { status: 404 });
  return NextResponse.json({ trace });
}

interface FeedbackBody {
  rating?: number;
  tags?: unknown;
  comment?: unknown;
  expectedOutput?: unknown;
}

/**
 * PATCH /api/observability/traces/[id] — record explicit feedback.
 * rating: 1 (good), -1 (bad), 0 (clear). tags must come from FEEDBACK_TAGS.
 * expectedOutput is a curated "ideal answer" used for eval / fine-tune exports.
 */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: FeedbackBody;
  try {
    body = (await req.json()) as FeedbackBody;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const update: Parameters<typeof updateTraceFeedback>[2] = {};
  if (body.rating !== undefined) {
    if (body.rating !== 1 && body.rating !== -1 && body.rating !== 0) {
      return NextResponse.json({ error: 'rating must be 1, -1, or 0.' }, { status: 400 });
    }
    update.rating = body.rating;
  }
  if (body.tags !== undefined) {
    if (!Array.isArray(body.tags) || body.tags.some((t) => typeof t !== 'string' || !VALID_TAGS.has(t))) {
      return NextResponse.json({ error: 'Unknown feedback tag.' }, { status: 400 });
    }
    update.tags = Array.from(new Set(body.tags as string[]));
  }
  if (body.comment !== undefined) {
    if (body.comment !== null && typeof body.comment !== 'string') {
      return NextResponse.json({ error: 'comment must be a string.' }, { status: 400 });
    }
    update.comment = body.comment ? body.comment.trim().slice(0, MAX_COMMENT) : null;
  }
  if (body.expectedOutput !== undefined) {
    if (body.expectedOutput !== null && typeof body.expectedOutput !== 'string') {
      return NextResponse.json({ error: 'expectedOutput must be a string.' }, { status: 400 });
    }
    update.expectedOutput = body.expectedOutput
      ? body.expectedOutput.trim().slice(0, MAX_EXPECTED)
      : null;
  }

  const ok = await updateTraceFeedback(params.id, session.user.id, update);
  if (!ok) return NextResponse.json({ error: 'Trace not found.' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
