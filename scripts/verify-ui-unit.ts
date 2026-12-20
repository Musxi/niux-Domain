import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { strFromU8, unzipSync } from 'fflate';
import { exportGeoZip } from '../src/lib/geo/export.ts';
import { planDeepPages } from '../src/lib/geo/pathCoverage.ts';
import {
  FormDirtyTracker,
  ModalStateMachine,
  ToastQueueManager,
  cloneSnapshot,
  snapshotsEqual,
} from '../src/scripts/uiControllers.ts';
import {
  buildNetworkTelemetrySnapshot,
  computeCurveGeometry,
  formatCompactCount,
} from '../src/lib/telemetry.ts';
import {
  comparableAuditHistory,
  compareBaselineVsLatest,
  computeDimensionSparklines,
  computeMultiSeriesTrend,
  computeRadarPolygon,
  evaluateCrawlerAccess,
  evaluateGeoSeoAudit,
  forecastAssets,
  parseRobotsTxt,
  simulateRankingLift,
  validateAndNormalizeTargetUrl,
  type EvaluateGeoSeoInput,
} from '../src/lib/geo/engine.ts';
import {
  generateGeoAssetBundle, generateIndexNowKey, hostingLimitAfterGeneration, isAssetSelection,
  mergeSelectedAssets, selectAssetLinks,
} from '../src/lib/geo/assets.ts';
import { parseHtmlForGeo, parseLlmsTxtSpec, parseSitemapUrls } from '../src/lib/geo/htmlParser.ts';
import { buildFallbackBlindQueries, executeSixStageProbe } from '../src/lib/geo/probe.ts';
import { buildGeoFacts } from '../src/lib/geo/facts.ts';
import { analyzeCitationGaps } from '../src/lib/geo/gaps.ts';
import {
  classifyOwnedSource,
  hasDirectOwnedSource,
  isDirectOwnedCitation,
  summarizeBlindChecks,
} from '../src/lib/geo/visibility.ts';
import { apiFetch } from '../src/scripts/ui.ts';
import {
  DEFAULT_GEO_CONFIG,
  GEO_CRAWLER_PRESETS,
  GEO_DIMENSION_REGISTRY,
  GEO_ENGINE_REGISTRY,
} from '../src/lib/geo/registry.ts';
import {
  DEFAULT_NIUX_THEME_SPEC,
  buildThemeCss,
  deriveThemeRadii,
  normalizeThemeSpecTokens,
  resolveTheme,
  resolveThemeCssVariables,
  validateThemeSpecForWrite,
} from '../src/lib/theme-spec.ts';
import { rewriteUpstreamSetCookie } from '../src/lib/server/bandProxy.ts';
import { buildOssOverview, deriveOssTypes, projectUpdate, projectUpdateSummary, typeLabel } from '../src/lib/ossOverview.ts';
import { buildTerminalClientData, serializeTerminalClientData } from '../src/lib/terminalClientData.ts';
import {
  defaultNewsFilterState, filterNewsItems, initialNewsTab, newsFilterActive, newsFilterOptions, sanitizeNewsFilterState,
} from '../src/lib/ossNewsFilter.ts';
import { getOssHomeData } from '../src/lib/server/ossStore.ts';
import { resolveProjectArt, resolveProjectGallery } from '../src/lib/ossArt.ts';
import { buildOssInsights, buildOssToday, formatRate, newsIsoDate, shanghaiDate, type OssStarWeek } from '../src/lib/ossInsights.ts';

let passed = 0;
const tests: Array<{ name: string; fn: () => Promise<void> | void }> = [];
const test = (name: string, fn: () => Promise<void> | void) => tests.push({ name, fn });

test('GEO visibility counts direct owned search URLs separately from title-inferred matches', () => {
  const direct = {
    domain: 'acme.example',
    promptType: 'neutral_category' as const,
    mentioned: true,
    domainCited: true,
    citedUrls: [{ source: 'grounding' as const, url: 'https://www.acme.example/docs', isOwnedDomain: true }],
  };
  const inferred = {
    domain: 'acme.example',
    promptType: 'neutral_category' as const,
    mentioned: false,
    domainCited: true,
    citedUrls: [{ source: 'grounding_title' as const, url: 'https://vertexaisearch.cloud.google.com/redirect',
      host: 'acme.example', isOwnedDomain: true }],
  };
  const unresolved = {
    domain: 'acme.example',
    promptType: 'neutral_category' as const,
    mentioned: false,
    domainCited: true,
    citedUrls: [{ source: 'grounding' as const, url: 'https://vertexaisearch.cloud.google.com/redirect',
      host: 'acme.example', isOwnedDomain: true }],
  };
  const incorrectOwnedFlag = {
    ...direct,
    citedUrls: [{ source: 'grounding' as const, url: 'https://evil.example/docs', isOwnedDomain: true }],
  };
  const external = {
    domain: 'acme.example',
    promptType: 'neutral_category' as const,
    mentioned: false,
    domainCited: false,
    citedUrls: [{ source: 'grounding' as const, url: 'https://docs.example.org/', isOwnedDomain: false }],
  };
  const control = { ...direct, promptType: 'branded_control' as const };

  assert.equal(classifyOwnedSource(direct), 'direct');
  assert.equal(hasDirectOwnedSource(direct), true);
  assert.equal(isDirectOwnedCitation(direct.citedUrls[0], direct.domain), true);
  assert.equal(classifyOwnedSource(incorrectOwnedFlag), 'none');
  assert.equal(hasDirectOwnedSource(incorrectOwnedFlag), false);
  assert.equal(isDirectOwnedCitation(inferred.citedUrls[0], inferred.domain), false);
  assert.equal(classifyOwnedSource(inferred), 'inferred');
  assert.equal(hasDirectOwnedSource(inferred), false);
  assert.equal(classifyOwnedSource(unresolved), 'none');
  assert.deepEqual(summarizeBlindChecks([direct, inferred, unresolved, external, control]), {
    neutral: 4, controls: 1, mentioned: 1, sourced: 2, owned: 1, inferred: 1,
  });
});

test('GEO facts and citation gaps keep owner/domain boundaries and label weak evidence honestly', async () => {
  const now = Date.parse('2026-12-13T12:00:00.000Z');
  const audit = (ownerId: string, domain: string, createdAt: string, title: string, url = `https://${domain}/`) => ({
    id: `${ownerId}-${createdAt}`,
    ownerId,
    domain,
    targetUrl: `https://${domain}/`,
    isOwnedNiuxDomain: false,
    mode: 'deepAudit' as const,
    overallScore: 50, geoScore: 50, seoScore: 50, grade: 'C' as const,
    dimensionScores: {} as any, engines: [], issues: [], stages: [],
    signals: {
      title, description: 'First party page description.', canonical: '', fetchedUrl: `https://${domain}/`, lang: 'en', h1Count: 1,
      h2Count: 0, wordCount: 100, schemaTypes: [], hasRobotsTxt: true, hasLlmsTxt: false,
      hasSitemapXml: true, hasHostedAssets: false, hostedVersion: 0, ttfbMs: 20, httpStatus: 200,
    },
    creditsSpent: 0, createdAt,
    deepReport: { pagesChecked: [{ url, finalUrl: url, path: new URL(url).pathname, httpStatus: 200,
      latencyMs: 20, title, description: 'First party page description.', duplicateTitle: false,
      duplicateDescription: false, isJsShell: false, wordCount: 100, schemaTypes: [] }] },
  });
  const check = (overrides: Record<string, unknown> = {}) => ({
    id: 'c1', ownerId: 'u1', domain: 'acme.example', brandName: 'Acme', queryText: 'best DNS platform',
    promptType: 'neutral_category' as const, modelUsed: 'test', mentioned: false, mentionRank: null,
    domainCited: false, citedUrls: [], competitorDomains: [], answerExcerpt: '', creditsSpent: 0,
    latencyMs: 0, createdAt: new Date(now - 1000).toISOString(), ...overrides,
  });
  const otherOwner = audit('u2', 'acme.example', new Date(now - 1000).toISOString(), 'Private Brand');
  const oldAudit = audit('u1', 'acme.example', new Date(now - 31 * 86400000).toISOString(), 'Old Brand');
  const currentAudit = audit('u1', 'acme.example', new Date(now - 2000).toISOString(), 'Acme Cloud DNS');
  const facts = await buildGeoFacts({
    ownerId: 'u1', domain: 'acme.example', now,
    audits: [otherOwner as any, oldAudit as any, currentAudit as any],
    checks: [
      check({ citedUrls: [
        { source: 'inline', url: 'https://acme.example/docs', title: 'Inline Link' },
        { source: 'grounding', url: 'https://acme.example/docs', title: 'Acme Docs' },
      ] }),
      check({ ownerId: 'u2', citedUrls: [{ source: 'grounding', url: 'https://acme.example/secret', title: 'Secret' }] }),
    ] as any,
  });
  assert.ok(facts.facts.some((fact) => fact.value === 'Acme Cloud DNS'));
  assert.ok(!facts.facts.some((fact) => /Private|Old|Secret/.test(fact.value)));
  assert.ok(facts.facts.some((fact) => fact.value === 'Acme Docs' && fact.trust === 'unverified'));
  assert.ok(facts.review.blindQuestions >= 1);

  const base = check({ citedUrls: [
    { source: 'inline', url: 'https://acme.example/inline', title: 'Acme home' },
    { source: 'grounding', url: 'https://vertexaisearch.cloud.google.com/redirect', title: 'Unresolved search redirect' },
  ] });
  const gaps = analyzeCitationGaps({
    ownerId: 'u1', domain: 'acme.example',
    checks: [base as any, check({ ownerId: 'u2', citedUrls: [{ source: 'grounding', url: 'https://competitor.example/' }] }) as any],
    audits: [audit('u1', 'acme.example', new Date(now - 2000).toISOString(), 'Acme DNS docs', 'https://acme.example/docs') as any],
    now,
  });
  assert.equal(gaps.summary.questions, 1, 'Other owners must not enter the report');
  assert.equal(gaps.questions[0].official, 'unknown', 'Inline links and unresolved redirects cannot prove no official source');
  assert.equal(gaps.questions[0].coverage, 'matched', 'Lexical coverage is only a review lead');
  assert.equal(gaps.summary.sourceEvaluable, 0);

  const inferred = analyzeCitationGaps({
    ownerId: 'u1', domain: 'acme.example',
    checks: [check({ citedUrls: [{ source: 'grounding_title', url: 'https://vertexaisearch.cloud.google.com/redirect',
      host: 'acme.example', title: 'Acme official result' }] }) as any],
    audits: [],
    now,
  });
  assert.equal(inferred.questions[0].official, 'inferred');
  assert.equal(inferred.summary.noOwnedSource, 0);
  assert.equal(inferred.summary.sourceEvaluable, 0, 'Title inference does not enter the direct-source denominator');
  assert.equal(inferred.sharedSources.length, 0, 'Title-inferred sources do not count as direct recurring sources');

  const expired = analyzeCitationGaps({
    ownerId: 'u1', domain: 'acme.example',
    checks: [check({ createdAt: new Date(now - 31 * 86400000).toISOString() }) as any],
    audits: [],
    now,
  });
  assert.equal(expired.questions.length, 0, 'Records outside the 30-day window must not affect current analysis');
});

// 1. ToastQueueManager maxVisible eviction & ARIA live classification
test('ToastQueueManager enforces max-4 visible cap and assigns polite/assertive aria-live', () => {
  const events: number[] = [];
  const queue = new ToastQueueManager({
    maxVisible: 4,
    defaultDurationMs: 0, // manual control for deterministic test
    onChange: (items) => events.push(items.length),
  });

  const t1 = queue.push('First info', 'info', 0);
  const t2 = queue.push('Saved config', 'success', 0);
  const t3 = queue.push('Rate warning', 'warning', 0);
  const t4 = queue.push('Sync failed', 'error', 0);
  assert.equal(queue.getItems().length, 4);
  assert.equal(t1.ariaLive, 'polite');
  assert.equal(t2.ariaLive, 'polite');
  assert.equal(t3.ariaLive, 'polite');
  assert.equal(t4.ariaLive, 'assertive');

  // Pushing 5th item must evict oldest (t1)
  const t5 = queue.push('Fifth toast', 'info', 0);
  const items = queue.getItems();
  assert.equal(items.length, 4);
  assert.equal(items.some((i) => i.id === t1.id), false);
  assert.equal(items[items.length - 1].id, t5.id);

  // Manual dismiss
  assert.equal(queue.dismiss(t2.id), true);
  assert.equal(queue.dismiss('non_existent'), false);
  assert.equal(queue.getItems().length, 3);
  assert.ok(events.length >= 6);
  queue.clearAll();
  assert.equal(queue.getItems().length, 0);
});

// 2. ToastQueueManager hover pause / resume & auto-dismiss
test('ToastQueueManager supports hover pause/resume and auto-dismiss timer', async () => {
  const queue = new ToastQueueManager({ maxVisible: 4 });
  const item = queue.push('Auto closing', 'info', 120);
  assert.equal(queue.getItems().length, 1);

  await new Promise((r) => setTimeout(r, 40));
  queue.pause(item.id);
  const pausedState = queue.getItems()[0];
  assert.equal(pausedState?.paused, true);

  // Should remain visible while paused beyond original 120ms duration
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(queue.getItems().length, 1);

  // Resume should schedule remaining timer (min 400ms safety floor) and eventually auto-dismiss
  queue.resume(item.id);
  assert.equal(queue.getItems()[0]?.paused, false);
  await new Promise((r) => setTimeout(r, 480));
  assert.equal(queue.getItems().length, 0);
});

