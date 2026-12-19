import type { DomainListing, Language, SystemConfig } from '../types';
import type { GuideArticle, GuideFaq } from './guides';
import { localizedPath, resolveLocalizedPrice } from './i18n';

export interface SeoMetaProps {
  title: string;
  description: string;
  lang: Language;
  pathname: string;
  origin: string;
  siteName: string;
  ogType?: 'website' | 'article' | 'product';
  ogImage?: string;
  noindex?: boolean;
  includeHreflang?: boolean;
  jsonLd?: Record<string, unknown>[];
}

export function safeJsonLd(payload: unknown): string {
  // Escape '<', '>', '&', and line/paragraph separators to prevent </script> injection
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildCanonicalAndAlternates(origin: string, pathname: string) {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const zhPath = localizedPath(pathname, 'zh');
  const enPath = localizedPath(pathname, 'en');
  return {
    canonical: `${cleanOrigin}${pathname}`,
    zhUrl: `${cleanOrigin}${zhPath}`,
    enUrl: `${cleanOrigin}${enPath}`,
  };
}

export function buildHomeJsonLd(origin: string, config: SystemConfig, lang: Language, faqs: GuideFaq[]) {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const siteName = config.branding.siteName || 'NiuX';
  const desc = config.content[lang].heroSubtitle || (lang === 'zh'
    ? '发现开源项目、追踪版本动态并使用自己的资源部署。'
    : 'Discover open source projects, track releases and deploy on your own infrastructure.');

  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: siteName,
      url: cleanOrigin,
      logo: config.branding.logoUrl || `${cleanOrigin}/images/showcase-studio.jpg`,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: `${siteName} ${lang === 'zh' ? '多后缀二级域名与边缘 DNS 平台' : 'Multi-Suffix Subdomain & Edge DNS Platform'}`,
      url: `${cleanOrigin}${localizedPath('/', lang)}`,
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'All',
      inLanguage: lang === 'zh' ? 'zh-CN' : 'en',
      description: desc,
      offers: (['free', 'pro', 'enterprise'] as const).map((tierId) => {
        const plan = config.plans[tierId];
        const geoTier = config.geoConfig.tiers[tierId];
        const resolved = resolveLocalizedPrice(geoTier || plan, lang);
        return {
          '@type': 'Offer',
          name: lang === 'zh' ? geoTier?.nameZh || plan?.displayNameZh : geoTier?.nameEn || plan?.displayNameEn,
          price: String(resolved.amount),
          priceCurrency: resolved.currency,
        };
      }),
    },
    buildFaqJsonLd(faqs),
  ];
}

export function buildFaqJsonLd(faqs: GuideFaq[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.a,
      },
    })),
  };
}

export function buildBreadcrumbJsonLd(origin: string, items: Array<{ name: string; path: string }>) {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: `${cleanOrigin}${item.path}`,
    })),
  };
}

export function buildDomainProductJsonLd(
  origin: string,
  pathname: string,
  domain: DomainListing,
  siteName: string
) {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: domain.fullAddress,
    description: domain.description || `${domain.fullAddress} subdomain hosted on ${siteName}`,
    brand: { '@type': 'Brand', name: siteName },
    url: `${cleanOrigin}${pathname}`,
    offers: {
      '@type': 'Offer',
      priceCurrency: domain.currency || 'USD',
      price: String(domain.salePrice || 0),
      availability:
        domain.status === 'available'
          ? 'https://schema.org/InStock'
          : 'https://schema.org/OutOfStock',
      url: `${cleanOrigin}${pathname}`,
    },
  };
}

export function buildGuideJsonLd(origin: string, pathname: string, guide: GuideArticle, siteName: string) {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const schemas: Record<string, unknown>[] = [
    {
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      name: guide.title,
      description: guide.summary,
      totalTime: `PT${guide.readMinutes}M`,
      step: guide.steps.map((s, idx) => ({
        '@type': 'HowToStep',
        position: idx + 1,
        name: s.title,
        text: s.body,
      })),
      publisher: { '@type': 'Organization', name: siteName, url: cleanOrigin },
      url: `${cleanOrigin}${pathname}`,
    },
  ];
  if (guide.faqs.length > 0) {
    schemas.push(buildFaqJsonLd(guide.faqs));
  }
  return schemas;
}
