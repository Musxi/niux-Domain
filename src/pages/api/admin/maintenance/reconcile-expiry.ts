import type { APIRoute } from 'astro';
import { assertCsrf, errorJson, json, readJsonBody, requireAdmin } from '../../../../lib/server/http';
import { ServerStore } from '../../../../lib/server/store';

function isValidCronBearer(request: Request, env: CloudflareEnv): boolean {
  const expected = env.CRON_SECRET?.trim();
  if (!expected) return false;
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return false;
  const provided = auth.slice(7).trim();
  if (provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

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
