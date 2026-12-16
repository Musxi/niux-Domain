import type { APIContext } from 'astro';
import type { User } from '../../types';
import { verifyMutationOrigin } from './security';

export function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(extraHeaders || {}),
    },
  });
}

export function errorJson(message: string, status = 400): Response {
  return json({ error: message }, status);
}

export function requireAuth(ctx: APIContext): { user?: User; response?: Response } {
  const user = ctx.locals.user;
  if (!user) {
    return { response: errorJson('Unauthorized. Please sign in first.', 401) };
  }
  return { user };
}

export function requireAdmin(ctx: APIContext): { user?: User; response?: Response } {
  const { user, response } = requireAuth(ctx);
  if (response || !user) return { response };
  if (user.role !== 'admin') {
    return { response: errorJson('Forbidden. Admin privileges required.', 403) };
  }
  return { user };
}

export function assertCsrf(ctx: APIContext): Response | null {
  if (!verifyMutationOrigin(ctx.request, ctx.locals.env)) {
    return errorJson('Blocked cross-origin mutation request.', 403);
  }
  return null;
}

export function isValidCronBearer(request: Request, env: CloudflareEnv): boolean {
  const expected = env.CRON_SECRET?.trim();
  if (!expected) return false;
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return false;
  const provided = auth.slice(7).trim();
  if (provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

export async function readJsonBody<T = any>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    return {} as T;
  }
}
