import type { GeoAuditSnapshot, GeoCitationCheckRecord } from '../../types';
import { hostIsOwned } from './visibility';

type Check = Pick<GeoCitationCheckRecord,
  'id' | 'ownerId' | 'domain' | 'createdAt' | 'queryText' | 'promptType' |
  'mentioned' | 'domainCited' | 'citedUrls' | 'competitorDomains'
>;
type Audit = Pick<GeoAuditSnapshot, 'id' | 'ownerId' | 'domain' | 'createdAt' | 'mode' | 'deepReport'>;

export type GeoGapKind = 'brand_not_mentioned' | 'no_owned_source' | 'shared_competitor_source' | 'content_page_missing';
export type GeoGapSuggestion = 'faq' | 'definition' | 'comparison' | 'sources';
export const GAP_WINDOW_DAYS = 30;
export const GAP_QUESTION_LIMIT = 20;

function newestFirst(a: Pick<Check, 'createdAt' | 'id'>, b: Pick<Check, 'createdAt' | 'id'>) {
  return b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
}

function normalize(text: string) {
  return text.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

function parseWebUrl(raw: string) {
  try {
    const url = new URL(raw);
    return (url.protocol === 'https:' || url.protocol === 'http:') &&
      !url.username && !url.password && !url.port ? url : null;
  } catch {
    return null;
  }
}

function hostKey(value: string) {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/^www\./, '').replace(/\.$/, '') : '';
}

type SourceEvidence = 'direct' | 'inferred' | 'aggregate';
type OfficialSource = 'direct' | 'inferred' | 'missing' | 'unknown';

function searchEvidence(check: Check, domain: string) {
  const external = new Map<string, SourceEvidence>();
  let official: OfficialSource = 'unknown';
  let unresolved = false;
  const redirectHost = 'vertexaisearch.cloud.google.com';

  const urls = Array.isArray(check.citedUrls) ? check.citedUrls : [];
  for (const item of urls) {
    if (item?.source !== 'grounding' && item?.source !== 'grounding_title') continue;
    const inferred = item.source === 'grounding_title';
    const url = parseWebUrl(item.url);
    const redirect = Boolean(url && (url.hostname === redirectHost || url.hostname.endsWith(`.${redirectHost}`)));
    const host = hostKey(inferred ? (item.host || '') : (url?.hostname || ''));
    if (!url || !/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(host) ||
        (inferred && !redirect) || (!inferred && redirect)) {
      unresolved = true;
      continue;
    }
    const evidence = inferred ? 'inferred' : 'direct';
    if (hostIsOwned(host, domain)) {
      if (official !== 'direct') official = evidence;
    } else if (external.get(host) !== 'direct') {
      external.set(host, evidence);
    }
  }

  // The producer caps URL details at 20 but aggregates competitors before truncation.
  // Untyped legacy records and inline links alone are never search evidence.
  if (urls.length === 20 && urls.every((u) => u?.source === 'grounding' || u?.source === 'grounding_title')
      && Array.isArray(check.competitorDomains)) {
    for (const item of check.competitorDomains) {
      const host = hostKey(item?.domain || '');
      if (item?.count > 0 && /^[a-z0-9.-]+\.[a-z0-9-]+$/.test(host) && !hostIsOwned(host, domain) &&
          host !== redirectHost && !external.has(host)) {
        external.set(host, 'aggregate');
      }
    }
  }
  const directExternal = [...external.values()].some((evidence) => evidence === 'direct');
  if (official === 'unknown' && directExternal && !unresolved && !check.domainCited) {
    official = 'missing';
  }
  return { official, external };
}

