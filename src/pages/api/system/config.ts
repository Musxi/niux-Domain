import type { APIRoute } from 'astro';
import { assertCsrf, errorJson, json, readJsonBody, requireAdmin } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

export const GET: APIRoute = async ({ locals }) => {
  const config = await ServerStore.getConfig(locals.env);
  return json(config);
};

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;

  try {
    const body = await readJsonBody(ctx.request);
    const saved = await ServerStore.saveConfig(ctx.locals.env, body, user.email || user.id);
    return json({ ok: true, config: saved });
  } catch (err: any) {
    return errorJson(err?.message || 'Failed to save system config.', 400);
  }
};
