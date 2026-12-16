import type { GeoAuditSnapshot, GeoCitationCheckRecord, GeoHostedAsset } from '../../types';
import { isBlockedHost } from './engine';
import { containsBrandTerm } from './probe';

export const FACT_LIMITS = { days: 30, audits: 3, checks: 8 } as const;
export type FactAsset = Pick<GeoHostedAsset, 'ownerId' | 'domain' | 'isActive' | 'updatedAt' | 'schemaJsonLd' | 'llmsTxt'>;
export type FactCheck = Pick<GeoCitationCheckRecord,
  'ownerId' | 'domain' | 'createdAt' | 'brandName' | 'promptType' | 'queryText' | 'answerExcerpt' | 'citedUrls'>;

type Evidence =
  | { source: 'audit'; trust: 'observed'; fetchedAt: string }
  | { source: 'schema' | 'llms'; trust: 'declared'; fetchedAt: null }
  | { source: 'search'; trust: 'unverified'; fetchedAt: null };

type Candidate = Evidence & {
  kind: 'name' | 'alias' | 'product' | 'title' | 'description' | 'search_title';
  value: string;
  language: string;
  sourceUrl: string;
  recordedAt: string;
  // No per-claim human sign-off exists in any of the three source tables.
  userConfirmedAt: null;
};

export type GeoBrandFact = Candidate;

export function isFactDomain(domain: string): boolean {
  return domain.length <= 253 && /\.[a-z][a-z0-9-]+$/.test(domain) && !isBlockedHost(domain);
}

// Never infer ownership from a redirect title, a stored host flag or a shared parent domain.
function sourceUrl(raw: unknown, domain: string): string | null {
  if (typeof raw !== 'string' || raw.length > 500 || !/^https?:\/\//i.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (url.hostname.replace(/^www\./i, '') !== domain.replace(/^www\./i, '') ||
        url.username || url.password || url.port || url.search) return null;
    return url.origin + url.pathname;
  } catch {
    return null;
  }
}

function text(value: unknown, limit = 240) {
  if (typeof value !== 'string') return '';
  const cleaned = value.trim().replace(/\s+/g, ' ');
  return cleaned.length <= limit ? cleaned : '';
}

function language(value: unknown) {
  return typeof value === 'string' && /^[a-z]{2,3}(?:-[a-z0-9]{1,8}){0,3}$/i.test(value) ? value : 'und';
}

function schemaNodes(raw: string): Record<string, unknown>[] {
  if (!raw || raw.length > 32000) return [];
  try {
    const data = JSON.parse(raw);
    const nodes = Array.isArray(data) ? data : Array.isArray(data?.['@graph']) ? data['@graph'] : [data];
    return nodes.slice(0, 12).filter((node: unknown) => node && typeof node === 'object');
  } catch {
    return [];
  }
}

