import type { APIRoute } from 'astro';
import type { GeoAuditSnapshot, GeoDomainComparison, GeoProject, UnifiedGeoProject } from '../../../types';
import { comparableAuditHistory, compareBaselineVsLatest, simulateRankingLift } from '../../../lib/geo/engine';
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
    const latest = sorted[sorted.length - 1];
    const baseline = comparableAuditHistory(sorted, latest)[0];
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

/**
 * Merges always-present internal DNS domains with user-added external website projects
 * (plus any previously audited external sites) into a single clean project roster.
 */
export function buildUnifiedGeoProjects(
  ownedDomains: Array<{ id?: string; fullAddress: string; description?: string }>,
  externalProjects: GeoProject[],
  audits: GeoAuditSnapshot[],
  hostedByDomain: Map<string, { version: number; isActive: boolean }>
): UnifiedGeoProject[] {
  const auditsByDomain = new Map<string, GeoAuditSnapshot[]>();
  for (const a of audits) {
    const key = (a.domain || '').trim().toLowerCase();
    if (!key) continue;
    const list = auditsByDomain.get(key) || [];
    list.push(a);
    auditsByDomain.set(key, list);
  }

  const projectMap = new Map<string, UnifiedGeoProject>();

  const makeEntry = (
    domainRaw: string,
    source: 'internal' | 'external',
    meta: { targetUrl?: string; label?: string; projectId?: string; createdAt?: string }
  ): UnifiedGeoProject => {
    const domain = domainRaw.trim().toLowerCase();
    const list = [...(auditsByDomain.get(domain) || [])].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    const latest = list[list.length - 1] || null;
    const baseline = latest ? comparableAuditHistory(list, latest)[0] : null;
    const hosted = hostedByDomain.get(domain);
    return {
      domain,
      targetUrl: meta.targetUrl || latest?.targetUrl || `https://${domain}`,
      label: meta.label || '',
      source,
      projectId: meta.projectId,
      isOwnedNiuxDomain: source === 'internal',
      auditCount: list.length,
      latestScore: latest ? latest.overallScore : null,
      baselineScore: baseline && baseline !== latest ? baseline.overallScore : null,
      scoreDelta: baseline && latest ? latest.overallScore - baseline.overallScore : 0,
      geoScore: latest ? latest.geoScore : null,
      seoScore: latest ? latest.seoScore : null,
      grade: latest ? latest.grade : null,
      readyEngines: latest ? latest.engines.filter((e) => e.status === 'ready').length : 0,
      totalEngines: latest ? latest.engines.length : GEO_ENGINE_REGISTRY.length,
      hostedVersion: hosted?.isActive ? hosted.version : 0,
      lastAuditedAt: latest ? latest.createdAt : null,
      createdAt: meta.createdAt,
    };
  };

  // 1. Internal DNS domains are ALWAYS present
  for (const d of ownedDomains) {
    const key = (d.fullAddress || '').trim().toLowerCase();
    if (!key) continue;
    projectMap.set(
      key,
      makeEntry(key, 'internal', {
        targetUrl: `https://${key}`,
        label: d.description || '',
      })
    );
  }

  // 2. Explicitly added external website projects
  for (const p of externalProjects) {
    const key = (p.domain || '').trim().toLowerCase();
    if (!key || projectMap.has(key)) continue;
    projectMap.set(
      key,
      makeEntry(key, 'external', {
        targetUrl: p.targetUrl,
        label: p.label,
        projectId: p.id,
        createdAt: p.createdAt,
      })
    );
  }

  // 3. Previously audited external sites (so historical reports never disappear)
  for (const [key, list] of auditsByDomain.entries()) {
    if (projectMap.has(key)) continue;
    const latest = list[0];
    projectMap.set(
      key,
      makeEntry(key, 'external', {
        targetUrl: latest?.targetUrl || `https://${key}`,
        label: '',
      })
    );
  }

  // Sort: internal DNS sites first (by most recently audited), then external sites (by most recently audited / added)
  return Array.from(projectMap.values()).sort((a, b) => {
    if (a.source !== b.source) return a.source === 'internal' ? -1 : 1;
    const tsA = a.lastAuditedAt ? new Date(a.lastAuditedAt).getTime() : a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tsB = b.lastAuditedAt ? new Date(b.lastAuditedAt).getTime() : b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (tsA !== tsB) return tsB - tsA;
    return a.domain.localeCompare(b.domain);
  });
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
    const hostedMap = new Map(
      sampleHosted.map((h) => [h.domain.toLowerCase(), { version: h.version, isActive: h.isActive }])
    );
    const { watchlist, comparisons } = buildGeoMonitoringSummary(sampleAudits, hostedMap);
    const projects = buildUnifiedGeoProjects([], [], sampleAudits, hostedMap);
    const latestAudit = sampleAudits[0] || null;

    return json({
      authenticated: false,
      geoConfig: config.geoConfig,
      registries,
      wallet: null,
      ownedDomains: [],
      projects,
      audits: sampleAudits,
      hostedAssets: sampleHosted,
      pushLogs: samplePush,
      ledger: [],
      watchlist,
      comparisons,
      latestLiftSimulation: latestAudit ? simulateRankingLift(latestAudit) : null,
    });
  }

  const [wallet, domains, externalProjects, audits, hostedAssets, pushLogs, ledger] = await Promise.all([
    ServerStore.getUserGeoWallet(env, user),
    ServerStore.getDomains(env, { ownerId: user.id }),
    ServerStore.getGeoProjects(env, user.id),
    ServerStore.getGeoAudits(env, { ownerId: user.id, limit: 80 }),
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

  // Strict per-user isolation: never inject another user's sample audits when authenticated user has 0 audits
  const hostedMap = new Map(
    hostedAssets.map((h) => [h.domain.toLowerCase(), { version: h.version, isActive: h.isActive }])
  );
  const { watchlist, comparisons } = buildGeoMonitoringSummary(audits, hostedMap);
  const projects = buildUnifiedGeoProjects(ownedDomains, externalProjects, audits, hostedMap);
  const latestAudit = audits[0] || null;

  return json({
    authenticated: true,
    geoConfig: config.geoConfig,
    registries,
    wallet,
    ownedDomains,
    projects,
    audits,
    hostedAssets,
    pushLogs,
    ledger,
    watchlist,
    comparisons,
    latestLiftSimulation: latestAudit ? simulateRankingLift(latestAudit) : null,
  });
};
