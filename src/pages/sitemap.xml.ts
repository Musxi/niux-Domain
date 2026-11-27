import type { APIRoute } from 'astro';
import { zoneToSlug } from '../lib/defaults';
import { GUIDES_DATA } from '../lib/guides';
import { ServerStore } from '../lib/server/store';

function escXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export const GET: APIRoute = async ({ locals }) => {
  const origin = locals.origin.replace(/\/+$/, '');
  const [zones, domains] = await Promise.all([
    ServerStore.getZones(locals.env),
    ServerStore.getDomains(locals.env, { marketplaceOnly: true }),
  ]);

  const today = new Date().toISOString().split('T')[0];

  const routes: Array<{ zh: string; en: string; priority: string; changefreq: string }> = [
    { zh: '/', en: '/en/', priority: '1.0', changefreq: 'daily' },
    { zh: '/geo-studio', en: '/en/geo-studio', priority: '0.95', changefreq: 'daily' },
    { zh: '/marketplace', en: '/en/marketplace', priority: '0.9', changefreq: 'daily' },
    { zh: '/pricing', en: '/en/pricing', priority: '0.8', changefreq: 'weekly' },
    { zh: '/help', en: '/en/help', priority: '0.9', changefreq: 'weekly' },
    { zh: '/community', en: '/en/community', priority: '0.7', changefreq: 'daily' },
  ];

  for (const z of zones.filter((item) => item.allowRegistration)) {
    const slug = zoneToSlug(z.fullAddress);
    routes.push({
      zh: `/suffix/${slug}`,
      en: `/en/suffix/${slug}`,
      priority: '0.85',
      changefreq: 'daily',
    });
  }

  for (const g of GUIDES_DATA.zh) {
    routes.push({
      zh: `/help/${g.slug}`,
      en: `/en/help/${g.slug}`,
      priority: '0.85',
      changefreq: 'monthly',
    });
  }

  for (const d of domains.filter((item) => item.status === 'available')) {
    const encoded = encodeURIComponent(d.fullAddress);
    routes.push({
      zh: `/domain/${encoded}`,
      en: `/en/domain/${encoded}`,
      priority: '0.8',
      changefreq: 'daily',
    });
  }

  const urlNodes: string[] = [];
  for (const r of routes) {
    const zhUrl = `${origin}${r.zh}`;
    const enUrl = `${origin}${r.en}`;
    const alternates = [
      `    <xhtml:link rel="alternate" hreflang="zh-CN" href="${escXml(zhUrl)}" />`,
      `    <xhtml:link rel="alternate" hreflang="en" href="${escXml(enUrl)}" />`,
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${escXml(zhUrl)}" />`,
    ].join('\n');

    urlNodes.push(
      `  <url>\n    <loc>${escXml(zhUrl)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${r.changefreq}</changefreq>\n    <priority>${r.priority}</priority>\n${alternates}\n  </url>`
    );
    urlNodes.push(
      `  <url>\n    <loc>${escXml(enUrl)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${r.changefreq}</changefreq>\n    <priority>${r.priority}</priority>\n${alternates}\n  </url>`
    );
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urlNodes.join('\n')}\n</urlset>`;

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=1800',
    },
  });
};
