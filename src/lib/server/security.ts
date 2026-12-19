import { pickSlugs } from '../homeRecommendations';
import { Validators as BaseValidators } from '../../utils/validators';
import type { Role, SystemConfig, User, UserPlan } from '../../types';
import { DEFAULT_GEO_CONFIG } from '../geo/registry';
import { DEFAULT_NIUX_THEME_SPEC, validateThemeSpecForWrite } from '../theme-spec';
import { resolveBetterAuthUser } from './auth';
import { isBandUserSessionRevoked } from './bandAuth';

const SESSION_COOKIE_NAME = 'niux_session';

// Stable fallback secret in preview/local dev mode (when SESSION_SECRET is unset & no remote D1 bound)
// so dev server restarts never invalidate active preview logins; strict random fallback in production.
const GLOBAL_SECRET_KEY = '__niuxEphemeralSessionSecret';
function getSessionSecret(env: CloudflareEnv): string {
  if (env.SESSION_SECRET && env.SESSION_SECRET.trim().length >= 16) {
    return env.SESSION_SECRET.trim();
  }
  if (isPreviewAuthAllowed(env)) {
    return 'niux-preview-local-session-secret-v1-ephemeral-dev-only';
  }
  const g = globalThis as Record<string, unknown>;
  if (typeof g[GLOBAL_SECRET_KEY] !== 'string' || !(g[GLOBAL_SECRET_KEY] as string).length) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    g[GLOBAL_SECRET_KEY] = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return g[GLOBAL_SECRET_KEY] as string;
}

export function isPreviewAuthAllowed(env: CloudflareEnv): boolean {
  return env?.ALLOW_DEV_MOCK_AUTH === 'true';
}

export function isSimulatedPaymentAllowed(env: CloudflareEnv): boolean {
  const flag = (env as CloudflareEnv & { ENABLE_SIMULATED_PAYMENTS?: string }).ENABLE_SIMULATED_PAYMENTS;
  return isPreviewAuthAllowed(env) || flag === 'true';
}

export const ServerValidators = {
  ...BaseValidators,
  validateDnsValue: (type: string, value: string): { valid: boolean; reason?: string } => {
    const clean = (value || '').trim();
    if (!clean) return { valid: false, reason: 'Record value is required.' };
    switch (type) {
      case 'REDIRECT':
        return BaseValidators.isSafeHttpUrl(clean)
          ? { valid: true }
          : { valid: false, reason: 'Redirect URL must be a valid http:// or https:// address.' };
      case 'A':
        return BaseValidators.isValidIP(clean)
          ? { valid: true }
          : { valid: false, reason: 'A record must be a valid public IPv4 address (private/loopback IPs blocked).' };
      case 'AAAA':
        return typeof (BaseValidators as any).isValidIPv6 === 'function' && (BaseValidators as any).isValidIPv6(clean)
          ? { valid: true }
          : { valid: false, reason: 'AAAA record must be a valid public IPv6 address (private/loopback/link-local IPs blocked).' };
      case 'CNAME':
      case 'NS':
        return BaseValidators.isValidHostname(clean)
          ? { valid: true }
          : { valid: false, reason: `${type} record must be a valid domain hostname.` };
      case 'MX':
        return BaseValidators.isValidMX(clean)
          ? { valid: true }
          : { valid: false, reason: 'MX record must be "<priority> <hostname>" or valid mail server hostname.' };
      case 'TXT':
        return BaseValidators.isValidTXT(clean)
          ? { valid: true }
          : { valid: false, reason: 'TXT record value must be 1–255 characters.' };
      default:
        return { valid: false, reason: 'Unsupported DNS record type.' };
    }
  },
};

export function isHttpsRequest(requestOrUrl: Request | string): boolean {
  if (typeof requestOrUrl === 'string') {
    return requestOrUrl.startsWith('https://');
  }
  const forwardedProto = requestOrUrl.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (forwardedProto) return forwardedProto === 'https';

  const cfVisitor = requestOrUrl.headers.get('cf-visitor');
  if (cfVisitor && cfVisitor.includes('"https"')) return true;

  if (requestOrUrl.url.startsWith('https://')) return true;

  // Behind HTTPS reverse proxies that do not forward x-forwarded-proto (e.g. preview iframes),
  // Origin or Referer reflects the browser's actual HTTPS scheme.
  const origin = requestOrUrl.headers.get('origin') || '';
  if (origin.startsWith('https://')) return true;
  const referer = requestOrUrl.headers.get('referer') || '';
  if (referer.startsWith('https://')) return true;

  return false;
}

