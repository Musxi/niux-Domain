import type { APIRoute } from 'astro';
import { assertCsrf, json } from '../../../lib/server/http';
import { getBetterAuthCapabilities } from '../../../lib/server/auth';

/**
 * Standard Better Auth Astro mount point (`/api/auth/*`).
 *
 * Prepared for drop-in Better Auth handler mounting (`betterAuth({ database, emailAndPassword, socialProviders, plugins: [admin()] }).handler(request)`).
 * Until the `better-auth` runtime package is installed and enabled, this route
 * cleanly reports server capabilities and configuration readiness without leaking secrets.
 */
const handleBetterAuthScaffold: APIRoute = async (ctx) => {
  const { request, locals, params } = ctx;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const csrf = assertCsrf(ctx);
    if (csrf) return csrf;
  }

  const capabilities = getBetterAuthCapabilities(locals.env);
  const subPath = params.all || '';

  return json(
    {
      ok: false,
      code: 'BETTER_AUTH_NOT_MOUNTED',
      route: `/api/auth/${subPath}`,
      authCapabilities: capabilities,
      message: capabilities.ready
        ? 'Better Auth D1 tables and secrets are detected. Mount betterAuth().handler(request) in this route to activate live email/password and OAuth flows.'
        : 'Better Auth adapter scaffold is ready. Bind Cloudflare D1 (DB) and set BETTER_AUTH_SECRET in Cloudflare Pages Dashboard Secrets before activating Better Auth.',
    },
    501
  );
};

export const GET: APIRoute = handleBetterAuthScaffold;
export const POST: APIRoute = handleBetterAuthScaffold;
export const PUT: APIRoute = handleBetterAuthScaffold;
export const DELETE: APIRoute = handleBetterAuthScaffold;
