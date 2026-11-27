import type { APIRoute } from 'astro';
import { resolveEffectiveApprovalPolicy, zoneToSlug } from '../lib/defaults';
import { GUIDES_DATA } from '../lib/guides';
import { ServerStore } from '../lib/server/store';

export const GET: APIRoute = async ({ locals }) => {
  const origin = locals.origin.replace(/\/+$/, '');
  const [config, zones, domains] = await Promise.all([
    ServerStore.getConfig(locals.env),
    ServerStore.getZones(locals.env),
    ServerStore.getDomains(locals.env, { marketplaceOnly: true }),
  ]);

  const activeZones = zones.filter((z) => z.allowRegistration);
  const availMarket = domains.filter((d) => d.status === 'available');
  const siteName = config.branding.siteName || 'NIUX';

  const lines: string[] = [
    `# ${siteName} — Multi-Suffix Subdomain & Edge DNS Platform`,
    '',
    `> ${siteName} is an edge-native subdomain registry and global DNS management platform for developers, open-source maintainers, and creators. Users can claim free subdomains across multiple curated suffixes, configure A/CNAME/MX/TXT/NS records or millisecond Edge 302 redirects, and connect GitHub Pages, Vercel, or Cloudflare Pages in minutes.`,
    '',
    '## Key Platform Facts',
    `- **Starter Free Plan**: ¥${config.geoConfig.tiers.free.priceCny} / $${config.geoConfig.tiers.free.priceUsd} forever — ${config.plans.free.maxDomainsPerUser < 0 ? 'Unlimited' : config.plans.free.maxDomainsPerUser} subdomain, ${config.geoConfig.freeSignupBonus} signup GEO pts + ${config.geoConfig.freeMonthlyGrant}/mo free claim.`,
    `- **Pro Plan**: ¥${config.geoConfig.tiers.pro.priceCny}/mo (ZH) · $${config.geoConfig.tiers.pro.priceUsd}/mo (EN) — ${config.plans.pro.maxDomainsPerUser < 0 ? 'Unlimited' : config.plans.pro.maxDomainsPerUser} subdomains, full DNS (${config.plans.pro.allowedRecordTypes.join(', ')}), ${config.geoConfig.tiers.pro.monthlyPointsGrant} GEO pts/mo & ${config.geoConfig.tiers.pro.maxHostedDomains} edge-hosted domains.`,
    `- **Enterprise Plan**: ¥${config.geoConfig.tiers.enterprise.priceCny}/mo (ZH) · $${config.geoConfig.tiers.enterprise.priceUsd}/mo (EN) — Unlimited subdomains & edge-hosted GEO assets, ${config.geoConfig.tiers.enterprise.monthlyPointsGrant} GEO pts/mo, IndexNow + Baidu dual-channel push.`,
    `- **Global Registration Approval Default**: ${config.security.registrationApprovalMode === 'manual' ? 'Manual Admin Review' : 'Instant Auto-Activation'} (with per-suffix overrides).`,
    `- **Edge Network**: Global Anycast edge DNS with automatic TLS 1.3 and millisecond Edge 302 redirects (including self-loop & private-IP protection).`,
    `- **Languages & Currencies**: Chinese root \`/\` (¥ CNY) and English \`/en/\` ($ USD).`,
    '',
    '## Registrable Subdomain Suffixes',
    ...activeZones.map((z) => {
      const slug = zoneToSlug(z.fullAddress);
      const { effectiveMode } = resolveEffectiveApprovalPolicy(z.fullAddress, config, zones);
      const policyLabel = effectiveMode === 'manual' ? 'Manual Review' : 'Instant Auto-Sync';
      return `- [.${z.fullAddress}](${origin}/suffix/${slug}) ([EN](${origin}/en/suffix/${slug})): ${z.description} (Policy: ${policyLabel}, Quota: ${z.registrationQuota || 'Open'})`;
    }),
    '',
    '## Help Center — GEO, SEO & DNS Guides',
    ...GUIDES_DATA.en.map(
      (g) =>
        `- [${g.title}](${origin}/en/help/${g.slug}) ([中文](${origin}/help/${g.slug})): ${g.summary}`
    ),
    '',
    '## Curated Marketplace Listings',
    ...availMarket.slice(0, 12).map(
      (d) =>
        `- [${d.fullAddress}](${origin}/domain/${encodeURIComponent(d.fullAddress)}) — ${d.listingType === 'negotiate' ? 'Brokerage / Make Offer' : `$${d.salePrice} ${d.currency}`} — ${d.description}`
    ),
    '',
    '## Core Navigation',
    `- [Home (ZH)](${origin}/) | [Home (EN)](${origin}/en/)`,
    `- [GEO & SEO Optimization Studio (ZH)](${origin}/geo-studio) | [EN](${origin}/en/geo-studio) — Zero-cost quick check, 10-engine Global & China visibility audits, edge-hosted llms.txt & AI robots.txt, and IndexNow/Baidu push`,
    `- [Domain Marketplace](${origin}/marketplace) | [EN](${origin}/en/marketplace)`,
    `- [Unified Pricing & Membership](${origin}/pricing) | [EN](${origin}/en/pricing)`,
    `- [Help Center & GEO Docs](${origin}/help) | [EN](${origin}/en/help)`,
    `- [Developer Community](${origin}/community) | [EN](${origin}/en/community)`,
    `- [Full LLM Knowledge Dump](${origin}/llms-full.txt)`,
  ];

  return new Response(lines.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=1800',
    },
  });
};
