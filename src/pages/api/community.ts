import type { APIRoute } from 'astro';
import type { PostCategory } from '../../types';
import { assertCsrf, errorJson, json, readJsonBody, requireAdmin, requireAuth } from '../../lib/server/http';
import { ServerStore } from '../../lib/server/store';

export const GET: APIRoute = async ({ locals }) => {
  const posts = await ServerStore.getPosts(locals.env);
  return json({ posts });
};

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const body = await readJsonBody<{ title: string; content: string; category?: PostCategory; isPinned?: boolean }>(
    ctx.request
  );
  if (!body.title?.trim() || !body.content?.trim()) {
    return errorJson('标题和正文不能为空。', 400);
  }

  const post = await ServerStore.createPost(ctx.locals.env, user, {
    title: body.title,
    content: body.content,
    category: body.category || 'general',
    isPinned: body.isPinned,
  });
  return json({ ok: true, post }, 201);
};

export const PUT: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const body = await readJsonBody<{ id: string; action?: 'like' }>(ctx.request);
  if (!body.id) return errorJson('Missing post id', 400);
  const likes = await ServerStore.likePost(ctx.locals.env, body.id);
  return json({ ok: true, likes });
};

export const DELETE: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;

  const id = ctx.url.searchParams.get('id');
  if (!id) return errorJson('Missing post id', 400);
  await ServerStore.deletePost(ctx.locals.env, id, user.email || user.id);
  return json({ ok: true });
};
