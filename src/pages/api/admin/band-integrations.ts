import type { APIRoute } from 'astro';
import { FEED_SITE_ID_HINT, InvalidFeedSiteId } from '../../../lib/bandFeedSite';
import { runBandAuthSelfCheck } from '../../../lib/server/bandAuth';
import {
  getBandAuthSettings,
  getBandFeedSettings,
  saveBandAuthSettings,
  saveBandFeedSettings,
  toPublicBandAuthConfig,
  toPublicBandFeedConfig,
} from '../../../lib/server/bandConfig';
import { bandFeedChatCompletion, runBandFeedSelfCheck } from '../../../lib/server/bandFeed';
import { assertCsrf, errorJson, json, readJsonBody, requireAdmin } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

export const GET: APIRoute = async (ctx) => {
  const { response } = requireAdmin(ctx);
  if (response) return response;

  const [authSettings, feedSettings] = await Promise.all([
    getBandAuthSettings(ctx.locals.env, ctx.locals.origin),
    getBandFeedSettings(ctx.locals.env),
  ]);

  return json({
    bandAuth: toPublicBandAuthConfig(authSettings),
    bandFeed: toPublicBandFeedConfig(feedSettings, ctx.locals.env, ctx.locals.origin),
  });
};

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAdmin(ctx);
  if (response) return response;
  if (!user) return errorJson('Unauthorized', 401);

  const body = await readJsonBody<Record<string, any>>(ctx.request);
  const action = String(body.action || '').trim();

  if (action === 'save_auth') {
    const saved = await saveBandAuthSettings(
      ctx.locals.env,
      {
        issuer: typeof body.issuer === 'string' ? body.issuer : undefined,
        clientId: typeof body.clientId === 'string' ? body.clientId : undefined,
        clientSecret: typeof body.clientSecret === 'string' ? body.clientSecret : undefined,
        canonicalOrigin: typeof body.canonicalOrigin === 'string' ? body.canonicalOrigin : undefined,
        adminSubs: typeof body.adminSubs === 'string' ? body.adminSubs : undefined,
        loginMode: body.loginMode === 'oidc' ? 'oidc' : body.loginMode === 'headless' ? 'headless' : undefined,
        transportMode:
          body.transportMode === 'auto' || body.transportMode === 'proxy' || body.transportMode === 'direct'
            ? body.transportMode
            : undefined,
      },
      ctx.locals.origin
    );
    await ServerStore.logAudit(
      ctx.locals.env,
      'Update Band Auth Config',
      user.email,
      'success',
      `Updated Band Auth issuer (${saved.issuer || 'unset'}) & mode (${saved.loginMode})`
    );
    return json({ ok: true, bandAuth: toPublicBandAuthConfig(saved) });
  }

  if (action === 'save_feed') {
    if (body.siteId !== undefined && typeof body.siteId !== 'string') {
      return errorJson(FEED_SITE_ID_HINT, 400);
    }
    let saved;
    try {
      saved = await saveBandFeedSettings(ctx.locals.env, {
        baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : undefined,
        siteId: body.siteId,
        token: typeof body.token === 'string' ? body.token : undefined,
        webhookSecret: typeof body.webhookSecret === 'string' ? body.webhookSecret : undefined,
        aiEnabled: typeof body.aiEnabled === 'boolean' ? body.aiEnabled : undefined,
      });
    } catch (err) {
      if (err instanceof InvalidFeedSiteId) return errorJson(err.message, 400);
      throw err;
    }
    await ServerStore.logAudit(
      ctx.locals.env,
      'Update Band Feed Config',
      user.email,
      'success',
      `Updated Band Feed siteId=${saved.siteId}`
    );
    return json({ ok: true, bandFeed: toPublicBandFeedConfig(saved, ctx.locals.env, ctx.locals.origin) });
  }

  if (action === 'check_auth') {
    const result = await runBandAuthSelfCheck(ctx.locals.env, ctx.locals.origin);
    return json({ result });
  }

  if (action === 'check_feed') {
    const result = await runBandFeedSelfCheck(ctx.locals.env);
    return json({ result });
  }

  if (action === 'test_ai') {
    try {
      const completion = await bandFeedChatCompletion(ctx.locals.env, {
        modelGroup: 'text.fast',
        messages: [
          { role: 'system', content: 'You are a concise assistant. Reply with one short JSON object: {"status":"ok","reply":"..."}' },
          { role: 'user', content: 'Say hello to NiuX platform in Chinese.' },
        ],
        maxTokens: 120,
        jsonMode: true,
      });
      return json({ ok: true, ...completion });
    } catch (err: any) {
      return errorJson(err?.message || 'Band Feed AI test failed', 502);
    }
  }

  return errorJson('Unsupported action', 400);
};
