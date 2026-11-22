import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';
import { listTraces } from '@/lib/db/sql/client';
import { parseTraceFilters } from '@/lib/observability/filters';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/observability/traces — paginated, filterable trace list. */
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const sp = req.nextUrl.searchParams;
  const limit = Number(sp.get('limit') ?? 25) || 25;
  const offset = Number(sp.get('offset') ?? 0) || 0;

  try {
    const result = await listTraces(session.user.id, parseTraceFilters(sp), limit, offset);
    return NextResponse.json(result);
  } catch (err) {
    console.error('List traces failed:', err);
    return NextResponse.json({ error: 'Could not load traces.' }, { status: 500 });
  }
}
