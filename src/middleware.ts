import { defineMiddleware } from 'astro:middleware';
import { GEO_CRAWLER_PRESETS } from './lib/geo/registry';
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
  prefersMarkdownAccept,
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

function isTrustedForwardedHost(rawHost: string, proto: string, env: CloudflareEnv): string | null {
  const trimmed = (rawHost || '').trim();
  if (!trimmed || /[\s\\/@?#]/.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(`${proto}://${trimmed}`);
  } catch {
    return null;
  }

  // Reject any host containing userinfo, path, or mismatched authority syntax
  if (parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    return null;
  }
  const hostWithPort = parsed.host.toLowerCase();
  const hostname = parsed.hostname.toLowerCase();
  const defaultPort = proto === 'https' ? '443' : '80';
  const explicitDefault = !parsed.port && trimmed.toLowerCase() === `${hostname}:${defaultPort}`;
  if (!hostname || (hostWithPort !== trimmed.toLowerCase() && !explicitDefault)) {
    return null;
  }

  const primaryHosts = (env.PRIMARY_APP_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (primaryHosts.includes(hostname) || primaryHosts.includes(hostWithPort) || primaryHosts.includes(trimmed.toLowerCase())) {
    return parsed.host;
  }

  const allowedOrigins = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const entry of allowedOrigins) {
    try {
      const originUrl = new URL(entry);
      if (originUrl.hostname.toLowerCase() === hostname || originUrl.host.toLowerCase() === hostWithPort) {
        return parsed.host;
      }
    } catch {
      const bare = entry.toLowerCase();
      if (bare === hostname || bare === hostWithPort) {
        return parsed.host;
      }
    }
  }

  if (env.SITE_URL?.trim()) {
    try {
      const siteUrl = new URL(env.SITE_URL.trim());
      if (siteUrl.hostname.toLowerCase() === hostname || siteUrl.host.toLowerCase() === hostWithPort) {
        return parsed.host;
      }
    } catch {
      // ignore invalid SITE_URL
    }
  }

  if (isPreviewAuthAllowed(env)) {
    if (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '::1' ||
      hostname === '[::1]' ||
      (hostname.length > '.pages.dev'.length && hostname.endsWith('.pages.dev')) ||
      (hostname.length > '.run.app'.length && hostname.endsWith('.run.app'))
    ) {
      return parsed.host;
    }
  }

  return null;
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
    const trustedHost = isTrustedForwardedHost(forwardedHost, proto, env);
    if (trustedHost) {
      return `${proto}://${trustedHost}`;
    }
  }
  return url.origin;
}

const MAX_NODE_JSONLD_INJECT_BYTES = 512 * 1024;
const MAX_WORKERS_HEAD_PEEK_BYTES = 128 * 1024;

function isPrimaryOrPlatformHost(host: string, env: CloudflareEnv): boolean {
  const normalized = (host || '').trim().toLowerCase();
  if (!normalized) return true;
  if (
    normalized === 'niux.com' ||
    normalized === 'www.niux.com' ||
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '[::1]' ||
    normalized.endsWith('.pages.dev') ||
    normalized.endsWith('.run.app')
  ) {
    return true;
  }

  const primaryHosts = (env.PRIMARY_APP_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);

  if (primaryHosts.includes(normalized)) {
    return true;
  }

  if (env.SITE_URL?.trim()) {
    try {
      const siteHost = new URL(env.SITE_URL.trim()).hostname.toLowerCase();
      if (siteHost && siteHost === normalized) {
        return true;
      }
    } catch {
      // ignore invalid SITE_URL
    }
  }

  return false;
}

function estimateMarkdownTokens(markdown: string): number {
  if (!markdown) return 0;
  const cjkCount = (markdown.match(/[\u3400-\u9fff\uf900-\ufaff]/g) || []).length;
  const otherCount = Math.max(0, markdown.length - cjkCount);
  return Math.max(1, Math.ceil(cjkCount + otherCount / 4));
}

