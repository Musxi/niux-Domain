import type { BandAuthSelfCheckResult, User } from '../../types';
import { getBandAuthSettings, type StoredBandAuthSettings } from './bandConfig';

interface OidcDiscoveryDoc {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
  end_session_endpoint?: string;
  jwks_uri: string;
  id_token_signing_alg_values_supported?: string[];
}

interface JwkKey {
  kid?: string;
  kty: string;
  alg?: string;
  use?: string;
  crv?: string;
  x?: string;
  y?: string;
  n?: string;
  e?: string;
}

interface StoredOidcState {
  state: string;
  nonce: string;
  codeVerifier: string;
  redirectTo: string;
  expiresAt: number;
}

interface JwksCacheEntry {
  keys: JwkKey[];
  fetchedAt: number;
}

const discoveryCache = new Map<string, { doc: OidcDiscoveryDoc; fetchedAt: number }>();
const jwksCache = new Map<string, JwksCacheEntry>();
const memoryOidcStates = new Map<string, StoredOidcState>();
const memoryLogoutJtis = new Map<string, number>();
const memorySessionRevocations = new Map<string, { revokedAt: number; expiresAt: number }>();
const revokedSubCache = new Map<string, { revokedAt: number | null; cachedAt: number }>();

const DISCOVERY_TTL_MS = 5 * 60 * 1000;
const JWKS_TTL_MS = 5 * 60 * 1000;
const JWKS_REFRESH_COOLDOWN_MS = 30 * 1000;
const OIDC_STATE_TTL_MS = 10 * 60 * 1000;
const SESSION_REVOCATION_TTL_SEC = 7 * 24 * 3600;
const REVOKED_SUB_CACHE_TTL_MS = 30 * 1000;
const MAX_MEMORY_MAP_SIZE = 1000;

