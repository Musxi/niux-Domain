import { defineMiddleware } from 'astro:middleware';
import { detectLangFromPath } from './lib/i18n';
import { isRedirectSelfLoop } from './lib/server/cloudflare';
import {
  createSessionCookieHeader,
  isHttpsRequest,
  isPreviewAuthAllowed,
  resolveAllowedOrigin,
  resolveAuthenticatedUser,
  ServerValidators,
} from './lib/server/security';
import {
  buildEdgeCacheKey,
  isEdgeCacheableRequest,
  readEdgeCache,
  releaseRevalidationLock,
  tryAcquireRevalidationLock,
  writeEdgeCache,
} from './lib/server/edgeCache';
import { ServerStore } from './lib/server/store';

const LAST_ACTIVE_DEDUPE_MS = 24 * 60 * 60 * 1000;
const MAX_LAST_ACTIVE_CACHE_SIZE = 2000;
const lastActiveRecordedAt = new Map<string, number>();

function shouldTouchLastActive(userId: string, nowMs = Date.now()): boolean {
  const prev = lastActiveRecordedAt.get(userId);
  if (prev && nowMs - prev < LAST_ACTIVE_DEDUPE_MS) {
    return false;
  }
  if (!lastActiveRecordedAt.has(userId) && lastActiveRecordedAt.size >= MAX_LAST_ACTIVE_CACHE_SIZE) {
    const oldest = lastActiveRecordedAt.keys().next().value;
    if (oldest !== undefined) lastActiveRecordedAt.delete(oldest);
  }
  lastActiveRecordedAt.set(userId, nowMs);
  return true;
}

async function touchUserLastActive(env: CloudflareEnv, userId: string): Promise<void> {
  if (!env.DB || !userId) return;
  try {
    await env.DB.prepare('UPDATE users SET last_active_at = CURRENT_TIMESTAMP WHERE id = ?')
      .bind(userId)
      .run();
  } catch {
    // Gracefully ignore when last_active_at column is not yet migrated or mock DB is used
  }
}

function resolvePublicOrigin(request: Request, url: URL, env: CloudflareEnv): string {
  if (env.SITE_URL?.trim()) {
    return env.SITE_URL.trim().replace(/\/+$/, '');
  }
  const forwardedHost = (
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    ''
  )
    .split(',')[0]
    ?.trim();
  if (forwardedHost) {
    const proto = isHttpsRequest(request) ? 'https' : 'http';
    return `${proto}://${forwardedHost}`;
  }
  return url.origin;
}

