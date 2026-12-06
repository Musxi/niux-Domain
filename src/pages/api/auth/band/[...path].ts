import type { APIRoute } from 'astro';
import { getBandAuthSettings } from '../../../../lib/server/bandConfig';
import { assertCsrf, errorJson } from '../../../../lib/server/http';
import { isHttpsRequest } from '../../../../lib/server/security';

// Explicitly exclude x-idp-tenant (Band Auth resolves pool strictly from Host or /t/{tenant} path)
const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'content-type',
  'cookie',
  'authorization',
  'x-idp-client-id',
  'x-captcha-response',
  'x-turnstile-token',
  'x-step-up-code',
] as const;

function rewriteUpstreamSetCookie(rawCookie: string, isHttps: boolean): string {
  const parts = rawCookie
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return rawCookie;

  const [nameValue, ...attrs] = parts;
  const nextAttrs: string[] = [];
  for (const attr of attrs) {
    const lower = attr.toLowerCase();
    if (lower.startsWith('domain=')) continue;
    if (lower.startsWith('path=')) continue;
    if (lower === 'secure' && !isHttps) continue;
    nextAttrs.push(attr);
  }
  nextAttrs.push('Path=/');
  if (isHttps && !nextAttrs.some((a) => a.toLowerCase() === 'secure')) {
    nextAttrs.push('Secure');
  }
  if (!nextAttrs.some((a) => a.toLowerCase().startsWith('samesite='))) {
    nextAttrs.push('SameSite=Lax');
  }
  if (!nextAttrs.some((a) => a.toLowerCase() === 'httponly')) {
    nextAttrs.push('HttpOnly');
  }
  return [nameValue, ...nextAttrs].join('; ');
}

/**
 * Same-origin reverse proxy for Band Auth Custom Headless UI (`/api/auth/band/*`).
 * Keeps auth cookies first-party on niux.com and eliminates cross-domain CORS issues.
 */
const handleBandAuthProxy: APIRoute = async (ctx) => {
  const { request, locals, params } = ctx;
  const isMutation = request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'OPTIONS';
  if (isMutation) {
    const csrf = assertCsrf(ctx);
    if (csrf) return csrf;
  }

  const cfg = await getBandAuthSettings(locals.env, locals.origin);
  if (!cfg.issuer) {
    return errorJson('Band Auth Issuer is not configured.', 503);
  }

  const subPath = `/${(params.path || '').replace(/^\/+/, '')}`;
  if (
    subPath.includes('..') ||
    subPath.includes('\\') ||
    /%2e/i.test(subPath) ||
    /[\x00-\x1f\x7f]/.test(subPath)
  ) {
    return errorJson('Invalid proxy path.', 400);
  }

  const reqUrl = new URL(request.url);
  const targetUrl = new URL(`${cfg.issuer}${subPath}${reqUrl.search}`);

  const upstreamHeaders = new Headers();
  for (const headerName of FORWARDED_REQUEST_HEADERS) {
    const val = request.headers.get(headerName);
    if (val !== undefined && val !== null) {
      upstreamHeaders.set(headerName, val);
    }
  }
  if (cfg.clientId && !upstreamHeaders.has('x-idp-client-id')) {
    upstreamHeaders.set('x-idp-client-id', cfg.clientId);
  }
  // Satisfy Band Auth governance-bridge Origin check on /platform/account/* and mutation endpoints
  if (isMutation) {
    upstreamHeaders.set('origin', targetUrl.origin);
  }

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const upstreamRes = await fetch(targetUrl.toString(), {
    method: request.method,
    headers: upstreamHeaders,
    body: hasBody ? await request.arrayBuffer() : undefined,
    redirect: 'manual',
  });

  const responseHeaders = new Headers();
  const ct = upstreamRes.headers.get('content-type');
  if (ct) responseHeaders.set('content-type', ct);
  const upstreamLocation = upstreamRes.headers.get('location');
  responseHeaders.set('cache-control', 'no-store');

  const isHttps = isHttpsRequest(request);
  const getSetCookie = (upstreamRes.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  if (typeof getSetCookie === 'function') {
    const cookies: string[] = getSetCookie.call(upstreamRes.headers);
    for (const c of cookies) {
      responseHeaders.append('Set-Cookie', rewriteUpstreamSetCookie(c, isHttps));
    }
  } else {
    const single = upstreamRes.headers.get('set-cookie');
    if (single) {
      responseHeaders.append('Set-Cookie', rewriteUpstreamSetCookie(single, isHttps));
    }
  }

  // Convert upstream 3xx redirect into JSON { redirect: true, url } when requested by XHR/fetch client
  // so browser fetch() does not silently follow cross-origin redirects or swallow Set-Cookie headers.
  if (
    upstreamLocation &&
    upstreamRes.status >= 300 &&
    upstreamRes.status < 400 &&
    request.headers.get('x-niux-redirect-mode') === 'json'
  ) {
    responseHeaders.set('content-type', 'application/json; charset=utf-8');
    return new Response(JSON.stringify({ redirect: true, url: upstreamLocation }), {
      status: 200,
      headers: responseHeaders,
    });
  }

  if (upstreamLocation) {
    responseHeaders.set('location', upstreamLocation);
  }

  const bodyBuf = await upstreamRes.arrayBuffer();
  return new Response(bodyBuf, {
    status: upstreamRes.status,
    headers: responseHeaders,
  });
};

export const GET: APIRoute = handleBandAuthProxy;
export const POST: APIRoute = handleBandAuthProxy;
export const PUT: APIRoute = handleBandAuthProxy;
export const PATCH: APIRoute = handleBandAuthProxy;
export const DELETE: APIRoute = handleBandAuthProxy;
