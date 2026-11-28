import type {
  GeoAuditIssue,
  GeoAuditSnapshot,
  GeoDimensionKey,
  GeoDomainComparison,
  GeoEngineStatus,
  GeoLiftSimulation,
  GeoProbeStage,
} from '../../types';
import {
  GEO_DIMENSION_REGISTRY,
  GEO_ENGINE_REGISTRY,
} from './registry';

export interface ValidatedTargetUrl {
  ok: true;
  normalizedUrl: string;
  origin: string;
  hostname: string;
  pathname: string;
}

export interface InvalidTargetUrl {
  ok: false;
  error: string;
}

const PRIVATE_IPV4_PATTERNS = [
  /^127\./,
  /^10\./,
  /^0\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./,
];

function isBlockedHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '::' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host.endsWith('.arpa')
  ) {
    return true;
  }
  // IPv6 private/link-local ranges (fc00::/7, fe80::/10, ::ffff:...)
  if (host.includes(':')) {
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe8') ||
      host.startsWith('fe9') ||
      host.startsWith('fea') ||
      host.startsWith('feb') ||
      host.startsWith('::ffff:')
    ) {
      return true;
    }
    return true; // Reject raw IPv6 literals for SSRF safety
  }
  // Numeric IPv4 check
  if (/^\d+(\.\d+){3}$/.test(host)) {
    if (PRIVATE_IPV4_PATTERNS.some((re) => re.test(host))) {
      return true;
    }
    return true; // Require domain names rather than raw IPs for SEO/GEO auditing
  }
  // Single-label hostnames (no dot)
  if (!host.includes('.')) return true;
  // Basic domain label validation
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(host)) {
    return true;
  }
  return false;
}

/**
 * Validates and normalizes user-supplied URLs with strict SSRF protection.
 */
export function validateAndNormalizeTargetUrl(
  rawInput: string,
  options?: { allowOrigin?: string }
): ValidatedTargetUrl | InvalidTargetUrl {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return { ok: false, error: '请输入需要评测的域名或 URL。' };
  }
  if (trimmed.length > 500) {
    return { ok: false, error: 'URL 长度超过限制。' };
  }
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('file:') ||
    lower.startsWith('ftp:')
  ) {
    return { ok: false, error: '仅支持 http:// 或 https:// 协议。' };
  }

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { ok: false, error: '域名或 URL 格式无效，请检查后重试。' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: '仅支持 http:// 或 https:// 协议。' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: '不允许包含认证凭据的 URL。' };
  }

  const allowedOrigin = options?.allowOrigin ? options.allowOrigin.toLowerCase() : '';
  const isExplicitAllowedSelf = Boolean(allowedOrigin && parsed.origin.toLowerCase() === allowedOrigin);

  if (!isExplicitAllowedSelf && isBlockedHost(parsed.hostname)) {
    return { ok: false, error: '安全限制：禁止探测内网地址、回环地址或无效主机名。' };
  }

  parsed.hash = '';
  const normalizedUrl = parsed.toString();
  return {
    ok: true,
    normalizedUrl,
    origin: parsed.origin,
    hostname: parsed.hostname.toLowerCase(),
    pathname: parsed.pathname || '/',
  };
}

export interface RobotsGroupRule {
  agents: string[];
  allow: string[];
  disallow: string[];
}

export interface ParsedRobotsTxt {
  raw: string;
  groups: RobotsGroupRule[];
  sitemaps: string[];
}

/**
 * Lightweight RFC 9309 robots.txt parser.
 */
export function parseRobotsTxt(raw: string): ParsedRobotsTxt {
  const groups: RobotsGroupRule[] = [];
  const sitemaps: string[] = [];
  if (!raw || typeof raw !== 'string') {
    return { raw: '', groups, sitemaps };
  }

  let current: RobotsGroupRule | null = null;
  let seenDirectiveInGroup = false;

  const lines = raw.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();

    if (key === 'sitemap') {
      if (val) sitemaps.push(val);
      continue;
    }

    if (key === 'user-agent') {
      if (!current || seenDirectiveInGroup) {
        current = { agents: [], allow: [], disallow: [] };
        groups.push(current);
        seenDirectiveInGroup = false;
      }
      if (val) current.agents.push(val.toLowerCase());
      continue;
    }

    if (!current) continue;
    if (key === 'allow') {
      seenDirectiveInGroup = true;
      current.allow.push(val);
    } else if (key === 'disallow') {
      seenDirectiveInGroup = true;
      current.disallow.push(val);
    }
  }

  return { raw, groups, sitemaps };
}

function matchRobotsPath(pattern: string, path: string): number {
  if (!pattern) return -1;
  // Simplified prefix / wildcard matcher per RFC 9309
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  const anchored = pattern.endsWith('$') ? `^${escaped.slice(0, -2)}$` : `^${escaped}`;
  try {
    const re = new RegExp(anchored);
    if (re.test(path)) {
      return pattern.replace(/\*/g, '').length;
    }
  } catch {
    if (path.startsWith(pattern)) return pattern.length;
  }
  return -1;
}

/**
 * Evaluates whether a specific crawler bot can access `path` (default '/').
 */
export function evaluateCrawlerAccess(
  parsed: ParsedRobotsTxt,
  botName: string,
  path = '/'
): { allowed: boolean; explicitRule: boolean; matchedAgent: string } {
  const botLower = botName.toLowerCase();
  const specificGroups = parsed.groups.filter((g) =>
    g.agents.some((a) => a === botLower || (a !== '*' && botLower.includes(a)))
  );
  const wildcardGroups = parsed.groups.filter((g) => g.agents.includes('*'));

  const targetGroups = specificGroups.length > 0 ? specificGroups : wildcardGroups;
  if (targetGroups.length === 0) {
    return { allowed: true, explicitRule: false, matchedAgent: 'implicit-allow' };
  }

  let bestAllow = -1;
  let bestDisallow = -1;

  for (const g of targetGroups) {
    for (const a of g.allow) {
      const score = matchRobotsPath(a, path);
      if (score > bestAllow) bestAllow = score;
    }
    for (const d of g.disallow) {
      if (d === '') continue; // Empty Disallow = allow all
      const score = matchRobotsPath(d, path);
      if (score > bestDisallow) bestDisallow = score;
    }
  }

  const allowed = bestDisallow < 0 || bestAllow >= bestDisallow;
  return {
    allowed,
    explicitRule: specificGroups.length > 0,
    matchedAgent: specificGroups.length > 0 ? botName : '*',
  };
}

