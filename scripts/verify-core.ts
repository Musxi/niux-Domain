import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Validators } from '../src/utils/validators.ts';
import {
  DEFAULT_CONFIG,
  resolveEffectiveApprovalPolicy,
  splitDomainWithSuffix,
} from '../src/lib/defaults.ts';
import {
  clearSessionCookieHeader,
  createSessionCookieHeader,
  createSignedSessionToken,
  isHttpsRequest,
  resolveAllowedOrigin,
  resolveAuthenticatedUser,
  sanitizeSystemConfig,
  verifyMutationOrigin,
} from '../src/lib/server/security.ts';
import { getBetterAuthCapabilities } from '../src/lib/server/auth.ts';
import { safeJsonLd } from '../src/lib/seo.ts';
import { formatLocalizedPrice, getLocaleCurrency, resolveLocalizedPrice } from '../src/lib/i18n.ts';
import { DEFAULT_GEO_CONFIG, GEO_TIER_ORDER, normalizeGeoTierId } from '../src/lib/geo/registry.ts';
import { GUIDES_DATA } from '../src/lib/guides.ts';
import { canUseDirectSameSiteAuth, toPublicBandAuthConfig } from '../src/lib/server/bandConfig.ts';
import {
  buildEdgeCacheKey,
  EDGE_CACHE_FRESH_MS,
  EDGE_CACHE_STALE_MS,
  isEdgeCacheableRequest,
  readEdgeCache,
  writeEdgeCache,
} from '../src/lib/server/edgeCache.ts';
import { resetConfigMemo, ServerStore } from '../src/lib/server/store.ts';

let passed = 0;
const runTests: Array<{ name: string; fn: () => Promise<void> | void }> = [];
const test = (name: string, fn: () => Promise<void> | void) => {
  runTests.push({ name, fn });
};

// 1. Subdomain label validation
test('Validators.validateSubdomainLabel accepts valid labels and rejects reserved/invalid ones', () => {
  assert.equal(Validators.validateSubdomainLabel('alex').valid, true);
  assert.equal(Validators.validateSubdomainLabel('my-app-2026').valid, true);
  assert.equal(Validators.validateSubdomainLabel('admin').valid, false);
  assert.equal(Validators.validateSubdomainLabel('www').valid, false);
  assert.equal(Validators.validateSubdomainLabel('-bad').valid, false);
  assert.equal(Validators.validateSubdomainLabel('bad-').valid, false);
  assert.equal(Validators.validateSubdomainLabel('a').valid, false);
});

// 2. IPv4 private/loopback rejection
test('Validators.isValidIP allows public IPv4 and blocks private/loopback/link-local ranges', () => {
  assert.equal(Validators.isValidIP('93.184.216.34'), true);
  assert.equal(Validators.isValidIP('1.1.1.1'), true);
  assert.equal(Validators.isValidIP('127.0.0.1'), false);
  assert.equal(Validators.isValidIP('10.0.0.1'), false);
  assert.equal(Validators.isValidIP('192.168.1.10'), false);
  assert.equal(Validators.isValidIP('169.254.169.254'), false);
  assert.equal(Validators.isValidIP('172.16.0.5'), false);
  assert.equal(Validators.isValidIP('999.1.1.1'), false);
});