function getRefererOrigin(request: Request): string | null {
  const referer = request.headers.get('referer');
  if (!referer) return null;
  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}

export function resolveAllowedOrigin(request: Request, env: CloudflareEnv): string | null {
  const origin = request.headers.get('Origin');
  if (!origin) return null;

  let parsedOrigin: URL | null = null;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    return null;
  }

  try {
    const reqUrl = new URL(request.url);
    if (origin === reqUrl.origin) return origin;
  } catch {
    // ignore
  }

  if (env.SITE_URL) {
    try {
      if (origin === new URL(env.SITE_URL.trim()).origin) return origin;
    } catch {
      // ignore
    }
  }

  // Allow reverse-proxy same-origin requests when Host/X-Forwarded-Host matches Origin host
  const forwardedHost = (
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    ''
  )
    .split(',')[0]
    ?.trim()
    .toLowerCase();
  if (forwardedHost && parsedOrigin.host.toLowerCase() === forwardedHost) {
    const proto = isHttpsRequest(request) ? 'https:' : 'http:';
    if (parsedOrigin.protocol === proto || parsedOrigin.protocol === 'https:') {
      return origin;
    }
  }

  const configured = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (configured.includes(origin)) return origin;

  // Browser-enforced Fetch Metadata: Sec-Fetch-Site: same-origin cannot be spoofed by JS
  // and reliably identifies same-origin calls even when a reverse proxy rewrites Host to localhost.
  const secFetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase();
  const refererOrigin = getRefererOrigin(request);
  if (secFetchSite === 'same-origin' && (!refererOrigin || refererOrigin === origin)) {
    return origin;
  }

  if (isPreviewAuthAllowed(env)) {
    if (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) {
      return origin;
    }
    // Allow HTTPS preview proxy hosts (e.g. *.run.app, *.pages.dev) when the request is
    // not explicitly cross-site and either Referer matches Origin or X-Requested-With: fetch is present
    // (older Safari on macOS 11 omits Sec-Fetch-Site and some iframes strip Referer).
    const host = parsedOrigin.hostname.toLowerCase();
    const isKnownPreviewHost = host.endsWith('.run.app') || host.endsWith('.pages.dev');
    const xrw = request.headers.get('x-requested-with');
    const hasFetchHeader = xrw === 'fetch' || xrw === 'XMLHttpRequest';
    const refererOk = !refererOrigin || refererOrigin === origin;
    if (
      parsedOrigin.protocol === 'https:' &&
      isKnownPreviewHost &&
      secFetchSite !== 'cross-site' &&
      (refererOrigin === origin || (hasFetchHeader && refererOk))
    ) {
      return origin;
    }
  }

  return null;
}

export function verifyMutationOrigin(request: Request, env: CloudflareEnv): boolean {
  if (request.headers.get('Authorization')?.startsWith('Bearer ')) {
    return true;
  }
  if (isPreviewAuthAllowed(env)) {
    if (request.headers.get('X-NIUX-Preview-Session')?.trim()) {
      return true;
    }
    try {
      const previewQuery = new URL(request.url).searchParams.get('_niux_s')?.trim();
      if (previewQuery) return true;
    } catch {
      // ignore invalid URL
    }
  }
  const xrw = request.headers.get('X-Requested-With');
  const origin = request.headers.get('Origin');
  if (origin) {
    return Boolean(resolveAllowedOrigin(request, env));
  }
  return xrw === 'fetch' || xrw === 'XMLHttpRequest';
}

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

async function hmacSign(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const bytes = new Uint8Array(sig);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

async function hmacVerify(payload: string, sigBase64Url: string, secret: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const sigBytes = base64UrlToBytes(sigBase64Url);
    return await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes.buffer as ArrayBuffer,
      new TextEncoder().encode(payload)
    );
  } catch {
    return false;
  }
}

export async function createSignedSessionToken(
  user: User,
  env: CloudflareEnv,
  ttlSeconds = 60 * 60 * 24 * 7
): Promise<string> {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + ttlSeconds;
  const encoded = toBase64Url(JSON.stringify({ user, iat, exp }));
  const sig = await hmacSign(encoded, getSessionSecret(env));
  return `${encoded}.${sig}`;
}

