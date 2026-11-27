import type { APIRoute } from 'astro';
import { assertCsrf, errorJson, json, readJsonBody, requireAuth } from '../../lib/server/http';
import { ServerStore } from '../../lib/server/store';

export const GET: APIRoute = async (ctx) => {
  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const orders = await ServerStore.getOrders(
    ctx.locals.env,
    user.role === 'admin' ? undefined : user.id
  );
  return json({ orders });
};

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const body = await readJsonBody<{
    domainName: string;
    amount: number;
    paymentMethod?: string;
    orderType?: 'domain_purchase' | 'plan_upgrade' | 'brokerage_deal';
  }>(ctx.request);

  if (!body.domainName) return errorJson('Missing domainName or item label', 400);

  const order = await ServerStore.createOrder(ctx.locals.env, {
    domainName: body.domainName,
    buyerId: user.id,
    buyerName: user.name,
    buyerEmail: user.email,
    amount: Number(body.amount || 0),
    currency: 'USD',
    paymentMethod: body.paymentMethod || 'simulated_card',
    orderType: body.orderType || 'domain_purchase',
  });
  return json({ ok: true, order }, 201);
};