// 3. Safe URL validation & redirect self-loop protection
test('Validators.isSafeHttpUrl & isRedirectSelfLoop block unsafe protocols and self-loops', () => {
  assert.equal(Validators.isSafeHttpUrl('https://example.com/path'), true);
  assert.equal(Validators.isSafeHttpUrl('http://docs.example.org'), true);
  assert.equal(Validators.isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(Validators.isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);

  assert.equal(Validators.isRedirectSelfLoop('blog.niux.com', 'https://blog.niux.com/hello'), true);
  assert.equal(Validators.isRedirectSelfLoop('blog.niux.com', 'https://other.example.com'), false);

  const blockedLocal = Validators.isBlockedTarget('https://127.0.0.1/secret', DEFAULT_CONFIG.security.blockedTargets);
  assert.equal(blockedLocal.blocked, true);
  assert.equal(blockedLocal.matched, '127.0.0.1');

  const blockedSub = Validators.isBlockedTarget('sub.localhost', DEFAULT_CONFIG.security.blockedTargets);
  assert.equal(blockedSub.blocked, true);
  assert.equal(blockedSub.matched, 'localhost');

  const safeTarget = Validators.isBlockedTarget('https://github.com/niux', DEFAULT_CONFIG.security.blockedTargets);
  assert.equal(safeTarget.blocked, false);
});

// 4. Multi-suffix longest-match domain parsing & approval policy inheritance
test('splitDomainWithSuffix & resolveEffectiveApprovalPolicy handle multi-suffix zones cleanly', () => {
  const configured = ['.niux.com', '.dev.niux.com', '.vip.niux.com', '.custom.io'];

  assert.deepEqual(splitDomainWithSuffix('foo.dev.niux.com', '.niux.com', configured), {
    label: 'foo',
    suffix: '.dev.niux.com',
  });
  assert.deepEqual(splitDomainWithSuffix('bar.niux.com', '.dev.niux.com', configured), {
    label: 'bar',
    suffix: '.niux.com',
  });
  assert.deepEqual(splitDomainWithSuffix('studio.custom.io', '.niux.com', configured), {
    label: 'studio',
    suffix: '.custom.io',
  });

  const zones: any[] = [
    { fullAddress: 'niux.com', approvalPolicy: 'inherit' },
    { fullAddress: 'vip.niux.com', approvalPolicy: 'manual' },
    { fullAddress: 'dev.niux.com', approvalPolicy: 'auto' },
  ];
  assert.equal(
    resolveEffectiveApprovalPolicy('test.vip.niux.com', DEFAULT_CONFIG, zones).effectiveMode,
    'manual'
  );
  assert.equal(
    resolveEffectiveApprovalPolicy('test.dev.niux.com', DEFAULT_CONFIG, zones).effectiveMode,
    'auto'
  );
});

// 5. Server-side config sanitization
test('sanitizeSystemConfig strips unsafe URLs and preserves valid CMS & plan pricing', () => {
  const sanitized = sanitizeSystemConfig({
    branding: {
      siteName: 'Acme Domains',
      logoUrl: 'javascript:alert(1)',
      slogan: 'Fast DNS',
      subSlogan: 'Edge powered',
      copyright: '© Acme',
      defaultTheme: 'light',
    },
    plans: {
      free: {
        maxDomainsPerUser: 2,
        allowedRecordTypes: ['REDIRECT', 'INVALID_TYPE'],
        supportLevel: 'basic',
        price: -50,
        currency: 'USD',
        billingPeriodZh: '/永久',
        billingPeriodEn: '/forever',
      },
      pro: {
        maxDomainsPerUser: -1,
        allowedRecordTypes: ['REDIRECT', 'A', 'CNAME', 'MX', 'TXT', 'NS'],
        supportLevel: 'priority',
        price: 19,
        currency: 'USD',
        billingPeriodZh: '/月',
        billingPeriodEn: '/mo',
        displayNameZh: '专业版',
        displayNameEn: 'Pro',
      },
    },
    content: {
      zh: {
        navLinks: [
          { id: 'n1', label: '域名市场', href: '/marketplace', enabled: true },
          { id: 'n2', label: '恶意链接', href: 'javascript:evil()', enabled: true },
          { id: 'n3', label: '文档中心', href: 'https://docs.example.com', enabled: true },
        ],
        marketplacePageTitle: '自定义市场标题',
      },
    },
  });

  assert.equal(sanitized.branding?.logoUrl, '');
  assert.equal(sanitized.plans?.free?.price, 0);
  assert.deepEqual(sanitized.plans?.free?.allowedRecordTypes, ['REDIRECT']);
  assert.equal(sanitized.plans?.pro?.price, 19);
  assert.equal(sanitized.plans?.pro?.displayNameZh, '专业版');

  const zhNav = sanitized.content?.zh?.navLinks || [];
  assert.equal(zhNav.length, 3);
  assert.equal(zhNav[0].href, '/marketplace');
  assert.equal(zhNav[1].href, undefined);
  assert.equal(zhNav[2].href, 'https://docs.example.com');
  assert.equal(sanitized.content?.zh?.marketplacePageTitle, '自定义市场标题');
});

// 6. Constant-time signed session cookie roundtrip & tamper rejection
test('createSessionCookieHeader & resolveAuthenticatedUser verify HMAC signatures and reject tampering', async () => {
  const env: any = { SESSION_SECRET: 'super-secret-signing-key-for-unit-tests-123456' };
  const user: any = {
    id: 'u_test_1',
    name: 'Test User',
    email: 'tester@niux.com',
    role: 'user',
    plan: 'free',
  };

  const httpsProxyReq = new Request('http://127.0.0.1:3000/api/auth/session', {
    headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'niux.example.com' },
  });
  assert.equal(isHttpsRequest(httpsProxyReq), true);

  const setCookie = await createSessionCookieHeader(user, env, httpsProxyReq);
  assert.ok(setCookie.includes('HttpOnly'));
  assert.ok(setCookie.includes('Secure; SameSite=None; Partitioned'));

  const cookiePair = setCookie.split(';')[0];
  const validReq = new Request('https://niux.example.com/api/auth/session', {
    headers: { Cookie: cookiePair },
  });
  const resolved = await resolveAuthenticatedUser(validReq, env);
  assert.equal(resolved?.id, 'u_test_1');
  assert.equal(resolved?.role, 'user');

  // Tamper signature -> must reject
  const tamperedCookie = `${cookiePair.slice(0, -2)}AA`;
  const tamperedReq = new Request('https://niux.example.com/api/auth/session', {
    headers: { Cookie: tamperedCookie },
  });
  assert.equal(await resolveAuthenticatedUser(tamperedReq, env), null);

  // Tamper payload role escalation -> must reject
  const [, sig] = cookiePair.replace('niux_session=', '').split('.');
  const forgedPayload = Buffer.from(
    JSON.stringify({ user: { ...user, role: 'admin' }, exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString('base64url');
  const forgedReq = new Request('https://niux.example.com/api/auth/session', {
    headers: { Cookie: `niux_session=${forgedPayload}.${sig}` },
  });
  assert.equal(await resolveAuthenticatedUser(forgedReq, env), null);

  const cleared = clearSessionCookieHeader(httpsProxyReq);
  assert.ok(cleared.includes('Max-Age=0'));
  assert.ok(cleared.includes('Secure; SameSite=None; Partitioned'));

  // Preview-only signed session fallback (dedicated header, query param, and Bearer) works in preview mode and is blocked in production
  const previewBearerToken = await createSignedSessionToken(user, env, 3600);
  const previewHeaderReq = new Request('https://ais-dev.run.app/dashboard/geo', {
    headers: { 'X-NIUX-Preview-Session': previewBearerToken },
  });
  const previewHeaderResolved = await resolveAuthenticatedUser(previewHeaderReq, env);
  assert.equal(previewHeaderResolved?.id, 'u_test_1');

  const previewQueryReq = new Request(
    `https://ais-dev.run.app/dashboard/geo?_niux_s=${encodeURIComponent(previewBearerToken)}`
  );
  const previewQueryResolved = await resolveAuthenticatedUser(previewQueryReq, env);
  assert.equal(previewQueryResolved?.id, 'u_test_1');

  const previewBearerReq = new Request('https://ais-dev.run.app/dashboard', {
    headers: { Authorization: `Bearer niux_sess_${previewBearerToken}` },
  });
  const previewResolved = await resolveAuthenticatedUser(previewBearerReq, env);
  assert.equal(previewResolved?.id, 'u_test_1');

  const prodEnvWithDb: any = { ...env, DB: {}, ALLOW_DEV_MOCK_AUTH: 'false' };
  assert.equal(await resolveAuthenticatedUser(previewHeaderReq, prodEnvWithDb), null);
  assert.equal(await resolveAuthenticatedUser(previewQueryReq, prodEnvWithDb), null);
  assert.equal(await resolveAuthenticatedUser(previewBearerReq, prodEnvWithDb), null);

  const tamperedHeaderReq = new Request('https://ais-dev.run.app/dashboard/geo', {
    headers: { 'X-NIUX-Preview-Session': `${forgedPayload}.${sig}` },
  });
  assert.equal(await resolveAuthenticatedUser(tamperedHeaderReq, env), null);

  const tamperedQueryReq = new Request(
    `https://ais-dev.run.app/dashboard/geo?_niux_s=${encodeURIComponent(`${forgedPayload}.${sig}`)}`
  );
  assert.equal(await resolveAuthenticatedUser(tamperedQueryReq, env), null);

  const tamperedBearerReq = new Request('https://ais-dev.run.app/dashboard', {
    headers: { Authorization: `Bearer niux_sess_${forgedPayload}.${sig}` },
  });
  assert.equal(await resolveAuthenticatedUser(tamperedBearerReq, env), null);
});

// 7. Reverse-proxy origin & CSRF enforcement
test('resolveAllowedOrigin & verifyMutationOrigin allow same-origin/proxy requests and block cross-origin CSRF', () => {
  const prodEnv: any = { DB: {}, ALLOW_DEV_MOCK_AUTH: 'false' };

  const proxySameOrigin = new Request('http://127.0.0.1:3000/api/domains/register', {
    method: 'POST',
    headers: {
      Origin: 'https://niux.example.com',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'niux.example.com',
    },
  });
  assert.equal(resolveAllowedOrigin(proxySameOrigin, prodEnv), 'https://niux.example.com');
  assert.equal(verifyMutationOrigin(proxySameOrigin, prodEnv), true);

  // Reverse proxy that rewrites Host to localhost:3000 while browser sends Sec-Fetch-Site: same-origin
  const previewProxySameOrigin = new Request('http://localhost:3000/api/auth/session', {
    method: 'POST',
    headers: {
      Origin: 'https://ais-dev-preview.run.app',
      Referer: 'https://ais-dev-preview.run.app/',
      'Sec-Fetch-Site': 'same-origin',
      'X-Requested-With': 'fetch',
    },
  });
  assert.equal(isHttpsRequest(previewProxySameOrigin), true);
  assert.equal(resolveAllowedOrigin(previewProxySameOrigin, prodEnv), 'https://ais-dev-preview.run.app');
  assert.equal(verifyMutationOrigin(previewProxySameOrigin, prodEnv), true);

  const crossOriginAttack = new Request('http://127.0.0.1:3000/api/domains/register', {
    method: 'POST',
    headers: {
      Origin: 'https://evil-attacker.example',
      'Sec-Fetch-Site': 'cross-site',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'niux.example.com',
    },
  });
  assert.equal(resolveAllowedOrigin(crossOriginAttack, prodEnv), null);
  assert.equal(verifyMutationOrigin(crossOriginAttack, prodEnv), false);

  const missingHeaders = new Request('http://127.0.0.1:3000/api/domains/register', {
    method: 'POST',
  });
  assert.equal(verifyMutationOrigin(missingHeaders, prodEnv), false);
});

// 8. safeJsonLd script-breakout escaping
test('safeJsonLd neutralizes script closing tags, angle brackets, ampersands, and line separators', () => {
  const out = safeJsonLd({ note: '</script><img onerror=alert(1)>&\u2028\u2029' });
  assert.equal(out.includes('</script>'), false);
  assert.equal(out.includes('<'), false);
  assert.equal(out.includes('>'), false);
  assert.equal(out.includes('&'), false);
  assert.equal(out.includes('\u2028'), false);
  assert.equal(out.includes('\u2029'), false);
});

// 9. D1 SQL schema consistency check against db/schema.sql
test('db/schema.sql contains all tables and columns required by ServerStore D1 queries', () => {
  const schema = fs.readFileSync(path.resolve(process.cwd(), 'db/schema.sql'), 'utf-8');
  const requiredTokens = [
    'CREATE TABLE IF NOT EXISTS users',
    'username TEXT',
    'CREATE TABLE IF NOT EXISTS domains',
    'price REAL',
    'cf_zone_id TEXT',
    'approval_policy TEXT',
    'CREATE TABLE IF NOT EXISTS domain_records',
    "'paused'",
    'last_error TEXT',
    'CREATE TABLE IF NOT EXISTS registrations',
    "'expired'",
    'suspend_reason TEXT',
    'CREATE TABLE IF NOT EXISTS domain_orders',
    'CREATE TABLE IF NOT EXISTS domain_inquiries',
    'CREATE TABLE IF NOT EXISTS audit_logs',
    'created_at DATETIME',
    'CREATE TABLE IF NOT EXISTS system_settings',
    'CREATE TABLE IF NOT EXISTS community_posts',
    'CREATE TABLE IF NOT EXISTS showcase_items',
    'CREATE TABLE IF NOT EXISTS geo_projects',
    "CHECK (channel IN ('indexnow', 'sitemap', 'baidu'))",
    'CREATE TABLE IF NOT EXISTS user (',
    'CREATE TABLE IF NOT EXISTS session (',
    'CREATE TABLE IF NOT EXISTS account (',
    'CREATE TABLE IF NOT EXISTS verification (',
    'banned INTEGER NOT NULL DEFAULT 0',
    'impersonated_by TEXT',
  ];
  for (const token of requiredTokens) {
    assert.ok(schema.includes(token), `Missing expected schema definition: ${token}`);
  }

  // Better Auth capability resolver & system config sanitization
  const previewCaps = getBetterAuthCapabilities({} as any);
  assert.equal(previewCaps.provider, 'preview');
  assert.equal(previewCaps.ready, false);
  assert.equal(previewCaps.adminRbacEnabled, true);
  assert.deepEqual(previewCaps.socialProviders, []);

  const readyCaps = getBetterAuthCapabilities({
    DB: {} as any,
    BETTER_AUTH_SECRET: 'super-secret-better-auth-key-32-chars-min',
    GITHUB_CLIENT_ID: 'gh_id',
    GITHUB_CLIENT_SECRET: 'gh_secret',
    GOOGLE_CLIENT_ID: 'gg_id',
    GOOGLE_CLIENT_SECRET: 'gg_secret',
  } as any);
  assert.equal(readyCaps.provider, 'better-auth');
  assert.equal(readyCaps.ready, true);
  assert.deepEqual(readyCaps.socialProviders, ['github', 'google']);

  const authSanitized = sanitizeSystemConfig({
    authProvider: 'better-auth',
    betterAuth: {
      baseUrl: 'https://niux.com',
      enableEmailPassword: true,
      enableGithub: true,
      enableGoogle: false,
      adminEmails: ['ADMIN@niux.com', 'not-an-email'],
    },
  });
  assert.equal(authSanitized.authProvider, 'better-auth');
  assert.equal(authSanitized.betterAuth?.baseUrl, 'https://niux.com');
  assert.deepEqual(authSanitized.betterAuth?.adminEmails, ['admin@niux.com']);
});

// 10. Unified 3-tier dual-currency pricing & Help Center GEO coverage
test('Locale currency resolver & unified 3-tier GEO/Domain pricing work cleanly across zh (¥ CNY) and en ($ USD)', () => {
  assert.deepEqual(GEO_TIER_ORDER, ['free', 'pro', 'enterprise']);
  assert.equal(normalizeGeoTierId('growth'), 'pro');
  assert.equal(normalizeGeoTierId('flagship'), 'enterprise');

  assert.equal(getLocaleCurrency('zh').code, 'CNY');
  assert.equal(getLocaleCurrency('zh').symbol, '¥');
  assert.equal(getLocaleCurrency('en').code, 'USD');
  assert.equal(getLocaleCurrency('en').symbol, '$');

  const proTier = DEFAULT_GEO_CONFIG.tiers.pro;
  const zhPro = resolveLocalizedPrice(proTier, 'zh');
  const enPro = resolveLocalizedPrice(proTier, 'en');
  assert.equal(zhPro.currency, 'CNY');
  assert.equal(zhPro.symbol, '¥');
  assert.equal(zhPro.amount, proTier.priceCny);
  assert.equal(enPro.currency, 'USD');
  assert.equal(enPro.symbol, '$');
  assert.equal(enPro.amount, proTier.priceUsd);
  assert.equal(formatLocalizedPrice(proTier, 'zh'), `¥${proTier.priceCny}`);
  assert.equal(formatLocalizedPrice(proTier, 'en'), `$${proTier.priceUsd}`);

  const sanitized3 = sanitizeSystemConfig({
    plans: {
      enterprise: {
        maxDomainsPerUser: -1,
        allowedRecordTypes: ['REDIRECT', 'A', 'CNAME', 'MX', 'TXT', 'NS'],
        supportLevel: 'dedicated',
        price: 49,
        priceCny: 299,
        priceUsd: 49,
        currency: 'USD',
      },
    },
  });
  assert.equal(sanitized3.plans?.enterprise?.priceCny, 299);
  assert.equal(sanitized3.plans?.enterprise?.priceUsd, 49);

  // Help Center contains GEO articles in both languages
  assert.ok(GUIDES_DATA.zh.some((g) => g.slug === 'geo-fundamentals' && g.categoryKey === 'geo'));
  assert.ok(GUIDES_DATA.en.some((g) => g.slug === 'geo-fundamentals' && g.categoryKey === 'geo'));
});

// 11. Band Auth adaptive transport resolution & OIDC/Feed migration schema contract
test('Band Auth adaptive transport resolves direct same-site vs proxy fallback and validates migration 003', () => {
  assert.equal(canUseDirectSameSiteAuth('https://auth.niux.com', 'https://niux.com'), true);
  assert.equal(canUseDirectSameSiteAuth('https://auth.niux.com', 'https://app.niux.com'), true);
  assert.equal(canUseDirectSameSiteAuth('https://auth.api.band/t/niux', 'https://niux.com'), false);
  assert.equal(canUseDirectSameSiteAuth('https://niux.com/t/niux', 'https://niux.com'), false);

  const directPub = toPublicBandAuthConfig({
    issuer: 'https://auth.niux.com',
    clientId: 'cs_live_niux',
    clientSecret: 'secret_123456',
    canonicalOrigin: 'https://niux.com',
    adminSubs: 'sub_1,sub_2',
    loginMode: 'headless',
    transportMode: 'auto',
  });
  assert.equal(directPub.effectiveTransport, 'direct');
  assert.equal(directPub.apiBaseUrl, 'https://auth.niux.com');
  assert.equal(directPub.customLoginUrl, 'https://niux.com/login');
  assert.equal(directPub.allowedCorsOrigins, 'https://niux.com');
  assert.equal(directPub.adminSubsCount, 2);

  const fallbackPub = toPublicBandAuthConfig({
    issuer: 'https://auth.api.band/t/niux',
    clientId: 'cs_live_niux',
    clientSecret: 'secret_123456',
    canonicalOrigin: 'https://niux.com',
    adminSubs: '',
    loginMode: 'headless',
    transportMode: 'auto',
  });
  assert.equal(fallbackPub.effectiveTransport, 'proxy');
  assert.equal(fallbackPub.apiBaseUrl, '/api/auth/band');

  const migration003 = fs.readFileSync(
    path.join(process.cwd(), 'db', 'migrations', '003_band_auth_and_feed.sql'),
    'utf-8'
  );
  assert.ok(migration003.includes('CREATE TABLE IF NOT EXISTS oidc_auth_states'));
  assert.ok(migration003.includes('CREATE TABLE IF NOT EXISTS oidc_logout_jtis'));
  assert.ok(migration003.includes('CREATE TABLE IF NOT EXISTS band_feed_deliveries'));
});

// 12. Anonymous HTML Edge Cache & ServerStore.getConfig 30s micro-cache
test('Anonymous HTML edge cache eligibility, key normalization, SWR read/write & ServerStore.getConfig micro-cache', async () => {
  const mkReq = (pathAndQuery: string, init: RequestInit = {}) => {
    const fullUrl = `https://niux.com${pathAndQuery}`;
    return {
      req: new Request(fullUrl, init),
      url: new URL(fullUrl),
    };
  };

  // Eligible public GET routes
  for (const p of ['/', '/en', '/marketplace/', '/en/pricing?tab=geo', '/community/post-1', '/guides/geo']) {
    const { req, url } = mkReq(p, { headers: { Cookie: 'niux_theme=dark; lang=en' } });
    assert.equal(isEdgeCacheableRequest(req, url), true, `Expected ${p} to be cacheable`);
  }

  // Ineligible cookies, headers, query params, methods, and private routes
  const disallowedCases: Array<[string, RequestInit, string]> = [
    ['/', { headers: { Cookie: 'niux_session=abc' } }, 'niux_session cookie'],
    ['/', { headers: { Cookie: 'foo=1; better-auth.session_token=xyz' } }, 'better-auth.session_token cookie'],
    ['/', { headers: { Cookie: '__Secure-better-auth.session_token=xyz' } }, '__Secure-better-auth cookie'],
    ['/', { headers: { Authorization: 'Bearer token123' } }, 'Authorization header'],
    ['/', { headers: { 'X-NIUX-Preview-Session': 'preview' } }, 'X-NIUX-Preview-Session header'],
    ['/', { headers: { 'X-NIUX-Edge-Revalidate': '1' } }, 'X-NIUX-Edge-Revalidate header'],
    ['/?_niux_s=1', {}, '_niux_s query param'],
    ['/?oauth_query=1', {}, 'oauth_query param'],
    ['/?error=access_denied', {}, 'error param'],
    ['/', { method: 'POST' }, 'POST method'],
    ['/admin', {}, '/admin route'],
    ['/admin/users', {}, '/admin subroute'],
    ['/dashboard', {}, '/dashboard route'],
    ['/login', {}, '/login route'],
    ['/en/login', {}, '/en/login route'],
    ['/api/domains', {}, '/api/domains route'],
  ];
  for (const [p, init, label] of disallowedCases) {
    const { req, url } = mkReq(p, init);
    assert.equal(isEdgeCacheableRequest(req, url), false, `Expected ${label} not to be cacheable`);
  }

  // buildEdgeCacheKey strips tracking params and sorts remaining params
  const messy = mkReq('/marketplace?z=1&utm_source=x&fbclid=fb1&a=2&gclid=g1&ref=twitter&m=3');
  const normalizedKey = buildEdgeCacheKey(messy.req, messy.url);
  assert.equal(normalizedKey.method, 'GET');
  assert.equal(normalizedKey.url, 'https://niux.com/marketplace?a=2&m=3&z=1');

  // readEdgeCache / writeEdgeCache HIT & STALE window with mock Cache API
  const origCaches = (globalThis as any).caches;
  const cacheMap = new Map<string, Response>();
  (globalThis as any).caches = {
    default: {
      async match(req: Request) {
        const hit = cacheMap.get(req.url);
        return hit ? hit.clone() : undefined;
      },
      async put(req: Request, res: Response) {
        cacheMap.set(req.url, res.clone());
      },
    },
  };

  try {
    const target = mkReq('/pricing?utm_campaign=launch&plan=pro');
    const htmlRes = new Response('<html><body>ok</body></html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
    const t0 = 1_700_000_000_000;
    await writeEdgeCache(target.req, target.url, htmlRes, t0);
    assert.equal(cacheMap.size, 1);

    // Non-200 or Set-Cookie responses must not be cached
    await writeEdgeCache(
      target.req,
      target.url,
      new Response('<html>set</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html', 'Set-Cookie': 'a=1' },
      }),
      t0 + 1000
    );
    const storedBefore = cacheMap.get('https://niux.com/pricing?plan=pro');
    assert.equal(storedBefore?.headers.get('x-niux-cached-at'), String(t0));

    const hitResult = await readEdgeCache(target.req, target.url, t0 + EDGE_CACHE_FRESH_MS - 1);
    assert.ok(hitResult);
    assert.equal(hitResult.state, 'HIT');
    assert.equal(hitResult.response.headers.get('x-niux-edge-cache'), 'HIT');
    assert.equal(hitResult.response.headers.get('x-niux-cached-at'), null);

    const staleResult = await readEdgeCache(target.req, target.url, t0 + EDGE_CACHE_FRESH_MS + 1);
    assert.ok(staleResult);
    assert.equal(staleResult.state, 'STALE');
    assert.equal(staleResult.response.headers.get('x-niux-edge-cache'), 'STALE');

    const expiredResult = await readEdgeCache(target.req, target.url, t0 + EDGE_CACHE_STALE_MS);
    assert.equal(expiredResult, null);
  } finally {
    if (origCaches === undefined) {
      delete (globalThis as any).caches;
    } else {
      (globalThis as any).caches = origCaches;
    }
  }

  // ServerStore.getConfig 30s micro-cache & saveConfig invalidation
  resetConfigMemo();
  let prepareCount = 0;
  let storedSiteName = 'NIUX Initial';
  const mockDb = {
    prepare(sql: string) {
      prepareCount += 1;
      return {
        bind(...args: any[]) {
          return {
            async run() {
              if (sql.includes('INSERT INTO system_settings')) {
                const parsed = JSON.parse(String(args[0]));
                storedSiteName = parsed.branding.siteName;
              }
              return { results: [], success: true, meta: {} };
            },
            async first() {
              return null;
            },
            async all() {
              return { results: [], success: true, meta: {} };
            },
          };
        },
        async first() {
          if (sql.includes('SELECT value FROM system_settings')) {
            return { value: JSON.stringify({ branding: { siteName: storedSiteName } }) };
          }
          return null;
        },
      };
    },
  };
  const mockEnv = { DB: mockDb as any } as CloudflareEnv;

  try {
    const cfg1 = await ServerStore.getConfig(mockEnv);
    assert.equal(cfg1.branding.siteName, 'NIUX Initial');
    assert.equal(prepareCount, 1);

    // Mutating caller's returned object must not pollute memoized config
    cfg1.branding.siteName = 'Mutated Locally';

    const cfg2 = await ServerStore.getConfig(mockEnv);
    assert.equal(cfg2.branding.siteName, 'NIUX Initial');
    assert.equal(prepareCount, 1, 'Second getConfig within 30s should hit micro-cache without D1 prepare');

    await ServerStore.saveConfig(mockEnv, { branding: { siteName: 'NIUX Updated' } }, 'tester');
    const preparesAfterSave = prepareCount;

    const cfg3 = await ServerStore.getConfig(mockEnv);
    assert.equal(cfg3.branding.siteName, 'NIUX Updated');
    assert.equal(
      prepareCount,
      preparesAfterSave + 1,
      'getConfig after saveConfig should invalidate micro-cache and re-query D1'
    );
  } finally {
    resetConfigMemo();
  }
});

console.log('Running core domain, schema & security verification suite...');
for (const t of runTests) {
  await t.fn();
  passed += 1;
  console.log(`  PASS: ${t.name}`);
}
console.log(`All ${passed} core verification tests passed.`);
