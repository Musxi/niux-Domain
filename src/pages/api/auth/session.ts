import type { APIRoute } from 'astro';
import type { User } from '../../../types';
import { assertCsrf, errorJson, json, readJsonBody } from '../../../lib/server/http';
import { clearBetterAuthCookieHeaders, getBetterAuthCapabilities } from '../../../lib/server/auth';
import {
  clearSessionCookieHeader,
  createSessionCookieHeader,
  createSignedSessionToken,
  isHttpsRequest,
  isPreviewAuthAllowed,
  readSessionCookieClaims,
  resolveAuthenticatedUser,
} from '../../../lib/server/security';
import { buildSdkSessionRecord } from '../../../lib/server/authBff';
import { ServerStore } from '../../../lib/server/store';

export const GET: APIRoute = async ({ request, locals }) => {
  const claims = locals.user ? await readSessionCookieClaims(request, locals.env) : null;
  const user = locals.user
    ? {
        ...locals.user,
        image: (locals.user as { avatar?: string }).avatar || null,
      }
    : null;
  return json({
    user,
    session: locals.user && user ? buildSdkSessionRecord(user, claims) : null,
    previewAuthAllowed: isPreviewAuthAllowed(locals.env),
    authCapabilities: getBetterAuthCapabilities(locals.env),
  });
};

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  const { request, locals } = ctx;
  const body = await readJsonBody<{ role?: 'user' | 'admin'; email?: string }>(request);

  // 1. Exchange verified Bearer token for signed HttpOnly session cookie
  if (request.headers.get('Authorization')?.startsWith('Bearer ')) {
    const resolved = await resolveAuthenticatedUser(request, locals.env);
    if (!resolved) return errorJson('Invalid or expired access token.', 401);
    const cookie = await createSessionCookieHeader(resolved, locals.env, request);
    return json({ user: resolved }, 200, { 'Set-Cookie': cookie });
  }

  // 2. Preview / local development sign-in (locked automatically when production D1 is bound)
  if (!isPreviewAuthAllowed(locals.env)) {
    return errorJson(
      'Preview sign-in is disabled in production. Please sign in via Better Auth (/api/auth).',
      403
    );
  }

  const users = await ServerStore.getUsers(locals.env);
  let targetUser: User | undefined;

  if (body.role === 'admin') {
    targetUser = users.find((u) => u.role === 'admin') || {
      id: 'u_admin_999',
      name: 'Platform Admin',
      email: 'admin@niux.com',
      role: 'admin',
      plan: 'pro',
      username: 'admin',
    };
  } else if (typeof body.email === 'string' && body.email.trim()) {
    const cleanEmail = body.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 160) {
      return errorJson('Please enter a valid email address.', 400);
    }
    targetUser = users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!targetUser) {
      const localPart = cleanEmail.split('@')[0].replace(/[^a-z0-9._-]/gi, '').slice(0, 32) || 'developer';
      targetUser = {
        id: `u_preview_${localPart.replace(/[^a-z0-9]/gi, '_').slice(0, 20)}`,
        name: localPart,
        email: cleanEmail,
        role: 'user',
        plan: 'free',
        username: localPart,
      };
    }
  }

  if (!targetUser) {
    targetUser = users.find((u) => u.id === 'u_mock_123' || u.role === 'user') || {
      id: 'u_mock_123',
      name: 'Demo Developer',
      email: 'user@niux.com',
      role: 'user',
      plan: 'free',
      username: 'developer',
    };
  }

  const cookie = await createSessionCookieHeader(targetUser, locals.env, request);
  // Short-lived (4h) HMAC-signed token strictly for preview iframes where browsers block third-party cookies
  const previewToken = await createSignedSessionToken(targetUser, locals.env, 60 * 60 * 4);
  await ServerStore.logAudit(locals.env, 'User Sign In', targetUser.email, 'info', `Signed in as ${targetUser.role}`);
  return json(
    {
      user: targetUser,
      previewToken,
      authCapabilities: getBetterAuthCapabilities(locals.env),
    },
    200,
    { 'Set-Cookie': cookie }
  );
};

export const DELETE: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  headers.append('Set-Cookie', clearSessionCookieHeader(ctx.request));
  for (const betterCookie of clearBetterAuthCookieHeaders(isHttpsRequest(ctx.request))) {
    headers.append('Set-Cookie', betterCookie);
  }
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
};
