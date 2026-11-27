import type { APIRoute } from 'astro';
import { assertCsrf, errorJson, json, readJsonBody, requireAdmin } from '../../../../lib/server/http';
import { ServerStore } from '../../../../lib/server/store';

export const PUT: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;

  const body = await readJsonBody<{
    domain?: string;
    isActive?: boolean;
    reason?: string;
  }>(ctx.request);

  const domain = String(body.domain || '').trim().toLowerCase();
  if (!domain) {
    return errorJson('请指定需要操作的托管域名。', 400);
  }

  const updated = await ServerStore.adminToggleHostedGeoAsset(
    ctx.locals.env,
    user.email || user.id,
    domain,
    Boolean(body.isActive),
    body.reason
  );

  if (!updated) {
    return errorJson('未找到该域名的边缘托管配置。', 404);
  }

  return json({
    ok: true,
    asset: updated,
  });
};
