import type {
  BandAuthLoginMode,
  BandAuthPublicConfig,
  BandAuthTransportMode,
  BandFeedPublicConfig,
} from '../../types';
import { DEFAULT_FEED_SITE_ID, InvalidFeedSiteId, isFeedSiteId } from '../bandFeedSite';
import { decryptSecret, encryptSecret } from './crypto';
import { isPreviewAuthAllowed, ServerValidators } from './security';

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
/** Last-resort public origin when neither request origin nor SITE_URL is available. */
const FALLBACK_SITE_ORIGIN = 'https://niux.com';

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

function isBlockedIpv6Literal(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!host.includes(':')) return false;
  if (host === '::' || host === '::1' || host === '0:0:0:0:0:0:0:0' || host === '0:0:0:0:0:0:0:1') {
    return true;
  }
  const mapped = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped && !ServerValidators.isValidIP(mapped[1])) {
    return true;
  }
  const firstHextet = host.split(':')[0] || '';
  if (/^fe[89ab][0-9a-f]?$/i.test(firstHextet)) return true; // link-local fe80::/10
  if (/^f[cd][0-9a-f]{2}$/i.test(firstHextet)) return true; // ULA fc00::/7
  if (/^ff[0-9a-f]{2}$/i.test(firstHextet)) return true; // multicast ff00::/8
  if (typeof (ServerValidators as any).isValidIPv6 === 'function') {
    return !(ServerValidators as any).isValidIPv6(host);
  }
  return false;
}

function isSafeOriginHost(hostname: string, env?: CloudflareEnv): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return false;

  const isLoopbackName = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (isLoopbackName) {
    return Boolean(env && isPreviewAuthAllowed(env));
  }

  if (
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^(?:\d+|0x[0-9a-f]+)$/i.test(host)
  ) {
    return false;
  }

  if (host.includes(':')) {
    return !isBlockedIpv6Literal(host);
  }

  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    return ServerValidators.isValidIP(host);
  }

  return host.includes('.');
}

