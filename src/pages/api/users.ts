import type { APIRoute } from 'astro';
import type { Role, User, UserPlan } from '../../types';
import { assertCsrf, errorJson, json, readJsonBody, requireAdmin, requireAuth } from '../../lib/server/http';
import { createSessionCookieHeader, isSimulatedPaymentAllowed } from '../../lib/server/security';
import { ServerStore } from '../../lib/server/store';

export const GET: APIRoute = async (ctx) => {
  const { response } = requireAdmin(ctx);
  if (response) return response;

  const users = await ServerStore.getUsers(ctx.locals.env);
  return json({ users });
};

export const PUT: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  const body = await readJsonBody<{
    id?: string;
    role?: Role;
    plan?: UserPlan;
    selfUpgradePro?: boolean;
  }>(ctx.request);

  // Legacy checkout shares the same order, wallet and tier transition as GEO.
  if (body.selfUpgradePro) {
    const { user, response } = requireAuth(ctx);
    if (response || !user) return response!;
    const env = ctx.locals.env;
    if (!isSimulatedPaymentAllowed(env)) {
      return json({ error: '正式环境请通过支付网关或联系管理员开通。', code: 'PAYMENT_GATEWAY_REQUIRED' }, 403);
    }
    const config = await ServerStore.getConfig(env);
    if (!config.geoConfig.enabled && user.role !== 'admin') return errorJson('GEO / SEO 服务当前已暂停维护。', 503);
    let updated: User;
    try {
      const { wallet } = await ServerStore.upgradeGeoTier(env, user, 'pro', ctx.locals.lang);
      updated = {
        ...user, plan: wallet.tier, geoTier: wallet.tier,
        geoCredits: wallet.monthlyPoints, geoPermanentCredits: wallet.permanentPoints,
      };
    } catch (err) {
      return errorJson(err instanceof Error ? err.message : '切换订阅方案失败。', 400);
    }
    const cookie = await createSessionCookieHeader(updated, env, ctx.request);
    return json({ ok: true, user: updated }, 200, { 'Set-Cookie': cookie });
  }

  // Otherwise Admin updating another user
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;
  if (!body.id) return errorJson('Missing user id', 400);

  const updates: Partial<{ role: Role; plan: UserPlan }> = {};
  if (body.role === 'admin' || body.role === 'user') updates.role = body.role;
  if (body.plan === 'free' || body.plan === 'pro' || body.plan === 'enterprise') updates.plan = body.plan;

  const env = ctx.locals.env;
  const operator = user.email || user.id;
  if (updates.plan) {
    // Admin entitlement edits are not purchases: no order or monthly grant.
    const { plan, role } = updates;
    let updated: User | undefined;
    if (env.DB) {
      const row = await env.DB.prepare(
        `UPDATE users SET plan = ?, geo_plan = ?, role = COALESCE(?, role), updated_at = CURRENT_TIMESTAMP
         WHERE id = ? RETURNING id, name, email, avatar, role, plan, geo_plan AS geoTier, username`
      ).bind(plan, plan, role ?? null, body.id).first<User>();
      updated = row ?? undefined;
    } else {
      updated = (await ServerStore.getUsers(env)).find(u => u.id === body.id);
      if (updated) Object.assign(updated, updates, { geoTier: plan });
    }
    if (!updated) return errorJson('User not found', 404);
    await ServerStore.logAudit(env, 'Update User', operator, 'info', `Updated user ${body.id}: ${JSON.stringify(updates)}`);
    return json({ ok: true, user: updated });
  }
  const updated = await ServerStore.updateUser(env, body.id, updates, operator);
  if (!updated) return errorJson('User not found', 404);
  return json({ ok: true, user: updated });
};