// 3. FormDirtyTracker snapshot comparison, revert-to-baseline, and commit
test('FormDirtyTracker detects changes, clears dirty when reverted to baseline, and resets cleanly', () => {
  const dirtyHistory: boolean[] = [];
  const tracker = new FormDirtyTracker(
    {
      siteName: 'NIUX',
      approvalMode: 'auto',
      captchaEnabled: false,
      reserved: ['admin', 'www'],
    },
    (dirty) => dirtyHistory.push(dirty)
  );

  assert.equal(tracker.isDirty(), false);

  // Modify a string field -> dirty
  assert.equal(
    tracker.update({
      siteName: 'NIUX Pro',
      approvalMode: 'auto',
      captchaEnabled: false,
      reserved: ['admin', 'www'],
    }),
    true
  );
  assert.equal(tracker.isDirty(), true);

  // Revert manually back to original value -> clean without needing reset
  assert.equal(
    tracker.update({
      siteName: 'NIUX',
      approvalMode: 'auto',
      captchaEnabled: false,
      reserved: ['admin', 'www'],
    }),
    false
  );
  assert.equal(tracker.isDirty(), false);

  // Modify array (chip list) -> dirty, then reset() restores cloned baseline
  assert.equal(
    tracker.update({
      siteName: 'NIUX',
      approvalMode: 'manual',
      captchaEnabled: true,
      reserved: ['admin', 'www', 'internal'],
    }),
    true
  );

  const restored = tracker.reset();
  assert.equal(tracker.isDirty(), false);
  assert.deepEqual(restored.reserved, ['admin', 'www']);
  assert.equal(restored.approvalMode, 'auto');

  // Commit new baseline after save
  tracker.update({
    siteName: 'NIUX Cloud',
    approvalMode: 'manual',
    captchaEnabled: true,
    reserved: ['admin', 'www', 'root'],
  });
  assert.equal(tracker.isDirty(), true);
  tracker.commit();
  assert.equal(tracker.isDirty(), false);
  assert.deepEqual(tracker.getBaseline().reserved, ['admin', 'www', 'root']);
  assert.deepEqual(dirtyHistory, [true, false, true, false, true, false]);
});

// 4. cloneSnapshot & snapshotsEqual isolation
test('cloneSnapshot prevents external mutation from corrupting stored snapshots', () => {
  const source = { list: ['a', 'b'], count: 2 };
  const cloned = cloneSnapshot(source);
  source.list.push('c');
  assert.deepEqual(cloned.list, ['a', 'b']);
  assert.equal(snapshotsEqual(cloned, { list: ['a', 'b'], count: 2 }), true);
  assert.equal(snapshotsEqual(cloned, { list: ['a', 'c'], count: 2 }), false);
});

// 5. ModalStateMachine stack order, dirty close interception, confirm discard & force close
test('ModalStateMachine enforces stack order, intercepts dirty close, and restores focus', async () => {
  const machine = new ModalStateMachine();
  let dirty = true;
  let discardCalled = 0;

  machine.open({
    id: 'zone-dialog',
    dirtyGuard: true,
    isDirty: () => dirty,
    onDiscard: () => {
      discardCalled += 1;
      dirty = false;
    },
    restoreFocusId: 'open-zone-modal',
  });

  assert.equal(machine.isOpen('zone-dialog'), true);
  assert.equal(machine.getTop()?.id, 'zone-dialog');

  // User clicks "Keep Editing" (confirmDiscard returns false) -> modal stays open
  const blocked = await machine.requestClose('zone-dialog', async () => false);
  assert.equal(blocked.closed, false);
  assert.equal(blocked.discarded, false);
  assert.equal(machine.isOpen('zone-dialog'), true);
  assert.equal(discardCalled, 0);

  // User clicks "Discard Changes" (confirmDiscard returns true) -> calls onDiscard & closes
  const discarded = await machine.requestClose('zone-dialog', async () => true);
  assert.equal(discarded.closed, true);
  assert.equal(discarded.discarded, true);
  assert.equal(discarded.restoreFocusId, 'open-zone-modal');
  assert.equal(discardCalled, 1);
  assert.equal(machine.isOpen('zone-dialog'), false);

  // Force close bypasses dirty check (used after successful submit)
  dirty = true;
  machine.open({
    id: 'offer-dialog',
    dirtyGuard: true,
    isDirty: () => dirty,
    onDiscard: () => {
      discardCalled += 1;
    },
    restoreFocusId: 'open-offer-btn',
  });

  let confirmPrompted = false;
  const forced = await machine.requestClose(
    'offer-dialog',
    async () => {
      confirmPrompted = true;
      return false;
    },
    { force: true }
  );
  assert.equal(confirmPrompted, false);
  assert.equal(forced.closed, true);
  assert.equal(forced.discarded, false);
  assert.equal(forced.restoreFocusId, 'open-offer-btn');
});

// 6. Nested modal stack priority
test('ModalStateMachine keeps most recently opened modal on top of stack', () => {
  const machine = new ModalStateMachine();
  machine.open({ id: 'search-modal', dirtyGuard: false });
  machine.open({ id: 'auth-modal', dirtyGuard: false });
  assert.equal(machine.getTop()?.id, 'auth-modal');
  assert.equal(machine.getStack().length, 2);

  // Re-opening search-modal promotes it to top without duplicates
  machine.open({ id: 'search-modal', dirtyGuard: false });
  assert.equal(machine.getTop()?.id, 'search-modal');
  assert.equal(machine.getStack().length, 2);
});

// 7. Telemetry snapshot baseline scaling, region share sum = 100.0%, and domain conservation
test('buildNetworkTelemetrySnapshot scales with real store stats and normalizes regional shares to 100%', () => {
  const fixedNow = Date.UTC(2026, 10, 26, 12, 0, 0);
  const low = buildNetworkTelemetrySnapshot({
    totalRegistered: 1000,
    registrationsToday: 12,
    activeZones: 3,
    syncedRecords: 10,
    nowMs: fixedNow,
  });
  const high = buildNetworkTelemetrySnapshot({
    totalRegistered: 12450,
    registrationsToday: 156,
    activeZones: 3,
    syncedRecords: 120,
    nowMs: fixedNow,
  });

  assert.equal(high.series.length, 24);
  assert.equal(high.regions.length, 5);
  assert.equal(high.activeDomains, 12450);
  assert.ok(high.currentQps > low.currentQps, 'Higher registered domains should scale up live QPS baseline');
  assert.ok(high.peakQps >= high.currentQps, 'Peak QPS must be >= current QPS');
  assert.ok(high.avgLatencyMs >= 5 && high.avgLatencyMs <= 30);

  const shareSum = Math.round(high.regions.reduce((acc, r) => acc + r.sharePct, 0) * 10) / 10;
  assert.equal(shareSum, 100.0, `Regional shares must sum to 100.0%, got ${shareSum}`);

  const domainSum = high.regions.reduce((acc, r) => acc + r.domains, 0);
  assert.equal(domainSum, high.activeDomains, 'Regional domain counts must sum to activeDomains');
  assert.equal(formatCompactCount(118_400_000), '118.4M');
});

// 8. SVG curve geometry produces valid non-NaN paths across normal, flat, and 1-point inputs
test('computeCurveGeometry generates valid SVG line/area paths without NaN for normal and edge-case series', () => {
  const snap = buildNetworkTelemetrySnapshot({
    totalRegistered: 12450,
    registrationsToday: 156,
    activeZones: 3,
    syncedRecords: 3,
    nowMs: Date.UTC(2026, 10, 26, 12, 5, 0),
  });
  const geo = computeCurveGeometry(snap.series, 420, 144);
  assert.equal(geo.coords.length, 24);
  assert.ok(geo.linePath.startsWith('M '));
  assert.ok(geo.areaPath.endsWith(' Z'));
  assert.equal(geo.linePath.includes('NaN'), false, 'linePath must not contain NaN');
  assert.equal(geo.areaPath.includes('NaN'), false, 'areaPath must not contain NaN');

  // Flat QPS edge case (zero variance)
  const flatSeries = snap.series.map((p) => ({ ...p, qps: 500 }));
  const flatGeo = computeCurveGeometry(flatSeries, 420, 144);
  assert.equal(flatGeo.linePath.includes('NaN'), false, 'flat linePath must not contain NaN');
  assert.equal(flatGeo.coords.length, 24);

  // Single-point edge case
  const singleGeo = computeCurveGeometry([snap.series[0]], 420, 144);
  assert.equal(singleGeo.coords.length, 1);
  assert.equal(singleGeo.linePath.includes('NaN'), false, 'single-point linePath must not contain NaN');
});

// 9. GEO/SEO URL validator enforces strict SSRF guards against loopback/private/metadata hosts
test('validateAndNormalizeTargetUrl allows public domains and blocks SSRF loopback/private/metadata targets', () => {
  const okRes = validateAndNormalizeTargetUrl('example.com/docs');
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.hostname, 'example.com');
    assert.equal(okRes.normalizedUrl, 'https://example.com/docs');
  }

  const blockedInputs = [
    'http://127.0.0.1:3000',
    'http://localhost/admin',
    'http://10.0.0.1',
    'http://172.16.0.5',
    'http://192.168.1.1',
    'http://169.254.169.254/latest/meta-data',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'http://internal.local',
  ];
  for (const bad of blockedInputs) {
    const res = validateAndNormalizeTargetUrl(bad);
    assert.equal(res.ok, false, `Expected SSRF input "${bad}" to be rejected`);
  }
});

// 10. robots.txt AI crawler evaluation distinguishes retrieval bots vs training bots (global & domestic)
test('parseRobotsTxt and evaluateCrawlerAccess accurately distinguish OAI-SearchBot vs GPTBot and China spiders', () => {
  const robots = `
User-agent: *
Allow: /
Disallow: /admin/

User-agent: GPTBot
Disallow: /

User-agent: OAI-SearchBot
Allow: /

User-agent: Bytespider
Disallow: /
`;
  const parsed = parseRobotsTxt(robots);
  assert.equal(evaluateCrawlerAccess(parsed, 'OAI-SearchBot').allowed, true);
  assert.equal(evaluateCrawlerAccess(parsed, 'GPTBot').allowed, false);
  assert.equal(evaluateCrawlerAccess(parsed, 'Baiduspider').allowed, true);
  assert.equal(evaluateCrawlerAccess(parsed, 'Bytespider').allowed, false);
});

// 11. GEO/SEO scoring engine, 10-engine matrix (5 global + 5 domestic), What-If lift simulator & baseline comparison
test('GEO/SEO engine computes 10-engine matrix, What-If ranking lift, baseline delta, and NaN-free radar/trend geometry', () => {
  const dimWeightSum = GEO_DIMENSION_REGISTRY.reduce((acc, d) => acc + d.weight, 0);
  assert.equal(dimWeightSum, 100, '5 GEO/SEO dimensions must sum to weight 100');
  assert.equal(GEO_ENGINE_REGISTRY.filter((e) => e.region === 'global').length, 5);
  assert.equal(GEO_ENGINE_REGISTRY.filter((e) => e.region === 'domestic').length, 5);
  assert.ok(DEFAULT_GEO_CONFIG.actionCosts.liteAudit > 0);

  const baseline = evaluateGeoSeoAudit({
    id: 'aud_1',
    ownerId: 'u_1',
    domain: 'demo.niux.com',
    targetUrl: 'https://demo.niux.com/',
    isOwnedNiuxDomain: true,
    mode: 'liteAudit',
    html: '<html><head><title>Hi</title></head><body><h1>Demo</h1></body></html>',
    httpStatus: 200,
    ttfbMs: 40,
    robotsTxt: 'User-agent: Bytespider\nDisallow: /\nUser-agent: PerplexityBot\nDisallow: /\n',
    llmsTxt: '',
    sitemapXml: '',
    hasHostedAssets: false,
    stages: [],
    creditsSpent: 2,
    createdAt: '2026-11-20T08:00:00.000Z',
  });

  assert.equal(baseline.engines.length, 10);
  assert.ok(baseline.overallScore < 65, `Expected unoptimized baseline < 65, got ${baseline.overallScore}`);

  const sim = simulateRankingLift(baseline);
  assert.ok(sim.projectedScore > sim.currentScore, 'What-If simulator must project positive score lift');
  assert.ok(sim.projectedReadyEngines >= sim.currentReadyEngines);
  assert.equal('estimatedCitationLiftPct' in sim, false, 'A technical checklist must not invent an AI citation lift percentage');
  assert.equal('estimatedIndexingSpeedupPct' in sim, false, 'A technical checklist must not invent an indexing speedup percentage');

  const bundle = generateGeoAssetBundle({
    domain: 'demo.niux.com',
    siteTitle: 'Demo NIUX Portal — Developer Tools & Docs',
    description: 'Comprehensive developer tools, documentation, and structured FAQ for search and generative AI engines.',
  });
  assert.ok(bundle.llmsTxt.includes('# Demo NIUX Portal'));
  assert.ok(bundle.robotsTxt.includes('User-agent: OAI-SearchBot'));
  assert.ok(bundle.robotsTxt.includes('User-agent: Baiduspider'));
  assert.ok(bundle.sitemapXml.includes('<urlset'));
  assert.ok(!bundle.sitemapXml.includes('<lastmod>'), 'Generating an asset does not modify the source page');
  assert.ok(!bundle.schemaJsonLd.includes('"dateModified"'));
  const parsedSchema = JSON.parse(bundle.schemaJsonLd);
  assert.equal(parsedSchema['@context'], 'https://schema.org');

  const optimized = evaluateGeoSeoAudit({
    id: 'aud_2',
    ownerId: 'u_1',
    domain: 'demo.niux.com',
    targetUrl: 'https://demo.niux.com/',
    isOwnedNiuxDomain: true,
    mode: 'monitorRefresh',
    html: `<!doctype html><html lang="zh-CN"><head><title>Demo NIUX Portal — Developer Tools & Docs</title><meta name="description" content="Comprehensive developer tools, documentation, and structured FAQ for search and generative AI engines." /><link rel="canonical" href="https://demo.niux.com/" /><meta property="og:title" content="Demo NIUX" /><meta property="og:description" content="Developer Tools" /><script type="application/ld+json">${bundle.schemaJsonLd}</script></head><body><h1>Demo</h1><h2>常见问题 FAQ</h2><p>${'Structured technical documentation and factual engineering guidance. '.repeat(25)}</p></body></html>`,
    httpStatus: 200,
    ttfbMs: 14,
    robotsTxt: bundle.robotsTxt,
    llmsTxt: bundle.llmsTxt,
    sitemapXml: bundle.sitemapXml,
    hasIndexNowKey: true,
    hasHostedAssets: true,
    hostedVersion: 1,
    stages: [],
    creditsSpent: 3,
    createdAt: '2026-11-24T08:00:00.000Z',
  });

  const comp = compareBaselineVsLatest(baseline, optimized);
  assert.ok(comp.scoreDelta >= 30, `Expected strong verified lift >= 30, got ${comp.scoreDelta}`);
  assert.ok(comp.flippedEngines.length >= 2, 'Expected blocked/partial engines to flip ready after optimization');

  const radar = computeRadarPolygon(optimized.dimensionScores, 130, 120, 82);
  assert.equal(radar.vertices.length, 5);
  assert.equal(radar.points.includes('NaN'), false);

  const trend = computeMultiSeriesTrend(
    [baseline, optimized],
    [{ id: 'm1', timestamp: '2026-11-22T08:00:00.000Z', type: 'publish', label: 'Edge v1' }],
    620,
    210
  );
  assert.equal(trend.points.length, 2);
  assert.equal(trend.milestones.length, 1);
  assert.equal(trend.overallPath.includes('NaN'), false);
  assert.ok(trend.points[0].timeLabel.includes(':'), 'Expected MM/DD HH:mm timeLabel on trend points');

  // Per-dimension sparklines across 0, 1, and 2 audits must be NaN-free
  const emptySparks = computeDimensionSparklines([], 120, 32);
  assert.equal(Object.keys(emptySparks).length, 5);
  const singleSparks = computeDimensionSparklines([baseline], 120, 32);
  const multiSparks = computeDimensionSparklines([baseline, optimized], 120, 32);
  for (const dim of GEO_DIMENSION_REGISTRY) {
    assert.equal(emptySparks[dim.key].points.length, 0);
    assert.equal(singleSparks[dim.key].path.includes('NaN'), false);
    assert.equal(singleSparks[dim.key].points.length, 1);
    assert.equal(multiSparks[dim.key].path.includes('NaN'), false);
    assert.equal(multiSparks[dim.key].areaPath.includes('NaN'), false);
    assert.equal(multiSparks[dim.key].points.length, 2);
  }
});

