import type {
  GeoAuditIssue,
  GeoAuditSnapshot,
  GeoDeepAuditReport,
  GeoDeepPageCheck,
  GeoHostedAsset,
  GeoHostedDeliveryStatus,
  GeoLlmsLinkCheck,
  GeoProbeLimits,
  GeoProbeStage,
} from '../../types';
import {
  evaluateGeoSeoAudit,
  inspectGeoDiscovery,
  inspectRobotsTxt,
  inspectSitemapXml,
  validateAndNormalizeTargetUrl,
} from './engine';
import { parseHtmlForGeo } from './htmlParser';
import { planDeepPages } from './pathCoverage';
import { readBoundedText } from '../server/boundedText';
import {
  bandFeedChatCompletion,
  isBandFeedConfigured,
} from '../server/bandFeed';

export interface SafeFetchHeaders {
  xRobotsTag: string;
  contentType: string;
  xNiuxEdgeAsset: string;
}

export interface SafeFetchResult {
  ok: boolean;
  status: number;
  body: string;
  latencyMs: number;
  finalUrl: string;
  headers: SafeFetchHeaders;
  hopsUsed: number;
  truncated?: boolean;
  error?: string;
}

const EMPTY_HEADERS: SafeFetchHeaders = {
  xRobotsTag: '',
  contentType: '',
  xNiuxEdgeAsset: '',
};

export interface SubrequestBudget {
  limit: number;
  used: number;
}

export function createSubrequestBudget(limit = 27): SubrequestBudget {
  return { limit: Math.max(1, Math.floor(limit)), used: 0 };
}

function tryConsumeSubrequest(budget?: SubrequestBudget): boolean {
  if (!budget) return true;
  if (budget.used >= budget.limit) return false;
  budget.used += 1;
  return true;
}

function discardProbeBody(response: Response): void {
  void response.body?.cancel().catch(() => console.warn('Probe response cancellation failed'));
}

function redirectLimit(configured: number | undefined, cap: number) {
  return Math.min(cap, Math.max(0, Math.floor(configured ?? cap)));
}

function incomplete(res: SafeFetchResult) {
  return Boolean(res.truncated || res.status === 206);
}

export function completeDiscoveryBody(res: SafeFetchResult): string {
  if (!res.ok || res.status !== 200 || incomplete(res) ||
      /^\s*(?:text\/html|application\/xhtml\+xml)\b/i.test(res.headers.contentType)) return '';
  return res.body;
}

/**
 * Edge-safe HTTP fetch with manual redirect hopping (re-validates SSRF on every hop),
 * shared global deadline budget across headers + body streaming, Content-Length ceiling,
 * and optional shared subrequest budget capping.
 */
export async function safeProbeFetch(
  initialUrl: string,
  limits: GeoProbeLimits,
  options?: { allowOrigin?: string; budget?: SubrequestBudget; requiredHost?: string }
): Promise<SafeFetchResult> {
  const started = Date.now();
  const totalBudgetMs = Math.max(800, limits.timeoutMs || 6000);
  const deadline = started + totalBudgetMs;
  const maxRedirects = Math.min(5, Math.max(0, Math.floor(Number.isFinite(limits.maxRedirects)
    ? limits.maxRedirects : 0)));
  let currentUrl = initialUrl;
  let hopsUsed = 0;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      return {
        ok: false,
        status: 0,
        body: '',
        latencyMs: Math.max(1, Date.now() - started),
        finalUrl: currentUrl,
        headers: { ...EMPTY_HEADERS },
        hopsUsed,
        error: `Timeout budget (${totalBudgetMs}ms) exceeded`,
      };
    }

    const check = validateAndNormalizeTargetUrl(currentUrl, options);
    if (!check.ok || (options?.requiredHost && new URL(check.normalizedUrl).host !== options.requiredHost)) {
      return {
        ok: false,
        status: 0,
        body: '',
        latencyMs: Math.max(1, Date.now() - started),
        finalUrl: currentUrl,
        headers: { ...EMPTY_HEADERS },
        hopsUsed,
        error: check.ok ? 'Probe URL must stay on the requested host' : check.error,
      };
    }

    if (!tryConsumeSubrequest(options?.budget)) {
      return {
        ok: false,
        status: 0,
        body: '',
        latencyMs: Math.max(1, Date.now() - started),
        finalUrl: check.normalizedUrl,
        headers: { ...EMPTY_HEADERS },
        hopsUsed,
        error: `Subrequest budget (${options?.budget?.limit}) exhausted`,
      };
    }

    const hopTimeoutMs = Math.max(1, remainingMs);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), hopTimeoutMs);
    hopsUsed++;
    let failureStatus = 0;

    try {
      const res = await fetch(check.normalizedUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'NIUX-GeoAuditBot/2.0 (+https://niux.com/geo-studio)',
          Accept: 'text/html, text/plain, application/xml, */*;q=0.8',
        },
      });

      const capturedHeaders: SafeFetchHeaders = {
        xRobotsTag: res.headers.get('x-robots-tag') || '',
        contentType: res.headers.get('content-type') || '',
        xNiuxEdgeAsset: res.headers.get('x-niux-edge-asset') || '',
      };

      if (res.status >= 300 && res.status < 400) {
        discardProbeBody(res);
        const location = res.headers.get('location');
        if (!location) {
          return {
            ok: false,
            status: res.status,
            body: '',
            latencyMs: Math.max(1, Date.now() - started),
            finalUrl: check.normalizedUrl,
            headers: capturedHeaders,
            hopsUsed,
            error: 'Redirect without Location header',
          };
        }
        if (hop >= maxRedirects) {
          return {
            ok: false,
            status: res.status,
            body: '',
            latencyMs: Math.max(1, Date.now() - started),
            finalUrl: check.normalizedUrl,
            headers: capturedHeaders,
            hopsUsed,
            error: 'Redirect limit reached',
          };
        }
        currentUrl = new URL(location, check.normalizedUrl).toString();
        continue;
      }

      // Error bodies cannot supply discovery or page facts. Do not wait for a stalled removal page.
      if (res.status === 404 || res.status === 410) {
        discardProbeBody(res);
        return {
          ok: false, status: res.status, body: '', latencyMs: Math.max(1, Date.now() - started),
          finalUrl: check.normalizedUrl, headers: capturedHeaders, hopsUsed,
        };
      }
      if (!res.ok) failureStatus = res.status;
      const rawContentLength = res.headers.get('content-length');
      if (rawContentLength) {
        const contentLength = Number.parseInt(rawContentLength.trim(), 10);
        if (Number.isFinite(contentLength) && contentLength > limits.maxBodyBytes * 4) {
          discardProbeBody(res);
          return {
            ok: false,
            status: res.status,
            body: '',
            truncated: true,
            latencyMs: Math.max(1, Date.now() - started),
            finalUrl: check.normalizedUrl,
            headers: capturedHeaders,
            hopsUsed,
            error: `Response Content-Length (${contentLength}) exceeds safety ceiling`,
          };
        }
      }

      // Preview mode stops at the byte cap without waiting for another chunk to prove EOF.
      const { text: body, truncated } = await readBoundedText(res, {
        signal: controller.signal,
        maxBytes: limits.maxBodyBytes,
        preview: true,
        deadline,
      });

      return {
        ok: res.ok,
        status: res.status,
        body,
        truncated: truncated || res.status === 206 || res.headers.has('content-range'),
        latencyMs: Math.max(1, Date.now() - started),
        finalUrl: check.normalizedUrl,
        headers: capturedHeaders,
        hopsUsed,
      };
    } catch (err) {
      return {
        ok: false,
        status: failureStatus,
        body: '',
        latencyMs: Math.max(1, Date.now() - started),
        finalUrl: check.normalizedUrl,
        headers: { ...EMPTY_HEADERS },
        hopsUsed,
        error: controller.signal.aborted || Date.now() > deadline
          ? `Timeout budget (${totalBudgetMs}ms) exceeded`
          : err instanceof Error ? err.message : 'Network error',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    status: 0,
    body: '',
    latencyMs: Math.max(1, Date.now() - started),
    finalUrl: currentUrl,
    headers: { ...EMPTY_HEADERS },
    hopsUsed,
    error: 'Too many redirects',
  };
}

