import assert from 'node:assert/strict';
import { parseLlmsTxtSpec } from '../src/lib/geo/htmlParser.ts';
import { GUIDES_DATA } from '../src/lib/guides.ts';

const BASE_URL = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';

let passed = 0;
const tests: Array<{ name: string; fn: () => Promise<void> }> = [];
const test = (name: string, fn: () => Promise<void>) => tests.push({ name, fn });

async function fetchHtml(route: string, token?: string): Promise<{ status: number; html: string }> {
  const headers: Record<string, string> = {
    Accept: 'text/html',
  };
  if (token) {
    headers['X-NIUX-Preview-Session'] = token;
  }
  const res = await fetch(`${BASE_URL}${route}`, { headers, redirect: 'manual' });
  const html = await res.text();
  return { status: res.status, html };
}

async function loginPreview(role: 'user' | 'admin'): Promise<string> {
  const email = role === 'admin' ? 'admin@niux.com' : 'user@niux.com';
  const res = await fetch(`${BASE_URL}/api/auth/session`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      Origin: BASE_URL,
    },
    body: JSON.stringify({ email, role }),
  });
  assert.equal(res.status, 200, `Login for ${role} should return 200`);
  const data = (await res.json()) as { previewToken?: string; user?: { role: string; email: string } };
  assert.ok(data.previewToken, `Expected previewToken for ${role}`);
  assert.equal(data.user?.role, role);
  return data.previewToken;
}

let userToken = '';
let adminToken = '';

// 1. Cookie-less preview authentication & tamper rejection
test('Preview session auth issues valid tokens for user/admin and rejects tampered preview tokens', async () => {
  userToken = await loginPreview('user');
  adminToken = await loginPreview('admin');

  const meRes = await fetch(`${BASE_URL}/api/auth/session`, {
    headers: { 'X-NIUX-Preview-Session': adminToken },
  });
  assert.equal(meRes.status, 200);
  const me = (await meRes.json()) as { user?: { role: string } };
  assert.equal(me.user?.role, 'admin');

  // Verify /dashboard & /dashboard/geo render authenticated user shells via X-NIUX-Preview-Session
  const dashRes = await fetchHtml('/dashboard', userToken);
  assert.equal(dashRes.status, 200);
  assert.ok(dashRes.html.includes('data-auth-user="u_mock_123"'), '/dashboard should hydrate authenticated user via X-NIUX-Preview-Session');

  const geoRes = await fetchHtml('/dashboard/geo', userToken);
  assert.equal(geoRes.status, 200);
  assert.ok(geoRes.html.includes('data-auth-user="u_mock_123"'), '/dashboard/geo should hydrate authenticated user via X-NIUX-Preview-Session');

  // Verify 100% native GET navigation with ?_niux_s= (no custom headers or cookies needed in iframe)
  const nativeDash = await fetchHtml(`/dashboard?_niux_s=${encodeURIComponent(userToken)}`);
  assert.equal(nativeDash.status, 200);
  assert.ok(nativeDash.html.includes('data-auth-user="u_mock_123"'), 'Native GET /dashboard?_niux_s=... should render authenticated User Console');

  const nativeGeo = await fetchHtml(`/dashboard/geo?_niux_s=${encodeURIComponent(userToken)}`);
  assert.equal(nativeGeo.status, 200);
  assert.ok(nativeGeo.html.includes('data-auth-user="u_mock_123"'), 'Native GET /dashboard/geo?_niux_s=... should render authenticated GEO Workbench');

  const nativeAdminGeo = await fetchHtml(`/admin/geo?_niux_s=${encodeURIComponent(adminToken)}`);
  assert.equal(nativeAdminGeo.status, 200);
  assert.ok(nativeAdminGeo.html.includes('data-auth-user="u_admin_999"'), 'Native GET /admin/geo?_niux_s=... should render authenticated Admin GEO Console');

  // Tampered token (header & query) must not gain admin access
  const tamperedRes = await fetch(`${BASE_URL}/admin/settings`, {
    headers: { 'X-NIUX-Preview-Session': `${adminToken.slice(0, -4)}AAAA` },
    redirect: 'manual',
  });
  assert.ok(
    tamperedRes.status === 302 || tamperedRes.status === 401 || tamperedRes.status === 403,
    `Tampered header token on /admin/settings should be rejected, got ${tamperedRes.status}`
  );

  const tamperedQueryRes = await fetch(
    `${BASE_URL}/admin/settings?_niux_s=${encodeURIComponent(`${adminToken.slice(0, -4)}AAAA`)}`,
    { redirect: 'manual' }
  );
  assert.ok(
    tamperedQueryRes.status === 302 || tamperedQueryRes.status === 401 || tamperedQueryRes.status === 403,
    `Tampered query token on /admin/settings should be rejected, got ${tamperedQueryRes.status}`
  );

  // Better Auth readiness contract on /api/auth/session and /api/auth/[...all] scaffold
  const sessRes = await fetch(`${BASE_URL}/api/auth/session`);
  assert.equal(sessRes.status, 200, `GET /api/auth/session expected 200, got ${sessRes.status}`);
  const sessData = (await sessRes.json()) as any;
  assert.equal(sessData.authCapabilities?.adminRbacEnabled, true, 'authCapabilities.adminRbacEnabled must be true');
  assert.equal(sessData.authCapabilities?.basePath, '/api/auth', 'authCapabilities.basePath must be /api/auth');

  const scaffoldRes = await fetch(`${BASE_URL}/api/auth/get-session`);
  assert.equal(scaffoldRes.status, 501, `GET /api/auth/get-session scaffold expected 501, got ${scaffoldRes.status}`);
  const scaffoldData = (await scaffoldRes.json()) as any;
  assert.equal(scaffoldData.code, 'BETTER_AUTH_NOT_MOUNTED');
});

