import type { APIRoute } from 'astro';
import type { GeoProbeLimits, GeoHostedAsset, GeoCreditLedgerEntry, UserGeoWallet } from '../../../types';
import {
  generateGeoAssetBundle,
  hostingLimitAfterGeneration,
  isAssetSelection,
  mergeSelectedAssets,
  selectAssetLinks,
  type GeoAssetKey,
  type GeoAssetLinkItem,
} from '../../../lib/geo/assets';
import { inspectSitemapXml, validateAndNormalizeTargetUrl } from '../../../lib/geo/engine';
import { parseHtmlForGeo, parseSitemapUrls } from '../../../lib/geo/htmlParser';
import { safeProbeFetch } from '../../../lib/geo/probe';
import { bandFeedChatCompletion, isBandFeedConfigured } from '../../../lib/server/bandFeed';
import { assertCsrf, errorJson, json, readJsonBody, requireAuth } from '../../../lib/server/http';
import { publishOperation } from '../../../lib/server/geoPublish';
import { ServerStore } from '../../../lib/server/store';

type AssetGenerationSource =
  | 'live_ai_enhanced'
  | 'live_extracted'
  | 'audit_snapshot'
  | 'deterministic_fallback';

function stripJsonCodeFence(raw: string): string {
  const trimmed = (raw || '').trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

function validateAndCanonicalizeSchemaJsonLd(raw: string): { ok: true; canonical: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, canonical: '' };
  if (trimmed.length > 32000) {
    return { ok: false, error: '自定义 Schema JSON-LD 超过 32KB 体积限制。' };
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: '自定义 Schema JSON-LD 必须是合法的 JSON 对象或数组。' };
    }
    const canonical = JSON.stringify(parsed, null, 2)
      .replace(/</g, '\\u003c')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
    if (canonical.length > 32000) {
      return { ok: false, error: '格式化后的 Schema JSON-LD 超过 32KB 体积限制。' };
    }
    return { ok: true, canonical };
  } catch {
    return { ok: false, error: '自定义 Schema JSON-LD 不是合法的 JSON 格式，已拒绝发布以防止脚本注入风险。' };
  }
}

const VALID_CHANGEFREQ = new Set(['always', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'never']);

function decodeBasicXmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function escapeXmlStrict(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function validateAndRebuildSitemapXml(
  rawXml: string,
  domain: string
): { ok: true; xml: string } | { ok: false; error: string } {
  const trimmed = (rawXml || '').trim();
  if (!trimmed) {
    return { ok: false, error: '自定义 sitemap.xml 内容为空。' };
  }
  if (trimmed.length > 64000) {
    return { ok: false, error: '自定义 sitemap.xml 超过 64KB 体积限制。' };
  }
  if (/<!\s*DOCTYPE/i.test(trimmed) || /<!\s*ENTITY/i.test(trimmed) || /<!\[CDATA\[/i.test(trimmed)) {
    return { ok: false, error: '安全限制：sitemap.xml 不允许包含 DOCTYPE、ENTITY 或 CDATA 声明。' };
  }
  if (/<!--/.test(trimmed)) {
    return { ok: false, error: '安全限制：sitemap.xml 不允许包含 XML 注释或隐藏载荷。' };
  }

  // Allow at most one optional leading <?xml ...?> declaration; reject any other <? processing instructions
  const withoutLeadingXmlDecl = trimmed.replace(
    /^\s*<\?xml\s+version=["']1\.[01]["'](?:\s+encoding=["'][a-zA-Z0-9_-]+["'])?(?:\s+standalone=["'](?:yes|no)["'])?\s*\?>\s*/i,
    ''
  );
  if (withoutLeadingXmlDecl.includes('<?')) {
    return { ok: false, error: '安全限制：sitemap.xml 仅允许首行标准 XML 声明，禁止其他 <? 处理指令。' };
  }

  // Strictly match root <urlset ...>...</urlset> with at most xmlns attribute(s)
  const rootMatch = withoutLeadingXmlDecl.match(
    /^<urlset((?:\s+xmlns(?::[a-zA-Z0-9_-]+)?=["'][^"'<>]*["'])*)\s*>([\s\S]*)<\/urlset>$/i
  );
  if (!rootMatch) {
    return { ok: false, error: 'sitemap.xml 根标签必须为标准 <urlset>...</urlset> 结构。' };
  }
  const rootAttrs = rootMatch[1] || '';
  if (/xmlns:(?:xhtml|svg|html|script)/i.test(rootAttrs)) {
    return { ok: false, error: '安全限制：sitemap.xml 不允许声明非标准 XHTML/SVG 命名空间。' };
  }

  const inner = rootMatch[2];
  const urlBlockRegex = /<url\s*>([\s\S]*?)<\/url>/gi;
  const leftoverOutsideUrls = inner.replace(urlBlockRegex, '').trim();
  if (leftoverOutsideUrls.length > 0) {
    return { ok: false, error: 'sitemap.xml 包含 <url> 白名单以外的非法节点或字符结构。' };
  }

  const targetDomain = domain.trim().toLowerCase();
  const entries: Array<{
    loc: string;
    lastmod?: string;
    changefreq?: string;
    priority?: string;
  }> = [];

  const blocks = inner.matchAll(/<url\s*>([\s\S]*?)<\/url>/gi);
  for (const match of blocks) {
    const block = match[1];
    if (/<url\b/i.test(block)) {
      return { ok: false, error: 'sitemap.xml 不允许嵌套 <url> 标签。' };
    }

    const locMatches = [...block.matchAll(/<loc\s*>([^<>]*)<\/loc>/gi)];
    if (locMatches.length !== 1) {
      return { ok: false, error: 'sitemap.xml 中每个 <url> 块必须且仅包含一个纯净 <loc> 标签。' };
    }
    const lastmodMatches = [...block.matchAll(/<lastmod\s*>([^<>]*)<\/lastmod>/gi)];
    if (lastmodMatches.length > 1) {
      return { ok: false, error: 'sitemap.xml 中每个 <url> 最多包含一个 <lastmod> 标签。' };
    }
    const changefreqMatches = [...block.matchAll(/<changefreq\s*>([^<>]*)<\/changefreq>/gi)];
    if (changefreqMatches.length > 1) {
      return { ok: false, error: 'sitemap.xml 中每个 <url> 最多包含一个 <changefreq> 标签。' };
    }
    const priorityMatches = [...block.matchAll(/<priority\s*>([^<>]*)<\/priority>/gi)];
    if (priorityMatches.length > 1) {
      return { ok: false, error: 'sitemap.xml 中每个 <url> 最多包含一个 <priority> 标签。' };
    }

    // Ensure no unknown tags or leftover text exist inside <url>
    const strippedBlock = block
      .replace(/<loc\s*>[^<>]*<\/loc>/gi, '')
      .replace(/<lastmod\s*>[^<>]*<\/lastmod>/gi, '')
      .replace(/<changefreq\s*>[^<>]*<\/changefreq>/gi, '')
      .replace(/<priority\s*>[^<>]*<\/priority>/gi, '')
      .trim();
    if (strippedBlock.length > 0) {
      return { ok: false, error: 'sitemap.xml 的 <url> 块内包含未允许的标签或非白名单内容。' };
    }

    const rawLoc = decodeBasicXmlEntities(locMatches[0][1]).trim();
    let parsedLoc: URL;
    try {
      parsedLoc = new URL(rawLoc);
    } catch {
      return { ok: false, error: `sitemap.xml 包含无效 URL：<loc>${rawLoc.slice(0, 80)}</loc>` };
    }
    if (parsedLoc.protocol !== 'https:' && parsedLoc.protocol !== 'http:') {
      return { ok: false, error: 'sitemap.xml 的 <loc> 仅支持 http:// 或 https:// 协议。' };
    }
    if (parsedLoc.username || parsedLoc.password) {
      return { ok: false, error: 'sitemap.xml 的 <loc> 不允许包含认证凭据。' };
    }
    const locHost = parsedLoc.hostname.toLowerCase();
    if (locHost !== targetDomain && !locHost.endsWith(`.${targetDomain}`)) {
      return {
        ok: false,
        error: `sitemap.xml 中所有 <loc> 必须归属于当前域名 ${targetDomain}（发现越界域名 ${locHost}）。`,
      };
    }

    let lastmod: string | undefined;
    if (lastmodMatches.length === 1) {
      const lm = decodeBasicXmlEntities(lastmodMatches[0][1]).trim();
      if (lm) {
        if (
          !/^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/.test(
            lm
          ) ||
          Number.isNaN(Date.parse(lm))
        ) {
          return { ok: false, error: `sitemap.xml 包含无效的 ISO 日期 <lastmod>：${lm.slice(0, 40)}` };
        }
        lastmod = lm;
      }
    }

    let changefreq: string | undefined;
    if (changefreqMatches.length === 1) {
      const cf = decodeBasicXmlEntities(changefreqMatches[0][1]).trim().toLowerCase();
      if (cf) {
        if (!VALID_CHANGEFREQ.has(cf)) {
          return { ok: false, error: `sitemap.xml 包含无效的 <changefreq> 值：${cf.slice(0, 30)}` };
        }
        changefreq = cf;
      }
    }

    let priority: string | undefined;
    if (priorityMatches.length === 1) {
      const pr = decodeBasicXmlEntities(priorityMatches[0][1]).trim();
      if (pr) {
        const prNum = Number(pr);
        if (!/^(?:0(?:\.\d{1,4})?|1(?:\.0{1,4})?)$/.test(pr) || !Number.isFinite(prNum) || prNum < 0 || prNum > 1) {
          return { ok: false, error: `sitemap.xml 包含无效的 <priority> 值（需在 0.0~1.0 之间）：${pr.slice(0, 20)}` };
        }
        priority = pr;
      }
    }

    entries.push({
      loc: parsedLoc.toString(),
      ...(lastmod ? { lastmod } : {}),
      ...(changefreq ? { changefreq } : {}),
      ...(priority !== undefined ? { priority } : {}),
    });

    if (entries.length > 5000) {
      return { ok: false, error: 'sitemap.xml 单次最多支持 5000 条 URL。' };
    }
  }

  if (entries.length === 0) {
    return { ok: false, error: 'sitemap.xml 中未解析出任何合法 <url> 条目。' };
  }

  const rebuilt = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map((e) => {
      const lines = [`    <loc>${escapeXmlStrict(e.loc)}</loc>`];
      if (e.lastmod) lines.push(`    <lastmod>${escapeXmlStrict(e.lastmod)}</lastmod>`);
      if (e.changefreq) lines.push(`    <changefreq>${e.changefreq}</changefreq>`);
      if (e.priority !== undefined) lines.push(`    <priority>${e.priority}</priority>`);
      return `  <url>\n${lines.join('\n')}\n  </url>`;
    }),
    '</urlset>',
    '',
  ].join('\n');

  if (rebuilt.length > 64000) {
    return { ok: false, error: '重建后的 sitemap.xml 超过 64KB 体积限制。' };
  }

  return { ok: true, xml: rebuilt };
}

function inferLanguage(explicitLang?: string, htmlLang?: string, sampleText?: string): 'zh' | 'en' {
  if (explicitLang === 'zh' || explicitLang === 'en') return explicitLang;
  if (htmlLang && htmlLang.toLowerCase().startsWith('zh')) return 'zh';
  if (htmlLang && htmlLang.toLowerCase().startsWith('en')) return 'en';
  if (sampleText && /[\u4e00-\u9fff]/.test(sampleText)) return 'zh';
  return 'en';
}

async function collectRealSiteContext(params: {
  env: CloudflareEnv;
  userId: string;
  domain: string;
  limits: GeoProbeLimits;
  needHomepage: boolean;
  needSitemap: boolean;
  hostedSitemapXml?: string;
  liveTimeoutCapMs?: number;
}): Promise<{
  title?: string;
  description?: string;
  headings: string[];
  links: GeoAssetLinkItem[];
  sitemapLinks: GeoAssetLinkItem[];
  hostedSitemapXml?: string;
  cleanMarkdown: string;
  detectedLang?: string;
  source: 'live_extracted' | 'audit_snapshot' | 'deterministic_fallback';
}> {
  const origin = `https://${params.domain}`;
  const now = Date.now();
  const recentAudits = await ServerStore.getGeoAudits(params.env, {
    ownerId: params.userId,
    domain: params.domain,
    createdAfter: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
    limit: 8,
  });
  const freshAudits = recentAudits.filter((audit) => {
    const age = now - Date.parse(audit.createdAt);
    return Number.isFinite(age) && age >= 0 && age <= 24 * 60 * 60 * 1000;
  });
  const latestAudit =
    freshAudits.find((audit) => audit.mode === 'deepAudit' && audit.deepReport?.pagesChecked?.length) ||
    freshAudits[0] ||
    null;

  let title: string | undefined;
  let description: string | undefined;
  let detectedLang: string | undefined;
  let headings: string[] = [];
  let cleanMarkdown = '';
  const homepageLinks = new Map<string, GeoAssetLinkItem>();
  const sitemapLinks = new Map<string, GeoAssetLinkItem>();

  const pushLink = (target: Map<string, GeoAssetLinkItem>, href: string, text?: string) => {
    try {
      const u = new URL(href, origin);
      if (u.origin !== origin || u.search || u.username || u.password) return;
      const normalized = `${u.origin}${u.pathname}`;
      if (target.has(normalized)) return;
      const label = u.pathname === '/'
        ? title || params.domain
        : u.pathname.replace(/^\/+|\/+$/g, '').split('/').pop()?.replace(/[-_]+/g, ' ') || u.pathname;
      target.set(normalized, { href: normalized, text: text?.trim() || label });
    } catch {
      // ignore invalid URL
    }
  };

  const auditHasUsableMetadata = Boolean(
    latestAudit?.signals?.httpStatus === 200 &&
    !latestAudit.signals.noindexDetected &&
    (latestAudit.signals.title?.trim() || latestAudit.signals.description?.trim())
  );
  if (auditHasUsableMetadata && latestAudit) {
    title = latestAudit.signals.title?.trim() || undefined;
    description = latestAudit.signals.description?.trim() || undefined;
    detectedLang = latestAudit.signals.lang || undefined;
  }

  const tightLimits: GeoProbeLimits = {
    timeoutMs: Math.min(params.liveTimeoutCapMs ?? 4500, Math.max(1200, params.limits.timeoutMs || 4500)),
    maxBodyBytes: Math.min(131072, params.limits.maxBodyBytes || 131072),
    maxRedirects: Math.min(2, params.limits.maxRedirects ?? 2),
  };
  const parseHomepage = async () => {
    const homeRes = await safeProbeFetch(`${origin}/`, tightLimits);
    if (!homeRes.ok || !homeRes.body.trim()) return false;

    const parsed = parseHtmlForGeo(homeRes.body, homeRes.finalUrl || `${origin}/`, {
      xRobotsTag: homeRes.headers.xRobotsTag,
    });
    let usedLiveHomepage = false;
    if (parsed.title) {
      title = parsed.title;
      usedLiveHomepage = true;
    }
    if (parsed.description) {
      description = parsed.description;
      usedLiveHomepage = true;
    }
    if (parsed.lang) {
      detectedLang = parsed.lang;
      usedLiveHomepage = true;
    }
    headings = parsed.headings.slice(0, 10);
    cleanMarkdown = parsed.cleanMarkdown.slice(0, 3200);
    if (headings.length || cleanMarkdown) usedLiveHomepage = true;
    for (const link of parsed.links) {
      pushLink(homepageLinks, link.href, link.text);
    }
    return usedLiveHomepage || homepageLinks.size > 0;
  };

  const parseLiveSitemap = async () => {
    const sitemapRes = await safeProbeFetch(`${origin}/sitemap.xml`, tightLimits);
    if (!sitemapRes.ok || sitemapRes.status !== 200 || sitemapRes.truncated || sitemapRes.body.length > 128_000) return;
    const map = inspectSitemapXml(sitemapRes.body, params.domain, 5000);
    if (map?.kind !== 'urlset' || map.entryCount > 5000) return;
    for (const url of map.locations) pushLink(sitemapLinks, url);
  };

  const [liveHomepage] = await Promise.all([
    params.needHomepage ? parseHomepage() : false,
    params.needSitemap ? parseLiveSitemap() : false,
  ]);

  // Audit samples can enrich or exclude current links, never supply coverage.
  const home = `${origin}/`;
  const subpages = (links: Map<string, GeoAssetLinkItem>) =>
    selectAssetLinks([...links.values()], latestAudit, now, 5000).filter(link => link.href !== home);
  const candidates = subpages(sitemapLinks);
  const hostedSitemapXml = params.hostedSitemapXml &&
    parseSitemapUrls(params.hostedSitemapXml, 5000).some(url => url !== home)
    ? params.hostedSitemapXml : undefined;
  const useHomepage = params.needSitemap && !candidates.length && !hostedSitemapXml;
  const liveHomepageFallback = useHomepage && !params.needHomepage && await parseHomepage();

  const navigation = new Map([...homepageLinks, ...sitemapLinks]);

  return {
    title,
    description,
    headings,
    links: selectAssetLinks([...navigation.values()], latestAudit, now),
    sitemapLinks: useHomepage ? subpages(homepageLinks) : candidates,
    hostedSitemapXml,
    cleanMarkdown,
    detectedLang,
    source: liveHomepage || candidates.length || liveHomepageFallback
      ? 'live_extracted'
      : auditHasUsableMetadata ? 'audit_snapshot' : 'deterministic_fallback',
  };
}

function hostedSitemapFallback(
  site: Awaited<ReturnType<typeof collectRealSiteContext>> | null,
  generatedXml: string
): string | undefined {
  if (!site?.hostedSitemapXml) return undefined;
  // The generator always adds the homepage and stops at the 64 KB budget.
  const expected = site.sitemapLinks.length + 1;
  if (expected === 1 || (generatedXml.match(/<loc>/g)?.length ?? 0) < expected) {
    return site.hostedSitemapXml;
  }
}

async function tryAiEnhanceAssetFacts(params: {
  env: CloudflareEnv;
  domain: string;
  language: 'zh' | 'en';
  title: string;
  description: string;
  headings: string[];
  cleanMarkdown: string;
}): Promise<{ summaryFacts?: string[]; faqs?: Array<{ question: string; answer: string }> } | null> {
  try {
    const configured = await isBandFeedConfigured(params.env);
    if (!configured) return null;

    const hasEnoughContext =
      params.cleanMarkdown.length >= 60 || params.description.length >= 25 || params.headings.length >= 2;
    if (!hasEnoughContext) return null;

    const aiRes = await bandFeedChatCompletion(params.env, {
      modelGroup: 'text.fast',
      jsonMode: true,
      webSearch: false,
      temperature: 0.2,
      maxTokens: 750,
      timeoutMs: 8000,
      messages: [
        {
          role: 'system',
          content:
            'You are a technical GEO content structurer. Based strictly on the provided website facts (never invent unverified prices, fake URLs, or imaginary features), return strict JSON with two keys: "summaryFacts" (array of 3-5 concise verifiable bullet facts) and "faqs" (array of 3-4 objects with "question" and "answer"). Match the requested language.',
        },
        {
          role: 'user',
          content: [
            `Language: ${params.language === 'zh' ? 'Simplified Chinese (zh-CN)' : 'English'}`,
            `Domain: ${params.domain}`,
            `Title: ${params.title}`,
            `Description: ${params.description}`,
            `Headings: ${params.headings.slice(0, 8).join(' | ')}`,
            params.cleanMarkdown ? `Body excerpt:\n${params.cleanMarkdown.slice(0, 2200)}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        },
      ],
    });

    const parsed = JSON.parse(stripJsonCodeFence(aiRes.content)) as {
      summaryFacts?: unknown;
      faqs?: unknown;
    };

    const summaryFacts = Array.isArray(parsed.summaryFacts)
      ? parsed.summaryFacts
          .filter((item): item is string => typeof item === 'string' && item.trim().length >= 8)
          .map((item) => item.trim().slice(0, 180))
          .slice(0, 5)
      : undefined;

    const faqs = Array.isArray(parsed.faqs)
      ? parsed.faqs
          .filter(
            (item): item is { question: string; answer: string } =>
              Boolean(item) &&
              typeof (item as any).question === 'string' &&
              typeof (item as any).answer === 'string' &&
              (item as any).question.trim().length >= 5 &&
              (item as any).answer.trim().length >= 10
          )
          .map((item) => ({
            question: item.question.trim().slice(0, 160),
            answer: item.answer.trim().slice(0, 320),
          }))
          .slice(0, 4)
      : undefined;

    if ((summaryFacts && summaryFacts.length > 0) || (faqs && faqs.length > 0)) {
      return { summaryFacts, faqs };
    }
    return null;
  } catch {
    return null;
  }
}

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const body = await readJsonBody<{
    action?: 'generate' | 'publish';
    expectedVersion?: number;
    operationId?: string;
    selectedAssets?: GeoAssetKey[];
    domain?: string;
    siteTitle?: string;
    description?: string;
    crawlerPolicy?: Record<string, boolean>;
    indexNowKey?: string;
    language?: 'zh' | 'en';
    aiEnhance?: boolean;
    bundle?: {
      llmsTxt?: string;
      llmsFullTxt?: string;
      robotsTxt?: string;
      schemaJsonLd?: string;
      sitemapXml?: string;
      indexNowKey?: string;
    };
  }>(ctx.request);

  if (!body || typeof body.domain !== 'string' ||
      (body.action !== undefined && !['generate', 'publish'].includes(body.action)) ||
      (body.expectedVersion !== undefined && (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0)) ||
      (body.operationId !== undefined && (typeof body.operationId !== 'string' || !/^[a-zA-Z0-9_-]{8,128}$/.test(body.operationId))) ||
      [body.siteTitle, body.description, body.indexNowKey].some(v => v !== undefined && typeof v !== 'string') ||
      (body.bundle !== undefined && (!body.bundle || typeof body.bundle !== 'object' || Array.isArray(body.bundle) ||
        [body.bundle.llmsTxt, body.bundle.llmsFullTxt, body.bundle.robotsTxt, body.bundle.schemaJsonLd,
          body.bundle.sitemapXml, body.bundle.indexNowKey].some(v => v !== undefined && typeof v !== 'string'))) ||
      (body.crawlerPolicy !== undefined && (!body.crawlerPolicy || typeof body.crawlerPolicy !== 'object' ||
        Array.isArray(body.crawlerPolicy) || Object.values(body.crawlerPolicy).some(v => typeof v !== 'boolean')))) {
    return errorJson('配置请求格式无效。', 400);
  }
  const action = body.action === 'publish' ? 'publish' : 'generate';
  const selection = body.selectedAssets;
  if (selection !== undefined && !isAssetSelection(selection)) {
    return errorJson('请至少选择一项有效的配置文件。', 400);
  }
  const includes = (key: GeoAssetKey) => !selection || selection.includes(key);
  const domain = (body.domain || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');

  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
    return errorJson('请输入有效的域名（例如 mycool.niux.com）。', 400);
  }

  const domainCheck = validateAndNormalizeTargetUrl(`https://${domain}`);
  if (!domainCheck.ok || domainCheck.hostname !== domain) {
    return errorJson(domainCheck.ok ? '请输入有效的域名（例如 mycool.niux.com）。' : domainCheck.error, 400);
  }

  // Validate custom indexNowKey BEFORE deducting any credits
  const rawCustomIndexNowKey =
    typeof body.bundle?.indexNowKey === 'string' && body.bundle.indexNowKey.trim().length > 0
      ? body.bundle.indexNowKey.trim()
      : typeof body.indexNowKey === 'string' && body.indexNowKey.trim().length > 0
        ? body.indexNowKey.trim()
        : '';
  let validatedCustomIndexNowKey = '';
  if (rawCustomIndexNowKey) {
    const cleanedKey = rawCustomIndexNowKey.replace(/[^a-zA-Z0-9-]/g, '');
    if (cleanedKey !== rawCustomIndexNowKey || cleanedKey.length < 8 || cleanedKey.length > 128) {
      return errorJson('自定义 IndexNow Key 须为 8–128 位，且仅允许字母、数字与连字符 (-)。', 400);
    }
    validatedCustomIndexNowKey = cleanedKey;
  }

  const env = ctx.locals.env;
  const config = await ServerStore.getConfig(env);
  if (!config.geoConfig.enabled && user.role !== 'admin') {
    return errorJson('GEO / SEO 服务当前已暂停维护。', 503);
  }

  if (action === 'generate') {
    // Read prior state before charging so a D1 failure cannot consume credits.
    const existingHosted = await ServerStore.getHostedGeoAssetByDomain(env, domain);
    const required = config.geoConfig.actionCosts.assetGenerate;
    const { totalPoints: available } = await ServerStore.getUserGeoWallet(env, user);
    if (available < required) return json({ error: '生成积分不足。', code: 'INSUFFICIENT_CREDITS', required, available }, 402);

    // Robots needs only the policy. Schema uses the supplied title/description
    // when available; only navigation and sitemap need to discover links.
    const schemaNeedsContext =
      includes('schema') && !(body.siteTitle?.trim() && body.description?.trim());
    const needHomepage = includes('llms') || schemaNeedsContext;
    const needSitemap = includes('llms') || includes('sitemap');
    const needContext = needHomepage || needSitemap;
    const ownHosted = existingHosted?.ownerId === user.id ? existingHosted : null;
    const siteCtx = needContext
      ? await collectRealSiteContext({
        env,
        userId: user.id,
        domain,
        limits: config.geoConfig.probeLimits,
        needHomepage,
        needSitemap,
        hostedSitemapXml: includes('sitemap') ? ownHosted?.sitemapXml : undefined,
      })
      : null;

    const effectiveTitle = (body.siteTitle || '').trim() || siteCtx?.title || domain;
    const effectiveDesc = (body.description || '').trim() || siteCtx?.description || '';
    const effectiveLang = inferLanguage(
      body.language,
      siteCtx?.detectedLang,
      `${effectiveTitle} ${effectiveDesc} ${siteCtx?.cleanMarkdown.slice(0, 200) || ''}`
    );

    let generationSource: AssetGenerationSource = siteCtx?.source || 'deterministic_fallback';
    let summaryFacts: string[] | undefined;
    let faqs: Array<{ question: string; answer: string }> | undefined;

    if (includes('llms') && siteCtx && body.aiEnhance !== false) {
      const enhanced = await tryAiEnhanceAssetFacts({
        env,
        domain,
        language: effectiveLang,
        title: effectiveTitle,
        description: effectiveDesc,
        headings: siteCtx.headings,
        cleanMarkdown: siteCtx.cleanMarkdown,
      });
      if (enhanced) {
        summaryFacts = enhanced.summaryFacts;
        faqs = enhanced.faqs;
        generationSource = 'live_ai_enhanced';
      }
    }

    const bundle = generateGeoAssetBundle({
      domain,
      siteTitle: effectiveTitle,
      description: effectiveDesc || undefined,
      links: siteCtx?.links,
      sitemapLinks: siteCtx?.sitemapLinks,
      headings: siteCtx?.headings,
      summaryFacts,
      faqs,
      crawlerPolicy: body.crawlerPolicy || ownHosted?.crawlerPolicy,
      indexNowKey: validatedCustomIndexNowKey || ownHosted?.indexNowKey,
      language: effectiveLang,
    });
    bundle.sitemapXml = hostedSitemapFallback(siteCtx, bundle.sitemapXml) ?? bundle.sitemapXml;

    const spend = await ServerStore.consumeGeoCredits(
      env,
      user,
      'assetGenerate',
      domain,
      `生成 GEO/SEO 资产包 (${domain})`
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

    return json({
      ok: true,
      action: 'generate',
      domain,
      generationSource,
      bundle: mergeSelectedAssets(bundle, ownHosted, selection),
      wallet: spend.wallet,
      ledgerEntry: spend.ledgerEntry,
    });
  }

  // action === 'publish' -> Native Edge Hosting (must own NIUX subdomain + respect tier quota)
  // Validate custom schemaJsonLd & sitemapXml BEFORE deducting credits to block Stored XSS cleanly
  let validatedCustomSchema = '';
  if (includes('schema') && typeof body.bundle?.schemaJsonLd === 'string' && body.bundle.schemaJsonLd.trim().length > 0) {
    const schemaCheck = validateAndCanonicalizeSchemaJsonLd(body.bundle.schemaJsonLd);
    if (!schemaCheck.ok) {
      return errorJson(schemaCheck.error, 400);
    }
    validatedCustomSchema = schemaCheck.canonical;
  }

  let validatedCustomSitemap = '';
  if (includes('sitemap') && typeof body.bundle?.sitemapXml === 'string' && body.bundle.sitemapXml.trim().length > 0) {
    const sitemapCheck = validateAndRebuildSitemapXml(body.bundle.sitemapXml, domain);
    if (!sitemapCheck.ok) {
      return errorJson(sitemapCheck.error, 400);
    }
    validatedCustomSitemap = sitemapCheck.xml;
  }

  const operationId = body.operationId ?? crypto.randomUUID();
  const operation = await publishOperation(user.id, operationId, { ...body, operationId: undefined });
  const responseFor = (asset: GeoHostedAsset, wallet: UserGeoWallet, ledgerEntry: GeoCreditLedgerEntry,
    generationSource: AssetGenerationSource, replayed = false) => {
    const base = `/edge-assets/${encodeURIComponent(domain)}`;
    return json({ ok: true, action, operationId, replayed, generationSource, asset, wallet, ledgerEntry,
      previewUrls: { llmsTxt: `${base}/llms.txt`, llmsFullTxt: `${base}/llms-full.txt`,
        robotsTxt: `${base}/robots.txt`, sitemapXml: `${base}/sitemap.xml`, schemaJson: `${base}/schema.json`,
        indexNowKeyFile: `${base}/${encodeURIComponent(asset.indexNowKey)}.txt` } });
  };
  const conflict = () => json({ code: 'PUBLISH_CONFLICT', error: '托管配置已变化，请刷新后再发布。' }, 409);
  const domainUnavailable = () => errorJson('仅可发布名下已生效且未过期的 NiuX 域名。请检查域名状态。', 403);
  const preflight = async (recover = false) => {
    const [owned, wallet, existingHosted, receipt] = await Promise.all([
      ServerStore.getPublishTarget(env, domain, user.id),
      ServerStore.getUserGeoWallet(env, user),
      ServerStore.getHostedGeoAssetByDomain(env, domain),
      body.operationId || recover ? ServerStore.getPublishReceipt(env, operation) : null,
    ]);
    if (!owned) return domainUnavailable();
    const ownHosted = existingHosted?.ownerId === user.id ? existingHosted : null;
    if (receipt) {
      const { matches, ...entry } = receipt;
      if (!matches || entry.userId !== user.id || entry.domain !== domain || !ownHosted?.isActive) return conflict();
      return responseFor(ownHosted, wallet, entry, 'deterministic_fallback', true);
    }
    if (body.expectedVersion !== undefined && body.expectedVersion !== (ownHosted?.version ?? 0)) return conflict();
    const cap = hostingLimitAfterGeneration(wallet);
    if (!ownHosted?.isActive && cap !== -1 && wallet.hostedDomainsCount >= cap) {
      return json({ error: `托管名额已满（上限 ${cap}），请升级套餐或购入积分包。`, code: 'TIER_LIMIT_REACHED' }, 403);
    }
    const required = config.geoConfig.actionCosts.edgePublish;
    if (wallet.totalPoints < required) {
      return json({ error: '发布积分不足。', code: 'INSUFFICIENT_CREDITS', required, available: wallet.totalPoints }, 402);
    }
    return { owned, ownHosted, existingHosted };
  };
  const initial = await preflight();
  if (initial instanceof Response) return initial;
  const { owned, ownHosted, existingHosted } = initial;

  const llmsNeedsSource =
    includes('llms') && (!body.bundle?.llmsTxt || !body.bundle?.llmsFullTxt);
  const sitemapNeedsSource = includes('sitemap') && !validatedCustomSitemap;
  const schemaNeedsSource =
    includes('schema') && !validatedCustomSchema && !(body.siteTitle?.trim() && body.description?.trim());
  const needsFallbackBundle = llmsNeedsSource || sitemapNeedsSource || schemaNeedsSource;
  const needHomepage = llmsNeedsSource || schemaNeedsSource;
  const needSitemap = llmsNeedsSource || sitemapNeedsSource;

  let committing = false;
  try {
    const siteCtx = needsFallbackBundle
      ? await collectRealSiteContext({
          env,
          userId: user.id,
          domain,
          limits: config.geoConfig.probeLimits,
          needHomepage,
          needSitemap,
          hostedSitemapXml: sitemapNeedsSource ? ownHosted?.sitemapXml : undefined,
          liveTimeoutCapMs: 2500,
        })
      : null;

    const effectiveTitle = (body.siteTitle || '').trim() || siteCtx?.title || domain;
    const effectiveDesc = (body.description || '').trim() || siteCtx?.description || owned.description;
    const effectiveLang = inferLanguage(
      body.language,
      siteCtx?.detectedLang,
      `${effectiveTitle} ${effectiveDesc || ''}`
    );

    const fallbackBundle = generateGeoAssetBundle({
      domain,
      siteTitle: effectiveTitle,
      description: effectiveDesc,
      links: siteCtx?.links,
      sitemapLinks: siteCtx?.sitemapLinks,
      headings: siteCtx?.headings,
      crawlerPolicy: body.crawlerPolicy || ownHosted?.crawlerPolicy,
      indexNowKey: validatedCustomIndexNowKey || ownHosted?.indexNowKey,
      language: effectiveLang,
    });

    const finalSchemaCheck = validateAndCanonicalizeSchemaJsonLd(
      validatedCustomSchema || fallbackBundle.schemaJsonLd
    );
    if (!finalSchemaCheck.ok) return errorJson(finalSchemaCheck.error, 400);
    const safeSchemaJsonLd = finalSchemaCheck.canonical;

    let safeSitemapXml = validatedCustomSitemap || hostedSitemapFallback(siteCtx, fallbackBundle.sitemapXml) || '';
    if (sitemapNeedsSource && !safeSitemapXml) {
      const check = validateAndRebuildSitemapXml(fallbackBundle.sitemapXml, domain);
      if (!check.ok) return errorJson(check.error, 400);
      safeSitemapXml = check.xml;
    }

    const assets = mergeSelectedAssets({
      llmsTxt: (body.bundle?.llmsTxt || fallbackBundle.llmsTxt).slice(0, 64000),
      llmsFullTxt: (body.bundle?.llmsFullTxt || fallbackBundle.llmsFullTxt).slice(0, 128000),
      robotsTxt: (body.bundle?.robotsTxt || fallbackBundle.robotsTxt).slice(0, 16000),
      schemaJsonLd: safeSchemaJsonLd,
      sitemapXml: safeSitemapXml.slice(0, 64000),
      indexNowKey: fallbackBundle.indexNowKey,
      crawlerPolicy: body.crawlerPolicy || fallbackBundle.crawlerPolicy,
    }, ownHosted, selection);
    committing = true;
    const committed = await ServerStore.publishGeoAsset(env, {
      config, user, domain, operation, registrationId: owned.registrationId, previous: existingHosted,
      asset: { domain, ownerId: user.id, ...assets, isActive: true },
    });
    if (!committed) {
      const current = await preflight(true);
      return current instanceof Response ? current : conflict();
    }
    return responseFor(committed.asset, committed.wallet, committed.ledgerEntry, siteCtx?.source || 'deterministic_fallback');
  } catch (err) {
    console.error('GEO publish failed', err);
    if (!committing) return errorJson('生成配置失败，本次未扣积分。', 503);
    // A lost D1 response is ambiguous. Never issue a separate refund or a new charge.
    try {
      const receipt = await ServerStore.getPublishReceipt(env, operation);
      if (receipt) {
        if (!receipt.matches) return conflict();
        const current = await preflight(true);
        if (current instanceof Response) return current;
      }
    } catch (readError) {
      console.error('GEO publish receipt unavailable', readError);
    }
    return json({ error: '发布结果暂时无法确认，请用原请求重试或刷新核对。', code: 'PUBLISH_UNCONFIRMED', operationId }, 503);
  }
};