// 12. Rubric v2: High-quality SSR site without /llms.txt still scores strongly & engines aren't falsely gated by llms.txt
test('Rubric v2 awards strong score to high-SNR SSR site even without /llms.txt and de-myths engine matrix', () => {
  const llmsRequiredIds = GEO_ENGINE_REGISTRY.filter((e) => 'requiresLlmsTxt' in e).map((e) => e.id);
  assert.deepEqual(llmsRequiredIds, []);

  const richSsrHtml = `<!doctype html>
  <html lang="en">
    <head>
      <title>Acme Cloud Edge — Fast Global DNS & Routing</title>
      <meta name="description" content="Acme Cloud Edge provides sub-15ms global Anycast DNS, automated SSL certificates, and verifiable uptime telemetry for engineering teams." />
      <meta name="author" content="Acme Engineering Team" />
      <meta property="article:modified_time" content="2026-12-01T00:00:00Z" />
      <link rel="canonical" href="https://acme-cloud.example/" />
      <meta property="og:title" content="Acme Cloud Edge" />
      <meta property="og:description" content="Sub-15ms Anycast DNS & Routing for developers." />
      <script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'WebSite', name: 'Acme Cloud Edge', url: 'https://acme-cloud.example/', dateModified: '2026-12-01' },
          { '@type': 'Organization', name: 'Acme Cloud Inc.', url: 'https://acme-cloud.example/' },
          {
            '@type': 'FAQPage',
            mainEntity: [
              {
                '@type': 'Question',
                name: 'What is Acme Cloud Edge latency?',
                acceptedAnswer: { '@type': 'Answer', text: 'Median global Anycast DNS resolution is 12ms with 99.99% SLA in 2026.' },
              },
            ],
          },
        ],
      })}</script>
    </head>
    <body>
      <main>
        <h1>Acme Cloud Edge Global DNS Platform</h1>
        <blockquote>Acme Cloud Edge is an Anycast DNS platform delivering 12ms median latency and 99.99% uptime across 310 edge PoPs in 2026.</blockquote>
        <h2>How does Acme Cloud Edge work?</h2>
        <p>${'Engineering teams deploy instant DNS records with automated TLS provisioning, strict RFC compliance, and measurable performance improvements of 42% over legacy providers. '.repeat(12)}</p>
        <table>
          <tr><th>Metric</th><th>Value</th></tr>
          <tr><td>Median TTFB</td><td>12ms</td></tr>
          <tr><td>Uptime SLA</td><td>99.99%</td></tr>
        </table>
      </main>
    </body>
  </html>`;

  const auditInput = {
    id: 'aud_ssr_no_llms',
    ownerId: 'u_1',
    domain: 'acme-cloud.example',
    targetUrl: 'https://acme-cloud.example/',
    isOwnedNiuxDomain: false,
    mode: 'liteAudit',
    html: richSsrHtml,
    httpStatus: 200,
    ttfbMs: 35,
    robotsTxt: 'User-agent: *\nAllow: /\nSitemap: https://acme-cloud.example/sitemap.xml\n',
    llmsTxt: '',
    sitemapXml: '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://acme-cloud.example/</loc></url></urlset>',
    hasIndexNowKey: true,
    hasHostedAssets: false,
    stages: [],
    creditsSpent: 2,
  } satisfies EvaluateGeoSeoInput;
  const res = evaluateGeoSeoAudit(auditInput);
  const llmsBundle = generateGeoAssetBundle({
    domain: 'acme-cloud.example',
    siteTitle: 'Acme Cloud Edge',
    description: 'Static navigation to product and company facts.',
  });
  const withLlms = evaluateGeoSeoAudit({ ...auditInput, id: 'aud_ssr_with_llms', llmsTxt: llmsBundle.llmsTxt });

  assert.equal(res.signals.isJsShell, false);
  assert.equal(res.signals.hasLlmsTxt, false);
  assert.ok((res.signals.factDataCount ?? 0) >= 3, 'Should detect multiple factual metrics/tables');
  assert.equal(res.signals.hasFreshnessSignal, true);
  assert.equal(res.signals.hasAuthorSignal, true);
  assert.equal(res.dimensionScores.aiCorpus, 100, 'SSR+density+FAQ+citability without llms.txt should reach 100/100');
  assert.equal(withLlms.dimensionScores.aiCorpus, res.dimensionScores.aiCorpus, '/llms.txt must not change the technical score');
  assert.deepEqual(
    withLlms.engines.map(({ engineId, status, score }) => [engineId, status, score]),
    res.engines.map(({ engineId, status, score }) => [engineId, status, score]),
    '/llms.txt must not change general engine readiness or scores'
  );
  assert.ok(
    withLlms.issues.filter((issue) => issue.id.startsWith('geo_llms_')).every((issue) => issue.impactPoints === 0),
    '/llms.txt findings are informational and must not inflate What-If estimates'
  );
  assert.ok(res.overallScore >= 85, `Expected high-SNR SSR site without llms.txt to score >= 85, got ${res.overallScore}`);
  assert.equal(res.gateCapsApplied, undefined);

  assert.ok(
    res.engines.every((e) => e.status === 'ready' && e.optionalLlmsTxtAvailable === false),
    'All engines should be ready without requiring /llms.txt for a clean high-SNR SSR site'
  );
});

// 13. SPA empty shell detection (isJsShell) & Accessibility Gate Caps enforcement
test('SPA JS-shell detection & Accessibility Gate Caps cap scores for shell, HTTP error, noindex, and full robots block', () => {
  const validBundle = generateGeoAssetBundle({
    domain: 'spa-shell.example',
    siteTitle: 'SPA App',
    description: 'Client-rendered single page app shell',
  });

  // 13a. Severe CSR/SPA shell even with full llms.txt + robots.txt + sitemap.xml + IndexNow
  const spaShellHtml = `<!doctype html><html><head><title>SPA App Shell Title Example</title><meta name="description" content="A description that looks valid in head while body is an empty client-side root mount." /><link rel="canonical" href="https://spa-shell.example/" /><meta property="og:title" content="SPA" /><meta property="og:description" content="SPA desc" /></head><body><div id="root"></div><noscript>Please enable JavaScript to run this app.</noscript><script type="module" src="/assets/main.js"></script></body></html>`;
  const spaRes = evaluateGeoSeoAudit({
    id: 'aud_spa',
    ownerId: 'u_1',
    domain: 'spa-shell.example',
    targetUrl: 'https://spa-shell.example/',
    isOwnedNiuxDomain: false,
    mode: 'liteAudit',
    html: spaShellHtml,
    httpStatus: 200,
    ttfbMs: 25,
    robotsTxt: validBundle.robotsTxt,
    llmsTxt: validBundle.llmsTxt,
    sitemapXml: validBundle.sitemapXml,
    hasIndexNowKey: true,
    hasHostedAssets: true,
    stages: [],
    creditsSpent: 2,
  });
  assert.equal(spaRes.signals.isJsShell, true);
  assert.ok(spaRes.issues.some((i) => i.id === 'geo_js_shell' && i.severity === 'critical'));
  assert.ok(spaRes.gateCapsApplied?.includes('spa_js_shell_cap_48'));
  assert.ok(spaRes.geoScore <= 45, `Expected SPA shell geoScore <= 45, got ${spaRes.geoScore}`);
  assert.ok(spaRes.overallScore <= 48, `Expected SPA shell overallScore <= 48, got ${spaRes.overallScore}`);
  assert.equal(spaRes.grade, 'D');

  // 13b. HTTP 503 unreachable cap <= 25
  const downRes = evaluateGeoSeoAudit({
    id: 'aud_down',
    ownerId: 'u_1',
    domain: 'down.example',
    targetUrl: 'https://down.example/',
    isOwnedNiuxDomain: false,
    mode: 'liteAudit',
    html: '',
    httpStatus: 503,
    ttfbMs: 500,
    robotsTxt: validBundle.robotsTxt,
    llmsTxt: validBundle.llmsTxt,
    sitemapXml: validBundle.sitemapXml,
    hasIndexNowKey: true,
    stages: [],
    creditsSpent: 2,
  });
  assert.ok(downRes.gateCapsApplied?.includes('http_unreachable_cap_25'));
  assert.ok(downRes.overallScore <= 25, `Expected HTTP 503 overallScore <= 25, got ${downRes.overallScore}`);
  assert.equal(downRes.grade, 'D');

  // 13c. X-Robots-Tag: noindex cap <= 35
  const noindexRes = evaluateGeoSeoAudit({
    id: 'aud_noindex',
    ownerId: 'u_1',
    domain: 'noindex.example',
    targetUrl: 'https://noindex.example/',
    isOwnedNiuxDomain: false,
    mode: 'liteAudit',
    html: `<!doctype html><html><head><title>Valid Page Title Example</title><meta name="description" content="Complete description with sufficient length for technical SEO checks." /></head><body><h1>Heading</h1><h2>Section</h2><p>${'Real static SSR content with factual numbers 99.9% in 2026. '.repeat(25)}</p></body></html>`,
    httpStatus: 200,
    ttfbMs: 20,
    xRobotsTag: 'noindex, nofollow',
    robotsTxt: validBundle.robotsTxt,
    llmsTxt: validBundle.llmsTxt,
    sitemapXml: validBundle.sitemapXml,
    hasIndexNowKey: true,
    stages: [],
    creditsSpent: 2,
  });
  assert.equal(noindexRes.signals.noindexDetected, true);
  assert.ok(noindexRes.gateCapsApplied?.includes('noindex_cap_35'));
  assert.ok(noindexRes.overallScore <= 35, `Expected noindex overallScore <= 35, got ${noindexRes.overallScore}`);
  assert.equal(noindexRes.grade, 'D');

  // 13d. robots.txt blocks all crawlers cap <= 45
  const blockedRes = evaluateGeoSeoAudit({
    id: 'aud_blocked',
    ownerId: 'u_1',
    domain: 'blocked.example',
    targetUrl: 'https://blocked.example/',
    isOwnedNiuxDomain: false,
    mode: 'liteAudit',
    html: `<!doctype html><html><head><title>Blocked Page Title Example</title><meta name="description" content="Complete description with sufficient length for technical SEO checks." /></head><body><h1>Heading</h1><h2>Section</h2><p>${'Real static SSR content with factual numbers 99.9% in 2026. '.repeat(25)}</p></body></html>`,
    httpStatus: 200,
    ttfbMs: 20,
    robotsTxt: 'User-agent: *\nDisallow: /\n',
    llmsTxt: validBundle.llmsTxt,
    sitemapXml: validBundle.sitemapXml,
    hasIndexNowKey: true,
    stages: [],
    creditsSpent: 2,
  });
  assert.ok(blockedRes.gateCapsApplied?.includes('all_crawlers_blocked_cap_45'));
  assert.ok(blockedRes.overallScore <= 45, `Expected all-blocked overallScore <= 45, got ${blockedRes.overallScore}`);
  assert.equal(blockedRes.grade, 'D');
});

// 14. llmstxt.org v2 spec compliance (## Optional), zero fabricated /help /pricing dead links, bilingual templates & CSPRNG IndexNow key
test('generateGeoAssetBundle conforms to llmstxt.org v2 (## Optional), avoids fake /help /pricing links & uses crypto IndexNow key', () => {
  const key1 = generateIndexNowKey('clean.example');
  const key2 = generateIndexNowKey('clean.example');
  assert.match(key1, /^[a-f0-9]{32}$/);
  assert.match(key2, /^[a-f0-9]{32}$/);
  assert.notEqual(key1, key2, 'IndexNow key must be cryptographically random rather than deterministic');

  const zhBundle = generateGeoAssetBundle({
    domain: 'clean.example',
    siteTitle: '清流技术文档站',
    description: '面向开发者的边缘计算与结构化文档平台。',
    language: 'zh',
  });
  assert.equal(zhBundle.llmsTxt.includes('/help'), false, 'Must not fabricate /help dead link');
  assert.equal(zhBundle.llmsTxt.includes('/pricing'), false, 'Must not fabricate /pricing dead link');
  assert.equal(zhBundle.sitemapXml.includes('/help'), false, 'Sitemap must not fabricate /help dead link');
  assert.equal(zhBundle.sitemapXml.includes('/pricing'), false, 'Sitemap must not fabricate /pricing dead link');
  assert.ok(zhBundle.llmsTxt.includes('## 核心页面'));
  assert.ok(zhBundle.llmsTxt.includes('## Optional'));
  assert.ok(zhBundle.llmsTxt.includes('https://clean.example/'));

  const zhSpec = parseLlmsTxtSpec(zhBundle.llmsTxt);
  assert.equal(zhSpec.hasH1, true);
  assert.equal(zhSpec.hasSummaryQuote, true);
  assert.equal(zhSpec.hasSections, true);
  assert.equal(zhSpec.hasOptionalSection, true);
  assert.equal(zhSpec.isSpecCompliant, true);
  assert.ok(zhSpec.describedLinkCount >= 2, 'llmstxt.org v2 entries must include descriptions');

  const enBundle = generateGeoAssetBundle({
    domain: 'clean.example',
    siteTitle: 'Clean Docs Hub',
    description: 'Developer documentation and edge platform.',
    language: 'en',
  });
  assert.ok(enBundle.llmsTxt.includes('## Core Pages'));
  assert.ok(enBundle.llmsTxt.includes('## Optional'));
  assert.equal(enBundle.llmsTxt.includes('/help'), false);
  assert.equal(enBundle.llmsTxt.includes('/pricing'), false);
});

