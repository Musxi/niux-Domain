import type { APIRoute } from 'astro';
import { collectOssSnapshots } from '../../../../lib/server/ossCollector';
import { assertCsrf, isValidCronBearer, json, requireAdmin } from '../../../../lib/server/http';

/**
 * 项目库快照采集入口。
 * - Cron：Authorization: Bearer <CRON_SECRET>（复用现有维护任务约定）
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

  try {
    const result = await collectOssSnapshots(ctx.locals.env);
    return json({ ...result, ok: result.ok }, result.ok ? 200 : 422);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return json({ ok: false, code: 'OSS_SYNC_FAILED', error: message }, 500);
  }
};
