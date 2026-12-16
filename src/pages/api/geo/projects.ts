import type { APIRoute } from 'astro';
import { validateAndNormalizeTargetUrl } from '../../../lib/geo/engine';
import { assertCsrf, errorJson, json, readJsonBody, requireAuth } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';
import { buildUnifiedGeoProjects } from './overview';
import type { DomainListing } from '../../../types';

async function loadUserUnifiedProjects(env: CloudflareEnv, userId: string, existingDomains?: DomainListing[]) {
  const [domains, externalProjects, audits, hostedAssets] = await Promise.all([
    existingDomains ?? ServerStore.getDomains(env, { ownerId: userId }),
    ServerStore.getGeoProjects(env, userId),
    ServerStore.getGeoAudits(env, { ownerId: userId, limit: 80 }),
    ServerStore.getHostedGeoAssets(env, userId),
  ]);
  const ownedDomains = domains
    .filter((d) => d.ownerId === userId && !d.allowRegistration)
    .map((d) => ({
      id: d.id,
      fullAddress: d.fullAddress,
      description: d.description,
    }));
  const hostedMap = new Map(
    hostedAssets.map((h) => [h.domain.toLowerCase(), { version: h.version, isActive: h.isActive }])
  );
  return {
    ownedDomains,
    projects: buildUnifiedGeoProjects(ownedDomains, externalProjects, audits, hostedMap),
  };
}

export const GET: APIRoute = async (ctx) => {
  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const { projects } = await loadUserUnifiedProjects(ctx.locals.env, user.id);
  return json({ ok: true, projects });
};

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const body = await readJsonBody<{ targetUrl?: string; label?: string }>(ctx.request);
  const validated = validateAndNormalizeTargetUrl(body.targetUrl || '');
  if (!validated.ok) {
    return errorJson(validated.error, 400);
  }

  const env = ctx.locals.env;
  const allDomains = await ServerStore.getDomains(env, { ownerId: user.id });
  const isOwnedInternal = allDomains.some(
    (d) => d.ownerId === user.id && !d.allowRegistration && d.fullAddress.toLowerCase() === validated.hostname
  );
  if (isOwnedInternal) {
    const { projects } = await loadUserUnifiedProjects(env, user.id, allDomains);
    return json({
      ok: true,
      alreadyInternal: true,
      domain: validated.hostname,
      message: '该域名已是您的站内解析项目，已为您直接切换。',
      projects,
    });
  }

  const project = await ServerStore.upsertGeoProject(env, user.id, {
    domain: validated.hostname,
    targetUrl: validated.normalizedUrl,
    label: body.label,
  });

  await ServerStore.logAudit(
    env,
    'Add GEO External Site Project',
    user.email || user.id,
    'success',
    `${project.domain}${project.label ? ` (${project.label})` : ''}`
  );

  const { projects } = await loadUserUnifiedProjects(env, user.id, allDomains);
  return json({ ok: true, project, domain: project.domain, projects });
};

export const DELETE: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const body = await readJsonBody<{ domain?: string; id?: string }>(ctx.request);
  const target = (body.domain || body.id || '').trim().toLowerCase();
  if (!target) {
    return errorJson('请指定要移除的外部网站项目。', 400);
  }

  const env = ctx.locals.env;
  const allDomains = await ServerStore.getDomains(env, { ownerId: user.id });
  const isOwnedInternal = allDomains.some(
    (d) => d.ownerId === user.id && !d.allowRegistration && d.fullAddress.toLowerCase() === target
  );
  if (isOwnedInternal) {
    return errorJson('站内解析域名由平台 DNS 服务自动同步，无法从项目列表中移除。', 400);
  }

  await ServerStore.deleteGeoProject(env, user.id, target);
  await ServerStore.logAudit(
    env,
    'Remove GEO External Site Project',
    user.email || user.id,
    'info',
    target
  );

  const { projects } = await loadUserUnifiedProjects(env, user.id, allDomains);
  return json({ ok: true, projects });
};
