// ./node_modules/.bin/esbuild scripts/verify-geo-probe.ts --bundle --platform=node --format=esm | node --input-type=module
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type ServerResponse } from 'node:http';
import test from 'node:test';
import { evaluateGeoSeoAudit, inspectSitemapXml } from '../src/lib/geo/engine';
import { buildGeoFacts } from '../src/lib/geo/facts';
import { dispatchSitemapPing, executeSixStageProbe, precheckIndexNowKey } from '../src/lib/geo/probe';
import type { GeoAuditSnapshot, GeoHostedAsset } from '../src/types';

const domain = 'probe.example';
const root = `https://${domain}`;
const ownerId = 'probe-test';
const key = 'example-key';
const robots = 'User-agent: *\nAllow: /\n';
const entry = (href: string) => `<url><loc>${href}</loc></url>`;
const map = (href: string) => `<urlset>${entry(href)}</urlset>`;
const html = '<!doctype html><html><head><title>Example site</title></head><body>Example</body></html>';
const hosted: GeoHostedAsset = {
  id: 'asset', domain, ownerId, isActive: true, indexNowKey: key, version: 1,
  robotsTxt: robots, llmsTxt: '', llmsFullTxt: '', schemaJsonLd: '', sitemapXml: '',
  crawlerPolicy: {}, publishedAt: '', updatedAt: '',
};

type Probe = (maxRedirects?: number, maxBodyBytes?: number, asset?: GeoHostedAsset, path?: string) => Promise<GeoAuditSnapshot>;

