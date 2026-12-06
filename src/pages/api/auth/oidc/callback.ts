import type { APIRoute } from 'astro';
import { exchangeCodeAndVerify } from '../../../../lib/server/bandAuth';
import { createSessionCookieHeader } from '../../../../lib/server/security';
import { ServerStore } from '../../../../lib/server/store';

export const GET: APIRoute = async ({ request, locals }) => {
  const url = new URL(request.url);
  const errorParam = url.searchParams.get('error');
  if (errorParam) {
    const desc = url.searchParams.get('error_description') || errorParam;
    return Response.redirect(`${locals.origin}/login?error=${encodeURIComponent(desc)}`, 302);
  }

  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  if (!code || !state) {
    return Response.redirect(`${locals.origin}/login?error=${encodeURIComponent('Missing authorization code or state')}`, 302);
  }

  try {
    const { user, redirectTo } = await exchangeCodeAndVerify(locals.env, locals.origin, code, state);
    const cookie = await createSessionCookieHeader(user, locals.env, request);
    await ServerStore.logAudit(locals.env, 'Band Auth Sign In', user.email, 'success', `OIDC login (${user.role})`);

    const target = redirectTo.startsWith('/') && !redirectTo.startsWith('//') ? redirectTo : '/';
    return new Response(null, {
      status: 302,
      headers: {
        Location: `${locals.origin}${target}`,
        'Set-Cookie': cookie,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: any) {
    await ServerStore.logAudit(locals.env, 'Band Auth Sign In Failed', 'oidc-callback', 'warning', err?.message || 'Unknown error');
    return Response.redirect(
      `${locals.origin}/login?error=${encodeURIComponent(err?.message || 'Authentication verification failed')}`,
      302
    );
  }
};
