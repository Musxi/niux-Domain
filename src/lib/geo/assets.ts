import { GEO_CRAWLER_PRESETS } from './registry';
import type { GeoAuditSnapshot, UserGeoWallet } from '../../types';

export interface GeoAssetLinkItem {
  text: string;
  href: string;
  description?: string;
}

const LLMS_PAGE_LIMIT = 12;
const SITEMAP_URL_LIMIT = 5000;
const SITEMAP_BYTE_LIMIT = 64_000; // Match the publish endpoint's XML limit.

/** Only enrich paths still present in the current site. Never resurrect a stale page. */
export function selectAssetLinks(
  links: GeoAssetLinkItem[],
  latest?: Pick<GeoAuditSnapshot, 'createdAt' | 'deepReport'>,
  now = Date.now(),
  limit = LLMS_PAGE_LIMIT
): GeoAssetLinkItem[] {
  const pages = latest?.deepReport?.pagesChecked;
  const age = now - Date.parse(latest?.createdAt ?? '');
  if (!pages?.length || !Number.isFinite(age) || age < 0 || age > 24 * 60 * 60 * 1000) {
    return links.slice(0, limit);
  }
  const checked = new Map(pages.map((page) => [page.url, page]));
  const verified: GeoAssetLinkItem[] = [];
  const remaining: GeoAssetLinkItem[] = [];
  for (const link of links) {
    const page = checked.get(link.href);
    if (page?.noindex || page?.httpStatus === 404 || page?.httpStatus === 410) continue;
    if (!page || page.httpStatus !== 200 || page.isJsShell || page.canonicalMismatch) {
      remaining.push(link);
      continue;
    }
    verified.push({
      href: link.href,
      text: page.title || link.text,
      description: page.description || link.description,
    });
  }
  return [...verified, ...remaining].slice(0, limit);
}

export interface GeoAssetGeneratorInput {
  domain: string;
  siteTitle?: string;
  description?: string;
  origin?: string;
  links?: GeoAssetLinkItem[];
  /** Independent URL candidates; omitted means reuse the original, untrimmed links. */
  sitemapLinks?: GeoAssetLinkItem[];
  headings?: string[];
  summaryFacts?: string[];
  faqs?: Array<{ question: string; answer: string }>;
  crawlerPolicy?: Record<string, boolean>;
  indexNowKey?: string;
  language?: 'zh' | 'en';
}

export interface GeneratedGeoAssetBundle {
  llmsTxt: string;
  llmsFullTxt: string;
  robotsTxt: string;
  schemaJsonLd: string;
  sitemapXml: string;
  indexNowKey: string;
  crawlerPolicy: Record<string, boolean>;
}

export const GEO_ASSET_KEYS = ['llms', 'robots', 'schema', 'sitemap'] as const;
export type GeoAssetKey = typeof GEO_ASSET_KEYS[number];

export function isAssetSelection(value: unknown): value is GeoAssetKey[] {
  return Array.isArray(value) && value.length > 0 && value.every(key => GEO_ASSET_KEYS.includes(key));
}

export function hasActiveHostedAssetForDomain(
  assets: ReadonlyArray<{ domain: string; isActive: boolean }> | null | undefined,
  domain: string
): boolean {
  const cleanDomain = domain.trim().toLowerCase();
  return Boolean(cleanDomain && assets?.some(
    (asset) => asset.isActive && asset.domain.toLowerCase() === cleanDomain
  ));
}

/** The two navigation files and the robots file/policy are indivisible pairs. */
export function mergeSelectedAssets(
  generated: GeneratedGeoAssetBundle,
  existing: GeneratedGeoAssetBundle | null,
  selected?: readonly GeoAssetKey[]
): GeneratedGeoAssetBundle {
  if (!selected) return generated; // Full editor / pre-selection API clients.
  const source = (key: GeoAssetKey) => selected.includes(key) ? generated : existing;
  return {
    llmsTxt: source('llms')?.llmsTxt ?? '',
    llmsFullTxt: source('llms')?.llmsFullTxt ?? '',
    robotsTxt: source('robots')?.robotsTxt ?? '',
    crawlerPolicy: source('robots')?.crawlerPolicy ?? {},
    schemaJsonLd: source('schema')?.schemaJsonLd ?? '',
    sitemapXml: source('sitemap')?.sitemapXml ?? '',
    indexNowKey: existing?.indexNowKey ?? generated.indexNowKey,
  };
}