// 2. Public & User SSR routes adhere to standardized UI DOM contract
test('Public and authenticated user routes render zero <dialog> tags and include standard UI primitives', async () => {
  const publicRoutes = ['/', '/suffix/niux.com', '/marketplace', '/community', '/pricing'];
  for (const route of publicRoutes) {
    const { status, html } = await fetchHtml(route);
    assert.equal(status, 200, `GET ${route} expected 200, got ${status}`);
    assert.equal(/<dialog\b/i.test(html), false, `${route} rendered forbidden native <dialog>`);
    assert.ok(html.includes('id="niux-confirm-dialog"'), `${route} missing #niux-confirm-dialog`);
    assert.ok(html.includes('id="niux-toast-stack"'), `${route} missing #niux-toast-stack`);
    assert.ok(html.includes('data-ui-modal'), `${route} missing standardized data-ui-modal`);
  }

  // Unified Sidebar User Console routes with preview Bearer auth
  const dash = await fetchHtml('/dashboard', userToken);
  assert.equal(dash.status, 200, `GET /dashboard expected 200, got ${dash.status}`);
  assert.equal(/<dialog\b/i.test(dash.html), false, '/dashboard rendered forbidden native <dialog>');
  assert.ok(dash.html.includes('/dashboard/domains'), '/dashboard missing sidebar link to /dashboard/domains');
  assert.ok(dash.html.includes('/dashboard/geo'), '/dashboard missing sidebar link to /dashboard/geo');
  assert.ok(dash.html.includes('/dashboard/credits'), '/dashboard missing sidebar link to /dashboard/credits');

  const domainsPage = await fetchHtml('/dashboard/domains', userToken);
  assert.equal(domainsPage.status, 200, `GET /dashboard/domains expected 200, got ${domainsPage.status}`);
  assert.ok(domainsPage.html.includes('id="showcase-submit-dialog"'), '/dashboard/domains missing showcase modal');
  assert.ok(domainsPage.html.includes('data-form-action-bar'), '/dashboard/domains missing paired FormActionBar');

  const creditsPage = await fetchHtml('/dashboard/credits', userToken);
  assert.equal(creditsPage.status, 200, `GET /dashboard/credits expected 200, got ${creditsPage.status}`);
  assert.ok(creditsPage.html.includes('id="user-credits-root"'), '/dashboard/credits missing root container');

  // Registration page with preview Bearer auth
  const reg = await fetchHtml('/register/e2echeck.niux.com', userToken);
  assert.equal(reg.status, 200, `GET /register/e2echeck.niux.com expected 200, got ${reg.status}`);
  assert.ok(reg.html.includes('data-form-action-bar'), '/register/[domain] missing paired FormActionBar');
  assert.ok(reg.html.includes('data-ui-alert'), '/register/[domain] missing standardized Alert');
});

// 3. Admin SSR routes adhere to standardized UI DOM contract & preserve JSON data seeds
test('Admin pages render standardized modals, paired FormActionBar, and preserve JSON seed scripts', async () => {
  const adminChecks: Array<{ route: string; mustContain: string[] }> = [
    {
      route: '/admin/settings',
      mustContain: [
        'id="settings-config-json"',
        'id="settings-audit-json"',
        'id="save-security-btn"',
        'id="reset-security-btn"',
        'id="save-cms-btn"',
        'id="reset-cms-btn"',
        'id="save-plans-btn"',
        'id="reset-plans-btn"',
        'id="save-geo-btn"',
        'id="reset-geo-btn"',
        'data-dirty-indicator',
        'data-ui-alert',
      ],
    },
    {
      route: '/admin/inventory',
      mustContain: ['id="zone-dialog"', 'id="dom-dialog"', 'data-ui-modal', 'data-form-action-bar'],
    },
    {
      route: '/admin/registrations',
      mustContain: ['id="reg-seed-json"', 'id="suspend-reason-dialog"', 'data-ui-modal', 'data-form-action-bar'],
    },
    {
      route: '/admin/dns-monitor',
      mustContain: ['id="gdns-seed-json"', 'id="force-del-dns-dialog"', 'data-ui-modal', 'data-form-action-bar'],
    },
    {
      route: '/admin/users',
      mustContain: ['data-form-action-bar', 'data-form-reset', 'data-save-user', 'data-dirty-indicator'],
    },
    {
      route: '/admin/geo',
      mustContain: ['id="admin-geo-root"', 'id="admin-geo-adjust-modal"', 'id="admin-hosted-preview-modal"', 'data-form-action-bar'],
    },
  ];

  for (const check of adminChecks) {
    const { status, html } = await fetchHtml(check.route, adminToken);
    assert.equal(status, 200, `GET ${check.route} expected 200, got ${status}`);
    assert.equal(/<dialog\b/i.test(html), false, `${check.route} rendered forbidden native <dialog>`);
    assert.ok(html.includes('id="niux-confirm-dialog"'), `${check.route} missing #niux-confirm-dialog`);
    for (const token of check.mustContain) {
      assert.ok(html.includes(token), `${check.route} missing expected DOM contract token: ${token}`);
    }
  }
});

