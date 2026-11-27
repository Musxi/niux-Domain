import type { APIRoute } from 'astro';
import { json, requireAdmin } from '../../lib/server/http';
import { ServerStore } from '../../lib/server/store';

export const GET: APIRoute = async (ctx) => {
  const { response } = requireAdmin(ctx);
  if (response) return response;

  const limit = Math.min(200, Math.max(10, Number(ctx.url.searchParams.get('limit') || 100)));
  const logs = await ServerStore.getAuditLogs(ctx.locals.env, limit);
  return json({ logs });
};
