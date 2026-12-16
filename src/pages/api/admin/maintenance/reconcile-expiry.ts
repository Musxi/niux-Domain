import type { APIRoute } from 'astro';
import { assertCsrf, errorJson, isValidCronBearer, json, readJsonBody, requireAdmin } from '../../../../lib/server/http';
import { ServerStore } from '../../../../lib/server/store';

export const POST: APIRoute = async (ctx) => {
  const isCron = isValidCronBearer(ctx.request, ctx.locals.env);
  if (!isCron) {
    const csrf = assertCsrf(ctx);
    if (csrf) return csrf;
    const { response } = requireAdmin(ctx);
    if (response) return response;
  }

  try {
    const body = await readJsonBody<{ limit?: number }>(ctx.request);
    const limit = Math.max(1, Math.min(10, Math.floor(Number(body.limit) || 10)));
    const result = await ServerStore.reconcileExpiredDomains(ctx.locals.env, limit);
    return json({ ok: true, ...result });
  } catch (err: any) {
    return errorJson(err?.message || 'Reconcile expired domains failed.', 400);
  }
};