// 4. API validation & system config persistence roundtrip
test('API rejects invalid DNS target with 400 and persists admin config cleanly', async () => {
  // Invalid DNS record value should be rejected cleanly with 400
  const badDns = await fetch(`${BASE_URL}/api/dns`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      Origin: BASE_URL,
      Authorization: `Bearer niux_sess_${userToken}`,
    },
    body: JSON.stringify({
      domainId: 'dom_demo_1',
      host: '@',
      type: 'A',
      value: '127.0.0.1',
      ttl: 300,
    }),
  });
  assert.ok(badDns.status >= 400 && badDns.status < 500, `Expected 4xx for private IP DNS record, got ${badDns.status}`);

  // Read current system config and re-save idempotently as admin
  const getCfg = await fetch(`${BASE_URL}/api/system/config`, {
    headers: { Authorization: `Bearer niux_sess_${adminToken}` },
  });
  assert.equal(getCfg.status, 200);
  const cfg = (await getCfg.json()) as { branding?: Record<string, any> };
  assert.ok(cfg.branding?.siteName, 'Expected branding.siteName from /api/system/config');
  assert.equal(cfg.branding?.theme?.schemaVersion, 1, 'Expected ThemeSpec v1 in system config');
  assert.match(cfg.branding?.theme?.color?.warning ?? '', /^#[0-9A-Fa-f]{6}$/);

  const badTheme = await fetch(`${BASE_URL}/api/system/config`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      Origin: BASE_URL,
      Authorization: `Bearer niux_sess_${adminToken}`,
    },
    body: JSON.stringify({
      branding: { ...cfg.branding, theme: { ...cfg.branding?.theme, fontFamily: 'Inter' } },
    }),
  });
  assert.equal(badTheme.status, 400, 'Unknown ThemeSpec fields must be rejected');

  const loginLaunch = await fetch(`${BASE_URL}/login?local=1`, {
    headers: { Accept: 'text/html' },
    redirect: 'manual',
  });
  assert.equal(loginLaunch.status, 302, '/login must be a 302 launcher');
  assert.equal(loginLaunch.headers.get('cache-control'), 'no-store', '/login must not be cached');
  const loginTarget = new URL(loginLaunch.headers.get('location') || '/', BASE_URL);
  assert.equal(loginTarget.pathname, '/');
  assert.equal(loginTarget.searchParams.get('login'), '1', '/login must hand off via login=1');

  const enLoginLaunch = await fetch(`${BASE_URL}/en/login`, {
    headers: { Accept: 'text/html' },
    redirect: 'manual',
  });
  assert.equal(enLoginLaunch.status, 302, '/en/login must be a 302 launcher');
  const enLoginTarget = new URL(enLoginLaunch.headers.get('location') || '/', BASE_URL);
  assert.equal(enLoginTarget.pathname, '/en');
  assert.equal(enLoginTarget.searchParams.get('login'), '1');

  const authedLoginLaunch = await fetch(`${BASE_URL}/login?redirect=/dashboard`, {
    headers: { Accept: 'text/html', 'X-NIUX-Preview-Session': userToken },
    redirect: 'manual',
  });
  assert.equal(authedLoginLaunch.status, 302, 'Authenticated /login must redirect to the target page');
  const authedLoginTarget = new URL(authedLoginLaunch.headers.get('location') || '/', BASE_URL);
  assert.equal(authedLoginTarget.pathname, '/dashboard');
  assert.equal(authedLoginTarget.searchParams.get('login'), null, 'Authenticated login URL must not force a modal');

  const popupLoginLaunch = await fetch(`${BASE_URL}/login?redirect=/dashboard&ba_popup=1`, {
    headers: { Accept: 'text/html' },
    redirect: 'manual',
  });
  assert.equal(popupLoginLaunch.status, 302);
  const popupLoginTarget = new URL(popupLoginLaunch.headers.get('location') || '/', BASE_URL);
  assert.equal(popupLoginTarget.pathname, '/dashboard');
  assert.equal(popupLoginTarget.searchParams.get('ba_popup'), '1', 'Popup callback marker must be preserved');
  assert.equal(popupLoginTarget.searchParams.get('login'), null, 'Popup callback must not auto-open the modal again');

  const loginTargetPage = await fetchHtml(`${loginTarget.pathname}${loginTarget.search}`);
  assert.equal(loginTargetPage.status, 200);
  assert.ok(loginTargetPage.html.includes('html:root'), 'Login target page must render server-side ThemeSpec CSS variables');
  assert.ok(loginTargetPage.html.includes('"primaryColor":"#3ddc97"'), 'Login target page must pass ThemeSpec primary color to the SDK appearance');
  assert.ok(loginTargetPage.html.includes('"background":"#0b1117"'), 'Login target page must pass ThemeSpec background to the SDK appearance');
  assert.ok(loginTargetPage.html.includes('"borderRadius":"8px"'), 'Login target page must pass ThemeSpec radius to the SDK appearance');
  assert.ok(loginTargetPage.html.includes('"returnTo":"/"'), 'Login target page must strip transient login params from returnTo');

  const saveCfg = await fetch(`${BASE_URL}/api/system/config`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      Origin: BASE_URL,
      Authorization: `Bearer niux_sess_${adminToken}`,
    },
    body: JSON.stringify({ branding: cfg.branding }),
  });
  assert.equal(saveCfg.status, 200, `Admin config save expected 200, got ${saveCfg.status}`);
});

