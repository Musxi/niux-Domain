import type { APIRoute } from 'astro';
import type { GeoPushChannel, GeoPushLog } from '../../../types';
import { generateIndexNowKey } from '../../../lib/geo/assets';
import { validateAndNormalizeTargetUrl } from '../../../lib/geo/engine';
import { dispatchBaiduPush, dispatchIndexNowPush, dispatchSitemapPing } from '../../../lib/geo/probe';
import { assertCsrf, errorJson, json, readJsonBody, requireAuth } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const body = await readJsonBody<{
    channel?: GeoPushChannel;
    domain?: string;
    urls?: string[];
    indexNowKey?: string;
    baiduToken?: string;
  }>(ctx.request);

  const channel: GeoPushChannel =
    body.channel === 'baidu' ? 'baidu' : body.channel === 'sitemap' ? 'sitemap' : 'indexnow';
  const domain = (body.domain || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');

  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
    return errorJson('请提供有效的主域名。', 400);
  }

  const rawUrls = Array.isArray(body.urls) && body.urls.length > 0 ? body.urls : [`https://${domain}/`];
  const validUrls: string[] = [];
  for (const item of rawUrls.slice(0, 20)) {
    const check = validateAndNormalizeTargetUrl(String(item || '').trim());
    if (!check.ok) {
      return errorJson(`推送 URL 无效：${check.error}`, 400);
    }
    if (check.hostname !== domain) {
      return errorJson(`所有推送 URL 必须归属于目标域名 ${domain}。`, 400);
    }
    validUrls.push(check.normalizedUrl);
  }

  if (channel === 'baidu' && (!body.baiduToken || body.baiduToken.trim().length < 6)) {
    return errorJson('百度主动推送需要填写您在百度搜索资源平台获取的免费 Token（仅实时透传，平台不保存）。', 400);
  }

  const env = ctx.locals.env;
  const [config, wallet] = await Promise.all([
    ServerStore.getConfig(env),
    ServerStore.getUserGeoWallet(env, user),
  ]);
  const tierCfg = config.geoConfig.tiers[wallet.tier] || config.geoConfig.tiers.free;
  const hasPermanentPack = wallet.permanentPoints > 0;

  if (channel === 'indexnow' && !tierCfg.allowIndexNow && !hasPermanentPack) {
    return json(
      {
        error: 'IndexNow 海外加速推送需 Pro 及以上方案或任意永久积分加油包解锁。',
        code: 'TIER_LIMIT_REACHED',
      },
      403
    );
  }
  if (channel === 'baidu' && !tierCfg.allowBaiduPush && !hasPermanentPack) {
    return json(
      {
        error: '百度站长主动推送通道需 Pro/企业版或永久积分加油包解锁。',
        code: 'TIER_LIMIT_REACHED',
      },
      403
    );
  }

  const channelLabel =
    channel === 'baidu' ? '百度站长' : channel === 'sitemap' ? '全站地图唤醒' : 'IndexNow 海外引擎';

  const spend = await ServerStore.consumeGeoCredits(
    env,
    user,
    'pushSubmit',
    domain,
    `${channelLabel}主动推送 ${validUrls.length} 条页面 (${domain})`
  );
  if (!spend.ok) {
    return json(
      {
        error: spend.error,
        code: 'INSUFFICIENT_CREDITS',
        required: spend.required,
        available: spend.available,
      },
      402
    );
  }

  const hosted = await ServerStore.getHostedGeoAssetByDomain(env, domain);
  const effectiveKey = (body.indexNowKey || hosted?.indexNowKey || generateIndexNowKey(domain))
    .replace(/[^a-zA-Z0-9-]/g, '')
    .slice(0, 64);

  const result =
    channel === 'baidu'
      ? await dispatchBaiduPush({
          site: domain,
          token: (body.baiduToken || '').trim(),
          urls: validUrls,
          timeoutMs: config.geoConfig.probeLimits.timeoutMs,
        })
      : channel === 'sitemap'
        ? await dispatchSitemapPing({
            domain,
            urls: validUrls,
            hasHostedAssets: Boolean(hosted?.isActive),
            timeoutMs: config.geoConfig.probeLimits.timeoutMs,
          })
        : await dispatchIndexNowPush({
            host: domain,
            key: effectiveKey,
            keyLocation: `https://${domain}/${effectiveKey}.txt`,
            urls: validUrls,
            timeoutMs: config.geoConfig.probeLimits.timeoutMs,
          });

  const logEntry: GeoPushLog = {
    id: `geo_push_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ownerId: user.id,
    domain,
    channel,
    urlsCount: validUrls.length,
    urls: validUrls,
    httpStatus: result.httpStatus,
    latencyMs: result.latencyMs,
    status: result.status,
    responseSnippet: result.responseSnippet,
    creditsSpent: spend.cost,
    createdAt: new Date().toISOString(),
  };

  await ServerStore.saveGeoPushLog(env, logEntry);
  await ServerStore.logAudit(
    env,
    'GEO Push Submit',
    user.email || user.id,
    result.status === 'failed' ? 'warning' : 'success',
    `${channel} -> ${domain} (${validUrls.length} URLs, HTTP ${result.httpStatus})`
  );

  return json({
    ok: true,
    log: logEntry,
    indexNowKey: channel === 'indexnow' ? effectiveKey : undefined,
    wallet: spend.wallet,
    ledgerEntry: spend.ledgerEntry,
  });
};
