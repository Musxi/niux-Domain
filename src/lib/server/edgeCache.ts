export const EDGE_CACHE_FRESH_MS = 60_000;
export const EDGE_CACHE_STALE_MS = 10 * 60_000;

const DENIED_PATH_PREFIXES = [
  '/admin',
  '/dashboard',
  '/login',
  '/en/login',
  '/register',
  '/settings',
  '/api',
  '/edge-assets',
  '/_astro',
];

const ALLOWED_PATH_PREFIXES = [
  '/',
  '/en',
  '/marketplace',
  '/en/marketplace',
  '/pricing',
  '/en/pricing',
  '/community',
  '/en/community',
  '/geo-studio',
  '/en/geo-studio',
  '/guides',
  '/en/guides',
  '/help',
  '/en/help',
  '/suffix',
  '/en/suffix',
  '/domain',
  '/en/domain',
  '/report',
  '/en/report',
];

const MAX_IN_FLIGHT_REVALIDATIONS = 500;
const REVALIDATION_LOCK_TTL_MS = 30_000;
const inFlightRevalidations = new Map<string, number>();

export function tryAcquireRevalidationLock(cacheKeyUrl: string, nowMs = Date.now()): boolean {
  for (const [key, acquiredAt] of inFlightRevalidations) {
    if (nowMs - acquiredAt >= REVALIDATION_LOCK_TTL_MS) {
      inFlightRevalidations.delete(key);
    }
  }
  if (inFlightRevalidations.has(cacheKeyUrl)) {
    return false;
  }
  if (inFlightRevalidations.size >= MAX_IN_FLIGHT_REVALIDATIONS) {
    const oldest = inFlightRevalidations.keys().next().value;
    if (oldest !== undefined) inFlightRevalidations.delete(oldest);
  }
  inFlightRevalidations.set(cacheKeyUrl, nowMs);
  return true;
}

export function releaseRevalidationLock(cacheKeyUrl: string): void {
  inFlightRevalidations.delete(cacheKeyUrl);
}

const TRACKING_QUERY_PARAMS = new Set(['fbclid', 'gclid', 'msclkid', 'ref']);
const SENSITIVE_COOKIE_NAME_RE = /session|auth|token/i;

function parseAcceptQValue(params: string[]): number {
  for (const rawParam of params) {
    const eqIndex = rawParam.indexOf('=');
    if (eqIndex < 0) continue;
    const key = rawParam.slice(0, eqIndex).trim().toLowerCase();
    if (key !== 'q') continue;
    const rawVal = rawParam.slice(eqIndex + 1).trim();
    if (!rawVal) return 0;
    const num = Number(rawVal);
    if (!Number.isFinite(num) || num < 0 || num > 1) return 0;
    return num;
  }
  return 1;
}

// Returns true strictly when the client explicitly declares `text/markdown`
// in the `Accept` header with a positive quality weight >= `text/html`.
// Wildcards like `*/*` or `text/*` never match.
export function prefersMarkdownAccept(request: Request): boolean {
  const accept = request.headers.get('accept');
  if (!accept) return false;

  let markdownQ = -1;
  let htmlQ = -1;

  for (const rawEntry of accept.split(',')) {
    const trimmed = rawEntry.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(';');
    const mediaType = (parts[0] || '').trim().toLowerCase();
    if (mediaType !== 'text/markdown' && mediaType !== 'text/html') continue;
    const q = parseAcceptQValue(parts.slice(1));
    if (mediaType === 'text/markdown') {
      markdownQ = Math.max(markdownQ, q);
    } else {
      htmlQ = Math.max(htmlQ, q);
    }
  }

  if (markdownQ <= 0) return false;
  if (htmlQ < 0) return true;
  return markdownQ >= htmlQ;
}

function normalizePathname(pathname: string): string {
  if (!pathname || pathname === '/') return '/';
  return pathname.replace(/\/+$/, '') || '/';
}