function buildContentSignalHeader(crawlerPolicy?: Record<string, boolean>): string {
  const policy = crawlerPolicy || {};
  const trainingBots = GEO_CRAWLER_PRESETS.filter((p) => p.purpose === 'training').map((p) => p.bot);
  const retrievalBots = GEO_CRAWLER_PRESETS.filter((p) => p.purpose === 'retrieval').map((p) => p.bot);
  const userTriggeredBots = GEO_CRAWLER_PRESETS.filter((p) => p.purpose === 'user_triggered').map((p) => p.bot);

  const allowTrain = trainingBots.some((bot) => policy[bot] === true);
  const anyRetrievalConfigured = retrievalBots.some((bot) => typeof policy[bot] === 'boolean');
  const allowSearch = !anyRetrievalConfigured || retrievalBots.some((bot) => policy[bot] !== false);
  const anyInputConfigured = userTriggeredBots.some((bot) => typeof policy[bot] === 'boolean');
  const allowAiInput = anyInputConfigured
    ? userTriggeredBots.some((bot) => policy[bot] !== false)
    : allowSearch;

  return `search=${allowSearch ? 'yes' : 'no'}, ai-input=${allowAiInput ? 'yes' : 'no'}, ai-train=${allowTrain ? 'yes' : 'no'}`;
}

/**
 * Strictly validates JSON-LD as a JSON object/array, re-serializes it, and escapes `<` to `\u003c`
 * to prevent `</script>` breakout Stored XSS attacks.
 */
function sanitizeSchemaJsonLd(raw: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (typeof parsed !== 'object' || parsed === null) return null;
    return JSON.stringify(parsed).replace(/</g, '\\u003c');
  } catch {
    return null;
  }
}

interface EdgeHtmlElement {
  getAttribute(name: string): string | null;
  onEndTag(handler: (endTag: { before(content: string, options?: { html?: boolean }): void }) => void): void;
}

interface EdgeHtmlRewriter {
  on(selector: string, handlers: { element?: (el: EdgeHtmlElement) => void }): EdgeHtmlRewriter;
  transform(response: Response): Response;
}

type EdgeHtmlRewriterCtor = new () => EdgeHtmlRewriter;

function reconstructStreamFromPeek(
  chunks: Uint8Array[],
  reader: ReadableStreamDefaultReader<Uint8Array>,
  streamDone: boolean
): ReadableStream<Uint8Array> {
  let index = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(chunks[index]);
        index += 1;
        return;
      }
      if (streamDone) {
        controller.close();
        return;
      }
      const { value, done } = await reader.read();
      if (done) {
        controller.close();
        return;
      }
      if (value) {
        controller.enqueue(value);
      }
    },
    async cancel(reason) {
      if (!streamDone) {
        await reader.cancel(reason).catch(() => {});
      }
    },
  });
}

