import type { APIRoute } from 'astro';
import { dispatchPendingFeedAcks, inboxErrorResponse, readInboxBody, retryFeedAcks } from '../../../../lib/server/bandIntelligence';
import { assertCsrf, json, requireAdmin } from '../../../../lib/server/http';

export const POST: APIRoute = async (ctx) => {
  const { response } = requireAdmin(ctx);
  if (response) return response;
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  try {
    const raw = await readInboxBody(ctx.request, 2048);
    let id: string | undefined;
    if (raw.trim()) {
      try {
        const body = JSON.parse(raw) as { id?: unknown };
        if (!body || typeof body !== 'object' || Array.isArray(body) ||
            Object.keys(body).some(key => key !== 'id') ||
            ('id' in body && (typeof body.id !== 'string' || !body.id.trim()))) {
          return json({ ok: false, code: 'INVALID_ACK_ID', error: '回执 ID 无效。' }, 400);
        }
        if (typeof body.id === 'string') id = body.id.trim();
      } catch {
        return json({ ok: false, code: 'INVALID_JSON', error: 'Invalid JSON' }, 400);
      }
    }
    const queued = await retryFeedAcks(ctx.locals.env, id);
    const result = await dispatchPendingFeedAcks(ctx.locals.env, 10, id);
    return json({ ok: true, ...queued, ...result });
  } catch (error) {
    return inboxErrorResponse(error);
  }
};