/** Retrospective matching only. Never return prompts, excerpts, or a prompt-building context. */
function reviewBlindChecks(checks: FactCheck[], facts: Candidate[], domain: string) {
  const terms = new Set([domain]);
  const add = (value: unknown) => {
    const term = text(value, 80).normalize('NFKC').toLowerCase();
    if (term.length >= 2 && /[\p{L}\p{N}]/u.test(term) && !/^(?:home|index|official site|首页|官网|官方网站)$/i.test(term)) {
      terms.add(term);
    }
  };
  for (const check of checks) add(check.brandName); // May be an automatic domain stem, not a confirmed name.
  for (const fact of facts) {
    if (fact.kind === 'alias' || fact.kind === 'product' || fact.kind === 'name') add(fact.value);
  }
  // Only infer an ambiguous label from a homepage heading when there is a single
  // short candidate. A page topic ("云服务平台 | 小牛云") is not another brand.
  for (const fact of facts) {
    if (fact.kind !== 'title' && fact.kind !== 'name') continue;
    if (fact.source === 'audit' && new URL(fact.sourceUrl).pathname !== '/') continue;
    const parts = fact.value.split(/\s-\s|[|｜·—–]/);
    if (parts.length < 2) continue;
    const candidates = parts.map(s => text(s, 24)).filter(s => s && s.split(' ').length <= 3 &&
      !/(?:平台|服务|中心|工具|系统|方案|产品|首页|官网|帮助|文档|定价|对比|指南|\b(?:platform|tools?|services?|pricing|docs|help|home|solutions?))$/i.test(s));
    if (candidates.length === 1) add(candidates[0]);
  }
  const labels = Array.from(terms);
  const matches = (value: string) => {
    const normalized = value.normalize('NFKC');
    return labels.some(term => containsBrandTerm(normalized, term));
  };
  const counts = { blindQuestions: 0, possibleHints: 0, excerptsReviewed: 0, possibleMentions: 0 };
  for (const check of checks) {
    const query = text(check.queryText, 1000);
    if (check.promptType !== 'neutral_category' || !query) continue;
    counts.blindQuestions++;
    if (matches(query)) {
      counts.possibleHints++;
      continue;
    }
    const excerpt = text(check.answerExcerpt, 4000).replace(/https?:\/\/[^\s)>\]，。；！？]+/gi, ' ').trim();
    if (!excerpt) continue;
    counts.excerptsReviewed++;
    if (matches(excerpt)) counts.possibleMentions++;
  }
  return counts;
}