// 5. Cache-busted Astro page scripts (&_niux=... before &lang.ts) transpile to valid JS
test('Cache-busted Astro virtual TypeScript page scripts return valid transpiled JavaScript', async () => {
  const { html } = await fetchHtml('/admin/settings', adminToken);
  const scriptSrcs = Array.from(html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)).map((m) => m[1]);
  const astroScripts = scriptSrcs.filter((s) => s.includes('astro&type=script'));
  assert.ok(astroScripts.length > 0, 'Expected at least one Astro virtual script tag in dev server HTML');

  for (const src of astroScripts) {
    // Mirror buildCacheBustedScriptSrc logic: insert _niux BEFORE &lang.ts
    const parsed = new URL(src, BASE_URL);
    const rawSearch = parsed.search;
    const busted = rawSearch.endsWith('&lang.ts')
      ? `${parsed.pathname}${rawSearch.slice(0, -'&lang.ts'.length)}&_niux=${Date.now()}&lang.ts`
      : `${parsed.pathname}${rawSearch}${rawSearch ? '&' : '?'}_niux=${Date.now()}`;

    const res = await fetch(`${BASE_URL}${busted}`);
    assert.equal(res.status, 200, `Script ${busted} returned ${res.status}`);
    const js = await res.text();
    assert.equal(js.includes(' as HTML'), false, `Script ${busted} leaked untranspiled TypeScript 'as HTML' syntax`);
    assert.equal(js.includes(': string[]'), false, `Script ${busted} leaked untranspiled TypeScript type annotations`);
  }
});

// 6. Real-time telemetry API, Terminal homepage, English telemetry hero, and clean brand copy
test('Telemetry API returns valid live snapshot, homepage routes render expected shell and clean brand copy', async () => {
  const telRes = await fetch(`${BASE_URL}/api/telemetry`, {
    headers: { Accept: 'application/json' },
  });
  assert.equal(telRes.status, 200, `GET /api/telemetry expected 200, got ${telRes.status}`);
  const tel = (await telRes.json()) as {
    activeDomains: number;
    currentQps: number;
    series: Array<{ qps: number }>;
    regions: Array<{ sharePct: number; domains: number }>;
  };
  assert.ok(tel.activeDomains > 0, 'Expected positive activeDomains from /api/telemetry');
  assert.ok(tel.currentQps > 0, 'Expected positive currentQps from /api/telemetry');
  assert.equal(tel.series.length, 24, 'Expected 24 points in telemetry series');
  assert.equal(tel.regions.length, 5, 'Expected 5 regions in telemetry snapshot');
  const shareSum = Math.round(tel.regions.reduce((s, r) => s + r.sharePct, 0) * 10) / 10;
  assert.equal(shareSum, 100.0, `Expected regional shares to sum to 100.0, got ${shareSum}`);

  const homeExpectations: Array<{ route: string; markers: string[] }> = [
    {
      route: '/',
      markers: [
        'data-theme="terminal"',
        'data-nx-home',
        'id="today"',
        'data-today-kind="headlines"',
        'id="domains"',
        'id="lookup"',
        'id="geoForm"',
        'id="nx-home-data"',
      ],
    },
    {
      route: '/en/',
      markers: ['data-theme="terminal"', 'data-nx-home', 'id="today"', 'id="domains"', 'id="lookup"', 'id="geoForm"', 'id="nx-home-data"'],
    },
    {
      route: '/news',
      markers: [
        'data-v5-news-page', 'growthBoardV5', 'data-v5-tab="headlines"', 'data-v5-tab="updates"',
        'id="v5FeedList"', 'id="library"', 'libEmbeddedV5', 'data-v5-projects', 'id="nx-home-data"',
      ],
    },
    {
      route: '/en/news',
      markers: ['data-v5-news-page', 'growthBoardV5', 'data-v5-tab="headlines"', 'id="library"', 'libEmbeddedV5'],
    },
    {
      route: '/projects/immich',
      markers: ['data-nx-detail-page', 'pdGallery', 'data-nx-lightbox', 'pdSide'],
    },
  ];
  for (const [legacyRoute, target] of [['/projects', '/news'], ['/en/projects', '/en/news']] as const) {
    const res = await fetch(`${BASE_URL}${legacyRoute}`, { redirect: 'manual' });
    assert.ok([301, 302, 307, 308].includes(res.status), `${legacyRoute} should redirect, got ${res.status}`);
    assert.ok((res.headers.get('location') || '').startsWith(target), `${legacyRoute} redirects to ${res.headers.get('location')}`);
  }

  for (const { route: homeRoute, markers } of homeExpectations) {
    const { status, html } = await fetchHtml(homeRoute);
    assert.equal(status, 200, `GET ${homeRoute} expected 200, got ${status}`);
    for (const marker of markers) {
      assert.ok(html.includes(marker), `${homeRoute} missing ${marker}`);
    }
    assert.equal(
      /Cloudflare\s*(边缘\s*DNS|Edge\s*DNS|Anycast|KV|Zone\s*同步)/i.test(html),
      false,
      `${homeRoute} rendered banned vendor-centric service copy`
    );
  }
});