test('GEO keeps curated llms navigation independent of the larger sitemap', () => {
  const domain = 'docs.example';
  const links = Array.from({ length: 20 }, (_, i) => ({ href: `/guide/${i}`, text: `Guide ${i}` }));
  const sitemapLinks = Array.from({ length: 40 }, (_, i) => ({ href: `/news/${i}`, text: `News ${i}` }));
  const bundle = generateGeoAssetBundle({ domain, links, sitemapLinks });
  for (const navigation of [bundle.llmsTxt.split('## Optional')[0], bundle.llmsFullTxt]) {
    assert.equal(navigation.match(/^- \[/gm)?.length, 12);
    assert.ok(navigation.includes('https://docs.example/guide/10)'));
    assert.doesNotMatch(navigation, /\/news\/|\/guide\/11\)/);
  }
  assert.deepEqual(parseSitemapUrls(bundle.sitemapXml, 5000), [
    'https://docs.example/',
    ...sitemapLinks.map(({ href }) => `https://docs.example${href}`),
  ]);
});

test('GEO legacy links feed both outputs, with only real same-origin paths counted once', () => {
  const domain = 'docs.example';
  const origin = `https://${domain}`;
  const paths = Array.from({ length: 18 }, (_, i) => `/guide/${i}`);
  const links = [
    '/', '/#top', '/guide/0#intro', `${origin}/guide/0?ref=home`, '/other/../guide/0',
    'https://other.example/offsite', '//sub.docs.example/subdomain', 'http://docs.example/plain',
    'https://docs.example:8443/port', 'https://user@docs.example/auth', 'blob:https://docs.example/id',
    'https://[', ...paths,
  ].map((href) => ({ href, text: 'Link' }));
  const bundle = generateGeoAssetBundle({ domain, links });
  const expected = [origin + '/', ...paths.map((path) => origin + path)];
  assert.deepEqual(parseSitemapUrls(bundle.sitemapXml, 5000), expected);
  assert.equal(bundle.sitemapXml.match(/<loc>/g)?.length, expected.length);
  const core = bundle.llmsTxt.split('## Optional')[0];
  assert.deepEqual([...core.matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1]), expected.slice(0, 12));
  assert.deepEqual(parseSitemapUrls(generateGeoAssetBundle({ domain }).sitemapXml), [origin + '/']);
  assert.deepEqual(parseSitemapUrls(generateGeoAssetBundle({ domain, links, sitemapLinks: [] }).sitemapXml), [origin + '/']);
  assert.equal(selectAssetLinks(links).length, 12);
  assert.deepEqual(selectAssetLinks(links, undefined, Date.now(), 5000), links);
});

test('GEO bounds sitemap bytes after XML escaping and keeps entries intact', () => {
  const sitemapLinks = Array.from({ length: 5100 }, (_, i) => ({
    href: `/文档/${String(i).padStart(4, '0')}/a&b`,
    text: 'Article',
  }));
  const { sitemapXml } = generateGeoAssetBundle({ domain: 'docs.example', sitemapLinks });
  const bytes = Buffer.byteLength(sitemapXml, 'utf8');
  assert.ok(bytes <= 64_000 && bytes > 63_800, `Unexpected sitemap size: ${bytes}`);
  assert.match(sitemapXml, /a&amp;b<\/loc>/);
  assert.ok(sitemapXml.endsWith('  </url>\n</urlset>\n'));
  const urls = parseSitemapUrls(sitemapXml, 5101);
  assert.ok(urls.length > 12 && urls.length <= 5000);
  assert.equal(sitemapXml.match(/<url>/g)?.length, urls.length);
  assert.equal(sitemapXml.match(/<\/url>/g)?.length, urls.length);
  assert.equal(urls.at(-1), new URL(sitemapLinks[urls.length - 2].href, 'https://docs.example').href);
});

// 15. RFC 9309 exact product token matching (zero substring false positives), 3-tier crawlers & extended SSRF guards
test('RFC 9309 exact crawler token matching prevents substring false positives and SSRF blocks IPv6-mapped/CGNAT/internal hosts', () => {
  const robots = `
User-agent: *
Allow: /

User-agent: Bot
Disallow: /

User-agent: GPTBot
Disallow: /

User-agent: Googlebot/2.1
Disallow: /private/
`;
  const parsed = parseRobotsTxt(robots);
  // Generic "Bot" rule must NOT accidentally match Googlebot / Bingbot / PerplexityBot / Claude-SearchBot
  assert.equal(evaluateCrawlerAccess(parsed, 'Bot').allowed, false);
  assert.equal(evaluateCrawlerAccess(parsed, 'Bingbot').allowed, true);
  assert.equal(evaluateCrawlerAccess(parsed, 'PerplexityBot').allowed, true);
  assert.equal(evaluateCrawlerAccess(parsed, 'Claude-SearchBot').allowed, true);
  // Exact GPTBot rule must NOT accidentally match GPTBot-Extended or OAI-SearchBot
  assert.equal(evaluateCrawlerAccess(parsed, 'GPTBot').allowed, false);
  assert.equal(evaluateCrawlerAccess(parsed, 'GPTBot-Extended').allowed, true);
  assert.equal(evaluateCrawlerAccess(parsed, 'OAI-SearchBot').allowed, true);
  // Versioned product token Googlebot/2.1 normalizes cleanly to Googlebot per RFC 9309
  assert.equal(evaluateCrawlerAccess(parsed, 'Googlebot', '/private/doc').allowed, false);
  assert.equal(evaluateCrawlerAccess(parsed, 'Googlebot', '/').allowed, true);

  // 3-tier crawler preset coverage
  const purposes = new Set(GEO_CRAWLER_PRESETS.map((p) => p.purpose));
  assert.deepEqual([...purposes].sort(), ['retrieval', 'training', 'user_triggered']);
  assert.ok(GEO_CRAWLER_PRESETS.some((p) => p.bot === 'ChatGPT-User' && p.purpose === 'user_triggered'));
  assert.ok(GEO_CRAWLER_PRESETS.some((p) => p.bot === 'Claude-User' && p.purpose === 'user_triggered'));
  assert.ok(GEO_CRAWLER_PRESETS.some((p) => p.bot === 'Perplexity-User' && p.purpose === 'user_triggered'));

  // Extended SSRF guards
  for (const ssrfTarget of [
    'http://[::ffff:127.0.0.1]',
    'http://100.64.0.1/status',
    'http://198.18.0.1/bench',
    'http://service.internal/health',
    'http://router.home.arpa',
    'http://2130706433/',
    'http://0x7f000001/',
  ]) {
    assert.equal(
      validateAndNormalizeTargetUrl(ssrfTarget).ok,
      false,
      `Expected extended SSRF target "${ssrfTarget}" to be blocked`
    );
  }
});

// 16. [P0-9] >100KB inline <style> does not truncate <body>, multi-card <article> aggregation & Chinese/% fact quantifiers
test('htmlParser handles >100KB inline <style>, multi-card <article> SSR pages & Chinese/percentage fact quantifiers cleanly', () => {
  const bigStyle = `.card{color:#111;border:1px solid #eee;}`.repeat(3500); // ~133KB inline CSS
  const metrics = ['99.9% 可用性', '性能提升 3 倍', '服务 10 万开发者', '平均延迟 12ms', '支持 2 小时部署', '覆盖 30 个区域'];
  const cards = Array.from(
    { length: 6 },
    (_, i) =>
      `<article><h2>Service Card ${i + 1}</h2><p>High-availability edge routing with automated TLS provisioning and ${metrics[i]} for engineering teams worldwide.</p></article>`
  ).join('\n');

  const largeStyleSsrHtml = `<!doctype html>
  <html lang="zh-CN">
    <head>
      <style>${bigStyle}</style>
      <title>NIUX Edge Platform — 稳定高速的云端服务</title>
      <meta name="description" content="可用性99.9%，性能提升 3 倍，已服务 10 万开发者，平均延迟仅 12ms。" />
      <meta property="og:title" content="NIUX Edge Platform" />
      <meta property="og:description" content="稳定高速的云端服务" />
      <link rel="canonical" href="https://ssr-cards.example/" />
      <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","name":"NIUX Edge Platform","url":"https://ssr-cards.example/"},{"@type":"Organization","name":"NIUX","url":"https://ssr-cards.example/"}]}</script>
    </head>
    <body>
      <h1>NIUX Edge Platform</h1>
      <p>可用性99.9%，全球节点平均响应 12ms，性能提升 3 倍，已服务 10 万开发者，支持 2 小时快速部署。</p>
      ${cards}
      <script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{}}}</script>
    </body>
  </html>`;

  const sig = parseHtmlForGeo(largeStyleSsrHtml, 'https://ssr-cards.example/');
  assert.equal(sig.title, 'NIUX Edge Platform — 稳定高速的云端服务');
  assert.ok(sig.description.includes('可用性99.9%'));
  assert.equal(sig.isJsShell, false, 'SSR multi-card page with >100KB <style> must NOT be misclassified as JS shell');
  assert.ok(sig.wordCount >= 120, `Expected aggregated <article> wordCount >= 120, got ${sig.wordCount}`);
  assert.ok(
    sig.factDataCount >= 4,
    `Expected Chinese quantifiers & % (99.9%, 3 倍, 10 万, 12ms, 2 小时) to match >= 4, got ${sig.factDataCount}`
  );

  const audit = evaluateGeoSeoAudit({
    id: 'aud_large_style_ssr',
    ownerId: 'u_1',
    domain: 'ssr-cards.example',
    targetUrl: 'https://ssr-cards.example/',
    isOwnedNiuxDomain: false,
    mode: 'liteAudit',
    html: largeStyleSsrHtml,
    httpStatus: 200,
    ttfbMs: 18,
    robotsTxt: 'User-agent: *\nAllow: /\nSitemap: https://ssr-cards.example/sitemap.xml\n',
    llmsTxt: '',
    sitemapXml: '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://ssr-cards.example/</loc></url></urlset>',
    stages: [],
    creditsSpent: 1,
  });
  assert.equal(audit.gateCapsApplied, undefined, 'Must not apply spa_js_shell_cap_48 on normal SSR page');
  assert.ok(audit.overallScore >= 70, `Expected non-capped SSR score >= 70, got ${audit.overallScore}`);
});

// Short, factual SSR copy can pass the technical check without a discovery channel.
const whatIfInput = {
  id: 'aud_what_if',
  ownerId: 'u_1',
  domain: 'metrics.example',
  targetUrl: 'https://metrics.example/',
  isOwnedNiuxDomain: false,
  mode: 'liteAudit',
  html: `<html><head><title>Edge performance report</title>
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"Metrics","url":"https://metrics.example/"}</script>
    </head><body><main><blockquote>In 2026, median latency was 12ms, p95 was 48ms and uptime was 99.99%.</blockquote></main></body></html>`,
  httpStatus: 200,
  ttfbMs: 35,
  robotsTxt: 'User-agent: *\nAllow: /\n',
  llmsTxt: '',
  sitemapXml: '',
  hasIndexNowKey: false,
  stages: [],
  creditsSpent: 2,
} satisfies EvaluateGeoSeoInput;
const whatIfSitemap = '<urlset><url><loc>https://metrics.example/</loc></url></urlset>';

function assertNoWhatIfChange(audit: ReturnType<typeof evaluateGeoSeoAudit>, ids: string[]) {
  const sim = simulateRankingLift(audit, ids);
  assert.deepEqual(sim.selectedIssueIds, []);
  assert.equal(sim.scoreGain, 0);
  assert.equal(sim.projectedScore, audit.overallScore);
  assert.equal(sim.projectedGeoScore, audit.geoScore);
  assert.equal(sim.projectedSeoScore, audit.seoScore);
  assert.deepEqual(sim.dimensionAfter, audit.dimensionScores);
  assert.equal(sim.projectedReadyEngines, audit.engines.filter((e) => e.status === 'ready').length);
}

test('GEO score histories only compare known, matching scoring versions', () => {
  const blocked = evaluateGeoSeoAudit({ ...whatIfInput, id: 'blocked', robotsTxt: 'User-agent: *\nDisallow: /\n' });
  const latest = evaluateGeoSeoAudit(whatIfInput);
  const comparison = compareBaselineVsLatest(blocked, latest);
  assert.ok(comparison.scoreDelta > 0 && comparison.flippedEngines.length > 0);
  for (const scoringVersion of [undefined, 1]) {
    const old = { ...blocked, id: 'old', scoringVersion };
    assert.deepEqual(comparableAuditHistory([old, blocked, latest], latest), [blocked, latest]);
    assert.deepEqual(compareBaselineVsLatest(old, latest), compareBaselineVsLatest(latest, latest));
    assertNoWhatIfChange(old, old.issues.map(i => i.id));
    assert.equal(forecastAssets(old, ['robots', 'sitemap']).scoreGain, 0);
  }
});

