import type { APIRoute } from 'astro';
import { normalizeDnsProvider, verifyZoneViaProvider } from '../../lib/server/dns/provider';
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
    const domainId = typeof body.domainId === 'string' && body.domainId.trim() ? body.domainId.trim() : undefined;
    const stored = domainId ? await ServerStore.getZoneCredentialSecret(ctx.locals.env, domainId) : null;
    const provider = normalizeDnsProvider(body.provider ?? body.dnsProvider ?? stored?.provider);
    const upstreamZone =
      typeof body.upstreamZone === 'string' && body.upstreamZone.trim()
        ? body.upstreamZone.trim()
        : typeof body.cfZoneId === 'string' && body.cfZoneId.trim()
        ? body.cfZoneId.trim()
        : stored?.upstreamZone;
    const keyId =
      typeof body.keyId === 'string' && body.keyId.trim() ? body.keyId.trim() : stored?.keyId;
    const secret =
      typeof body.secret === 'string' && body.secret.trim() ? body.secret.trim() : stored?.secret;

    const result = await verifyZoneViaProvider(ctx.locals.env, {
      provider,
      upstreamZone,
      keyId,
      secret,
    });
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
