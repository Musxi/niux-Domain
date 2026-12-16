import type { APIRoute } from 'astro';
import { ServerStore } from '../../../lib/server/store';

/**
 * Direct edge-hosted GEO/SEO asset endpoint for inspection & verification in any environment:
 * GET /edge-assets/:domain/llms.txt | llms-full.txt | robots.txt | sitemap.xml | schema.json | <indexNowKey>.txt
 */
export const GET: APIRoute = async ({ params, locals }) => {
  const domain = (params.domain || '').trim().toLowerCase();
  const file = (params.file || '').trim();
  if (!domain || !file) {
    return new Response('Not Found', { status: 404 });
  }

  const hosted = await ServerStore.getHostedGeoAssetByDomain(locals.env, domain);
  if (!hosted || !hosted.isActive) {
    return new Response('Hosted GEO asset not found for this domain.', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  let body: string | null = null;
  let contentType = 'text/plain; charset=utf-8';

  if (file === 'llms.txt') {
    body = hosted.llmsTxt;
  } else if (file === 'llms-full.txt') {
    body = hosted.llmsFullTxt;
  } else if (file === 'robots.txt') {
    body = hosted.robotsTxt;
  } else if (file === 'sitemap.xml') {
    body = hosted.sitemapXml;
    contentType = 'application/xml; charset=utf-8';
  } else if (file === 'schema.json') {
    body = hosted.schemaJsonLd;
    contentType = 'application/ld+json; charset=utf-8';
  } else if (
    hosted.indexNowKey &&
    hosted.indexNowKey.length >= 8 &&
    file === `${hosted.indexNowKey}.txt`
  ) {
    body = hosted.indexNowKey;
  }

  if (!body) {
    return new Response('Asset file not found.', { status: 404 });
  }

  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=300',
      'X-NIUX-Edge-Asset': `v${hosted.version}`,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
    },
  });
};