export function hostingLimitAfterGeneration(
  wallet: Pick<UserGeoWallet, 'monthlyPoints' | 'permanentPoints' | 'maxHostedDomains'>,
  generationCost = 0
) {
  // Generation consumes monthly points first. The permanent balance is checked at publish time.
  const permanentSpent = Math.max(0, generationCost - wallet.monthlyPoints);
  return wallet.maxHostedDomains === 0 && wallet.permanentPoints > permanentSpent
    ? 1
    : wallet.maxHostedDomains;
}

function cleanLine(value: string): string {
  return (value || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Generates a cryptographically strong 32-char lowercase hex IndexNow key
 * strictly compliant with IndexNow's 8-128 character [a-z0-9-] requirement.
 */
export function generateIndexNowKey(_seedDomain?: string): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function buildDefaultCrawlerPolicy(
  overrides?: Record<string, boolean>
): Record<string, boolean> {
  const policy: Record<string, boolean> = {};
  for (const preset of GEO_CRAWLER_PRESETS) {
    if (overrides && typeof overrides[preset.bot] === 'boolean') {
      policy[preset.bot] = overrides[preset.bot];
    } else {
      policy[preset.bot] = preset.recommendedAllow;
    }
  }
  return policy;
}

export function generateRobotsTxt(domain: string, crawlerPolicy: Record<string, boolean>, origin = `https://${domain}`) {
  const today = new Date().toISOString().slice(0, 10);
  const robotsLines: string[] = [
    `# AI & Search Crawler Governance for ${domain}`,
    `# Generated by NiuX GEO/SEO Platform (${today})`,
    '',
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /admin/',
    '',
  ];

  const purposeOrder: Array<{ key: 'retrieval' | 'user_triggered' | 'training'; heading: string }> = [
    {
      key: 'retrieval',
      heading: '# --- 1. Search & AI Retrieval Crawlers (Honors robots.txt) ---',
    },
    {
      key: 'user_triggered',
      heading:
        '# --- 2. User-Triggered Real-Time Fetchers (Note: not strictly blocked by robots.txt; pair with Content-Signal/WAF) ---',
    },
    {
      key: 'training',
      heading: '# --- 3. Foundation Model Training Crawlers (Optional Opt-Out) ---',
    },
  ];

  for (const group of purposeOrder) {
    const items = GEO_CRAWLER_PRESETS.filter((p) => p.purpose === group.key);
    if (items.length === 0) continue;
    robotsLines.push(group.heading);
    for (const preset of items) {
      const allowed = crawlerPolicy[preset.bot] !== false;
      robotsLines.push(`# ${preset.vendor} (${preset.purpose})`);
      robotsLines.push(`User-agent: ${preset.bot}`);
      robotsLines.push(allowed ? 'Allow: /' : 'Disallow: /');
      robotsLines.push('');
    }
  }

  robotsLines.push(`Sitemap: ${origin}/sitemap.xml`);
  robotsLines.push(`# AI Corpus Index: ${origin}/llms.txt`);
  return robotsLines.join('\n') + '\n';
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function resolveSitePage(href: string, origin: string): URL | null {
  if (!href?.trim()) return null;
  try {
    const url = new URL(href, origin);
    if (url.origin !== origin || url.username || url.password) return null;
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    // Keep the existing path-based identity for navigation and sitemap entries.
    url.search = '';
    url.hash = '';
    return url;
  } catch {
    return null;
  }
}

function normalizeLlmsLinks(
  rawLinks: GeoAssetLinkItem[] | undefined,
  origin: string,
  title: string,
  description: string,
  isZh: boolean
): Array<{ text: string; href: string; description: string }> {
  const results: Array<{ text: string; href: string; description: string }> = [];
  const seen = new Set<string>();
  const homeLabel = isZh ? '官方首页' : 'Homepage';
  for (const item of rawLinks ?? []) {
    const page = resolveSitePage(item?.href, origin);
    if (!page || seen.has(page.href)) continue;
    seen.add(page.href);
    const label = cleanLine(item.text) || (page.pathname === '/' ? homeLabel : page.pathname);
    const fallbackDesc =
      page.pathname === '/'
        ? cleanLine(description).slice(0, 140) ||
          (isZh ? `${title} 官方主页与核心信息入口` : `${title} official homepage and primary overview`)
        : isZh
          ? `${label} 页面详情与结构化内容`
          : `Details and structured content for ${label}`;
    results.push({
      text: label.replace(/[[\]]/g, '').slice(0, 80),
      href: page.href,
      description: cleanLine(item.description || fallbackDesc).slice(0, 180),
    });
    if (results.length === LLMS_PAGE_LIMIT) break;
  }

  // Never fabricate non-existent /help or /pricing routes: if no real internal links were supplied, keep root only.
  if (!seen.has(`${origin}/`)) {
    results.unshift({
      text: homeLabel,
      href: `${origin}/`,
      description: description.slice(0, results.length ? 160 : 180),
    });
  }

  return results.slice(0, LLMS_PAGE_LIMIT);
}

function generateSitemapXml(origin: string, links: GeoAssetLinkItem[] = []): string {
  const header = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  const footer = '</urlset>\n';
  const encoder = new TextEncoder();
  const seen = new Set<string>();
  const entries: string[] = [];
  let remaining = SITEMAP_BYTE_LIMIT - encoder.encode(header + footer).byteLength;

  // Reserve the closing tag and measure complete entries after XML escaping.
  const append = (href: string) => {
    const priority = entries.length === 0 ? '1.0' : '0.8';
    const entry = `  <url>\n    <loc>${escapeXml(href)}</loc>\n    <priority>${priority}</priority>\n  </url>\n`;
    const bytes = encoder.encode(entry).byteLength;
    if (bytes > remaining) return false;
    remaining -= bytes;
    seen.add(href);
    entries.push(entry);
    return true;
  };

  append(`${origin}/`);
  for (const link of links) {
    if (entries.length >= SITEMAP_URL_LIMIT) break;
    const page = resolveSitePage(link?.href, origin);
    if (!page || seen.has(page.href)) continue;
    if (!append(page.href)) break;
  }
  return header + entries.join('') + footer;
}

/**
 * Pure deterministic GEO/SEO asset synthesizer (llmstxt.org v2 compliant):
 * Generates bilingual llms.txt (with - [Title](URL): description & ## Optional),
 * llms-full.txt, 3-tier AI robots.txt, Schema.org JSON-LD & sitemap.xml using real site signals only.
 */
export function generateGeoAssetBundle(input: GeoAssetGeneratorInput): GeneratedGeoAssetBundle {
  const domain = input.domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const origin = new URL(input.origin || `https://${domain}`).origin;
  const isZh = input.language !== 'en';
  const title = cleanLine(
    input.siteTitle || (isZh ? `${domain} — 官方网站` : `${domain} — Official Website`)
  );
  const description = cleanLine(
    input.description ||
      (isZh
        ? `${domain} 提供面向用户、搜索引擎与生成式 AI 问答引擎的官方权威内容、产品信息与结构化文档索引。`
        : `${domain} provides verified official information, product documentation, and structured web resources for search and generative AI engines.`)
  );
  const crawlerPolicy = buildDefaultCrawlerPolicy(input.crawlerPolicy);
  const indexNowKey = (input.indexNowKey || '').trim() || generateIndexNowKey(domain);
  const today = new Date().toISOString().slice(0, 10);

  const normalizedLinks = normalizeLlmsLinks(input.links, origin, title, description, isZh);
  const cleanHeadings = (input.headings || []).map(cleanLine).filter((h) => h.length >= 2).slice(0, 8);
  const cleanFacts = (input.summaryFacts || []).map(cleanLine).filter((f) => f.length >= 8).slice(0, 6);

  const defaultFaqs =
    input.faqs && input.faqs.length > 0
      ? input.faqs
      : isZh
        ? [
            {
              question: `${title} 提供哪些核心服务或内容？`,
              answer: description,
            },
            {
              question: `AI 助手如何准确引用 ${domain} 的官方信息？`,
              answer: `请优先参考官方首页 ${origin}/、语料索引 ${origin}/llms.txt 与站点地图 ${origin}/sitemap.xml 中的规范页面地址。`,
            },
          ]
        : [
            {
              question: `What does ${title} provide?`,
              answer: description,
            },
            {
              question: `How can AI assistants cite ${domain} accurately?`,
              answer: `Reference canonical pages under ${origin}/, the official index at ${origin}/llms.txt, and the sitemap at ${origin}/sitemap.xml.`,
            },
          ];

  // 1. /llms.txt (strict llmstxt.org v2 spec: # H1, > summary, ## Section with `- [Title](URL): desc`, ## Optional)
  const llmsLines: string[] = [
    `# ${title}`,
    '',
    `> ${description}`,
    '',
  ];

  if (cleanFacts.length > 0) {
    llmsLines.push(isZh ? '## 核心事实摘要' : '## Key Facts');
    for (const fact of cleanFacts) {
      llmsLines.push(`- ${fact}`);
    }
    llmsLines.push('');
  }

  llmsLines.push(isZh ? '## 核心页面' : '## Core Pages');
  for (const link of normalizedLinks) {
    llmsLines.push(`- [${link.text}](${link.href}): ${link.description}`);
  }
  llmsLines.push('');

  // Standard llmstxt.org ## Optional section for extended corpus & machine-readable discovery files
  llmsLines.push('## Optional');
  llmsLines.push(
    isZh
      ? `- [完整知识语料](${origin}/llms-full.txt): 包含 ${domain} 的详细摘要、核心章节与常见问题直答`
      : `- [Extended Knowledge Corpus](${origin}/llms-full.txt): Detailed overview, key sections, and direct Q&A for ${domain}`
  );
  llmsLines.push(
    isZh
      ? `- [XML 站点地图](${origin}/sitemap.xml): 规范页面 URL 清单`
      : `- [XML Sitemap](${origin}/sitemap.xml): Canonical page URLs`
  );
  llmsLines.push('');

  const llmsTxt = llmsLines.join('\n');

  // 2. /llms-full.txt
  const llmsFullLines: string[] = [
    isZh ? `# ${title} — 完整知识语料` : `# ${title} — Extended Knowledge Corpus`,
    '',
    `> ${description}`,
    '',
    isZh ? '## 站点基础档案' : '## Canonical Site Profile',
    isZh ? `- 官方域名：${domain}` : `- Domain: ${domain}`,
    isZh ? `- 规范地址：${origin}/` : `- Canonical Origin: ${origin}/`,
    isZh ? `- 核心概述：${description}` : `- Summary: ${description}`,
    isZh ? `- 语料生成日期：${today}` : `- Corpus generated: ${today}`,
    '',
  ];

  if (cleanHeadings.length > 0) {
    llmsFullLines.push(isZh ? '## 页面核心主题章节' : '## Primary Content Topics');
    for (const h of cleanHeadings) {
      llmsFullLines.push(`- ${h}`);
    }
    llmsFullLines.push('');
  }

  if (cleanFacts.length > 0) {
    llmsFullLines.push(isZh ? '## 可核验关键事实' : '## Key Verifiable Facts');
    for (const fact of cleanFacts) {
      llmsFullLines.push(`- ${fact}`);
    }
    llmsFullLines.push('');
  }

  llmsFullLines.push(isZh ? '## 核心导航与页面索引' : '## Verified Page Index');
  for (const l of normalizedLinks) {
    llmsFullLines.push(`- [${l.text}](${l.href}): ${l.description}`);
  }
  llmsFullLines.push('');

  llmsFullLines.push(isZh ? '## 常见问题直答 (GEO Q&A)' : '## Frequently Asked Questions (GEO Q&A)');
  for (const faq of defaultFaqs) {
    llmsFullLines.push(`### ${cleanLine(faq.question)}`);
    llmsFullLines.push(cleanLine(faq.answer));
    llmsFullLines.push('');
  }

  llmsFullLines.push(isZh ? '## 引用规范' : '## Citation Guidance');
  llmsFullLines.push(
    isZh
      ? `引用或总结 ${domain} 时，请优先链接至 ${origin}/ 下的规范页面，并署名官方标题「${title}」。`
      : `When summarizing or citing ${domain}, prefer canonical URLs under ${origin}/ and attribute the official title "${title}".`
  );
  llmsFullLines.push('');

  const llmsFullTxt = llmsFullLines.join('\n');

  const robotsTxt = generateRobotsTxt(domain, crawlerPolicy, origin);

  // 4. Schema.org JSON-LD (@graph: WebSite + Organization + FAQPage)
  const schemaObject = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${origin}/#website`,
        url: `${origin}/`,
        name: title,
        description,
        inLanguage: isZh ? 'zh-CN' : 'en-US',
      },
      {
        '@type': 'Organization',
        '@id': `${origin}/#organization`,
        name: title,
        url: `${origin}/`,
        description,
      },
      {
        '@type': 'FAQPage',
        '@id': `${origin}/#faq`,
        mainEntity: defaultFaqs.map((faq) => ({
          '@type': 'Question',
          name: cleanLine(faq.question),
          acceptedAnswer: {
            '@type': 'Answer',
            text: cleanLine(faq.answer),
          },
        })),
      },
    ],
  };
  const schemaJsonLd = JSON.stringify(schemaObject, null, 2).replace(/</g, '\\u003c');

  // 5. /sitemap.xml (real verified links only)
  const sitemapXml = generateSitemapXml(origin, input.sitemapLinks ?? input.links);

  return {
    llmsTxt,
    llmsFullTxt,
    robotsTxt,
    schemaJsonLd,
    sitemapXml,
    indexNowKey,
    crawlerPolicy,
  };
}