export function normalizeOriginUrl(raw: string, env?: CloudflareEnv): string {
  const clean = raw.trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (!ServerValidators.isSafeHttpUrl(clean)) return '';
  try {
    const u = new URL(clean);
    if (u.username || u.password) return '';
    if (!isSafeOriginHost(u.hostname, env)) return '';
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

async function safeDecryptStoredSecret(stored: string | undefined, env: CloudflareEnv): Promise<string> {
  if (!stored) return '';
  try {
    return await decryptSecret(stored, env);
  } catch (err) {
    console.warn('Failed to decrypt stored secret:', err);
    return '';
  }
}

export async function getBandAuthSettings(
  env: CloudflareEnv,
  fallbackOrigin?: string
): Promise<StoredBandAuthSettings> {
  const saved = await readSettingJson<StoredBandAuthSettings>(env, KEY_BAND_AUTH);
  const issuer = normalizeOriginUrl(saved?.issuer || env.BAND_AUTH_ISSUER || '', env);
  const clientId = (saved?.clientId || env.BAND_AUTH_CLIENT_ID || '').trim();
  const decryptedSavedSecret = await safeDecryptStoredSecret(saved?.clientSecret?.trim(), env);
  const clientSecret = (decryptedSavedSecret || env.BAND_AUTH_CLIENT_SECRET || '').trim();
  const canonicalOrigin = normalizeOriginUrl(
    saved?.canonicalOrigin || env.BAND_AUTH_CANONICAL_ORIGIN || env.SITE_URL || fallbackOrigin || FALLBACK_SITE_ORIGIN,
    env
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
  fallbackOrigin?: string
): Promise<StoredBandAuthSettings> {
  const rawSaved = await readSettingJson<StoredBandAuthSettings>(env, KEY_BAND_AUTH);
  const current = await getBandAuthSettings(env, fallbackOrigin);

  let nextIssuer = rawSaved?.issuer !== undefined ? normalizeOriginUrl(rawSaved.issuer, env) : current.issuer;
  if (patch.issuer !== undefined) {
    const trimmedIssuer = patch.issuer.trim();
    if (trimmedIssuer === '') {
      nextIssuer = '';
    } else {
      const normalized = normalizeOriginUrl(trimmedIssuer, env);
      if (!normalized) {
        throw new Error('Invalid or unsafe Band Auth Issuer URL (private/loopback addresses are blocked).');
      }
      nextIssuer = normalized;
    }
  }

  let nextCanonicalOrigin =
    rawSaved?.canonicalOrigin !== undefined
      ? normalizeOriginUrl(rawSaved.canonicalOrigin, env)
      : current.canonicalOrigin;
  if (patch.canonicalOrigin !== undefined) {
    const trimmedOrigin = patch.canonicalOrigin.trim();
    if (trimmedOrigin === '') {
      nextCanonicalOrigin = '';
    } else {
      const normalized = normalizeOriginUrl(trimmedOrigin, env);
      if (!normalized) {
        throw new Error('Invalid or unsafe Canonical Origin URL (private/loopback addresses are blocked).');
      }
      nextCanonicalOrigin = normalized;
    }
  }

  const nextClientSecret =
    patch.clientSecret !== undefined && patch.clientSecret.trim() !== ''
      ? await encryptSecret(patch.clientSecret.trim(), env)
      : (rawSaved?.clientSecret || '').trim();

  const nextToStore: StoredBandAuthSettings = {
    issuer: nextIssuer,
    clientId: patch.clientId !== undefined ? patch.clientId.trim() : current.clientId,
    clientSecret: nextClientSecret,
    canonicalOrigin: nextCanonicalOrigin,
    adminSubs: patch.adminSubs !== undefined ? patch.adminSubs.trim() : current.adminSubs,
    loginMode: patch.loginMode === 'oidc' ? 'oidc' : patch.loginMode === 'headless' ? 'headless' : current.loginMode,
    transportMode:
      patch.transportMode !== undefined ? normalizeTransportMode(patch.transportMode) : current.transportMode,
  };
  await writeSettingJson(env, KEY_BAND_AUTH, nextToStore);
  return getBandAuthSettings(env, fallbackOrigin);
}

export function toPublicBandAuthConfig(s: StoredBandAuthSettings): BandAuthPublicConfig {
  const base = s.canonicalOrigin || FALLBACK_SITE_ORIGIN;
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

function feedSiteId(env: CloudflareEnv, saved: Partial<StoredBandFeedSettings> | null) {
  // Keep an explicitly configured legacy ID visible for correction. Never silently
  // move its inbox or cursor into a different site.
  const hasSavedSiteId = saved !== null && Object.prototype.hasOwnProperty.call(saved, 'siteId');
  return hasSavedSiteId
    ? (typeof saved.siteId === 'string' ? saved.siteId.trim() : '')
    : env.BAND_FEED_SITE_ID?.trim() || DEFAULT_FEED_SITE_ID;
}

// Reading approved references needs only the site, never the upstream secrets.
// Do not fall back to a different site's inbox on a failed D1 read.
export async function readFeedReferenceSite(env: CloudflareEnv) {
  if (!env.DB) throw new Error('Feed database unavailable');
  const row = await env.DB.prepare(`SELECT json_extract(value, '$.siteId') AS siteId
    FROM system_settings WHERE key = ? AND json_type(value, '$.siteId') IS NOT NULL`)
    .bind(KEY_BAND_FEED).first<{ siteId: string }>();
  const siteId = feedSiteId(env, row);
  if (!isFeedSiteId(siteId)) throw new InvalidFeedSiteId();
  return siteId;
}

export async function getBandFeedSettings(env: CloudflareEnv): Promise<StoredBandFeedSettings> {
  const saved = await readSettingJson<StoredBandFeedSettings>(env, KEY_BAND_FEED);
  const baseUrl = normalizeOriginUrl(saved?.baseUrl || env.BAND_FEED_BASE_URL || 'https://feed.api.band', env);
  const siteId = feedSiteId(env, saved);
  const decryptedToken = await safeDecryptStoredSecret(saved?.token?.trim(), env);
  const decryptedWebhook = await safeDecryptStoredSecret(saved?.webhookSecret?.trim(), env);
  const token = (decryptedToken || env.BAND_FEED_TOKEN || '').trim();
  const webhookSecret = (decryptedWebhook || env.BAND_FEED_WEBHOOK_SECRET || '').trim();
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
  const rawSaved = await readSettingJson<StoredBandFeedSettings>(env, KEY_BAND_FEED);
  const current = await getBandFeedSettings(env);
  const siteId = patch.siteId === undefined ? current.siteId : patch.siteId.trim();
  if (!isFeedSiteId(siteId)) throw new InvalidFeedSiteId();

  let nextBaseUrl = rawSaved?.baseUrl !== undefined ? normalizeOriginUrl(rawSaved.baseUrl, env) : current.baseUrl;
  if (patch.baseUrl !== undefined) {
    const trimmedBaseUrl = patch.baseUrl.trim();
    if (trimmedBaseUrl === '') {
      nextBaseUrl = '';
    } else {
      const normalized = normalizeOriginUrl(trimmedBaseUrl, env);
      if (!normalized) {
        throw new Error('Invalid or unsafe Band Feed Base URL (private/loopback addresses are blocked).');
      }
      nextBaseUrl = normalized;
    }
  }

  const nextToken =
    patch.token !== undefined && patch.token.trim() !== ''
      ? await encryptSecret(patch.token.trim(), env)
      : (rawSaved?.token || '').trim();
  const nextWebhookSecret =
    patch.webhookSecret !== undefined && patch.webhookSecret.trim() !== ''
      ? await encryptSecret(patch.webhookSecret.trim(), env)
      : (rawSaved?.webhookSecret || '').trim();

  const nextToStore: StoredBandFeedSettings = {
    baseUrl: nextBaseUrl,
    siteId,
    token: nextToken,
    webhookSecret: nextWebhookSecret,
    aiEnabled: typeof patch.aiEnabled === 'boolean' ? patch.aiEnabled : current.aiEnabled,
  };
  await writeSettingJson(env, KEY_BAND_FEED, nextToStore);
  return getBandFeedSettings(env);
}

export function toPublicBandFeedConfig(
  s: StoredBandFeedSettings,
  env: CloudflareEnv,
  origin = env.SITE_URL || FALLBACK_SITE_ORIGIN
): BandFeedPublicConfig {
  const hasServiceBinding = Boolean(env.BAND_FEED);
  return {
    configured: Boolean(isFeedSiteId(s.siteId) && (hasServiceBinding || s.baseUrl) && s.token),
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
