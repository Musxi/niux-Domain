import type { APIRoute } from 'astro';
import { json, requireAdmin } from '../../../../lib/server/http';
import { ServerStore } from '../../../../lib/server/store';

export const GET: APIRoute = async (ctx) => {
  const { response } = requireAdmin(ctx);
  if (response) return response;

  const [config, overview] = await Promise.all([
    ServerStore.getConfig(ctx.locals.env),
    ServerStore.getAdminGeoOverview(ctx.locals.env),
  ]);

  return json({
    ok: true,
    geoConfig: config.geoConfig,
    ...overview,
  });
};
