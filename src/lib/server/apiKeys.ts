import type { User, UserApiKeyRecord, UserPlan } from '../../types';

const API_KEY_PREFIX = 'niux_dns_';
const API_KEY_FORMAT_REGEX = /^niux_dns_[A-Za-z0-9_-]{32,64}$/;
const MAX_MEM_RATE_ENTRIES = 5000;

export interface GeneratedApiKey {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
}

export interface RateLimitOptions {
  bucketKey: string;
  limit: number;
  windowSeconds: number;
  dailyBucketKey?: string;
  dailyLimit?: number;
  globalDailyBudget?: number;
  globalBudgetBucketKey?: string;
  nowMs?: number;
  skipD1?: boolean;
}

export interface RateLimitResult {
  allowed: boolean;
  status: 200 | 429 | 503;
  remaining: number;
  limit: number;
  resetAt: number;
  retryAfterSeconds: number;
  reason?: 'rate_limit_exceeded' | 'daily_quota_exceeded' | 'global_budget_exceeded';
  error?: string;
  source: 'memory' | 'd1';
}

interface MemoryBucketEntry {
  windowStart: number;
  count: number;
}

function getMemoryBuckets(): Map<string, MemoryBucketEntry> {
  const g = globalThis as unknown as { __NIUX_RATE_LIMIT_BUCKETS__?: Map<string, MemoryBucketEntry> };
  if (!g.__NIUX_RATE_LIMIT_BUCKETS__) {
    g.__NIUX_RATE_LIMIT_BUCKETS__ = new Map<string, MemoryBucketEntry>();
  }
  return g.__NIUX_RATE_LIMIT_BUCKETS__;
}

export function resetRateLimitMemory(): void {
  getMemoryBuckets().clear();
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function hashApiKey(rawKey: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawKey.trim()));
  return bytesToHex(new Uint8Array(digest));
}

export function isValidApiKeyFormat(rawKey: string): boolean {
  return API_KEY_FORMAT_REGEX.test((rawKey || '').trim());
}

/**
 * Generates a high-entropy developer API key in format `niux_dns_<32_bytes_base64url>`
 * along with its display prefix and SHA-256 hash for D1 storage.
 */
export async function generateApiKey(): Promise<GeneratedApiKey> {
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const rawKey = `${API_KEY_PREFIX}${bytesToBase64Url(randomBytes)}`;
  const keyPrefix = rawKey.slice(0, 16);
  const keyHash = await hashApiKey(rawKey);
  return { rawKey, keyPrefix, keyHash };
}

function computeWindowStart(nowSec: number, windowSeconds: number): number {
  const safeWindow = Math.max(1, Math.floor(windowSeconds));
  return Math.floor(nowSec / safeWindow) * safeWindow;
}

function pruneMemoryBucketsIfNeeded(buckets: Map<string, MemoryBucketEntry>): void {
  if (buckets.size < MAX_MEM_RATE_ENTRIES) return;
  const excess = buckets.size - MAX_MEM_RATE_ENTRIES + 500;
  let removed = 0;
  for (const key of buckets.keys()) {
    buckets.delete(key);
    removed += 1;
    if (removed >= excess) break;
  }
}

function checkMemoryBucket(bucketKey: string, limit: number, windowStart: number): { allowed: boolean; count: number } {
  const buckets = getMemoryBuckets();
  const existing = buckets.get(bucketKey);
  if (existing && existing.windowStart === windowStart && existing.count >= limit) {
    return { allowed: false, count: existing.count };
  }
  return {
    allowed: true,
    count: existing && existing.windowStart === windowStart ? existing.count : 0,
  };
}

function incrementMemoryBucket(bucketKey: string, windowStart: number, floorCount = 0): number {
  const buckets = getMemoryBuckets();
  pruneMemoryBucketsIfNeeded(buckets);
  const existing = buckets.get(bucketKey);
  const nextCount = existing && existing.windowStart === windowStart
    ? Math.max(existing.count + 1, floorCount)
    : Math.max(1, floorCount);
  buckets.set(bucketKey, { windowStart, count: nextCount });
  return nextCount;
}