test('GEO forecasts match re-auditing generated crawl rules including restrictions and sitemap declarations', () => {
  const missing = evaluateGeoSeoAudit({ ...whatIfInput, robotsTxt: '' });
  const declared = evaluateGeoSeoAudit({ ...whatIfInput, robotsTxt: `${whatIfInput.robotsTxt}Sitemap: https://metrics.example/sitemap.xml` });
  const restricted = Object.fromEntries(GEO_CRAWLER_PRESETS.map(c => [c.bot, false]));
  for (const policy of [{}, { Bingbot: false }, restricted]) {
    const generated = generateGeoAssetBundle({ domain: missing.domain, crawlerPolicy: policy });
    const actual = evaluateGeoSeoAudit({ ...whatIfInput, robotsTxt: generated.robotsTxt, sitemapXml: generated.sitemapXml });
    const sim = simulateRankingLift(missing, ['geo_robots_missing', 'seo_sitemap_missing'], policy);
    assert.deepEqual(sim.dimensionAfter, actual.dimensionScores);
    assert.equal(sim.projectedScore, actual.overallScore);
    assert.equal(sim.projectedReadyEngines, actual.engines.filter(e => e.status === 'ready').length);
    assert.deepEqual(forecastAssets(declared, ['robots', 'sitemap'], policy).dimensionAfter, actual.dimensionScores);
    assert.deepEqual(forecastAssets(missing, ['sitemap'], policy), forecastAssets(missing, ['sitemap']));
  }
  assert.ok(forecastAssets(declared, ['robots'], restricted).scoreGain < 0);
});

test('GEO estimates only missing Schema, never improvements to existing markup or optional navigation', () => {
  const partial = evaluateGeoSeoAudit(whatIfInput);
  const bundle = generateGeoAssetBundle({ domain: partial.domain });
  const html = whatIfInput.html.replace(/<script.*?<\/script>/, '');
  const missing = evaluateGeoSeoAudit({ ...whatIfInput, html });
  const deployed = evaluateGeoSeoAudit({ ...whatIfInput, html: html.replace('</head>',
    `<script type="application/ld+json">${bundle.schemaJsonLd}</script></head>`) });
  assert.equal(forecastAssets(missing, ['schema']).dimensionAfter.entitySchema, deployed.dimensionScores.entitySchema);
  assert.ok(simulateRankingLift(missing, ['geo_schema_missing']).scoreGain > 0);
  for (const audit of [partial, deployed]) {
    assert.deepEqual(forecastAssets(audit, ['schema', 'llms']), forecastAssets(audit, []));
  }
});

test('Step 2 hosting quota accounts for monthly-first spending and permanent credits remaining after generation', () => {
  const free = { maxHostedDomains: 0, monthlyPoints: 2, permanentPoints: 1 };
  assert.equal(hostingLimitAfterGeneration(free, 2), 1);
  assert.equal(hostingLimitAfterGeneration(free, 3), 0);
  assert.equal(hostingLimitAfterGeneration({ ...free, permanentPoints: 2 }, 3), 1);
  assert.equal(hostingLimitAfterGeneration({ ...free, permanentPoints: 0 }), 0);
  for (const maxHostedDomains of [-1, 4]) {
    assert.equal(hostingLimitAfterGeneration({ ...free, maxHostedDomains }, 3), maxHostedDomains);
  }
});

test('Step 2 keeps unselected hosted files and policy together and leaves absent files empty', () => {
  const fresh = generateGeoAssetBundle({ domain: whatIfInput.domain });
  const prior = {
    llmsTxt: 'custom', llmsFullTxt: 'custom full', schemaJsonLd: '{}', sitemapXml: '<urlset/>',
    robotsTxt: 'User-agent: Bingbot\nDisallow: /', crawlerPolicy: { Bingbot: false }, indexNowKey: 'prior-key',
  };
  assert.deepEqual(mergeSelectedAssets(fresh, prior, ['schema']), { ...prior, schemaJsonLd: fresh.schemaJsonLd });
  assert.deepEqual(mergeSelectedAssets(fresh, prior, ['llms', 'robots']), {
    ...prior, llmsTxt: fresh.llmsTxt, llmsFullTxt: fresh.llmsFullTxt,
    robotsTxt: fresh.robotsTxt, crawlerPolicy: fresh.crawlerPolicy,
  });
  assert.deepEqual(mergeSelectedAssets(fresh, null, ['sitemap']), {
    llmsTxt: '', llmsFullTxt: '', schemaJsonLd: '', robotsTxt: '', crawlerPolicy: {},
    indexNowKey: fresh.indexNowKey, sitemapXml: fresh.sitemapXml,
  });
  for (const invalid of [[], ['robots', 'unknown'], 'sitemap', null]) assert.equal(isAssetSelection(invalid), false);
});

test('Step 2 ZIP contains both navigation files and localized Schema embedding instructions only when selected', () => {
  const bundle = generateGeoAssetBundle({ domain: whatIfInput.domain, siteTitle: '示例网站' });
  for (const isZh of [true, false]) {
    const files = unzipSync(exportGeoZip(bundle, ['llms', 'schema'], isZh));
    assert.deepEqual(Object.keys(files).sort(), ['README.txt', 'llms-full.txt', 'llms.txt', 'schema-json-ld.json']);
    assert.equal(strFromU8(files['llms.txt']), bundle.llmsTxt);
    assert.equal(strFromU8(files['llms-full.txt']), bundle.llmsFullTxt);
    assert.equal(strFromU8(files['schema-json-ld.json']), bundle.schemaJsonLd);
    const readme = strFromU8(files['README.txt']);
    assert.match(readme, /<head>/);
    assert.match(readme, /application\/ld\+json/);
    assert.match(readme, isZh ? /仅上传 JSON 文件不会生效/ : /Uploading the JSON file alone has no effect/);
  }
  const root = unzipSync(exportGeoZip(bundle, ['robots', 'sitemap'], false));
  assert.deepEqual(Object.keys(root).sort(), ['README.txt', 'robots.txt', 'sitemap.xml']);
  assert.doesNotMatch(strFromU8(root['README.txt']), /schema|llms/i);
});

test('GEO What-If defaults to all fixes only for undefined, never for empty or unknown selections', () => {
  const audit = evaluateGeoSeoAudit(whatIfInput);
  const all = simulateRankingLift(audit, undefined);
  assert.ok(all.scoreGain > 0);
  assert.ok(all.selectedIssueIds.includes('seo_sitemap_missing'));
  assert.deepEqual(all.selectedIssueIds, ['seo_sitemap_missing']);
  assert.deepEqual(all, simulateRankingLift(audit, audit.issues.map((i) => i.id)));
  assertNoWhatIfChange(audit, []);
  assertNoWhatIfChange(audit, ['unknown_issue']);
  assertNoWhatIfChange(audit, ['unknown_issue', 'seo_push_ready', 'geo_schema_partial']);
});

test('GEO What-If ignores positive legacy llms.txt impacts in explicit and default selections', () => {
  const audit = evaluateGeoSeoAudit(whatIfInput);
  const missing = audit.issues.find((i) => i.id === 'geo_llms_missing');
  assert.ok(missing);
  const legacyIssues = [
    { ...missing, impactPoints: 16 },
    { ...missing, id: 'geo_llms_structure', impactPoints: 6 },
    { ...missing, id: 'geo_llms_dead_links', severity: 'critical' as const, impactPoints: 8 },
  ];
  const legacy = { ...audit, issues: [...audit.issues.filter((i) => i !== missing), ...legacyIssues] };
  assertNoWhatIfChange(legacy, legacyIssues.map((i) => i.id));
  assert.deepEqual(simulateRankingLift(legacy), simulateRankingLift(audit));
});

test('GEO What-If preserves readiness for short factual copy when fixing unrelated metadata', () => {
  const audit = evaluateGeoSeoAudit({ ...whatIfInput, hasIndexNowKey: true, sitemapXml: whatIfSitemap });
  assert.equal(audit.signals.isJsShell, false);
  assert.ok(audit.signals.wordCount < 80 && (audit.signals.factDataCount ?? 0) >= 3);
  assert.ok((audit.signals.citabilityScore ?? 0) >= 45);
  assert.ok(audit.engines.every((e) => e.status === 'ready'));
  assert.ok(audit.issues.some(i => i.id === 'seo_desc_opt'));
  assertNoWhatIfChange(audit, ['seo_desc_opt']);
});

test('GEO What-If keeps discovery signals separate from platform technical readiness', () => {
  const audit = evaluateGeoSeoAudit(whatIfInput);
  const baselineStatuses = audit.engines.map((engine) => [engine.engineId, engine.status]);
  const baselineReadyCount = audit.engines.filter((engine) => engine.status === 'ready').length;
  for (const [id, change, pushProtocol] of [
    ['seo_push_ready', { hasIndexNowKey: true }, 'indexnow'],
    ['seo_sitemap_missing', { sitemapXml: whatIfSitemap }, 'sitemap'],
  ] as const) {
    const actual = evaluateGeoSeoAudit({ ...whatIfInput, ...change });
    assert.deepEqual(actual.engines.map((engine) => [engine.engineId, engine.status]), baselineStatuses, id);
    assert.deepEqual(
      actual.engines.filter((engine) => engine.pushSupported).map((engine) => engine.engineId),
      GEO_ENGINE_REGISTRY.filter((engine) => engine.pushProtocol === pushProtocol).map((engine) => engine.id),
      `${id}: only the matching discovery signal changes`
    );
    if (id === 'seo_push_ready') {
      assert.ok(actual.dimensionScores.indexPush > audit.dimensionScores.indexPush);
      assertNoWhatIfChange(audit, [id]);
      continue;
    }
    const sim = simulateRankingLift(audit, [id]);
    assert.deepEqual(sim.selectedIssueIds, [id]);
    assert.equal(sim.projectedReadyEngines, baselineReadyCount, `${id}: discovery signals do not change technical readiness`);
    assert.equal(sim.dimensionAfter.indexPush, actual.dimensionScores.indexPush);
    assert.equal(sim.projectedScore, actual.overallScore);
  }
});

// 17. [P0-8, P0-9, P2-4] simulateRankingLift Gate Caps, no secondaryBots training/session laundering & RFC 9309 length precedence
test('simulateRankingLift enforces Gate Caps, primary retrieval bot Disallow cannot be laundered & RFC 9309 matchRobotsPath uses raw length', () => {
  // Verify GEO_ENGINE_REGISTRY excludes training & user-triggered bots from secondaryBots
  for (const eng of GEO_ENGINE_REGISTRY) {
    const sec = eng.secondaryBots || [];
    for (const forbidden of ['Google-Extended', 'ClaudeBot', 'ChatGPT-User', 'Claude-User', 'Perplexity-User', '360Spider']) {
      assert.equal(sec.includes(forbidden), false, `${eng.id} secondaryBots must not include ${forbidden}`);
    }
  }

  // Explicit Disallow on Bingbot must NOT be laundered by Allow on OAI-SearchBot; Allow: / must NOT override Disallow: /*
  const strictRobots = `
User-agent: *
Allow: /
Disallow: /*

User-agent: Bingbot
Disallow: /

User-agent: OAI-SearchBot
Allow: /
`;
  const parsed = parseRobotsTxt(strictRobots);
  assert.equal(
    evaluateCrawlerAccess(parsed, 'Googlebot', '/docs').allowed,
    false,
    'Disallow: /* (len 2) must override Allow: / (len 1) per RFC 9309'
  );

  const noindexShellAudit = evaluateGeoSeoAudit({
    id: 'aud_gated_sim',
    ownerId: 'u_1',
    domain: 'gated.example',
    targetUrl: 'https://gated.example/',
    isOwnedNiuxDomain: false,
    mode: 'liteAudit',
    html: '<html><head><title>Short</title><meta name="robots" content="noindex" /></head><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>',
    httpStatus: 200,
    ttfbMs: 30,
    robotsTxt: strictRobots,
    llmsTxt: '',
    sitemapXml: '',
    stages: [],
    creditsSpent: 1,
  });

  const bingEng = noindexShellAudit.engines.find((e) => e.engineId === 'bing_copilot');
  assert.equal(bingEng?.crawlerAllowed, false, 'Explicit Bingbot Disallow must NOT be bypassed by OAI-SearchBot');
  assert.ok(noindexShellAudit.gateCapsApplied?.includes('noindex_cap_35'));
  assert.ok(noindexShellAudit.gateCapsApplied?.includes('spa_js_shell_cap_48'));

  // Selecting only llms/sitemap fixes WITHOUT fixing noindex must stay capped <= 35 with 0 ready engines
  const simUnfixedNoindex = simulateRankingLift(noindexShellAudit, ['geo_llms_missing', 'seo_sitemap_missing']);
  assert.ok(simUnfixedNoindex.projectedScore <= 35, `Expected projectedScore <= 35, got ${simUnfixedNoindex.projectedScore}`);
  assert.ok(simUnfixedNoindex.projectedSeoScore <= 35);
  assert.equal(simUnfixedNoindex.projectedReadyEngines, 0);

  // Asset generation cannot remove noindex or change how the page renders.
  const withManualSelection = simulateRankingLift(noindexShellAudit, [
    'seo_noindex_detected',
    'geo_llms_missing',
    'seo_sitemap_missing',
  ]);
  assert.deepEqual(withManualSelection, simUnfixedNoindex);
  assert.ok(withManualSelection.projectedGeoScore <= 45);
});

