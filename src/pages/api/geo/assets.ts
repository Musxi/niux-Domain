import type { APIRoute } from 'astro';
import { generateGeoAssetBundle } from '../../../lib/geo/assets';
import { assertCsrf, errorJson, json, readJsonBody, requireAuth } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const body = await readJsonBody<{
    action?: 'generate' | 'publish';
    domain?: string;
    siteTitle?: string;
    description?: string;
    crawlerPolicy?: Record<string, boolean>;
    indexNowKey?: string;
    language?: 'zh' | 'en';
    bundle?: {
      llmsTxt?: string;
      llmsFullTxt?: string;
      robotsTxt?: string;
      schemaJsonLd?: string;
      sitemapXml?: string;
      indexNowKey?: string;
    };
  }>(ctx.request);

  const action = body.action === 'publish' ? 'publish' : 'generate';
  const domain = (body.domain || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');

  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
    return errorJson('请输入有效的域名（例如 mycool.niux.com）。', 400);
  }

  const env = ctx.locals.env;
  const config = await ServerStore.getConfig(env);

  if (action === 'generate') {
    const spend = await ServerStore.consumeGeoCredits(
      env,
      user,
      'assetGenerate',
      domain,
      `生成全套 GEO/SEO 资产包 (${domain})`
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

    const existingHosted = await ServerStore.getHostedGeoAssetByDomain(env, domain);
    const bundle = generateGeoAssetBundle({
      domain,
      siteTitle: body.siteTitle,
      description: body.description,
      crawlerPolicy: body.crawlerPolicy || existingHosted?.crawlerPolicy,
      indexNowKey: body.indexNowKey || existingHosted?.indexNowKey,
      language: body.language || 'zh',
    });

    return json({
      ok: true,
      action: 'generate',
      domain,
      bundle,
      wallet: spend.wallet,
      ledgerEntry: spend.ledgerEntry,
    });
  }

  // action === 'publish' -> Native Edge Hosting (must own NIUX subdomain + respect tier quota)
  const [domains, wallet, existingHosted] = await Promise.all([
    ServerStore.getDomains(env),
    ServerStore.getUserGeoWallet(env, user),
    ServerStore.getHostedGeoAssetByDomain(env, domain),
  ]);

  const owned = domains.find(
    (d) =>
      d.fullAddress.toLowerCase() === domain &&
      (d.ownerId === user.id || user.role === 'admin') &&
      !d.allowRegistration
  );
  if (!owned) {
    return errorJson(
      '原生边缘托管仅支持您名下已注册的 NIUX 二级域名；外部域名可使用「复制 / 下载」自行部署到源站根目录。',
      403
    );
  }

  const tierCfg = config.geoConfig.tiers[wallet.tier] || config.geoConfig.tiers.free;
  const isUpdatingExisting = Boolean(existingHosted && existingHosted.ownerId === user.id);
  const canHostWithPermanentCredits = wallet.permanentPoints > 0 && tierCfg.maxHostedDomains === 0;
  const effectiveMax = canHostWithPermanentCredits ? 1 : tierCfg.maxHostedDomains;

  if (!isUpdatingExisting && effectiveMax !== -1 && wallet.hostedDomainsCount >= effectiveMax) {
    return json(
      {
        error: `当前「${tierCfg.nameZh}」支持最多 ${effectiveMax} 个站内边缘托管域名，请升级至 Pro / GEO Growth 或购入积分包解锁。`,
        code: 'TIER_LIMIT_REACHED',
      },
      403
    );
  }

  const spend = await ServerStore.consumeGeoCredits(
    env,
    user,
    'edgePublish',
    domain,
    `发布站内边缘托管资产 (${domain})`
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

  const fallbackBundle = generateGeoAssetBundle({
    domain,
    siteTitle: body.siteTitle || `${domain} — Official Portal`,
    description: body.description || owned.description,
    crawlerPolicy: body.crawlerPolicy || existingHosted?.crawlerPolicy,
    indexNowKey: body.indexNowKey || body.bundle?.indexNowKey || existingHosted?.indexNowKey,
    language: body.language || 'zh',
  });

  const saved = await ServerStore.saveHostedGeoAsset(env, {
    domain,
    ownerId: user.id,
    llmsTxt: (body.bundle?.llmsTxt || fallbackBundle.llmsTxt).slice(0, 64000),
    llmsFullTxt: (body.bundle?.llmsFullTxt || fallbackBundle.llmsFullTxt).slice(0, 128000),
    robotsTxt: (body.bundle?.robotsTxt || fallbackBundle.robotsTxt).slice(0, 16000),
    schemaJsonLd: (body.bundle?.schemaJsonLd || fallbackBundle.schemaJsonLd).slice(0, 32000),
    sitemapXml: (body.bundle?.sitemapXml || fallbackBundle.sitemapXml).slice(0, 64000),
    indexNowKey: (body.bundle?.indexNowKey || fallbackBundle.indexNowKey).replace(/[^a-zA-Z0-9-]/g, '').slice(0, 64),
    crawlerPolicy: body.crawlerPolicy || fallbackBundle.crawlerPolicy,
    isActive: true,
  });

  await ServerStore.logAudit(
    env,
    'GEO Edge Publish',
    user.email || user.id,
    'success',
    `Published hosted GEO assets v${saved.version} for ${domain}`
  );

  const previewUrls = {
    llmsTxt: `/edge-assets/${encodeURIComponent(domain)}/llms.txt`,
    llmsFullTxt: `/edge-assets/${encodeURIComponent(domain)}/llms-full.txt`,
    robotsTxt: `/edge-assets/${encodeURIComponent(domain)}/robots.txt`,
    sitemapXml: `/edge-assets/${encodeURIComponent(domain)}/sitemap.xml`,
    schemaJson: `/edge-assets/${encodeURIComponent(domain)}/schema.json`,
    indexNowKeyFile: `/edge-assets/${encodeURIComponent(domain)}/${encodeURIComponent(saved.indexNowKey)}.txt`,
  };

  return json({
    ok: true,
    action: 'publish',
    asset: saved,
    previewUrls,
    liftHint: {
      unlockedEngines: ['ChatGPT Search', 'Perplexity', 'DeepSeek', 'Kimi', '豆包', '百度'],
      estimatedScoreLift: '+25 ~ +42',
    },
    wallet: spend.wallet,
    ledgerEntry: spend.ledgerEntry,
  });
};