// Only claim a gap in sampled, usable inner pages. A missing or failed crawl is not evidence.
function pageSample(audit: Audit | undefined, domain: string) {
  const pages = [];
  const seen = new Set<string>();
  const checked = audit?.deepReport?.pagesChecked;
  for (const page of Array.isArray(checked) ? checked : []) {
    if (!page || page.httpStatus !== 200 ||
        page.noindex || page.isJsShell || page.canonicalMismatch) continue;
    // New snapshots retain the redirect destination; legacy snapshots without it
    // cannot prove which site served the inspected content.
    const url = parseWebUrl(page.finalUrl || '');
    if (!url || hostKey(url.hostname) !== hostKey(domain) || url.pathname === '/' || url.search) continue;
    const destination = url.origin + url.pathname;
    if (seen.has(destination)) continue;
    let path = url.pathname;
    try {
      path = decodeURIComponent(path);
    } catch {
      // Keep a malformed path encoded; its title and description are still useful.
    }
    const text = normalize(`${page.title || ''} ${page.description || ''} ${path}`);
    if (!page.title?.trim() && !page.description?.trim() && (page.wordCount ?? 0) < 30) continue;
    seen.add(destination);
    pages.push({
      text,
      words: new Set(text.match(/[a-z0-9]+/g)),
      preferred: /\/(?:help|docs?|products?|support|faq|guides?)(?:\/|$)|帮助中心|产品介绍/i.test(`${path} ${page.title}`),
      reference: { url: destination, title: page.title || path },
    });
  }
  return pages;
}

const filler = /(?:什么是|是什么|为什么|什么|怎么|如何|有哪些|哪些|哪个|哪家|怎样|多少|可以|值得|推荐|最好|好用|适合|请问|选择|比较|对比|区别|平台|工具|服务|一个|我们|你们|的|和|与|及|了|吗|呢|是|\bset\s+up\b)/gu;
const stopWords = new Set([
  'an', 'and', 'are', 'as', 'best', 'by', 'can', 'compare', 'comparison', 'do', 'does', 'for',
  'from', 'how', 'in', 'is', 'it', 'me', 'my', 'of', 'on', 'or', 'platform', 'platforms',
  'recommend', 'service', 'services', 'should', 'the', 'to', 'tool', 'tools', 'use', 'vs',
  'what', 'when', 'where', 'which', 'who', 'why', 'with', 'you', 'your',
]);

export function topicTerms(query: string) {
  const terms = new Set<string>();
  for (const part of normalize(query).replace(filler, ' ').match(/\p{Script=Han}+|[a-z0-9]+/gu) ?? []) {
    if (part.length < 2 || stopWords.has(part) || /^\d+$/.test(part)) continue;
    if (/\p{Script=Han}/u.test(part)) {
      // Adjacent characters preserve compounds even when a tokenizer splits 域名 into 域 / 名.
      for (let i = 1; i < part.length; i++) terms.add(part.slice(i - 1, i + 1));
    } else {
      terms.add(part);
    }
  }
  return [...terms];
}

function pageCoverage(query: string, pages: ReturnType<typeof pageSample>) {
  if (!pages.length) return { coverage: 'unknown', reference: null } as const;
  const terms = topicTerms(query);
  if (!terms.length) return { coverage: 'unknown', reference: null } as const;
  // A lexical match suggests a page to review, not independent verification of a claim.
  const best = pages.map((page) => ({
    page,
    hits: terms.filter((term) => /[a-z]/.test(term) ? page.words.has(term) : page.text.includes(term)).length,
  })).filter(({ hits }) => hits * 2 >= terms.length)
    .sort((a, b) => b.hits - a.hits || Number(b.page.preferred) - Number(a.page.preferred))[0];
  return best
    ? { coverage: 'matched', reference: best.page.reference } as const
    : { coverage: 'not_found', reference: null } as const;
}

function suggestionsFor(query: string, gaps: GeoGapKind[]) {
  const suggestions = new Set<GeoGapSuggestion>();
  if (gaps.includes('brand_not_mentioned') || gaps.includes('content_page_missing')) {
    if (/什么是|是什么|定义|含义|\b(what (is|are)|define|definition)\b/.test(query)) {
      suggestions.add('definition');
    } else if (/对比|比较|区别|推荐|哪个好|哪家|\b(vs|versus|compare|comparison|best|alternatives?)\b/.test(query)) {
      suggestions.add('comparison');
    } else {
      suggestions.add('faq');
    }
  }
  if (gaps.includes('shared_competitor_source')) suggestions.add('comparison');
  if (gaps.includes('no_owned_source')) suggestions.add('sources');
  return [...suggestions];
}

