import type { APIRoute } from 'astro';
import type {
  GeoCitationCheckRecord,
  GeoCitationCompetitorItem,
  GeoCitationPromptType,
  GeoCitationUrlItem,
  User,
} from '../../../types';
import { validateAndNormalizeTargetUrl } from '../../../lib/geo/engine';
import { classifyOwnedSource, hasDirectOwnedSource, hostIsOwned, selectCitedUrls } from '../../../lib/geo/visibility';
import {
  BandFeedError,
  bandFeedChatCompletion,
  isBandFeedConfigured,
  getConfiguredBandFeed,
  type BandFeedGroundingCitation,
} from '../../../lib/server/bandFeed';
import { assertCsrf, errorJson, json, readJsonBody, requireAuth } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

// Stage-1 Blind System Prompt: STRICTLY brand-agnostic & domain-agnostic to eliminate confirmation bias.
const BLIND_WEB_SEARCH_SYSTEM_PROMPT =
  'You are an objective, independent industry researcher answering a real user question using live web search. Provide an unbiased, factual recommendation with concrete options, clear pros/cons, and official website references when relevant. Respond in the same language as the user question.';

const FATAL_GATEWAY_CODES = new Set([
  'WEB_SEARCH_UNSUPPORTED',
  'TENANT_DAILY_LIMIT_EXCEEDED',
  'BAND_FEED_UNCONFIGURED',
  'BAND_FEED_AI_DISABLED',
  'BAND_FEED_AUTH_FAILED',
  'UNAUTHORIZED',
  'INVALID_TOKEN',
  'INSUFFICIENT_SCOPE',
  'TENANT_INACTIVE',
  'GENERATION_DISABLED',
  'ALL_CHANNELS_UNAVAILABLE',
  'RATE_LIMITED',
  'BAND_FEED_HTTP_401',
  'BAND_FEED_HTTP_403',
]);

const MULTI_LEVEL_PUBLIC_SUFFIXES = new Set([
  'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'ac.cn', 'edu.cn',
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk',
  'com.hk', 'net.hk', 'org.hk', 'edu.hk',
  'com.tw', 'org.tw', 'net.tw', 'idv.tw',
  'co.jp', 'or.jp', 'ne.jp', 'ac.jp', 'go.jp',
  'com.au', 'net.au', 'org.au', 'edu.au',
  'co.kr', 'or.kr', 'ne.kr',
  'com.sg', 'com.br', 'com.mx', 'co.in', 'org.in', 'co.za', 'co.nz',
]);

const GENERIC_SUBDOMAIN_STOPWORDS = new Set([
  'www', 'app', 'api', 'docs', 'doc', 'blog', 'dev', 'web', 'mail',
  'smtp', 'imap', 'cdn', 'portal', 'admin', 'studio', 'hub', 'auth',
  'login', 'sso', 'm', 'mobile', 'wap', 'static', 'assets', 'img',
  'media', 'help', 'support', 'status', 'dashboard', 'console', 'panel',
  'cloud', 'shop', 'store', 'forum', 'news', 'test', 'staging', 'beta',
  'demo', 'com', 'net', 'org', 'gov', 'edu',
]);

const NON_DOMAIN_EXTENSIONS = new Set([
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'rb', 'go', 'rs', 'java', 'php', 'cpp',
  'css', 'scss', 'less', 'html', 'htm', 'xml', 'json', 'yaml', 'yml', 'toml', 'md', 'txt',
  'csv', 'pdf', 'zip', 'tar', 'gz', 'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico',
  'mp4', 'mp3', 'wav', 'woff', 'woff2', 'ttf', 'eot', 'exe', 'dmg', 'apk',
]);

