import type {
  BandAuthLoginMode,
  BandAuthPublicConfig,
  BandAuthTransportMode,
  BandFeedPublicConfig,
} from '../../types';

export interface StoredBandAuthSettings {
  issuer: string;
  clientId: string;
  clientSecret: string;
  canonicalOrigin: string;
  adminSubs: string;
  loginMode: BandAuthLoginMode;
  transportMode: BandAuthTransportMode;
}

export interface StoredBandFeedSettings {
  baseUrl: string;
  siteId: string;
  token: string;
  webhookSecret: string;
  aiEnabled: boolean;
}

const KEY_BAND_AUTH = 'band_auth_config';
const KEY_BAND_FEED = 'band_feed_config';

function getMemoryKv(): Map<string, string> {
  const g = globalThis as unknown as { __NIUX_BAND_SETTINGS__?: Map<string, string> };
  if (!g.__NIUX_BAND_SETTINGS__) {
    g.__NIUX_BAND_SETTINGS__ = new Map<string, string>();
  }
  return g.__NIUX_BAND_SETTINGS__;
}

async function readSettingJson<T>(env: CloudflareEnv, key: string): Promise<Partial<T> | null> {
  if (env.DB) {
    try {
      const row = await env.DB.prepare('SELECT value FROM system_settings WHERE key = ?')
        .bind(key)
        .first<{ value: string }>();
      if (row?.value) {
        return JSON.parse(row.value) as Partial<T>;
      }
    } catch {
      // Fallback to memory / env when table is not yet initialized
    }
  }
  const mem = getMemoryKv().get(key);
  if (mem) {
    try {
      return JSON.parse(mem) as Partial<T>;
    } catch {
      return null;
    }
  }
  return null;
}

