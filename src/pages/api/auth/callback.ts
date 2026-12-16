import type { APIRoute } from 'astro';
import { exchangeCodeAndVerify } from '../../../lib/server/bandAuth';
import { buildSdkSessionRecord, sanitizeReturnTo, wantsJsonResponse } from '../../../lib/server/authBff';
import { createSessionCookieHeader } from '../../../lib/server/security';
import { ServerStore } from '../../../lib/server/store';

function jsonResponse(body: Record<string, unknown>, status: number, headers?: Headers): Response {
  const finalHeaders = headers || new Headers();
  finalHeaders.set('Content-Type', 'application/json; charset=utf-8');
  finalHeaders.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(body), { status, headers: finalHeaders });
}

export const GET: APIRoute = async ({ request, locals }) => {
  const url = new URL(request.url);
  const wantsJson = wantsJsonResponse(request, url);
  const errorParam = url.searchParams.get('error');
  if (errorParam) {
    const description = url.searchParams.get('error_description') || errorParam;
    return jsonResponse({ ok: false, error: errorParam, message: description }, 400);
  }

  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  if (!code || !state) {
    return jsonResponse(
      { ok: false, error: 'invalid_request', message: 'Missing authorization code or state' },
      400
    );
  }

  try {
    const { user, redirectTo } = await exchangeCodeAndVerify(locals.env, locals.origin, code, state);
    const cookie = await createSessionCookieHeader(user, locals.env, request);
    const session = buildSdkSessionRecord(user, { exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7 });
    await ServerStore.logAudit(locals.env, 'Band Auth Sign In', user.email, 'success', `OIDC login (${user.role})`);

    const safeReturnTo = sanitizeReturnTo(redirectTo, '/');
    if (!wantsJson) {
      const headers = new Headers({ Location: `${locals.origin}${safeReturnTo}`, 'Cache-Control': 'no-store' });
      headers.append('Set-Cookie', cookie);
      return new Response(null, { status: 302, headers });
    }

    const headers = new Headers();
    headers.append('Set-Cookie', cookie);
    return jsonResponse(
      {
        ok: true,
        authenticated: true,
        returnTo: safeReturnTo,
        user,
        session,
      },
      200,
      headers
    );
  } catch (err: any) {
    await ServerStore.logAudit(
      locals.env,
      'Band Auth Sign In Failed',
      'bff-callback',
      'warning',
      err?.message || 'Unknown error'
    );
    return jsonResponse(
      { ok: false, error: 'authentication_failed', message: err?.message || 'Authentication verification failed' },
      401
    );
  }
};