// 7. Public GEO Marketing + Guest Zero-Cost Quick-Check, Authenticated GEO Workbench & Edge Asset Hosting
test('Public GEO marketing, zero-cost guest check, authenticated /dashboard/geo workbench, and live edge assets work end-to-end', async () => {
  // Public marketing pages (unauthenticated) show zero-cost quick-check + locked template previews
  for (const geoRoute of ['/geo-studio', '/en/geo-studio']) {
    const { status, html } = await fetchHtml(geoRoute);
    assert.equal(status, 200, `GET ${geoRoute} expected 200, got ${status}`);
    assert.equal(/<dialog\b/i.test(html), false, `${geoRoute} rendered forbidden native <dialog>`);
    assert.ok(html.includes('id="geo-marketing-root"'), `${geoRoute} missing GeoMarketingView root`);
    assert.ok(html.includes('id="guest-geo-check-form"'), `${geoRoute} missing guest check form`);
  }

  // Zero-cost guest quick-check blocks SSRF and succeeds on self-check without requiring auth
  const guestSsrf = await fetch(`${BASE_URL}/api/geo/guest-check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', Origin: BASE_URL },
    body: JSON.stringify({ targetUrl: 'http://127.0.0.1:3000/admin' }),
  });
  assert.equal(guestSsrf.status, 400, `Guest SSRF target expected 400, got ${guestSsrf.status}`);

  const guestSelf = await fetch(`${BASE_URL}/api/geo/guest-check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', Origin: BASE_URL },
    body: JSON.stringify({ demoSelfCheck: true }),
  });
  assert.equal(guestSelf.status, 200, `Guest self-check expected 200, got ${guestSelf.status}`);
  const guestData = (await guestSelf.json()) as any;
  assert.equal(guestData.guestMode, true);
  assert.ok(typeof guestData.basicScore === 'number' && Array.isArray(guestData.checks) && guestData.checks.length === 5);

  // Authenticated GEO Workbench lives inside unified UserLayout at /dashboard/geo
  const wb = await fetchHtml('/dashboard/geo', userToken);
  assert.equal(wb.status, 200, `GET /dashboard/geo expected 200, got ${wb.status}`);
  assert.ok(wb.html.includes('data-geo-studio="true"'), '/dashboard/geo missing GeoStudioView root');
  assert.ok(wb.html.includes('id="geo-project-manager"'), '/dashboard/geo missing Website Project Manager strip');
  assert.ok(wb.html.includes('id="geo-add-project-dialog"'), '/dashboard/geo missing Add External Website modal');
  assert.ok(wb.html.includes('id="geo-radar-svg"'), '/dashboard/geo missing 5D radar chart');
  assert.ok(wb.html.includes('id="geo-trend-svg"'), '/dashboard/geo missing trend chart');
  assert.ok(wb.html.includes('id="geo-dimension-diff-grid"'), '/dashboard/geo missing 5D diff bars & sparklines');
  assert.ok(wb.html.includes('id="geo-sim-checklist"'), '/dashboard/geo missing lift simulator');
  assert.ok(wb.html.includes('id="geo-batch-bar"'), '/dashboard/geo missing sticky multi-select batch bar');
  assert.ok(wb.html.includes('id="geo-opt-pipeline-panel"'), '/dashboard/geo missing visual optimization pipeline panel');
  assert.ok(wb.html.includes('id="geo-wizard-stepper"'), '/dashboard/geo missing 3-step guided wizard stepper');
  assert.ok(wb.html.includes('id="geo-audit-value-card"'), '/dashboard/geo missing Step 1 inline cost-to-outcome card');
  assert.ok(wb.html.includes('id="geo-opt-value-card"'), '/dashboard/geo missing Step 2 inline cost-to-outcome card');
  assert.ok(wb.html.includes('id="geo-push-value-card"'), '/dashboard/geo missing Step 3 inline cost-to-outcome card');
  assert.ok(wb.html.includes('id="geo-pro-source-drawer"'), '/dashboard/geo missing collapsible pro source drawer');
  assert.ok(wb.html.includes('id="geo-push-channel-grid"'), '/dashboard/geo missing multi-select push channel grid');
  assert.ok(wb.html.includes('id="geo-push-pipeline-panel"'), '/dashboard/geo missing visual push progress pipeline');

  // Overview API returns wallet, config-driven costs, always-present internal DNS projects, and seeded history
  const ovRes = await fetch(`${BASE_URL}/api/geo/overview`, {
    headers: { Authorization: `Bearer niux_sess_${userToken}` },
  });
  assert.equal(ovRes.status, 200);
  const ov = (await ovRes.json()) as any;
  assert.equal(ov.authenticated, true);
  assert.ok(ov.wallet && typeof ov.wallet.totalPoints === 'number');
  assert.ok(ov.geoConfig?.actionCosts?.liteAudit > 0);
  assert.ok(Array.isArray(ov.projects), 'Expected unified projects list in /api/geo/overview');
  assert.ok(
    ov.projects.some((p: any) => p.domain === 'mycool.niux.com' && p.source === 'internal'),
    'Expected owned internal DNS site mycool.niux.com to always exist in projects'
  );
  const startPoints = ov.wallet.totalPoints;

  // Website Project Management API: reject SSRF, add external site, protect internal DNS site, remove external site
  const badProjRes = await fetch(`${BASE_URL}/api/geo/projects`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      Origin: BASE_URL,
      Authorization: `Bearer niux_sess_${userToken}`,
    },
    body: JSON.stringify({ targetUrl: 'http://127.0.0.1:8080' }),
  });
  assert.equal(badProjRes.status, 400, `SSRF external project expected 400, got ${badProjRes.status}`);

  const addProjRes = await fetch(`${BASE_URL}/api/geo/projects`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      Origin: BASE_URL,
      Authorization: `Bearer niux_sess_${userToken}`,
    },
    body: JSON.stringify({ targetUrl: 'https://example.org', label: 'Example External Site' }),
  });
  assert.equal(addProjRes.status, 200, `Adding external project expected 200, got ${addProjRes.status}`);
  const addProjData = (await addProjRes.json()) as any;
  assert.ok(
    addProjData.projects?.some((p: any) => p.domain === 'example.org' && p.source === 'external'),
    'Newly added external site example.org should appear in projects list'
  );

  // Attempting to delete an always-present internal DNS domain must be refused with 400
  const delInternalRes = await fetch(`${BASE_URL}/api/geo/projects`, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      Origin: BASE_URL,
      Authorization: `Bearer niux_sess_${userToken}`,
    },
    body: JSON.stringify({ domain: 'mycool.niux.com' }),
  });
  assert.equal(delInternalRes.status, 400, `Deleting internal DNS project must be rejected with 400, got ${delInternalRes.status}`);

  // Deleting the external site succeeds cleanly
  const delExtRes = await fetch(`${BASE_URL}/api/geo/projects`, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      Origin: BASE_URL,
      Authorization: `Bearer niux_sess_${userToken}`,
    },
    body: JSON.stringify({ domain: 'example.org' }),
  });
  assert.equal(delExtRes.status, 200, `Deleting external project expected 200, got ${delExtRes.status}`);

  // SSRF target must be rejected with 400 BEFORE deducting points
  const ssrfRes = await fetch(`${BASE_URL}/api/geo/audit`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      Origin: BASE_URL,
      Authorization: `Bearer niux_sess_${userToken}`,
    },
    body: JSON.stringify({ targetUrl: 'http://127.0.0.1:3000/admin', mode: 'liteAudit' }),
  });
  assert.equal(ssrfRes.status, 400, `Expected 400 for SSRF private URL, got ${ssrfRes.status}`);

  // Live Self-Check Audit succeeds and deducts exact liteAudit points
  const auditRes = await fetch(`${BASE_URL}/api/geo/audit`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      Origin: BASE_URL,
      Authorization: `Bearer niux_sess_${userToken}`,
    },
    body: JSON.stringify({ demoSelfCheck: true, mode: 'liteAudit' }),
  });
  assert.equal(auditRes.status, 200, `Self-check audit expected 200, got ${auditRes.status}`);
  const auditData = (await auditRes.json()) as any;
  assert.ok(auditData.audit?.overallScore >= 0 && auditData.audit?.engines?.length === 10);
  assert.equal(
    auditData.wallet.totalPoints,
    startPoints - ov.geoConfig.actionCosts.liteAudit,
    'Points balance must decrease by exact configured liteAudit cost'
  );

  // Purchase Credit Pack adds permanent points
  const packRes = await fetch(`${BASE_URL}/api/geo/credits`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      Origin: BASE_URL,
      Authorization: `Bearer niux_sess_${userToken}`,
    },
    body: JSON.stringify({ action: 'buy_pack', packId: 'pack_starter' }),
  });
  assert.equal(packRes.status, 200);
  const packData = (await packRes.json()) as any;
  assert.equal(packData.wallet.totalPoints, auditData.wallet.totalPoints + 200);

  // Publish Edge Assets for owned NIUX subdomain & verify live edge-assets endpoint
  const pubRes = await fetch(`${BASE_URL}/api/geo/assets`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      Origin: BASE_URL,
      Authorization: `Bearer niux_sess_${userToken}`,
    },
    body: JSON.stringify({
      action: 'publish',
      domain: 'mycool.niux.com',
      siteTitle: 'MyCool E2E Verified Portal',
      description: 'End-to-end verified edge hosted GEO/SEO metadata.',
    }),
  });
  assert.equal(pubRes.status, 200, `Edge publish expected 200, got ${pubRes.status}`);
  const pubData = (await pubRes.json()) as any;
  assert.ok(pubData.asset?.version >= 2, 'Republishing mycool.niux.com should increment version');

  const liveLlms = await fetch(`${BASE_URL}/edge-assets/mycool.niux.com/llms.txt`);
  assert.equal(liveLlms.status, 200);
  const llmsText = await liveLlms.text();
  assert.ok(llmsText.includes('MyCool E2E Verified Portal'), 'Live /edge-assets/mycool.niux.com/llms.txt should reflect newly published title');

  // Step 3 Multi-Channel Push: Sitemap & AI Corpus Wakeup channel succeeds cleanly and deducts pushSubmit points
  const beforePushPts = pubData.wallet.totalPoints;
  const sitemapPushRes = await fetch(`${BASE_URL}/api/geo/push`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      Origin: BASE_URL,
      Authorization: `Bearer niux_sess_${userToken}`,
    },
    body: JSON.stringify({
      channel: 'sitemap',
      domain: 'mycool.niux.com',
      urls: ['https://mycool.niux.com/', 'https://mycool.niux.com/sitemap.xml'],
    }),
  });
  assert.equal(sitemapPushRes.status, 200, `Sitemap push expected 200, got ${sitemapPushRes.status}`);
  const sitemapPushData = (await sitemapPushRes.json()) as any;
  assert.equal(sitemapPushData.log?.channel, 'sitemap', 'Push log channel should be sitemap');
  assert.equal(
    sitemapPushData.wallet?.totalPoints,
    beforePushPts - ov.geoConfig.actionCosts.pushSubmit,
    'Sitemap push must deduct exact pushSubmit points'
  );
});

