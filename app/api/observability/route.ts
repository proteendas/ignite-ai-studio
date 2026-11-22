import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/config';
import { getObservabilityMetrics, getUsageSummary } from '@/lib/db/sql/client';
import { parseTraceFilters } from '@/lib/observability/filters';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/observability — aggregated model metrics for the dashboard. */
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const ownerId = session.user.id;
  const filters = parseTraceFilters(req.nextUrl.searchParams);

  try {
    const [metrics, usage] = await Promise.all([
      getObservabilityMetrics(ownerId, filters),
      getUsageSummary(ownerId),
    ]);
    return NextResponse.json({ metrics, usage });
  } catch (err) {
    console.error('Observability metrics failed:', err);
    return NextResponse.json({ error: 'Could not load observability data.' }, { status: 500 });
  }
}
