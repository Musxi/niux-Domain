import type { APIRoute } from 'astro';
import { collectOssSnapshots } from '../../../../lib/server/ossCollector';
import { assertCsrf, isValidCronBearer, json, requireAdmin } from '../../../../lib/server/http';

/**
 * 项目库快照采集入口（小批次可续跑）。
 * - Cron：Authorization: Bearer <CRON_SECRET>
 * - 管理端：登录管理员 + CSRF
 * 没有 GITHUB_TOKEN 时明确失败，不伪造数据、不静默成功。
 */
export const POST: APIRoute = async (ctx) => {
  const isCron = isValidCronBearer(ctx.request, ctx.locals.env);
  if (!isCron) {
    const { response } = requireAdmin(ctx);
    if (response) return response;
    const csrf = assertCsrf(ctx);
    if (csrf) return csrf;
  }

  let payload: { limit?: unknown; afterSlug?: unknown } = {};
  try {
    payload = await ctx.request.json() as { limit?: unknown; afterSlug?: unknown };
  } catch (error) {
    if (ctx.request.headers.get('content-length') !== '0' && ctx.request.headers.get('content-type')) {
      console.warn('[oss/sync] invalid JSON body', error);
    }
  }
  const limit = typeof payload.limit === 'number' ? payload.limit : Number(payload.limit) || undefined;
  const afterSlug = typeof payload.afterSlug === 'string' ? payload.afterSlug : null;

  try {
    const result = await collectOssSnapshots(ctx.locals.env, Date.now(), { limit, afterSlug });
    if (result.reason) return json({ ...result, ok: false }, 503);
    return json({ ...result, ok: result.ok }, 200);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return json({ ok: false, code: 'OSS_SYNC_FAILED', error: message }, 500);
  }
};