function setMapBounded<K, V>(map: Map<K, V>, key: K, value: V, maxSize = MAX_MEMORY_MAP_SIZE): void {
  if (!map.has(key) && map.size >= maxSize) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function pruneExpiredMap<K, V>(map: Map<K, V>, isExpired: (v: V) => boolean): void {
  for (const [k, v] of map) {
    if (isExpired(v)) map.delete(k);
  }
}

function toBase64UrlBytes(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

function decodeJwtPart<T = Record<string, unknown>>(part: string): T {
  const bytes = fromBase64UrlToBytes(part);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

export function generateRandomBase64Url(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64UrlBytes(bytes);
}

export async function computeS256Challenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return toBase64UrlBytes(new Uint8Array(digest));
}

async function fetchJsonStrict<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    redirect: 'manual',
    headers: {
      Accept: 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (res.status >= 300 && res.status < 400) {
    throw new Error(`Unexpected redirect (${res.status}) from ${url}`);
  }
  if (!res.ok) {
    const snippet = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} from ${url}: ${snippet.slice(0, 180)}`);
  }
  return (await res.json()) as T;
}

export async function discoverBandAuth(issuer: string, forceRefresh = false): Promise<OidcDiscoveryDoc> {
  const cleanIssuer = issuer.replace(/\/+$/, '');
  const cached = discoveryCache.get(cleanIssuer);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < DISCOVERY_TTL_MS) {
    return cached.doc;
  }
  const url = `${cleanIssuer}/.well-known/openid-configuration`;
  const doc = await fetchJsonStrict<OidcDiscoveryDoc>(url);
  if (!doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri) {
    throw new Error('Incomplete OIDC discovery metadata');
  }
  discoveryCache.set(cleanIssuer, { doc, fetchedAt: Date.now() });
  return doc;
}

export async function fetchJwks(jwksUri: string, forceRefresh = false): Promise<JwkKey[]> {
  const cached = jwksCache.get(jwksUri);
  const now = Date.now();
  if (cached) {
    if (!forceRefresh && now - cached.fetchedAt < JWKS_TTL_MS) {
      return cached.keys;
    }
    if (forceRefresh && now - cached.fetchedAt < JWKS_REFRESH_COOLDOWN_MS) {
      return cached.keys;
    }
  }
  const data = await fetchJsonStrict<{ keys?: JwkKey[] }>(jwksUri);
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache.set(jwksUri, { keys, fetchedAt: now });
  return keys;
}

async function verifyJwtWithJwk(
  signingInput: string,
  signatureBytes: Uint8Array,
  alg: string,
  jwk: JwkKey
): Promise<boolean> {
  if (jwk.alg && jwk.alg !== alg) return false;
  const data = new TextEncoder().encode(signingInput);
  const sigBuf = signatureBytes.buffer.slice(
    signatureBytes.byteOffset,
    signatureBytes.byteOffset + signatureBytes.byteLength
  ) as ArrayBuffer;
  const dataBuf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;

  if (alg === 'EdDSA') {
    if (jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519') return false;
    const key = await crypto.subtle.importKey('jwk', jwk as JsonWebKey, { name: 'Ed25519' }, false, ['verify']);
    return crypto.subtle.verify('Ed25519', key, sigBuf, dataBuf);
  }

  if (alg === 'RS256') {
    if (jwk.kty !== 'RSA') return false;
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk as JsonWebKey,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sigBuf, dataBuf);
  }

  if (alg === 'ES256') {
    if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || signatureBytes.length !== 64) return false;
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk as JsonWebKey,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sigBuf, dataBuf);
  }

  return false;
}

export async function verifyOidcJwt(
  token: string,
  jwksUri: string
): Promise<{ header: Record<string, any>; payload: Record<string, any> }> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Invalid JWT format');
  const [headerPart, payloadPart, sigPart] = parts;
  const header = decodeJwtPart<Record<string, any>>(headerPart);
  const payload = decodeJwtPart<Record<string, any>>(payloadPart);
  const alg = String(header.alg || '');
  if (!alg || alg === 'none' || !['EdDSA', 'RS256', 'ES256'].includes(alg)) {
    throw new Error(`Unsupported JWT algorithm: ${alg || 'none'}`);
  }

  const sigBytes = fromBase64UrlToBytes(sigPart);
  const signingInput = `${headerPart}.${payloadPart}`;
  const kid = typeof header.kid === 'string' ? header.kid : undefined;

  let keys = await fetchJwks(jwksUri, false);
  let candidates = kid ? keys.filter((k) => k.kid === kid) : keys;
  if (candidates.length === 0) {
    keys = await fetchJwks(jwksUri, true);
    candidates = kid ? keys.filter((k) => k.kid === kid) : keys;
  }

  for (const key of candidates) {
    try {
      const valid = await verifyJwtWithJwk(signingInput, sigBytes, alg, key);
      if (valid) return { header, payload };
    } catch {
      // Try next candidate key
    }
  }
  throw new Error('JWT signature verification failed');
}

export async function saveOidcState(env: CloudflareEnv, record: StoredOidcState): Promise<void> {
  const now = Date.now();
  pruneExpiredMap(memoryOidcStates, (v) => v.expiresAt <= now);
  setMapBounded(memoryOidcStates, record.state, record, MAX_MEMORY_MAP_SIZE);
  if (env.DB) {
    try {
      await env.DB.prepare(
        `INSERT INTO oidc_auth_states (state, nonce, code_verifier, redirect_to, expires_at)
         VALUES (?, ?, ?, ?, ?)`
      )
        .bind(record.state, record.nonce, record.codeVerifier, record.redirectTo, record.expiresAt)
        .run();
      await env.DB.prepare('DELETE FROM oidc_auth_states WHERE expires_at <= ?').bind(now).run();
    } catch {
      // Memory fallback already saved
    }
  }
}

export async function consumeOidcState(env: CloudflareEnv, state: string): Promise<StoredOidcState | null> {
  const now = Date.now();
  let found: StoredOidcState | null = null;

  if (env.DB) {
    try {
      const row = await env.DB.prepare(
        `SELECT state, nonce, code_verifier, redirect_to, expires_at
         FROM oidc_auth_states WHERE state = ?`
      )
        .bind(state)
        .first<{
          state: string;
          nonce: string;
          code_verifier: string;
          redirect_to: string;
          expires_at: number;
        }>();
      if (row) {
        await env.DB.prepare('DELETE FROM oidc_auth_states WHERE state = ?').bind(state).run();
        found = {
          state: row.state,
          nonce: row.nonce,
          codeVerifier: row.code_verifier,
          redirectTo: row.redirect_to || '/',
          expiresAt: Number(row.expires_at),
        };
      }
    } catch {
      // Fallback to memory
    }
  }

  if (!found && memoryOidcStates.has(state)) {
    found = memoryOidcStates.get(state) || null;
  }
  memoryOidcStates.delete(state);

  if (!found || found.expiresAt <= now) return null;
  return found;
}

export async function buildBandAuthAuthorizeUrl(
  env: CloudflareEnv,
  origin: string,
  redirectTo = '/'
): Promise<string> {
  const cfg = await getBandAuthSettings(env, origin);
  if (!cfg.issuer || !cfg.clientId || !cfg.clientSecret) {
    throw new Error('Band Auth is not configured.');
  }
  const discovery = await discoverBandAuth(cfg.issuer);
  const state = generateRandomBase64Url(24);
  const nonce = generateRandomBase64Url(24);
  const codeVerifier = generateRandomBase64Url(32);
  const codeChallenge = await computeS256Challenge(codeVerifier);
  const redirectUri = `${cfg.canonicalOrigin || origin}/api/auth/oidc/callback`;

  await saveOidcState(env, {
    state,
    nonce,
    codeVerifier,
    redirectTo: redirectTo.startsWith('/') ? redirectTo : '/',
    expiresAt: Date.now() + OIDC_STATE_TTL_MS,
  });

  const authUrl = new URL(discovery.authorization_endpoint);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', cfg.clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', 'openid profile email');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('nonce', nonce);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  return authUrl.toString();
}

export async function exchangeCodeAndVerify(
  env: CloudflareEnv,
  origin: string,
  code: string,
  state: string
): Promise<{ user: User; redirectTo: string; idToken: string }> {
  const cfg = await getBandAuthSettings(env, origin);
  if (!cfg.issuer || !cfg.clientId || !cfg.clientSecret) {
    throw new Error('Band Auth is not configured.');
  }

  const stored = await consumeOidcState(env, state);
  if (!stored) {
    throw new Error('Invalid or expired OIDC state.');
  }

  const discovery = await discoverBandAuth(cfg.issuer);
  const redirectUri = `${cfg.canonicalOrigin || origin}/api/auth/oidc/callback`;
  const basicAuth = btoa(`${encodeURIComponent(cfg.clientId)}:${encodeURIComponent(cfg.clientSecret)}`);

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    code_verifier: stored.codeVerifier,
    client_id: cfg.clientId,
  });

  const tokenRes = await fetchJsonStrict<{
    access_token?: string;
    id_token?: string;
    error?: string;
    error_description?: string;
  }>(discovery.token_endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basicAuth}`,
    },
    body: body.toString(),
  });

  if (!tokenRes.id_token) {
    throw new Error(tokenRes.error_description || tokenRes.error || 'Missing id_token from token endpoint');
  }

  const { payload } = await verifyOidcJwt(tokenRes.id_token, discovery.jwks_uri);
  const expectedIssuer = cfg.issuer.replace(/\/+$/, '');
  const actualIssuer = String(payload.iss || '').replace(/\/+$/, '');
  if (actualIssuer !== expectedIssuer) {
    throw new Error(`Issuer mismatch: ${actualIssuer}`);
  }

  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(cfg.clientId)) {
    throw new Error('Audience mismatch in id_token');
  }

  if (payload.nonce !== stored.nonce) {
    throw new Error('Nonce mismatch in id_token');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 60) {
    throw new Error('Expired id_token');
  }
  if (typeof payload.iat === 'number' && payload.iat > nowSec + 60) {
    throw new Error('id_token issued in the future');
  }

  const sub = String(payload.sub || '').trim();
  if (!sub) throw new Error('Missing sub in id_token');

  // Enrich with /oauth2/userinfo when available
  let email = typeof payload.email === 'string' ? payload.email : '';
  let emailVerified =
    payload.email_verified === true || payload.email_verified === 1 || payload.email_verified === 'true';
  let name = typeof payload.name === 'string' ? payload.name : '';
  let avatar = typeof payload.picture === 'string' ? payload.picture : '';

  if ((!email || !name) && tokenRes.access_token && discovery.userinfo_endpoint) {
    try {
      const ui = await fetchJsonStrict<Record<string, unknown>>(discovery.userinfo_endpoint, {
        headers: { Authorization: `Bearer ${tokenRes.access_token}` },
      });
      if (!email && typeof ui.email === 'string') {
        email = ui.email;
        emailVerified =
          ui.email_verified === true || ui.email_verified === 1 || ui.email_verified === 'true';
      }
      if (!name && typeof ui.name === 'string') name = ui.name;
      if (!avatar && typeof ui.picture === 'string') avatar = ui.picture;
    } catch {
      // Optional userinfo enrichment
    }
  }

  const user = await upsertBandAuthUser(env, cfg, {
    sub,
    email: email || `${sub}@band.local`,
    emailVerified,
    name: name || email.split('@')[0] || 'Developer',
    avatar,
  });

  return { user, redirectTo: stored.redirectTo, idToken: tokenRes.id_token };
}

