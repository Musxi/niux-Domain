import type { APIRoute } from 'astro';
import { assertCsrf, isValidCronBearer, json, requireAdmin } from '../../../lib/server/http';
import { contentSchema, publishContent } from '../../../lib/server/siteContent';
import { getOssHomeData } from '../../../lib/server/ossStore';

export const POST: APIRoute = async ctx => {
  const env = ctx.locals.env;
  if (!isValidCronBearer(ctx.request, env)) {
    const denied = requireAdmin(ctx).response || assertCsrf(ctx);
    if (denied) return denied;
  }
  const raw = await ctx.request.text();
  if (new TextEncoder().encode(raw).length > 900000) return json({ok:false, code:'CONTENT_TOO_LARGE'},413);
  const parsed = contentSchema.safeParse(await Promise.resolve().then(() => JSON.parse(raw)).catch(() => null));
  if (!parsed.success) return json({ok:false, code:'INVALID_CONTENT', fields:parsed.error.issues.map(i => i.path)},400);
  const input = parsed.data;
  try {
    const catalog = await getOssHomeData(env);
    if (env.DB && catalog.projectsSource !== 'd1') return json({ok:false,code:'CATALOG_UNAVAILABLE'},503);
    const active = new Set(catalog.projects.map(p => p.slug));
    const unknown = [...input.projects.map(p => p.slug), ...(input.picks ?? [])].filter(s => !active.has(s));
    if (unknown.length) return json({ok:false,code:'UNKNOWN_PROJECT',unknown},400);
    if (!await publishContent(env, input)) return json({ok:false,code:'REVISION_CONFLICT'},409);
    return json({ok:true,revision:input.revision, projects:input.projects.length, guides:input.zh.guides.length});
  } catch (error) {
    console.error('[site-content] publish failed', error);
    return json({ok:false,code:'CONTENT_WRITE_FAILED'},503);
  }
};
