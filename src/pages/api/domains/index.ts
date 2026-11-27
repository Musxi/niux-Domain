import type { APIRoute } from 'astro';
import { assertCsrf, errorJson, json, readJsonBody, requireAdmin } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

export const GET: APIRoute = async ({ url, locals }) => {
  const ownerId = url.searchParams.get('ownerId') || undefined;
  const premiumOnly = url.searchParams.get('premium') === 'true';
  const marketplaceOnly = url.searchParams.get('marketplace') === 'true';
  const idOrAddr = url.searchParams.get('address') || url.searchParams.get('id');
  const caller = locals.user;
  const isAdmin = caller?.role === 'admin';

  if (ownerId) {
    if (!caller) return errorJson('Unauthorized. Please sign in first.', 401);
    if (!isAdmin && caller.id !== ownerId) {
      return errorJson('Forbidden. Cannot inspect another user\'s domains.', 403);
    }
  }

  if (idOrAddr) {
    const item = await ServerStore.getDomainByIdOrAddress(locals.env, idOrAddr);
    if (!item) return errorJson('Domain not found', 404);
    const isOwner = Boolean(caller && item.ownerId && caller.id === item.ownerId);
    const isPublic = item.status === 'available' || Boolean(item.isMarketplaceListed);
    if (!isAdmin && !isOwner && !isPublic) {
      return errorJson('Domain not found', 404);
    }
    if (!isAdmin && !isOwner) {
      const { ownerId: _hidden, ...publicItem } = item;
      return json(publicItem);
    }
    return json(item);
  }

  const allDomains = await ServerStore.getDomains(locals.env, { ownerId, premiumOnly, marketplaceOnly });
  if (isAdmin || ownerId) {
    return json({ domains: allDomains });
  }

  const publicDomains = allDomains
    .filter((d) => d.status === 'available' || Boolean(d.isMarketplaceListed))
    .map(({ ownerId: _hidden, ...rest }) => rest);
  return json({ domains: publicDomains });
};

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;

  try {
    const body = await readJsonBody(ctx.request);
    const saved = await ServerStore.upsertMarketplaceDomain(ctx.locals.env, body, user.email || user.id);
    return json({ ok: true, domain: saved }, 201);
  } catch (err: any) {
    return errorJson(err?.message || 'Failed to save domain listing', 400);
  }
};

export const PUT: APIRoute = async (ctx) => POST(ctx);

export const DELETE: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;

  const id = ctx.url.searchParams.get('id');
  if (!id) return errorJson('Missing domain id', 400);
  await ServerStore.deleteMarketplaceDomain(ctx.locals.env, id, user.email || user.id);
  return json({ ok: true });
};