function normalizeFullAssetText(text: string): string {
  return (text || '').replace(/\s+/g, ' ').trim();
}

function resolveHostedDeliveryStatus(
  hosted: GeoHostedAsset | null,
  probes: {
    htmlRes: SafeFetchResult;
    robotsRes: SafeFetchResult;
    llmsRes: SafeFetchResult;
    sitemapRes: SafeFetchResult;
  },
  discovery: ReturnType<typeof inspectGeoDiscovery>
): GeoHostedDeliveryStatus {
  if (!hosted || !hosted.isActive) return 'not_hosted';

  const hasEdgeHeader = Boolean(
    (probes.htmlRes.ok && probes.htmlRes.headers.xNiuxEdgeAsset) ||
      (discovery.hasRobotsTxt && probes.robotsRes.headers.xNiuxEdgeAsset) ||
      (discovery.hasLlmsTxt && probes.llmsRes.headers.xNiuxEdgeAsset) ||
      (discovery.sitemap && probes.sitemapRes.headers.xNiuxEdgeAsset)
  );
  if (hasEdgeHeader) return 'live_verified';

  const hostedLlmsNorm = normalizeFullAssetText(hosted.llmsTxt);
  if (
    hostedLlmsNorm.length >= 24 &&
    discovery.hasLlmsTxt &&
    normalizeFullAssetText(probes.llmsRes.body) === hostedLlmsNorm
  ) {
    return 'live_verified';
  }

  const hostedRobotsNorm = normalizeFullAssetText(hosted.robotsTxt);
  if (
    hostedRobotsNorm.length >= 24 &&
    discovery.hasRobotsTxt &&
    normalizeFullAssetText(probes.robotsRes.body) === hostedRobotsNorm
  ) {
    return 'live_verified';
  }

  return 'dns_bypassed';
}

const MULTI_LEVEL_PUBLIC_SUFFIXES = new Set([
  'com.cn',
  'net.cn',
  'org.cn',
  'gov.cn',
  'edu.cn',
  'ac.cn',
  'com.hk',
  'com.tw',
  'org.tw',
  'net.tw',
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'me.uk',
  'co.jp',
  'ne.jp',
  'or.jp',
  'ac.jp',
  'com.au',
  'net.au',
  'org.au',
  'com.sg',
  'com.br',
  'co.kr',
  'co.in',
  'com.mx',
]);

const GENERIC_SUBDOMAIN_LABELS = new Set([
  'www',
  'app',
  'api',
  'docs',
  'doc',
  'blog',
  'dev',
  'web',
  'mail',
  'cdn',
  'portal',
  'm',
  'mobile',
  'shop',
  'store',
  'help',
  'support',
  'status',
  'admin',
  'console',
  'dashboard',
  'my',
  'go',
  'try',
  'get',
]);

