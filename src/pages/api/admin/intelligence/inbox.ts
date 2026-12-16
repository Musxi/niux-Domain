import type { APIRoute } from 'astro';
import { applyFeedAction, inboxErrorResponse, listFeedInbox } from '../../../../lib/server/bandIntelligence';
import { assertCsrf, json, requireAdmin } from '../../../../lib/server/http';

export const GET: APIRoute = async (ctx) => {
  const { response } = requireAdmin(ctx);
  if (response) return response;

  try {
    const page = await listFeedInbox(ctx.locals.env, ctx.url.searchParams);
    return json({ ok: true, ...page });
  } catch (error) {
    return inboxErrorResponse(error);
  }
};

export const POST: APIRoute = async (ctx) => {
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  try {
    const result = await applyFeedAction(ctx.locals.env, user.id, ctx.request);
    return json({ ok: true, ...result });
  } catch (error) {
    return inboxErrorResponse(error);
  }
};
