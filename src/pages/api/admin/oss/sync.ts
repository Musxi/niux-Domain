import type { APIRoute } from 'astro';
import { collectOssSnapshots, snapshotPlan, type GitHubBatch } from '../../../../lib/server/ossCollector';
import { assertCsrf, isValidCronBearer, json, requireAdmin } from '../../../../lib/server/http';

/**
 * 项目库快照采集入口（小批次可续跑）。
 * - Cron：Authorization: Bearer <CRON_SECRET>
 * - 管理端：登录管理员 + CSRF
 * 定时任务可直接提供 GitHub 的公开数据。手动采集仍需服务端凭据。
 */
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
  const limit = typeof payload.limit === 'number' ? payload.limit : Number(payload.limit) || undefined;
  const afterSlug = typeof payload.afterSlug === 'string' ? payload.afterSlug : null;

  try {
    if (isCron && payload.plan && ctx.locals.env.DB) {
      return json({ ok: true, repos: await snapshotPlan(ctx.locals.env.DB, {limit, afterSlug}) });
    }
    const result = await collectOssSnapshots(ctx.locals.env, Date.now(), {
      limit, afterSlug, batch: isCron ? payload.batch : undefined,
    });
    if (result.reason) return json({ ...result, ok: false }, 503);
    return json({ ...result, ok: result.ok }, 200);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return json({ ok: false, code: 'OSS_SYNC_FAILED', error: message }, 500);
  }
};
