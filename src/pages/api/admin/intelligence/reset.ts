import type { APIRoute } from 'astro';
import { inboxErrorResponse, resetFeedCursor } from '../../../../lib/server/bandIntelligence';
import { assertCsrf, json, requireAdmin } from '../../../../lib/server/http';

export const POST: APIRoute = async (ctx) => {
  const { response } = requireAdmin(ctx);
  if (response) return response;
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  try {
    return json({ ok: true, ...(await resetFeedCursor(ctx.locals.env)) });
  } catch (error) {
    return inboxErrorResponse(error);
  }
};