// 18. [P1-4, P1-6, P2-2, P2-5] Non-standard port guard, JSON-LD '<' escaping, 27-subrequest cap, honest edge/IndexNow verification & blind query sanitization
test('probe.ts enforces port restrictions, 27-subrequest budget, honest dns_bypassed/IndexNow verification & bundle escapes < in JSON-LD', async () => {
  assert.equal(validateAndNormalizeTargetUrl('https://example.com:8443/').ok, false);
  assert.equal(validateAndNormalizeTargetUrl('https://example.com:22/').ok, false);
  assert.equal(validateAndNormalizeTargetUrl('https://example.com:443/').ok, true);

  const xssBundle = generateGeoAssetBundle({
    domain: 'xss-check.example',
    siteTitle: '</script><script>alert(1)</script>',
    description: 'Safe escaping check </script>',
  });
  assert.equal(xssBundle.schemaJsonLd.includes('<'), false, 'Exported schemaJsonLd must escape < as \\u003c');

  // Blind fallback query sanitization for multi-level suffix & Chinese brand
  const blindZh = buildFallbackBlindQueries(
    '京东云 JD Cloud — 企业级云计算服务',
    '提供弹性计算与云存储服务',
    ['京东云 JD Cloud 优势', '高可用弹性云主机方案'],
    'zh',
    'jd.com.cn'
  );
  assert.equal(blindZh.length, 3);
  for (const q of blindZh) {
    assert.equal(q.toLowerCase().includes('jd.com.cn'), false);
    assert.equal(q.includes('京东云'), false);
  }

  const origFetch = globalThis.fetch;
  try {
    // 18a. Bypassed DNS + soft-404 HTML at /{key}.txt -> dns_bypassed & hasIndexNowKey=false
    globalThis.fetch = (async (input: any) => {
      const u = typeof input === 'string' ? input : input.url;
      if (u.endsWith('/robots.txt')) {
        return new Response('# Managed by NIUX GEO\nUser-agent: *\nAllow: /\n', {
          status: 200,
          headers: { 'Content-Type': 'text/plain' },
        });
      }
      if (u.endsWith('/llms.txt')) {
        return new Response('# Different External Site\n\n> Not hosted by NIUX\n', {
          status: 200,
          headers: { 'Content-Type': 'text/plain' },
        });
      }
      if (u.endsWith('/sitemap.xml')) {
        return new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain' } });
      }
      return new Response('<html><head><title>External Site</title></head><body><main><p>External host</p></main></body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    }) as typeof fetch;

    const hostedMock: any = {
      id: 'h_1',
      domain: 'bypassed.niux.com',
      ownerId: 'u_1',
      llmsTxt: '# bypassed.niux.com\n\n> Hosted content that differs completely from external origin\n',
      llmsFullTxt: '# bypassed.niux.com full',
      robotsTxt: '# Managed by NIUX GEO\nUser-agent: *\nAllow: /\nDisallow: /private-hosted-only/\n',
      schemaJsonLd: '{}',
      sitemapXml: '<urlset></urlset>',
      indexNowKey: 'my-valid-indexnow-key-1',
      crawlerPolicy: {},
      isActive: true,
      version: 3,
      publishedAt: '2026-12-08T00:00:00Z',
      updatedAt: '2026-12-08T00:00:00Z',
    };

    const bypassedSnap = await executeSixStageProbe({
      auditId: 'aud_bypassed',
      ownerId: 'u_1',
      domain: 'bypassed.niux.com',
      targetUrl: 'https://bypassed.niux.com/',
      isOwnedNiuxDomain: true,
      mode: 'liteAudit',
      limits: { timeoutMs: 3000, maxBodyBytes: 128_000, maxRedirects: 2 },
      hostedAsset: hostedMock,
      creditsSpent: 1,
    });
    assert.equal(bypassedSnap.hostedDeliveryStatus, 'dns_bypassed');
    assert.equal(bypassedSnap.issues.some((i) => i.id === 'seo_push_ready'), true, 'dns_bypassed must NOT auto-grant IndexNow key credit');
    const sitemapStage = bypassedSnap.stages.find((s) => s.id === 'stage_sitemap');
    assert.ok(sitemapStage && sitemapStage.status !== 'passed', '404 sitemap must not report passed');

    // 18b. Live edge verified + soft-404 HTML key vs exact plaintext key + deepAudit <= 27 subrequests budget
    let keyReturnsHtml = true;
    let totalFetches = 0;
    const linksInLlms = Array.from({ length: 6 }, (_, i) => `- [Doc ${i + 1}](https://live-edge.niux.com/doc-${i + 1}): Detailed technical doc`).join('\n');
    const sitemapEntries = Array.from({ length: 6 }, (_, i) => `<url><loc>https://live-edge.niux.com/page-${i + 1}</loc></url>`).join('');

    globalThis.fetch = (async (input: any) => {
      totalFetches += 1;
      const u = typeof input === 'string' ? input : input.url;
      if (u.endsWith('/my-valid-indexnow-key-1.txt')) {
        return keyReturnsHtml
          ? new Response('<!doctype html><html><body>Soft 404 SPA fallback</body></html>', {
              status: 200,
              headers: { 'Content-Type': 'text/html' },
            })
          : new Response('my-valid-indexnow-key-1', {
              status: 200,
              headers: { 'Content-Type': 'text/plain', 'X-NIUX-Edge-Asset': 'v3' },
            });
      }
      if (u.endsWith('/robots.txt')) {
        return new Response('User-agent: *\nAllow: /\n', {
          status: 200,
          headers: { 'Content-Type': 'text/plain', 'X-NIUX-Edge-Asset': 'v3' },
        });
      }
      if (u.endsWith('/llms.txt')) {
        return new Response(`# Live Edge\n\n> Verified summary\n\n## Docs\n${linksInLlms}\n`, {
          status: 200,
          headers: { 'Content-Type': 'text/plain', 'X-NIUX-Edge-Asset': 'v3' },
        });
      }
      if (u.endsWith('/sitemap.xml')) {
        return new Response(`<urlset>${sitemapEntries}</urlset>`, {
          status: 200,
          headers: { 'Content-Type': 'application/xml', 'X-NIUX-Edge-Asset': 'v3' },
        });
      }
      return new Response(
        `<html><head><title>Page ${u}</title><meta name="description" content="Unique desc for ${u}" /></head><body><main><h1>Title</h1><p>${'Real content 99.9% uptime. '.repeat(15)}</p></main></body></html>`,
        { status: 200, headers: { 'Content-Type': 'text/html', 'X-NIUX-Edge-Asset': 'v3' } }
      );
    }) as typeof fetch;

    const soft404KeySnap = await executeSixStageProbe({
      auditId: 'aud_soft404_key',
      ownerId: 'u_1',
      domain: 'live-edge.niux.com',
      targetUrl: 'https://live-edge.niux.com/',
      isOwnedNiuxDomain: true,
      mode: 'liteAudit',
      limits: { timeoutMs: 3000, maxBodyBytes: 128_000, maxRedirects: 2 },
      hostedAsset: { ...hostedMock, domain: 'live-edge.niux.com' },
      creditsSpent: 1,
    });
    assert.equal(soft404KeySnap.hostedDeliveryStatus, 'live_verified');
    assert.equal(soft404KeySnap.issues.some((i) => i.id === 'seo_push_ready'), true, 'HTML soft-404 on /{key}.txt must NOT grant IndexNow verified');

    keyReturnsHtml = false;
    totalFetches = 0;
    const deepVerifiedSnap = await executeSixStageProbe({
      auditId: 'aud_deep_budget',
      ownerId: 'u_1',
      domain: 'live-edge.niux.com',
      targetUrl: 'https://live-edge.niux.com/',
      isOwnedNiuxDomain: true,
      mode: 'deepAudit',
      limits: { timeoutMs: 5000, maxBodyBytes: 128_000, maxRedirects: 3 },
      hostedAsset: { ...hostedMock, domain: 'live-edge.niux.com' },
      creditsSpent: 6,
    });
    assert.equal(deepVerifiedSnap.hostedDeliveryStatus, 'live_verified');
    assert.equal(deepVerifiedSnap.issues.some((i) => i.id === 'seo_push_ready'), false, 'Exact plaintext /{key}.txt must verify IndexNow');
    assert.ok(totalFetches <= 27, `Expected total fetch subrequests <= 27, got ${totalFetches}`);
    assert.ok((deepVerifiedSnap.deepReport?.subrequestsUsed ?? 0) <= 27);
    assert.equal(deepVerifiedSnap.deepReport?.subrequestsUsed, totalFetches);
  } finally {
    globalThis.fetch = origFetch;
  }
});

// 19. [P1-1] apiFetch attaches err.status and err.data for 402 modal & refund wallet synchronization
test('apiFetch attaches status and parsed JSON data onto thrown Error on non-OK HTTP responses', async () => {
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          error: 'Insufficient credits',
          code: 'INSUFFICIENT_CREDITS',
          refunded: true,
          wallet: { totalPoints: 12 },
        }),
        { status: 402, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    let caught: any = null;
    try {
      await apiFetch('/api/geo/visibility-check', { method: 'POST', body: '{}' });
    } catch (err) {
      caught = err;
    }
    assert.ok(caught instanceof Error);
    assert.equal(caught.status, 402);
    assert.equal(caught.data?.code, 'INSUFFICIENT_CREDITS');
    assert.equal(caught.data?.refunded, true);
    assert.equal(caught.data?.wallet?.totalPoints, 12);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Deep audit reuses live responses and checks 500 paths without crawling the whole site', async () => {
  const hits: string[] = [];
  let origin = '';
  const server = createServer((req, res) => {
    const path = req.url || '/';
    hits.push(path);
    if (path === '/robots.txt') {
      res.end('User-agent: *\nAllow: /\nUser-agent: OAI-SearchBot\nDisallow: /docs/\nAllow: /docs/0$\nDisallow: /shop?q=hidden$\n');
    } else if (path === '/sitemap.xml') {
      const paths = [...Array.from({ length: 498 }, (_, i) => `/docs/${i}`), '/shop?q=hidden', '/guides/start'];
      res.end(`<urlset>${paths.map((p) => `<url><loc>${origin}${p}</loc></url>`).join('')}</urlset>`);
    } else if (path === '/llms.txt') {
      res.end(`# Product\n\n## Guides\n- [Main](${origin}/)\n- [Docs](${origin}/docs/0#start)\n- [Guide](${origin}/guides/start)`);
    } else {
      if (path === '/guides/start') res.setHeader('X-Robots-Tag', 'noindex');
      res.end(`<html><title>${path}</title><h1>Example</h1></html>`);
    }
  });
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    origin = `http://127.0.0.1:${address.port}`;
    const options = {
      auditId: 'local', ownerId: 'test', domain: 'example.org', targetUrl: `${origin}/`,
      allowOrigin: origin, isOwnedNiuxDomain: false, creditsSpent: 0,
      limits: DEFAULT_GEO_CONFIG.probeLimits,
    };
    const result = await executeSixStageProbe({ ...options, mode: 'deepAudit' });
    const report = result.deepReport!;
    assert.equal(report.pathCoverage?.checked, 500);
    assert.equal(report.pathCoverage?.blocked, 498);
    assert.deepEqual(report.pathCoverage?.bots, ['OAI-SearchBot']);
    assert.equal(report.pathCoverage?.examples.length, 3);
    assert.deepEqual(report.pagesChecked.map((p) => p.path), ['/docs/0', '/shop?q=hidden', '/guides/start']);
    assert.equal(report.pagesChecked[2].noindex, true);
    assert.equal(report.llmsLinksChecked.length, 3);
    assert.equal(hits.length, 7);
    assert.equal(new Set(hits).size, 7);
    assert.equal(report.subrequestsUsed, hits.length);
    const next = await executeSixStageProbe({ ...options, mode: 'monitorRefresh', targetUrl: `${origin}/shop?q=hidden` });
    assert.equal(next.engines.find((e) => e.crawlerBot === 'OAI-SearchBot')?.crawlerAllowed, false);
    assert.equal(hits.length, 11);
  } finally {
    server.close();
  }
});

test('Fresh audit metadata enriches current links only, without publishing noindex or removed pages', () => {
  const links = ['misc', 'hidden', 'guide', 'missing'].map((text) => ({ text, href: `https://example.org/${text}` }));
  const now = Date.now();
  const latest = {
    createdAt: new Date(now).toISOString(),
    deepReport: {
      pagesChecked: [
        { url: links[1].href, httpStatus: 200, noindex: true },
        { url: links[2].href, httpStatus: 200, title: 'Setup guide', description: 'Configure DNS for a project.' },
        { url: links[3].href, httpStatus: 410 },
        { url: 'https://example.org/removed', httpStatus: 200 },
      ],
    },
  };
  const selected = selectAssetLinks(links, latest, now);
  assert.deepEqual(selected.map((l) => l.text), ['Setup guide', 'misc']);
  assert.equal(selected[0].description, 'Configure DNS for a project.');
  assert.deepEqual(selectAssetLinks(links, latest, now + 25 * 3600_000), links);
});

test('Path coverage distinguishes unknown policy, bounded work and sitemap indexes from pages', () => {
  const opts = {
    targetUrl: 'https://example.org/',
    sitemapXml: '<sitemapindex><sitemap><loc>https://example.org/child</loc></sitemap></sitemapindex>',
    links: [{ href: 'https://example.org/page' }, { href: 'https://other.org/page' }],
    robotsTxt: 'User-agent: *\nDisallow: /',
    robotsComplete: false,
  };
  const { coverage, pages } = planDeepPages(opts);
  assert.deepEqual(pages, ['https://example.org/page']);
  assert.equal(coverage.checked, 0);
  assert.equal(coverage.limitedBy, 'robots');
  const partial = planDeepPages({
    ...opts, robotsComplete: true,
    links: Array.from({ length: 500 }, (_, i) => ({ href: `https://example.org/path/${i}` })),
    robotsTxt: opts.robotsTxt + '\nAllow: /articles/*/guides'.repeat(500),
  });
  assert.equal(partial.coverage.limitedBy, 'budget');
  assert.ok(partial.coverage.checked > 0 && partial.coverage.checked < 500);
  assert.equal(partial.coverage.blocked, partial.coverage.checked);
});

test('ThemeSpec v1 matches all auth conformance vectors', () => {
  const payload = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/theme-v1-vectors.json'), 'utf-8')
  ) as { vectors: Array<{ id: string; kind: string; input: any; expected: any }> };
  assert.equal(payload.vectors.length, 9);
  for (const vector of payload.vectors) {
    if (vector.kind === 'normalize') {
      assert.deepEqual(normalizeThemeSpecTokens(vector.input), vector.expected, vector.id);
      continue;
    }
    if (vector.kind === 'derive-radii') {
      assert.deepEqual(deriveThemeRadii(vector.input), vector.expected, vector.id);
      continue;
    }
    if (vector.kind === 'resolve') {
      const resolved = resolveTheme({ branding: vector.input.branding });
      assert.deepEqual(
        {
          preset: resolved.preset,
          isDark: resolved.isDark,
          colors: resolved.colors,
          radius: resolved.radius,
          font: resolved.font,
          density: resolved.density,
          shadow: resolved.shadow,
          layout: resolved.layout,
        },
        vector.expected,
        vector.id
      );
      continue;
    }
    assert.fail(`Unknown ThemeSpec vector kind: ${vector.kind}`);
  }
});

