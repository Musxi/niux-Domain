import type { APIRoute } from 'astro';
import { testCloudflareZone } from '../../lib/server/cloudflare';
import { assertCsrf, errorJson, json, readJsonBody, requireAdmin } from '../../lib/server/http';
import { ServerStore } from '../../lib/server/store';

export const GET: APIRoute = async ({ locals }) => {
  const zones = await ServerStore.getZones(locals.env);
  return json({ zones });
};

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;

  const action = ctx.url.searchParams.get('action');
  const body = await readJsonBody<any>(ctx.request);

  if (action === 'test') {
    const result = await testCloudflareZone(ctx.locals.env, body.cfZoneId);
    return json(result, result.ok ? 200 : 400);
  }

  try {
    const saved = await ServerStore.upsertZone(ctx.locals.env, body, user.email || user.id);
    return json({ ok: true, zone: saved });
  } catch (err: any) {
    return errorJson(err?.message || '保存后缀区域失败', 400);
  }
};

export const DELETE: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;

  const id = ctx.url.searchParams.get('id');
  if (!id) return errorJson('Missing zone id', 400);
  await ServerStore.deleteZone(ctx.locals.env, id, user.email || user.id);
  return json({ ok: true });
};
