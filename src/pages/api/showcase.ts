import type { APIRoute } from 'astro';
import type { ShowcaseStatus } from '../../types';
import { assertCsrf, errorJson, json, readJsonBody, requireAdmin, requireAuth } from '../../lib/server/http';
import { ServerStore } from '../../lib/server/store';

export const GET: APIRoute = async ({ url, locals }) => {
  const statusParam = url.searchParams.get('status') as ShowcaseStatus | null;
  const mine = url.searchParams.get('mine') === 'true';

  if (mine && locals.user) {
    const items = await ServerStore.getShowcase(locals.env, { ownerId: locals.user.id });
    return json({ items });
  }

  const filterStatus: ShowcaseStatus | undefined =
    locals.user?.role === 'admin' ? statusParam || undefined : 'approved';
  const items = await ServerStore.getShowcase(locals.env, { status: filterStatus });
  return json({ items });
};

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const body = await readJsonBody<{
    domain: string;
    title: string;
    description: string;
    imageUrl?: string;
    tags?: string[];
  }>(ctx.request);

  if (!body.domain || !body.title || !body.description) {
    return errorJson('请填写站点域名、标题和简介。', 400);
  }

  const item = await ServerStore.submitShowcase(ctx.locals.env, user, body);
  return json({ ok: true, item }, 201);
};

export const PUT: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;

  const body = await readJsonBody<{ id: string; status: ShowcaseStatus }>(ctx.request);
  if (!body.id || !['approved', 'rejected', 'pending'].includes(body.status)) {
    return errorJson('Invalid showcase moderation payload', 400);
  }
  await ServerStore.moderateShowcase(ctx.locals.env, body.id, body.status, user.email || user.id);
  return json({ ok: true });
};