/** Visibility checks omit www, whereas audit snapshots use the exact project host. */
export function analyzeCitationGaps(input: {
  ownerId: string;
  domain: string;
  checks: readonly Check[];
  audits: readonly Audit[];
  now?: number;
}) {
  const { ownerId } = input;
  const now = input.now ?? Date.now();
  const since = now - GAP_WINDOW_DAYS * 86400000;
  const recent = (createdAt: string) => {
    const timestamp = Date.parse(createdAt);
    return Number.isFinite(timestamp) && timestamp >= since && timestamp <= now;
  };
  const domain = input.domain.trim().toLowerCase();
  const citationDomain = hostKey(domain);
  const inScope = (item: Pick<Check, 'ownerId' | 'domain'>) =>
    Boolean(ownerId.trim() && domain && item?.ownerId === ownerId && typeof item.domain === 'string');
  const audit = input.audits
    .filter((a) => inScope(a) && a.domain.toLowerCase() === domain && recent(a.createdAt) && a.mode === 'deepAudit' && a.deepReport)
    .sort(newestFirst)[0];
  const pages = pageSample(audit, domain);
  const blind = input.checks
    .filter((c) => inScope(c) && hostKey(c.domain) === citationDomain && recent(c.createdAt) && c.promptType === 'neutral_category')
    .sort(newestFirst).slice(0, GAP_QUESTION_LIMIT);

  // One vote per distinct buyer question, including after a same-question retest.
  const seen = new Set<string>();
  const frequency = new Map<string, number>();
  const samples = [];
  for (const check of blind) {
    const query = normalize(check.queryText).replace(/[?!.。]+$/, '').trim();
    if (!query || seen.has(query)) continue;
    seen.add(query);
    const { official, external } = searchEvidence(check, citationDomain);
    for (const [host, evidence] of external) {
      if (evidence === 'direct') frequency.set(host, (frequency.get(host) ?? 0) + 1);
    }
    samples.push({ check, query, official, external });
  }
  const sharedSources = [...frequency]
    .filter(([, count]) => count >= 2)
    .map(([host, count]) => ({ host, count }))
    .sort((a, b) => b.count - a.count || a.host.localeCompare(b.host));

  const questions = samples.map(({ check, query, official, external }) => {
    const { coverage, reference } = pageCoverage(query, pages);
    const sources = [...external].map(([host, evidence]) => ({
      host, evidence, shared: evidence === 'direct' && (frequency.get(host) ?? 0) >= 2,
    }));
    const gaps: GeoGapKind[] = [];
    if (!check.mentioned) gaps.push('brand_not_mentioned');
    if (official === 'missing') gaps.push('no_owned_source');
    if (sources.some((s) => s.shared)) gaps.push('shared_competitor_source');
    if (coverage === 'not_found') gaps.push('content_page_missing');
    return {
      queryText: check.queryText, createdAt: check.createdAt, official, coverage, reference, sources,
      gaps, suggestions: suggestionsFor(query, gaps),
    };
  });

  return {
    domain,
    audit: audit ? { createdAt: audit.createdAt, sampledPages: pages.length } : null,
    summary: {
      questions: questions.length,
      notMentioned: questions.filter((q) => q.gaps.includes('brand_not_mentioned')).length,
      sourceEvaluable: questions.filter((q) => q.official === 'direct' || q.official === 'missing').length,
      withExternalSources: questions.filter((q) => q.sources.some((s) => s.evidence === 'direct')).length,
      noOwnedSource: questions.filter((q) => q.official === 'missing').length,
      pageEvaluable: questions.filter((q) => q.coverage !== 'unknown').length,
      missingPages: questions.filter((q) => q.coverage === 'not_found').length,
    },
    sharedSources,
    questions,
  };
}

export type GeoGapReport = ReturnType<typeof analyzeCitationGaps>;
