import type { APIRoute } from 'astro';
import { assertCsrf, errorJson, json, readJsonBody, requireAdmin, requireAuth } from '../../lib/server/http';
import { ServerStore } from '../../lib/server/store';

export const GET: APIRoute = async (ctx) => {
  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const ownerId = user.role === 'admin' ? ctx.url.searchParams.get('ownerId') || undefined : user.id;
  const registrations = await ServerStore.getRegistrations(ctx.locals.env, ownerId);
  return json({ registrations });
};

export const PUT: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;

  try {
    const body = await readJsonBody<{
      id?: string;
      ids?: string[];
      action: 'approve' | 'reject' | 'suspend' | 'reactivate' | 'renew';
      reason?: string;
      days?: number;
    }>(ctx.request);

    const targetIds = Array.isArray(body.ids) && body.ids.length > 0 ? body.ids : body.id ? [body.id] : [];
    if (targetIds.length === 0 || !body.action) {
      return errorJson('Missing registration id(s) or action.', 400);
    }

    let totalAffectedDns = 0;
    let totalFailedDns = 0;
    const updated = [];

    for (const tid of targetIds) {
      const res = await ServerStore.mutateRegistration(
        ctx.locals.env,
        tid,
        body.action,
        user.email || user.id,
        body.reason,
        body.days
      );
      updated.push(res.registration);
      totalAffectedDns += res.affectedDnsCount;
      totalFailedDns += res.failedDnsCount;
    }

    return json({
      ok: true,
      updated,
      affectedDnsCount: totalAffectedDns,
      failedDnsCount: totalFailedDns,
    });
  } catch (err: any) {
    return errorJson(err?.message || '操作注册记录失败', 400);
  }
};

export const DELETE: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;

  const id = ctx.url.searchParams.get('id');
  if (!id) return errorJson('Missing registration id', 400);

  await ServerStore.releaseRegistration(ctx.locals.env, id, user.email || user.id);
  return json({ ok: true });
};
