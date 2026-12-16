import type { APIRoute } from 'astro';
import { validateAndNormalizeTargetUrl } from '../../../lib/geo/engine';
import { analyzeCitationGaps, GAP_QUESTION_LIMIT, GAP_WINDOW_DAYS } from '../../../lib/geo/gaps';
import { errorJson, json, requireAuth } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';
import { getGeoReferences, type GeoReferenceMatches } from '../../../lib/server/geoFeedReferences';

export const GET: APIRoute = async (ctx) => {
  const { user, response } = requireAuth(ctx);
  if (response) return response;
  if (!user?.id?.trim()) return errorJson('Unauthorized', 401);

  const params = ctx.url.searchParams.getAll('domain');
  const domain = params[0]?.trim().toLowerCase();
  if (params.length !== 1 || !domain || domain.length > 253 || !/\.[a-z]{2,}$/.test(domain)) {
    return errorJson('请输入一个有效的目标域名。', 400);
  }
  const target = validateAndNormalizeTargetUrl(domain);
  if (!target.ok || target.hostname !== domain) return errorJson('目标域名无效。', 400);

  const { env } = ctx.locals;
  const ownerId = user.id;
  const since = new Date(Date.now() - GAP_WINDOW_DAYS * 86400000).toISOString();
  try {
    const checks = await ServerStore.getGeoCitationChecks(env, {
      ownerId, domain: domain.replace(/^www\./, ''), promptType: 'neutral_category',
      createdAfter: since, strict: true, limit: GAP_QUESTION_LIMIT,
    });
    const audits = checks.length ? await ServerStore.getGeoAudits(env, {
      ownerId, domain, mode: 'deepAudit', createdAfter: since, strict: true, limit: 1,
    }) : [];
    const report = analyzeCitationGaps({ ownerId, domain, checks, audits });
    let references: GeoReferenceMatches | null = null;
    try {
      references = await getGeoReferences(env, report.questions);
    } catch (error) {
      console.warn('GEO topic references unavailable', error instanceof Error ? error.name : 'unknown');
    }
    return json({ ok: true, ...report, references }, 200, { 'Cache-Control': 'private, no-store' });
  } catch {
    return errorJson('无法读取近期 GEO 记录，请稍后重试。', 503);
  }
};
