import type { APIRoute } from 'astro';
import {
  compareBaselineVsLatest,
  simulateRankingLift,
  validateAndNormalizeTargetUrl,
} from '../../../lib/geo/engine';
import { executeSixStageProbe } from '../../../lib/geo/probe';
import { assertCsrf, errorJson, json, readJsonBody, requireAuth } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const body = await readJsonBody<{
    targetUrl?: string;
    mode?: 'liteAudit' | 'deepAudit' | 'monitorRefresh';
    demoSelfCheck?: boolean;
    adminDiagnostic?: boolean;
  }>(ctx.request);

  const mode =
    body.mode === 'deepAudit' || body.mode === 'monitorRefresh' ? body.mode : 'liteAudit';
  const isAdminDiagnostic = Boolean(body.adminDiagnostic) && user.role === 'admin';
  const env = ctx.locals.env;
  const config = await ServerStore.getConfig(env);

  if (!config.geoConfig.enabled && !isAdminDiagnostic) {
    return errorJson('GEO / SEO 服务当前已暂停维护。', 503);
  }

  let rawTarget = (body.targetUrl || '').trim();
  const isSelfCheck = Boolean(body.demoSelfCheck);
  let allowOrigin: string | undefined;

  if (isSelfCheck) {
    rawTarget = ctx.locals.origin || new URL(ctx.request.url).origin;
    allowOrigin = new URL(rawTarget).origin;
  }

  // Validate target URL & block SSRF BEFORE deducting any points
  const validated = validateAndNormalizeTargetUrl(rawTarget, { allowOrigin });
  if (!validated.ok) {
    return errorJson(validated.error, 400);
  }

  const domain = isSelfCheck ? 'niux.com' : validated.hostname;
  const allDomains = await ServerStore.getDomains(env);
  const ownedMatch = allDomains.find(
    (d) =>
      (d.ownerId === user.id || isAdminDiagnostic) &&
      d.fullAddress.toLowerCase() === domain.toLowerCase()
  );
  const isOwnedNiuxDomain = Boolean(ownedMatch);

  // Consume configured points server-side unless in Admin Diagnostic zero-cost mode
  const modeLabel =
    mode === 'deepAudit'
      ? '深度诊断'
      : mode === 'monitorRefresh'
        ? '监控复测验收'
        : '实时轻量评测';

  let creditsSpent = 0;
  let wallet = await ServerStore.getUserGeoWallet(env, user);
  let ledgerEntry = null;

  if (!isAdminDiagnostic) {
    const spend = await ServerStore.consumeGeoCredits(
      env,
      user,
      mode,
      domain,
      `${modeLabel} ${domain}`
    );
    if (!spend.ok) {
      return json(
        {
          error: spend.error,
          code: 'INSUFFICIENT_CREDITS',
          required: spend.required,
          available: spend.available,
        },
        402
      );
    }
    creditsSpent = spend.cost;
    wallet = spend.wallet;
    ledgerEntry = spend.ledgerEntry;
  }

  const hostedAsset =
    isOwnedNiuxDomain || isAdminDiagnostic
      ? await ServerStore.getHostedGeoAssetByDomain(env, domain)
      : null;

  const auditId = `geo_aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const snapshot = await executeSixStageProbe({
    auditId,
    ownerId: user.id,
    domain,
    targetUrl: validated.normalizedUrl,
    isOwnedNiuxDomain,
    mode,
    limits: config.geoConfig.probeLimits,
    hostedAsset,
    creditsSpent,
    allowOrigin,
  });

  await ServerStore.saveGeoAudit(env, snapshot);
  if (!isOwnedNiuxDomain && !isAdminDiagnostic) {
    await ServerStore.upsertGeoProject(env, user.id, {
      domain,
      targetUrl: validated.normalizedUrl,
    });
  }
  await ServerStore.logAudit(
    env,
    isAdminDiagnostic ? 'Admin GEO Diagnostic Probe' : 'GEO Audit',
    user.email || user.id,
    'success',
    `${isAdminDiagnostic ? '[Admin Free Diag] ' : ''}${mode} ${domain} -> score ${snapshot.overallScore} (GEO ${snapshot.geoScore} / SEO ${snapshot.seoScore})`
  );

  // Fetch domain history to compute baseline-vs-latest comparison
  const history = await ServerStore.getGeoAudits(env, {
    ownerId: isAdminDiagnostic ? undefined : user.id,
    domain,
    limit: 30,
  });
  const sorted = [...history].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
  const baselineAudit = sorted[0] || snapshot;
  const comparison = compareBaselineVsLatest(baselineAudit, snapshot);
  const liftSimulation = simulateRankingLift(snapshot);

  return json({
    ok: true,
    adminDiagnostic: isAdminDiagnostic,
    audit: snapshot,
    baselineAudit,
    comparison,
    liftSimulation,
    wallet,
    ledgerEntry,
  });
};
