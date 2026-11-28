import assert from 'node:assert/strict';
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
  compareBaselineVsLatest,
  computeDimensionSparklines,
  computeMultiSeriesTrend,
  computeRadarPolygon,
  evaluateCrawlerAccess,
  evaluateGeoSeoAudit,
  parseRobotsTxt,
  simulateRankingLift,
  validateAndNormalizeTargetUrl,
} from '../src/lib/geo/engine.ts';
import { generateGeoAssetBundle } from '../src/lib/geo/assets.ts';
import {
  DEFAULT_GEO_CONFIG,
  GEO_DIMENSION_REGISTRY,
  GEO_ENGINE_REGISTRY,
} from '../src/lib/geo/registry.ts';

let passed = 0;
const tests: Array<{ name: string; fn: () => Promise<void> | void }> = [];
const test = (name: string, fn: () => Promise<void> | void) => tests.push({ name, fn });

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
  assert.ok(sim.estimatedCitationLiftPct > 0);

  const bundle = generateGeoAssetBundle({
    domain: 'demo.niux.com',
    siteTitle: 'Demo NIUX Portal — Developer Tools & Docs',
    description: 'Comprehensive developer tools, documentation, and structured FAQ for search and generative AI engines.',
  });
  assert.ok(bundle.llmsTxt.includes('# Demo NIUX Portal'));
  assert.ok(bundle.robotsTxt.includes('User-agent: OAI-SearchBot'));
  assert.ok(bundle.robotsTxt.includes('User-agent: Baiduspider'));
  assert.ok(bundle.sitemapXml.includes('<urlset'));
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

console.log('Running L2 UI interaction controller unit tests...');
for (const t of tests) {
  await t.fn();
  passed += 1;
  console.log(`  PASS: ${t.name}`);
}
console.log(`All ${passed} L2 UI unit tests passed.`);
