import type { APIRoute } from 'astro';
import { clearBetterAuthCookieHeaders } from '../../../lib/server/auth';
import { clearSessionCookieHeader, isHttpsRequest } from '../../../lib/server/security';

const MUTATION_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: MUTATION_HEADERS });
}

export const POST: APIRoute = async ({ request }) => {
  const origin = request.headers.get('Origin');
  if (origin) {
    let sameOrigin = false;
    try {
      sameOrigin = new URL(origin).origin === new URL(request.url).origin;
    } catch {
      sameOrigin = false;
    }
    if (!sameOrigin) {
      return jsonResponse({ ok: false, error: 'forbidden_origin', message: 'Cross-origin logout is not allowed.' }, 403);
    }
  }

  const headers = new Headers(MUTATION_HEADERS);
  headers.append('Set-Cookie', clearSessionCookieHeader(request));
  for (const betterCookie of clearBetterAuthCookieHeaders(isHttpsRequest(request))) {
    headers.append('Set-Cookie', betterCookie);
  }
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
};