function matchesPrefix(pathname: string, prefix: string): boolean {
  if (prefix === '/') return pathname === '/';
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isPublicCacheablePath(pathname: string): boolean {
  const normalized = normalizePathname(pathname);

  for (const prefix of DENIED_PATH_PREFIXES) {
    if (matchesPrefix(normalized, prefix)) {
      return false;
    }
  }

  for (const prefix of ALLOWED_PATH_PREFIXES) {
    if (matchesPrefix(normalized, prefix)) {
      return true;
    }
  }

  return false;
}

function hasSensitiveCookie(cookieHeader: string | null): boolean {
  if (!cookieHeader) return false;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    const name = (eqIndex >= 0 ? part.slice(0, eqIndex) : part).trim();
    if (name && SENSITIVE_COOKIE_NAME_RE.test(name)) {
      return true;
    }
  }
  return false;
}

export function isEdgeCacheableRequest(request: Request, url: URL): boolean {
  if (request.method !== 'GET') return false;
  if (prefersMarkdownAccept(request)) return false;
  if (!isPublicCacheablePath(url.pathname)) return false;

  if (
    request.headers.has('authorization') ||
    request.headers.has('x-niux-preview-session') ||
    request.headers.has('x-niux-edge-revalidate')
  ) {
    return false;
  }

  if (
    url.searchParams.has('_niux_s') ||
    url.searchParams.has('oauth_query') ||
    url.searchParams.has('error')
  ) {
    return false;
  }

  if (hasSensitiveCookie(request.headers.get('cookie'))) {
    return false;
  }

  return true;
}

function isTrackingParam(key: string): boolean {
  const lower = key.toLowerCase();
  return lower.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lower);
}

export function buildEdgeCacheKey(_request: Request, url: URL): Request {
  const entries: Array<[string, string]> = [];
  url.searchParams.forEach((value, key) => {
    if (!isTrackingParam(key)) {
      entries.push([key, value]);
    }
  });

  entries.sort((a, b) => {
    if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
    if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1;
    return 0;
  });

  const normalizedParams = new URLSearchParams();
  for (const [key, value] of entries) {
    normalizedParams.append(key, value);
  }

  const query = normalizedParams.toString();
  const normalizedUrl = `${url.origin}${url.pathname}${query ? `?${query}` : ''}`;
  return new Request(normalizedUrl, { method: 'GET' });
}

export function getDefaultEdgeCache(): Cache | null {
  try {
    return ((globalThis as any).caches?.default as Cache | undefined) ?? null;
  } catch {
    return null;
  }
}

export async function readEdgeCache(
  request: Request,
  url: URL,
  nowMs = Date.now()
): Promise<{ state: 'HIT' | 'STALE'; response: Response } | null> {
  const cache = getDefaultEdgeCache();
  if (!cache) return null;

  let matched: Response | undefined;
  try {
    matched = await cache.match(buildEdgeCacheKey(request, url));
  } catch {
    return null;
  }
  // Older entries may include a hosted schema that has since changed or been disabled.
  if (!matched || matched.headers.has('x-niux-edge-asset')) return null;

  const cachedAtRaw = matched.headers.get('x-niux-cached-at');
  if (!cachedAtRaw) return null;

  const cachedAt = Number(cachedAtRaw);
  const ageMs = nowMs - cachedAt;
  if (!Number.isFinite(cachedAt) || ageMs < 0 || ageMs >= EDGE_CACHE_STALE_MS) {
    return null;
  }

  const state: 'HIT' | 'STALE' = ageMs < EDGE_CACHE_FRESH_MS ? 'HIT' : 'STALE';
  const headers = new Headers(matched.headers);
  headers.delete('x-niux-cached-at');
  headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
  headers.set('Vary', 'Cookie, Origin, Accept');
  headers.set('X-NIUX-Edge-Cache', state);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');

  return {
    state,
    response: new Response(matched.body, {
      status: matched.status,
      statusText: matched.statusText,
      headers,
    }),
  };
}

export async function writeEdgeCache(
  request: Request,
  url: URL,
  response: Response,
  nowMs = Date.now()
): Promise<void> {
  if (response.status !== 200) return;
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) return;
  if (response.headers.has('set-cookie') || response.headers.has('x-niux-edge-asset')) return;

  const cache = getDefaultEdgeCache();
  if (!cache) return;

  const headers = new Headers(response.headers);
  headers.delete('set-cookie');
  headers.set('Cache-Control', 'public, max-age=600');
  headers.set('X-NIUX-Cached-At', String(nowMs));
  headers.set('Vary', 'Cookie, Origin, Accept');

  const toStore = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });

  try {
    await cache.put(buildEdgeCacheKey(request, url), toStore);
  } catch {
    // ignore Cache API write errors
  }
}
