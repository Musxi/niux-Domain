import type { APIRoute } from 'astro';
import type { GeoAuditSnapshot } from '../../../types';
import { buildGeoFacts, FACT_LIMITS, isFactDomain, type FactAsset, type FactCheck } from '../../../lib/geo/facts';
import { errorJson, json, requireAuth } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function readHistory(env: CloudflareEnv, ownerId: string, domain: string, now: number) {
  const db = env.DB;
  const since = new Date(now - FACT_LIMITS.days * 86400000).toISOString();
  // Only visibility checks are stored under a host with the www prefix removed.
  const citationDomain = domain.replace(/^www\./, '');
  if (!db) {
    const [audits, assets, checks] = await Promise.all([
      ServerStore.getGeoAudits(env, {
        ownerId, domain, createdAfter: since,
        strict: true, limit: FACT_LIMITS.audits,
      }),
      ServerStore.getHostedGeoAssets(env, ownerId),
      ServerStore.getGeoCitationChecks(env, {
        ownerId, domain: citationDomain, createdAfter: since,
        promptType: 'neutral_category', strict: true, limit: FACT_LIMITS.checks,
      }),
    ]);
    return { audits, asset: assets.find(a => a.domain === domain && a.isActive), checks };
  }

  // One D1 round trip. Never load the account-wide asset list or its publishing keys.
  const [auditRows, assetRows, checkRows] = await db.batch([
    db.prepare(`SELECT payload_json FROM geo_audits
      WHERE owner_id = ? AND domain = ? AND created_at >= ?
      ORDER BY created_at DESC LIMIT ?`).bind(ownerId, domain, since, FACT_LIMITS.audits),
    db.prepare(`SELECT owner_id AS ownerId, domain, updated_at AS updatedAt,
      schema_json_ld AS schemaJsonLd, substr(llms_txt, 1, 1500) AS llmsTxt
      FROM geo_hosted_assets WHERE owner_id = ? AND domain = ? AND is_active = 1
      AND updated_at >= ? LIMIT 1`).bind(ownerId, domain, since),
    db.prepare(`SELECT owner_id AS ownerId, domain, created_at AS createdAt, brand_name AS brandName,
      prompt_type AS promptType, query_text AS queryText, answer_excerpt AS answerExcerpt, cited_urls_json
      FROM geo_citation_checks WHERE owner_id = ? AND domain = ? AND prompt_type = 'neutral_category' AND created_at >= ?
      ORDER BY created_at DESC LIMIT ?`).bind(ownerId, citationDomain, since, FACT_LIMITS.checks),
  ]);
  if (!auditRows.success || !assetRows.success || !checkRows.success) throw new Error('GEO history unavailable');
  const audits = (auditRows.results as { payload_json: string }[])
    .map(row => parseJson<GeoAuditSnapshot | null>(row.payload_json, null))
    .filter((a): a is GeoAuditSnapshot => Boolean(a));
  const asset = assetRows.results[0] as Omit<FactAsset, 'isActive'> | undefined;
  type CheckRow = Omit<FactCheck, 'citedUrls'> & { cited_urls_json: string };
  const checks: FactCheck[] = (checkRows.results as CheckRow[]).map(({ cited_urls_json, ...row }) => ({
    ...row, citedUrls: parseJson(cited_urls_json, []),
  }));
  return { audits, asset: asset && { ...asset, isActive: true }, checks };
}

export const GET: APIRoute = async (ctx) => {
  const { user, response } = requireAuth(ctx);
  if (response) return response;
  if (!user?.id?.trim()) return errorJson('Unauthorized', 401);
  const domains = ctx.url.searchParams.getAll('domain');
  const domain = domains[0]?.trim().toLowerCase();
  if (domains.length !== 1 || !domain || !isFactDomain(domain)) return errorJson('请输入有效的项目域名。', 400);

  const ownerId = user.id;
  const now = Date.now();
  try {
    const history = await readHistory(ctx.locals.env, ownerId, domain, now);
    const report = await buildGeoFacts({ ownerId, domain, now, ...history });
    return json({ ok: true, ...report }, 200, { 'Cache-Control': 'private, no-store' });
  } catch {
    return errorJson('暂时无法读取品牌资料，请稍后重试。', 503);
  }
};
