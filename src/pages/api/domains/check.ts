import type { APIRoute } from 'astro';
import { errorJson, json } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

export const GET: APIRoute = async ({ url, locals }) => {
  const name = (url.searchParams.get('name') || url.searchParams.get('q') || '').trim();
  const suffix = (url.searchParams.get('suffix') || '').trim() || undefined;
  if (!name) return errorJson('Missing domain name query parameter.', 400);

  const result = await ServerStore.checkDomainAvailability(locals.env, name, suffix);
  return json(result);
};
