import type { APIRoute } from 'astro';
import type { Role, UserPlan } from '../../types';
import { assertCsrf, errorJson, json, readJsonBody, requireAdmin, requireAuth } from '../../lib/server/http';
import { createSessionCookieHeader } from '../../lib/server/security';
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

  // Allow logged-in user to upgrade their own plan to Pro (simulated checkout)
  if (body.selfUpgradePro) {
    const { user, response } = requireAuth(ctx);
    if (response || !user) return response!;
    const config = await ServerStore.getConfig(ctx.locals.env);
    const updated =
      (await ServerStore.updateUser(ctx.locals.env, user.id, { plan: 'pro' }, user.email || user.id)) || {
        ...user,
        plan: 'pro' as UserPlan,
      };
    await ServerStore.createOrder(ctx.locals.env, {
      domainName: 'Pro Developer Plan',
      buyerId: user.id,
      buyerName: user.name,
      buyerEmail: user.email,
      amount: config.plans.pro.price,
      currency: config.plans.pro.currency || 'USD',
      paymentMethod: 'simulated_card',
      orderType: 'plan_upgrade',
    });
    const cookie = await createSessionCookieHeader(updated, ctx.locals.env, ctx.request);
    return json({ ok: true, user: updated }, 200, { 'Set-Cookie': cookie });
  }

  // Otherwise Admin updating another user
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;
  if (!body.id) return errorJson('Missing user id', 400);

  const updates: Partial<{ role: Role; plan: UserPlan }> = {};
  if (body.role === 'admin' || body.role === 'user') updates.role = body.role;
  if (body.plan === 'free' || body.plan === 'pro' || body.plan === 'enterprise') updates.plan = body.plan;

  const updated = await ServerStore.updateUser(ctx.locals.env, body.id, updates, user.email || user.id);
  if (!updated) return errorJson('User not found', 404);
  return json({ ok: true, user: updated });
};