// 8. Admin GEO Operations: RBAC enforcement, Manual Credit Adjustment, Hosted Pause/Resume, and Free Diagnostic Probe
test('Admin GEO operations enforce RBAC, adjust user credits atomically, toggle hosting, and run zero-cost diagnostic probe', async () => {
  // Non-admin must receive 403 on admin GEO endpoints
  const unauthOv = await fetch(`${BASE_URL}/api/admin/geo/overview`, {
    headers: { Authorization: `Bearer niux_sess_${userToken}` },
  });
  assert.equal(unauthOv.status, 403, `Expected 403 for non-admin /api/admin/geo/overview, got ${unauthOv.status}`);

  // Admin overview returns summary & user wallets
  const adminOvRes = await fetch(`${BASE_URL}/api/admin/geo/overview`, {
    headers: { Authorization: `Bearer niux_sess_${adminToken}` },
  });
  assert.equal(adminOvRes.status, 200);
  const adminOv = (await adminOvRes.json()) as any;
  assert.ok(adminOv.summary && Array.isArray(adminOv.userWallets) && adminOv.userWallets.length > 0);

  const devEntry = adminOv.userWallets.find((w: any) => w.user.email === 'user@niux.com');
  assert.ok(devEntry, 'Expected user@niux.com in admin userWallets');
  const beforePts = devEntry.wallet.totalPoints;

  // Admin grants +75 permanent points with mandatory reason
  const adjRes = await fetch(`${BASE_URL}/api/admin/geo/credits`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      Origin: BASE_URL,
      Authorization: `Bearer niux_sess_${adminToken}`,
    },
    body: JSON.stringify({
      userId: devEntry.user.id,
      bucket: 'permanent',
      delta: 75,
      reason: 'E2E automated support grant verification',
    }),
  });
  assert.equal(adjRes.status, 200, `Admin credit adjust expected 200, got ${adjRes.status}`);
  const adjData = (await adjRes.json()) as any;
  assert.equal(adjData.wallet.totalPoints, beforePts + 75);
  assert.equal(adjData.ledgerEntry.action, 'admin_adjust');

  // Admin pauses and resumes edge hosting for mycool.niux.com
  const pauseRes = await fetch(`${BASE_URL}/api/admin/geo/hosted`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      Origin: BASE_URL,
      Authorization: `Bearer niux_sess_${adminToken}`,
    },
    body: JSON.stringify({ domain: 'mycool.niux.com', isActive: false, reason: 'E2E maintenance pause' }),
  });
  assert.equal(pauseRes.status, 200);
  const pausedLlms = await fetch(`${BASE_URL}/edge-assets/mycool.niux.com/llms.txt`);
  assert.equal(pausedLlms.status, 404, 'Paused hosted asset should return 404 at edge-assets endpoint');

  const resumeRes = await fetch(`${BASE_URL}/api/admin/geo/hosted`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      Origin: BASE_URL,
      Authorization: `Bearer niux_sess_${adminToken}`,
    },
    body: JSON.stringify({ domain: 'mycool.niux.com', isActive: true }),
  });
  assert.equal(resumeRes.status, 200);
  const resumedLlms = await fetch(`${BASE_URL}/edge-assets/mycool.niux.com/llms.txt`);
  assert.equal(resumedLlms.status, 200, 'Resumed hosted asset should serve 200 again');

  // Admin zero-cost diagnostic probe spends 0 credits
  const adminWalletBeforeRes = await fetch(`${BASE_URL}/api/geo/overview`, {
    headers: { Authorization: `Bearer niux_sess_${adminToken}` },
  });
  const adminWalletBefore = ((await adminWalletBeforeRes.json()) as any).wallet.totalPoints;

  const diagRes = await fetch(`${BASE_URL}/api/geo/audit`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'fetch',
      Origin: BASE_URL,
      Authorization: `Bearer niux_sess_${adminToken}`,
    },
    body: JSON.stringify({ demoSelfCheck: true, mode: 'liteAudit', adminDiagnostic: true }),
  });
  assert.equal(diagRes.status, 200);
  const diagData = (await diagRes.json()) as any;
  assert.equal(diagData.adminDiagnostic, true);
  assert.equal(diagData.audit.creditsSpent, 0);
  assert.equal(diagData.wallet.totalPoints, adminWalletBefore, 'Admin diagnostic probe must deduct 0 credits');

  // Admin accessing User Console sees dual-workspace switch back to /admin
  const adminUserDash = await fetchHtml('/dashboard', adminToken);
  assert.equal(adminUserDash.status, 200);
  assert.ok(adminUserDash.html.includes('href="/admin"'), 'Admin in UserLayout must see workspace switch back to /admin');
});

