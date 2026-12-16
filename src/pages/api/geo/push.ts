import type { APIRoute } from 'astro';
import type { GeoPushChannel, GeoPushLog } from '../../../types';
import { validateAndNormalizeTargetUrl } from '../../../lib/geo/engine';
import { dispatchBaiduPush, precheckIndexNowKey, dispatchSitemapPing } from '../../../lib/geo/probe';
import { assertCsrf, errorJson, json, readJsonBody, requireAuth } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';
import { compensateGeoFailure } from './visibility-check';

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

  if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.domain !== 'string' ||
      (body.channel !== undefined && typeof body.channel !== 'string') ||
      (body.indexNowKey !== undefined && typeof body.indexNowKey !== 'string') ||
      (body.baiduToken !== undefined && typeof body.baiduToken !== 'string')) {
    return errorJson('请检查推送渠道、域名和密钥参数。', 400);
  }
  if (body.urls !== undefined && (!Array.isArray(body.urls) || body.urls.length > 20 ||
      body.urls.some((url) => typeof url !== 'string' || !url.trim()))) {
    return errorJson('请提供有效的推送 URL 列表，每次最多 20 条。', 400);
  }
  const channel = body.channel ?? 'indexnow';
  if (!['indexnow', 'sitemap', 'baidu'].includes(channel)) return errorJson('不支持的推送渠道。', 400);
  const domain = body.domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');

  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
    return errorJson('请提供有效的主域名。', 400);
  }

  const domainCheck = validateAndNormalizeTargetUrl(`https://${domain}`);
  if (!domainCheck.ok || domainCheck.hostname !== domain) {
    return errorJson(domainCheck.ok ? '请提供有效的主域名。' : domainCheck.error, 400);
  }

  const rawCustomKey = body.indexNowKey?.trim() ?? '';
  const baiduToken = body.baiduToken?.trim() ?? '';
  if (channel === 'indexnow' && rawCustomKey) {
    const cleanedKey = rawCustomKey.replace(/[^a-zA-Z0-9-]/g, '');
    if (cleanedKey !== rawCustomKey || cleanedKey.length < 8 || cleanedKey.length > 128) {
      return errorJson('自定义 IndexNow Key 仅支持 8–128 位字母、数字与连字符 (-)。', 400);
    }
  }

  const rawUrls = body.urls?.length ? body.urls : [`https://${domain}/`];
  const validUrls: string[] = [];
  for (const item of rawUrls) {
    const check = validateAndNormalizeTargetUrl(item);
    if (!check.ok) {
      return errorJson(`推送 URL 无效：${check.error}`, 400);
    }
    if (check.hostname !== domain) {
      return errorJson(`所有推送 URL 必须归属于目标域名 ${domain}。`, 400);
    }
    validUrls.push(check.normalizedUrl);
  }

  if (channel === 'baidu' && (baiduToken.length < 6 || /[\uD800-\uDFFF]/u.test(baiduToken))) {
    return errorJson('百度主动推送需要填写您在百度搜索资源平台获取的免费 Token（仅实时透传，平台不保存）。', 400);
  }

  const env = ctx.locals.env;
  let config, wallet;
  try {
    [config, wallet] = await Promise.all([
      ServerStore.getConfig(env),
      ServerStore.getUserGeoWallet(env, user),
    ]);
  } catch (err) {
    console.error('GEO push preflight failed', err);
    return errorJson('暂时无法读取推送配置或积分，本次未扣积分。', 503);
  }
  if (!config.geoConfig.enabled && user.role !== 'admin') {
    return errorJson('GEO / SEO 服务当前已暂停维护。', 503);
  }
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

  const cost = config.geoConfig.actionCosts.pushSubmit;
  if (wallet.totalPoints < cost) {
    return json({ error: `积分不足，本次操作需要 ${cost} 积分。`, code: 'INSUFFICIENT_CREDITS', required: cost, available: wallet.totalPoints }, 402);
  }
  const { timeoutMs, maxRedirects } = config.geoConfig.probeLimits;
  let effectiveKey = rawCustomKey;
  let dispatch: () => ReturnType<typeof dispatchBaiduPush>;
  try {
    if (channel === 'baidu') {
      dispatch = () => dispatchBaiduPush({ site: domain, token: baiduToken, urls: validUrls, timeoutMs });
    } else {
      const hosted = channel === 'sitemap' || !effectiveKey
        ? await ServerStore.getHostedGeoAssetByDomain(env, domain)
        : null;
      const activeHosted = hosted?.isActive && hosted.ownerId === user.id ? hosted : null;
      if (channel === 'indexnow') {
        effectiveKey ||= activeHosted?.indexNowKey || '';
        if (!effectiveKey) {
          return errorJson('请先部署 IndexNow 密钥文件，并填写该域名的密钥。本次未扣积分。', 400);
        }
        const prepared = await precheckIndexNowKey({ host: domain, key: effectiveKey, urls: validUrls, timeoutMs, maxRedirects });
        if (!('submit' in prepared)) {
          return json({ error: `${prepared.responseSnippet}本次未扣积分。`, code: 'INDEXNOW_KEY_UNVERIFIED' }, 422);
        }
        dispatch = prepared.submit;
      } else {
        dispatch = () => dispatchSitemapPing({
          domain, urls: validUrls, hasHostedAssets: Boolean(activeHosted),
          hostedSitemapXml: activeHosted?.sitemapXml, hostedRobotsTxt: activeHosted?.robotsTxt, timeoutMs, maxRedirects,
        });
      }
    }
  } catch (err) {
    console.error('GEO push verification failed', err);
    return errorJson('暂时无法核验推送所需数据，本次未扣积分。', 503);
  }
  const channelLabel = channel === 'baidu' ? '百度站长主动推送' : channel === 'sitemap' ? '站点地图检查' : 'IndexNow 推送';

  const spend = await ServerStore.consumeGeoCredits(
    env,
    user,
    'pushSubmit',
    domain,
    `${channelLabel} (${domain})`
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

  let result;
  try {
    result = await dispatch();
  } catch {
    // A transport error may contain the upstream URL and a private token.
    console.error('GEO push dispatch failed', channel, spend.ledgerEntry.id);
    return json(await compensateGeoFailure(env, user, spend, domain, 'GEO_PUSH_ERROR', '推送执行异常。'), 500);
  }

  // Preserve a structured upstream receipt, including failed submissions. Never resubmit on a log error.
  const failure = result.status === 'failed'
    ? await compensateGeoFailure(env, user, spend, domain, 'GEO_PUSH_FAILED', '推送未成功。')
    : null;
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
    responseSnippet: failure ? `${result.responseSnippet} ${failure.error}` : result.responseSnippet,
    creditsSpent: failure?.refunded ? 0 : spend.cost,
    createdAt: new Date().toISOString(),
  };

  await ServerStore.saveGeoPushLog(env, logEntry)
    .catch((err) => console.warn('GEO push history unavailable', logEntry.id, err));
  await ServerStore.logAudit(
    env,
    'GEO Push Submit',
    user.email || user.id,
    result.status === 'failed' ? 'warning' : 'success',
    `${channel} -> ${domain} (${validUrls.length} URLs, HTTP ${result.httpStatus})`
  ).catch((err) => console.warn('GEO push audit unavailable', logEntry.id, err));

  return json({
    ok: true,
    log: logEntry,
    indexNowKey: channel === 'indexnow' ? effectiveKey : undefined,
    wallet: spend.wallet,
    ledgerEntry: spend.ledgerEntry,
    ...failure,
  });
};