async function verifySignedSessionTokenWithClaims(
  rawToken: string | undefined | null,
  env: CloudflareEnv
): Promise<{ user: User; iat?: number; exp: number } | null> {
  if (!rawToken || !rawToken.includes('.')) return null;
  const [encoded, sig] = rawToken.split('.');
  if (!encoded || !sig) return null;

  try {
    const valid = await hmacVerify(encoded, sig, getSessionSecret(env));
    if (!valid) return null;
    const parsed = JSON.parse(fromBase64Url(encoded)) as { user?: User; iat?: number; exp?: number };
    if (!parsed?.user?.id || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return {
      user: parsed.user,
      iat: typeof parsed.iat === 'number' ? parsed.iat : undefined,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export async function verifySignedSessionToken(
  rawToken: string | undefined | null,
  env: CloudflareEnv
): Promise<User | null> {
  const verified = await verifySignedSessionTokenWithClaims(rawToken, env);
  return verified ? verified.user : null;
}

export async function createSessionCookieHeader(
  user: User,
  env: CloudflareEnv,
  requestOrUrl: Request | string
): Promise<string> {
  const value = await createSignedSessionToken(user, env, 60 * 60 * 24 * 7);

  const isHttps = isHttpsRequest(requestOrUrl);
  const attrs = [
    `${SESSION_COOKIE_NAME}=${value}`,
    'Path=/',
    'HttpOnly',
    'Max-Age=604800',
    isHttps ? 'Secure; SameSite=None; Partitioned' : 'SameSite=Lax',
  ];
  return attrs.join('; ');
}

export function clearSessionCookieHeader(requestOrUrl: Request | string): string {
  const isHttps = isHttpsRequest(requestOrUrl);
  return [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    isHttps ? 'Secure; SameSite=None; Partitioned' : 'SameSite=Lax',
  ].join('; ');
}

function parseCookieMap(cookieHeader: string | null): Record<string, string> {
  const map: Record<string, string> = {};
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      map[k] = v;
    }
  }
  return map;
}

export async function readSessionCookieClaims(
  request: Request,
  env: CloudflareEnv
): Promise<{ user: User; iat?: number; exp: number } | null> {
  const cookies = parseCookieMap(request.headers.get('Cookie'));
  return verifySignedSessionTokenWithClaims(cookies[SESSION_COOKIE_NAME], env);
}

async function resolveAndCheckSignedSession(
  rawToken: string | undefined | null,
  env: CloudflareEnv
): Promise<User | null> {
  const verified = await verifySignedSessionTokenWithClaims(rawToken, env);
  if (!verified) return null;
  if (verified.user.id.startsWith('band_')) {
    const revoked = await isBandUserSessionRevoked(env, verified.user.id, verified.iat);
    if (revoked) return null;
  }
  return verified.user;
}

export async function resolveAuthenticatedUser(request: Request, env: CloudflareEnv): Promise<User | null> {
  // 0. Check preview-only signed token via dedicated header OR query param (immune to proxy header stripping & iframe cookie blocking)
  if (isPreviewAuthAllowed(env)) {
    const previewHeader = request.headers.get('X-NIUX-Preview-Session')?.trim();
    if (previewHeader) {
      const raw = previewHeader.startsWith('niux_sess_')
        ? previewHeader.slice('niux_sess_'.length)
        : previewHeader;
      return resolveAndCheckSignedSession(raw, env);
    }

    try {
      const previewQuery = new URL(request.url).searchParams.get('_niux_s')?.trim();
      if (previewQuery) {
        const raw = previewQuery.startsWith('niux_sess_')
          ? previewQuery.slice('niux_sess_'.length)
          : previewQuery;
        return resolveAndCheckSignedSession(raw, env);
      }
    } catch {
      // ignore invalid URL
    }
  }

  // 1. Check Authorization: Bearer token (preview signed session token, Logto OIDC, or explicit dev mock)
  const authHeader = request.headers.get('Authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      if (isPreviewAuthAllowed(env) && token.startsWith('niux_sess_')) {
        return resolveAndCheckSignedSession(token.slice('niux_sess_'.length), env);
      }

      if (isPreviewAuthAllowed(env) && token.startsWith('mock_token_dev_')) {
        const isAdmin = token.replace('mock_token_dev_', '') === 'admin';
        return {
          id: isAdmin ? 'u_admin_999' : 'u_mock_123',
          name: isAdmin ? 'Platform Admin' : 'Demo Developer',
          email: isAdmin ? 'admin@niux.com' : 'user@niux.com',
          role: isAdmin ? 'admin' : 'user',
          plan: isAdmin ? 'pro' : 'free',
        };
      }
    }
  }

  // 2. Resolve Better Auth D1 session cookie (production & staged Better Auth mode)
  const betterAuthUser = await resolveBetterAuthUser(request, env);
  if (betterAuthUser) return betterAuthUser;

  // 3. Check signed HttpOnly NIUX session cookie (local/preview & bridged sessions)
  const cookies = parseCookieMap(request.headers.get('Cookie'));
  return resolveAndCheckSignedSession(cookies[SESSION_COOKIE_NAME], env);
}

