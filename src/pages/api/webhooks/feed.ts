import type { APIRoute } from 'astro';
import { getBandFeedSettings } from '../../../lib/server/bandConfig';
import { verifyBandFeedWebhookSignature } from '../../../lib/server/bandFeed';
import { errorJson, json } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

const MAX_BODY_BYTES = 64 * 1024;
const REPLAY_TTL_MS = 10 * 60 * 1000;
const seenWebhookIds = new Map<string, number>();

export const POST: APIRoute = async ({ request, locals }) => {
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY_BYTES) {
    return errorJson('Payload too large', 413);
  }

  const webhookId = request.headers.get('webhook-id') || '';
  const webhookTs = request.headers.get('webhook-timestamp') || '';
  const webhookSig = request.headers.get('webhook-signature') || '';

  const cfg = await getBandFeedSettings(locals.env);
  if (!cfg.webhookSecret) {
    return errorJson('Unauthorized', 401);
  }

  const valid = await verifyBandFeedWebhookSignature(
    cfg.webhookSecret,
    webhookId,
    webhookTs,
    webhookSig,
    rawBody
  );
  if (!valid) {
    return errorJson('Unauthorized', 401);
  }

  const now = Date.now();
  const prevSeen = seenWebhookIds.get(webhookId);
  if (prevSeen && prevSeen > now) {
    return json({ ok: true, deduplicated: true }, 202);
  }
  seenWebhookIds.set(webhookId, now + REPLAY_TTL_MS);

  let payload: Record<string, any> = {};
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return errorJson('Invalid JSON', 400);
  }

  const deliveryId = String(payload?.data?.deliveryId || payload?.deliveryId || webhookId);
  const persistPromise = (async () => {
    if (locals.env.DB) {
      try {
        await locals.env.DB.prepare(
          `INSERT INTO band_feed_deliveries (delivery_id, source_type, lifecycle, canonical_url, title, payload_json, ack_status)
           VALUES (?, 'platform', ?, ?, ?, ?, 'received')
           ON CONFLICT(delivery_id) DO UPDATE SET payload_json = excluded.payload_json`
        )
          .bind(
            deliveryId,
            String(payload?.data?.lifecycle || 'active'),
            String(payload?.data?.canonicalUrl || ''),
            String(payload?.data?.title || ''),
            rawBody
          )
          .run();
      } catch {
        // Ignore if table not yet migrated
      }
    }
    await ServerStore.logAudit(
      locals.env,
      'Band Feed Webhook',
      'feed.api.band',
      'info',
      `Received delivery ${deliveryId}`
    );
  })();

  if (locals.runtime?.ctx?.waitUntil) {
    locals.runtime.ctx.waitUntil(persistPromise);
  } else {
    void persistPromise;
  }

  return json({ ok: true, accepted: true, deliveryId }, 202);
};