async function withSite(
  respond: (path: string, res: ServerResponse, origin: string) => void,
  check: (site: { origin: string; hits: string[]; probe: Probe }) => Promise<void>,
) {
  const hits: string[] = [];
  let origin = '';
  const server = createServer((req, res) => {
    const path = req.url || '/';
    hits.push(path);
    respond(path, res, origin);
  });
  function probe(maxRedirects = 1, maxBodyBytes = 256 * 1024, asset?: GeoHostedAsset, path = '/') {
    return executeSixStageProbe({
      auditId: 'audit', ownerId, domain, targetUrl: `${origin}${path}`, allowOrigin: origin,
      mode: 'deepAudit', limits: { timeoutMs: 3000, maxBodyBytes, maxRedirects },
      hostedAsset: asset, creditsSpent: 0, isOwnedNiuxDomain: false,
    });
  }
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    origin = `http://127.0.0.1:${address.port}`;
    await check({ origin, hits, probe });
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

function assertDiscovery(audit: GeoAuditSnapshot, expected: boolean[]) {
  const { hasRobotsTxt, hasLlmsTxt, hasSitemapXml } = audit.signals;
  assert.deepEqual([hasRobotsTxt, hasLlmsTxt, hasSitemapXml], expected);
  for (const [i, id] of ['stage_robots', 'stage_llms', 'stage_sitemap'].entries()) {
    assert.equal(audit.stages.find(s => s.id === id)?.status, expected[i] ? 'passed' : 'warning', id);
  }
}

test('HTML fallback, disguised text and HTML MIME cannot supply rules, links, maps or edge proof', async () => {
  let asHtml = false;
  await withSite((path, res, origin) => {
    if (path === '/') return void res.end(html);
    res.setHeader('Content-Type', asHtml ? 'text/html; charset=utf-8' : 'text/plain');
    res.setHeader('X-NIUX-Edge-Asset', 'v1');
    const payload = path === '/robots.txt' ? `${robots}Sitemap: ${origin}/sitemap.xml`
      : path === '/llms.txt' ? `# Site\n- [Unexpected](${origin}/unexpected)` : map(`${origin}/unexpected`);
    res.end(asHtml ? payload : `${payload}\n${html}`);
  }, async ({ hits, probe }) => {
    for (asHtml of [false, true]) {
      const audit = await probe(1, 2048, hosted);
      assertDiscovery(audit, [false, false, false]);
      assert.equal(audit.hostedDeliveryStatus, 'dns_bypassed');
      assert.equal(audit.signals.hasSitemapDeclaration, false);
      assert.equal(audit.signals.llmsLinkCount, 0);
      assert.equal(audit.deepReport?.pathCoverage?.limitedBy, 'robots');
      assert.equal(audit.dimensionScores.crawlerAccess, 75);
      assert.equal(audit.dimensionScores.indexPush, 0);
      assert.equal(hits.length, 4);
      hits.length = 0;
    }
  });
});

test('direct scoring rejects plain error pages and recognizes short text files', () => {
  const input = {
    id: 'direct', ownerId, domain, targetUrl: root, isOwnedNiuxDomain: false, mode: 'liteAudit' as const,
    html, httpStatus: 200, ttfbMs: 1, stages: [], creditsSpent: 0, sitemapXml: '<urlset>',
    robotsTxt: 'User-agent: # missing value', llmsTxt: 'File missing. Please go back and try again later.',
  };
  const invalid = evaluateGeoSeoAudit(input);
  assert.equal(invalid.signals.hasRobotsTxt || invalid.signals.hasLlmsTxt || invalid.signals.hasSitemapXml, false);
  for (const missing of [null, undefined]) {
    const empty = evaluateGeoSeoAudit({ ...input, robotsTxt: missing, llmsTxt: missing, sitemapXml: missing } as unknown as typeof input);
    assert.equal(empty.signals.hasRobotsTxt || empty.signals.hasLlmsTxt || empty.signals.hasSitemapXml, false);
  }
  const valid = evaluateGeoSeoAudit({ ...input, robotsTxt: 'User-agent:*', llmsTxt: '# Site' });
  assert.equal(valid.signals.hasRobotsTxt && valid.signals.hasLlmsTxt, true);
});

test('HTML fragments, commented titles and JSON-LD examples are not evidence', async () => {
  await withSite((path, res) => {
    if (path === '/') res.end('<!-- <title>Example site</title> --><p>application/ld+json</p>');
    else if (path === '/robots.txt') res.end(`${robots}<span>Oops</span>`);
    else if (path === '/llms.txt') res.end('# Site\n<iframe src="/"></iframe>');
    else res.end('');
  }, async ({ probe }) => {
    const audit = await probe(0);
    assertDiscovery(audit, [false, false, false]);
    for (const id of ['stage_tdk', 'stage_schema']) assert.equal(audit.stages.find(s => s.id === id)?.status, 'warning');
  });
});

test('checks every sitemap entry, ignores comments and extension locs, and bounds retained samples', () => {
  const good = entry(`${root}/good`);
  for (const xml of [
    '<urlset>', '<urlset/>', '<urlset></urlset>', '<sitemapindex/>', `<urlset>${good}`,
    `<urlset><!--${good}--></urlset>`, `<sitemapindex>${good}</sitemapindex>`,
    `${map(root)}${map(root)}`, `${map(root)}trailing`, `<html>${map(root)}</html>`,
    `<urlset>${good}<url/></urlset>`, `<urlset>${good}<url><loc>${root}</loc><loc>${root}</loc></url></urlset>`,
    `<urlset>${good}<url><loc>${root}</url></urlset>`, map('/relative'), map('https://'),
    map('https://another.example/'), map('ftp://probe.example/a'), map(`${root}/a?x=1&b=2`),
    `<urlset>${entry(`${root}/valid`)}<url><loc>${root}/bad&invalid;</loc></url></urlset>`,
    `<urlset>${good}<x:extra xmlns:x="urn:bad"/></urlset>`,
    ...['<priority>3</priority>', '<lastmod>oops</lastmod>', '<lastmod>2026-02-31</lastmod>',
      '<changefreq>often</changefreq>', '<changefreq>daily</changefreq>'.repeat(2), '<priority>1</priority>'.repeat(2)]
      .map(field => `<urlset><url><loc>${root}</loc>${field}</url></urlset>`),
    `<s:urlset><s:url><s:loc>${root}</s:loc></s:url></s:urlset>`,
    `<urlset>${good.repeat(4000)}${entry('/late-invalid')}</urlset>`,
  ]) assert.equal(inspectSitemapXml(xml, domain), null, xml.slice(0, 100));
  const xml = `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="urn:image">
    <!--${good}--><url><loc>${root}/a?x=1&amp;b=2</loc><lastmod>2026-11-01</lastmod>
    <image:image><image:loc>${root}/image</image:loc></image:image></url>${good.repeat(4000)}</urlset>`;
  assert.deepEqual(inspectSitemapXml(xml, domain, 1), {
    kind: 'urlset', entryCount: 4001, lastmodCount: 1, locations: [`${root}/a?x=1&b=2`],
  });
  assert.deepEqual(inspectSitemapXml(
    `<sm:urlset xmlns:sm="http://www.sitemaps.org/schemas/sitemap/0.9"><sm:url><sm:loc>${root}/prefixed</sm:loc></sm:url></sm:urlset>`,
    domain, 1,
  ), { kind: 'urlset', entryCount: 1, lastmodCount: 0, locations: [`${root}/prefixed`] });
});

test('a closed-looking byte preview or HTTP 206 is never a complete discovery response', async () => {
  let partial = false;
  await withSite((path, res, origin) => {
    if (path === '/') return void res.end(html);
    const content = path === '/robots.txt' ? robots : path === '/llms.txt'
      ? `# Site\n- [Docs](${origin}/docs)` : map(`${origin}/docs`);
    res.statusCode = partial ? 206 : 200;
    res.end(partial ? content : content.padEnd(257, ' '));
  }, async ({ hits, probe }) => {
    for (partial of [false, true]) {
      const audit = await probe(1, 256);
      assertDiscovery(audit, [false, false, false]);
      assert.equal(audit.deepReport?.pathCoverage?.checked, 0);
      assert.match(audit.stages.find(s => s.id === 'stage_sitemap')!.detailZh, /截断|部分/);
      assert.equal(hits.length, 4);
      hits.length = 0;
    }
  });
});

test('sitemap indexes do not fetch their children; no sampling from an incomplete map', async () => {
  let index = true;
  await withSite((path, res, origin) => {
    if (path === '/robots.txt') res.end(robots);
    else if (path === '/llms.txt') res.end('# Example');
    else if (path === '/sitemap.xml') res.end(index
      ? `<sitemapindex><sitemap><loc>${origin}/child</loc></sitemap></sitemapindex>`
      : `<urlset>${entry(`${origin}/docs`)}`);
    else res.end(html);
  }, async ({ hits, probe }) => {
    for (index of [true, false]) {
      const audit = await probe();
      assertDiscovery(audit, [true, true, index]);
      assert.equal(audit.deepReport?.pagesChecked.length, 0);
      if (!index) assert.equal(audit.deepReport?.pathCoverage?.limitedBy, 'sample');
      assert.equal(hits.length, 4);
      hits.length = 0;
    }
  });
});

test('a 404 with a broken error body still identifies the failed URL', async () => {
  await withSite((path, res) => {
    if (path === '/gone') {
      res.writeHead(404, { 'Content-Length': 1000, Connection: 'close' });
      res.end('missing');
    } else res.end('');
  }, async ({ origin, probe }) => {
    const audit = await probe(0, 4096, undefined, '/gone');
    assert.equal(audit.signals.httpStatus, 404);
    assert.equal(audit.signals.fetchedUrl, `${origin}/gone`);
  });
});

test('zero redirects applies to home, pages, llms links and IndexNow; one hop records HTTP failures', async () => {
  let gone = false;
  await withSite((path, res, origin) => {
    const redirects: Record<string, string> = { '/jump': '/docs', '/link': '/more', [`/${key}.txt`]: '/key' };
    if (redirects[path]) {
      res.writeHead(302, { Location: redirects[path] });
      res.end();
    } else if (path === '/robots.txt') {
      res.setHeader('X-NIUX-Edge-Asset', 'v1');
      res.end(robots);
    } else if (path === '/llms.txt') res.end(`# Example\n> Helpful links\n- [More](${origin}/link)`);
    else if (path === '/sitemap.xml') res.end(map(`${origin}/jump`));
    else if (path === '/key') res.end(key);
    else {
      if (gone && path === '/docs') res.statusCode = 404;
      res.end(html);
    }
  }, async ({ hits, probe, origin }) => {
    const zero = await probe(0, 4096, hosted);
    assertDiscovery(zero, [true, true, true]);
    assert.deepEqual(hits.sort(), ['/', '/robots.txt', '/sitemap.xml', '/llms.txt', '/jump', '/link', `/${key}.txt`].sort());
    assert.equal(zero.deepReport?.subrequestsUsed, hits.length);
    assert.equal(zero.deepReport?.pagesChecked[0].finalUrl, `${origin}/jump`);
    assert.equal(zero.deepReport?.llmsLinksChecked[0].ok, false);
    assert.equal(zero.dimensionScores.indexPush, 55);
    const noHome = await probe(0, 4096, hosted, '/jump');
    assert.equal(noHome.signals.fetchedUrl, `${origin}/jump`);
    assert.ok(!hits.includes('/docs'));
    hits.length = 0;
    const one = await probe(1, 4096, hosted);
    assert.equal(one.deepReport?.pagesChecked[0].finalUrl, `${origin}/docs`);
    assert.equal(one.deepReport?.llmsLinksChecked[0].ok, true);
    assert.equal(one.dimensionScores.indexPush, 80);
    assert.equal(hits.length, 10);
    assert.equal(one.deepReport?.subrequestsUsed, hits.length);
    gone = true;
    const page = (await probe()).deepReport!.pagesChecked[0];
    assert.equal(page.httpStatus, 404);
    assert.equal(page.finalUrl, `${origin}/docs`);
    const home = await probe(1, 4096, undefined, '/jump');
    assert.equal(home.signals.httpStatus, 404);
    assert.equal(home.signals.fetchedUrl, `${origin}/docs`);
  });
});

test('404/410 supersede prior home and redirected page facts, including old snapshots without final URLs', async () => {
  const now = Date.now();
  const prior = evaluateGeoSeoAudit({
    id: 'prior', ownerId, domain, targetUrl: `${root}/`, isOwnedNiuxDomain: false, mode: 'deepAudit',
    html, httpStatus: 200, ttfbMs: 1, stages: [], creditsSpent: 0, sitemapXml: '', robotsTxt: robots,
    llmsTxt: '', fetchedUrl: `${root}/`, createdAt: new Date(now - 1000).toISOString(),
  });
  const page = {
    url: `${root}/jump`, finalUrl: `${root}/docs`, path: '/jump', httpStatus: 200, title: 'Docs',
    description: '', latencyMs: 1, duplicateTitle: false, duplicateDescription: false, isJsShell: false,
    schemaTypes: [], wordCount: 200,
  };
  prior.deepReport = {
    pagesChecked: [page, { ...page, url: `${root}/keep`, finalUrl: `${root}/keep`, title: 'Keep' }],
    llmsLinksChecked: [], deadLlmsLinksCount: 0, schemaMissingFields: [], suggestedBlindQueries: [],
    aiEnhanced: false, subrequestsUsed: 6, elapsedMs: 1,
  };
  const titles = async (audits: GeoAuditSnapshot[]) =>
    (await buildGeoFacts({ ownerId, domain, audits, checks: [], now })).facts.map(f => f.value);
  assert.deepEqual(await titles([prior]), ['Example site', 'Docs', 'Keep']);
  const latest = (httpStatus: number, legacy = false): GeoAuditSnapshot => ({
    ...prior, id: 'latest', createdAt: new Date(now).toISOString(),
    signals: { ...prior.signals, httpStatus, fetchedUrl: legacy ? undefined : prior.signals.fetchedUrl },
    deepReport: { ...prior.deepReport!, pagesChecked: [{ ...page, httpStatus, finalUrl: legacy ? undefined : page.finalUrl }] },
  });
  for (const code of [404, 410]) {
    assert.deepEqual(await titles([prior, latest(code)]), ['Keep']);
    assert.deepEqual(await titles([prior, latest(code, true)]), ['Keep']);
    const report = await buildGeoFacts({ ownerId, domain, now, audits: [prior, latest(code)], checks: [{
      ownerId, domain, createdAt: prior.createdAt, brandName: 'Example', promptType: 'neutral_category',
      queryText: 'Example', answerExcerpt: '', citedUrls: ['/jump', '/docs', '/keep'].map(path => ({
        source: 'grounding' as const, url: root + path, title: path, host: domain,
      })),
    }] });
    assert.deepEqual(report.facts.filter(f => f.source === 'search').map(f => f.value), ['/keep']);
  }
  assert.deepEqual(await titles([prior, latest(0)]), ['Example site', 'Docs', 'Keep']);
  assert.deepEqual(await titles([latest(200, true)]), []);
  const other = latest(200);
  other.signals.fetchedUrl = other.deepReport!.pagesChecked[0].finalUrl = 'https://other.example/';
  assert.deepEqual(await titles([other]), []);
});

test('push preflight checks the whole response, counts map entries and respects redirect limits', async () => {
  const sitemap = `${root}/sitemap.xml`;
  let body = map(root);
  let status = 200;
  let contentType = 'application/xml';
  let declaration = `${root}/other.xml`;
  await withSite((path, res) => {
    if (path === '/robots.txt') res.end(`${robots}Sitemap: ${declaration}`);
    else if (path === '/key') res.end(key);
    else if (path === `/${key}.txt` || (path === '/sitemap.xml' && status === 302)) {
      res.writeHead(302, { Location: path === '/sitemap.xml' ? '/map' : '/key' });
      res.end();
    } else {
      res.writeHead(path === '/map' ? 200 : status, { 'Content-Type': contentType });
      res.end(body);
    }
  }, async ({ origin, hits }) => {
    // These two entry points construct HTTPS URLs. Route only their GETs to the local HTTP fixture.
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      assert.equal(url.origin, root);
      assert.equal(init?.method, 'GET');
      return realFetch(`${origin}${url.pathname}`, init);
    };
    try {
      const ping = (maxRedirects?: number) => dispatchSitemapPing({
        domain, urls: [], maxRedirects, hasHostedAssets: true, hostedSitemapXml: map(root),
      });
      const normal = await ping();
      assert.equal(normal.status, 'delivered');
      assert.match(normal.responseSnippet, /未确认该地图声明/);
      declaration = sitemap;
      body = `<sitemapindex><sitemap><loc>${root}/child</loc><lastmod>2026-11-01</lastmod></sitemap></sitemapindex>`;
      const index = await ping();
      assert.equal(index.status, 'delivered');
      assert.match(index.responseSnippet, /1 个子地图（未抓取）.*1 条含.*已声明该地图/);
      assert.ok(!hits.includes('/child'));
      for (body of ['<urlset>', '<urlset/>', map('relative'), map(root).padEnd(256 * 1024 + 1)]) {
        assert.equal((await ping()).status, 'failed');
      }
      body = map(root);
      contentType = 'text/html';
      assert.equal((await ping()).status, 'failed');
      contentType = 'application/xml';
      status = 206;
      assert.equal((await ping()).status, 'failed');
      status = 302;
      assert.equal((await ping(0)).status, 'failed');
      assert.ok(!hits.includes('/map'));
      assert.equal((await ping()).status, 'delivered');
      const check = (maxRedirects?: number) => precheckIndexNowKey({ host: domain, urls: [], key, maxRedirects });
      assert.equal('submit' in await check(0), false);
      assert.ok(!hits.includes('/key'));
      assert.equal('submit' in await check(), true);
      assert.equal(hits.filter(p => p === '/key').length, 1);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