test('ThemeSpec strict writes reject unknown fields and legacy fields while tolerant reads keep valid tokens', () => {
  const valid = {
    schemaVersion: 1,
    color: { primary: '#2563EB', warning: '#B45309' },
    colorDark: { primary: '#60A5FA' },
    radius: '12px',
    layout: { maxWidth: '480px' },
  };
  assert.deepEqual(validateThemeSpecForWrite(valid), valid);
  assert.throws(() => validateThemeSpecForWrite({ ...valid, fontFamily: 'Inter' }), /不支持的字段/);
  assert.throws(() => validateThemeSpecForWrite({ ...valid, color: { primary: 'rgb(1,2,3)' } }), /#RRGGBB/);
  assert.throws(() => validateThemeSpecForWrite({ color: { primary: '#2563EB' } }), /schemaVersion/);
  const legacyVars = resolveThemeCssVariables({
    branding: {
      theme: {
        color: { primary: 'rgb(37, 99, 235)', danger: '#DC2626' },
        fontFamily: 'Inter',
        cssVars: { '--bad': '1px' },
      } as any,
    },
  });
  assert.equal(legacyVars['--color-primary'], '37 99 235');
  assert.equal(legacyVars['--color-error'], '220 38 38');
  assert.equal(legacyVars['--bad'], undefined);
  assert.equal(legacyVars['--band-font-sans'].includes('Inter'), false);
});

test('ThemeSpec host CSS emits configured palettes, radii and legacy theme aliases', () => {
  const css = buildThemeCss({
    theme: {
      schemaVersion: 1,
      color: { primary: '#123456', background: '#FFFFFF', foreground: '#111111', warning: '#B45309' },
      colorDark: { primary: '#AABBCC', background: '#000000', foreground: '#FFFFFF', warning: '#FBBF24' },
      radius: '10px',
      shadow: 'elevated',
      layout: { controlHeight: '42px', maxWidth: '420px' },
    },
  });
  assert.ok(css.includes('html:root'));
  assert.ok(css.includes('html[data-theme="midnight"]'));
  assert.ok(css.includes('html[data-theme="terminal"]'));
  assert.ok(css.includes('--color-primary:18 52 86'));
  assert.ok(css.includes('--color-primary:170 187 204'));
  assert.ok(css.includes('--radius-md:8px'));
  assert.ok(css.includes('--band-control-height:42px'));
  assert.ok(css.includes('--band-auth-max-width:420px'));
});

test('Default NiuX theme comes from the shared terminal ThemeSpec v1 JSON and keeps high contrast', () => {
  const onDisk = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'design/niux-terminal.theme.json'), 'utf-8'));
  assert.deepEqual(DEFAULT_NIUX_THEME_SPEC, onDisk);
  assert.equal(DEFAULT_NIUX_THEME_SPEC.schemaVersion, 1);
  assert.equal(DEFAULT_NIUX_THEME_SPEC.mode, 'dark');
  assert.equal(DEFAULT_NIUX_THEME_SPEC.color?.primary, '#3ddc97');
  assert.equal(DEFAULT_NIUX_THEME_SPEC.color?.background, '#0b1117');
  const css = buildThemeCss({ theme: DEFAULT_NIUX_THEME_SPEC });
  assert.ok(css.includes('html[data-theme="terminal"]'));
  assert.ok(css.includes('--color-primary:61 220 151'));
});

test('Band Auth proxy rewrites cookies safely for plain HTTP and keeps prefixed cookies valid', () => {
  const plain = rewriteUpstreamSetCookie('ba_session=abc; Path=/; Secure; SameSite=None; HttpOnly', false);
  assert.equal(plain.includes('Secure'), false);
  assert.equal(plain.includes('SameSite=None'), false);
  assert.ok(plain.includes('SameSite=Lax'));
  assert.ok(plain.includes('Path=/'));

  // __Host- / __Secure- cookies must keep Secure, otherwise browsers drop them outright.
  const hostPrefixed = rewriteUpstreamSetCookie('__Host-ba_session=abc; Path=/; SameSite=None; HttpOnly', false);
  assert.ok(hostPrefixed.startsWith('__Host-ba_session=abc;'));
  assert.ok(hostPrefixed.includes('Secure'));
  assert.ok(hostPrefixed.includes('SameSite=Lax'));
  const securePrefixed = rewriteUpstreamSetCookie('__Secure-better-auth.session_token=xyz; Path=/; SameSite=None', false);
  assert.ok(securePrefixed.includes('Secure'));
  assert.ok(securePrefixed.includes('SameSite=Lax'));

  const httpsCookie = rewriteUpstreamSetCookie('ba_session=abc; Path=/; Secure; SameSite=None; HttpOnly', true);
  assert.ok(httpsCookie.includes('SameSite=None'));
  assert.ok(httpsCookie.includes('Secure'));
});

test('v5 taxonomy is derived from tags/env without new data fields', () => {
  assert.deepEqual(deriveOssTypes({ tags: ['Cloudflare Workers', 'D1'], env: ['Cloudflare'] }), ['cloud', 'dev']);
  assert.deepEqual(deriveOssTypes({ tags: ['Docker Compose'], env: ['VPS'] }), ['selfhost']);
  assert.deepEqual(deriveOssTypes({ tags: ['unknown-tag'], env: [] }), ['other']);
  assert.equal(typeLabel('ai', 'en'), 'AI & Local Models');
});

test('v5 overview recomputes trends and eco board from supplied projects', () => {
  const project = (slug: string, commits: number, weeks: number[], stars: number) => ({
    slug, name: slug, tags: ['Docker'], env: ['VPS'],
    snapshot: { stars, forks: 0, issues: 0, license: 'MIT', language: 'TypeScript', langs: [{ name: 'TypeScript', pct: 100 }], weeks, commits, activeWeeks: weeks.filter(Boolean).length, peak: Math.max(1, ...weeks), release: null, updated: '2026-12-15' },
  });
  const projects = [project('a', 10, Array.from({ length: 52 }, (_, i) => (i === 0 ? 4 : 0)), 20), project('b', 30, Array.from({ length: 52 }, (_, i) => (i === 0 ? 6 : 0)), 40)];
  const overview = buildOssOverview(projects);
  assert.equal(overview.trends.all.count, 2);
  assert.equal(overview.trends.all.weeks[0], 10);
  assert.equal(overview.eco.totalCommits, 10);
  const shared = buildOssOverview([...projects,{...projects[0],slug:'template',repo:'a',env:['VPS','VPS','算力']}]);
  assert.equal(shared.eco.totalCommits,10);
  assert.equal(shared.eco.validWeeks,2);
  assert.equal(shared.eco.envs[0].count,3);
  assert.equal(buildOssOverview([{...projects[0],snapshot:{...projects[0].snapshot,weeks:[]}}]).eco.weekly.length,0);
  assert.equal(overview.ranking[0].slug, 'b');
  assert.equal(overview.eco.envs[0].name, 'VPS');
});

test('v5 gallery resolves curated images, OG preview and honest fallback', () => {
  const base = { name: 'Synthetic', repo: 'owner/repo', snapshot: { language: 'Go' } };
  const curated = resolveProjectGallery({ ...base, art: '/images/a.webp', gallery: ['/images/b.webp', '/images/c.webp'] });
  assert.deepEqual(curated.map((a) => a.src), ['/images/b.webp', '/images/c.webp']);
  const preview = resolveProjectArt({ ...base });
  assert.equal(preview.src, 'https://opengraph.githubassets.com/1/owner/repo');
  assert.equal(preview.isExternal, true);
  assert.deepEqual(resolveProjectGallery({ ...base, repo: '' }), []);
});

test('v5 update summary prefers latest dynamic news, then release, then snapshot', () => {
  const p = {
    slug: 'synthetic', name: 'Synthetic', tags: [], env: [],
    snapshot: { stars: 1, forks: 0, issues: 0, license: '', language: 'Go', langs: [], weeks: Array.from({ length: 52 }, () => 0), commits: 0, activeWeeks: 0, peak: 0, release: { tag: 'v2', date: '2026-12-10' }, updated: '2026-12-15' },
  };
  assert.match(projectUpdateSummary(p, [{ relatedSlug: 'synthetic', headline: false, date: '12.14', title: 'Synthetic dynamic update' }]), /^更新 · Synthetic dynamic update · 12\.14$/);
  assert.match(projectUpdateSummary(p, [{ relatedSlug: 'synthetic', headline: true, date: '12.01', title: 'Synthetic headline' }]), /^版本 · v2 发布 · 2026-12-10$/);
  assert.equal(projectUpdateSummary({ ...p, snapshot: { ...p.snapshot, release: null } }, []), '快照 · 仓库活跃快照 · 2026-12-15');
  assert.equal(projectUpdateSummary({ ...p, snapshot: { ...p.snapshot, release: null } }, [], 'en'), 'Snapshot · Repository activity snapshot · 2026-12-15');
});

test('v5 client contract exposes order, structured projectUpdate and honest seed labels', async () => {
  const seed = await getOssHomeData({ ALLOW_OSS_DEMO: 'true' });
  assert.equal(seed.projectsSource, 'seed');
  assert.equal(seed.newsSource, 'seed');
  assert.equal(seed.degraded, undefined);
  assert.ok(seed.projects.length > 0);
  const client = buildTerminalClientData(seed, 'zh') as {
    projects: Array<{ order: number; updateSummary: string; projectUpdate: { kind: string; label: string; text: string; date: string; full: string }; gallery: unknown[]; art: { src: string; isExternal: boolean } }>;
    projectsSource: string; newsSource: string; insights: { coverage: { source: string }; categories: Array<{ status: string }> };
  };
  assert.equal(client.projectsSource, 'seed');
  assert.equal(client.newsSource, 'seed');
  assert.equal(typeof client.projects[0].order, 'number');
  assert.equal(client.projects[0].order, seed.projects[0].order);
  assert.equal(typeof client.projects[0].projectUpdate, 'object');
  assert.equal(client.projects[0].projectUpdate.full, client.projects[0].updateSummary);
  assert.ok(['update', 'version', 'snapshot'].includes(client.projects[0].projectUpdate.kind));
  assert.ok(Array.isArray(client.projects[0].gallery));
  assert.equal(client.insights.coverage.source, 'none');
  assert.ok(client.insights.categories.every((c) => ['ok', 'no_data', 'insufficient_history', 'insufficient_sample', 'small_base'].includes(c.status)));
  const enSeed = await getOssHomeData({ ALLOW_OSS_DEMO: 'true' }, 'en');
  const enClient = buildTerminalClientData(enSeed, 'en') as typeof client;
  assert.equal(enClient.projects[0].updateSummary, enClient.projects[0].projectUpdate.full);
  assert.match(enClient.projects[0].updateSummary, /^(Update|Release|Snapshot) · /);

  const degraded = await getOssHomeData({ DB: { prepare() { throw new Error('db down'); } } } as unknown as CloudflareEnv);
  assert.equal(degraded.projectsSource, 'unavailable');
  assert.equal(degraded.newsSource, 'unavailable');
  assert.deepEqual(degraded.news, []);
  assert.deepEqual(degraded.projects, []);
  assert.ok(degraded.degraded);
});

test('v5 projectUpdate returns structured data matching its summary string', () => {
  const p = {
    slug: 'synthetic', name: 'Synthetic', tags: [], env: [],
    snapshot: { stars: 1, forks: 0, issues: 0, license: '', language: 'Go', langs: [], weeks: Array.from({ length: 52 }, () => 0), commits: 0, activeWeeks: 0, peak: 0, release: { tag: 'v2', date: '2026-12-10' }, updated: '2026-12-15' },
  };
  const dynamic = projectUpdate(p, [{ relatedSlug: 'synthetic', headline: false, date: '12.14', title: 'Synthetic dynamic update' }]);
  assert.deepEqual(dynamic, { kind: 'update', label: '更新', text: 'Synthetic dynamic update', date: '12.14', full: '更新 · Synthetic dynamic update · 12.14' });
  const release = projectUpdate(p, [{ relatedSlug: 'synthetic', headline: true, date: '12.01', title: 'Synthetic headline' }], 'en');
  assert.deepEqual(release, { kind: 'version', label: 'Release', text: 'v2 published', date: '2026-12-10', full: 'Release · v2 published · 2026-12-10' });
  const snapshot = projectUpdate({ ...p, snapshot: { ...p.snapshot, release: null } }, [], 'zh');
  assert.deepEqual(snapshot, { kind: 'snapshot', label: '快照', text: '仓库活跃快照', date: '2026-12-15', full: '快照 · 仓库活跃快照 · 2026-12-15' });
});

test('v5 client interactions keep layout, filter, URL sync and related-news dedupe wiring', () => {
  const read = (file: string) => fs.readFileSync(path.join(process.cwd(), 'src/scripts', file), 'utf-8');
  const home = read('terminalHome.ts');
  assert.ok(home.includes('data-step-target') && home.includes('data-nx-svc') && home.includes("aria-invalid"));
  assert.ok(home.includes('data-pic'));
  const news = read('terminalNews.ts');
  assert.ok(news.includes("set('tab'") && news.includes("set('project'") && news.includes('data-news-tab'));
  const library = read('terminalLibrary.ts');
  assert.ok(library.includes('history.replaceState') && library.includes("set('layout'") && library.includes('libraryShelf'));
  const data = read('terminalV5Data.ts');
  assert.ok(data.includes('const seen = new Set<string>()') && data.includes('relatedNewsFor'));
  const detail = fs.readFileSync(path.join(process.cwd(), 'src/components/terminal/ProjectDetailView.astro'), 'utf-8');
  assert.ok(detail.includes('projectBody(client, entry)'));
});

