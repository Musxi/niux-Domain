import type { AuthCapabilities, Role, User, UserPlan } from '../../types';

const BETTER_AUTH_COOKIE_NAMES = [
  '__Secure-better-auth.session_token',
  'better-auth.session_token',
] as const;

export function parseAdminEmailAllowlist(raw: string | undefined): Set<string> {
  return new Set(
    String(raw || '')
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item.includes('@'))
  );
}

/**
 * Inspects Cloudflare Dashboard runtime bindings and environment secrets
 * to report Better Auth readiness and enabled login methods cleanly.
 * Never returns secret values to callers.
 */
export function getBetterAuthCapabilities(env: CloudflareEnv): AuthCapabilities {
  const d1Bound = Boolean(env.DB);
  const hasSecret = Boolean(env.BETTER_AUTH_SECRET && env.BETTER_AUTH_SECRET.trim().length >= 16);
  const socialProviders: Array<'github' | 'google'> = [];

  if (env.GITHUB_CLIENT_ID?.trim() && env.GITHUB_CLIENT_SECRET?.trim()) {
    socialProviders.push('github');
  }
  if (env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim()) {
    socialProviders.push('google');
  }

  const ready = d1Bound && hasSecret;
  return {
    provider: ready ? 'better-auth' : 'preview',
    ready,
    d1Bound,
    emailPasswordEnabled: true,
    socialProviders,
    adminRbacEnabled: true,
    basePath: '/api/auth',
  };
}

function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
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

/**
 * Extracts a Better Auth session token from standard Better Auth cookies
 * (`__Secure-better-auth.session_token` or `better-auth.session_token`).
 * Better Auth signed cookies use `<token>.<hmac>` — we normalize safely.
 */
export function extractBetterAuthSessionToken(request: Request): string | null {
  const cookies = parseCookieHeader(request.headers.get('Cookie'));
  for (const name of BETTER_AUTH_COOKIE_NAMES) {
    const raw = cookies[name];
    if (raw && raw.trim()) {
      const decoded = (() => {
        try {
          return decodeURIComponent(raw.trim());
        } catch {
          return raw.trim();
        }
      })();
      const tokenPart = decoded.includes('.') ? decoded.split('.')[0] : decoded;
      if (tokenPart && tokenPart.length >= 16 && tokenPart.length <= 256) {
        return tokenPart;
      }
    }
  }
  return null;
}

function isTimestampExpired(raw: unknown, nowMs = Date.now()): boolean {
  if (raw === null || raw === undefined || raw === '') return true;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Support both Unix seconds (< 1e12) and Unix milliseconds
    const ms = raw < 1e12 ? raw * 1000 : raw;
    return ms <= nowMs;
  }
  const num = Number(raw);
  if (Number.isFinite(num) && String(raw).trim() !== '') {
    const ms = num < 1e12 ? num * 1000 : num;
    return ms <= nowMs;
  }
  const parsed = Date.parse(String(raw));
  return Number.isNaN(parsed) || parsed <= nowMs;
}

function isUserCurrentlyBanned(
  banned: unknown,
  banExpires: unknown,
  nowMs = Date.now()
): boolean {
  const isBanned = banned === true || banned === 1 || banned === '1' || banned === 'true';
  if (!isBanned) return false;
  if (banExpires === null || banExpires === undefined || banExpires === '') return true;
  return !isTimestampExpired(banExpires, nowMs);
}

interface BetterAuthJoinRow {
  session_expires_at: number | string;
  user_id: string;
  name: string;
  email: string;
  image?: string | null;
  role?: string | null;
  banned?: number | boolean | null;
  ban_expires?: number | string | null;
}

/**
 * Resolves an authenticated user from Better Auth's D1 `session` + `user` tables,
 * enforces server-side expiration and ban checks, merges RBAC admin roles
 * (D1 `user.role`, business `users.role`, or server `ADMIN_EMAILS`), and ensures
 * a synced business profile exists in `users` for domain/GEO quotas & credits.
 */
export async function resolveBetterAuthUser(
  request: Request,
  env: CloudflareEnv
): Promise<User | null> {
  if (!env.DB) return null;

  const sessionToken = extractBetterAuthSessionToken(request);
  if (!sessionToken) return null;

  try {
    const row = await env.DB.prepare(
      `SELECT
        s.expires_at AS session_expires_at,
        u.id AS user_id,
        u.name AS name,
        u.email AS email,
        u.image AS image,
        u.role AS role,
        u.banned AS banned,
        u.ban_expires AS ban_expires
      FROM session s
      INNER JOIN user u ON u.id = s.user_id
      WHERE s.token = ?
      LIMIT 1`
    )
      .bind(sessionToken)
      .first<BetterAuthJoinRow>();

    if (!row || !row.user_id || !row.email) return null;
    if (isTimestampExpired(row.session_expires_at)) return null;
    if (isUserCurrentlyBanned(row.banned, row.ban_expires)) return null;

    const cleanEmail = row.email.trim().toLowerCase();
    const adminEmails = parseAdminEmailAllowlist(env.ADMIN_EMAILS);
    let role: Role =
      row.role === 'admin' || adminEmails.has(cleanEmail) ? 'admin' : 'user';
    let plan: UserPlan = role === 'admin' ? 'pro' : 'free';
    let username = cleanEmail.split('@')[0]?.slice(0, 32) || 'user';

    // Sync/merge with NIUX business profile table (`users`) using parameterized queries
    try {
      const bizUser = await env.DB.prepare(
        'SELECT id, role, plan, username FROM users WHERE id = ? OR LOWER(email) = ? LIMIT 1'
      )
        .bind(row.user_id, cleanEmail)
        .first<{ id: string; role?: string; plan?: string; username?: string }>();

      if (bizUser) {
        if (bizUser.role === 'admin') role = 'admin';
        if (bizUser.plan === 'pro') plan = 'pro';
        if (bizUser.username) username = bizUser.username;
      } else {
        await env.DB.prepare(
          `INSERT OR IGNORE INTO users (id, name, email, username, avatar, role, plan, geo_plan, geo_credits, geo_permanent_credits)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
        )
          .bind(
            row.user_id,
            row.name || username,
            cleanEmail,
            username,
            row.image || '',
            role,
            plan,
            plan === 'pro' ? 'pro' : 'free',
            role === 'admin' ? 1000 : 30
          )
          .run();
      }
    } catch {
      // Business profile table sync failure should not break core identity resolution
    }

    return {
      id: row.user_id,
      name: row.name || username,
      email: cleanEmail,
      username,
      avatar: row.image || '',
      role,
      plan,
    };
  } catch (err) {
    // Gracefully fall through if Better Auth tables are not migrated yet
    console.warn('Better Auth D1 session lookup skipped:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

export function clearBetterAuthCookieHeaders(isHttps: boolean): string[] {
  const securityAttrs = isHttps ? 'Secure; SameSite=None; Partitioned' : 'SameSite=Lax';
  return BETTER_AUTH_COOKIE_NAMES.map(
    (name) => `${name}=; Path=/; HttpOnly; Max-Age=0; ${securityAttrs}`
  );
}
