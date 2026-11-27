import type { APIRoute } from 'astro';
import type { GeoAuditSnapshot, GeoDomainComparison } from '../../../types';
import { compareBaselineVsLatest, simulateRankingLift } from '../../../lib/geo/engine';
import {
  GEO_ACTION_META,
  GEO_CRAWLER_PRESETS,
  GEO_DIMENSION_REGISTRY,
  GEO_ENGINE_REGISTRY,
} from '../../../lib/geo/registry';
import { json } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

export interface GeoWatchlistRow {
  domain: string;
  isOwnedNiuxDomain: boolean;
  latestScore: number;
  baselineScore: number;
  scoreDelta: number;
  geoScore: number;
  seoScore: number;
  grade: string;
  readyEngines: number;
  totalEngines: number;
  hostedVersion: number;
  auditCount: number;
  lastAuditedAt: string;
}

export function buildGeoMonitoringSummary(
  audits: GeoAuditSnapshot[],
  hostedByDomain: Map<string, { version: number; isActive: boolean }>
): {
  watchlist: GeoWatchlistRow[];
  comparisons: Record<string, GeoDomainComparison>;
} {
  const grouped = new Map<string, GeoAuditSnapshot[]>();
  for (const a of audits) {
    const key = a.domain.toLowerCase();
    const list = grouped.get(key) || [];
    list.push(a);
    grouped.set(key, list);
  }

  const watchlist: GeoWatchlistRow[] = [];
  const comparisons: Record<string, GeoDomainComparison> = {};

  for (const [domain, list] of grouped.entries()) {
    const sorted = [...list].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    const baseline = sorted[0];
    const latest = sorted[sorted.length - 1];
    const comparison = compareBaselineVsLatest(baseline, latest);
    comparisons[domain] = comparison;
    const hosted = hostedByDomain.get(domain);

    watchlist.push({
      domain,
      isOwnedNiuxDomain: latest.isOwnedNiuxDomain,
      latestScore: latest.overallScore,
      baselineScore: baseline.overallScore,
      scoreDelta: comparison.scoreDelta,
      geoScore: latest.geoScore,
      seoScore: latest.seoScore,
      grade: latest.grade,
      readyEngines: comparison.latestReadyEngines,
      totalEngines: latest.engines.length,
      hostedVersion: hosted?.isActive ? hosted.version : 0,
      auditCount: sorted.length,
      lastAuditedAt: latest.createdAt,
    });
  }

  watchlist.sort((a, b) => new Date(b.lastAuditedAt).getTime() - new Date(a.lastAuditedAt).getTime());
  return { watchlist, comparisons };
}

export const GET: APIRoute = async ({ locals }) => {
  const env = locals.env;
  const user = locals.user;
  const config = await ServerStore.getConfig(env);

  const registries = {
    engines: GEO_ENGINE_REGISTRY,
    crawlers: GEO_CRAWLER_PRESETS,
    dimensions: GEO_DIMENSION_REGISTRY,
    actions: GEO_ACTION_META,
  };

  if (!user) {
    // Public preview payload for unauthenticated visitors using seeded showcase data
    const sampleAudits = await ServerStore.getGeoAudits(env, { ownerId: 'u_mock_123', limit: 20 });
    const sampleHosted = await ServerStore.getHostedGeoAssets(env, 'u_mock_123');
    const samplePush = await ServerStore.getGeoPushLogs(env, 'u_mock_123', 10);
    const hostedMap = new Map(sampleHosted.map((h) => [h.domain.toLowerCase(), { version: h.version, isActive: h.isActive }]));
    const { watchlist, comparisons } = buildGeoMonitoringSummary(sampleAudits, hostedMap);
    const latestAudit = sampleAudits[0] || null;

    return json({
      authenticated: false,
      geoConfig: config.geoConfig,
      registries,
      wallet: null,
      ownedDomains: [],
      audits: sampleAudits,
      hostedAssets: sampleHosted,
      pushLogs: samplePush,
      ledger: [],
      watchlist,
      comparisons,
      latestLiftSimulation: latestAudit ? simulateRankingLift(latestAudit) : null,
    });
  }

  const [wallet, domains, audits, hostedAssets, pushLogs, ledger] = await Promise.all([
    ServerStore.getUserGeoWallet(env, user),
    ServerStore.getDomains(env),
    ServerStore.getGeoAudits(env, { ownerId: user.id, limit: 60 }),
    ServerStore.getHostedGeoAssets(env, user.id),
    ServerStore.getGeoPushLogs(env, user.id, 40),
    ServerStore.getGeoCreditLedger(env, user.id, 40),
  ]);

  const ownedDomains = domains
    .filter((d) => d.ownerId === user.id && !d.allowRegistration)
    .map((d) => ({
      id: d.id,
      fullAddress: d.fullAddress,
      description: d.description,
      dnsStatus: d.dnsStatus,
    }));

  // If a newly logged-in user (e.g. admin) has zero audits yet, also include seeded demo domain in read-only fallback if empty
  const effectiveAudits = audits.length > 0 ? audits : await ServerStore.getGeoAudits(env, { limit: 10 });
  const hostedMap = new Map(
    hostedAssets.map((h) => [h.domain.toLowerCase(), { version: h.version, isActive: h.isActive }])
  );
  const { watchlist, comparisons } = buildGeoMonitoringSummary(effectiveAudits, hostedMap);
  const latestAudit = effectiveAudits[0] || null;

  return json({
    authenticated: true,
    geoConfig: config.geoConfig,
    registries,
    wallet,
    ownedDomains,
    audits: effectiveAudits,
    hostedAssets,
    pushLogs,
    ledger,
    watchlist,
    comparisons,
    latestLiftSimulation: latestAudit ? simulateRankingLift(latestAudit) : null,
  });
};
