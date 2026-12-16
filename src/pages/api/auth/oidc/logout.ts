import type { APIRoute } from 'astro';
import { discoverBandAuth } from '../../../../lib/server/bandAuth';
import { getBandAuthSettings } from '../../../../lib/server/bandConfig';
import { clearBetterAuthCookieHeaders } from '../../../../lib/server/auth';
import { clearSessionCookieHeader, isHttpsRequest } from '../../../../lib/server/security';

export const GET: APIRoute = async ({ request, locals }) => {
  const headers = new Headers({
    'Cache-Control': 'no-store',
  });
  headers.append('Set-Cookie', clearSessionCookieHeader(request));
  for (const betterCookie of clearBetterAuthCookieHeaders(isHttpsRequest(request))) {
    headers.append('Set-Cookie', betterCookie);
  }

  let location = `${locals.origin}/`;
  try {
    const cfg = await getBandAuthSettings(locals.env, locals.origin);
    if (cfg.issuer && cfg.clientId) {
      const discovery = await discoverBandAuth(cfg.issuer);
      if (discovery.end_session_endpoint) {
        const endUrl = new URL(discovery.end_session_endpoint);
        endUrl.searchParams.set('post_logout_redirect_uri', `${cfg.canonicalOrigin || locals.origin}/`);
        endUrl.searchParams.set('client_id', cfg.clientId);
        location = endUrl.toString();
      }
    }
  } catch (err) {
    console.warn('[niux-auth] logout provider discovery failed, using local redirect:', err);
  }

  headers.set('Location', location);
  return new Response(null, { status: 302, headers });
};
