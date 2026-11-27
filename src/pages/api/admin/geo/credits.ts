import type { APIRoute } from 'astro';
import { assertCsrf, errorJson, json, readJsonBody, requireAdmin } from '../../../../lib/server/http';
import { ServerStore } from '../../../../lib/server/store';

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;

  const body = await readJsonBody<{
    userId?: string;
    bucket?: 'monthly' | 'permanent';
    delta?: number;
    reason?: string;
  }>(ctx.request);

  const userId = String(body.userId || '').trim();
  const bucket = body.bucket === 'monthly' ? 'monthly' : 'permanent';
  const delta = Number(body.delta);
  const reason = String(body.reason || '').trim();

  if (!userId) {
    return errorJson('请选择需要调账的目标用户。', 400);
  }

  const res = await ServerStore.adminAdjustGeoCredits(ctx.locals.env, user.email || user.id, {
    userId,
    bucket,
    delta,
    reason,
  });

  if (!res.ok) {
    return errorJson(res.error, 400);
  }

  return json({
    ok: true,
    wallet: res.wallet,
    ledgerEntry: res.ledgerEntry,
  });
};
