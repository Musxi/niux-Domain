import type { APIRoute } from 'astro';
import { confirmFeedAck, inboxErrorResponse } from '../../../../lib/server/bandIntelligence';
import { assertCsrf, json, requireAdmin } from '../../../../lib/server/http';

export const POST: APIRoute = async (ctx) => {
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  try {
    const result = await confirmFeedAck(ctx.locals.env, user.id, ctx.request);
    return json({ ok: true, ...result });
  } catch (error) {
    return inboxErrorResponse(error);
  }
};
