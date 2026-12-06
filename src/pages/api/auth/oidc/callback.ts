import type { APIRoute } from 'astro';
import { exchangeCodeAndVerify } from '../../../../lib/server/bandAuth';
import { createSessionCookieHeader } from '../../../../lib/server/security';
import { ServerStore } from '../../../../lib/server/store';

function getAuthLangCookie(request: Request): string {
  const cookieHeader = request.headers.get('Cookie');
  if (!cookieHeader) return '';
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0 && part.slice(0, idx).trim() === 'niux_auth_lang') {
      return part.slice(idx + 1).trim().toLowerCase();
    }
  }
  return '';
}

function resolveLoginPath(request: Request, url: URL, redirectTo?: string): '/en/login' | '/login' {
  if (url.searchParams.get('lang') === 'en') return '/en/login';
  if (getAuthLangCookie(request) === 'en') return '/en/login';
  if (redirectTo && (redirectTo === '/en' || redirectTo.startsWith('/en/'))) return '/en/login';
  return '/login';
}

function redirectWithClearAuthLang(location: string, extraSetCookies: string[] = []): Response {
  const headers = new Headers({
    Location: location,
    'Cache-Control': 'no-store',
  });
  headers.append('Set-Cookie', 'niux_auth_lang=; Path=/; Max-Age=0; SameSite=Lax');
  for (const c of extraSetCookies) {
    headers.append('Set-Cookie', c);
  }
  return new Response(null, { status: 302, headers });
}

export const GET: APIRoute = async ({ request, locals }) => {
  const url = new URL(request.url);
  const loginPath = resolveLoginPath(request, url);
  const errorParam = url.searchParams.get('error');
  if (errorParam) {
    const desc = url.searchParams.get('error_description') || errorParam;
    return redirectWithClearAuthLang(`${locals.origin}${loginPath}?error=${encodeURIComponent(desc)}`);
  }

  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  if (!code || !state) {
    return redirectWithClearAuthLang(
      `${locals.origin}${loginPath}?error=${encodeURIComponent('Missing authorization code or state')}`
    );
  }

  try {
    const { user, redirectTo } = await exchangeCodeAndVerify(locals.env, locals.origin, code, state);
    const cookie = await createSessionCookieHeader(user, locals.env, request);
    await ServerStore.logAudit(locals.env, 'Band Auth Sign In', user.email, 'success', `OIDC login (${user.role})`);

    const target = redirectTo.startsWith('/') && !redirectTo.startsWith('//') ? redirectTo : '/';
    return redirectWithClearAuthLang(`${locals.origin}${target}`, [cookie]);
  } catch (err: any) {
    await ServerStore.logAudit(locals.env, 'Band Auth Sign In Failed', 'oidc-callback', 'warning', err?.message || 'Unknown error');
    return redirectWithClearAuthLang(
      `${locals.origin}${loginPath}?error=${encodeURIComponent(err?.message || 'Authentication verification failed')}`
    );
  }
};
