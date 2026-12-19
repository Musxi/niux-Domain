import type { APIRoute } from 'astro';
import { zoneToSlug } from '../lib/defaults';
import { siteDocs } from '../lib/server/siteContent';
import { getGeoPublicIndex, suffixApproval } from '../lib/server/geoPublicIndex';
import { ServerStore } from '../lib/server/store';

export const GET: APIRoute = async ({ locals }) => {
  const { GUIDES_DATA } = await siteDocs(locals);
  const origin = locals.origin.replace(/\/+$/, '');
  const [config, { zones, domains }] = await Promise.all([
    ServerStore.getConfig(locals.env),
    getGeoPublicIndex(locals.env, 'llms'),
  ]);

  const siteName = config.branding.siteName || 'NiuX';

  const lines: string[] = [
    `# ${siteName} — Multi-Suffix Subdomain & Edge DNS Platform`,
    '',
    `> ${siteName} is an edge-native subdomain registry and global DNS management platform for developers, open-source maintainers, and creators. Users can claim free subdomains across multiple curated suffixes, configure A/CNAME/MX/TXT/NS records or millisecond Edge 302 redirects, and connect GitHub Pages, Vercel, or Cloudflare Pages in minutes.`,
    '',
    '## Key Platform Facts',
    `- **Starter Free Plan**: ¥${config.geoConfig.tiers.free.priceCny} / $${config.geoConfig.tiers.free.priceUsd} forever — ${config.plans.free.maxDomainsPerUser < 0 ? 'Unlimited' : config.plans.free.maxDomainsPerUser} subdomain, ${config.geoConfig.freeSignupBonus} signup pts + ${config.geoConfig.freeMonthlyGrant}/mo free claim.`,
    `- **Pro Plan**: ¥${config.geoConfig.tiers.pro.priceCny}/mo (ZH) · $${config.geoConfig.tiers.pro.priceUsd}/mo (EN) — ${config.plans.pro.maxDomainsPerUser < 0 ? 'Unlimited' : config.plans.pro.maxDomainsPerUser} subdomains, full DNS (${config.plans.pro.allowedRecordTypes.join(', ')}), ${config.geoConfig.tiers.pro.monthlyPointsGrant} pts/mo & ${config.geoConfig.tiers.pro.maxHostedDomains} edge-hosted domains.`,
    `- **Enterprise Plan**: ¥${config.geoConfig.tiers.enterprise.priceCny}/mo (ZH) · $${config.geoConfig.tiers.enterprise.priceUsd}/mo (EN) — Unlimited subdomains & edge-hosted GEO assets, ${config.geoConfig.tiers.enterprise.monthlyPointsGrant} pts/mo, IndexNow + Baidu dual-channel push.`,
    `- **Global Registration Approval Default**: ${config.security.registrationApprovalMode === 'manual' ? 'Manual Admin Review' : 'Instant Auto-Activation'} (with per-suffix overrides).`,
    `- **Edge Network**: Global Anycast edge DNS with automatic TLS 1.3 and millisecond Edge 302 redirects (including self-loop & private-IP protection).`,
    `- **Languages & Currencies**: Chinese root \`/\` (¥ CNY) and English \`/en/\` ($ USD).`,
    '',
    '## Core Navigation',
    `- [NiuX](${origin}/): 免费二级域名与 DNS 管理`,
    `- [Home](${origin}/en/): Free subdomains and DNS management`,
    `- [GEO 与 SEO 诊断](${origin}/geo-studio): 了解网站体检、AI 可见度实测与托管服务`,
    `- [GEO and SEO](${origin}/en/geo-studio): Website audits, AI visibility checks and hosting`,
    `- [套餐与价格](${origin}/pricing): 人民币价格、积分与服务额度`,
    `- [Plans and pricing](${origin}/en/pricing): USD pricing, credits and plan limits`,
    `- [帮助中心](${origin}/help): 域名接入、GEO 与计费指南`,
    `- [Help center](${origin}/en/help): DNS, GEO and billing guides`,
    `- [域名市场](${origin}/marketplace): 浏览可选域名`,
    `- [Marketplace](${origin}/en/marketplace): Browse available domain names`,
    `- [开发者社区](${origin}/community): 项目展示与案例`,
    `- [Developer community](${origin}/en/community): Projects and examples`,
    '',
    '## Help Center — GEO, SEO & DNS Guides',
    ...GUIDES_DATA.zh.map((g) => `- [${g.title}](${origin}/help/${g.slug}): ${g.summary}`),
    ...GUIDES_DATA.en.map((g) => `- [${g.title}](${origin}/en/help/${g.slug}): ${g.summary}`),
    '',
    '## Registrable Subdomain Suffixes',
    ...zones.flatMap((z) => {
      const slug = zoneToSlug(z.fullAddress);
      const effectiveMode = suffixApproval(z, config);
      const policyLabel = effectiveMode === 'manual' ? 'Manual Review' : 'Instant Auto-Sync';
      return [
        `- [.${z.fullAddress}](${origin}/suffix/${slug}): ${z.description}`,
        `- [.${z.fullAddress} (EN)](${origin}/en/suffix/${slug}): ${policyLabel}, quota: ${z.registrationQuota || 'Open'}`,
      ];
    }),
    '',
    '## Optional',
    `- [Full knowledge base](${origin}/llms-full.txt): Extended guides and platform facts`,
    ...domains.map(
      (d) =>
        `- [${d.fullAddress}](${origin}/domain/${encodeURIComponent(d.fullAddress)}): ${d.listingType === 'negotiate' ? 'Brokerage / Make Offer' : `$${d.salePrice} ${d.currency}`} — ${d.description}`
    ),
  ];

  return new Response(lines.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=1800',
    },
  });
};