function normalizeDomain(raw: string): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/^www\./, '');
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function deriveDomainStem(domain: string): string {
  const clean = normalizeDomain(domain);
  const parts = clean.split('.').filter(Boolean);
  if (parts.length <= 1) return clean;

  let suffixCount = 1;
  if (parts.length >= 3) {
    const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
    if (MULTI_LEVEL_PUBLIC_SUFFIXES.has(lastTwo)) {
      suffixCount = 2;
    }
  }

  const hostLabels = parts.slice(0, parts.length - suffixCount);
  if (hostLabels.length === 0) return parts[0] || clean;
  const apexStem = hostLabels[hostLabels.length - 1];
  const subLabels = hostLabels.slice(0, -1);

  for (const sub of subLabels) {
    if (sub.length >= 3 && !GENERIC_SUBDOMAIN_STOPWORDS.has(sub)) {
      return sub;
    }
  }
  return apexStem || parts[0] || clean;
}

export function buildBrandTerms(
  domain: string,
  explicitBrandName?: string,
  aliases?: string[]
): string[] {
  const terms = new Set<string>();
  const add = (val?: string) => {
    const clean = (val || '').trim();
    if (clean.length >= 2) terms.add(clean);
  };

  const hasExplicitBrand = Boolean(explicitBrandName && explicitBrandName.trim().length > 0);
  if (hasExplicitBrand) {
    add(explicitBrandName);
  }
  add(domain);

  const stem = deriveDomainStem(domain);
  const lowerStem = stem.toLowerCase();
  const isStemAllowed =
    stem.length >= 3 &&
    !GENERIC_SUBDOMAIN_STOPWORDS.has(lowerStem) &&
    (!hasExplicitBrand || stem.length >= 4);
  if (isStemAllowed) {
    add(stem);
  }

  if (Array.isArray(aliases)) {
    for (const a of aliases.slice(0, 6)) {
      const cleanAlias = (a || '').trim();
      if (cleanAlias.length >= 2 && !GENERIC_SUBDOMAIN_STOPWORDS.has(cleanAlias.toLowerCase())) {
        add(cleanAlias);
      }
    }
  }
  return Array.from(terms);
}

export function matchesTerm(text: string, term: string): boolean {
  if (!text || !term) return false;
  const cleanTerm = term.trim();
  if (!cleanTerm) return false;
  const firstChar = cleanTerm[0];
  const lastChar = cleanTerm[cleanTerm.length - 1];
  const needsPrefixBoundary = /[a-z0-9]/i.test(firstChar);
  const needsSuffixBoundary = /[a-z0-9]/i.test(lastChar);
  const pattern = `${needsPrefixBoundary ? '(?<![a-z0-9])' : ''}${escapeRegExp(cleanTerm)}${needsSuffixBoundary ? '(?![a-z0-9])' : ''}`;
  return new RegExp(pattern, 'i').test(text);
}

function detectPromptType(queryText: string, terms: string[]): GeoCitationPromptType {
  for (const term of terms) {
    if (matchesTerm(queryText, term)) {
      return 'branded_control';
    }
  }
  return 'neutral_category';
}

function cleanHostCandidate(rawHost: string): string | null {
  const host = rawHost.trim().toLowerCase().replace(/^www\./, '').replace(/\.+$/, '');
  if (!host || !host.includes('.')) return null;
  if (host === 'vertexaisearch.cloud.google.com' || host.endsWith('.vertexaisearch.cloud.google.com')) {
    return null;
  }
  const parts = host.split('.');
  const tld = parts[parts.length - 1] || '';
  if (!/^[a-z]{2,24}$/.test(tld)) return null;
  if (NON_DOMAIN_EXTENSIONS.has(tld)) return null;
  if (parts.some((p) => !p || p.length > 63 || !/^[a-z0-9-]+$/.test(p))) return null;
  return host;
}