function shouldSkipEdgeRedirect(url: URL, env: CloudflareEnv): boolean {
  const pathname = url.pathname;
  if (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/_astro/') ||
    pathname.startsWith('/images/') ||
    pathname.startsWith('/favicon') ||
    pathname === '/robots.txt' ||
    pathname === '/sitemap.xml' ||
    pathname === '/llms.txt' ||
    pathname === '/llms-full.txt'
  ) {
    return true;
  }

  const host = url.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.pages.dev') ||
    host.endsWith('.run.app')
  ) {
    return true;
  }

  const primaryHosts = (env.PRIMARY_APP_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);

  return primaryHosts.includes(host);
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { request, locals } = context;
  const env: CloudflareEnv = locals.runtime?.env || ({} as CloudflareEnv);
  locals.env = env;

  const url = new URL(request.url);
  locals.lang = detectLangFromPath(url.pathname);
  locals.origin = resolvePublicOrigin(request, url, env);

  const allowedOrigin = resolveAllowedOrigin(request, env);

  // 1. CORS Preflight
  if (request.method === 'OPTIONS') {
    const headers: Record<string, string> = {
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, X-NIUX-Preview-Session',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    if (allowedOrigin) headers['Access-Control-Allow-Origin'] = allowedOrigin;
    return new Response(null, { status: 204, headers });
  }

  // 1b. Native Edge-Hosted GEO/SEO Assets for NIUX Subdomains (/llms.txt, /llms-full.txt, /robots.txt, /sitemap.xml, /{key}.txt)
  if (request.method === 'GET' || request.method === 'HEAD') {
    const host = url.hostname.toLowerCase();
    const isKnownAssetPath =
      url.pathname === '/llms.txt' ||
      url.pathname === '/llms-full.txt' ||
      url.pathname === '/robots.txt' ||
      url.pathname === '/sitemap.xml' ||
      /^\/[a-f0-9]{16,64}\.txt$/i.test(url.pathname);
    if (
      isKnownAssetPath &&
      host !== 'localhost' &&
      host !== '127.0.0.1' &&
      !host.endsWith('.pages.dev') &&
      !host.endsWith('.run.app')
    ) {
      try {
        const hosted = await ServerStore.getHostedGeoAssetByDomain(env, host);
        if (hosted && hosted.isActive) {
          let body: string | null = null;
          let ctype = 'text/plain; charset=utf-8';
          if (url.pathname === '/llms.txt') body = hosted.llmsTxt;
          else if (url.pathname === '/llms-full.txt') body = hosted.llmsFullTxt;
          else if (url.pathname === '/robots.txt') body = hosted.robotsTxt;
          else if (url.pathname === '/sitemap.xml') {
            body = hosted.sitemapXml;
            ctype = 'application/xml; charset=utf-8';
          } else if (url.pathname === `/${hosted.indexNowKey}.txt`) {
            body = hosted.indexNowKey;
          }
          if (body !== null) {
            return new Response(request.method === 'HEAD' ? null : body, {
              status: 200,
              headers: {
                'Content-Type': ctype,
                'Cache-Control': 'public, max-age=300',
                'X-NIUX-Edge-Asset': `v${hosted.version}`,
                'X-Content-Type-Options': 'nosniff',
              },
            });
          }
        }
      } catch (err) {
        console.warn('Edge GEO asset lookup failed:', err);
      }
    }
  }

  // 2. Real Cloudflare Edge KV 302 Subdomain Redirect Dispatch
  if ((request.method === 'GET' || request.method === 'HEAD') && env.REDIRECTS_KV) {
    try {
      if (!shouldSkipEdgeRedirect(url, env)) {
        const host = url.hostname.toLowerCase();
        const rawEntry = await env.REDIRECTS_KV.get(`redirect:${host}`, 'text');
        if (rawEntry) {
          let targetUrl = '';
          try {
            const parsed = JSON.parse(rawEntry);
            targetUrl = typeof parsed?.target === 'string' ? parsed.target.trim() : '';
          } catch {
            targetUrl = String(rawEntry).trim();
          }

          if (targetUrl && ServerValidators.isSafeHttpUrl(targetUrl) && !isRedirectSelfLoop(host, targetUrl)) {
            return new Response(null, {
              status: 302,
              headers: {
                Location: targetUrl,
                'Cache-Control': 'public, max-age=60',
                'X-Content-Type-Options': 'nosniff',
                'Referrer-Policy': 'strict-origin-when-cross-origin',
              },
            });
          }
        }
      }
    } catch (err) {
      console.warn('Edge KV redirect lookup failed:', err);
    }
  }

  const scheduleBgTask = (promise: Promise<unknown>) => {
    if (locals.runtime?.ctx?.waitUntil) {
      locals.runtime.ctx.waitUntil(promise);
    } else {
      void promise;
    }
  };

  // 2b. Anonymous public HTML Edge Cache (HIT / STALE SWR)
  const isV1ApiRoute = url.pathname.startsWith('/api/v1/');
  const cacheable = !isV1ApiRoute && isEdgeCacheableRequest(request, url);
  if (cacheable) {
    const cached = await readEdgeCache(request, url);
    if (cached) {
      if (cached.state === 'STALE') {
        locals.user = null;
        const lockKey = buildEdgeCacheKey(request, url).url;
        if (tryAcquireRevalidationLock(lockKey)) {
          const bgRefresh = (async () => {
            try {
              const fresh = await next();
              const freshContentType = fresh.headers.get('content-type') || '';
              if (
                fresh.status === 200 &&
                freshContentType.includes('text/html') &&
                !fresh.headers.has('set-cookie')
              ) {
                await writeEdgeCache(request, url, fresh.clone());
              }
            } catch {
              // ignore background revalidation errors
            } finally {
              releaseRevalidationLock(lockKey);
            }
          })();
          scheduleBgTask(bgRefresh);
        }
      }
      return cached.response;
    }
  }

  // 3. Resolve authenticated user (Bearer OIDC or signed HttpOnly session cookie)
  locals.user = isV1ApiRoute ? null : await resolveAuthenticatedUser(request, env);

  // 3a. Non-blocking 24h-deduped user last_active_at tracking for auto_active domain lifecycle
  if (
    locals.user?.id &&
    env.DB &&
    !isV1ApiRoute &&
    !url.pathname.startsWith('/_astro/') &&
    !url.pathname.startsWith('/images/') &&
    shouldTouchLastActive(locals.user.id)
  ) {
    scheduleBgTask(touchUserLastActive(env, locals.user.id));
  }

  // 3b. Centralized Admin SSR route guard (prevents unauthorized admin sub-pages from querying D1)
  if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
    if (locals.user?.role !== 'admin') {
      if (!isPreviewAuthAllowed(env)) {
        return new Response(null, {
          status: 302,
          headers: {
            Location: '/',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'strict-origin-when-cross-origin',
          },
        });
      }
      if (url.pathname !== '/admin') {
        return new Response(null, {
          status: 302,
          headers: {
            Location: '/admin',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'strict-origin-when-cross-origin',
          },
        });
      }
    }
  }

  // 4. Execute route handler
  const response = await next();
  const wrapped = new Response(response.body, response);

  if (allowedOrigin) {
    wrapped.headers.set('Access-Control-Allow-Origin', allowedOrigin);
    wrapped.headers.set('Access-Control-Allow-Credentials', 'true');
    wrapped.headers.set('Vary', 'Origin');
  }
  const contentType = wrapped.headers.get('content-type') || '';
  if (isV1ApiRoute) {
    if (!wrapped.headers.has('Cache-Control')) {
      wrapped.headers.set('Cache-Control', 'no-store');
    }
  } else if (contentType.includes('text/html')) {
    if (isPreviewAuthAllowed(env) && locals.user && url.searchParams.has('_niux_s')) {
      try {
        const cookie = await createSessionCookieHeader(locals.user, env, request);
        wrapped.headers.append('Set-Cookie', cookie);
      } catch {
        // ignore cookie header issues
      }
    }
    if (cacheable && !locals.user && !wrapped.headers.has('set-cookie') && wrapped.status === 200) {
      wrapped.headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
      wrapped.headers.set('Vary', 'Cookie, Origin');
      wrapped.headers.set('X-NIUX-Edge-Cache', 'MISS');
      scheduleBgTask(writeEdgeCache(request, url, wrapped.clone()));
    } else {
      wrapped.headers.set('Cache-Control', 'private, no-store, max-age=0');
      wrapped.headers.set('Vary', 'Cookie, Origin');
      wrapped.headers.set('X-NIUX-Edge-Cache', 'BYPASS');
    }
  }
  wrapped.headers.set('X-Content-Type-Options', 'nosniff');
  wrapped.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  return wrapped;
});
