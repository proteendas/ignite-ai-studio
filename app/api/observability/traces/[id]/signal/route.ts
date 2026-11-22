import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';
import { addTraceSignal } from '@/lib/db/sql/client';
import { TRACE_SIGNALS, type TraceSignal } from '@/lib/observability/shared';

export const runtime = 'nodejs';

/** POST /api/observability/traces/[id]/signal — record an implicit signal (copied, saved, …). */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  let signal: unknown;
  try {
    signal = ((await req.json()) as { signal?: unknown }).signal;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  if (typeof signal !== 'string' || !(TRACE_SIGNALS as readonly string[]).includes(signal)) {
    return NextResponse.json({ error: 'Unknown signal.' }, { status: 400 });
  }
  const ok = await addTraceSignal(params.id, session.user.id, signal as TraceSignal);
  if (!ok) return NextResponse.json({ error: 'Trace not found.' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