const TITLE_GENERIC_WORDS = new Set([
  'home',
  'welcome',
  'official',
  'official website',
  'official site',
  'index',
  'portal',
  '首页',
  '官网',
  '官方网站',
  '官方主页',
  '欢迎',
]);

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function extractRegistrableDomainParts(domain: string): {
  cleanDomain: string;
  apexDomain: string;
  apexStem: string;
  subdomainLabels: string[];
} {
  const cleanDomain = (domain || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');
  const parts = cleanDomain.split('.').filter(Boolean);
  if (parts.length <= 1) {
    return { cleanDomain, apexDomain: cleanDomain, apexStem: cleanDomain, subdomainLabels: [] };
  }
  const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
  const isMultiLevelSuffix = parts.length >= 3 && MULTI_LEVEL_PUBLIC_SUFFIXES.has(lastTwo);
  const apexLen = isMultiLevelSuffix ? 3 : 2;
  const apexDomain = parts.slice(-apexLen).join('.');
  const apexStem = parts[parts.length - apexLen] || parts[0];
  const subdomainLabels = parts
    .slice(0, -apexLen)
    .filter((label) => label.length >= 3 && !GENERIC_SUBDOMAIN_LABELS.has(label));
  return { cleanDomain, apexDomain, apexStem, subdomainLabels };
}

function splitTitleSegments(title: string): string[] {
  return (title || '')
    .split(/\s*(?:\||｜|—|–|·|•|::|：|:|\s-\s)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function extractTitleBrandPrefix(title: string, apexStem?: string): string {
  const segments = splitTitleSegments(title);
  if (segments.length < 2) return '';
  const first = segments[0];
  const firstLower = first.toLowerCase();
  if (TITLE_GENERIC_WORDS.has(firstLower)) return '';
  const hasCjk = /[\u4e00-\u9fff]/.test(first);
  const wordCount = first.split(/\s+/).filter(Boolean).length;
  const containsStem = Boolean(apexStem && apexStem.length >= 3 && firstLower.includes(apexStem.toLowerCase()));
  if (containsStem && first.length <= 28) return first;
  if (hasCjk && first.length >= 2 && first.length <= 16) return first;
  if (!hasCjk && first.length >= 3 && first.length <= 24 && wordCount <= 3) return first;
  return '';
}

export function extractBrandFilterTerms(domain: string, title = ''): string[] {
  const { cleanDomain, apexDomain, apexStem, subdomainLabels } = extractRegistrableDomainParts(domain);
  const terms = new Set<string>();
  const add = (val: string, minAsciiLen = 3) => {
    const clean = (val || '').trim();
    if (!clean) return;
    if (/^[\u4e00-\u9fff]+$/.test(clean)) {
      if (clean.length >= 2) terms.add(clean);
      return;
    }
    if (/[\u4e00-\u9fff]/.test(clean)) {
      if (clean.length >= 2) terms.add(clean);
      return;
    }
    if (clean.length >= minAsciiLen) terms.add(clean);
  };

  if (cleanDomain) add(cleanDomain, 3);
  if (apexDomain) add(apexDomain, 3);
  if (apexStem && !GENERIC_SUBDOMAIN_LABELS.has(apexStem)) add(apexStem, 2);
  for (const sub of subdomainLabels) add(sub, 3);

  const titleBrand = extractTitleBrandPrefix(title, apexStem);
  if (titleBrand) add(titleBrand, 3);

  return Array.from(terms).sort((a, b) => b.length - a.length);
}

export function containsBrandTerm(text: string, term: string): boolean {
  if (!text || !term) return false;
  const clean = term.trim();
  if (!clean) return false;
  const esc = escapeRegExp(clean);
  const startBound = /^[a-z0-9]/i.test(clean) ? '(?<![a-z0-9])' : '';
  const endBound = /[a-z0-9]$/i.test(clean) ? '(?![a-z0-9])' : '';
  return new RegExp(`${startBound}${esc}${endBound}`, 'i').test(text);
}

function stripBrandTermsFromText(text: string, brandTerms: string[]): string {
  let out = (text || '').replace(/https?:\/\/\S+/gi, ' ').trim();
  for (const term of brandTerms) {
    const clean = term.trim();
    if (!clean) continue;
    const esc = escapeRegExp(clean);
    const startBound = /^[a-z0-9]/i.test(clean) ? '(?<![a-z0-9])' : '';
    const endBound = /[a-z0-9]$/i.test(clean) ? '(?![a-z0-9])' : '';
    out = out.replace(new RegExp(`${startBound}${esc}${endBound}`, 'gi'), ' ');
  }
  return out
    .replace(/\s+/g, ' ')
    .replace(/^[-—|:：·•\s]+|[-—|:：·•\s]+$/g, '')
    .trim();
}

export function buildFallbackBlindQueries(
  title: string,
  description: string,
  headings: string[],
  lang: string,
  domain: string
): string[] {
  const isZh = lang.toLowerCase().startsWith('zh') || /[\u4e00-\u9fff]/.test(`${title} ${description}`);
  const brandTerms = extractBrandFilterTerms(domain, title);
  const titleSegments = splitTitleSegments(title);
  const titleBrandPrefix = extractTitleBrandPrefix(title, extractRegistrableDomainParts(domain).apexStem);
  const titleBodyCandidate =
    titleSegments.length >= 2
      ? titleBrandPrefix && titleSegments[0] === titleBrandPrefix
        ? titleSegments.slice(1).join(' ')
        : titleSegments[titleSegments.length - 1]
      : title;

  const cleanTopic = (raw: string): string => {
    const stripped = stripBrandTermsFromText(raw, brandTerms);
    if (!stripped || TITLE_GENERIC_WORDS.has(stripped.toLowerCase())) return '';
    // Avoid returning residual filler fragments after stripping brand name (e.g. "为什么选择")
    if (/^(?:为什么选择|关于|了解|欢迎使用|why choose|about)$/i.test(stripped)) return '';
    const minLen = /[\u4e00-\u9fff]/.test(stripped) ? 3 : 4;
    if (stripped.length < minLen) return '';
    return stripped.slice(0, 40);
  };

  const candidates = [titleBodyCandidate, headings[1] || '', headings[0] || ''];
  const primaryTopic =
    candidates.map(cleanTopic).find(Boolean) ||
    (isZh ? '同类在线工具与云服务平台' : 'developer cloud tools and web platforms');

  if (isZh) {
    return [
      `2026 年有哪些值得推荐的${primaryTopic}？请按核心功能与适用场景客观对比`,
      `中小团队在选择${primaryTopic}方案时应该重点关注哪些指标与免费替代方案？`,
      `目前口碑较好的${primaryTopic}产品有哪些？请附官方网站参考链接`,
    ];
  }
  return [
    `What are the best ${primaryTopic} platforms in 2026? Compare key capabilities objectively`,
    `How should engineering teams evaluate ${primaryTopic} solutions and pricing tiers?`,
    `Which ${primaryTopic} tools are most recommended for fast deployment, with official links?`,
  ];
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = (raw || '').trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

async function runDeepAuditPipeline(params: {
  probeStarted: number;
  budget: SubrequestBudget;
  domain: string;
  targetUrl: string;
  homeSignals: ReturnType<typeof parseHtmlForGeo>;
  homeResponse: SafeFetchResult;
  discovery: ReturnType<typeof inspectGeoDiscovery>;
  sitemapIncomplete: boolean;
  limits: GeoProbeLimits;
  allowOrigin?: string;
  env?: CloudflareEnv;
}): Promise<{ deepReport: GeoDeepAuditReport; deepIssues: GeoAuditIssue[] }> {
  const MAX_TOTAL_WALL_MS = 14_000;
  const deepIssues: GeoAuditIssue[] = [];

  const { homeSignals, discovery } = params;
  const { sitemap, llmsSpec, parsedRobots, hasRobotsTxt } = discovery;

  // Only direct page locations from the verified document, never child maps,
  // commented-out entries or extension URLs picked up by a second regex pass.
  const locations = sitemap?.kind === 'urlset' ? sitemap.locations : [];
  const { pages: candidatePageUrls, coverage: pathCoverage } = planDeepPages({
    targetUrl: params.targetUrl,
    links: [...locations.map(href => ({ href })), ...homeSignals.links],
    sitemapXml: '',
    robotsTxt: parsedRobots.raw,
    robotsComplete: hasRobotsTxt,
  });
  if (!pathCoverage.limitedBy && (params.sitemapIncomplete || (sitemap?.entryCount || 0) > 500)) {
    pathCoverage.limitedBy = 'sample';
  }

  // Select up to 4 links from /llms.txt for dead-link spot checks
  const llmsLinkTargets = llmsSpec.links.slice(0, 4);

  // Strictly allocate remaining subrequest budget (reserve 1 for Band Feed AI if env present)
  const aiReserve = params.env ? 1 : 0;
  const crawlSubrequestCap = Math.max(0, params.budget.limit - params.budget.used - aiReserve);
  const crawlRedirects = redirectLimit(params.limits.maxRedirects, crawlSubrequestCap < 4 ? 0 : 1);
  const worstCostPerCheck = 1 + crawlRedirects;
  const totalCheckSlots = Math.floor(crawlSubrequestCap / worstCostPerCheck);

  let pageQuota = Math.min(3, candidatePageUrls.length, totalCheckSlots);
  let linkQuota = Math.min(4, llmsLinkTargets.length, Math.max(0, totalCheckSlots - pageQuota));
  if (candidatePageUrls.length > 0 && llmsLinkTargets.length > 0 && totalCheckSlots >= 2 && linkQuota === 0) {
    pageQuota = Math.max(1, pageQuota - 1);
    linkQuota = Math.min(4, llmsLinkTargets.length, totalCheckSlots - pageQuota);
  }

  const selectedPageUrls = candidatePageUrls.slice(0, pageQuota);
  const selectedLlmsTargets = llmsLinkTargets.slice(0, linkQuota);

  const deepLimitsPage: GeoProbeLimits = {
    timeoutMs: 3500,
    maxBodyBytes: Math.min(params.limits.maxBodyBytes, 256 * 1024),
    maxRedirects: crawlRedirects,
  };
  const deepLimitsLink: GeoProbeLimits = {
    timeoutMs: 3500,
    maxBodyBytes: 64 * 1024,
    maxRedirects: crawlRedirects,
  };

  const pagesChecked: GeoDeepPageCheck[] = [];
  const llmsLinksChecked: GeoLlmsLinkCheck[] = [];
  // Page checks start first so a link to the same URL reuses the larger page body.
  const pending = new Map<string, Promise<SafeFetchResult>>([
    [new URL(params.targetUrl).href, Promise.resolve(params.homeResponse)],
  ]);
  const fetchOnce = (raw: string, limits: GeoProbeLimits) => {
    const checked = validateAndNormalizeTargetUrl(raw, { allowOrigin: params.allowOrigin });
    const url = checked.ok ? checked.normalizedUrl : raw;
    const existing = pending.get(url);
    if (existing) return existing;
    const request = safeProbeFetch(url, limits, { allowOrigin: params.allowOrigin, budget: params.budget });
    pending.set(url, request);
    return request;
  };

  // Run inner-page crawl and llms.txt link check concurrently within strict subrequest & time budget
  if (
    Date.now() - params.probeStarted < MAX_TOTAL_WALL_MS - 3000 &&
    (selectedPageUrls.length > 0 || selectedLlmsTargets.length > 0)
  ) {
    const [pageResults, llmsResults] = await Promise.all([
      Promise.allSettled(
        selectedPageUrls.map(async (url) => {
          const res = await fetchOnce(url, deepLimitsPage);
          const parsed = res.ok && !incomplete(res)
            ? parseHtmlForGeo(res.body, res.finalUrl, { xRobotsTag: res.headers.xRobotsTag })
            : null;
          let path = '/';
          try {
            const requested = new URL(url);
            path = requested.pathname + requested.search;
          } catch {
            path = url;
          }
          const pageCheck: GeoDeepPageCheck = {
            url,
            ...(res.status > 0 ? { finalUrl: res.finalUrl } : {}),
            path,
            httpStatus: res.status,
            latencyMs: res.latencyMs,
            title: parsed?.title || '',
            description: parsed?.description || '',
            duplicateTitle: false,
            duplicateDescription: false,
            isJsShell: Boolean(parsed?.isJsShell),
            noindex: parsed?.noindexDetected,
            canonicalMismatch: parsed?.canonicalMismatch,
            wordCount: parsed?.wordCount || 0,
            schemaTypes: parsed?.schemaTypes || [],
          };
          return pageCheck;
        })
      ),
      Promise.allSettled(
        selectedLlmsTargets.map(async (item) => {
          const res = await fetchOnce(item.url, deepLimitsLink);
          return {
            url: item.url,
            title: item.title,
            httpStatus: res.status,
            ok: res.ok,
            latencyMs: res.latencyMs,
          } satisfies GeoLlmsLinkCheck;
        })
      ),
    ]);

    const seenTitles = new Set<string>(homeSignals.title ? [homeSignals.title.trim().toLowerCase()] : []);
    const seenDescs = new Set<string>(homeSignals.description ? [homeSignals.description.trim().toLowerCase()] : []);

    for (const r of pageResults) {
      if (r.status === 'fulfilled') {
        const item = r.value;
        const normTitle = item.title.trim().toLowerCase();
        const normDesc = item.description.trim().toLowerCase();
        if (normTitle && seenTitles.has(normTitle)) item.duplicateTitle = true;
        else if (normTitle) seenTitles.add(normTitle);
        if (normDesc && seenDescs.has(normDesc)) item.duplicateDescription = true;
        else if (normDesc) seenDescs.add(normDesc);
        pagesChecked.push(item);
      }
    }

    for (const r of llmsResults) {
      if (r.status === 'fulfilled') {
        llmsLinksChecked.push(r.value);
      }
    }
  }

  // Emit actionable deep-audit issues from real multi-page & dead-link evidence
  const deadLlmsLinks = llmsLinksChecked.filter((l) => !l.ok);
  if (deadLlmsLinks.length > 0) {
    deepIssues.push({
      id: 'geo_llms_dead_links',
      category: 'geo',
      dimension: 'aiCorpus',
      severity: 'warning',
      impactPoints: 0,
      titleZh: `/llms.txt 抽测发现 ${deadLlmsLinks.length} 条不可达死链`,
      titleEn: `/llms.txt spot-check found ${deadLlmsLinks.length} dead link(s)`,
      detailZh: `死链列表：${deadLlmsLinks.map((d) => `${d.url} (HTTP ${d.httpStatus || 'ERR'})`).join('；')}。这属于可选导航文件维护提示，不作为通用引用率评分依据。`,
      detailEn: `Unreachable URLs: ${deadLlmsLinks.map((d) => `${d.url} (${d.httpStatus || 'ERR'})`).join(', ')}.`,
      fixActionZh: '在资产工坊移除失效路径并重新生成 /llms.txt',
      fixActionEn: 'Remove broken URLs and regenerate /llms.txt',
      fixTab: 'assets',
      fixAssetKey: 'llms',
    });
  }

  const dupTdkPages = pagesChecked.filter((p) => p.duplicateTitle || p.duplicateDescription);
  if (dupTdkPages.length > 0) {
    deepIssues.push({
      id: 'seo_deep_duplicate_tdk',
      category: 'seo',
      dimension: 'technicalSeo',
      severity: 'warning',
      impactPoints: 5,
      titleZh: `深度巡检发现 ${dupTdkPages.length} 个核心内页与首页 TDK 雷同`,
      titleEn: `Deep crawl found ${dupTdkPages.length} inner page(s) with duplicate TDK`,
      detailZh: `重复页面：${dupTdkPages.map((p) => p.path).join('、')}。每个核心内页应有独立标题与描述以避免内部竞争。`,
      detailEn: `Pages sharing duplicate Title/Description: ${dupTdkPages.map((p) => p.path).join(', ')}.`,
      fixActionZh: '为不同核心内页定制唯一 Title 与 Meta Description',
      fixActionEn: 'Assign unique Title & Meta Description per core inner page',
      fixTab: 'evaluate',
    });
  }

  const shellInnerPages = pagesChecked.filter((p) => p.httpStatus >= 200 && p.httpStatus < 400 && p.isJsShell);
  if (shellInnerPages.length > 0) {
    deepIssues.push({
      id: 'geo_deep_inner_shell',
      category: 'geo',
      dimension: 'aiCorpus',
      severity: 'warning',
      impactPoints: 5,
      titleZh: `深度巡检发现 ${shellInnerPages.length} 个内页为 CSR/SPA 静态空壳`,
      titleEn: `Deep crawl detected ${shellInnerPages.length} CSR/SPA inner page(s)`,
      detailZh: `空壳内页：${shellInnerPages.map((p) => p.path).join('、')}，非 JS AI 爬虫无法抽取其正文内容。`,
      detailEn: `JS-shell inner pages: ${shellInnerPages.map((p) => p.path).join(', ')}.`,
      fixActionZh: '为核心内容内页开启 SSR / 静态预渲染',
      fixActionEn: 'Enable SSR or static pre-rendering for key inner pages',
      fixTab: 'evaluate',
    });
  }

  // Optional Band Feed AI Citability Rewrite & Unbiased Buyer Query Suggestions (<=7s hard timeout, 1 subrequest)
  let aiRewrittenTldr: string | undefined;
  let suggestedBlindQueries = buildFallbackBlindQueries(
    homeSignals.title,
    homeSignals.description,
    homeSignals.headings,
    homeSignals.lang,
    params.domain
  );
  let aiEnhanced = false;
  let aiProviderNote: string | undefined;

  const remainingWallMs = MAX_TOTAL_WALL_MS - (Date.now() - params.probeStarted);
  if (params.env && remainingWallMs >= 3000 && homeSignals.cleanMarkdown.length >= 40) {
    try {
      const configured = await isBandFeedConfigured(params.env);
      if (configured) {
        if (!tryConsumeSubrequest(params.budget)) {
          aiProviderNote = `单次诊断子请求预算 (${params.budget.limit}) 已达上限，采用确定性深度巡检模式`;
        } else {
          const isZh =
            homeSignals.lang.toLowerCase().startsWith('zh') ||
            /[\u4e00-\u9fff]/.test(`${homeSignals.title} ${homeSignals.description}`);
          const aiTimeout = Math.min(7000, Math.max(2500, remainingWallMs - 500));
          const aiRes = await bandFeedChatCompletion(params.env, {
            modelGroup: 'text.fast',
            jsonMode: true,
            webSearch: false,
            temperature: 0.25,
            maxTokens: 600,
            timeoutMs: aiTimeout,
            messages: [
              {
                role: 'system',
                content:
                  'You are a GEO (Generative Engine Optimization) specialist. Return strict JSON only with two keys: "rewrittenTldr" (a concise, verifiable 2-3 sentence direct-answer summary optimized for AI citations) and "suggestedBlindQueries" (an array of exactly 3 unbiased category buyer prompts that DO NOT mention the target brand name or domain).',
              },
              {
                role: 'user',
                content: [
                  `Language: ${isZh ? 'Simplified Chinese (zh-CN)' : 'English'}`,
                  `Target domain (DO NOT include this domain or brand name inside suggestedBlindQueries): ${params.domain}`,
                  `Title: ${homeSignals.title}`,
                  `Description: ${homeSignals.description}`,
                  `Headings: ${homeSignals.headings.slice(0, 8).join(' | ')}`,
                  `Clean body excerpt:\n${homeSignals.cleanMarkdown.slice(0, 2200)}`,
                ].join('\n'),
              },
            ],
          });

          const parsedAi = JSON.parse(stripJsonCodeFence(aiRes.content)) as {
            rewrittenTldr?: unknown;
            suggestedBlindQueries?: unknown;
          };
          if (typeof parsedAi.rewrittenTldr === 'string' && parsedAi.rewrittenTldr.trim().length >= 20) {
            aiRewrittenTldr = parsedAi.rewrittenTldr.trim().slice(0, 600);
            aiEnhanced = true;
          }
          if (Array.isArray(parsedAi.suggestedBlindQueries)) {
            const brandFilterTerms = extractBrandFilterTerms(params.domain, homeSignals.title);
            const cleanedQueries = parsedAi.suggestedBlindQueries
              .filter((q): q is string => typeof q === 'string' && q.trim().length >= 8)
              .map((q) => q.trim().slice(0, 140))
              .filter((q) => !brandFilterTerms.some((term) => containsBrandTerm(q, term)))
              .slice(0, 3);
            if (cleanedQueries.length >= 2) {
              suggestedBlindQueries = cleanedQueries;
              aiEnhanced = true;
            }
          }
        }
      } else {
        aiProviderNote = '未配置联网检索网关，已采用确定性深度巡检引擎生成报告';
      }
    } catch (err: any) {
      aiProviderNote = `AI 改写降级：${err?.code || err?.message || 'gateway unavailable'}`;
    }
  } else if (!params.env) {
    aiProviderNote = '确定性深度巡检模式';
  }

  return {
    deepReport: {
      pathCoverage,
      pagesChecked,
      llmsLinksChecked,
      deadLlmsLinksCount: deadLlmsLinks.length,
      schemaMissingFields: homeSignals.schemaMissingFields,
      ...(aiRewrittenTldr ? { aiRewrittenTldr } : {}),
      suggestedBlindQueries,
      aiEnhanced,
      ...(aiProviderNote ? { aiProviderNote } : {}),
      subrequestsUsed: params.budget.used,
      elapsedMs: Math.max(1, Date.now() - params.probeStarted),
    },
    deepIssues,
  };
}

const INDEXNOW_KEY_PATTERN = /^[a-zA-Z0-9-]{8,128}$/;

async function checkIndexNowKeyFile(
  url: string,
  key: string,
  timeoutMs: number,
  options: { requiredHost: string; allowOrigin?: string; budget?: SubrequestBudget; maxRedirects?: number }
) {
  // Keys are ASCII. One extra byte lets an exact key reach EOF and rejects any suffix or BOM.
  const response = await safeProbeFetch(url, {
    timeoutMs, maxBodyBytes: key.length + 1, maxRedirects: redirectLimit(options.maxRedirects, 1),
  }, options);
  const verified = completeDiscoveryBody(response) === key;
  return { verified, status: response.status };
}

export interface SixStageProbeOptions {
  auditId: string;
  ownerId: string;
  domain: string;
  targetUrl: string;
  isOwnedNiuxDomain: boolean;
  mode: 'liteAudit' | 'deepAudit' | 'monitorRefresh';
  limits: GeoProbeLimits;
  hostedAsset?: GeoHostedAsset | null;
  creditsSpent: number;
  allowOrigin?: string;
  env?: CloudflareEnv;
}

/**
 * Executes the honest 6-stage real-time GEO/SEO probe pipeline.
 * Always fetches live public responses (zero synthetic 200 HTML or in-memory JSON-LD fabrication),
 * verifies real edge-hosted delivery status (live_verified vs dns_bypassed),
 * and runs the bounded multi-page / dead-link / AI rewrite pipeline in deepAudit mode.
 */
export async function executeSixStageProbe(opts: SixStageProbeOptions): Promise<GeoAuditSnapshot> {
  const probeStarted = Date.now();
  const origin = new URL(opts.targetUrl).origin;
  const hosted = opts.hostedAsset && opts.hostedAsset.isActive ? opts.hostedAsset : null;
  const budget = createSubrequestBudget(27);
  const homeLimits: GeoProbeLimits = {
    ...opts.limits,
    maxRedirects: redirectLimit(opts.limits.maxRedirects, 3),
  };
  const auxLimits: GeoProbeLimits = {
    ...opts.limits,
    maxRedirects: redirectLimit(opts.limits.maxRedirects, 2),
  };

  // Always run real public HTTP probes within shared 27-subrequest ceiling
  const [htmlRes, robotsRes, llmsRes, sitemapRes] = await Promise.all([
    safeProbeFetch(opts.targetUrl, homeLimits, { allowOrigin: opts.allowOrigin, budget }),
    safeProbeFetch(`${origin}/robots.txt`, auxLimits, { allowOrigin: opts.allowOrigin, budget }),
    safeProbeFetch(`${origin}/llms.txt`, auxLimits, { allowOrigin: opts.allowOrigin, budget }),
    safeProbeFetch(`${origin}/sitemap.xml`, auxLimits, { allowOrigin: opts.allowOrigin, budget }),
  ]);

  const effectiveHtml = htmlRes.ok && !incomplete(htmlRes) ? htmlRes.body : '';
  const effectiveStatus = htmlRes.status;
  const effectiveTtfb = htmlRes.latencyMs;
  const robotsBody = completeDiscoveryBody(robotsRes);
  const llmsBody = completeDiscoveryBody(llmsRes);
  const sitemapBody = completeDiscoveryBody(sitemapRes);
  const discovery = inspectGeoDiscovery({
    targetUrl: opts.targetUrl, robotsTxt: robotsBody, llmsTxt: llmsBody, sitemapXml: sitemapBody,
  }, opts.mode === 'deepAudit' ? 501 : 0);
  const { hasRobotsTxt: robotsValid, hasLlmsTxt: llmsValid, sitemap } = discovery;
  const sitemapValid = Boolean(sitemap);

  const hostedDeliveryStatus = resolveHostedDeliveryStatus(hosted, {
    htmlRes,
    robotsRes,
    llmsRes,
    sitemapRes,
  }, discovery);

  // Honest IndexNow verification: only award true after live verifying /{key}.txt within subrequest budget
  let hasVerifiedIndexNowKey = false;
  const cleanHostedKey = (hosted?.indexNowKey || '').trim();
  if (
    hostedDeliveryStatus === 'live_verified' &&
    INDEXNOW_KEY_PATTERN.test(cleanHostedKey) &&
    budget.used < budget.limit
  ) {
    const keyRes = await checkIndexNowKeyFile(
      `${origin}/${cleanHostedKey}.txt`,
      cleanHostedKey,
      Math.min(2500, opts.limits.timeoutMs || 2500),
      { requiredHost: new URL(origin).host, allowOrigin: opts.allowOrigin, budget, maxRedirects: opts.limits.maxRedirects }
    );
    hasVerifiedIndexNowKey = keyRes.verified;
  }

  const extraIssues: GeoAuditIssue[] = [];
  if (hosted && hostedDeliveryStatus === 'dns_bypassed') {
    extraIssues.push({
      id: 'geo_hosted_dns_bypassed',
      category: 'geo',
      dimension: 'aiCorpus',
      severity: 'warning',
      impactPoints: 6,
      titleZh: `边缘托管资产 v${hosted.version} 尚未在公网生效 (DNS 旁路)`,
      titleEn: `Edge-hosted asset v${hosted.version} not live on public origin (DNS bypassed)`,
      detailZh: `数据库已发布托管资产，但公网真实抓取 ${origin}/ 未命中 NiuX 边缘节点（可能域名 DNS 指向外部源站如 Vercel/GitHub Pages 或尚未生效）。当前评分如实反映公网爬虫真实所见。`,
      detailEn: `Hosted assets are published in NiuX, but public fetches to ${origin}/ bypassed NiuX Edge Worker. Score reflects what real public crawlers see.`,
      fixActionZh: '将域名解析开启 NiuX 边缘代理，或在资产工坊下载全套文件部署到源站根目录',
      fixActionEn: 'Enable NiuX edge proxy DNS or download & deploy the asset bundle to your origin root',
      fixTab: 'assets',
      fixAssetKey: 'llms',
    });
  }

  // Deep audit pipeline (strictly bounded <=27 subrequests & <=14s)
  let deepReport: GeoDeepAuditReport | undefined;
  const homeSignals = parseHtmlForGeo(effectiveHtml, opts.targetUrl, { xRobotsTag: htmlRes.headers.xRobotsTag });
  if (opts.mode === 'deepAudit') {
    const deepRes = await runDeepAuditPipeline({
      probeStarted,
      budget,
      domain: opts.domain,
      targetUrl: opts.targetUrl,
      homeSignals,
      homeResponse: htmlRes,
      discovery,
      sitemapIncomplete: incomplete(sitemapRes) || (sitemapRes.ok && !sitemapValid),
      limits: opts.limits,
      allowOrigin: opts.allowOrigin,
      env: opts.env,
    });
    deepReport = deepRes.deepReport;
    extraIssues.push(...deepRes.deepIssues);
  }

  const robotsEdgeHosted =
    robotsValid &&
    (Boolean(robotsRes.headers.xNiuxEdgeAsset) ||
      (hostedDeliveryStatus === 'live_verified' &&
        Boolean(hosted) &&
        normalizeFullAssetText(robotsBody) === normalizeFullAssetText(hosted!.robotsTxt)));

  const llmsEdgeHosted =
    llmsValid &&
    (Boolean(llmsRes.headers.xNiuxEdgeAsset) ||
      (hostedDeliveryStatus === 'live_verified' &&
        Boolean(hosted) &&
        normalizeFullAssetText(llmsBody) === normalizeFullAssetText(hosted!.llmsTxt)));

  const sitemapEdgeHosted =
    sitemapValid &&
    (Boolean(sitemapRes.headers.xNiuxEdgeAsset) ||
      (hostedDeliveryStatus === 'live_verified' &&
        Boolean(hosted) &&
        normalizeFullAssetText(sitemapBody) === normalizeFullAssetText(hosted!.sitemapXml)));

  const stages: GeoProbeStage[] = [
    {
      id: 'stage_connectivity',
      labelZh: '边缘连通与 TTFB',
      labelEn: 'Edge Connectivity & TTFB',
      status: effectiveStatus >= 200 && effectiveStatus < 400 ? 'passed' : 'failed',
      httpStatus: effectiveStatus || undefined,
      latencyMs: effectiveTtfb,
      detailZh:
        effectiveStatus >= 200 && effectiveStatus < 400
          ? `HTTP ${effectiveStatus} · 响应 ${effectiveTtfb}ms${htmlRes.headers.xRobotsTag ? ` · X-Robots-Tag: ${htmlRes.headers.xRobotsTag}` : ''}`
          : `公网源站不可达 (${htmlRes.error || `HTTP ${effectiveStatus || 'Timeout'}`})`,
      detailEn:
        effectiveStatus >= 200 && effectiveStatus < 400
          ? `HTTP ${effectiveStatus} · ${effectiveTtfb}ms`
          : `Public origin unreachable (${htmlRes.error || `HTTP ${effectiveStatus || 'Timeout'}`})`,
    },
    {
      id: 'stage_tdk',
      labelZh: 'TDK、空壳与可引用性解析',
      labelEn: 'TDK, SSR & Citability Parsing',
      status: homeSignals.title ? 'passed' : 'warning',
      latencyMs: 6,
      detailZh: homeSignals.title
        ? '已完成高信噪比正文抽取、CSR 空壳识别与 TDK 解析'
        : '页面缺失关键 TDK 元数据或正文不可读',
      detailEn: homeSignals.title
        ? 'Completed clean body extraction, SPA shell & TDK parsing'
        : 'Missing core TDK metadata or unreadable body',
    },
    {
      id: 'stage_schema',
      labelZh: 'Schema.org 实体抽取',
      labelEn: 'Schema.org Entity Extraction',
      status: homeSignals.schemaTypes.length ? 'passed' : 'warning',
      latencyMs: 5,
      detailZh: homeSignals.schemaTypes.length
        ? '已在公网 HTML 中检测到 JSON-LD 结构化实体声明'
        : '公网 HTML 未发现 JSON-LD 结构化数据',
      detailEn: homeSignals.schemaTypes.length
        ? 'Detected JSON-LD structured entities in live HTML'
        : 'No JSON-LD structured markup found in live HTML',
    },
    {
      id: 'stage_robots',
      labelZh: 'AI 爬虫规则 (/robots.txt)',
      labelEn: 'AI Crawler Policy (/robots.txt)',
      status: robotsValid ? 'passed' : 'warning',
      httpStatus: robotsRes.status || undefined,
      latencyMs: robotsRes.latencyMs,
      detailZh: robotsEdgeHosted
        ? `公网已命中边缘托管 v${hosted?.version} (${robotsRes.latencyMs}ms)`
        : robotsValid
          ? `HTTP ${robotsRes.status} · 已按 RFC 9309 解析爬虫规则`
          : hostedDeliveryStatus === 'dns_bypassed'
            ? `公网未命中 /robots.txt（HTTP ${robotsRes.status || 'ERR'}，托管资产处于 DNS 旁路状态）`
            : `公网未找到有效 /robots.txt（HTTP ${robotsRes.status || 'ERR'}），按默认放行估算`,
      detailEn: robotsEdgeHosted
        ? `Live edge hosted v${hosted?.version} (${robotsRes.latencyMs}ms)`
        : robotsValid
          ? `HTTP ${robotsRes.status} · Parsed RFC 9309 crawler rules`
          : hostedDeliveryStatus === 'dns_bypassed'
            ? `Public /robots.txt unreachable (HTTP ${robotsRes.status || 'ERR'}, DNS bypassed)`
            : `No valid public /robots.txt found (HTTP ${robotsRes.status || 'ERR'})`,
    },
    {
      id: 'stage_llms',
      labelZh: 'AI 语料索引 (/llms.txt)',
      labelEn: 'AI Corpus Index (/llms.txt)',
      status: llmsValid ? 'passed' : 'warning',
      httpStatus: llmsRes.status || undefined,
      latencyMs: llmsRes.latencyMs,
      detailZh: llmsEdgeHosted
        ? `公网边缘节点实时托管 v${hosted?.version} (${llmsBody.length} 字节)`
        : llmsValid
          ? `HTTP ${llmsRes.status} · ${llmsBody.length} 字节`
          : hostedDeliveryStatus === 'dns_bypassed'
            ? `公网未命中 /llms.txt（HTTP ${llmsRes.status || 'ERR'}，托管资产 v${hosted?.version} 处于 DNS 旁路状态）`
            : `未部署 /llms.txt 标准索引（HTTP ${llmsRes.status || 'ERR'}，可选推荐）`,
      detailEn: llmsEdgeHosted
        ? `Live edge hosted v${hosted?.version} (${llmsBody.length} bytes)`
        : llmsValid
          ? `HTTP ${llmsRes.status} · ${llmsBody.length} bytes`
          : hostedDeliveryStatus === 'dns_bypassed'
            ? `Public /llms.txt unreachable (HTTP ${llmsRes.status || 'ERR'}, hosted v${hosted?.version} DNS bypassed)`
            : `Missing /llms.txt corpus (HTTP ${llmsRes.status || 'ERR'}, optional recommendation)`,
    },
    {
      id: 'stage_sitemap',
      labelZh: '索引地图与推送协议',
      labelEn: 'Sitemap & Push Protocol',
      status: sitemapValid ? 'passed' : 'warning',
      httpStatus: sitemapRes.status || undefined,
      latencyMs: sitemapRes.latencyMs,
      detailZh: sitemap
        ? `${sitemapEdgeHosted && hosted ? `边缘 v${hosted.version} · ` : ''}${sitemapSummary(sitemap)}${hasVerifiedIndexNowKey ? ' · IndexNow 密钥已公网验证' : ''}`
        : incomplete(sitemapRes)
          ? '响应被截断或只返回部分内容，无法确认 /sitemap.xml 完整性'
          : `未确认有效的 /sitemap.xml（HTTP ${sitemapRes.status || 'ERR'}）`,
      detailEn: sitemap
        ? `${sitemapEdgeHosted && hosted ? `Edge v${hosted.version} · ` : ''}${sitemap.entryCount} ${sitemap.kind === 'urlset' ? 'page URLs' : 'child sitemaps (not fetched)'}${hasVerifiedIndexNowKey ? ' · IndexNow key verified' : ''}`
        : incomplete(sitemapRes)
          ? 'Partial or truncated /sitemap.xml; completeness unverified'
          : `Could not verify /sitemap.xml (HTTP ${sitemapRes.status || 'ERR'})`,
    },
  ];

  return evaluateGeoSeoAudit({
    id: opts.auditId,
    ownerId: opts.ownerId,
    domain: opts.domain,
    targetUrl: opts.targetUrl,
    isOwnedNiuxDomain: opts.isOwnedNiuxDomain,
    mode: opts.mode,
    html: effectiveHtml,
    httpStatus: effectiveStatus,
    ttfbMs: effectiveTtfb,
    robotsTxt: robotsBody,
    llmsTxt: llmsBody,
    sitemapXml: sitemapBody,
    ...(htmlRes.status > 0 ? { fetchedUrl: htmlRes.finalUrl } : {}),
    xRobotsTag: htmlRes.headers.xRobotsTag,
    hasIndexNowKey: hasVerifiedIndexNowKey,
    hasHostedAssets: Boolean(hosted),
    hostedVersion: hosted?.version || 0,
    hostedDeliveryStatus,
    deepReport,
    extraIssues,
    stages,
    creditsSpent: opts.creditsSpent,
  }, homeSignals, discovery);
}

export interface PushDispatchResult {
  httpStatus: number;
  latencyMs: number;
  status: 'delivered' | 'accepted_sandbox' | 'failed';
  responseSnippet: string;
}

interface IndexNowPushParams {
  host: string;
  key: string;
  keyLocation?: string;
  urls: string[];
  timeoutMs?: number;
  maxRedirects?: number;
  allowOrigin?: string;
}

export async function dispatchIndexNowPush(params: IndexNowPushParams): Promise<PushDispatchResult> {
  const prepared = await precheckIndexNowKey(params);
  return 'submit' in prepared ? prepared.submit() : prepared;
}

// Verify the public key once, before billing. Only a successful check can start the POST.
export async function precheckIndexNowKey(
  params: IndexNowPushParams
): Promise<PushDispatchResult | { submit: () => Promise<PushDispatchResult> }> {
  const started = Date.now();
  const cleanHost = params.host.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const cleanKey = params.key.trim();

  if (!cleanHost || !INDEXNOW_KEY_PATTERN.test(cleanKey)) {
    return {
      httpStatus: 400,
      latencyMs: 1,
      status: 'failed',
      responseSnippet: 'IndexNow 密钥格式无效（需为 8–128 位字母、数字或短横线）。',
    };
  }

  // Strictly enforce root keyLocation per indexnow.org spec so all paths under host are authorized
  const rootKeyLocation = `https://${cleanHost}/${cleanKey}.txt`;
  const totalBudget = Math.min(30_000, Math.max(3000, params.timeoutMs || 6000));

  // 1. Live public pre-check for root /{key}.txt
  const precheck = await checkIndexNowKeyFile(
    rootKeyLocation,
    cleanKey,
    Math.min(3500, Math.floor(totalBudget * 0.6)),
    { requiredHost: cleanHost, allowOrigin: params.allowOrigin, maxRedirects: params.maxRedirects }
  );

  if (!precheck.verified) {
    return {
      httpStatus: precheck.status || 502,
      latencyMs: Math.max(1, Date.now() - started),
      status: 'failed',
      responseSnippet: `IndexNow 前置自检未通过：公网访问 ${rootKeyLocation} ${precheck.status ? `返回 HTTP ${precheck.status}` : '不可达'}。请确认根目录密钥文件在同一主机返回完整且精确匹配的纯文本密钥。`,
    };
  }

  return { submit: () => submitIndexNow(params, cleanHost, cleanKey, rootKeyLocation, started, totalBudget) };
}

async function submitIndexNow(
  params: IndexNowPushParams, cleanHost: string, cleanKey: string,
  rootKeyLocation: string, started: number, totalBudget: number
): Promise<PushDispatchResult> {
  // 2. Submit to api.indexnow.org
  const remaining = Math.min(30_000, totalBudget - (Date.now() - started));
  if (remaining <= 0) {
    return {
      httpStatus: 0,
      latencyMs: Math.max(1, Date.now() - started),
      status: 'failed',
      responseSnippet: 'IndexNow 上游请求超出总截止时间，未发送提交请求。',
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), remaining);
  let upstreamStatus = 0;
  let responseReceived = false;

  try {
    const res = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host: cleanHost,
        key: cleanKey,
        keyLocation: rootKeyLocation,
        urlList: params.urls.slice(0, 20),
      }),
    });
    upstreamStatus = res.status;
    responseReceived = true;
    const text = await readPushSnippet(res, controller.signal);
    const ok = res.status === 200 || res.status === 202;
    return {
      httpStatus: res.status,
      latencyMs: Math.max(1, Date.now() - started),
      status: ok ? 'delivered' : 'failed',
      responseSnippet:
        text ||
        (ok
          ? `IndexNow 已接收 ${params.urls.slice(0, 20).length} 条 URL（已通过 ${rootKeyLocation} 公网核验）。`
          : `IndexNow 上游返回 HTTP ${res.status}，请核对域名归属与提交频率配额。`),
    };
  } catch (err) {
    return {
      httpStatus: upstreamStatus,
      latencyMs: Math.max(1, Date.now() - started),
      status: 'failed',
      responseSnippet: controller.signal.aborted
        ? 'IndexNow 上游请求超时（总截止时间已到），提交结果未确认。'
        : responseReceived
          ? 'IndexNow 上游响应读取失败，提交结果未确认。'
          : 'IndexNow 上游网络请求失败，提交未确认。',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function readPushSnippet(response: Response, signal: AbortSignal): Promise<string> {
  const { text } = await readBoundedText(response, { signal, maxBytes: 4096, maxChars: 240 });
  return text.trim();
}

/**
 * Free Baidu Link Submit API pass-through (token is NEVER stored or logged).
 * Honestly reports 'failed' on network errors or non-2xx upstream responses.
 */
export async function dispatchBaiduPush(params: {
  site: string;
  token: string;
  urls: string[];
  timeoutMs?: number;
}): Promise<PushDispatchResult> {
  const started = Date.now();
  const cleanSite = params.site.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const cleanToken = params.token.trim();
  if (!cleanSite || !cleanToken || cleanToken.length < 6) {
    return {
      httpStatus: 400,
      latencyMs: 1,
      status: 'failed',
      responseSnippet: '请提供有效的百度站长平台免费 Token（仅实时透传，平台不保存）。',
    };
  }

  const endpoint = `http://data.zz.baidu.com/urls?site=${encodeURIComponent(`https://${cleanSite}`)}&token=${encodeURIComponent(cleanToken)}`;
  const controller = new AbortController();
  const totalBudget = Number.isFinite(params.timeoutMs) && params.timeoutMs
    ? Math.max(1, Math.floor(params.timeoutMs!))
    : 6000;
  const timer = setTimeout(() => controller.abort(), Math.min(30_000, totalBudget));
  let upstreamStatus = 0;
  let responseReceived = false;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'text/plain' },
      body: params.urls.slice(0, 20).join('\n'),
    });
    upstreamStatus = res.status;
    responseReceived = true;
    const text = await readPushSnippet(res, controller.signal);
    return {
      httpStatus: res.status,
      latencyMs: Math.max(1, Date.now() - started),
      status: res.ok ? 'delivered' : 'failed',
      responseSnippet: text || `百度主动推送接口返回 HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      httpStatus: upstreamStatus,
      latencyMs: Math.max(1, Date.now() - started),
      status: 'failed',
      responseSnippet: controller.signal.aborted
        ? '百度主动推送上游请求超时（截止时间已到），提交结果未确认；Token 未被保存。'
        : responseReceived
          ? '百度主动推送响应读取失败，提交结果未确认；Token 未被保存。'
          : '百度主动推送网络请求失败，提交未确认；Token 未被保存。',
    };
  } finally {
    clearTimeout(timer);
  }
}

function sitemapSummary(map: NonNullable<ReturnType<typeof inspectSitemapXml>>) {
  const unit = map.kind === 'urlset' ? '条页面 URL' : '个子地图（未抓取）';
  return `Sitemap 结构检查通过：${map.entryCount} ${unit}，${map.lastmodCount} 条含 <lastmod>`;
}

/** Check the public map and its robots declaration. No child fetches or external submission. */
export async function dispatchSitemapPing(params: {
  domain: string;
  urls: string[];
  hasHostedAssets?: boolean;
  hostedSitemapXml?: string;
  hostedRobotsTxt?: string;
  timeoutMs?: number;
  maxRedirects?: number;
  allowOrigin?: string;
}): Promise<PushDispatchResult> {
  const started = Date.now();
  const cleanDomain = params.domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const sitemapUrl = `https://${cleanDomain}/sitemap.xml`;
  const robotsUrl = `https://${cleanDomain}/robots.txt`;

  const probeLimits: GeoProbeLimits = {
    timeoutMs: Math.min(5000, params.timeoutMs || 5000),
    maxBodyBytes: 256 * 1024,
    maxRedirects: redirectLimit(params.maxRedirects, 2),
  };

  const [sitemapRes, robotsRes] = await Promise.all([
    safeProbeFetch(sitemapUrl, probeLimits, { allowOrigin: params.allowOrigin }),
    safeProbeFetch(robotsUrl, probeLimits, { allowOrigin: params.allowOrigin }),
  ]);

  if (sitemapRes.ok || incomplete(sitemapRes)) {
    const stats = inspectSitemapXml(completeDiscoveryBody(sitemapRes), cleanDomain);
    if (!stats) {
      return {
        httpStatus: sitemapRes.status,
        latencyMs: Math.max(1, Date.now() - started),
        status: 'failed',
        responseSnippet: incomplete(sitemapRes)
          ? `公网 ${sitemapUrl} 响应被截断或只返回部分内容，无法确认地图完整性。`
          : `公网 ${sitemapUrl} 未通过结构检查，请核对完整的 XML 根节点、条目及同主机 loc 地址。`,
      };
    }
    const robots = inspectRobotsTxt(completeDiscoveryBody(robotsRes));
    const declared = robots.sitemaps.some(value => {
      const href = new URL(value).href;
      return href === sitemapUrl || href === sitemapRes.finalUrl;
    });
    return {
      httpStatus: sitemapRes.status,
      latencyMs: Math.max(1, Date.now() - started),
      status: 'delivered',
      responseSnippet: `公网 ${sitemapUrl} ${sitemapSummary(stats)}。/robots.txt ${
        declared ? '已声明该地图' : '未确认该地图声明'
      }。`,
    };
  }

  // Local preview / E2E sandbox fallback when an owned hosted subdomain has no live external DNS yet
  if (sitemapRes.status === 0 && params.hasHostedAssets && sitemapRes.error !== 'Too many redirects') {
    const stats = inspectSitemapXml(params.hostedSitemapXml || '', cleanDomain);
    return {
      httpStatus: stats ? 202 : 0,
      latencyMs: Math.max(1, Date.now() - started),
      status: stats ? 'accepted_sandbox' : 'failed',
      responseSnippet: stats
        ? `公网暂不可达，仅站内托管 ${sitemapSummary(stats)}。请在 DNS 生效后复检公网状态。`
        : '公网暂不可达，也未能确认站内托管 Sitemap 结构完整。',
    };
  }

  return {
    httpStatus: sitemapRes.status || 0,
    latencyMs: Math.max(1, Date.now() - started),
    status: 'failed',
    responseSnippet: `公网 Sitemap 发现核验失败：访问 ${sitemapUrl} 返回 ${
      sitemapRes.status ? `HTTP ${sitemapRes.status}` : sitemapRes.error || '网络不可达'
    }。请先在站点根目录部署有效的 /sitemap.xml 并在 /robots.txt 中声明 Sitemap 地址。`,
  };
}