async function injectHostedJsonLdIntoHtml(
  response: Response,
  safeJsonLd: string,
  version: number
): Promise<Response> {
  // Never corrupt compressed streams (gzip/br/deflate)
  const contentEncoding = (response.headers.get('content-encoding') || '').trim().toLowerCase();
  if (contentEncoding && contentEncoding !== 'identity') {
    return response;
  }

  const scriptTag = `<script type="application/ld+json" data-niux-edge-asset="v${version}">${safeJsonLd}</script>`;

  // Cloudflare Workers streaming HTMLRewriter (with bounded <head> peek so existing JSON-LD never gets mistagged)
  const RewriterCtor = (globalThis as unknown as { HTMLRewriter?: EdgeHtmlRewriterCtor }).HTMLRewriter;
  if (typeof RewriterCtor === 'function') {
    if (!response.body) return response;

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: false });
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    let peekedText = '';
    let streamDone = false;

    while (totalBytes < MAX_WORKERS_HEAD_PEEK_BYTES) {
      const { value, done } = await reader.read();
      if (done) {
        streamDone = true;
        peekedText += decoder.decode();
        break;
      }
      if (value && value.byteLength > 0) {
        chunks.push(value);
        totalBytes += value.byteLength;
        peekedText += decoder.decode(value, { stream: true });
        if (/type\s*=\s*["']application\/ld\+json["']/i.test(peekedText) || /<\/head>/i.test(peekedText)) {
          break;
        }
      }
    }

    const bodyStream = reconstructStreamFromPeek(chunks, reader, streamDone);
    const hasExistingJsonLdInPeek = /type\s*=\s*["']application\/ld\+json["']/i.test(peekedText);
    const hasHeadCloseInPeek = /<\/head>/i.test(peekedText);

    if (hasExistingJsonLdInPeek || !hasHeadCloseInPeek) {
      return new Response(bodyStream, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    }

    let hasExistingJsonLd = false;
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    headers.delete('etag');
    headers.set('X-NIUX-Edge-Asset', `v${version}`);
    const baseResponse = new Response(bodyStream, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
    return new RewriterCtor()
      .on('script[type]', {
        element(el) {
          const typeAttr = (el.getAttribute('type') || '').trim().toLowerCase();
          if (typeAttr === 'application/ld+json') {
            hasExistingJsonLd = true;
          }
        },
      })
      .on('head', {
        element(el) {
          el.onEndTag((endTag) => {
            if (!hasExistingJsonLd) {
              endTag.before(scriptTag, { html: true });
            }
          });
        },
      })
      .transform(baseResponse);
  }

  // Node preview / local fallback with 512KB ceiling
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredSize = Number(contentLengthHeader);
    if (Number.isFinite(declaredSize) && declaredSize > MAX_NODE_JSONLD_INJECT_BYTES) {
      return response;
    }
  }

  const html = await response.text();
  const byteSize = new TextEncoder().encode(html).byteLength;
  const headers = new Headers(response.headers);
  // Body has been read and decoded as text; drop length/encoding/etag validators
  headers.delete('content-length');
  headers.delete('content-encoding');
  headers.delete('etag');

  if (
    byteSize > MAX_NODE_JSONLD_INJECT_BYTES ||
    /type\s*=\s*["']application\/ld\+json["']/i.test(html) ||
    !/<\/head>/i.test(html)
  ) {
    return new Response(html, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  const injectedHtml = html.replace(/<\/head>/i, (match) => `${scriptTag}${match}`);
  headers.set('X-NIUX-Edge-Asset', `v${version}`);
  return new Response(injectedHtml, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function maybeInjectHostedJsonLd(
  response: Response,
  env: CloudflareEnv,
  requestMethod: string,
  requestHost: string,
  isHostedSubdomainCandidate: boolean
): Promise<Response> {
  if (!isHostedSubdomainCandidate || requestMethod !== 'GET' || response.status !== 200) {
    return response;
  }
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) {
    return response;
  }
  try {
    const hosted = await ServerStore.getActiveHostedGeoSchema(env, requestHost);
    if (hosted?.schemaJsonLd) {
      const safeJsonLd = sanitizeSchemaJsonLd(hosted.schemaJsonLd);
      if (safeJsonLd) {
        return await injectHostedJsonLdIntoHtml(response, safeJsonLd, hosted.version);
      }
    }
  } catch (err) {
    console.warn('Edge GEO JSON-LD injection failed:', err);
  }
  return response;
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

  return isPrimaryOrPlatformHost(url.hostname, env);
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { request, locals } = context;
  const { env: cfEnv, ctx: cfCtx } = locals.runtime ?? {};
  const env: CloudflareEnv =
    cfEnv ||
    (typeof process !== 'undefined' && process.env
      ? (process.env as unknown as CloudflareEnv)
      : ({} as CloudflareEnv));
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

  // 1b. Native Edge-Hosted GEO/SEO Assets & Cloudflare Markdown for Agents negotiation for NIUX Subdomains
  const requestHost = url.hostname.toLowerCase();
  const isHostedSubdomainCandidate = !isPrimaryOrPlatformHost(requestHost, env);
  if ((request.method === 'GET' || request.method === 'HEAD') && isHostedSubdomainCandidate) {
    const isKnownAssetPath =
      url.pathname === '/llms.txt' ||
      url.pathname === '/llms-full.txt' ||
      url.pathname === '/robots.txt' ||
      url.pathname === '/sitemap.xml' ||
      /^\/[a-z0-9-]{8,128}\.txt$/i.test(url.pathname);
    const wantsRootMarkdown = url.pathname === '/' && prefersMarkdownAccept(request);

    if (isKnownAssetPath || wantsRootMarkdown) {
      try {
        const hosted = await ServerStore.getHostedGeoAssetByDomain(env, requestHost);
        if (hosted && hosted.isActive) {
          if (wantsRootMarkdown) {
            const mdBody = (hosted.llmsFullTxt || hosted.llmsTxt || '').trim();
            if (mdBody) {
              return new Response(request.method === 'HEAD' ? null : mdBody, {
                status: 200,
                headers: {
                  'Content-Type': 'text/markdown; charset=utf-8',
                  'Cache-Control': 'public, max-age=0, must-revalidate',
                  'CDN-Cache-Control': 'no-store',
                  Vary: 'Accept',
                  'x-markdown-tokens': String(estimateMarkdownTokens(mdBody)),
                  'Content-Signal': buildContentSignalHeader(hosted.crawlerPolicy),
                  'X-NIUX-Edge-Asset': `v${hosted.version}`,
                  'X-Content-Type-Options': 'nosniff',
                  'Referrer-Policy': 'strict-origin-when-cross-origin',
                },
              });
            }
          } else {
            let body: string | null = null;
            let ctype = 'text/plain; charset=utf-8';
            if (url.pathname === '/llms.txt') body = hosted.llmsTxt;
            else if (url.pathname === '/llms-full.txt') body = hosted.llmsFullTxt;
            else if (url.pathname === '/robots.txt') body = hosted.robotsTxt;
            else if (url.pathname === '/sitemap.xml') {
              body = hosted.sitemapXml;
              ctype = 'application/xml; charset=utf-8';
            } else if (
              hosted.indexNowKey &&
              hosted.indexNowKey.length >= 8 &&
              url.pathname === `/${hosted.indexNowKey}.txt`
            ) {
              body = hosted.indexNowKey;
            }
            if (body) {
              return new Response(request.method === 'HEAD' ? null : body, {
                status: 200,
                headers: {
                  'Content-Type': ctype,
                  'Cache-Control': 'public, max-age=0, must-revalidate',
                  'CDN-Cache-Control': 'no-store',
                  'X-NIUX-Edge-Asset': `v${hosted.version}`,
                  'Content-Security-Policy': "default-src 'none'; sandbox",
                  'X-Content-Type-Options': 'nosniff',
                },
              });
            }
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
                Vary: 'Accept',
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
    if (cfCtx?.waitUntil) {
      cfCtx.waitUntil(promise);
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
              await writeEdgeCache(request, url, await next());
            } catch (err) {
              console.warn('Edge HTML refresh failed:', err);
            } finally {
              releaseRevalidationLock(lockKey);
            }
          })();
          scheduleBgTask(bgRefresh);
        }
      }
      return maybeInjectHostedJsonLd(cached.response, env, request.method, requestHost, isHostedSubdomainCandidate);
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
  let wrapped = new Response(response.body, response);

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
      wrapped.headers.set('Vary', 'Cookie, Origin, Accept');
      wrapped.headers.set('X-NIUX-Edge-Cache', 'MISS');
      scheduleBgTask(writeEdgeCache(request, url, wrapped.clone()));
    } else {
      wrapped.headers.set('Cache-Control', 'private, no-store, max-age=0');
      wrapped.headers.set('Vary', 'Cookie, Origin, Accept');
      wrapped.headers.set('X-NIUX-Edge-Cache', 'BYPASS');
    }
    // Store only the original HTML. Apply current hosted settings to each delivered page.
    wrapped = await maybeInjectHostedJsonLd(wrapped, env, request.method, requestHost, isHostedSubdomainCandidate);
  }
  wrapped.headers.set('X-Content-Type-Options', 'nosniff');
  wrapped.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  return wrapped;
});