export function sanitizeSystemConfig(raw: any): Partial<SystemConfig> {
  if (!raw || typeof raw !== 'object') return {};
  const sanitized: Record<string, any> = {};

  if (raw.authProvider === 'local' || raw.authProvider === 'better-auth') {
    sanitized.authProvider = raw.authProvider;
  } else if (raw.authProvider === 'logto') {
    sanitized.authProvider = 'local';
  }
  if (raw.dataProvider === 'local' || raw.dataProvider === 'd1') {
    sanitized.dataProvider = raw.dataProvider;
  }

  if (raw.branding && typeof raw.branding === 'object') {
    const allowedThemes: string[] = ['terminal'];
    const logoUrl =
      typeof raw.branding.logoUrl === 'string' &&
      (raw.branding.logoUrl === '' ||
        raw.branding.logoUrl.startsWith('/') ||
        BaseValidators.isSafeHttpUrl(raw.branding.logoUrl))
        ? raw.branding.logoUrl.trim()
        : '';
    const theme =
      raw.branding.theme === undefined || raw.branding.theme === null
        ? structuredClone(DEFAULT_NIUX_THEME_SPEC)
        : validateThemeSpecForWrite(raw.branding.theme);

    sanitized.branding = {
      homePicks: Array.isArray(raw.branding.homePicks) ? pickSlugs(raw.branding.homePicks) : undefined,
      siteName: String(raw.branding.siteName || 'NiuX').slice(0, 80),
      logoUrl,
      slogan: String(raw.branding.slogan || '').slice(0, 200),
      subSlogan: String(raw.branding.subSlogan || '').slice(0, 400),
      copyright: String(raw.branding.copyright || '').slice(0, 200),
      defaultTheme: allowedThemes.includes(raw.branding.defaultTheme) ? raw.branding.defaultTheme : 'terminal',
      theme,
    };
  }

  if (raw.betterAuth && typeof raw.betterAuth === 'object') {
    const cleanEmails = Array.isArray(raw.betterAuth.adminEmails)
      ? raw.betterAuth.adminEmails
          .map((e: unknown) => String(e || '').trim().toLowerCase())
          .filter((e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
          .slice(0, 50)
      : [];
    sanitized.betterAuth = {
      baseUrl:
        typeof raw.betterAuth.baseUrl === 'string' &&
        (raw.betterAuth.baseUrl === '' || BaseValidators.isSafeHttpUrl(raw.betterAuth.baseUrl))
          ? raw.betterAuth.baseUrl.trim()
          : '',
      enableEmailPassword: raw.betterAuth.enableEmailPassword !== false,
      enableGithub: Boolean(raw.betterAuth.enableGithub),
      enableGoogle: Boolean(raw.betterAuth.enableGoogle),
      adminEmails: cleanEmails,
    };
  }

  if (raw.d1 && typeof raw.d1 === 'object') {
    sanitized.d1 = {
      apiBaseUrl:
        typeof raw.d1.apiBaseUrl === 'string' &&
        (raw.d1.apiBaseUrl === '' || BaseValidators.isSafeHttpUrl(raw.d1.apiBaseUrl))
          ? raw.d1.apiBaseUrl.trim()
          : '',
      databaseId: typeof raw.d1.databaseId === 'string' ? raw.d1.databaseId.trim().slice(0, 128) : '',
    };
  }

  if (raw.plans && typeof raw.plans === 'object') {
    const allowedRecTypes = ['REDIRECT', 'A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'];
    const sanitizePlan = (
      p: any,
      fallbackUsd: number,
      fallbackCny: number,
      fallbackPeriodZh: string,
      fallbackPeriodEn: string
    ) => {
      const priceUsd =
        Number.isFinite(Number(p?.priceUsd)) && Number(p.priceUsd) >= 0
          ? Number(p.priceUsd)
          : Number.isFinite(Number(p?.price)) && Number(p.price) >= 0
          ? Number(p.price)
          : fallbackUsd;
      const priceCny =
        Number.isFinite(Number(p?.priceCny)) && Number(p.priceCny) >= 0
          ? Number(p.priceCny)
          : fallbackCny;
      const plan: Record<string, any> = {
        maxDomainsPerUser: Number.isInteger(Number(p?.maxDomainsPerUser)) ? Number(p.maxDomainsPerUser) : 1,
        allowedRecordTypes: Array.isArray(p?.allowedRecordTypes)
          ? p.allowedRecordTypes.filter((t: string) => allowedRecTypes.includes(t))
          : ['REDIRECT'],
        supportLevel: p?.supportLevel === 'priority' ? 'priority' : 'basic',
        whoisHide: Boolean(p?.whoisHide),
        ddosProtection: Boolean(p?.ddosProtection),
        customSubdirectories: Boolean(p?.customSubdirectories),
        price: priceUsd,
        priceUsd,
        priceCny,
        currency: typeof p?.currency === 'string' && p.currency.trim() ? p.currency.trim().slice(0, 8) : 'USD',
        billingPeriodZh: typeof p?.billingPeriodZh === 'string' ? p.billingPeriodZh.slice(0, 24) : fallbackPeriodZh,
        billingPeriodEn: typeof p?.billingPeriodEn === 'string' ? p.billingPeriodEn.slice(0, 24) : fallbackPeriodEn,
      };
      if (typeof p?.displayNameZh === 'string') plan.displayNameZh = p.displayNameZh.slice(0, 40);
      if (typeof p?.displayNameEn === 'string') plan.displayNameEn = p.displayNameEn.slice(0, 40);
      if (typeof p?.descriptionZh === 'string') plan.descriptionZh = p.descriptionZh.slice(0, 140);
      if (typeof p?.descriptionEn === 'string') plan.descriptionEn = p.descriptionEn.slice(0, 140);
      if (typeof p?.badgeZh === 'string') plan.badgeZh = p.badgeZh.slice(0, 24);
      if (typeof p?.badgeEn === 'string') plan.badgeEn = p.badgeEn.slice(0, 24);
      if (p?.apiEnabled !== undefined) plan.apiEnabled = Boolean(p.apiEnabled);
      if (p?.allowAcmeTxt !== undefined) plan.allowAcmeTxt = Boolean(p.allowAcmeTxt);
      if (p?.apiDailyWriteLimit !== undefined) {
        const limitNum = Number(p.apiDailyWriteLimit);
        if (Number.isFinite(limitNum)) {
          plan.apiDailyWriteLimit = Math.max(0, Math.min(100000, Math.round(limitNum)));
        }
      }
      return plan;
    };
    const plansObj: Record<string, any> = {};
    if (raw.plans.free && typeof raw.plans.free === 'object') {
      plansObj.free = sanitizePlan(raw.plans.free, 0, 0, '/ 永久免费', '/ forever');
    }
    if (raw.plans.pro && typeof raw.plans.pro === 'object') {
      plansObj.pro = sanitizePlan(raw.plans.pro, 9, 39, '/ 月', '/ month');
    }
    if (raw.plans.enterprise && typeof raw.plans.enterprise === 'object') {
      plansObj.enterprise = sanitizePlan(raw.plans.enterprise, 39, 199, '/ 月', '/ month');
    }
    if (Object.keys(plansObj).length > 0) {
      sanitized.plans = plansObj;
    }
  }

  if (raw.content && typeof raw.content === 'object') {
    const sanitizeNavLinks = (links: any) =>
      Array.isArray(links)
        ? links.slice(0, 12).map((item: any, idx: number) => {
            const rawHref = typeof item?.href === 'string' ? item.href.trim() : '';
            const safeHref =
              rawHref && (rawHref.startsWith('/') || BaseValidators.isSafeHttpUrl(rawHref))
                ? rawHref.slice(0, 300)
                : undefined;
            return {
              id: String(item?.id || `link_${idx}`).slice(0, 40),
              label: String(item?.label || '').slice(0, 40),
              href: safeHref,
              enabled: item?.enabled !== false,
            };
          })
        : undefined;

    const sanitizeLocale = (loc: any) => {
      if (!loc || typeof loc !== 'object') return undefined;
      return {
        navLinks: sanitizeNavLinks(loc.navLinks),
        footerLinks: sanitizeNavLinks(loc.footerLinks),
        heroTitle: String(loc.heroTitle || '').slice(0, 120),
        heroSubtitle: String(loc.heroSubtitle || '').slice(0, 300),
        searchPlaceholder: String(loc.searchPlaceholder || '').slice(0, 80),
        searchButtonText: String(loc.searchButtonText || '').slice(0, 40),
        examplePrefixes: Array.isArray(loc.examplePrefixes)
          ? loc.examplePrefixes.slice(0, 8).map((s: any) => String(s).trim().toLowerCase().slice(0, 30)).filter(Boolean)
          : undefined,
        dnsPreviewTitle: String(loc.dnsPreviewTitle || '').slice(0, 80),
        dnsPreviewLatency: String(loc.dnsPreviewLatency || '').slice(0, 80),
        capabilitiesTitle: String(loc.capabilitiesTitle || '').slice(0, 80),
        capabilities: Array.isArray(loc.capabilities)
          ? loc.capabilities.slice(0, 8).map((c: any, idx: number) => ({
              id: String(c?.id || `cap_${idx}`).slice(0, 40),
              visualType: ['dns', 'redirect', 'ssl', 'quota'].includes(c?.visualType) ? c.visualType : 'dns',
              title: String(c?.title || '').slice(0, 60),
              description: String(c?.description || '').slice(0, 160),
              badge: typeof c?.badge === 'string' ? c.badge.slice(0, 24) : undefined,
            }))
          : undefined,
        marketplaceTitle: String(loc.marketplaceTitle || '').slice(0, 80),
        marketplaceSubtitle: String(loc.marketplaceSubtitle || '').slice(0, 200),
        showcaseTitle: String(loc.showcaseTitle || '').slice(0, 80),
        showcaseSubtitle: String(loc.showcaseSubtitle || '').slice(0, 200),
        communityTitle: String(loc.communityTitle || '').slice(0, 80),
        communitySubtitle: String(loc.communitySubtitle || '').slice(0, 200),
        marketplacePageTitle: String(loc.marketplacePageTitle || '').slice(0, 100),
        marketplacePageSubtitle: String(loc.marketplacePageSubtitle || '').slice(0, 240),
        pricingPageTitle: String(loc.pricingPageTitle || '').slice(0, 100),
        pricingPageSubtitle: String(loc.pricingPageSubtitle || '').slice(0, 240),
        communityPageTitle: String(loc.communityPageTitle || '').slice(0, 100),
        communityPageSubtitle: String(loc.communityPageSubtitle || '').slice(0, 240),
        domainDetailsTitle: String(loc.domainDetailsTitle || '').slice(0, 120),
        domainDetailsSubtitle: String(loc.domainDetailsSubtitle || '').slice(0, 260),
        domainDetailsHighlights: Array.isArray(loc.domainDetailsHighlights)
          ? loc.domainDetailsHighlights.slice(0, 6).map((h: any) => ({
              icon: String(h?.icon || 'check_circle').slice(0, 40),
              title: String(h?.title || '').slice(0, 60),
              description: String(h?.description || '').slice(0, 180),
            }))
          : undefined,
      };
    };

    sanitized.content = {
      ...(raw.content.zh ? { zh: sanitizeLocale(raw.content.zh) } : {}),
      ...(raw.content.en ? { en: sanitizeLocale(raw.content.en) } : {}),
    };
  }

  if (raw.modules && typeof raw.modules === 'object') {
    sanitized.modules = {
      domainSearch: Boolean(raw.modules.domainSearch),
      marketplace: Boolean(raw.modules.marketplace),
      showcase: Boolean(raw.modules.showcase),
      community: Boolean(raw.modules.community),
      stats: {
        totalRegistered: Boolean(raw.modules.stats?.totalRegistered),
        totalUsers: Boolean(raw.modules.stats?.totalUsers),
        registrationsToday: Boolean(raw.modules.stats?.registrationsToday),
      },
    };
  }

  if (raw.security && typeof raw.security === 'object') {
    const clampInt = (v: unknown, min: number, max: number, fallback: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
    };
    const sanitizeList = (arr: any, maxItems: number, maxLen: number) =>
      Array.isArray(arr)
        ? Array.from(
            new Set(
              arr
                .filter((item: any) => typeof item === 'string')
                .map((item: string) => item.trim().toLowerCase().slice(0, maxLen))
                .filter(Boolean)
            )
          ).slice(0, maxItems)
        : [];

    const sec: Record<string, any> = {
      registrationApprovalMode: raw.security.registrationApprovalMode === 'manual' ? 'manual' : 'auto',
      reservedPrefixes: sanitizeList(raw.security.reservedPrefixes, 300, 63).filter((label) =>
        /^[a-z0-9-]+$/.test(label)
      ),
      blockedTargets: sanitizeList(raw.security.blockedTargets, 300, 128),
      captcha: {
        enabled: Boolean(raw.security.captcha?.enabled),
        provider: raw.security.captcha?.provider === 'hcaptcha' ? 'hcaptcha' : 'turnstile',
        // Public site key only; secrets live strictly in Cloudflare server env vars
        siteKey:
          typeof raw.security.captcha?.siteKey === 'string'
            ? raw.security.captcha.siteKey.trim().slice(0, 128)
            : '',
      },
    };

    if (raw.security.lifecycle && typeof raw.security.lifecycle === 'object') {
      const lc = raw.security.lifecycle;
      const expiryMode =
        lc.expiryMode === 'auto_active' || lc.expiryMode === 'never_expire' ? lc.expiryMode : 'manual_renew';
      sec.lifecycle = {
        expiryMode,
        freeDefaultDays: clampInt(lc.freeDefaultDays, 1, 3650, 180),
        paidDefaultDays: clampInt(lc.paidDefaultDays, 1, 3650, 365),
        renewWindowDays: clampInt(lc.renewWindowDays, 1, 365, 30),
        graceDays: clampInt(lc.graceDays, 0, 365, 14),
      };
    }

    if (raw.security.contentSafety && typeof raw.security.contentSafety === 'object') {
      const cs = raw.security.contentSafety;
      const dohPrecheckMode =
        cs.dohPrecheckMode === 'security' || cs.dohPrecheckMode === 'off' ? cs.dohPrecheckMode : 'family';
      sec.contentSafety = {
        dohPrecheckMode,
        criticalRiskThreshold: clampInt(cs.criticalRiskThreshold, 50, 100, 85),
        autoSuspendOnCritical: Boolean(cs.autoSuspendOnCritical),
        aiDailyLimit: clampInt(cs.aiDailyLimit, 0, 10000, 300),
      };
    }

    if (raw.security.globalApiDailyWriteBudget !== undefined) {
      sec.globalApiDailyWriteBudget = clampInt(raw.security.globalApiDailyWriteBudget, 100, 90000, 30000);
    }

    sanitized.security = sec;
  }

  if (raw.geoConfig && typeof raw.geoConfig === 'object') {
    const clampInt = (v: unknown, min: number, max: number, fallback: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
    };
    const clampPrice = (v: unknown, fallback: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(0, Math.min(9999, Math.round(n * 100) / 100)) : fallback;
    };
    const g = raw.geoConfig;
    const rawCosts = g.actionCosts && typeof g.actionCosts === 'object' ? g.actionCosts : {};
    const sanitizedTiers: Record<string, any> = {};
    if (g.tiers && typeof g.tiers === 'object') {
      const defaultsByTier = {
        free: { usd: 0, cny: 0 },
        pro: { usd: 9, cny: 39 },
        enterprise: { usd: 39, cny: 199 },
      };
      for (const tierId of ['free', 'pro', 'enterprise'] as const) {
        const t =
          g.tiers[tierId] ||
          (tierId === 'enterprise' ? g.tiers.flagship : tierId === 'pro' ? g.tiers.growth : undefined);
        if (!t || typeof t !== 'object') continue;
        const priceUsd = clampPrice(t.priceUsd ?? t.priceMonthly, defaultsByTier[tierId].usd);
        const priceCny = clampPrice(t.priceCny, defaultsByTier[tierId].cny);
        sanitizedTiers[tierId] = {
          id: tierId,
          nameZh: String(t.nameZh || tierId).slice(0, 40),
          nameEn: String(t.nameEn || tierId).slice(0, 40),
          badgeZh: typeof t.badgeZh === 'string' ? t.badgeZh.slice(0, 20) : undefined,
          badgeEn: typeof t.badgeEn === 'string' ? t.badgeEn.slice(0, 20) : undefined,
          priceMonthly: priceUsd,
          priceUsd,
          priceCny,
          currency: 'USD',
          monthlyPointsGrant: clampInt(t.monthlyPointsGrant, 0, 100000, 20),
          maxHostedDomains: clampInt(t.maxHostedDomains, -1, 1000, 0),
          allowIndexNow: Boolean(t.allowIndexNow),
          allowBaiduPush: Boolean(t.allowBaiduPush),
          allowDeepAudit: t.allowDeepAudit !== false,
          allowMonitoring: t.allowMonitoring !== false,
          allowExport: t.allowExport !== false,
          descriptionZh: String(t.descriptionZh || '').slice(0, 180),
          descriptionEn: String(t.descriptionEn || '').slice(0, 180),
        };
      }
    }

    sanitized.geoConfig = {
      enabled: g.enabled !== false,
      freeSignupBonus: clampInt(g.freeSignupBonus, 0, 1000, 30),
      freeMonthlyGrant: clampInt(g.freeMonthlyGrant, 0, 1000, 20),
      freeBalanceCap: clampInt(g.freeBalanceCap, 0, 5000, 50),
      actionCosts: {
        liteAudit: clampInt(rawCosts.liteAudit, 0, 100, DEFAULT_GEO_CONFIG.actionCosts.liteAudit),
        deepAudit: clampInt(rawCosts.deepAudit, 0, 100, DEFAULT_GEO_CONFIG.actionCosts.deepAudit),
        monitorRefresh: clampInt(rawCosts.monitorRefresh, 0, 100, DEFAULT_GEO_CONFIG.actionCosts.monitorRefresh),
        assetGenerate: clampInt(rawCosts.assetGenerate, 0, 100, DEFAULT_GEO_CONFIG.actionCosts.assetGenerate),
        edgePublish: clampInt(rawCosts.edgePublish, 0, 100, DEFAULT_GEO_CONFIG.actionCosts.edgePublish),
        pushSubmit: clampInt(rawCosts.pushSubmit, 0, 100, DEFAULT_GEO_CONFIG.actionCosts.pushSubmit),
        citationCheck: clampInt(rawCosts.citationCheck, 0, 100, DEFAULT_GEO_CONFIG.actionCosts.citationCheck),
      },
      ...(Object.keys(sanitizedTiers).length > 0 ? { tiers: sanitizedTiers } : {}),
      ...(Array.isArray(g.creditPacks)
        ? {
            creditPacks: g.creditPacks.slice(0, 6).map((p: any, idx: number) => {
              const priceUsd = clampPrice(p?.priceUsd ?? p?.price, 5);
              const priceCny = clampPrice(p?.priceCny, Math.round(priceUsd * 7));
              return {
                id: String(p?.id || `pack_${idx}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || `pack_${idx}`,
                nameZh: String(p?.nameZh || `积分包 ${idx + 1}`).slice(0, 40),
                nameEn: String(p?.nameEn || `Credit Pack ${idx + 1}`).slice(0, 40),
                points: clampInt(p?.points, 10, 100000, 200),
                price: priceUsd,
                priceUsd,
                priceCny,
                currency: 'USD',
                badgeZh: typeof p?.badgeZh === 'string' ? p.badgeZh.slice(0, 20) : undefined,
                badgeEn: typeof p?.badgeEn === 'string' ? p.badgeEn.slice(0, 20) : undefined,
              };
            }),
          }
        : {}),
      ...(g.probeLimits && typeof g.probeLimits === 'object'
        ? {
            probeLimits: {
              timeoutMs: clampInt(g.probeLimits.timeoutMs, 1500, 15000, 6000),
              maxBodyBytes: clampInt(g.probeLimits.maxBodyBytes, 64 * 1024, 2 * 1024 * 1024, 512 * 1024),
              maxRedirects: clampInt(g.probeLimits.maxRedirects, 0, 5, 3),
            },
          }
        : {}),
    };
  }

  return sanitized;
}
