import type { APIRoute } from 'astro';
import { buildBandAuthAuthorizeUrl } from '../../../../lib/server/bandAuth';
import { errorJson } from '../../../../lib/server/http';

export const GET: APIRoute = async ({ request, locals }) => {
  try {
    const url = new URL(request.url);
    const redirectTo = url.searchParams.get('redirect') || '/';
    const safeRedirect = redirectTo.startsWith('/') && !redirectTo.startsWith('//') ? redirectTo : '/';
    const authorizeUrl = await buildBandAuthAuthorizeUrl(locals.env, locals.origin, safeRedirect);
    return Response.redirect(authorizeUrl, 302);
  } catch (err: any) {
    return errorJson(err?.message || 'Band Auth OIDC is not configured.', 503);
  }
};
