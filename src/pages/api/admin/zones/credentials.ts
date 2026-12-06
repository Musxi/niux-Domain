import type { APIRoute } from 'astro';
import { hasEncryptionMasterKey } from '../../../../lib/server/crypto';
import { normalizeDnsProvider, verifyZoneViaProvider } from '../../../../lib/server/dns/provider';
import { assertCsrf, errorJson, json, readJsonBody, requireAdmin } from '../../../../lib/server/http';
import { isPreviewAuthAllowed } from '../../../../lib/server/security';
import { ServerStore } from '../../../../lib/server/store';

export const GET: APIRoute = async (ctx) => {
  const { response } = requireAdmin(ctx);
  if (response) return response;

  const domainId = ctx.url.searchParams.get('domainId')?.trim();
  if (!domainId) {
    return errorJson('Missing domainId query parameter.', 400);
  }

  const credential = await ServerStore.getZoneCredentialSummary(ctx.locals.env, domainId);
  return json({ ok: true, credential });
};

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;

  const action = ctx.url.searchParams.get('action');
  const body = await readJsonBody<{
    domainId?: string;
    provider?: string;
    upstreamZone?: string;
    cfZoneId?: string;
    keyId?: string;
    secret?: string;
  }>(ctx.request);

  if (action === 'test') {
    const domainId = body.domainId?.trim();
    const stored = domainId
      ? await ServerStore.getZoneCredentialSecret(ctx.locals.env, domainId)
      : null;

    const provider = normalizeDnsProvider(body.provider ?? stored?.provider);
    const upstreamZone =
      body.upstreamZone?.trim() || body.cfZoneId?.trim() || stored?.upstreamZone || '';
    const keyId = body.keyId?.trim() || stored?.keyId || '';
    const secret = body.secret?.trim() || stored?.secret || '';

    const result = await verifyZoneViaProvider(ctx.locals.env, {
      provider,
      upstreamZone,
      keyId,
      secret,
    });
    return json(result, result.ok ? 200 : 400);
  }

  const domainId = body.domainId?.trim();
  if (!domainId) {
    return errorJson('缺少后缀区域 ID（domainId）。', 400);
  }

  const hasNewPlaintext = Boolean(body.secret?.trim() || body.keyId?.trim());
  if (
    hasNewPlaintext &&
    !isPreviewAuthAllowed(ctx.locals.env) &&
    !hasEncryptionMasterKey(ctx.locals.env)
  ) {
    return errorJson(
      '服务端未配置 ENCRYPTION_MASTER_KEY，拒绝将明文 DNS 凭据写入数据库。请先在环境变量中配置 ENCRYPTION_MASTER_KEY。',
      400
    );
  }

  try {
    const credential = await ServerStore.saveZoneCredential(
      ctx.locals.env,
      {
        domainId,
        provider: normalizeDnsProvider(body.provider),
        upstreamZone: body.upstreamZone ?? body.cfZoneId,
        keyId: body.keyId,
        secret: body.secret,
      },
      user.email || user.id
    );
    return json({ ok: true, credential });
  } catch (err: any) {
    return errorJson(err?.message || '保存 DNS 服务商凭据失败', 400);
  }
};
