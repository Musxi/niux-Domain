import type { APIRoute } from 'astro';
import { resolveEffectiveApprovalPolicy, zoneToSlug } from '../lib/defaults';
import { GUIDES_DATA, PLATFORM_FAQS } from '../lib/guides';
import { ServerStore } from '../lib/server/store';

export const GET: APIRoute = async ({ locals }) => {
  const origin = locals.origin.replace(/\/+$/, '');
  const [config, zones, domains] = await Promise.all([
    ServerStore.getConfig(locals.env),
    ServerStore.getZones(locals.env),
    ServerStore.getDomains(locals.env, { marketplaceOnly: true }),
  ]);

  const activeZones = zones.filter((z) => z.allowRegistration);
  const siteName = config.branding.siteName || 'NIUX';

  const sections: string[] = [
    `# ${siteName} — Full Machine-Readable Reference (/llms-full.txt)`,
    '',
    `Canonical Origin: ${origin}`,
    `Updated: ${new Date().toISOString().split('T')[0]}`,
    '',
    '## 1. Platform Overview & Unified Pricing Matrix',
    `| Plan | Price (CNY / USD) | Max Subdomains | Allowed DNS Types | GEO Monthly Points | Edge Hosted Domains |`,
    `| :--- | :--- | :--- | :--- | :--- | :--- |`,
    ...(['free', 'pro', 'enterprise'] as const).map((tid) => {
      const p = config.plans[tid];
      const g = config.geoConfig.tiers[tid];
      return `| ${g.nameEn} (${g.nameZh}) | ¥${g.priceCny} / $${g.priceUsd} ${p.billingPeriodEn} | ${p.maxDomainsPerUser < 0 ? 'Unlimited' : p.maxDomainsPerUser} | ${p.allowedRecordTypes.join(', ')} | ${g.monthlyPointsGrant} pts/mo | ${g.maxHostedDomains < 0 ? 'Unlimited' : g.maxHostedDomains} |`;
    }),
    '',
    '## 2. Registrable Suffixes & Approval Policies',
    ...activeZones.map((z) => {
      const { effectiveMode } = resolveEffectiveApprovalPolicy(z.fullAddress, config, zones);
      return `### .${z.fullAddress}\n- Landing Page (ZH): ${origin}/suffix/${zoneToSlug(z.fullAddress)}\n- Landing Page (EN): ${origin}/en/suffix/${zoneToSlug(z.fullAddress)}\n- Approval Policy: ${effectiveMode}\n- Zone Capacity: ${z.registrationQuota || 'Open'}\n- Description: ${z.description}\n`;
    }),
    '## 3. Curated Marketplace Inventory',
    ...domains
      .filter((d) => d.status === 'available')
      .map(
        (d) =>
          `- **${d.fullAddress}** (${d.listingType === 'negotiate' ? 'Make Offer' : `$${d.salePrice} ${d.currency}`}): ${d.description} — ${origin}/domain/${encodeURIComponent(d.fullAddress)}`
      ),
    '',
    '## 4. Help Center Guides — GEO, SEO & DNS (Complete Steps)',
    ...GUIDES_DATA.en.map((g) => {
      const stepsMd = g.steps
        .map((s) => `#### ${s.title}\n${s.body}${s.code ? `\n\`\`\`\n${s.code}\n\`\`\`` : ''}`)
        .join('\n\n');
      return `### ${g.title}\nURL (EN): ${origin}/en/help/${g.slug} | URL (ZH): ${origin}/help/${g.slug}\n${g.summary}\n\n${stepsMd}\n`;
    }),
    '## 5. Frequently Asked Questions (EN)',
    ...PLATFORM_FAQS.en.map((f) => `**Q: ${f.q}**\nA: ${f.a}\n`),
    '## 6. 常见问题解答 (ZH)',
    ...PLATFORM_FAQS.zh.map((f) => `**问：${f.q}**\n答：${f.a}\n`),
  ];

  return new Response(sections.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=1800',
    },
  });
};
