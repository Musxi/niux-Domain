import type { APIRoute } from 'astro';
import { assertCsrf, errorJson, json, readJsonBody, requireAuth } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

export const GET: APIRoute = async (ctx) => {
  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const config = await ServerStore.getConfig(ctx.locals.env);
  const plan = config.plans[user.plan || 'free'];
  if (user.role !== 'admin' && !plan?.apiEnabled) {
    return errorJson('当前套餐未开放开发者 DNS API，请升级套餐或联系管理员开启。', 403);
  }

  const keys = await ServerStore.getUserApiKeys(ctx.locals.env, user.id);
  return json({ ok: true, keys, maxKeys: 5 });
};

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const config = await ServerStore.getConfig(ctx.locals.env);
  const plan = config.plans[user.plan || 'free'];
  if (user.role !== 'admin' && !plan?.apiEnabled) {
    return errorJson('当前套餐未开放开发者 DNS API，请升级套餐后使用。', 403);
  }

  try {
    const body = await readJsonBody<{ name?: string }>(ctx.request);
    const created = await ServerStore.createUserApiKey(ctx.locals.env, user, body.name || '');
    return json(
      {
        ok: true,
        key: created.record,
        secret: created.secret,
      },
      201
    );
  } catch (err: any) {
    return errorJson(err?.message || '创建 API 密钥失败', 400);
  }
};

export const DELETE: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const config = await ServerStore.getConfig(ctx.locals.env);
  const plan = config.plans[user.plan || 'free'];
  if (user.role !== 'admin' && !plan?.apiEnabled) {
    return errorJson('当前套餐未开放开发者 DNS API。', 403);
  }

  const id = ctx.url.searchParams.get('id')?.trim();
  if (!id) {
    return errorJson('Missing API key id.', 400);
  }

  const revoked = await ServerStore.revokeUserApiKey(ctx.locals.env, user.id, id);
  if (!revoked) {
    return errorJson('未找到对应的 API 密钥或已被吊销。', 404);
  }
  return json({ ok: true });
};