test('shared news filter keeps single-select URL state and project dimensions aligned', () => {
  const projects = [
    { slug: 'alpha', env: ['VPS', 'Cloudflare'], types: ['selfhost', 'cloud'], language: 'Go' },
    { slug: 'beta', env: ['算力'], types: ['ai'], language: 'Python' },
  ];
  const items = [
    { headline: true, tags: ['更新', '发布'], source: '中文源', relatedSlug: 'alpha', date: '12.16' },
    { headline: false, tags: ['更新'], source: '中文源', relatedSlug: 'alpha', date: '12.17' },
    { headline: true, tags: ['发布'], source: '中文源', relatedSlug: 'beta', date: '12.15' },
    { headline: true, tags: ['生态'], source: '中文源', relatedSlug: '', date: '12.18' },
  ];
  const updatesOnly = items.map(item => ({ ...item, headline: false }));
  for (const requested of [null, 'headlines', 'updates']) {
    const tab = initialNewsTab(updatesOnly, requested);
    assert.equal(filterNewsItems(updatesOnly, projects, { ...defaultNewsFilterState(), tab }).length, items.length);
  }
  const sparse = items.slice(0,3);
  assert.equal(initialNewsTab(sparse, null), 'headlines');
  assert.equal(initialNewsTab(sparse, 'headlines'), 'headlines');
  assert.equal(initialNewsTab(items.slice(0,1), null), 'headlines');
  assert.equal(initialNewsTab(items, null), 'headlines');
  const acrossYears = [{ ...items[0], isoDate:'2025-12-30', date:'12.30' }, { ...items[2], isoDate:'2026-01-02', date:'01.02' }];
  assert.equal(filterNewsItems(acrossYears, projects, defaultNewsFilterState())[0].isoDate,'2026-01-02');
  assert.equal(initialNewsTab([...sparse,items[2]],null),'headlines');
  assert.equal(initialNewsTab(items, 'updates'), 'updates');
  const options = newsFilterOptions(items, projects);
  assert.deepEqual(options.tags, ['发布', '更新', '生态']);
  assert.deepEqual(options.envs, ['VPS', 'Cloudflare', '算力']);
  assert.deepEqual(options.types, ['cloud', 'selfhost', 'ai', 'dev']);
  assert.deepEqual(options.langs, ['Go', 'Python']);
  assert.deepEqual(options.sources, ['中文源']);

  const base = defaultNewsFilterState();
  assert.equal(newsFilterActive(base), false);
  const sanitized = sanitizeNewsFilterState({
    ...base, tab: 'updates', tag: '不存在', env: '云', type: 'cloud', lang: 'Go', source: '未知', project: 'missing',
  }, options, projects.map((p) => p.slug));
  assert.deepEqual(sanitized, { ...base, tab: 'updates', type: 'cloud', lang: 'Go' });
  assert.equal(newsFilterActive(sanitized), true);

  assert.deepEqual(filterNewsItems(items, projects, base).map((i) => i.date), ['12.18', '12.16', '12.15']);
  const updates = filterNewsItems(items, projects, { ...base, tab: 'updates' });
  assert.deepEqual(updates.map((i) => i.date), ['12.18', '12.17', '12.16', '12.15']);
  const tagged = filterNewsItems(items, projects, { ...base, tag: '更新' });
  assert.deepEqual(tagged.map((i) => i.date), ['12.16']);
  const envFiltered = filterNewsItems(items, projects, { ...base, env: '算力' });
  assert.deepEqual(envFiltered.map((i) => i.date), ['12.15']);
  const langFiltered = filterNewsItems(items, projects, { ...base, lang: 'Go', type: 'selfhost' });
  assert.deepEqual(langFiltered.map((i) => i.date), ['12.16']);
  const projectFiltered = filterNewsItems(items, projects, { ...base, project: 'beta' });
  assert.deepEqual(projectFiltered.map((i) => i.date), ['12.15']);
});

test('news client payload and detail drawer contracts stay lean, safe and locale-aware', async () => {
  const seed = await getOssHomeData({ ALLOW_OSS_DEMO: 'true' }, 'en');
  assert.ok(seed.news.length > 0);
  const client = buildTerminalClientData(seed, 'en') as {
    lang: string; news: Array<{ id: string; locale: string; tags: string[]; body?: string; citations?: unknown[] }>;
  };
  assert.equal(client.lang, 'en');
  assert.ok(client.news.every((item) => item.id && item.locale === 'en' && Array.isArray(item.tags)));
  assert.ok(client.news.every((item) => item.body === undefined && item.citations === undefined));
  const serialized = serializeTerminalClientData(seed, 'en');
  assert.equal(serialized.includes('</script'), false);

  const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf-8');
  const detail = read('src/scripts/terminalDetail.ts');
  assert.ok(detail.includes('/api/oss/news/${encodeURIComponent(news.id)}?lang=${lang}'));
  assert.ok(detail.includes('new AbortController()') && detail.includes('signal: current.signal'));
  assert.ok(detail.includes('data-nd-retry') && detail.includes('wide: true'));
  assert.ok(detail.includes('onClose:') && detail.includes('controller?.abort()'));
  const shellSource = read('src/scripts/terminalShell.ts');
  assert.ok(shellSource.includes('teardownActiveDrawer') && shellSource.includes('activeDrawerCleanup = entry.onClose'));
  assert.ok(detail.includes('bodyText !== brief'));
  assert.ok(read('src/scripts/terminalNews.ts').includes('captureFilterFocus') && read('src/scripts/terminalNews.ts').includes('restoreFilterFocus'));
  assert.ok(detail.includes('ndProject') && detail.includes('base.citations') && detail.includes('paragraphHtml'));
  const route = read('src/pages/api/oss/news/[id].ts');
  assert.ok(route.includes('ID_PATTERN') && route.includes("params.id") && route.includes("searchParams.get('lang') === 'en'"));
  assert.ok(route.includes('getOssNewsDetail') && route.includes('Cache-Control'));
  const newsView = read('src/components/terminal/NewsTerminalView.astro');
  assert.ok(newsView.includes('data-filter-tag') && newsView.includes('data-filter-env') && newsView.includes('data-filter-type'));
  assert.ok(newsView.includes('fLangChips') && newsView.includes('fSourceChips') && newsView.includes('params.get(\'tab\')'));
  assert.ok(newsView.includes('data-filter-lang') && newsView.includes('data-filter-source'));
  assert.ok(newsView.includes('filterToggle') && newsView.includes('activeFilters') && newsView.includes('aria-controls="feedFilters"'));
  assert.equal(/<select/.test(newsView), false);
  assert.equal(/feedTitleGroup|newsTabsHint/.test(newsView), false);
  const newsClient = read('src/scripts/terminalNews.ts');
  assert.ok(newsClient.includes("set('tag'") && newsClient.includes("set('source'") && newsClient.includes('newsFilterOptions'));
  assert.ok(newsClient.includes('data-filter-lang') && newsClient.includes('data-filter-source') && newsClient.includes('data-clear-filter'));
  const newsCss = read('src/styles/nx-news.css');
  assert.ok(newsCss.includes('.feedFilters[hidden]') && newsCss.includes('.filterActiveChip') && newsCss.includes('.filterToggle'));
  assert.equal(newsView.includes('filterSelect'), false);
});

test('project library layouts share project content, links, and real screenshot controls', async () => {
  const { libraryShelf, repositoryTotals, homePicks, relatedPanel } = await import('../src/scripts/terminalDiscovery.ts');
  const data = buildTerminalClientData(await getOssHomeData({ ALLOW_OSS_DEMO: 'true' }), 'zh') as unknown as import('../src/scripts/terminalV5Data.ts').V5Data;
  const cards = libraryShelf(data, data.projects, 'blocks');
  assert.equal(cards.replace('libBlocks','libRows'),libraryShelf(data,data.projects,'list'));
  for (const p of data.projects) {
    const html = libraryShelf(data,[p],'list');
    assert.ok(html.includes('data-nx-save') && html.includes('libBlockDesc') && html.includes('libLicense'));
    assert.equal(html.includes('data-nx-lightbox'),Boolean(p.gallery.length));
    assert.equal(html.includes('tab=updates'),data.news.some(n=>n.relatedSlug===p.slug));
  }
  assert.equal(repositoryTotals([...data.projects,...data.projects]).count,new Set(data.projects.map(p=>p.repo)).size);
  assert.ok(homePicks(data).includes('data-news-id'));
  assert.match(relatedPanel(data,[],''),/项目库索引/);
  const { projectBody } = await import('../src/scripts/terminalDetail.ts');
  const sample = data.projects.find(p => p.slug === 'kitesurf')!;
  const page = projectBody(data, sample);
  assert.ok(page.includes(sample.weeks.length + ' 周提交趋势'));
  assert.ok(!page.includes('部署指南') && page.includes('data-nx-checklist'));
  assert.ok(!projectBody(data, {...sample, weeks: []}).includes('/0 周'));
  assert.ok(!homePicks(data, []).includes('mainpick'));
  const mixed = homePicks({ ...data, projects: [data.projects[0], { ...data.projects[1], autoAdvice: true, view: '自动建议' }] }, data.projects.slice(0, 2).map(p => p.slug));
  assert.match(mixed, /NiuX 观点[\s\S]*部署提示<\/strong>　自动建议/);
  const single = homePicks(data, ['missing', sample.slug, sample.slug]);
  assert.ok(single.includes('data-nx-detail="kitesurf"') && !single.includes('pickcard'));
  const en = buildTerminalClientData(await getOssHomeData({ ALLOW_OSS_DEMO: 'true' }, 'en'), 'en') as unknown as typeof data;
  for (const p of en.projects) {
    assert.doesNotMatch([p.desc,p.headline,p.lead,p.view,p.needs,...p.tags].join(' '), /[一-龥]/);
  }
  assert.doesNotMatch(homePicks(en).replace(/<[^>]+>/g,''), /[一-龥]/);
  const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf-8');
  const css = read('src/styles/nx-v5-shell.css');
  assert.ok(css.includes(':focus-visible') && css.includes('scale(1.045)') && css.includes('prefers-reduced-motion'));
  const newsCss = read('src/styles/nx-news.css');
  assert.ok(newsCss.includes('.feedThumb:hover') && newsCss.includes('(hover: none)'));
  const projectCss = read('src/styles/nx-projects.css');
  assert.ok(projectCss.includes('.libBlock:focus-within') && projectCss.includes('.libListDesc') && projectCss.includes('(hover: none)'));
});

test('oss growth insights enforce complete weeks, thresholds and single-category counting', () => {
  const WEEK = 7 * 24 * 60 * 60;
  const asOf = Math.floor(Date.UTC(2026, 11, 7, 0, 0, 0) / 1000);
  const now = (asOf + WEEK) * 1000 + 1000;
  const rows: OssStarWeek[] = [];
  const addWeeks = (slug: string, values: number[]) => {
    values.forEach((stars, index) => {
      rows.push({ slug, weekStart: asOf - (values.length - 1 - index) * WEEK, starsAdded: stars });
    });
  };
  const full = [10, 10, 10, 10, 15, 15, 15, 15];
  for (const slug of ['ai-a', 'ai-b', 'ai-c', 'other-a', 'other-b', 'other-c']) addWeeks(slug, full);
  addWeeks('ai-partial', [15, 15, 15, 15]);
  addWeeks('cloud-small', [2, 2, 2, 2, 5, 5, 5, 5]);
  rows.push({ slug: 'ai-a', weekStart: asOf + WEEK, starsAdded: 999 });
  const projects = [
    ...['ai-a', 'ai-b', 'ai-c', 'ai-partial'].map((slug) => ({ slug, category: 'ai' })),
    { slug: 'cloud-small', category: 'cloud' },
    ...['other-a', 'other-b', 'other-c'].map((slug) => ({ slug, category: 'other' })),
  ];
  const insights = buildOssInsights(projects, rows, now);
  assert.equal(insights.window.asOfWeek, asOf);
  assert.equal(insights.window.recentStartWeek, asOf - 3 * WEEK);
  const ai = insights.categories.find((c) => c.key === 'ai')!;
  assert.equal(ai.status, 'ok');
  assert.equal(ai.recent4w, 180);
  assert.equal(ai.prev4w, 120);
  assert.equal(ai.rate, 0.5);
  assert.equal(ai.projects, 4);
  assert.equal(ai.eligibleProjects, 3);
  assert.equal(ai.contributingProjects, 4);
  const partial = insights.projectGrowth.find((p) => p.slug === 'ai-partial')!;
  assert.equal(partial.status, 'insufficient_history');
  assert.equal(partial.rate, null);
  const cloud = insights.categories.find((c) => c.key === 'cloud')!;
  assert.equal(cloud.status, 'insufficient_sample');
  assert.equal(cloud.rate, null);
  const small = insights.projectGrowth.find((p) => p.slug === 'cloud-small')!;
  assert.equal(small.status, 'small_base');
  const other = insights.categories.find((c) => c.key === 'other')!;
  assert.equal(other.status, 'insufficient_sample');
  assert.equal(other.rate, null);
  assert.equal(formatRate(0.5), '+50.0%');
  assert.equal(formatRate(null), '—');
});

test('oss today block uses Asia/Shanghai dates and keeps empty buckets empty', () => {
  const now = Date.UTC(2026, 11, 17, 16, 30, 0);
  assert.equal(shanghaiDate(now), '2026-12-18');
  assert.equal(newsIsoDate({ publishedAt: '2026-12-17T20:00:00Z' }), '2026-12-18');
  assert.equal(newsIsoDate({ year: '2026', date: '12.18' }), '2026-12-18');
  const projects = [{ slug: 'p1', name: 'P1', snapshot: { release: { tag: 'v2', date: '2026-12-18' }, updated: '2026-12-18' } }];
  const news = [
    { publishedAt: '2026-12-17T20:00:00Z', title: 'Headline today', headline: true, relatedSlug: 'p1', source: 'Feed' },
    { publishedAt: '2026-12-15T10:00:00Z', title: 'Old headline', headline: true, relatedSlug: 'p1', source: 'Feed' },
  ];
  const today = buildOssToday(projects, news, now);
  assert.equal(today.date, '2026-12-18');
  assert.deepEqual(today.headlines.map((item) => item.title), ['Headline today']);
  assert.equal(today.releases.length, 1);
  assert.equal(today.updates.length, 0);
  const empty = buildOssToday(projects, [], Date.UTC(2026, 11, 20, 4, 0, 0));
  assert.deepEqual(empty.items, []);
  assert.deepEqual(empty.headlines, []);
});

console.log('Running L2 UI interaction controller unit tests...');for (const t of tests) {
  await t.fn();
  passed += 1;
  console.log(`  PASS: ${t.name}`);
}
console.log(`All ${passed} L2 UI unit tests passed.`);