// 9. Unified Dual-Currency Pricing (¥ CNY / $ USD), Clean GEO Marketing Page & Help Center (/help)
test('Unified 3-tier pricing uses locale currency (¥/$), GEO marketing removes points cost table, and Help Center serves GEO docs', async () => {
  const zhPricing = await fetchHtml('/pricing');
  assert.equal(zhPricing.status, 200);
  assert.ok(zhPricing.html.includes('¥'), '/pricing (zh) must display ¥ CNY prices');
  assert.ok(zhPricing.html.includes('企业旗舰版'), '/pricing (zh) must display unified Enterprise tier');

  const enPricing = await fetchHtml('/en/pricing');
  assert.equal(enPricing.status, 200);
  assert.ok(enPricing.html.includes('$'), '/en/pricing (en) must display $ USD prices');
  assert.ok(enPricing.html.includes('Enterprise'), '/en/pricing (en) must display unified Enterprise tier');

  // Public GEO marketing page includes GEO business intro & unlock CTA, and omits points consumption schedule
  const zhGeo = await fetchHtml('/geo-studio');
  assert.equal(zhGeo.status, 200);
  assert.ok(zhGeo.html.includes('什么是 GEO') || zhGeo.html.includes('生成式引擎优化'), '/geo-studio must include GEO business intro');
  assert.equal(zhGeo.html.includes('每次 1 积分'), false, '/geo-studio marketing page must not show points cost schedule');

  const enGeo = await fetchHtml('/en/geo-studio');
  assert.equal(enGeo.status, 200);
  assert.ok(enGeo.html.includes('Generative Engine Optimization'), '/en/geo-studio must include GEO business intro');

  // Help Center canonical routes & legacy /guides compatibility
  for (const helpRoute of ['/help', '/en/help', '/help/geo-fundamentals', '/en/help/geo-fundamentals', '/guides']) {
    const res = await fetchHtml(helpRoute);
    assert.equal(res.status, 200, `GET ${helpRoute} expected 200, got ${res.status}`);
    assert.equal(/<dialog\b/i.test(res.html), false, `${helpRoute} rendered forbidden native <dialog>`);
  }
  const zhHelp = await fetchHtml('/help');
  assert.ok(zhHelp.html.includes('GEO 与 AI 优化'), '/help must include GEO category filter');
  assert.ok(zhHelp.html.includes('geo-fundamentals'), '/help must list GEO fundamentals article');
});