export async function buildGeoFacts(input: {
  ownerId: string;
  domain: string;
  audits: GeoAuditSnapshot[];
  asset?: FactAsset | null;
  checks: FactCheck[];
  now?: number;
}) {
  const { ownerId, asset, now = Date.now() } = input;
  const domain = input.domain.trim().toLowerCase();
  const validScope = Boolean(ownerId.trim()) && isFactDomain(domain);
  const scoped = (row: { ownerId: string; domain: string }) =>
    validScope && row && row.ownerId === ownerId && row.domain === domain;
  const citationDomain = domain.replace(/^www\./i, '');
  const scopedCheck = (row: { ownerId: string; domain: string }) =>
    validScope && row && row.ownerId === ownerId &&
    typeof row.domain === 'string' && row.domain.toLowerCase().replace(/^www\./, '') === citationDomain;
  const recent = (time: string) => {
    const ms = typeof time === 'string' ? Date.parse(time) : NaN;
    return ms <= now && ms >= now - FACT_LIMITS.days * 86400000;
  };
  function history<T extends { ownerId: string; domain: string; createdAt: string }>(rows: T[], limit: number) {
    return rows.filter(row => scoped(row) && recent(row.createdAt))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, limit);
  }
  const audits = history(input.audits, FACT_LIMITS.audits);
  const checks = input.checks.filter(row => scopedCheck(row) && row.promptType === 'neutral_category' && recent(row.createdAt))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, FACT_LIMITS.checks);
  const facts: Candidate[] = [];
  function add(evidence: Evidence, recordedAt: string, url: string, kind: Candidate['kind'], raw: unknown, lang?: unknown) {
    const value = text(raw, kind === 'description' ? 500 : 240);
    const source = sourceUrl(url, domain);
    if (!source || !value || facts.some(f => f.source === evidence.source && f.kind === kind &&
      f.sourceUrl === source && f.value === value)) return;
    facts.push({ ...evidence, kind, value, language: language(lang), sourceUrl: source, recordedAt, userConfirmedAt: null });
  }

  // A later removal supersedes older observations, including pre-finalUrl snapshots.
  // A failed alias invalidates its own history, not independent reads of its old destination.
  const seen = new Set<string>();
  const removedAt = new Map<string, number>();
  for (const audit of audits) {
    if (!sourceUrl(audit.targetUrl, domain)) continue;
    const pages = audit.deepReport?.pagesChecked;
    // Only the response destination identifies the source, never the requested URL.
    const samples = [
      { ...audit.signals, url: audit.targetUrl, finalUrl: audit.signals?.fetchedUrl, noindex: audit.signals?.noindexDetected },
      ...(Array.isArray(pages) ? pages.slice(0, 3) : []),
    ];
    for (const page of samples) {
      if (!page?.httpStatus) continue; // No response: even finalUrl may be an unvisited redirect.
      const requested = sourceUrl(page.url, domain);
      const url = sourceUrl(page?.finalUrl, domain);
      if (page.httpStatus === 404 || page.httpStatus === 410) {
        for (const removed of [requested, url]) {
          if (!removed) continue;
          if (!removedAt.has(removed)) removedAt.set(removed, Date.parse(audit.createdAt));
          seen.add(removed);
        }
        continue;
      }
      if (requested && removedAt.has(requested)) continue;
      if (!url || seen.has(url)) continue;
      seen.add(url);
      if (!(page.httpStatus >= 200 && page.httpStatus < 300) || page.noindex || page.isJsShell || page.canonicalMismatch) continue;
      const observed = { source: 'audit', trust: 'observed', fetchedAt: audit.createdAt } as const;
      const lang = 'lang' in page ? page.lang : undefined;
      add(observed, audit.createdAt, url, 'title', page.title, lang);
      add(observed, audit.createdAt, url, 'description', page.description, lang);
    }
  }

  if (asset && scoped(asset) && asset.isActive && recent(asset.updatedAt)) {
    const schema = { source: 'schema', trust: 'declared', fetchedAt: null } as const;
    const beforeSchema = facts.length;
    for (const node of schemaNodes(asset.schemaJsonLd)) {
      const type = node['@type'];
      if (type !== 'Organization' && type !== 'WebSite' && type !== 'Product' && type !== 'Brand') continue;
      // This is the declared subject URL, not a claim that /schema.json was publicly served.
      const url = sourceUrl(node.url, domain);
      if (!url) continue;
      add(schema, asset.updatedAt, url, type === 'Product' ? 'product' : 'name', node.name, node.inLanguage);
      const aliases = Array.isArray(node.alternateName) ? node.alternateName : [node.alternateName];
      for (const alias of aliases.slice(0, 3)) add(schema, asset.updatedAt, url, 'alias', alias, node.inLanguage);
      add(schema, asset.updatedAt, url, 'description', node.description, node.inLanguage);
      if (facts.length - beforeSchema >= 8) break;
    }
    const llms = { source: 'llms', trust: 'declared', fetchedAt: null } as const;
    const header = typeof asset.llmsTxt === 'string' ? asset.llmsTxt.slice(0, 1500).trimStart() : '';
    const title = /^#[ \t]+(.+)/.exec(header);
    if (title) {
      const url = `https://${domain}/llms.txt`;
      add(llms, asset.updatedAt, url, 'title', title[1]);
      add(llms, asset.updatedAt, url, 'description', /^#[^\n]+\n\s*>[ \t]+(.+)/.exec(header)?.[1]);
    }
  }

  const searched = new Set<string>();
  for (const check of checks) {
    if (!Array.isArray(check.citedUrls)) continue;
    for (const item of check.citedUrls.slice(0, 20)) {
      if (item?.source !== 'grounding') continue;
      const url = sourceUrl(item.url, domain);
      const title = text(item.title);
      if (!url || !title || title.toLowerCase() === domain || searched.has(url) || searched.size >= 4) continue;
      if ((removedAt.get(url) ?? -Infinity) >= Date.parse(check.createdAt)) continue;
      searched.add(url);
      add({ source: 'search', trust: 'unverified', fetchedAt: null }, check.createdAt, url, 'search_title', title);
    }
  }
  return {
    domain, windowDays: FACT_LIMITS.days,
    facts,
    review: reviewBlindChecks(checks, facts, domain),
  };
}

export type GeoFactsReport = Awaited<ReturnType<typeof buildGeoFacts>>;
