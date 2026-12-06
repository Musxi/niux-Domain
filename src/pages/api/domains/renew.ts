import type { APIRoute } from 'astro';
import { assertCsrf, errorJson, json, readJsonBody, requireAuth } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  try {
    const body = await readJsonBody<{ domainId?: string }>(ctx.request);
    const domainId = body.domainId?.trim();
    if (!domainId) {
      return errorJson('缺少需要续期的域名 ID（domainId）。', 400);
    }

    const result = await ServerStore.renewUserDomain(ctx.locals.env, user, domainId);
    return json({
      ok: true,
      registration: result.registration,
      affectedDnsCount: result.affectedDnsCount,
      failedDnsCount: result.failedDnsCount,
    });
  } catch (err: any) {
    return errorJson(err?.message || '免费续期失败', 400);
  }
};
