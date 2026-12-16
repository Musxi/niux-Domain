import type { APIRoute } from 'astro';
import { buildBandAuthAuthorizeUrl } from '../../../lib/server/bandAuth';
import { getBandAuthSettings, toPublicBandAuthConfig } from '../../../lib/server/bandConfig';
import { sanitizeReturnTo, wantsJsonResponse } from '../../../lib/server/authBff';

function noStoreJson(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export const GET: APIRoute = async ({ request, locals }) => {
  const url = new URL(request.url);
  const wantsJson = wantsJsonResponse(request, url);
  const returnTo = sanitizeReturnTo(url.searchParams.get('return_to'), '/');
  try {
    const cfg = await getBandAuthSettings(locals.env, locals.origin);
    const publicCfg = toPublicBandAuthConfig(cfg);
    const authorizeUrl = await buildBandAuthAuthorizeUrl(locals.env, locals.origin, returnTo);
    const parsed = new URL(authorizeUrl);
    const oauthQuery = parsed.search.replace(/^\?/, '');
    const proxyAuthorizeUrl = `${locals.origin}/api/auth/authorize?${oauthQuery}`;
    const effectiveAuthorizeUrl =
      publicCfg.effectiveTransport === 'proxy' ? proxyAuthorizeUrl : authorizeUrl;

    if (wantsJson) {
      return noStoreJson(
        {
          ok: true,
          authorizeUrl: effectiveAuthorizeUrl,
          oauthQuery,
          state: parsed.searchParams.get('state') || '',
        },
        200
      );
    }
    return new Response(null, {
      status: 302,
      headers: {
        Location: effectiveAuthorizeUrl,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: any) {
    const message = err?.message || 'Band Auth OIDC is not configured.';
    return noStoreJson({ ok: false, error: 'auth_unavailable', message }, 503);
  }
};