function setMemoryBucketFloor(bucketKey: string, windowStart: number, count: number): void {
  const buckets = getMemoryBuckets();
  pruneMemoryBucketsIfNeeded(buckets);
  const existing = buckets.get(bucketKey);
  if (!existing || existing.windowStart !== windowStart || count > existing.count) {
    buckets.set(bucketKey, { windowStart, count });
  }
}

async function incrementD1Bucket(
  db: D1Database,
  bucketKey: string,
  windowStart: number
): Promise<number | null> {
  try {
    const row = await db
      .prepare(
        `INSERT INTO api_rate_limits (bucket_key, window_start, hit_count)
         VALUES (?, ?, 1)
         ON CONFLICT(bucket_key) DO UPDATE SET
           hit_count = CASE
             WHEN api_rate_limits.window_start = excluded.window_start THEN api_rate_limits.hit_count + 1
             ELSE 1
           END,
           window_start = excluded.window_start
         RETURNING hit_count`
      )
      .bind(bucketKey, windowStart)
      .first<{ hit_count: number }>();

    if (row && typeof row.hit_count === 'number') {
      return row.hit_count;
    }

    const fallback = await db
      .prepare('SELECT hit_count, window_start FROM api_rate_limits WHERE bucket_key = ?')
      .bind(bucketKey)
      .first<{ hit_count: number; window_start: number }>();
    if (fallback && fallback.window_start === windowStart && typeof fallback.hit_count === 'number') {
      return fallback.hit_count;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Two-tier rate limiter protecting D1 free-tier write quotas:
 * - Tier 1: In-memory fixed-window counters immediately reject floods with 0 D1 writes.
 * - Tier 2: D1 `api_rate_limits` atomic counters enforce cross-isolate limits, daily user quotas,
 *           and the platform global daily write budget (returning HTTP 503 + Retry-After).
 */
export async function checkRateLimit(
  env: CloudflareEnv,
  options: RateLimitOptions
): Promise<RateLimitResult> {
  const nowSec = Math.floor((options.nowMs ?? Date.now()) / 1000);
  const windowSeconds = Math.max(1, Math.floor(options.windowSeconds));
  const primaryWindowStart = computeWindowStart(nowSec, windowSeconds);
  const primaryResetAt = primaryWindowStart + windowSeconds;
  const primaryRetryAfter = Math.max(1, primaryResetAt - nowSec);

  const daySeconds = 86400;
  const dayWindowStart = computeWindowStart(nowSec, daySeconds);
  const dayResetAt = dayWindowStart + daySeconds;
  const dayRetryAfter = Math.max(60, dayResetAt - nowSec);

  const globalLimit = typeof options.globalDailyBudget === 'number' ? options.globalDailyBudget : undefined;
  const globalKey = options.globalBudgetBucketKey || 'global:api_daily_writes';

  // Tier 1: Pre-check all configured limits in isolate memory (0 D1 writes on reject)
  if (globalLimit !== undefined) {
    if (globalLimit <= 0) {
      return {
        allowed: false,
        status: 503,
        remaining: 0,
        limit: 0,
        resetAt: dayResetAt,
        retryAfterSeconds: dayRetryAfter,
        reason: 'global_budget_exceeded',
        error: 'Platform daily API write budget exhausted. Please retry tomorrow.',
        source: 'memory',
      };
    }
    const memGlobal = checkMemoryBucket(globalKey, globalLimit, dayWindowStart);
    if (!memGlobal.allowed) {
      return {
        allowed: false,
        status: 503,
        remaining: 0,
        limit: globalLimit,
        resetAt: dayResetAt,
        retryAfterSeconds: dayRetryAfter,
        reason: 'global_budget_exceeded',
        error: 'Platform daily API write budget exhausted. Please retry tomorrow.',
        source: 'memory',
      };
    }
  }

  if (options.dailyBucketKey && options.dailyLimit !== undefined) {
    if (options.dailyLimit <= 0) {
      return {
        allowed: false,
        status: 429,
        remaining: 0,
        limit: 0,
        resetAt: dayResetAt,
        retryAfterSeconds: dayRetryAfter,
        reason: 'daily_quota_exceeded',
        error: 'Daily API write quota exceeded for your plan.',
        source: 'memory',
      };
    }
    const memDaily = checkMemoryBucket(options.dailyBucketKey, options.dailyLimit, dayWindowStart);
    if (!memDaily.allowed) {
      return {
        allowed: false,
        status: 429,
        remaining: 0,
        limit: options.dailyLimit,
        resetAt: dayResetAt,
        retryAfterSeconds: dayRetryAfter,
        reason: 'daily_quota_exceeded',
        error: 'Daily API write quota exceeded for your plan.',
        source: 'memory',
      };
    }
  }

  if (options.limit <= 0) {
    return {
      allowed: false,
      status: 429,
      remaining: 0,
      limit: 0,
      resetAt: primaryResetAt,
      retryAfterSeconds: primaryRetryAfter,
      reason: 'rate_limit_exceeded',
      error: 'Rate limit exceeded. Please slow down.',
      source: 'memory',
    };
  }

  const memPrimary = checkMemoryBucket(options.bucketKey, options.limit, primaryWindowStart);
  if (!memPrimary.allowed) {
    return {
      allowed: false,
      status: 429,
      remaining: 0,
      limit: options.limit,
      resetAt: primaryResetAt,
      retryAfterSeconds: primaryRetryAfter,
      reason: 'rate_limit_exceeded',
      error: 'Rate limit exceeded. Please slow down.',
      source: 'memory',
    };
  }

  // Tier 1 pass: update memory counters before Tier 2 D1 check
  const nextMemPrimary = incrementMemoryBucket(options.bucketKey, primaryWindowStart);
  if (options.dailyBucketKey && options.dailyLimit !== undefined) {
    incrementMemoryBucket(options.dailyBucketKey, dayWindowStart);
  }
  if (globalLimit !== undefined) {
    incrementMemoryBucket(globalKey, dayWindowStart);
  }

  if (!env.DB || options.skipD1) {
    return {
      allowed: true,
      status: 200,
      remaining: Math.max(0, options.limit - nextMemPrimary),
      limit: options.limit,
      resetAt: primaryResetAt,
      retryAfterSeconds: 0,
      source: 'memory',
    };
  }

  // Tier 2: Cross-isolate D1 verification
  if (globalLimit !== undefined) {
    const dbGlobal = await incrementD1Bucket(env.DB, globalKey, dayWindowStart);
    if (dbGlobal !== null) {
      setMemoryBucketFloor(globalKey, dayWindowStart, dbGlobal);
      if (dbGlobal > globalLimit) {
        return {
          allowed: false,
          status: 503,
          remaining: 0,
          limit: globalLimit,
          resetAt: dayResetAt,
          retryAfterSeconds: dayRetryAfter,
          reason: 'global_budget_exceeded',
          error: 'Platform daily API write budget exhausted. Please retry tomorrow.',
          source: 'd1',
        };
      }
    }
  }

  if (options.dailyBucketKey && options.dailyLimit !== undefined) {
    const dbDaily = await incrementD1Bucket(env.DB, options.dailyBucketKey, dayWindowStart);
    if (dbDaily !== null) {
      setMemoryBucketFloor(options.dailyBucketKey, dayWindowStart, dbDaily);
      if (dbDaily > options.dailyLimit) {
        return {
          allowed: false,
          status: 429,
          remaining: 0,
          limit: options.dailyLimit,
          resetAt: dayResetAt,
          retryAfterSeconds: dayRetryAfter,
          reason: 'daily_quota_exceeded',
          error: 'Daily API write quota exceeded for your plan.',
          source: 'd1',
        };
      }
    }
  }

  const dbPrimary = await incrementD1Bucket(env.DB, options.bucketKey, primaryWindowStart);
  if (dbPrimary !== null) {
    setMemoryBucketFloor(options.bucketKey, primaryWindowStart, dbPrimary);
    if (dbPrimary > options.limit) {
      return {
        allowed: false,
        status: 429,
        remaining: 0,
        limit: options.limit,
        resetAt: primaryResetAt,
        retryAfterSeconds: primaryRetryAfter,
        reason: 'rate_limit_exceeded',
        error: 'Rate limit exceeded. Please slow down.',
        source: 'd1',
      };
    }
    return {
      allowed: true,
      status: 200,
      remaining: Math.max(0, options.limit - dbPrimary),
      limit: options.limit,
      resetAt: primaryResetAt,
      retryAfterSeconds: 0,
      source: 'd1',
    };
  }

  return {
    allowed: true,
    status: 200,
    remaining: Math.max(0, options.limit - nextMemPrimary),
    limit: options.limit,
    resetAt: primaryResetAt,
    retryAfterSeconds: 0,
    source: 'memory',
  };
}

function parseScopes(raw: string | null | undefined): string[] {
  if (!raw) return ['dns:read', 'dns:write'];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : ['dns:read', 'dns:write'];
  } catch {
    return ['dns:read', 'dns:write'];
  }
}

/**
 * Authenticates a developer Bearer token (`niux_dns_...`) against D1 `user_api_keys` & `users`.
 */
export async function resolveUserByApiKey(
  env: CloudflareEnv,
  rawKey: string
): Promise<{ user: User; keyRecord: UserApiKeyRecord } | null> {
  const cleanKey = (rawKey || '').trim();
  if (!isValidApiKeyFormat(cleanKey) || !env.DB) {
    return null;
  }

  const keyHash = await hashApiKey(cleanKey);
  const keyRow = await env.DB.prepare(
    `SELECT id, user_id, name, key_prefix, scopes_json, last_used_at, expires_at, revoked_at, created_at
     FROM user_api_keys
     WHERE key_hash = ? AND revoked_at IS NULL`
  )
    .bind(keyHash)
    .first<{
      id: string;
      user_id: string;
      name: string;
      key_prefix: string;
      scopes_json: string;
      last_used_at: string | null;
      expires_at: string | null;
      revoked_at: string | null;
      created_at: string;
    }>();

  if (!keyRow) return null;
  if (keyRow.expires_at) {
    const expMs = Date.parse(keyRow.expires_at);
    if (Number.isFinite(expMs) && expMs <= Date.now()) {
      return null;
    }
  }

  const userRow = await env.DB.prepare(
    `SELECT id, name, email, username, avatar, role, plan, geo_plan, geo_credits, geo_permanent_credits, geo_last_free_claim, wallet_address, last_active_at
     FROM users WHERE id = ?`
  )
    .bind(keyRow.user_id)
    .first<Record<string, any>>();

  if (!userRow) return null;

  // Touch last_used_at best-effort without failing authentication
  env.DB.prepare('UPDATE user_api_keys SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?')
    .bind(keyRow.id)
    .run()
    .catch(() => {});

  const user: User = {
    id: String(userRow.id),
    name: String(userRow.name || ''),
    email: String(userRow.email || ''),
    username: userRow.username || undefined,
    avatar: userRow.avatar || undefined,
    role: userRow.role === 'admin' ? 'admin' : 'user',
    plan: (userRow.plan === 'pro' || userRow.plan === 'enterprise' ? userRow.plan : 'free') as UserPlan,
    geoTier: userRow.geo_plan || 'free',
    geoCredits: Number(userRow.geo_credits ?? 0),
    geoPermanentCredits: Number(userRow.geo_permanent_credits ?? 0),
    geoLastFreeClaim: userRow.geo_last_free_claim || undefined,
    walletAddress: userRow.wallet_address || undefined,
    lastActiveAt: userRow.last_active_at || undefined,
  };

  const keyRecord: UserApiKeyRecord = {
    id: keyRow.id,
    userId: keyRow.user_id,
    name: keyRow.name,
    keyPrefix: keyRow.key_prefix,
    scopes: parseScopes(keyRow.scopes_json),
    lastUsedAt: keyRow.last_used_at,
    expiresAt: keyRow.expires_at,
    revokedAt: keyRow.revoked_at,
    createdAt: keyRow.created_at,
  };

  return { user, keyRecord };
}
