import type { APIRoute } from 'astro';
import type { DomainExpiryMode } from '../../../types';
import { assertCsrf, errorJson, json, readJsonBody, requireAdmin } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

export const GET: APIRoute = async (ctx) => {
  const previewMode = ctx.url.searchParams.get('previewLifecycleSwitch');
  if (previewMode !== null) {
    const { response } = requireAdmin(ctx);
    if (response) return response;

    if (
      previewMode !== 'manual_renew' &&
      previewMode !== 'auto_active' &&
      previewMode !== 'never_expire'
    ) {
      return errorJson('Invalid target lifecycle mode.', 400);
    }

    const preview = await ServerStore.previewLifecycleModeSwitch(
      ctx.locals.env,
      previewMode as DomainExpiryMode
    );
    return json(preview);
  }

  const config = await ServerStore.getConfig(ctx.locals.env);
  return json(config);
};

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;

  try {
    const body = await readJsonBody(ctx.request);
    const { config, switchedLifecycleAffectedCount } = await ServerStore.saveConfigWithMeta(
      ctx.locals.env,
      body,
      user.email || user.id
    );
    return json({
      ok: true,
      config,
      ...(switchedLifecycleAffectedCount !== undefined
        ? { switchedLifecycleAffectedCount }
        : {}),
    });
  } catch (err: any) {
    return errorJson(err?.message || 'Failed to save system config.', 400);
  }
};