export function extractHostFromGroundingTitle(title?: string): string | null {
  const raw = (title || '').trim();
  if (!raw) return null;

  if (/^https?:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      const cleaned = cleanHostCandidate(u.hostname);
      if (cleaned) return cleaned;
    } catch {
      // fall through
    }
  }

  const directMatch = raw.match(/^([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:[/:?#].*)?$/i);
  if (directMatch) {
    const cleaned = cleanHostCandidate(directMatch[1]);
    if (cleaned) return cleaned;
  }

  const candidates: string[] = [];
  const parenMatches = raw.matchAll(/[（(]([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:\/[^)）]*)?[)）]/gi);
  for (const m of parenMatches) {
    const cleaned = cleanHostCandidate(m[1]);
    if (cleaned) candidates.push(cleaned);
  }

  const tokenMatches = raw.matchAll(
    /\b([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+)\b/gi
  );
  for (const m of tokenMatches) {
    const cleaned = cleanHostCandidate(m[1]);
    if (cleaned) candidates.push(cleaned);
  }

  const uniqueCandidates = [...new Set(candidates)];
  // A title containing multiple domains (for example "example.com vs other.com")
  // does not identify which URL the redirect represents. Keep it unresolved.
  return uniqueCandidates.length === 1 ? uniqueCandidates[0] : null;
}

function extractUrlsFromText(content: string): string[] {
  const matches = content.match(/https?:\/\/[^\s)\]>"'`]+/gi) || [];
  return matches.map((u) => u.replace(/[.,;:!?]+$/, ''));
}

export function parseStageTwoGrounding(params: {
  content: string;
  groundingCitations?: BandFeedGroundingCitation[];
  targetDomain: string;
  brandTerms: string[];
}): {
  mentioned: boolean;
  mentionRank: number | null;
  domainCited: boolean;
  citedUrls: GeoCitationUrlItem[];
  competitorDomains: GeoCitationCompetitorItem[];
  answerExcerpt: string;
} {
  const { content, groundingCitations, targetDomain, brandTerms } = params;

  // 1. Deterministic brand/alias mention & first paragraph rank
  const prose = content.replace(/https?:\/\/[^\s)\]>"'`，。；！？、]+/gi, ' ');
  const paragraphs = prose
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  let mentioned = false;
  let mentionRank: number | null = null;
  for (let i = 0; i < paragraphs.length; i++) {
    if (brandTerms.some((term) => matchesTerm(paragraphs[i], term))) {
      mentioned = true;
      mentionRank = i + 1;
      break;
    }
  }
  // Process returned search sources first; a repeated inline link cannot downgrade them.
  const urlMap = new Map<string, GeoCitationUrlItem>();
  const addUrl = (rawUrl: string, grounded: boolean, title?: string) => {
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
      const normalizedUrl = parsed.toString();
      const rawHost = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const isVertexRedirect =
        rawHost === 'vertexaisearch.cloud.google.com' ||
        rawHost.endsWith('.vertexaisearch.cloud.google.com');
      const resolvedTitleHost = isVertexRedirect && grounded ? extractHostFromGroundingTitle(title) : null;
      const effectiveHost = resolvedTitleHost || rawHost;
      const owned = hostIsOwned(effectiveHost, targetDomain);
      const existing = urlMap.get(normalizedUrl);
      if (!existing) {
        urlMap.set(normalizedUrl, {
          url: normalizedUrl,
          source: !grounded ? 'inline' : resolvedTitleHost ? 'grounding_title' : 'grounding',
          title: title?.trim() || effectiveHost,
          host: effectiveHost,
          isOwnedDomain: owned,
        });
      } else {
        if (resolvedTitleHost && (!existing.host || existing.host.endsWith('vertexaisearch.cloud.google.com'))) {
          existing.host = effectiveHost;
          existing.isOwnedDomain = owned;
          existing.source = 'grounding_title';
        }
        if (title && (!existing.title || existing.title === existing.host || existing.title === rawHost)) {
          existing.title = title.trim();
        }
      }
    } catch {
      // Ignore malformed URL
    }
  };

  if (Array.isArray(groundingCitations)) {
    for (const c of groundingCitations) {
      if (c?.url) addUrl(c.url, true, c.title);
    }
  }
  for (const inlineUrl of extractUrlsFromText(content)) {
    addUrl(inlineUrl, false);
  }

  const urls = Array.from(urlMap.values());
  const citedUrls = selectCitedUrls(urls, targetDomain);
  const domainCited = classifyOwnedSource({ domain: targetDomain, citedUrls }) !== 'none';

  // 3. Aggregate competitor external domain share of citations using effectiveHost
  const competitorCounts = new Map<string, number>();
  for (const item of urls) {
    const host = item.host || '';
    if (item.source === 'inline' || !host || item.isOwnedDomain) continue;
    // Skip only if unresolved vertexaisearch redirect had no parseable domain in title
    if (host === 'vertexaisearch.cloud.google.com' || host.endsWith('.vertexaisearch.cloud.google.com')) {
      continue;
    }
    competitorCounts.set(host, (competitorCounts.get(host) || 0) + 1);
  }

  const competitorDomains: GeoCitationCompetitorItem[] = Array.from(competitorCounts.entries())
    .map(([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain))
    .slice(0, 10);

  const answerExcerpt = content.replace(/\s+/g, ' ').trim().slice(0, 420);

  return {
    mentioned,
    mentionRank,
    domainCited,
    citedUrls,
    competitorDomains,
    answerExcerpt,
  };
}

function buildGatewayErrorResponse(code: string): { status: number; message: string } {
  if (code === 'WEB_SEARCH_UNSUPPORTED') {
    return {
      status: 503,
      message:
        '当前联网检索网关未开启支持实时联网搜索的渠道。请在管理后台的 AI 网关配置中启用联网搜索渠道后重试。',
    };
  }
  if (code === 'TENANT_DAILY_LIMIT_EXCEEDED' || code === 'RATE_LIMITED') {
    return {
      status: 429,
      message:
        '联网检索网关的 AI 调用配额或上游速率已达上限。请稍后或提升配额后再试。',
    };
  }
  if (
    code === 'BAND_FEED_UNCONFIGURED' ||
    code === 'BAND_FEED_AI_DISABLED' ||
    code === 'TENANT_INACTIVE' ||
    code === 'GENERATION_DISABLED' ||
    code === 'ALL_CHANNELS_UNAVAILABLE'
  ) {
    return {
      status: 503,
      message:
        `联网检索网关或上游 AI 渠道暂不可用（${code}）。`,
    };
  }
  if (
    code === 'BAND_FEED_AUTH_FAILED' ||
    code === 'UNAUTHORIZED' ||
    code === 'INVALID_TOKEN' ||
    code === 'INSUFFICIENT_SCOPE' ||
    code === 'BAND_FEED_HTTP_401' ||
    code === 'BAND_FEED_HTTP_403'
  ) {
    return {
      status: 502,
      message:
        `联网检索网关鉴权失败或权限不足（${code}）。请检查管理后台的 AI 网关凭据与作用域配置。`,
    };
  }
  return {
    status: 502,
    message: `联网 AI 可见度实测暂时失败（${code}）。`,
  };
}

export const GET: APIRoute = async (ctx) => {
  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const env = ctx.locals.env;
  const rawDomain = ctx.url.searchParams.get('domain') || '';
  const domain = rawDomain ? normalizeDomain(rawDomain) : undefined;
  const limitRaw = Number(ctx.url.searchParams.get('limit') || 20);
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(50, Math.floor(limitRaw))) : 20;

  const [checks, bandFeedReady] = await Promise.all([
    ServerStore.getGeoCitationChecks(env, {
      ownerId: user.id,
      domain,
      limit,
    }),
    isBandFeedConfigured(env),
  ]);

  return json({
    ok: true,
    domain: domain || '',
    bandFeedReady,
    checks,
  });
};

type GeoSpend = Extract<Awaited<ReturnType<typeof ServerStore.consumeGeoCredits>>, { ok: true }>;

// A rejected D1 call can mean a lost acknowledgment. Only read back on that path.
export async function persistGeoResults(
  env: CloudflareEnv,
  table: 'geo_audits' | 'geo_citation_checks',
  records: Pick<GeoCitationCheckRecord, 'id' | 'ownerId' | 'domain'>[],
  save: () => Promise<unknown>
): Promise<'saved' | 'failed' | 'unknown'> {
  try {
    await save();
    return 'saved';
  } catch (err) {
    console.error('GEO result write unconfirmed', table, records[0].id, err);
    if (!env.DB) return 'failed';
  }
  try {
    const ids = records.map((r) => r.id);
    const row = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM ${table} WHERE owner_id = ? AND domain = ? AND id IN (${ids.map(() => '?').join(',')})`
    ).bind(records[0].ownerId, records[0].domain, ...ids).first<{ n: number }>();
    if (row?.n === ids.length) return 'saved';
    if (row?.n === 0) return 'failed';
  } catch (err) {
    console.error('GEO result verification failed', table, records[0].id, err);
  }
  return 'unknown';
}

export function unconfirmedGeoResult(spend: GeoSpend | null, resultId: string) {
  const spendId = spend?.ledgerEntry.id;
  console.error('GEO result requires reconciliation', resultId, spendId);
  return json({
    error: `结果保存状态尚未确认，请勿重复提交，请联系管理员核对 ${spendId || resultId}。`,
    code: 'GEO_RESULT_UNCONFIRMED', resultId, spendId,
    refunded: false, refundedPoints: 0, refundPending: Boolean(spend?.cost),
  }, 503);
}

// Only call before the paid result is committed. Never retry an uncertain refund here.
export async function compensateGeoFailure(
  env: CloudflareEnv, user: User, spend: GeoSpend | null, domain: string, code: string, message: string
) {
  if (!spend?.cost) {
    return { error: `${message}本次未扣减积分。`, code, refunded: false, refundedPoints: 0 };
  }
  const spendId = spend.ledgerEntry.id;
  const params = {
    spendId,
    deductedMonthly: spend.deductedMonthly,
    deductedPermanent: spend.deductedPermanent,
    domain,
    detail: `GEO ${spend.ledgerEntry.action} 退分 (${code}, ${spendId})`,
    action: 'credit_refund' as const,
  };
  let refund;
  try {
    refund = await ServerStore.refundGeoCredits(env, user, params);
  } catch (err) {
    console.error('GEO refund unconfirmed', spendId, err);
  }
  const confirmed = refund?.ok && refund.ledgerEntry &&
    refund.refundedMonthly === spend.deductedMonthly &&
    refund.refundedPermanent === spend.deductedPermanent && refund.totalRefunded === spend.cost;
  await ServerStore.logAudit(
    env,
    `GEO ${spend.ledgerEntry.action} Refund`,
    user.email || user.id,
    confirmed ? 'warning' : 'error',
    `${domain} ${code}, spend ${spendId}: refund ${confirmed ? 'confirmed' : 'unconfirmed'} ` +
      `(monthly ${spend.deductedMonthly} + permanent ${spend.deductedPermanent})`
  ).catch((err) => console.error('GEO refund audit failed', spendId, err));
  if (!confirmed || !refund) {
    return {
      error: `${message}退分尚未确认，请联系管理员核对扣款流水 ${spendId}。`,
      code, spendId, refunded: false, refundPending: true, refundedPoints: 0,
    };
  }
  return {
    error: `${message}已按原积分类型全额退还 ${refund.totalRefunded} 积分。`,
    code, spendId, refunded: true, refundedPoints: refund.totalRefunded,
    wallet: refund.wallet, ledgerEntry: refund.ledgerEntry,
  };
}

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const body = await readJsonBody<{
    domain?: string;
    brandName?: string;
    aliases?: string[];
    queries?: string[];
  }>(ctx.request);

  if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.domain !== 'string' ||
      (body.brandName !== undefined && (typeof body.brandName !== 'string' || body.brandName.trim().length > 80)) ||
      (body.aliases !== undefined && (!Array.isArray(body.aliases) || body.aliases.length > 6 ||
        body.aliases.some((a) => typeof a !== 'string' || a.trim().length > 60)))) {
    return errorJson('请检查目标域名、品牌名称（最多 80 字符）及别名（最多 6 个，每个不超过 60 字符）。', 400);
  }
  const domain = normalizeDomain(body.domain);
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
    return errorJson('请输入有效的目标域名（例如 example.com）。', 400);
  }

  // SSRF & reserved-domain guard BEFORE any credit deduction
  const domainCheck = validateAndNormalizeTargetUrl(`https://${domain}`);
  if (!domainCheck.ok || domainCheck.hostname !== domain) {
    return errorJson(
      domainCheck.ok ? '请输入有效的目标域名（例如 example.com）。' : domainCheck.error,
      400
    );
  }

  if (!Array.isArray(body.queries) || !body.queries.length || body.queries.length > 3 ||
      body.queries.some((q) => typeof q !== 'string' || q.trim().length < 4 || q.trim().length > 240)) {
    return errorJson('请输入 1–3 条有效提问词（每条 4–240 字符）。', 400);
  }
  const queries = [...new Set(body.queries.map((q) => q.trim()))];
  const explicitBrandName = (body.brandName || '').trim();
  const brandName = explicitBrandName || deriveDomainStem(domain);
  const brandTerms = buildBrandTerms(domain, explicitBrandName || undefined, body.aliases);
  const prompts = queries.map((queryText) => ({ queryText, promptType: detectPromptType(queryText, brandTerms) }));

  const env = ctx.locals.env;
  let configured;
  try {
    const config = await ServerStore.getConfig(env);
    if (!config.geoConfig.enabled && user.role !== 'admin') {
      return errorJson('GEO / SEO 服务当前已暂停维护。', 503);
    }
    configured = await getConfiguredBandFeed(env);
  } catch (err) {
    console.error('GEO visibility preflight failed', err);
    return errorJson('暂时无法读取实测配置，本次未扣积分。', 503);
  }

  // 1. Pre-check Band Feed configuration BEFORE deducting any credits (0-cost guard)
  if (!configured) {
    return json(
      {
        error:
          '尚未配置联网检索 AI 网关（请在管理后台 → 系统设置中完成 AI 网关连接与凭据配置）。本次未扣减任何积分。',
        code: 'BAND_FEED_UNCONFIGURED',
        bandFeedReady: false,
      },
      503
    );
  }

  // 2. Atomically deduct citationCheck credits and preserve exact monthly/permanent split
  const spend = await ServerStore.consumeGeoCredits(
    env,
    user,
    'citationCheck',
    domain,
    `AI 问答可见度联网盲测 (${domain}, ${queries.length} 条提问)`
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

  const failCheck = async (code: string, { message, status }: { message: string; status: number }) =>
    json(await compensateGeoFailure(env, user, spend, domain, code, message), status);
  const succeededRecords: GeoCitationCheckRecord[] = [];
  const failedQueries: Array<{ queryText: string; code: string; error: string }> = [];
  try {
    // 3. Concurrent Stage-1 Pure Blind Prompt Execution (total <=18s) + Stage-2 Deterministic Grounding Parser
    const probeResults = await Promise.all(
      prompts.map(async ({ queryText, promptType }, idx) => {
        try {
          // STRICT BLINDNESS INVARIANT: never inject domain, brandName, or aliases into system/user messages
          const completion = await bandFeedChatCompletion(env, {
            modelGroup: 'text.fast',
            webSearch: true,
            jsonMode: false,
            temperature: 0.2,
            maxTokens: 900,
            timeoutMs: 18000,
            messages: [
              { role: 'system', content: BLIND_WEB_SEARCH_SYSTEM_PROMPT },
              { role: 'user', content: queryText },
            ],
          }, configured);

          const parsed = parseStageTwoGrounding({
            content: completion.content,
            groundingCitations: completion.citations,
            targetDomain: domain,
            brandTerms,
          });

          const record: GeoCitationCheckRecord = {
            id: `geo_cit_${crypto.randomUUID()}`,
            ownerId: user.id,
            domain,
            brandName,
            queryText,
            promptType,
            modelUsed: completion.model || 'band-feed-web-search',
            mentioned: parsed.mentioned,
            mentionRank: parsed.mentionRank,
            domainCited: parsed.domainCited,
            citedUrls: parsed.citedUrls,
            competitorDomains: parsed.competitorDomains,
            answerExcerpt: parsed.answerExcerpt,
            creditsSpent: 0,
            latencyMs: completion.latencyMs,
            createdAt: new Date().toISOString(),
          };

          return { ok: true as const, idx, record };
        } catch (err: any) {
          const code = err instanceof BandFeedError ? err.code : 'BAND_FEED_UPSTREAM_ERROR';
          const message = err?.message || 'Upstream web search failed';
          return { ok: false as const, idx, queryText, code, message };
        }
      })
    );

    let fatalError: { code: string; message: string } | null = null;

    for (const item of probeResults) {
      if (item.ok) {
        succeededRecords.push(item.record);
      } else {
        failedQueries.push({ queryText: item.queryText, code: item.code, error: item.message });
        if (!fatalError && FATAL_GATEWAY_CODES.has(item.code)) {
          fatalError = { code: item.code, message: item.message };
        }
      }
    }

    // 4. Full 1:1 original-bucket refund if fatal gateway error or all queries failed
    if (fatalError || succeededRecords.length === 0) {
      const errCode = fatalError?.code || failedQueries[0]?.code || 'ALL_QUERIES_FAILED';
      return failCheck(errCode, buildGatewayErrorResponse(errCode));
    }

    // 5. Persist successful records & return refreshed domain history
    succeededRecords[0].creditsSpent = spend.cost;
    const saved = await persistGeoResults(env, 'geo_citation_checks', succeededRecords,
      () => ServerStore.saveGeoCitationChecks(env, succeededRecords));
    if (saved === 'unknown') return unconfirmedGeoResult(spend, succeededRecords[0].id);
    if (saved === 'failed') {
      return failCheck('VISIBILITY_CHECK_INTERNAL_ERROR', { status: 500, message: '联网 AI 可见度实测结果保存失败。' });
    }
  } catch (unexpectedErr: any) {
    const errCode =
      unexpectedErr instanceof BandFeedError ? unexpectedErr.code : 'VISIBILITY_CHECK_INTERNAL_ERROR';
    return failCheck(errCode, { status: 500, message: `联网 AI 可见度实测处理异常（${errCode}）。` });
  }

  // Results are committed. Auxiliary reads or audit logging cannot undo the paid run.
  const mentionedCount = succeededRecords.filter((r) => r.mentioned).length;
  const citedCount = succeededRecords.filter(hasDirectOwnedSource).length;
  await ServerStore.logAudit(
    env,
    'GEO Visibility Check',
    user.email || user.id,
    'success',
    `${domain} blind check (${succeededRecords.length} queries): mentioned ${mentionedCount}/${succeededRecords.length}, direct owned search sources ${citedCount}/${succeededRecords.length}`
  ).catch((err) => console.warn('GEO visibility audit failed', err));

  const history = await ServerStore.getGeoCitationChecks(env, {
    ownerId: user.id,
    domain,
    limit: 20,
    strict: true,
  }).catch((err) => {
    console.warn('GEO visibility history unavailable', err);
    return succeededRecords;
  });

  return json({
    ok: true,
    domain,
    brandName,
    results: succeededRecords,
    failedQueries,
    history,
    wallet: spend.wallet,
    ledgerEntry: spend.ledgerEntry,
  });
};