async function writeSettingJson(env: CloudflareEnv, key: string, value: unknown): Promise<void> {
  const serialized = JSON.stringify(value);
  getMemoryKv().set(key, serialized);
  if (env.DB) {
    await env.DB.prepare(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`
    )
      .bind(key, serialized)
      .run();
  }
}

export function maskSecret(secret: string): string {
  const s = secret.trim();
  if (!s) return '';
  if (s.length <= 8) return `${s.slice(0, 2)}••••`;
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export function normalizeOriginUrl(raw: string): string {
  const clean = raw.trim().replace(/\/+$/, '');
  if (!clean) return '';
  try {
    const u = new URL(clean);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return clean;
  } catch {
    return '';
  }
}

function getRegistrableRoot(hostname: string): string {
  const host = hostname.trim().toLowerCase();
  if (!host || host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return host;
  const parts = host.split('.').filter(Boolean);
  if (parts.length <= 2) return host;
  return parts.slice(-2).join('.');
}

export function canUseDirectSameSiteAuth(issuer: string, canonicalOrigin: string): boolean {
  if (!issuer || !canonicalOrigin) return false;
  try {
    const issuerUrl = new URL(issuer);
    const appUrl = new URL(canonicalOrigin);
    if (issuerUrl.pathname && issuerUrl.pathname !== '/' && issuerUrl.pathname.startsWith('/t/')) {
      return false;
    }
    const issuerRoot = getRegistrableRoot(issuerUrl.hostname);
    const appRoot = getRegistrableRoot(appUrl.hostname);
    return Boolean(issuerRoot && issuerRoot === appRoot && issuerRoot.includes('.'));
  } catch {
    return false;
  }
}

function normalizeTransportMode(raw: unknown): BandAuthTransportMode {
  if (raw === 'proxy' || raw === 'direct' || raw === 'auto') return raw;
  return 'auto';
}

export async function getBandAuthSettings(
  env: CloudflareEnv,
  fallbackOrigin = 'https://niux.com'
): Promise<StoredBandAuthSettings> {
  const saved = await readSettingJson<StoredBandAuthSettings>(env, KEY_BAND_AUTH);
  const issuer = normalizeOriginUrl(saved?.issuer || env.BAND_AUTH_ISSUER || '');
  const clientId = (saved?.clientId || env.BAND_AUTH_CLIENT_ID || '').trim();
  const clientSecret = (saved?.clientSecret || env.BAND_AUTH_CLIENT_SECRET || '').trim();
  const canonicalOrigin = normalizeOriginUrl(
    saved?.canonicalOrigin || env.BAND_AUTH_CANONICAL_ORIGIN || env.SITE_URL || fallbackOrigin
  );
  const adminSubs = (saved?.adminSubs ?? env.BAND_AUTH_ADMIN_SUBS ?? '').trim();
  const rawMode = saved?.loginMode || env.BAND_AUTH_LOGIN_MODE || 'headless';
  const loginMode: BandAuthLoginMode = rawMode === 'oidc' ? 'oidc' : 'headless';
  const transportMode = normalizeTransportMode(saved?.transportMode || env.BAND_AUTH_TRANSPORT_MODE || 'auto');

  return {
    issuer,
    clientId,
    clientSecret,
    canonicalOrigin,
    adminSubs,
    loginMode,
    transportMode,
  };
}

export async function saveBandAuthSettings(
  env: CloudflareEnv,
  patch: Partial<StoredBandAuthSettings>,
  fallbackOrigin = 'https://niux.com'
): Promise<StoredBandAuthSettings> {
  const current = await getBandAuthSettings(env, fallbackOrigin);
  const next: StoredBandAuthSettings = {
    issuer: patch.issuer !== undefined ? normalizeOriginUrl(patch.issuer) : current.issuer,
    clientId: patch.clientId !== undefined ? patch.clientId.trim() : current.clientId,
    clientSecret:
      patch.clientSecret !== undefined && patch.clientSecret.trim() !== ''
        ? patch.clientSecret.trim()
        : current.clientSecret,
    canonicalOrigin:
      patch.canonicalOrigin !== undefined
        ? normalizeOriginUrl(patch.canonicalOrigin)
        : current.canonicalOrigin,
    adminSubs: patch.adminSubs !== undefined ? patch.adminSubs.trim() : current.adminSubs,
    loginMode: patch.loginMode === 'oidc' ? 'oidc' : patch.loginMode === 'headless' ? 'headless' : current.loginMode,
    transportMode:
      patch.transportMode !== undefined ? normalizeTransportMode(patch.transportMode) : current.transportMode,
  };
  await writeSettingJson(env, KEY_BAND_AUTH, next);
  return next;
}

export function toPublicBandAuthConfig(s: StoredBandAuthSettings): BandAuthPublicConfig {
  const base = s.canonicalOrigin || 'https://niux.com';
  const adminSubsList = s.adminSubs
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  const effectiveTransport: 'proxy' | 'direct' =
    s.transportMode === 'direct' && s.issuer
      ? 'direct'
      : s.transportMode === 'auto' && canUseDirectSameSiteAuth(s.issuer, base)
        ? 'direct'
        : 'proxy';
  const apiBaseUrl = effectiveTransport === 'direct' && s.issuer ? s.issuer : '/api/auth/band';
  return {
    configured: Boolean(s.issuer && s.clientId && s.clientSecret),
    issuer: s.issuer,
    clientId: s.clientId,
    canonicalOrigin: base,
    loginMode: s.loginMode,
    transportMode: s.transportMode,
    effectiveTransport,
    apiBaseUrl,
    hasClientSecret: Boolean(s.clientSecret),
    adminSubsCount: adminSubsList.length,
    redirectUri: `${base}/api/auth/oidc/callback`,
    backchannelLogoutUri: `${base}/api/auth/oidc/backchannel`,
    postLogoutRedirectUri: `${base}/`,
    customLoginUrl: `${base}/login`,
    allowedCorsOrigins: base,
  };
}

export async function getBandFeedSettings(env: CloudflareEnv): Promise<StoredBandFeedSettings> {
  const saved = await readSettingJson<StoredBandFeedSettings>(env, KEY_BAND_FEED);
  const baseUrl = normalizeOriginUrl(saved?.baseUrl || env.BAND_FEED_BASE_URL || 'https://feed.api.band');
  const siteId = (saved?.siteId || env.BAND_FEED_SITE_ID || 'niux.com').trim();
  const token = (saved?.token || env.BAND_FEED_TOKEN || '').trim();
  const webhookSecret = (saved?.webhookSecret || env.BAND_FEED_WEBHOOK_SECRET || '').trim();
  const aiEnabled = typeof saved?.aiEnabled === 'boolean' ? saved.aiEnabled : true;

  return {
    baseUrl,
    siteId,
    token,
    webhookSecret,
    aiEnabled,
  };
}

export async function saveBandFeedSettings(
  env: CloudflareEnv,
  patch: Partial<StoredBandFeedSettings>
): Promise<StoredBandFeedSettings> {
  const current = await getBandFeedSettings(env);
  const next: StoredBandFeedSettings = {
    baseUrl: patch.baseUrl !== undefined ? normalizeOriginUrl(patch.baseUrl) : current.baseUrl,
    siteId: patch.siteId !== undefined ? patch.siteId.trim() : current.siteId,
    token: patch.token !== undefined && patch.token.trim() !== '' ? patch.token.trim() : current.token,
    webhookSecret:
      patch.webhookSecret !== undefined && patch.webhookSecret.trim() !== ''
        ? patch.webhookSecret.trim()
        : current.webhookSecret,
    aiEnabled: typeof patch.aiEnabled === 'boolean' ? patch.aiEnabled : current.aiEnabled,
  };
  await writeSettingJson(env, KEY_BAND_FEED, next);
  return next;
}

export function toPublicBandFeedConfig(
  s: StoredBandFeedSettings,
  env: CloudflareEnv,
  origin = 'https://niux.com'
): BandFeedPublicConfig {
  const hasServiceBinding = Boolean(env.BAND_FEED);
  return {
    configured: Boolean((hasServiceBinding || s.baseUrl) && s.token),
    hasServiceBinding,
    baseUrl: s.baseUrl,
    siteId: s.siteId,
    hasToken: Boolean(s.token),
    tokenMasked: maskSecret(s.token),
    hasWebhookSecret: Boolean(s.webhookSecret),
    webhookUrl: `${origin.replace(/\/+$/, '')}/api/webhooks/feed`,
    aiEnabled: s.aiEnabled,
  };
}
