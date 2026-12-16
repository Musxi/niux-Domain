import type { APIRoute } from 'astro';
import {
  comparableAuditHistory,
  compareBaselineVsLatest,
  simulateRankingLift,
  validateAndNormalizeTargetUrl,
} from '../../../lib/geo/engine';
import { executeSixStageProbe } from '../../../lib/geo/probe';
import { assertCsrf, errorJson, json, readJsonBody, requireAuth } from '../../../lib/server/http';
import { isPreviewAuthAllowed } from '../../../lib/server/security';
import { ServerStore } from '../../../lib/server/store';
import { compensateGeoFailure, persistGeoResults, unconfirmedGeoResult } from './visibility-check';

function isLocalLoopbackOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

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

  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      (body.targetUrl !== undefined && typeof body.targetUrl !== 'string') ||
      (body.mode !== undefined && !['liteAudit', 'deepAudit', 'monitorRefresh'].includes(body.mode)) ||
      (body.demoSelfCheck !== undefined && typeof body.demoSelfCheck !== 'boolean') ||
      (body.adminDiagnostic !== undefined && typeof body.adminDiagnostic !== 'boolean')) {
    return errorJson('请检查诊断地址、评测模式和自检参数。', 400);
  }
  if (body.adminDiagnostic && user.role !== 'admin') {
    return errorJson('管理员诊断仅限管理员使用。', 403);
  }
  const mode = body.mode ?? 'liteAudit';
  const isAdminDiagnostic = body.adminDiagnostic === true;
  const env = ctx.locals.env;

  let rawTarget = (body.targetUrl || '').trim();
  const isSelfCheck = Boolean(body.demoSelfCheck);
  let allowOrigin: string | undefined;

  if (isSelfCheck) {
    // NEVER use client-controlled X-Forwarded-Host origin as SSRF allowOrigin whitelist
    const reqUrlOrigin = new URL(ctx.request.url).origin;
    if (isPreviewAuthAllowed(env) && isLocalLoopbackOrigin(reqUrlOrigin)) {
      rawTarget = reqUrlOrigin;
      allowOrigin = reqUrlOrigin;
    } else {
      rawTarget = ctx.locals.origin || reqUrlOrigin;
      allowOrigin = undefined;
    }
  }

  // Validate target URL & block SSRF BEFORE deducting any points
  const validated = validateAndNormalizeTargetUrl(rawTarget, { allowOrigin });
  if (!validated.ok) {
    return errorJson(validated.error, 400);
  }

  const domain = isSelfCheck ? 'niux.com' : validated.hostname;
  let config, wallet, hostedAsset, isOwnedNiuxDomain;
  try {
    config = await ServerStore.getConfig(env);
    if (!config.geoConfig.enabled && !isAdminDiagnostic) {
      return errorJson('GEO / SEO 服务当前已暂停维护。', 503);
    }
    const allDomains = await ServerStore.getDomains(env, isAdminDiagnostic ? undefined : { ownerId: user.id });
    isOwnedNiuxDomain = allDomains.some(
      (d) => (d.ownerId === user.id || isAdminDiagnostic) && d.fullAddress.toLowerCase() === domain
    );
    wallet = await ServerStore.getUserGeoWallet(env, user);
    hostedAsset = isOwnedNiuxDomain || isAdminDiagnostic
      ? await ServerStore.getHostedGeoAssetByDomain(env, domain)
      : null;
  } catch (err) {
    console.error('GEO audit preflight failed', err);
    return errorJson('暂时无法读取诊断所需数据，本次未扣积分。', 503);
  }

  // Consume configured points server-side unless in Admin Diagnostic zero-cost mode
  const modeLabel =
    mode === 'deepAudit'
      ? '深度诊断'
      : mode === 'monitorRefresh'
        ? '监控复测验收'
        : '实时轻量评测';

  if (!isAdminDiagnostic && user.role !== 'admin') {
    const tierCfg = config.geoConfig.tiers[wallet.tier] || config.geoConfig.tiers.free;
    const hasPermanentPack = wallet.permanentPoints > 0;
    if (mode === 'deepAudit' && !tierCfg.allowDeepAudit && !hasPermanentPack) {
      return json(
        {
          error: '深度多页诊断需 Pro 及以上方案或任意永久积分加油包解锁。',
          code: 'TIER_LIMIT_REACHED',
        },
        403
      );
    }
    if (mode === 'monitorRefresh' && !tierCfg.allowMonitoring && !hasPermanentPack) {
      return json(
        {
          error: '监控复测验收需 Pro 及以上方案或任意永久积分加油包解锁。',
          code: 'TIER_LIMIT_REACHED',
        },
        403
      );
    }
  }

  const auditId = `geo_aud_${crypto.randomUUID()}`;
  const spend = isAdminDiagnostic ? null : await ServerStore.consumeGeoCredits(
    env, user, mode, domain, `${modeLabel} ${domain}`
  );
  if (spend && !spend.ok) {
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

  let snapshot;
  try {
    snapshot = await executeSixStageProbe({
      auditId,
      ownerId: user.id,
      domain,
      targetUrl: validated.normalizedUrl,
      isOwnedNiuxDomain,
      mode,
      limits: config.geoConfig.probeLimits,
      hostedAsset,
      creditsSpent: spend?.cost ?? 0,
      allowOrigin,
      env,
    });
  } catch (err) {
    console.error('GEO audit probe failed', auditId, err);
    return json(await compensateGeoFailure(env, user, spend, domain, 'GEO_AUDIT_PROBE_FAILED', '诊断未完成。'), 500);
  }
  const saved = await persistGeoResults(env, 'geo_audits', [snapshot], () => ServerStore.saveGeoAudit(env, snapshot));
  if (saved === 'unknown') return unconfirmedGeoResult(spend, auditId);
  if (saved === 'failed') {
    return json(await compensateGeoFailure(env, user, spend, domain, 'GEO_AUDIT_SAVE_FAILED', '诊断报告保存失败。'), 500);
  }

  // The report is durable. Auxiliary failures must not discard or refund it.
  if (!isOwnedNiuxDomain && !isAdminDiagnostic) {
    await ServerStore.upsertGeoProject(env, user.id, {
      domain,
      targetUrl: validated.normalizedUrl,
    }).catch((err) => console.warn('GEO audit project sync failed', auditId, err));
  }
  await ServerStore.logAudit(
    env,
    isAdminDiagnostic ? 'Admin GEO Diagnostic Probe' : 'GEO Audit',
    user.email || user.id,
    'success',
    `${isAdminDiagnostic ? '[Admin Free Diag] ' : ''}${mode} ${domain} -> score ${snapshot.overallScore} (GEO ${snapshot.geoScore} / SEO ${snapshot.seoScore})`
  ).catch((err) => console.warn('GEO audit log failed', auditId, err));

  // Fetch domain history to compute baseline-vs-latest comparison
  const history = await ServerStore.getGeoAudits(env, {
    ownerId: isAdminDiagnostic ? undefined : user.id,
    domain,
    limit: 30,
    strict: true,
  }).catch((err) => {
    console.warn('GEO audit history unavailable', auditId, err);
    return [snapshot];
  });
  const sorted = [...history].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
  const baselineAudit = comparableAuditHistory(sorted, snapshot)[0] || snapshot;
  const comparison = compareBaselineVsLatest(baselineAudit, snapshot);
  const liftSimulation = simulateRankingLift(snapshot);

  return json({
    ok: true,
    adminDiagnostic: isAdminDiagnostic,
    audit: snapshot,
    baselineAudit,
    comparison,
    liftSimulation,
    wallet: spend?.wallet ?? wallet,
    ledgerEntry: spend?.ledgerEntry ?? null,
  });
};