test('Public GEO discovery exposes bilingual guides and reports only known page modification dates', async () => {
  const [llms, sitemap] = await Promise.all([fetchHtml('/llms.txt'), fetchHtml('/sitemap.xml')]);
  assert.equal(llms.status, 200);
  assert.equal(sitemap.status, 200);
  const spec = parseLlmsTxtSpec(llms.html);
  const indexed = new Set(spec.links.map((item) => new URL(item.url).pathname));
  const dates = new Map<string, string | undefined>();
  for (const [, block] of sitemap.html.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = block.match(/<loc>(.*?)<\/loc>/)?.[1];
    assert.ok(loc);
    dates.set(new URL(loc).pathname, block.match(/<lastmod>(.*?)<\/lastmod>/)?.[1]);
  }
  assert.ok(dates.has('/') && !dates.get('/'));
  for (const lang of ['zh', 'en'] as const) {
    const prefix = lang === 'zh' ? '' : '/en';
    assert.ok(indexed.has(`${prefix}/geo-studio`) && indexed.has(`${prefix}/pricing`));
    const guide = GUIDES_DATA[lang][0];
    const path = `${prefix}/help/${guide.slug}`;
    assert.ok(indexed.has(path));
    assert.equal(dates.get(path), guide.updatedAt);
  }
});

console.log(`Running L3 E2E integration tests against ${BASE_URL}...`);
for (const t of tests) {
  await t.fn();
  passed += 1;
  console.log(`  PASS: ${t.name}`);
}
console.log(`All ${passed} L3 E2E integration tests passed.`);
