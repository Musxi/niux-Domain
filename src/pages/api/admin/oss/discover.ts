import type { APIRoute } from 'astro';
import { collectOssCandidates, discoveryPlan, type GitHubBatch } from '../../../../lib/server/ossCollector';
import { assertCsrf, isValidCronBearer, json, requireAdmin } from '../../../../lib/server/http';

/** GitHub Search API 候选项目发现入口：只写候选表，需人工审核后才可加入项目库。 */
export const POST: APIRoute = async (ctx) => {
  const isCron = isValidCronBearer(ctx.request, ctx.locals.env);
  if (!isCron) {
    const { response } = requireAdmin(ctx);
    if (response) return response;
    const csrf = assertCsrf(ctx);
    if (csrf) return csrf;
  }
  let payload: { plan?: boolean; batch?: GitHubBatch; limit?: unknown; afterSlug?: unknown };
  try {
    const raw = await ctx.request.text();
    payload = raw.trim() ? JSON.parse(raw) : {};
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
        (payload.batch !== undefined && (!isCron || !payload.batch ||
          typeof payload.batch !== 'object' || Array.isArray(payload.batch)))) {
      return json({ok:false, code:'INVALID_OSS_REQUEST'}, 400);
    }
  } catch {
    return json({ok:false, code:'INVALID_OSS_REQUEST'}, 400);
  }
  try {
    if (isCron && payload.plan) return json({ok:true, queries:discoveryPlan()});
    const result = await collectOssCandidates(ctx.locals.env, payload.batch);
    if (result.reason) return json({ ...result, ok: false }, 503);
    return json(result, 200);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return json({ ok: false, code: 'OSS_DISCOVER_FAILED', error: message }, 500);
  }
};
