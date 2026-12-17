import type { APIRoute } from 'astro';
import { collectOssCandidates } from '../../../../lib/server/ossCollector';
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
  try {
    const result = await collectOssCandidates(ctx.locals.env);
    if (result.reason) return json({ ...result, ok: false }, 503);
    return json(result, 200);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return json({ ok: false, code: 'OSS_DISCOVER_FAILED', error: message }, 500);
  }
};
