import type { APIRoute } from 'astro';
import { discoverBandAuth } from '../../../lib/server/bandAuth';
import { appendRewrittenUpstreamCookies } from '../../../lib/server/bandProxy';
import { getBandAuthSettings } from '../../../lib/server/bandConfig';
import { wantsJsonResponse } from '../../../lib/server/authBff';
import { isHttpsRequest } from '../../../lib/server/security';

function errorResponse(message: string, status: number, wantsJson: boolean): Response {
  if (wantsJson) {
    return new Response(JSON.stringify({ ok: false, error: 'authorize_failed', message }), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  return new Response(message, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export const GET: APIRoute = async ({ request, locals }) => {
  const url = new URL(request.url);
  const wantsJson = wantsJsonResponse(request, url);
  try {
    const cfg = await getBandAuthSettings(locals.env, locals.origin);
    if (!cfg.issuer) return errorResponse('Band Auth issuer is not configured.', 503, wantsJson);
    const discovery = await discoverBandAuth(cfg.issuer);
    const upstreamUrl = new URL(discovery.authorization_endpoint);
    upstreamUrl.search = url.search;
    const headers = new Headers({
      Accept: 'application/json',
      Cookie: request.headers.get('Cookie') || '',
    });
    if (cfg.clientId) headers.set('x-idp-client-id', cfg.clientId);

    const upstream = await fetch(upstreamUrl.toString(), {
      method: 'GET',
      headers,
      redirect: 'manual',
    });
    const responseHeaders = new Headers({ 'Cache-Control': 'no-store' });
    appendRewrittenUpstreamCookies(upstream.headers, responseHeaders, isHttpsRequest(request));

    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get('location') || '';
      if (!location) return errorResponse('Authorization endpoint returned no redirect.', 502, wantsJson);
      if (wantsJson) {
        responseHeaders.set('Content-Type', 'application/json; charset=utf-8');
        return new Response(JSON.stringify({ url: location }), { status: 200, headers: responseHeaders });
      }
      responseHeaders.set('Location', location);
      return new Response(null, { status: 302, headers: responseHeaders });
    }

    if (!upstream.ok) {
      return errorResponse(`Authorization endpoint failed (${upstream.status}).`, 502, wantsJson);
    }

    const contentType = upstream.headers.get('content-type') || '';
    const bodyText = await upstream.text();
    if (contentType.includes('application/json')) {
      let parsed: { url?: string; uri?: string; [key: string]: unknown } | null = null;
      try {
        parsed = JSON.parse(bodyText) as { url?: string; uri?: string };
      } catch {
        return errorResponse('Authorization endpoint returned invalid JSON.', 502, wantsJson);
      }
      if (wantsJson) {
        responseHeaders.set('Content-Type', 'application/json; charset=utf-8');
        return new Response(JSON.stringify(parsed), { status: 200, headers: responseHeaders });
      }
      const target = parsed?.url || parsed?.uri;
      if (!target) return errorResponse('Authorization endpoint returned no redirect target.', 502, wantsJson);
      responseHeaders.set('Location', target);
      return new Response(null, { status: 302, headers: responseHeaders });
    }

    return errorResponse('Authorization endpoint returned an unexpected response.', 502, wantsJson);
  } catch (err: any) {
    return errorResponse(err?.message || 'Authorization request failed.', 503, wantsJson);
  }
};
