import type { APIRoute } from 'astro';
import { checkRateLimit } from '../../../lib/server/apiKeys';
import { getBandFeedSettings } from '../../../lib/server/bandConfig';
import { verifyBandFeedWebhookSignature } from '../../../lib/server/bandFeed';
import {
  dispatchPendingFeedAcks,
  inboxErrorResponse,
  persistFeedNotice,
  readInboxBody,
  syncFeedChanges,
} from '../../../lib/server/bandIntelligence';
import { errorJson, json } from '../../../lib/server/http';

const MAX_BODY_BYTES = 64 * 1024;
const WEBHOOK_LIMIT = 120;

async function sourceBucket(address: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(address || 'unknown'));
  const hex = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
  return `feed:webhook:${hex}`;
}

export const POST: APIRoute = async ({ request, locals, clientAddress }) => {
  const webhookId = request.headers.get('webhook-id') || '';
  const webhookTs = request.headers.get('webhook-timestamp') || '';
  const webhookSig = request.headers.get('webhook-signature') || '';
  if (!webhookId || webhookId.length > 256 || !webhookTs || webhookTs.length > 16 ||
      !webhookSig || webhookSig.length > 2048) {
    return errorJson('Unauthorized', 401);
  }

  try {
    const rawBody = await readInboxBody(request, MAX_BODY_BYTES);
    const { webhookSecret } = await getBandFeedSettings(locals.env);
    if (!webhookSecret) return errorJson('Feed webhook secret is not configured.', 503);
    if (!await verifyBandFeedWebhookSignature(webhookSecret, webhookId, webhookTs, webhookSig, rawBody)) {
      return errorJson('Unauthorized', 401);
    }

    const rate = await checkRateLimit(locals.env, {
      bucketKey: await sourceBucket(clientAddress),
      limit: WEBHOOK_LIMIT,
      windowSeconds: 60,
    });
    if (!rate.allowed) {
      return json({
        ok: false,
        code: 'FEED_WEBHOOK_RATE_LIMITED',
        error: 'Feed webhook rate limit exceeded; retry after the current window.',
      }, 429, { 'Retry-After': String(rate.retryAfterSeconds) });
    }

    const receipt = await persistFeedNotice(locals.env, webhookId, rawBody);
    if (receipt.shouldSync) {
      const refresh = syncFeedChanges(locals.env, 2)
        .then(() => dispatchPendingFeedAcks(locals.env))
        .catch((syncError) => {
          console.warn('Feed webhook sync failed; scheduled retry remains available.', syncError);
        });
      const ctx = locals.runtime?.ctx;
      if (ctx?.waitUntil) ctx.waitUntil(refresh);
      else await refresh;
    }
    return json({
      ok: true,
      accepted: receipt.accepted,
      deliveryId: receipt.deliveryId,
      deduplicated: receipt.deduplicated,
    }, 202);
  } catch (error) {
    return inboxErrorResponse(error);
  }
};