export interface ExtractedHtmlSignals {
  title: string;
  description: string;
  canonical: string;
  lang: string;
  hasHreflang: boolean;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  twitterCard: string;
  h1Count: number;
  h2Count: number;
  h3Count: number;
  headings: string[];
  schemaTypes: string[];
  hasFaqPattern: boolean;
  wordCount: number;
  links: Array<{ text: string; href: string }>;
}

function stripTags(input: string): string {
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeBasicEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function extractMetaContent(html: string, attrName: 'name' | 'property', value: string): string {
  const re1 = new RegExp(
    `<meta[^>]*\\b${attrName}=["']${value}["'][^>]*\\bcontent=["']([^"']*)["'][^>]*>`,
    'i'
  );
  const re2 = new RegExp(
    `<meta[^>]*\\bcontent=["']([^"']*)["'][^>]*\\b${attrName}=["']${value}["'][^>]*>`,
    'i'
  );
  const match = html.match(re1) || html.match(re2);
  return match ? decodeBasicEntities(match[1]) : '';
}

function collectSchemaTypes(node: unknown, out: Set<string>): void {
  if (!node) return;
  if (Array.isArray(node)) {
    for (const item of node) collectSchemaTypes(item, out);
    return;
  }
  if (typeof node === 'object') {
    const rec = node as Record<string, unknown>;
    const t = rec['@type'];
    if (typeof t === 'string' && t.trim()) {
      out.add(t.trim());
    } else if (Array.isArray(t)) {
      for (const item of t) {
        if (typeof item === 'string' && item.trim()) out.add(item.trim());
      }
    }
    if (rec['@graph']) collectSchemaTypes(rec['@graph'], out);
  }
}

/**
 * Deterministic regex-based HTML semantic signal extractor (edge-safe, zero heavy DOM parser deps).
 */
export function extractHtmlSignals(html: string, baseUrl: string): ExtractedHtmlSignals {
  const safeHtml = typeof html === 'string' ? html : '';
  const titleMatch = safeHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeBasicEntities(stripTags(titleMatch[1])) : '';

  const description = extractMetaContent(safeHtml, 'name', 'description');
  const ogTitle = extractMetaContent(safeHtml, 'property', 'og:title');
  const ogDescription = extractMetaContent(safeHtml, 'property', 'og:description');
  const ogImage = extractMetaContent(safeHtml, 'property', 'og:image');
  const twitterCard = extractMetaContent(safeHtml, 'name', 'twitter:card');

  const canonicalMatch =
    safeHtml.match(/<link[^>]*\brel=["']canonical["'][^>]*\bhref=["']([^"']+)["'][^>]*>/i) ||
    safeHtml.match(/<link[^>]*\bhref=["']([^"']+)["'][^>]*\brel=["']canonical["'][^>]*>/i);
  const canonical = canonicalMatch ? canonicalMatch[1].trim() : '';

  const langMatch = safeHtml.match(/<html[^>]*\blang=["']([^"']+)["'][^>]*>/i);
  const lang = langMatch ? langMatch[1].trim() : '';

  const hasHreflang = /<link[^>]*\bhreflang=["'][^"']+["'][^>]*>/i.test(safeHtml);

  const h1Matches = [...safeHtml.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)];
  const h2Matches = [...safeHtml.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)];
  const h3Matches = [...safeHtml.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/gi)];

  const headings = [...h1Matches, ...h2Matches]
    .map((m) => decodeBasicEntities(stripTags(m[1])))
    .filter((s) => s.length >= 2)
    .slice(0, 12);

  // Extract Schema.org JSON-LD types
  const schemaSet = new Set<string>();
  const ldMatches = [
    ...safeHtml.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi),
  ];
  for (const m of ldMatches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      collectSchemaTypes(parsed, schemaSet);
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  const bodyText = stripTags(safeHtml);
  // Count words (Latin words + CJK characters)
  const latinWords = (bodyText.match(/[a-zA-Z0-9]+/g) || []).length;
  const cjkChars = (bodyText.match(/[\u4e00-\u9fff]/g) || []).length;
  const wordCount = latinWords + cjkChars;

  const hasFaqPattern =
    schemaSet.has('FAQPage') ||
    /(常见问题|FAQ|Q&A|为什么|如何|怎么)/i.test(headings.join(' ') + ' ' + bodyText.slice(0, 1600));

  // Extract internal links for llms.txt & sitemap.xml generation
  const links: Array<{ text: string; href: string }> = [];
  const seenHref = new Set<string>();
  let origin = '';
  try {
    origin = new URL(baseUrl).origin;
  } catch {
    origin = '';
  }
  const anchorMatches = [...safeHtml.matchAll(/<a[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  for (const m of anchorMatches) {
    if (links.length >= 12) break;
    const rawHref = m[1].trim();
    if (!rawHref || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:') || rawHref.startsWith('javascript:')) {
      continue;
    }
    try {
      const resolved = new URL(rawHref, origin || baseUrl);
      if (origin && resolved.origin !== origin) continue;
      const cleanHref = `${resolved.origin}${resolved.pathname}`;
      if (seenHref.has(cleanHref)) continue;
      seenHref.add(cleanHref);
      const text = decodeBasicEntities(stripTags(m[2])).slice(0, 60) || resolved.pathname;
      links.push({ text, href: cleanHref });
    } catch {
      // Ignore bad href
    }
  }

  return {
    title,
    description,
    canonical,
    lang,
    hasHreflang,
    ogTitle,
    ogDescription,
    ogImage,
    twitterCard,
    h1Count: h1Matches.length,
    h2Count: h2Matches.length,
    h3Count: h3Matches.length,
    headings,
    schemaTypes: [...schemaSet],
    hasFaqPattern,
    wordCount,
    links,
  };
}

export interface EvaluateGeoSeoInput {
  id: string;
  ownerId: string;
  domain: string;
  targetUrl: string;
  isOwnedNiuxDomain: boolean;
  mode: 'liteAudit' | 'deepAudit' | 'monitorRefresh';
  html: string;
  httpStatus: number;
  ttfbMs: number;
  robotsTxt: string;
  llmsTxt: string;
  sitemapXml: string;
  hasIndexNowKey?: boolean;
  hasHostedAssets?: boolean;
  hostedVersion?: number;
  stages: GeoProbeStage[];
  creditsSpent: number;
  createdAt?: string;
}

export function scoreToGrade(score: number): 'A+' | 'A' | 'B' | 'C' | 'D' {
  if (score >= 92) return 'A+';
  if (score >= 82) return 'A';
  if (score >= 68) return 'B';
  if (score >= 52) return 'C';
  return 'D';
}

/**
 * Pure, deterministic GEO + SEO scoring engine driven strictly by GEO_DIMENSION_REGISTRY & GEO_ENGINE_REGISTRY.
 */
export function evaluateGeoSeoAudit(input: EvaluateGeoSeoInput): GeoAuditSnapshot {
  const htmlSignals = extractHtmlSignals(input.html, input.targetUrl);
  const parsedRobots = parseRobotsTxt(input.robotsTxt);
  const hasRobotsTxt = Boolean(input.robotsTxt && input.robotsTxt.trim().length > 10);
  const hasLlmsTxt = Boolean(input.llmsTxt && input.llmsTxt.trim().length > 40);
  const hasSitemapXml = Boolean(
    input.sitemapXml && /<urlset|<sitemapindex/i.test(input.sitemapXml)
  );
  const hasLlmsStructure =
    hasLlmsTxt && /^#\s+.+/m.test(input.llmsTxt) && /https?:\/\//.test(input.llmsTxt);

  const issues: GeoAuditIssue[] = [];

  // 1. Technical SEO (0..100 normalized, registry weight = 25)
  let techScore = 0;
  if (input.httpStatus >= 200 && input.httpStatus < 400) {
    techScore += 20;
    issues.push({
      id: 'seo_http_ok',
      category: 'seo',
      dimension: 'technicalSeo',
      severity: 'passed',
      impactPoints: 0,
      titleZh: `站点可正常访问 (HTTP ${input.httpStatus})`,
      titleEn: `Site reachable (HTTP ${input.httpStatus})`,
      detailZh: `首字节响应时间 ${input.ttfbMs}ms，满足国内外搜索引擎抓取基准。`,
      detailEn: `TTFB ${input.ttfbMs}ms meets crawler latency baseline.`,
      fixActionZh: '保持边缘节点稳定在线',
      fixActionEn: 'Keep edge origin healthy',
    });
  } else {
    issues.push({
      id: 'seo_http_err',
      category: 'seo',
      dimension: 'technicalSeo',
      severity: 'critical',
      impactPoints: 10,
      titleZh: '首页 HTTP 状态异常或无法连通',
      titleEn: 'Homepage HTTP status unreachable',
      detailZh: `探测返回状态码 ${input.httpStatus || 'TIMEOUT'}，搜索引擎无法抓取正文。`,
      detailEn: `Probe returned status ${input.httpStatus || 'TIMEOUT'}.`,
      fixActionZh: '检查域名解析与源站 HTTPS 可达性',
      fixActionEn: 'Check DNS & origin HTTPS availability',
      fixTab: 'evaluate',
    });
  }

  if (htmlSignals.title.length >= 8 && htmlSignals.title.length <= 75) {
    techScore += 20;
  } else {
    issues.push({
      id: 'seo_title_opt',
      category: 'seo',
      dimension: 'technicalSeo',
      severity: htmlSignals.title ? 'warning' : 'critical',
      impactPoints: 5,
      titleZh: htmlSignals.title ? 'Title 标题长度待优化' : '缺失页面 <title> 标签',
      titleEn: htmlSignals.title ? 'Title length needs tuning' : 'Missing <title> tag',
      detailZh: '建议控制核心标题在 12–65 字符之间，前置核心品牌词与业务定位。',
      detailEn: 'Keep <title> within 12-65 characters with brand and primary topic.',
      fixActionZh: '补充精炼标题与品牌关键词',
      fixActionEn: 'Refine page <title> with brand keywords',
      fixTab: 'assets',
      fixAssetKey: 'schema',
    });
  }

  if (htmlSignals.description.length >= 35 && htmlSignals.description.length <= 200) {
    techScore += 20;
  } else {
    issues.push({
      id: 'seo_desc_opt',
      category: 'seo',
      dimension: 'technicalSeo',
      severity: htmlSignals.description ? 'warning' : 'critical',
      impactPoints: 5,
      titleZh: htmlSignals.description ? 'Meta Description 摘要偏短或过长' : '缺失 Meta Description 描述',
      titleEn: htmlSignals.description ? 'Meta description length suboptimal' : 'Missing Meta Description',
      detailZh: 'AI 搜索与传统搜索均高度依赖 Description 生成首屏答案摘要。',
      detailEn: 'Both AI answer engines and search snippets rely on meta description.',
      fixActionZh: '完善 50–155 字核心价值摘要',
      fixActionEn: 'Add concise 50-155 char value summary',
      fixTab: 'assets',
      fixAssetKey: 'llms',
    });
  }

  if (htmlSignals.canonical) {
    techScore += 15;
  } else {
    issues.push({
      id: 'seo_canonical',
      category: 'seo',
      dimension: 'technicalSeo',
      severity: 'warning',
      impactPoints: 4,
      titleZh: '未声明 Canonical 规范链接',
      titleEn: 'Missing Canonical URL tag',
      detailZh: '缺少 rel="canonical" 容易导致带参数 URL 权重分散，降低主域名排名集中度。',
      detailEn: 'Missing rel="canonical" can dilute ranking equity across duplicate URLs.',
      fixActionZh: '在页面头部添加规范链接指向主域名',
      fixActionEn: 'Add rel="canonical" pointing to primary URL',
      fixTab: 'assets',
      fixAssetKey: 'schema',
    });
  }

  if (htmlSignals.ogTitle && htmlSignals.ogDescription) {
    techScore += 15;
  } else {
    issues.push({
      id: 'seo_og_tags',
      category: 'seo',
      dimension: 'technicalSeo',
      severity: 'warning',
      impactPoints: 4,
      titleZh: 'OpenGraph 社交与聚合元数据不完整',
      titleEn: 'Incomplete OpenGraph metadata',
      detailZh: '补全 og:title / og:description 可提升豆包、微信搜一搜与海外社交卡片理解度。',
      detailEn: 'Completing og:title and og:description improves AI cards and social previews.',
      fixActionZh: '补齐 OpenGraph 卡片元标签',
      fixActionEn: 'Add og:title & og:description tags',
      fixTab: 'assets',
      fixAssetKey: 'schema',
    });
  }

  if (htmlSignals.h1Count === 1 && htmlSignals.h2Count >= 1) {
    techScore += 10;
  } else {
    issues.push({
      id: 'seo_headings',
      category: 'seo',
      dimension: 'technicalSeo',
      severity: 'warning',
      impactPoints: 3,
      titleZh: 'H1 / H2 语义层级结构不清晰',
      titleEn: 'H1 / H2 heading hierarchy needs structure',
      detailZh: `当前检测到 H1=${htmlSignals.h1Count}、H2=${htmlSignals.h2Count}，建议保持唯一 H1 并以清晰 H2 组织核心要点。`,
      detailEn: `Detected H1=${htmlSignals.h1Count}, H2=${htmlSignals.h2Count}. Use one H1 and clear H2 sections.`,
      fixActionZh: '优化 H1 唯一主标题与 H2 问答小节',
      fixActionEn: 'Structure single H1 and clear H2 sections',
      fixTab: 'evaluate',
    });
  }

  // 2. AI Corpus / llms.txt (0..100 normalized, registry weight = 25)
  let aiCorpusScore = 0;
  if (hasLlmsTxt) {
    aiCorpusScore += 45;
    if (hasLlmsStructure) {
      aiCorpusScore += 25;
      issues.push({
        id: 'geo_llms_ok',
        category: 'geo',
        dimension: 'aiCorpus',
        severity: 'passed',
        impactPoints: 0,
        titleZh: '已部署规范 /llms.txt AI 语料索引',
        titleEn: 'Standard /llms.txt AI corpus detected',
        detailZh: '符合 llmstxt.org 规范，包含标题摘要与核心页面索引，便于 ChatGPT / Perplexity / DeepSeek 精准引用。',
        detailEn: 'Matches llmstxt.org format with title, summary, and curated URLs.',
        fixActionZh: '定期随核心页面更新同步托管版本',
        fixActionEn: 'Keep hosted /llms.txt updated with key pages',
      });
    } else {
      issues.push({
        id: 'geo_llms_structure',
        category: 'geo',
        dimension: 'aiCorpus',
        severity: 'warning',
        impactPoints: 6,
        titleZh: '/llms.txt 缺少标准 Markdown 标题与链接目录',
        titleEn: '/llms.txt lacks structured Markdown links',
        detailZh: '建议包含 # 站点名称、> 核心定义 与 ## 核心文档链接列表。',
        detailEn: 'Include # Title, > Summary quote, and ## curated page URLs.',
        fixActionZh: '在资产工坊一键生成标准 /llms.txt',
        fixActionEn: 'Generate standard /llms.txt in Asset Studio',
        fixTab: 'assets',
        fixAssetKey: 'llms',
      });
    }
  } else {
    issues.push({
      id: 'geo_llms_missing',
      category: 'geo',
      dimension: 'aiCorpus',
      severity: 'critical',
      impactPoints: 16,
      titleZh: '缺失 /llms.txt AI 语义索引文件',
      titleEn: 'Missing /llms.txt AI corpus file',
      detailZh: '部署 /llms.txt 是当前提升 ChatGPT、Perplexity、DeepSeek、Kimi 引用准确度最直接的 GEO 动作。',
      detailEn: 'Publishing /llms.txt is the highest-leverage GEO action for AI citation accuracy.',
      fixActionZh: '一键生成并边缘托管 /llms.txt',
      fixActionEn: 'Generate & edge-host /llms.txt',
      fixTab: 'assets',
      fixAssetKey: 'llms',
    });
  }

  if (htmlSignals.wordCount >= 180) {
    aiCorpusScore += 18;
  } else {
    issues.push({
      id: 'geo_content_density',
      category: 'geo',
      dimension: 'aiCorpus',
      severity: 'warning',
      impactPoints: 5,
      titleZh: '页面可抽取核心文本密度偏低',
      titleEn: 'Low extractable factual text density',
      detailZh: `当前有效词数约 ${htmlSignals.wordCount}，建议补充清晰的“产品是什么 / 适用场景 / 核心数据”事实段落。`,
      detailEn: `Detected ~${htmlSignals.wordCount} words. Add clear factual summary sections.`,
      fixActionZh: '通过 /llms-full.txt 补充完整事实语料',
      fixActionEn: 'Supplement factual corpus via /llms-full.txt',
      fixTab: 'assets',
      fixAssetKey: 'llms',
    });
  }

  if (htmlSignals.hasFaqPattern) {
    aiCorpusScore += 12;
  } else {
    issues.push({
      id: 'geo_faq_pattern',
      category: 'geo',
      dimension: 'aiCorpus',
      severity: 'warning',
      impactPoints: 4,
      titleZh: '缺少问答式 (FAQ) 语义段落',
      titleEn: 'Missing Q&A / FAQ answer blocks',
      detailZh: '生成式 AI 引擎优先抽取“问题 -> 直接结论”格式，建议添加核心 FAQ。',
      detailEn: 'Generative engines favor direct Question -> Answer blocks.',
      fixActionZh: '生成 FAQPage JSON-LD 与问答语料',
      fixActionEn: 'Generate FAQPage JSON-LD & Q&A corpus',
      fixTab: 'assets',
      fixAssetKey: 'schema',
    });
  }

  // 3. Entity & Schema JSON-LD (0..100 normalized, registry weight = 20)
  let schemaScore = 0;
  const effectiveSchemaCount = htmlSignals.schemaTypes.length + (input.hasHostedAssets ? 2 : 0);
  if (effectiveSchemaCount >= 2) {
    schemaScore = 95;
    issues.push({
      id: 'geo_schema_ok',
      category: 'geo',
      dimension: 'entitySchema',
      severity: 'passed',
      impactPoints: 0,
      titleZh: `已识别结构化实体 (${htmlSignals.schemaTypes.slice(0, 3).join(', ') || 'Edge Hosted JSON-LD'})`,
      titleEn: `Structured Schema detected (${htmlSignals.schemaTypes.slice(0, 3).join(', ') || 'Edge Hosted'})`,
      detailZh: '搜索引擎与大模型知识图谱可直接解析品牌实体、站点结构与问答数据。',
      detailEn: 'Knowledge graphs and AI engines can parse site & organization entities directly.',
      fixActionZh: '保持实体属性与站点更新一致',
      fixActionEn: 'Keep Schema entity metadata synchronized',
    });
  } else if (effectiveSchemaCount === 1) {
    schemaScore = 62;
    issues.push({
      id: 'geo_schema_partial',
      category: 'geo',
      dimension: 'entitySchema',
      severity: 'warning',
      impactPoints: 8,
      titleZh: 'Schema.org JSON-LD 实体类型较单一',
      titleEn: 'Limited Schema.org JSON-LD entity types',
      detailZh: `目前仅识别到 ${htmlSignals.schemaTypes[0]}，建议补充 Organization + FAQPage 提升品牌权威度。`,
      detailEn: `Only ${htmlSignals.schemaTypes[0]} found. Add Organization & FAQPage entities.`,
      fixActionZh: '在资产工坊扩展多实体 JSON-LD',
      fixActionEn: 'Expand multi-entity JSON-LD in Asset Studio',
      fixTab: 'assets',
      fixAssetKey: 'schema',
    });
  } else {
    schemaScore = 15;
    issues.push({
      id: 'geo_schema_missing',
      category: 'geo',
      dimension: 'entitySchema',
      severity: 'critical',
      impactPoints: 14,
      titleZh: '未检测到 Schema.org JSON-LD 结构化数据',
      titleEn: 'Missing Schema.org JSON-LD markup',
      detailZh: '缺少实体声明会显著降低 Google AI Overviews、百度富媒体与大模型品牌识别率。',
      detailEn: 'Missing JSON-LD hurts Google AI Overviews, Baidu rich results & LLM entity accuracy.',
      fixActionZh: '一键生成 WebSite + Organization + FAQPage JSON-LD',
      fixActionEn: 'Generate WebSite + Organization + FAQPage JSON-LD',
      fixTab: 'assets',
      fixAssetKey: 'schema',
    });
  }

  // 4. AI Crawler Governance (0..100 normalized, registry weight = 15)
  const engines: GeoEngineStatus[] = GEO_ENGINE_REGISTRY.map((eng) => {
    const primaryEval = evaluateCrawlerAccess(parsedRobots, eng.primaryBot);
    const secondaryAllowed = eng.secondaryBots
      ? eng.secondaryBots.some((b) => evaluateCrawlerAccess(parsedRobots, b).allowed)
      : false;
    const crawlerAllowed = primaryEval.allowed || secondaryAllowed;
    const llmsReady = !eng.requiresLlmsTxt || hasLlmsTxt;
    const schemaReady = !eng.requiresSchema || effectiveSchemaCount >= 1;
    const pushSupported =
      eng.pushProtocol === 'indexnow'
        ? Boolean(input.hasIndexNowKey || input.hasHostedAssets)
        : eng.pushProtocol === 'baidu'
          ? Boolean(hasSitemapXml)
          : hasSitemapXml;

    let engineScore = 0;
    if (crawlerAllowed) engineScore += 45;
    if (llmsReady) engineScore += 25;
    if (schemaReady) engineScore += 18;
    if (pushSupported) engineScore += 12;

    let status: GeoEngineStatus['status'] = 'ready';
    if (!crawlerAllowed) {
      status = 'blocked';
    } else if (engineScore < 80) {
      status = 'partial';
    }

    let hintZh = '抓取与语料均已就绪，可持续监控引用变化';
    let hintEn = 'Crawler and corpus ready; track ongoing citations';
    if (!crawlerAllowed) {
      hintZh = `robots.txt 阻止了 ${eng.primaryBot}，需放行检索爬虫`;
      hintEn = `robots.txt blocks ${eng.primaryBot}; allow retrieval crawler`;
    } else if (!llmsReady) {
      hintZh = '建议部署 /llms.txt 提升该 AI 平台答案引用权重';
      hintEn = 'Publish /llms.txt to boost citation readiness on this AI platform';
    } else if (!schemaReady) {
      hintZh = '建议补充 Schema.org JSON-LD 增强品牌实体识别';
      hintEn = 'Add Schema.org JSON-LD for stronger entity recognition';
    } else if (!pushSupported) {
      hintZh =
        eng.pushProtocol === 'indexnow'
          ? '配置 IndexNow 密钥并主动推送可加速秒级收录'
          : '补充 sitemap.xml 并配合主动推送可加速收录';
      hintEn =
        eng.pushProtocol === 'indexnow'
          ? 'Enable IndexNow push for rapid indexing'
          : 'Add sitemap.xml & active submission to speed up indexing';
    }

    return {
      engineId: eng.id,
      region: eng.region,
      nameZh: eng.nameZh,
      nameEn: eng.nameEn,
      crawlerBot: eng.primaryBot,
      status,
      crawlerAllowed,
      llmsReady,
      schemaReady,
      pushSupported,
      score: engineScore,
      hintZh,
      hintEn,
    };
  });

  const allowedCount = engines.filter((e) => e.crawlerAllowed).length;
  let crawlerScore = Math.round((allowedCount / engines.length) * 75);
  if (hasRobotsTxt) {
    crawlerScore += 25;
  } else {
    issues.push({
      id: 'geo_robots_missing',
      category: 'geo',
      dimension: 'crawlerAccess',
      severity: 'warning',
      impactPoints: 7,
      titleZh: '缺失针对 AI 爬虫细粒度治理的 robots.txt',
      titleEn: 'Missing AI-aware robots.txt policy',
      detailZh: '显式放行 OAI-SearchBot、PerplexityBot、Baiduspider 与 Bytespider，同时按需管控训练爬虫。',
      detailEn: 'Explicitly allow retrieval bots while optionally governing training bots.',
      fixActionZh: '生成国内外 AI 爬虫精细化 robots.txt',
      fixActionEn: 'Generate AI-aware robots.txt in Asset Studio',
      fixTab: 'assets',
      fixAssetKey: 'robots',
    });
  }
  const blockedEngines = engines.filter((e) => !e.crawlerAllowed);
  if (blockedEngines.length > 0) {
    issues.push({
      id: 'geo_crawler_blocked',
      category: 'geo',
      dimension: 'crawlerAccess',
      severity: 'critical',
      impactPoints: 12,
      titleZh: `robots.txt 阻止了 ${blockedEngines.length} 个主流检索爬虫`,
      titleEn: `robots.txt blocks ${blockedEngines.length} retrieval crawler(s)`,
      detailZh: `受限引擎：${blockedEngines.map((b) => b.nameZh).join('、')}。放行检索爬虫是获得流量的先决条件。`,
      detailEn: `Blocked: ${blockedEngines.map((b) => b.nameEn).join(', ')}.`,
      fixActionZh: '一键修复 robots.txt 放行检索爬虫',
      fixActionEn: 'Fix robots.txt to allow retrieval crawlers',
      fixTab: 'assets',
      fixAssetKey: 'robots',
    });
  } else if (hasRobotsTxt) {
    issues.push({
      id: 'geo_robots_ok',
      category: 'geo',
      dimension: 'crawlerAccess',
      severity: 'passed',
      impactPoints: 0,
      titleZh: '国内外 10 大检索爬虫已全面放行',
      titleEn: 'All 10 global & domestic retrieval crawlers allowed',
      detailZh: 'robots.txt 配置健康，国内外搜索与 AI 检索爬虫均可正常抓取。',
      detailEn: 'robots.txt allows global & domestic retrieval engines cleanly.',
      fixActionZh: '按需在资产工坊微调训练爬虫开关',
      fixActionEn: 'Fine-tune training crawler toggles anytime',
    });
  }

  // 5. Indexing & Push Protocol (0..100 normalized, registry weight = 15)
  let indexPushScore = 0;
  if (hasSitemapXml) {
    indexPushScore += 55;
    issues.push({
      id: 'seo_sitemap_ok',
      category: 'seo',
      dimension: 'indexPush',
      severity: 'passed',
      impactPoints: 0,
      titleZh: '已检测到有效 XML Sitemap 站点地图',
      titleEn: 'Valid XML Sitemap detected',
      detailZh: '支持 Google、Bing、百度与搜狗高效发现全部重点页面。',
      detailEn: 'Enables fast page discovery across Google, Bing, Baidu & Sogou.',
      fixActionZh: '发新页面后结合双通道主动推送',
      fixActionEn: 'Combine with dual-channel push on new pages',
    });
  } else {
    issues.push({
      id: 'seo_sitemap_missing',
      category: 'seo',
      dimension: 'indexPush',
      severity: 'critical',
      impactPoints: 10,
      titleZh: '缺失 /sitemap.xml 站点地图',
      titleEn: 'Missing /sitemap.xml',
      detailZh: '没有 sitemap.xml 会显著拖慢新站与子域名被国内外搜索引擎发现的速度。',
      detailEn: 'Missing sitemap.xml slows down discovery by search engines.',
      fixActionZh: '一键生成并托管 /sitemap.xml',
      fixActionEn: 'Generate & host /sitemap.xml',
      fixTab: 'assets',
      fixAssetKey: 'sitemap',
    });
  }

  if (parsedRobots.sitemaps.length > 0) {
    indexPushScore += 20;
  }
  if (input.hasIndexNowKey || input.hasHostedAssets) {
    indexPushScore += 25;
  } else {
    issues.push({
      id: 'seo_push_ready',
      category: 'seo',
      dimension: 'indexPush',
      severity: 'warning',
      impactPoints: 6,
      titleZh: '尚未启用 IndexNow / 百度双通道主动推送',
      titleEn: 'IndexNow / Baidu active push not configured',
      detailZh: '启用免费 IndexNow 协议与百度主动推送可将收录等待周期从数天缩短至小时级。',
      detailEn: 'Enabling free IndexNow & Baidu push accelerates indexing from days to hours.',
      fixActionZh: '前往推送中心生成 IndexNow 密钥并一键推送',
      fixActionEn: 'Open Push Hub to configure IndexNow & submit URLs',
      fixTab: 'push',
    });
  }

  const dimensionScores: Record<GeoDimensionKey, number> = {
    technicalSeo: Math.min(100, Math.max(0, Math.round(techScore))),
    aiCorpus: Math.min(100, Math.max(0, Math.round(aiCorpusScore))),
    entitySchema: Math.min(100, Math.max(0, Math.round(schemaScore))),
    crawlerAccess: Math.min(100, Math.max(0, Math.round(crawlerScore))),
    indexPush: Math.min(100, Math.max(0, Math.round(indexPushScore))),
  };

  // Weighted composite scores from GEO_DIMENSION_REGISTRY
  let overallWeighted = 0;
  let geoWeighted = 0;
  let geoWeightSum = 0;
  let seoWeighted = 0;
  let seoWeightSum = 0;

  for (const dim of GEO_DIMENSION_REGISTRY) {
    const val = dimensionScores[dim.key];
    overallWeighted += val * (dim.weight / 100);
    if (dim.category === 'geo') {
      geoWeighted += val * dim.weight;
      geoWeightSum += dim.weight;
    } else {
      seoWeighted += val * dim.weight;
      seoWeightSum += dim.weight;
    }
  }

  const overallScore = Math.min(100, Math.max(0, Math.round(overallWeighted)));
  const geoScore = Math.min(100, Math.max(0, Math.round(geoWeightSum > 0 ? geoWeighted / geoWeightSum : overallScore)));
  const seoScore = Math.min(100, Math.max(0, Math.round(seoWeightSum > 0 ? seoWeighted / seoWeightSum : overallScore)));

  // Sort issues: critical first, then warning, then passed
  const sevOrder = { critical: 0, warning: 1, passed: 2 };
  issues.sort((a, b) => sevOrder[a.severity] - sevOrder[b.severity] || b.impactPoints - a.impactPoints);

  return {
    id: input.id,
    ownerId: input.ownerId,
    domain: input.domain,
    targetUrl: input.targetUrl,
    isOwnedNiuxDomain: input.isOwnedNiuxDomain,
    mode: input.mode,
    overallScore,
    geoScore,
    seoScore,
    grade: scoreToGrade(overallScore),
    dimensionScores,
    engines,
    issues,
    stages: input.stages,
    signals: {
      title: htmlSignals.title,
      description: htmlSignals.description,
      canonical: htmlSignals.canonical,
      lang: htmlSignals.lang,
      h1Count: htmlSignals.h1Count,
      h2Count: htmlSignals.h2Count,
      wordCount: htmlSignals.wordCount,
      schemaTypes: htmlSignals.schemaTypes,
      hasRobotsTxt,
      hasLlmsTxt,
      hasSitemapXml,
      hasHostedAssets: Boolean(input.hasHostedAssets),
      hostedVersion: input.hostedVersion || 0,
      ttfbMs: input.ttfbMs,
      httpStatus: input.httpStatus,
    },
    creditsSpent: input.creditsSpent,
    createdAt: input.createdAt || new Date().toISOString(),
  };
}

/**
 * Interactive What-If Optimization Lift Simulator:
 * Computes projected score, 5-dimension uplift, engine ready jump & model-estimated citation/indexing gains.
 */
export function simulateRankingLift(
  audit: GeoAuditSnapshot,
  selectedIssueIds?: string[]
): GeoLiftSimulation {
  const actionable = audit.issues.filter((i) => i.severity !== 'passed' && i.impactPoints > 0);
  const chosenSet = new Set(
    selectedIssueIds && selectedIssueIds.length > 0
      ? selectedIssueIds
      : actionable.map((i) => i.id)
  );
  const selected = actionable.filter((i) => chosenSet.has(i.id));

  const dimensionBefore = { ...audit.dimensionScores };
  const dimensionAfter = { ...audit.dimensionScores };

  for (const issue of selected) {
    const dimMeta = GEO_DIMENSION_REGISTRY.find((d) => d.key === issue.dimension);
    const weight = dimMeta?.weight || 20;
    // Translate overall impactPoints into dimension points cleanly
    const dimBoost = Math.round((issue.impactPoints / weight) * 100);
    dimensionAfter[issue.dimension] = Math.min(100, dimensionAfter[issue.dimension] + dimBoost);
  }

  let projOverall = 0;
  let projGeo = 0;
  let geoW = 0;
  let projSeo = 0;
  let seoW = 0;

  for (const dim of GEO_DIMENSION_REGISTRY) {
    const v = dimensionAfter[dim.key];
    projOverall += v * (dim.weight / 100);
    if (dim.category === 'geo') {
      projGeo += v * dim.weight;
      geoW += dim.weight;
    } else {
      projSeo += v * dim.weight;
      seoW += dim.weight;
    }
  }

  const projectedScore = Math.min(99, Math.max(audit.overallScore, Math.round(projOverall)));
  const projectedGeoScore = Math.min(99, Math.max(audit.geoScore, Math.round(geoW ? projGeo / geoW : projectedScore)));
  const projectedSeoScore = Math.min(99, Math.max(audit.seoScore, Math.round(seoW ? projSeo / seoW : projectedScore)));
  const scoreGain = projectedScore - audit.overallScore;

  const currentReadyEngines = audit.engines.filter((e) => e.status === 'ready').length;
  const fixesLlms = selected.some((i) => i.id === 'geo_llms_missing' || i.id === 'geo_llms_structure');
  const fixesSchema = selected.some((i) => i.id === 'geo_schema_missing' || i.id === 'geo_schema_partial');
  const fixesCrawler = selected.some((i) => i.id === 'geo_crawler_blocked' || i.id === 'geo_robots_missing');
  const fixesPush = selected.some((i) => i.id === 'seo_sitemap_missing' || i.id === 'seo_push_ready');

  const projectedReadyEngines = audit.engines.filter((e) => {
    const crawlerOk = e.crawlerAllowed || fixesCrawler;
    const llmsOk = e.llmsReady || fixesLlms;
    const schemaOk = e.schemaReady || fixesSchema;
    const pushOk = e.pushSupported || fixesPush;
    const est = (crawlerOk ? 45 : 0) + (llmsOk ? 25 : 0) + (schemaOk ? 18 : 0) + (pushOk ? 12 : 0);
    return crawlerOk && est >= 80;
  }).length;

  // Transparent rule-based model estimate (explicitly labeled in UI as model estimate)
  const geoGain = Math.max(0, projectedGeoScore - audit.geoScore);
  const seoGain = Math.max(0, projectedSeoScore - audit.seoScore);
  const estimatedCitationLiftPct = Math.min(185, Math.round(geoGain * 1.65 + (fixesLlms ? 24 : 0)));
  const estimatedIndexingSpeedupPct = Math.min(85, Math.round(seoGain * 0.9 + (fixesPush ? 28 : 0)));

  return {
    currentScore: audit.overallScore,
    projectedScore,
    scoreGain,
    currentGeoScore: audit.geoScore,
    projectedGeoScore,
    currentSeoScore: audit.seoScore,
    projectedSeoScore,
    currentReadyEngines,
    projectedReadyEngines: Math.max(currentReadyEngines, projectedReadyEngines),
    totalEngines: audit.engines.length,
    estimatedCitationLiftPct,
    estimatedIndexingSpeedupPct,
    selectedIssueIds: selected.map((s) => s.id),
    dimensionBefore,
    dimensionAfter,
  };
}

/**
 * Compares earliest baseline audit vs latest verified audit for tangible lift proof.
 */
export function compareBaselineVsLatest(
  baseline: GeoAuditSnapshot,
  latest: GeoAuditSnapshot
): GeoDomainComparison {
  const dimensionDeltas = {} as GeoDomainComparison['dimensionDeltas'];
  for (const dim of GEO_DIMENSION_REGISTRY) {
    const before = baseline.dimensionScores[dim.key] ?? 0;
    const after = latest.dimensionScores[dim.key] ?? 0;
    dimensionDeltas[dim.key] = { before, after, delta: after - before };
  }

  const baseByEngine = new Map(baseline.engines.map((e) => [e.engineId, e]));
  const statusRank = { blocked: 0, partial: 1, ready: 2 };
  const flippedEngines: GeoDomainComparison['flippedEngines'] = [];

  for (const eng of latest.engines) {
    const prev = baseByEngine.get(eng.engineId);
    if (prev && statusRank[eng.status] > statusRank[prev.status]) {
      flippedEngines.push({
        engineId: eng.engineId,
        region: eng.region,
        nameZh: eng.nameZh,
        nameEn: eng.nameEn,
        before: prev.status,
        after: eng.status,
      });
    }
  }

  return {
    domain: latest.domain,
    baselineAuditId: baseline.id,
    latestAuditId: latest.id,
    baselineScore: baseline.overallScore,
    latestScore: latest.overallScore,
    scoreDelta: latest.overallScore - baseline.overallScore,
    geoDelta: latest.geoScore - baseline.geoScore,
    seoDelta: latest.seoScore - baseline.seoScore,
    baselineReadyEngines: baseline.engines.filter((e) => e.status === 'ready').length,
    latestReadyEngines: latest.engines.filter((e) => e.status === 'ready').length,
    dimensionDeltas,
    flippedEngines,
  };
}

/**
 * Pure SVG 5-Dimension Radar Chart Geometry (handles zero NaN cleanly).
 */
export function computeRadarPolygon(
  scores: Record<GeoDimensionKey, number>,
  cx: number,
  cy: number,
  radius: number
): {
  points: string;
  vertices: Array<{ key: GeoDimensionKey; x: number; y: number; labelX: number; labelY: number; value: number }>;
} {
  const dims = GEO_DIMENSION_REGISTRY;
  const n = dims.length;
  const vertices = dims.map((dim, idx) => {
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / n;
    const val = Math.min(100, Math.max(0, Number(scores[dim.key]) || 0));
    const dist = (val / 100) * radius;
    const x = Number((cx + Math.cos(angle) * dist).toFixed(2));
    const y = Number((cy + Math.sin(angle) * dist).toFixed(2));
    const labelDist = radius + 24;
    const labelX = Number((cx + Math.cos(angle) * labelDist).toFixed(2));
    const labelY = Number((cy + Math.sin(angle) * labelDist).toFixed(2));
    return { key: dim.key, x, y, labelX, labelY, value: val };
  });

  return {
    points: vertices.map((v) => `${v.x},${v.y}`).join(' '),
    vertices,
  };
}

export interface TrendMilestone {
  id: string;
  timestamp: string;
  type: 'publish' | 'push';
  label: string;
}

export interface ComputedTrendGeometry {
  overallPath: string;
  geoPath: string;
  seoPath: string;
  areaPath: string;
  points: Array<{
    auditId: string;
    x: number;
    overallY: number;
    geoY: number;
    seoY: number;
    overallScore: number;
    geoScore: number;
    seoScore: number;
    dateLabel: string;
    timeLabel: string;
    createdAt: string;
  }>;
  milestones: Array<{
    id: string;
    x: number;
    type: 'publish' | 'push';
    label: string;
  }>;
}

/**
 * Pure SVG Multi-Series Trend Chart Geometry with Action Milestones (safe for 1 point or flat data).
 */
export function computeMultiSeriesTrend(
  audits: Array<Pick<GeoAuditSnapshot, 'id' | 'overallScore' | 'geoScore' | 'seoScore' | 'createdAt'>>,
  milestones: TrendMilestone[],
  width: number,
  height: number,
  padding = { top: 24, right: 24, bottom: 32, left: 36 }
): ComputedTrendGeometry {
  const sorted = [...audits].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
  if (sorted.length === 0) {
    return { overallPath: '', geoPath: '', seoPath: '', areaPath: '', points: [], milestones: [] };
  }

  const plotW = Math.max(40, width - padding.left - padding.right);
  const plotH = Math.max(40, height - padding.top - padding.bottom);
  const yForScore = (score: number) => {
    const clamped = Math.min(100, Math.max(0, Number(score) || 0));
    return Number((padding.top + plotH - (clamped / 100) * plotH).toFixed(2));
  };

  const count = sorted.length;
  const xForIndex = (idx: number) => {
    if (count === 1) return Number((padding.left + plotW / 2).toFixed(2));
    return Number((padding.left + (idx / (count - 1)) * plotW).toFixed(2));
  };

  const points = sorted.map((a, idx) => {
    const d = new Date(a.createdAt);
    const pad = (n: number) => String(n).padStart(2, '0');
    const dateLabel = Number.isNaN(d.getTime())
      ? a.createdAt.slice(5, 10)
      : `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
    const timeLabel = Number.isNaN(d.getTime())
      ? a.createdAt.slice(5, 16).replace('T', ' ')
      : `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return {
      auditId: a.id,
      x: xForIndex(idx),
      overallY: yForScore(a.overallScore),
      geoY: yForScore(a.geoScore),
      seoY: yForScore(a.seoScore),
      overallScore: a.overallScore,
      geoScore: a.geoScore,
      seoScore: a.seoScore,
      dateLabel,
      timeLabel,
      createdAt: a.createdAt,
    };
  });

  const makeLine = (getter: (p: (typeof points)[number]) => number) =>
    points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${getter(p)}`).join(' ');

  const overallPath = makeLine((p) => p.overallY);
  const geoPath = makeLine((p) => p.geoY);
  const seoPath = makeLine((p) => p.seoY);

  const baselineY = Number((padding.top + plotH).toFixed(2));
  const areaPath =
    points.length > 1
      ? `${overallPath} L ${points[points.length - 1].x} ${baselineY} L ${points[0].x} ${baselineY} Z`
      : '';

  // Map milestones onto time axis cleanly
  const minTs = new Date(sorted[0].createdAt).getTime();
  const maxTs = new Date(sorted[sorted.length - 1].createdAt).getTime();
  const span = Math.max(1, maxTs - minTs);

  const mappedMilestones = milestones.map((m, idx) => {
    const ts = new Date(m.timestamp).getTime();
    let ratio = 0.5;
    if (Number.isFinite(ts) && maxTs > minTs) {
      ratio = Math.min(0.96, Math.max(0.06, (ts - minTs) / span));
    } else {
      ratio = Math.min(0.85, 0.35 + idx * 0.2);
    }
    return {
      id: m.id,
      x: Number((padding.left + ratio * plotW).toFixed(2)),
      type: m.type,
      label: m.label,
    };
  });

  return {
    overallPath,
    geoPath,
    seoPath,
    areaPath,
    points,
    milestones: mappedMilestones,
  };
}

export interface ComputedDimensionSparkline {
  path: string;
  areaPath: string;
  points: Array<{ auditId: string; x: number; y: number; value: number; timeLabel: string }>;
}

/**
 * Pure SVG per-dimension Sparkline geometry across historical audits (safe for 0, 1, or N audits).
 */
export function computeDimensionSparklines(
  audits: Array<Pick<GeoAuditSnapshot, 'id' | 'dimensionScores' | 'createdAt'>>,
  width = 132,
  height = 30
): Record<GeoDimensionKey, ComputedDimensionSparkline> {
  const sorted = [...audits].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
  const padX = 5;
  const padY = 4;
  const plotW = Math.max(20, width - padX * 2);
  const plotH = Math.max(10, height - padY * 2);
  const pad2 = (n: number) => String(n).padStart(2, '0');

  const result = {} as Record<GeoDimensionKey, ComputedDimensionSparkline>;

  for (const dim of GEO_DIMENSION_REGISTRY) {
    if (sorted.length === 0) {
      result[dim.key] = { path: '', areaPath: '', points: [] };
      continue;
    }

    const pts = sorted.map((a, idx) => {
      const val = Math.min(100, Math.max(0, Number(a.dimensionScores?.[dim.key]) || 0));
      const x =
        sorted.length === 1
          ? Number((padX + plotW / 2).toFixed(2))
          : Number((padX + (idx / (sorted.length - 1)) * plotW).toFixed(2));
      const y = Number((padY + plotH - (val / 100) * plotH).toFixed(2));
      const d = new Date(a.createdAt);
      const timeLabel = Number.isNaN(d.getTime())
        ? a.createdAt.slice(5, 16).replace('T', ' ')
        : `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
      return { auditId: a.id, x, y, value: val, timeLabel };
    });

    const path = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
    const baseY = Number((padY + plotH).toFixed(2));
    const areaPath =
      pts.length > 1 ? `${path} L ${pts[pts.length - 1].x} ${baseY} L ${pts[0].x} ${baseY} Z` : '';

    result[dim.key] = { path, areaPath, points: pts };
  }

  return result;
}

