export function sanitizeReturnTo(raw: string | null | undefined, fallback = '/'): string {
  const value = (raw || '').trim();
  if (!value) return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
  return value;
}

export function toIsoTimestamp(seconds: number): string {
  return new Date(seconds * 1000).toISOString();
}

export function buildSdkSessionRecord(
  user: { id: string },
  claims?: { iat?: number; exp?: number } | null
): {
  id: string;
  userId: string;
  expiresAt: string;
  createdAt: string;
  absoluteExpiresAt: string;
} {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const iat = claims?.iat || nowSeconds;
  const exp = claims?.exp || nowSeconds + 60 * 60 * 24 * 7;
  return {
    id: `niux_${user.id}`,
    userId: user.id,
    createdAt: toIsoTimestamp(iat),
    expiresAt: toIsoTimestamp(exp),
    absoluteExpiresAt: toIsoTimestamp(exp),
  };
}

export function wantsJsonResponse(request: Request, url: URL): boolean {
  const format = url.searchParams.get('format')?.toLowerCase();
  if (format) return format === 'json';
  const accept = request.headers.get('Accept') || '';
  return accept.includes('application/json') && !accept.includes('text/html');
}

export interface SdkInitialSessionSnapshot {
  session: {
    id: string;
    userId: string;
    expiresAt: string;
    createdAt: string;
  };
  user: {
    id: string;
    email?: string;
    name?: string;
    username?: string;
    image?: string;
  };
}

/** 构建注入 @band-auth/web 首屏的会话快照，仅包含安全字段，不携带 token / verifier。 */
export function buildSdkInitialSession(
  user: { id: string; email?: string; name?: string; username?: string; avatar?: string },
  claims?: { iat?: number; exp?: number } | null
): SdkInitialSessionSnapshot | null {
  if (!user?.id) return null;
  const session = buildSdkSessionRecord(user, claims);
  const email = typeof user.email === 'string' && user.email.trim() ? user.email.trim() : undefined;
  const name = typeof user.name === 'string' && user.name.trim() ? user.name.trim() : undefined;
  const username = typeof user.username === 'string' && user.username.trim() ? user.username.trim() : undefined;
  const image = typeof user.avatar === 'string' && user.avatar.trim() ? user.avatar.trim() : undefined;
  return {
    session: {
      id: session.id,
      userId: session.userId,
      expiresAt: session.expiresAt,
      createdAt: session.createdAt,
    },
    user: {
      id: user.id,
      ...(email ? { email } : {}),
      ...(name ? { name } : {}),
      ...(username ? { username } : {}),
      ...(image ? { image } : {}),
    },
  };
}