async function upsertBandAuthUser(
  env: CloudflareEnv,
  cfg: StoredBandAuthSettings,
  claims: { sub: string; email: string; emailVerified?: boolean; name: string; avatar?: string }
): Promise<User> {
  const adminSubs = new Set(
    cfg.adminSubs
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const adminEmails = new Set(
    String(env.ADMIN_EMAILS || '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );

  const userId = `band_${claims.sub}`;
  const cleanEmail = claims.email.trim().toLowerCase();
  const isVerifiedEmail = claims.emailVerified === true;
  // Require verified email before trusting ADMIN_EMAILS or merging existing email-matched profiles
  const shouldBeAdmin = adminSubs.has(claims.sub) || (isVerifiedEmail && adminEmails.has(cleanEmail));
  const role = shouldBeAdmin ? 'admin' : 'user';

  if (env.DB) {
    try {
      const existing = isVerifiedEmail
        ? await env.DB.prepare(
            'SELECT id, name, email, username, avatar, role, plan, geo_plan, geo_credits, geo_permanent_credits FROM users WHERE id = ? OR LOWER(email) = ? LIMIT 1'
          )
            .bind(userId, cleanEmail)
            .first<any>()
        : await env.DB.prepare(
            'SELECT id, name, email, username, avatar, role, plan, geo_plan, geo_credits, geo_permanent_credits FROM users WHERE id = ? LIMIT 1'
          )
            .bind(userId)
            .first<any>();

      if (existing) {
        const finalRole = shouldBeAdmin ? 'admin' : (existing.role || 'user');
        await env.DB.prepare(
          'UPDATE users SET name = ?, avatar = COALESCE(?, avatar), role = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
        )
          .bind(claims.name, claims.avatar || null, finalRole, existing.id)
          .run();
        return {
          id: existing.id,
          name: claims.name || existing.name,
          email: existing.email,
          username: existing.username || cleanEmail.split('@')[0],
          avatar: claims.avatar || existing.avatar || undefined,
          role: finalRole,
          plan: existing.plan || 'free',
        };
      }

      await env.DB.prepare(
        `INSERT INTO users (id, name, email, username, avatar, role, plan, geo_plan, geo_credits, geo_permanent_credits)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 30, 0)`
      )
        .bind(
          userId,
          claims.name,
          cleanEmail,
          cleanEmail.split('@')[0],
          claims.avatar || null,
          role,
          role === 'admin' ? 'pro' : 'free',
          role === 'admin' ? 'flagship' : 'free'
        )
        .run();
    } catch {
      // Proceed with claim-derived user if D1 write fails
    }
  }

  return {
    id: userId,
    name: claims.name,
    email: cleanEmail,
    username: cleanEmail.split('@')[0],
    avatar: claims.avatar || undefined,
    role,
    plan: role === 'admin' ? 'pro' : 'free',
  };
}

export async function verifyAndRecordLogoutToken(
  env: CloudflareEnv,
  origin: string,
  logoutToken: string
): Promise<{ sub: string; sid?: string }> {
  const cfg = await getBandAuthSettings(env, origin);
  if (!cfg.issuer || !cfg.clientId) {
    throw new Error('Band Auth is not configured.');
  }
  const discovery = await discoverBandAuth(cfg.issuer);
  const { header, payload } = await verifyOidcJwt(logoutToken, discovery.jwks_uri);

  if (header.typ !== 'logout+jwt') {
    throw new Error('Invalid logout_token typ');
  }
  if (payload.nonce !== undefined) {
    throw new Error('logout_token must not contain nonce');
  }
  const expectedIssuer = cfg.issuer.replace(/\/+$/, '');
  if (String(payload.iss || '').replace(/\/+$/, '') !== expectedIssuer) {
    throw new Error('Issuer mismatch in logout_token');
  }
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(cfg.clientId)) {
    throw new Error('Audience mismatch in logout_token');
  }
  const events = payload.events as Record<string, unknown> | undefined;
  if (!events || !events['http://schemas.openid.net/event/backchannel-logout']) {
    throw new Error('Missing backchannel-logout event');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.iat !== 'number' || typeof payload.exp !== 'number') {
    throw new Error('Missing iat/exp in logout_token');
  }
  if (payload.exp <= nowSec - 60 || payload.exp - payload.iat > 180) {
    throw new Error('Invalid logout_token lifetime');
  }

  const sub = String(payload.sub || '').trim();
  const jti = String(payload.jti || '').trim();
  if (!sub || !jti) throw new Error('Missing sub or jti in logout_token');

  const nowMs = Date.now();
  const jtiExpiresAt = nowMs + 5 * 60 * 1000;
  const revExpiresAt = nowSec + SESSION_REVOCATION_TTL_SEC;
  const revokedAt = nowSec;

  // Replay guard (5 min)
  let jtiRecordedInDb = false;
  if (env.DB) {
    try {
      const existing = await env.DB.prepare('SELECT jti FROM oidc_logout_jtis WHERE jti = ?')
        .bind(jti)
        .first<{ jti: string }>();
      if (existing) throw new Error('Replayed logout_token jti');
      await env.DB.prepare('INSERT INTO oidc_logout_jtis (jti, sub, expires_at) VALUES (?, ?, ?)')
        .bind(jti, sub, jtiExpiresAt)
        .run();
      await env.DB.prepare('DELETE FROM oidc_logout_jtis WHERE expires_at <= ?').bind(nowMs).run();
      jtiRecordedInDb = true;
    } catch (err: any) {
      if (String(err?.message || '').includes('Replayed')) throw err;
    }
  }
  if (!jtiRecordedInDb) {
    pruneExpiredMap(memoryLogoutJtis, (exp) => exp <= nowMs);
    const prevExp = memoryLogoutJtis.get(jti);
    if (prevExp && prevExp > nowMs) {
      throw new Error('Replayed logout_token jti');
    }
    setMapBounded(memoryLogoutJtis, jti, jtiExpiresAt, MAX_MEMORY_MAP_SIZE);
  }

  // Persist 7-day user session revocation (matches niux_session 7-day TTL)
  let revocationPersistedInDb = false;
  if (env.DB) {
    try {
      await env.DB.prepare(
        `INSERT INTO user_session_revocations (sub, revoked_at, expires_at)
         VALUES (?, ?, ?)
         ON CONFLICT(sub) DO UPDATE SET
           revoked_at = excluded.revoked_at,
           expires_at = excluded.expires_at`
      )
        .bind(sub, revokedAt, revExpiresAt)
        .run();
      await env.DB.prepare('DELETE FROM user_session_revocations WHERE expires_at <= ?')
        .bind(nowSec)
        .run();
      revocationPersistedInDb = true;
    } catch {
      // Fallback to memory revocation store when D1 table is unavailable
    }
  }
  if (!revocationPersistedInDb) {
    pruneExpiredMap(memorySessionRevocations, (v) => v.expiresAt <= nowSec);
    setMapBounded(
      memorySessionRevocations,
      sub,
      { revokedAt, expiresAt: revExpiresAt },
      MAX_MEMORY_MAP_SIZE
    );
  }

  // Update in-process 30s cache immediately
  setMapBounded(revokedSubCache, sub, { revokedAt, cachedAt: nowMs }, MAX_MEMORY_MAP_SIZE);

  return {
    sub,
    sid: typeof payload.sid === 'string' ? payload.sid : undefined,
  };
}

export async function isBandUserSessionRevoked(
  env: CloudflareEnv,
  userId: string,
  tokenIat?: number
): Promise<boolean> {
  if (!userId) return false;
  const cleanSub = userId.startsWith('band_') ? userId.slice('band_'.length) : userId;
  if (!cleanSub) return false;

  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);

  const cached = revokedSubCache.get(cleanSub);
  if (cached && nowMs - cached.cachedAt < REVOKED_SUB_CACHE_TTL_MS) {
    if (cached.revokedAt === null) return false;
    return !tokenIat || tokenIat <= cached.revokedAt;
  }

  if (env.DB) {
    try {
      const row = await env.DB.prepare(
        'SELECT revoked_at, expires_at FROM user_session_revocations WHERE sub = ?'
      )
        .bind(cleanSub)
        .first<{ revoked_at: number; expires_at: number }>();

      if (row && Number(row.expires_at) > nowSec) {
        const revokedAt = Number(row.revoked_at);
        setMapBounded(revokedSubCache, cleanSub, { revokedAt, cachedAt: nowMs }, MAX_MEMORY_MAP_SIZE);
        return !tokenIat || tokenIat <= revokedAt;
      }

      setMapBounded(revokedSubCache, cleanSub, { revokedAt: null, cachedAt: nowMs }, MAX_MEMORY_MAP_SIZE);
      return false;
    } catch {
      // Fallback to memory revocation store below
    }
  }

  pruneExpiredMap(memorySessionRevocations, (v) => v.expiresAt <= nowSec);
  const mem = memorySessionRevocations.get(cleanSub);
  if (mem && mem.expiresAt > nowSec) {
    setMapBounded(
      revokedSubCache,
      cleanSub,
      { revokedAt: mem.revokedAt, cachedAt: nowMs },
      MAX_MEMORY_MAP_SIZE
    );
    return !tokenIat || tokenIat <= mem.revokedAt;
  }

  setMapBounded(revokedSubCache, cleanSub, { revokedAt: null, cachedAt: nowMs }, MAX_MEMORY_MAP_SIZE);
  return false;
}

export async function runBandAuthSelfCheck(
  env: CloudflareEnv,
  origin: string
): Promise<BandAuthSelfCheckResult> {
  const cfg = await getBandAuthSettings(env, origin);
  const checkedAt = new Date().toISOString();
  if (!cfg.issuer) {
    return {
      ok: false,
      issuer: '',
      discoveryOk: false,
      jwksOk: false,
      algorithms: [],
      keyIds: [],
      error: '尚未配置 Band Auth Issuer 地址',
      checkedAt,
    };
  }

  try {
    const doc = await discoverBandAuth(cfg.issuer, true);
    const keys = await fetchJwks(doc.jwks_uri, true);
    const algorithms = Array.from(
      new Set(
        keys
          .map((k) => {
            if (k.alg) return k.alg;
            if (k.kty === 'OKP' && k.crv === 'Ed25519') return 'EdDSA';
            if (k.kty === 'RSA') return 'RS256';
            if (k.kty === 'EC' && k.crv === 'P-256') return 'ES256';
            return k.kty;
          })
          .filter(Boolean)
      )
    );
    const keyIds = keys.map((k) => k.kid).filter((id): id is string => Boolean(id));

    return {
      ok: keys.length > 0,
      issuer: cfg.issuer,
      discoveryOk: true,
      jwksOk: keys.length > 0,
      algorithms,
      keyIds,
      authorizationEndpoint: doc.authorization_endpoint,
      tokenEndpoint: doc.token_endpoint,
      endSessionEndpoint: doc.end_session_endpoint,
      error: keys.length === 0 ? 'JWKS 公钥列表为空' : undefined,
      checkedAt,
    };
  } catch (err: any) {
    return {
      ok: false,
      issuer: cfg.issuer,
      discoveryOk: false,
      jwksOk: false,
      algorithms: [],
      keyIds: [],
      error: err?.message || 'OIDC Discovery 探测失败',
      checkedAt,
    };
  }
}
