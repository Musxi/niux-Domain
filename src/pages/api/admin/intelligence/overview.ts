import type { APIRoute } from 'astro';
import { getFeedInboxSummary, inboxErrorResponse } from '../../../../lib/server/bandIntelligence';
import { json, requireAdmin } from '../../../../lib/server/http';

export const GET: APIRoute = async (ctx) => {
  const { response } = requireAdmin(ctx);
  if (response) return response;

  try {
    return json({ ok: true, ...(await getFeedInboxSummary(ctx.locals.env)) });
  } catch (error) {
    return inboxErrorResponse(error);
  }
};
