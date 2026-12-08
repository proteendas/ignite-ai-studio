import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { v4 as uuidv4 } from 'uuid';
import { authOptions } from '@/lib/auth/config';
import { decryptSecret, isEncryptionConfigured } from '@/lib/crypto';
import { listUserApiKeys, recordActivity } from '@/lib/db/sql/client';

/**
 * POST /api/keys/export — the signed-in user's own provider keys, decrypted, for
 * IgniteAI Browser. The browser stores them encrypted on the device and calls
 * providers directly (model discovery, the page agent, offline-first chats).
 *
 * Guard rails:
 * - session-authenticated; a user only ever receives their own keys
 * - POST + a custom `X-IgniteAI-Client` header: a cross-site page can't send
 *   this without a CORS preflight, which the studio never approves, so
 *   another site can't read the response
 * - never cached, and every export is recorded in the account's activity feed
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (req.headers.get('x-ignite-ai-client') !== 'browser' && req.headers.get('x-igniteai-client') !== 'browser') {
    return NextResponse.json({ error: 'This endpoint is only for IgniteAI Browser.' }, { status: 403 });
  }
  if (!isEncryptionConfigured()) {
    return NextResponse.json({ keys: [] }, { headers: { 'Cache-Control': 'no-store' } });
  }

  const keys: { provider: string; apiKey: string }[] = [];
  for (const rec of await listUserApiKeys(session.user.id)) {
    try {
      keys.push({
        provider: rec.provider,
        apiKey: decryptSecret({ ciphertext: rec.ciphertext, iv: rec.iv, authTag: rec.authTag }),
      });
    } catch {
      // Undecryptable (e.g. ENCRYPTION_KEY rotated): skip, like the chat key resolver does.
    }
  }

  if (keys.length) {
    await recordActivity({
      id: uuidv4(),
      ownerId: session.user.id,
      type: 'keys_exported',
      summary: `IgniteAI Browser synced ${keys.length} API key${keys.length === 1 ? '' : 's'}`,
    }).catch(() => undefined);
  }

  return NextResponse.json({ keys }, { headers: { 'Cache-Control': 'no-store, private' } });
}
