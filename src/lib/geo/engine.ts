import { buildDefaultCrawlerPolicy, generateRobotsTxt, type GeoAssetKey } from './assets';
import type {
  GeoAuditIssue,
  GeoAuditSnapshot,
  GeoDeepAuditReport,
  GeoDimensionKey,
  GeoDomainComparison,
  GeoEngineStatus,
  GeoHostedDeliveryStatus,
  GeoLiftSimulation,
  GeoProbeStage,
} from '../../types';
import {
  GEO_DIMENSION_REGISTRY,
  GEO_ENGINE_REGISTRY,
} from './registry';
import {
  parseHtmlForGeo,
  parseLlmsTxtSpec,
  type ParsedGeoHtmlSignals,
} from './htmlParser';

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
  /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./, // CGNAT 100.64.0.0/10
  /^198\.1[89]\./, // Benchmark / testing 198.18.0.0/15
  /^192\.0\.2\./,
  /^198\.51\.100\./,
  /^203\.0\.113\./,
  /^(22[4-9]|23\d|24\d|25[0-5])\./,
];

export function isBlockedHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '::' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host.endsWith('.home.arpa') ||
    host.endsWith('.arpa') ||
    host.endsWith('.lan') ||
    host.endsWith('.corp') ||
    host.endsWith('.intranet')
  ) {
    return true;
  }
  // IPv6 literals, including IPv4-mapped (::ffff:..., 0:0:0:0:0:ffff:...) and ULA/link-local
  if (host.includes(':')) {
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe8') ||
      host.startsWith('fe9') ||
      host.startsWith('fea') ||
      host.startsWith('feb') ||
      host.includes('::ffff:') ||
      host.includes(':ffff:')
    ) {
      return true;
    }
    return true; // Reject all raw IPv6 literals for SSRF safety
  }
  // Integer / hex / octal IPv4 obfuscations (e.g. 2130706433, 0x7f000001)
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(host)) {
    return true;
  }
  // Dotted numeric IPv4 check (including private/CGNAT/198.18/octal)
  if (/^(?:0x[0-9a-f]+|\d+)(?:\.(?:0x[0-9a-f]+|\d+)){1,3}$/i.test(host)) {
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

  if (
    !isExplicitAllowedSelf &&
    parsed.port !== '' &&
    parsed.port !== '80' &&
    parsed.port !== '443'
  ) {
    return { ok: false, error: '安全限制：仅允许探测标准 Web 端口（80 / 443）。' };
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

function webLocation(value: string): URL | null {
  if (!/^https?:\/\/[^/]/i.test(value) || /[\s\\<>\u0000-\u001f]/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password || url.hash ? null : url;
  } catch {
    return null;
  }
}

// Some sites return their SPA or an error template even as HTTP 200 text/plain.
const HTML_DOCUMENT = /<!--|<!doctype\s+html\b|<\/?[a-z][a-z0-9-]*(?:\s|\/?>)/i;

export function inspectRobotsTxt(raw: string) {
  const robots = parseRobotsTxt(typeof raw === 'string' && raw.length <= 512 * 1024 && !HTML_DOCUMENT.test(raw) ? raw : '');
  robots.sitemaps = robots.sitemaps.filter(value => webLocation(value) !== null);
  return robots;
}

/** Validate every entry, retaining only the requested sample. This is not XSD validation. */
export function inspectSitemapXml(xml: string, expectedHost: string, maxLocations = 0) {
  const raw = xml;
  if (!expectedHost || typeof raw !== 'string' || !raw || raw.length > 2 * 1024 * 1024 || /<!DOCTYPE\b|<!\[CDATA\[/i.test(raw)) return null;

  type Node = {
    name: string;
    local: string;
    uri: string;
    namespaces: Record<string, string>;
    type: 'root' | 'entry' | 'field' | 'extension';
    field?: 'loc' | 'lastmod' | 'priority' | 'changefreq';
    text: string;
    hasLoc?: boolean;
    hasLastmod?: boolean;
    priority?: boolean;
    changefreq?: boolean;
  };
  const locations: string[] = [];
  const seenLocations = new Set<string>();
  const stack: Node[] = [];
  let kind: 'urlset' | 'sitemapindex' | undefined;
  let rootNamespace = '';
  let entryCount = 0;
  let lastmodCount = 0;
  let cursor = 0;
  let rootClosed = false;
  let xmlDeclarationSeen = false;
  const expected = expectedHost.toLowerCase();

  const fail = (): never => { throw new Error('Invalid sitemap structure'); };
  const appendText = (text: string) => {
    if (!text) return;
    decode(text);
    const parent = stack[stack.length - 1];
    if (!parent) {
      if (text.trim()) fail();
      return;
    }
    if (parent.type === 'field') {
      parent.text += text;
      if (parent.text.length > 4096) fail();
    } else if (parent.type !== 'extension' && text.trim()) {
      fail();
    }
  };
  const decode = (text: string) => {
    if (/&(?!amp;|lt;|gt;|quot;|apos;|#(?:x[0-9a-f]+|\d+);)/i.test(text)) fail();
    return text.replace(/&(?:amp|lt|gt|quot|apos|#(?:x[0-9a-f]+|\d+));/gi, (entity) => {
      const name = entity.slice(1, -1).toLowerCase();
      if (name === 'amp') return '&';
      if (name === 'lt') return '<';
      if (name === 'gt') return '>';
      if (name === 'quot') return '"';
      if (name === 'apos') return "'";
      const code = name.startsWith('#x')
        ? Number.parseInt(name.slice(2), 16)
        : Number.parseInt(name.slice(1), 10);
      return Number.isSafeInteger(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : fail();
    });
  };
  const parseTag = (source: string) => {
    const selfClosing = /\/\s*$/.test(source);
    const body = source.replace(/\/\s*$/, '').trim();
    const match = /^([A-Za-z_][A-Za-z0-9_.:-]*)([\s\S]*)$/.exec(body);
    if (!match) throw new Error('Invalid sitemap tag');
    const name = match[1];
    if (name.includes(':') && name.split(':').some(part => !/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(part))) fail();
    const attrs: Record<string, string> = {};
    let rest = match[2].trim();
    while (rest) {
      const attr = /^([A-Za-z_][A-Za-z0-9_.:-]*)\s*=\s*(["'])([\s\S]*?)\2/.exec(rest);
      if (!attr) throw new Error('Invalid sitemap attribute');
      if (Object.prototype.hasOwnProperty.call(attrs, attr[1])) fail();
      attrs[attr[1]] = decode(attr[3]);
      rest = rest.slice(attr[0].length).trim();
    }
    const parts = name.split(':');
    if (parts.length > 2) fail();
    return { name, local: parts.at(-1)!, prefix: parts.length === 2 ? parts[0] : '', attrs, selfClosing };
  };
  const closeNode = (name: string) => {
    const node = stack[stack.length - 1];
    if (!node || node.name !== name) fail();
    if (node.type === 'field') {
      const value = decode(node.text).trim();
      const entry = stack[stack.length - 2];
      if (!entry || entry.type !== 'entry') fail();
      if (node.field === 'loc') {
        const url = webLocation(value);
        if (entry.hasLoc || value.length >= 2048) fail();
        if (!url) throw new Error('Invalid sitemap URL');
        if (url.host.toLowerCase() !== expected) fail();
        entry.hasLoc = true;
        if (locations.length < Math.max(0, Math.floor(maxLocations))) {
          const href = url.href;
          if (!seenLocations.has(href)) {
            seenLocations.add(href);
            locations.push(href);
          }
        }
      } else if (node.field === 'lastmod') {
        const date = value.slice(0, 10);
        if (entry.hasLastmod || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value) ||
            !Number.isFinite(Date.parse(value)) || new Date(date).toISOString().slice(0, 10) !== date) fail();
        entry.hasLastmod = true;
        lastmodCount++;
      } else if (node.field === 'priority') {
        if (entry.priority || !/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(value)) fail();
        entry.priority = true;
      } else if (node.field === 'changefreq') {
        if (entry.changefreq || !/^(?:always|hourly|daily|weekly|monthly|yearly|never)$/.test(value)) fail();
        entry.changefreq = true;
      }
    } else if (node.type === 'entry') {
      if (!node.hasLoc || ++entryCount > 50_000) fail();
    } else if (node.type === 'root') {
      if (rootClosed) fail();
      rootClosed = true;
    }
    stack.pop();
  };
  try {
    while (cursor < raw.length) {
      const open = raw.indexOf('<', cursor);
      if (open < 0) {
        appendText(raw.slice(cursor));
        cursor = raw.length;
        break;
      }
      appendText(raw.slice(cursor, open));
      if (raw.startsWith('<!--', open)) {
        const end = raw.indexOf('-->', open + 4);
        if (end < 0 || raw.slice(open + 4, end).includes('--')) fail();
        cursor = end + 3;
        continue;
      }
      if (raw.startsWith('<?', open)) {
        const end = raw.indexOf('?>', open + 2);
        if (end < 0 || stack.length || rootClosed || xmlDeclarationSeen ||
            !/^<\?xml(?:\s|$)/i.test(raw.slice(open, end + 2))) fail();
        xmlDeclarationSeen = true;
        cursor = end + 2;
        continue;
      }
      if (raw.startsWith('</', open)) {
        const end = raw.indexOf('>', open + 2);
        if (end < 0) fail();
        const name = raw.slice(open + 2, end).trim();
        if (!/^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(name)) fail();
        closeNode(name);
        cursor = end + 1;
        continue;
      }
      if (raw.startsWith('<!', open)) fail();
      const end = (() => {
        let quote = '';
        for (let i = open + 1; i < raw.length; i++) {
          const char = raw[i];
          if (quote) {
            if (char === quote) quote = '';
          } else if (char === '"' || char === "'") {
            quote = char;
          } else if (char === '>') {
            return i;
          }
        }
        return -1;
      })();
      if (end < 0) fail();
      const tag = parseTag(raw.slice(open + 1, end));
      const parent = stack[stack.length - 1];
      const namespaces = { ...(parent?.namespaces ?? { xml: 'http://www.w3.org/XML/1998/namespace' }) };
      for (const [name, value] of Object.entries(tag.attrs)) {
        if (name === 'xmlns') namespaces[''] = value;
        else if (name.startsWith('xmlns:')) namespaces[name.slice(6)] = value;
      }
      const uri = tag.prefix ? namespaces[tag.prefix] : namespaces[''] || '';
      if (tag.prefix && !uri) fail();
      const extension = parent?.type === 'extension' || Boolean(uri && uri !== rootNamespace);
      if (!parent) {
        if (rootClosed || (tag.local !== 'urlset' && tag.local !== 'sitemapindex')) fail();
        if (uri && uri !== 'http://www.sitemaps.org/schemas/sitemap/0.9') fail();
        rootNamespace = uri;
        kind = tag.local as 'urlset' | 'sitemapindex';
        stack.push({ name: tag.name, local: tag.local, uri, namespaces, type: 'root', text: '' });
      } else if (parent.type === 'extension') {
        stack.push({ name: tag.name, local: tag.local, uri, namespaces, type: 'extension', text: '' });
      } else if (parent.type === 'root') {
        const expectedEntry = kind === 'urlset' ? 'url' : 'sitemap';
        if (uri !== rootNamespace || tag.local !== expectedEntry) fail();
        stack.push({ name: tag.name, local: tag.local, uri, namespaces, type: 'entry', text: '' });
      } else if (parent.type === 'entry') {
        if (extension) {
          stack.push({ name: tag.name, local: tag.local, uri, namespaces, type: 'extension', text: '' });
        } else {
          const allowed = uri === rootNamespace && (tag.local === 'loc' || tag.local === 'lastmod' ||
            (kind === 'urlset' && (tag.local === 'priority' || tag.local === 'changefreq')));
          if (!allowed) fail();
          const field = tag.local as Node['field'];
          if ((field === 'loc' && parent.hasLoc) || (field === 'lastmod' && parent.hasLastmod)) fail();
          stack.push({ name: tag.name, local: tag.local, uri, namespaces, type: 'field', field, text: '' });
        }
      } else {
        fail();
      }
      cursor = end + 1;
      if (tag.selfClosing) closeNode(tag.name);
    }
    if (stack.length || !rootClosed || !kind || entryCount === 0) return null;
    return { kind, entryCount, lastmodCount, locations };
  } catch {
    return null;
  }
}

function matchRobotsWildcardCore(core: string, path: string, requireEnd: boolean): boolean {
  if (!requireEnd && core.length === 0) return true;
  let p = 0;
  let s = 0;
  let starP = -1;
  let starS = 0;

  while (s < path.length) {
    if (p < core.length && core[p] === '*') {
      if (!requireEnd && p === core.length - 1) return true;
      starP = p++;
      starS = s;
    } else if (p < core.length && core[p] === path[s]) {
      p++;
      s++;
      if (!requireEnd && p === core.length) return true;
    } else if (starP !== -1) {
      p = starP + 1;
      s = ++starS;
    } else {
      return false;
    }
  }
  while (p < core.length && core[p] === '*') p++;
  return p === core.length;
}

function matchRobotsPath(pattern: string, path: string): number {
  if (!pattern) return -1;
  // RFC 9309 Section 2.2.2: longest match wins using raw pattern length (including * and $)
  const requireEnd = pattern.endsWith('$');
  const rawCore = requireEnd ? pattern.slice(0, -1) : pattern;
  if (!rawCore.includes('*')) {
    return (requireEnd ? path === rawCore : path.startsWith(rawCore)) ? pattern.length : -1;
  }
  const collapsedCore = rawCore.replace(/\*+/g, '*');
  return matchRobotsWildcardCore(collapsedCore, path, requireEnd) ? pattern.length : -1;
}

function normalizeRobotsProductToken(agent: string): string {
  // RFC 9309 Section 2.2.1: case-insensitive exact product token (strip optional /version suffix)
  return agent.trim().toLowerCase().split('/')[0].trim();
}

/**
 * Evaluates whether a specific crawler bot can access `path` (default '/') using strict RFC 9309 exact product token matching.
 */
export function rulesForCrawler(parsed: ParsedRobotsTxt, botName: string) {
  const botToken = normalizeRobotsProductToken(botName);
  const specificGroups = parsed.groups.filter((g) =>
    g.agents.some((a) => a !== '*' && normalizeRobotsProductToken(a) === botToken)
  );
  const wildcardGroups = parsed.groups.filter((g) => g.agents.includes('*'));

  return {
    groups: specificGroups.length > 0 ? specificGroups : wildcardGroups,
    explicitRule: specificGroups.length > 0,
  };
}

export function isPathAllowed(targetGroups: RobotsGroupRule[], path: string): boolean {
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

  return bestDisallow < 0 || bestAllow >= bestDisallow;
}

export function evaluateCrawlerAccess(
  parsed: ParsedRobotsTxt,
  botName: string,
  path = '/'
): { allowed: boolean; explicitRule: boolean; matchedAgent: string } {
  const { groups, explicitRule } = rulesForCrawler(parsed, botName);
  return {
    allowed: isPathAllowed(groups, path),
    explicitRule,
    matchedAgent: explicitRule ? botName : groups.length ? '*' : 'implicit-allow',
  };
}

export type ExtractedHtmlSignals = ParsedGeoHtmlSignals;

/**
 * ReDoS-safe high-SNR HTML semantic signal extractor backed by htmlParser.ts.
 */
export function extractHtmlSignals(
  html: string,
  baseUrl: string,
  headers?: { xRobotsTag?: string }
): ExtractedHtmlSignals {
  return parseHtmlForGeo(html, baseUrl, headers);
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
  fetchedUrl?: string;
  xRobotsTag?: string;
  hasIndexNowKey?: boolean;
  hasHostedAssets?: boolean;
  hostedVersion?: number;
  hostedDeliveryStatus?: GeoHostedDeliveryStatus;
  deepReport?: GeoDeepAuditReport;
  extraIssues?: GeoAuditIssue[];
  stages: GeoProbeStage[];
  creditsSpent: number;
  createdAt?: string;
}

/** One interpretation for stages, deep path selection and scores. Only pass complete bodies. */
export function inspectGeoDiscovery(
  input: Pick<EvaluateGeoSeoInput, 'targetUrl' | 'robotsTxt' | 'llmsTxt' | 'sitemapXml'>,
  maxLocations = 0
) {
  const parsedRobots = inspectRobotsTxt(input.robotsTxt);
  const hasRobotsTxt = parsedRobots.groups.some(group =>
    group.agents.some(agent => /^(?:\*|[a-z0-9][a-z0-9._+-]*)$/i.test(agent))
  );
  // llmstxt.org requires a project H1; summary, sections and links are optional.
  const llms = typeof input.llmsTxt === 'string' && input.llmsTxt.length <= 65_536 ? input.llmsTxt.trimStart() : '';
  const hasLlmsTxt = /^#[ \t]+\S/.test(llms) && !HTML_DOCUMENT.test(llms);
  const parsedLlms = parseLlmsTxtSpec(hasLlmsTxt ? llms : '');
  const llmsSpec = hasLlmsTxt ? { ...parsedLlms, exists: true } : parsedLlms;
  const sitemap = inspectSitemapXml(input.sitemapXml, new URL(input.targetUrl).host, maxLocations);
  return { parsedRobots, hasRobotsTxt, llmsSpec, hasLlmsTxt, sitemap };
}

export function scoreToGrade(score: number): 'A+' | 'A' | 'B' | 'C' | 'D' {
  if (score >= 92) return 'A+';
  if (score >= 82) return 'A';
  if (score >= 68) return 'B';
  if (score >= 52) return 'C';
  return 'D';
}

function allowsEngine(parsedRobots: ParsedRobotsTxt, eng: typeof GEO_ENGINE_REGISTRY[number], targetPath: string) {
  const primaryEval = evaluateCrawlerAccess(parsedRobots, eng.primaryBot, targetPath);
  // Explicit Disallow on the primary retrieval bot cannot be bypassed by secondaryBots
  const secondaryAllowed =
    !(primaryEval.explicitRule && !primaryEval.allowed) &&
    Boolean(eng.secondaryBots?.some((b) => evaluateCrawlerAccess(parsedRobots, b, targetPath).allowed));
  return primaryEval.allowed || secondaryAllowed;
}

function aggregateScores(
  dimensionScores: GeoAuditSnapshot['dimensionScores'],
  isHttpReachable: boolean,
  htmlSignals: Pick<GeoAuditSnapshot['signals'], 'noindexDetected' | 'isJsShell' | 'wordCount'>,
  allowedCount: number
) {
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

  let overallScore = Math.min(100, Math.max(0, Math.round(overallWeighted)));
  let geoScore = Math.min(100, Math.max(0, Math.round(geoWeightSum > 0 ? geoWeighted / geoWeightSum : overallScore)));
  let seoScore = Math.min(100, Math.max(0, Math.round(seoWeightSum > 0 ? seoWeighted / seoWeightSum : overallScore)));

  // Accessibility Gate Caps (prevent unreachable / noindex / fully blocked / severe SPA shell sites from scoring high)
  const gateCapsApplied: string[] = [];
  if (!isHttpReachable) {
    overallScore = Math.min(overallScore, 25);
    geoScore = Math.min(geoScore, 25);
    seoScore = Math.min(seoScore, 25);
    gateCapsApplied.push('http_unreachable_cap_25');
  }
  if (htmlSignals.noindexDetected) {
    overallScore = Math.min(overallScore, 35);
    seoScore = Math.min(seoScore, 35);
    gateCapsApplied.push('noindex_cap_35');
  }
  if (allowedCount === 0) {
    overallScore = Math.min(overallScore, 45);
    geoScore = Math.min(geoScore, 45);
    gateCapsApplied.push('all_crawlers_blocked_cap_45');
  }
  if (htmlSignals.isJsShell && htmlSignals.wordCount < 80) {
    geoScore = Math.min(geoScore, 45);
    overallScore = Math.min(overallScore, 48);
    gateCapsApplied.push('spa_js_shell_cap_48');
  }
  return { overallScore, geoScore, seoScore, gateCapsApplied };
}

// Bump when a score, gate or engine readiness rule changes. Persisted in payload_json.
export const GEO_SCORING_VERSION = 3;

export function sameScoringVersion(a: GeoAuditSnapshot, b: GeoAuditSnapshot): boolean {
  return a.scoringVersion != null && a.scoringVersion === b.scoringVersion;
}

export function comparableAuditHistory(history: GeoAuditSnapshot[], active: GeoAuditSnapshot) {
  return history.filter((audit) => audit.id === active.id || sameScoringVersion(audit, active));
}

export function evaluateGeoSeoAudit(
  input: EvaluateGeoSeoInput,
  signals?: ExtractedHtmlSignals,
  discovery = inspectGeoDiscovery(input)
): GeoAuditSnapshot {
  const htmlSignals = signals ?? extractHtmlSignals(input.html, input.targetUrl, {
    xRobotsTag: input.xRobotsTag,
  });
  const { parsedRobots, llmsSpec, hasRobotsTxt, hasLlmsTxt, sitemap } = discovery;
  const hasSitemapXml = Boolean(sitemap);
  const isHttpReachable = input.httpStatus >= 200 && input.httpStatus < 400;

  const issues: GeoAuditIssue[] = [];
  if (Array.isArray(input.extraIssues) && input.extraIssues.length > 0) {
    issues.push(...input.extraIssues);
  }

  // 1. Technical SEO (0..100 normalized, registry weight = 25)
  let techScore = 0;
  if (isHttpReachable) {
    techScore += 20;
    issues.push({
      id: 'seo_http_ok',
      category: 'seo',
      dimension: 'technicalSeo',
      severity: 'passed',
      impactPoints: 0,
      titleZh: `本次 HTTP 状态检查通过 (${input.httpStatus})`,
      titleEn: `HTTP status check passed (${input.httpStatus})`,
      detailZh: `本次探测耗时 ${input.ttfbMs} 毫秒。收到 2xx 或 3xx 响应不代表平台已抓取正文。`,
      detailEn: `The probe took ${input.ttfbMs} ms. A 2xx or 3xx response does not confirm that a platform fetched the content.`,
      fixActionZh: '定期复测目标网址的响应状态',
      fixActionEn: 'Recheck the target URL periodically',
    });
  } else {
    issues.push({
      id: 'seo_http_err',
      category: 'seo',
      dimension: 'technicalSeo',
      severity: 'critical',
      impactPoints: 18,
      titleZh: '目标网址未通过 HTTP 状态检查',
      titleEn: 'Target URL failed the HTTP status check',
      detailZh: `本次探测结果：${input.httpStatus || '未获取状态码'}。访问异常可能影响抓取，本次技术总分上限为 25 分。`,
      detailEn: `Probe result: ${input.httpStatus || 'no status code'}. Access problems may affect crawling. This audit caps the overall score at 25.`,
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
      detailZh: '可用 Meta Description 概括页面内容。搜索平台会自行选择展示的摘要。',
      detailEn: 'Use the meta description to summarize the page. Search platforms choose which snippet to display.',
      fixActionZh: '完善 50–155 字核心价值摘要',
      fixActionEn: 'Add concise 50-155 char value summary',
      fixTab: 'assets',
    });
  }

  if (htmlSignals.canonical && !htmlSignals.canonicalMismatch) {
    techScore += 15;
  } else if (htmlSignals.canonical && htmlSignals.canonicalMismatch) {
    issues.push({
      id: 'seo_canonical_mismatch',
      category: 'seo',
      dimension: 'technicalSeo',
      severity: 'warning',
      impactPoints: 4,
      titleZh: 'Canonical 规范链接待核对',
      titleEn: 'Review the canonical URL',
      detailZh: `未能将 ${htmlSignals.canonical} 解析为目标域名 ${input.domain} 下的 HTTP 或 HTTPS 网址。`,
      detailEn: `Could not resolve ${htmlSignals.canonical} to an HTTP or HTTPS URL on ${input.domain}.`,
      fixActionZh: '核对规范网址的格式和目标域名是否符合预期',
      fixActionEn: 'Check the canonical URL format and intended host',
      fixTab: 'evaluate',
    });
  } else {
    issues.push({
      id: 'seo_canonical',
      category: 'seo',
      dimension: 'technicalSeo',
      severity: 'warning',
      impactPoints: 4,
      titleZh: '未声明 Canonical 规范链接',
      titleEn: 'Missing Canonical URL tag',
      detailZh: '如果多个网址提供相同内容，可用 rel="canonical" 指明首选网址。',
      detailEn: 'If several URLs serve the same content, use rel="canonical" to indicate the preferred URL.',
      fixActionZh: '在页面头部添加规范链接指向主域名',
      fixActionEn: 'Add rel="canonical" pointing to primary URL',
      fixTab: 'assets',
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
      detailZh: '补充 og:title / og:description 可为支持 Open Graph 的分享与预览提供页面元数据。',
      detailEn: 'Use og:title and og:description to supply metadata for previews that support Open Graph.',
      fixActionZh: '补齐 OpenGraph 卡片元标签',
      fixActionEn: 'Add og:title & og:description tags',
      fixTab: 'assets',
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

  if (htmlSignals.noindexDetected) {
    techScore = Math.max(0, techScore - 40);
    issues.push({
      id: 'seo_noindex_detected',
      category: 'seo',
      dimension: 'technicalSeo',
      severity: 'critical',
      impactPoints: 16,
      titleZh: '页面或响应头中检测到 noindex 或 none',
      titleEn: 'Detected noindex or none in page metadata or HTTP headers',
      detailZh: '如果平台遵循这条指令，可能会将此页排除在索引之外。本次技术总分上限为 35 分。',
      detailEn: 'Platforms that honor this directive may exclude the page from their index. This audit caps the overall score at 35.',
      fixActionZh: '若希望此页被收录，请核对 meta 标签和 X-Robots-Tag 中的限制范围',
      fixActionEn: 'If you want this page indexed, check the scope of the meta tags and X-Robots-Tag header',
      fixTab: 'evaluate',
    });
  }

  if (htmlSignals.noaiDetected) {
    issues.push({
      id: 'geo_noai_directive',
      category: 'geo',
      dimension: 'crawlerAccess',
      severity: 'warning',
      impactPoints: 5,
      titleZh: '检测到 noai 或 noimageai 声明',
      titleEn: 'Detected a noai or noimageai declaration',
      detailZh: '各平台对这些声明的支持和处理方式可能不同，无法据此判断页面是否会被引用。',
      detailEn: 'Support and interpretation vary by platform. These declarations alone do not predict citations.',
      fixActionZh: '核对声明是否符合你对文字和图片的使用授权',
      fixActionEn: 'Check that these declarations match your preferences for text and image use',
      fixTab: 'evaluate',
    });
  }

  // 2. AI Citability & Corpus (0..100 normalized, registry weight = 25)
  // Technical extractability rubric; optional navigation files do not add points.
  let aiCorpusScore = 0;

  // 2a. SSR Readability / Non-SPA Shell (20 pts)
  if (!htmlSignals.isJsShell) {
    aiCorpusScore += 20;
  } else {
    issues.push({
      id: 'geo_js_shell',
      category: 'geo',
      dimension: 'aiCorpus',
      severity: 'critical',
      impactPoints: 14,
      titleZh: '初始 HTML 正文较少，页面可能依赖 JavaScript 渲染',
      titleEn: 'Limited text in initial HTML suggests JavaScript rendering',
      detailZh: `本次提取到约 ${htmlSignals.wordCount} 个词，并检测到客户端渲染迹象。不执行 JavaScript 的工具可能只能读取部分内容。`,
      detailEn: `The probe extracted about ${htmlSignals.wordCount} words and found signs of client-side rendering. Tools that skip JavaScript may miss content.`,
      fixActionZh: '检查初始 HTML 是否包含关键正文，必要时使用 SSR 或静态生成',
      fixActionEn: 'Check the initial HTML for key content and consider server-side rendering or static generation',
      fixTab: 'assets',
    });
  }

  // 2b. Core Clean Body Density (15 pts)
  if (htmlSignals.wordCount >= 180) {
    aiCorpusScore += 15;
  } else if (htmlSignals.wordCount >= 80) {
    aiCorpusScore += 7;
    issues.push({
      id: 'geo_content_density',
      category: 'geo',
      dimension: 'aiCorpus',
      severity: 'warning',
      impactPoints: 4,
      titleZh: '主体有效正文偏薄，建议扩充事实描述',
      titleEn: 'Moderate extractable body text density',
      detailZh: `剥离导航与页脚后主体约 ${htmlSignals.wordCount} 词（参考阈值 >= 180 词）。补充清晰的产品定义与适用场景，便于理解页面主题；该技术信号不代表引用率提升。`,
      detailEn: `Detected ~${htmlSignals.wordCount} clean body words (recommend >= 180).`,
      fixActionZh: '在页面正文中补充产品定义和适用场景',
      fixActionEn: 'Add a product description and use cases to the page body',
      fixTab: 'assets',
    });
  } else {
    issues.push({
      id: 'geo_content_density',
      category: 'geo',
      dimension: 'aiCorpus',
      severity: 'warning',
      impactPoints: 6,
      titleZh: '页面可抽取核心文本密度偏低',
      titleEn: 'Low extractable factual text density',
      detailZh: `剥离导航/脚本后当前有效词数仅约 ${htmlSignals.wordCount}，建议补充清晰的“产品是什么 / 适用场景 / 核心数据”事实段落。`,
      detailEn: `Detected ~${htmlSignals.wordCount} clean words. Add clear factual summary sections.`,
      fixActionZh: '在初始 HTML 中补充可核实的事实和数据',
      fixActionEn: 'Include verifiable facts and figures in the initial HTML',
      fixTab: 'assets',
    });
  }

  // 2c. Q&A & Direct Answer Structure (15 pts)
  if (htmlSignals.hasFaqPattern) {
    aiCorpusScore += 15;
  } else if (htmlSignals.hasDirectAnswerBlock) {
    aiCorpusScore += 10;
    issues.push({
      id: 'geo_faq_pattern',
      category: 'geo',
      dimension: 'aiCorpus',
      severity: 'warning',
      impactPoints: 3,
      titleZh: '建议补充清晰的问答 (FAQ) 正文',
      titleEn: 'Add explicit Q&A / FAQ blocks for answer extraction',
      detailZh: '页面已有基础摘要或列表。清楚的“问题 -> 直接结论”结构便于复核页面内容；实际来源是否命中需用同题盲测验证。',
      detailEn: 'Clear Question -> Answer sections make page content easier to review; actual source coverage requires a blind test.',
      fixActionZh: '生成 FAQPage JSON-LD 与问答语料',
      fixActionEn: 'Generate FAQPage JSON-LD & Q&A corpus',
      fixTab: 'assets',
    });
  } else {
    issues.push({
      id: 'geo_faq_pattern',
      category: 'geo',
      dimension: 'aiCorpus',
      severity: 'warning',
      impactPoints: 5,
      titleZh: '缺少问答式 (FAQ) 与首屏直接结论结构',
      titleEn: 'Missing Q&A / direct-answer summary blocks',
      detailZh: '建议使用首屏 TL;DR 定义段、要点列表与“问题 -> 直接结论”格式，提升页面信息的可核对性。',
      detailEn: 'Use a TL;DR definition, factual bullets, and Question -> Answer blocks to make page information easier to verify.',
      fixActionZh: '补充首屏 TL;DR 结论并生成 FAQPage JSON-LD',
      fixActionEn: 'Add a TL;DR summary and FAQPage JSON-LD',
      fixTab: 'assets',
    });
  }

  // 2d. Citability Factual Data & E-E-A-T Freshness/Author Signals (20 pts)
  let citabilityPoints = 0;
  if (htmlSignals.factDataCount >= 3) citabilityPoints += 10;
  else if (htmlSignals.factDataCount >= 1) citabilityPoints += 5;
  if (htmlSignals.hasFreshnessSignal) citabilityPoints += 5;
  if (htmlSignals.hasAuthorSignal) citabilityPoints += 5;
  aiCorpusScore += citabilityPoints;

  if (citabilityPoints < 10) {
    issues.push({
      id: 'geo_citability_low',
      category: 'geo',
      dimension: 'aiCorpus',
      severity: 'warning',
      impactPoints: 5,
      titleZh: '缺少可验证事实数据或 E-E-A-T 时效/署名信号',
      titleEn: 'Low factual density or missing E-E-A-T freshness/author signals',
      detailZh: `当前事实数据点 ${htmlSignals.factDataCount} 个，时间信号=${htmlSignals.hasFreshnessSignal ? '有' : '无'}，实体署名=${htmlSignals.hasAuthorSignal ? '有' : '无'}。补充可核验的具体参数、数据与日期能改善页面信息完整度；不据此推算引用增长。`,
      detailEn: `Found ${htmlSignals.factDataCount} factual metrics, freshness=${htmlSignals.hasFreshnessSignal}, author=${htmlSignals.hasAuthorSignal}.`,
      fixActionZh: '在正文补充可核验指标、对比表与 dateModified/Organization 署名',
      fixActionEn: 'Add verifiable specs, data tables, and freshness/author metadata',
      fixTab: 'assets',
    });
  }

  // 2e. Check optional /llms.txt navigation without adding points to the technical score.
  if (hasLlmsTxt) {
    if (llmsSpec.isSpecCompliant && llmsSpec.hasSummaryQuote) {
      issues.push({
        id: 'geo_llms_ok',
        category: 'geo',
        dimension: 'aiCorpus',
        severity: 'passed',
        impactPoints: 0,
        titleZh: `已检测到 /llms.txt 导航文件（解析出 ${llmsSpec.llmsLinkCount} 条链接）`,
        titleEn: `Detected /llms.txt navigation (${llmsSpec.llmsLinkCount} links parsed)`,
        detailZh: `检测到 # 标题、> 摘要和网址标记${llmsSpec.hasOptionalSection ? '，以及 ## Optional 章节' : ''}。这项结构检查无法确认平台是否使用该文件。`,
        detailEn: `Found a # heading, a > summary and a URL prefix${llmsSpec.hasOptionalSection ? ', plus an ## Optional section' : ''}. This structure check cannot confirm platform use.`,
        fixActionZh: '定期随核心页面更新同步维护',
        fixActionEn: 'Keep /llms.txt synchronized with core pages',
      });
    } else if (llmsSpec.isSpecCompliant) {
      issues.push({
        id: 'geo_llms_structure',
        category: 'geo',
        dimension: 'aiCorpus',
        severity: 'warning',
        impactPoints: 0,
        titleZh: '/llms.txt 中未检测到以 > 开头的摘要',
        titleEn: 'No > summary detected in /llms.txt',
        detailZh: '可用一行摘要介绍站点，按需把辅助链接列在 ## Optional 下。',
        detailEn: 'Consider a one-line site summary. You can group secondary links under ## Optional.',
        fixActionZh: '在资产工坊补充站点摘要',
        fixActionEn: 'Add a site summary in Asset Studio',
        fixTab: 'assets',
        fixAssetKey: 'llms',
      });
    } else {
      issues.push({
        id: 'geo_llms_structure',
        category: 'geo',
        dimension: 'aiCorpus',
        severity: 'warning',
        impactPoints: 0,
        titleZh: '/llms.txt 中未检测到 # 标题或网址',
        titleEn: 'Could not detect both a # heading and a URL in /llms.txt',
        detailZh: '建议包含 # 站点名称、> 核心定义 与 - [Title](URL): Brief description 列表。',
        detailEn: 'Include # Title, > Summary quote, and - [Title](URL): Brief description entries.',
        fixActionZh: '在资产工坊生成 /llms.txt 导航文件',
        fixActionEn: 'Generate /llms.txt navigation in Asset Studio',
        fixTab: 'assets',
        fixAssetKey: 'llms',
      });
    }
  } else {
    issues.push({
      id: 'geo_llms_missing',
      category: 'geo',
      dimension: 'aiCorpus',
      severity: 'warning',
      impactPoints: 0,
      titleZh: '本次未检测到可用的 /llms.txt（可选）',
      titleEn: 'No usable /llms.txt detected in this check (optional)',
      detailZh: '支持 /llms.txt 的工具可从中读取站点摘要和页面链接。此项不计分，也不能据此判断平台是否引用网站。',
      detailEn: 'Tools that support /llms.txt can read a site summary and page links. This check carries no points and does not predict citations.',
      fixActionZh: '按需生成 /llms.txt 导航文件',
      fixActionEn: 'Generate /llms.txt navigation if needed',
      fixTab: 'assets',
      fixAssetKey: 'llms',
    });
  }

  // 3. Entity & Schema JSON-LD (0..100 normalized, registry weight = 20)
  // Honest scoring: strictly based on real JSON-LD detected in fetched HTML (no fake hasHostedAssets bonus).
  let schemaScore = 0;
  const realSchemaCount = htmlSignals.schemaTypes.length;
  if (realSchemaCount >= 2) {
    schemaScore = Math.min(100, Math.round(78 + htmlSignals.schemaCompleteness * 0.22));
    if (htmlSignals.schemaMissingFields.length > 0) {
      issues.push({
        id: 'geo_schema_incomplete',
        category: 'geo',
        dimension: 'entitySchema',
        severity: 'warning',
        impactPoints: 4,
        titleZh: `未检测到部分建议的 Schema.org 属性 (${htmlSignals.schemaMissingFields.slice(0, 3).join(', ')})`,
        titleEn: `Schema.org entities missing recommended properties (${htmlSignals.schemaMissingFields.slice(0, 3).join(', ')})`,
        detailZh: `已识别 ${htmlSignals.schemaTypes.slice(0, 4).join(', ')}。请根据页面实际内容核对建议字段，展示方式由平台决定。`,
        detailEn: `Detected ${htmlSignals.schemaTypes.slice(0, 4).join(', ')}. Check the suggested fields against the page. Platforms decide how to display it.`,
        fixActionZh: '在资产工坊补充适用的 JSON-LD 属性',
        fixActionEn: 'Add relevant JSON-LD properties in Asset Studio',
        fixTab: 'assets',
        fixAssetKey: 'schema',
      });
    } else {
      issues.push({
        id: 'geo_schema_ok',
        category: 'geo',
        dimension: 'entitySchema',
        severity: 'passed',
        impactPoints: 0,
        titleZh: `已识别结构化实体 (${htmlSignals.schemaTypes.slice(0, 3).join(', ')})`,
        titleEn: `Detected Schema.org entities (${htmlSignals.schemaTypes.slice(0, 3).join(', ')})`,
        detailZh: '本次检查未发现建议字段缺失，未验证平台是否采用这些数据。',
        detailEn: 'This check found no missing recommended fields. It did not verify whether platforms use the data.',
        fixActionZh: '保持实体属性与站点更新一致',
        fixActionEn: 'Keep Schema entity metadata synchronized',
      });
    }
  } else if (realSchemaCount === 1) {
    schemaScore = Math.min(72, Math.round(48 + htmlSignals.schemaCompleteness * 0.16));
    issues.push({
      id: 'geo_schema_partial',
      category: 'geo',
      dimension: 'entitySchema',
      severity: 'warning',
      impactPoints: 8,
      titleZh: 'Schema.org JSON-LD 实体类型较单一',
      titleEn: 'Limited Schema.org JSON-LD entity types',
      detailZh: `目前仅识别到 ${htmlSignals.schemaTypes[0]}。可根据页面实际内容补充对应实体与属性；结构化数据本身不保证展示或引用。`,
      detailEn: `Only ${htmlSignals.schemaTypes[0]} found. Add entities that accurately describe the page; structured data does not guarantee display or citations.`,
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
      severity: 'warning',
      impactPoints: 14,
      titleZh: '未检测到 Schema.org JSON-LD 结构化数据',
      titleEn: 'Missing Schema.org JSON-LD markup',
      detailZh: '未检测到 JSON-LD 实体声明。可补充准确的站点与组织信息；本项只是技术完整度检查，不表示任何平台的展示或引用门槛。',
      detailEn: 'No JSON-LD was detected. Accurate structured data can provide supporting context, but is not a general crawling, ranking, or citation requirement.',
      fixActionZh: '一键生成 WebSite + Organization + FAQPage JSON-LD',
      fixActionEn: 'Generate WebSite + Organization + FAQPage JSON-LD',
      fixTab: 'assets',
      fixAssetKey: 'schema',
    });
  }

  // 4. AI Crawler Governance (0..100 normalized, registry weight = 15)
  // Engine readiness estimates crawler access and extractable page content.
  // Schema and discovery protocols remain separate supporting signals in the score.
  const citabilityReady = !htmlSignals.isJsShell && htmlSignals.citabilityScore >= 45;
  // A short page with strong factual/answer signals can still be technically
  // extractable; word count alone must not turn a concise page into a shell.
  const contentReady = !htmlSignals.isJsShell && (htmlSignals.wordCount >= 80 || citabilityReady);

  const target = new URL(input.targetUrl);
  const targetPath = target.pathname + target.search;
  const engines: GeoEngineStatus[] = GEO_ENGINE_REGISTRY.map((eng) => {
    const crawlerAllowed = allowsEngine(parsedRobots, eng, targetPath);
    const schemaReady = realSchemaCount >= 1;
    const pushSupported =
      eng.pushProtocol === 'indexnow'
        ? Boolean(input.hasIndexNowKey)
        : eng.pushProtocol === 'sitemap'
          ? hasSitemapXml
          : false;

    let engineScore = 0;
    if (crawlerAllowed) engineScore += 40;
    if (contentReady) engineScore += 25;
    else if (!htmlSignals.isJsShell) engineScore += 10;
    if (citabilityReady) engineScore += 15;
    let status: GeoEngineStatus['status'] = 'ready';
    if (!isHttpReachable || htmlSignals.noindexDetected || !crawlerAllowed) {
      status = 'blocked';
      engineScore = Math.min(engineScore, 35);
    } else if (htmlSignals.isJsShell || engineScore < 80) {
      status = 'partial';
    }

    let hintZh = '抓取规则与页面内容通过技术检查；此结果不代表平台已收录或引用';
    let hintEn = 'Crawl rules and page content passed this technical check; this does not confirm indexing or citations';
    if (!isHttpReachable) {
      hintZh = '目标网址未通过本次 HTTP 状态检查，请核对响应并复测';
      hintEn = 'The target URL failed this HTTP check. Review the response and retest.';
    } else if (htmlSignals.noindexDetected) {
      hintZh = '检测到 noindex 或 none，可能影响适用平台的收录，请核对指令范围';
      hintEn = 'Detected noindex or none. Check which platforms the directive applies to, as it may affect indexing.';
    } else if (!crawlerAllowed) {
      hintZh = `robots.txt 限制 ${eng.primaryBot} 抓取当前网址，请核对规则是否符合预期`;
      hintEn = `robots.txt restricts ${eng.primaryBot} on this URL. Check whether the rule is intentional.`;
    } else if (htmlSignals.isJsShell) {
      hintZh = '正文可能依赖 JavaScript 渲染，请检查初始 HTML 是否包含关键内容';
      hintEn = 'Content may depend on JavaScript. Check the initial HTML for key text.';
    } else if (!contentReady) {
      hintZh = '页面有效正文偏少，建议扩充事实定义与问答段落';
      hintEn = 'Thin body copy; add clear factual summary & Q&A sections';
    } else if (!schemaReady) {
      hintZh = '未检测到 Schema.org JSON-LD；这是辅助结构化信号，不是平台收录或引用门槛';
      hintEn = 'No Schema.org JSON-LD detected; this is a supporting signal, not an indexing or citation requirement';
    } else if (eng.pushProtocol !== 'none' && !pushSupported) {
      hintZh = eng.pushProtocol === 'indexnow'
        ? '尚未验证 IndexNow 密钥；提交更新通知不保证抓取或收录'
        : eng.pushProtocol === 'sitemap'
          ? '尚未检测到 XML Sitemap；站点地图用于页面发现，不保证抓取或收录'
          : '百度站长提交状态不在此体检范围内';
      hintEn = eng.pushProtocol === 'indexnow'
        ? 'IndexNow key not verified; update notifications do not guarantee crawling or indexing'
        : eng.pushProtocol === 'sitemap'
          ? 'XML Sitemap not detected; a sitemap aids discovery but does not guarantee crawling or indexing'
          : 'Baidu Webmaster submission status is outside this audit';
    }

    return {
      engineId: eng.id,
      region: eng.region,
      nameZh: eng.nameZh,
      nameEn: eng.nameEn,
      crawlerBot: eng.primaryBot,
      status,
      crawlerAllowed,
      optionalLlmsTxtAvailable: hasLlmsTxt,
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
      titleZh: '本次未检测到可用的 robots.txt',
      titleEn: 'No usable robots.txt detected in this check',
      detailZh: '请检查文件是否可访问、内容是否完整，按需分别设置检索和训练爬虫规则。',
      detailEn: 'Check file access and contents. You can set separate rules for retrieval and training crawlers.',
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
      titleZh: `当前网址有 ${blockedEngines.length} 项平台检查发现 robots.txt 抓取限制`,
      titleEn: `Platform checks with robots.txt restrictions on this URL: ${blockedEngines.length}`,
      detailZh: `受限引擎：${blockedEngines.map((b) => b.nameZh).join('、')}。若希望这些检索爬虫抓取页面，可检查并调整对应 robots.txt 规则。`,
      detailEn: `Blocked: ${blockedEngines.map((b) => b.nameEn).join(', ')}.`,
      fixActionZh: '按需调整 robots.txt 中的检索爬虫规则',
      fixActionEn: 'Adjust retrieval rules in robots.txt if needed',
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
      titleZh: '当前页面未发现检索爬虫限制',
      titleEn: 'No crawler restrictions detected for the target page',
      detailZh: '仅依据目标 URL 的 robots.txt 规则判断，其他路径可能采用不同规则。',
      detailEn: 'This robots.txt check applies to the target URL. Other paths may have different rules.',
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
      titleZh: '站点地图通过结构检查',
      titleEn: 'Sitemap structure checked',
      detailZh: '已检查根节点、条目和同主机网址。未抓取子地图，不能据此确认页面已被抓取或收录。',
      detailEn: 'Checked the root, entries and same-host URLs. Child maps were not fetched. Crawling and indexing are unconfirmed.',
      fixActionZh: '维护准确且可访问的站点地图',
      fixActionEn: 'Keep the sitemap accurate and accessible',
    });
  } else {
    issues.push({
      id: 'seo_sitemap_missing',
      category: 'seo',
      dimension: 'indexPush',
      severity: 'warning',
      impactPoints: 10,
      titleZh: '本次未确认 /sitemap.xml 结构完整',
      titleEn: 'Could not verify a complete sitemap at /sitemap.xml',
      detailZh: '站点地图可帮助平台发现网址。本次检查不能确定平台是否已通过其他途径发现或收录页面。',
      detailEn: 'Sitemaps can help platforms discover URLs. This check cannot tell whether they found or indexed the pages through other channels.',
      fixActionZh: '检查站点地图的路径和内容，按需生成 /sitemap.xml',
      fixActionEn: 'Check the sitemap path and contents, or generate /sitemap.xml if needed',
      fixTab: 'assets',
      fixAssetKey: 'sitemap',
    });
  }

  if (parsedRobots.sitemaps.length > 0) {
    indexPushScore += 20;
  }
  if (input.hasIndexNowKey) {
    indexPushScore += 25;
  } else {
    issues.push({
      id: 'seo_push_ready',
      category: 'seo',
      dimension: 'indexPush',
      severity: 'warning',
      impactPoints: 6,
      titleZh: '尚未验证 IndexNow 密钥',
      titleEn: 'IndexNow key not verified',
      detailZh: '可通过 IndexNow 提交页面更新通知；是否抓取、收录及所需时间由接收平台决定。',
      detailEn: 'IndexNow can submit page update notifications; recipient platforms control crawling, indexing, and timing.',
      fixActionZh: '前往推送中心配置 IndexNow 密钥',
      fixActionEn: 'Open Push Hub to configure an IndexNow key',
      fixTab: 'push',
    });
  }

  const dimensionScores: Record<GeoDimensionKey, number> = {
    technicalSeo: Math.min(100, Math.max(0, Math.round(techScore))),
    // Normalize the 70 available points so a strong site can reach 100
    // without depending on an optional navigation file.
    aiCorpus: Math.min(100, Math.max(0, Math.round((aiCorpusScore / 70) * 100))),
    entitySchema: Math.min(100, Math.max(0, Math.round(schemaScore))),
    crawlerAccess: Math.min(100, Math.max(0, Math.round(crawlerScore))),
    indexPush: Math.min(100, Math.max(0, Math.round(indexPushScore))),
  };

  const { overallScore, geoScore, seoScore, gateCapsApplied } = aggregateScores(
    dimensionScores, isHttpReachable, htmlSignals, allowedCount
  );

  // Sort issues: critical first, then warning, then passed
  const sevOrder = { critical: 0, warning: 1, passed: 2 };
  issues.sort((a, b) => sevOrder[a.severity] - sevOrder[b.severity] || b.impactPoints - a.impactPoints);

  const hostedDeliveryStatus: GeoHostedDeliveryStatus =
    input.hostedDeliveryStatus || (input.hasHostedAssets ? 'live_verified' : 'not_hosted');

  return {
    id: input.id,
    scoringVersion: GEO_SCORING_VERSION,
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
    hostedDeliveryStatus,
    ...(gateCapsApplied.length > 0 ? { gateCapsApplied } : {}),
    ...(input.deepReport ? { deepReport: input.deepReport } : {}),
    signals: {
      title: htmlSignals.title,
      description: htmlSignals.description,
      canonical: htmlSignals.canonical,
      ...(input.fetchedUrl ? { fetchedUrl: input.fetchedUrl } : {}),
      lang: htmlSignals.lang,
      h1Count: htmlSignals.h1Count,
      h2Count: htmlSignals.h2Count,
      wordCount: htmlSignals.wordCount,
      schemaTypes: htmlSignals.schemaTypes,
      hasRobotsTxt,
      hasSitemapDeclaration: parsedRobots.sitemaps.length > 0,
      hasLlmsTxt,
      hasSitemapXml,
      hasHostedAssets: Boolean(input.hasHostedAssets),
      hostedVersion: input.hostedVersion || 0,
      ttfbMs: input.ttfbMs,
      httpStatus: input.httpStatus,
      isJsShell: htmlSignals.isJsShell,
      noindexDetected: htmlSignals.noindexDetected,
      canonicalMismatch: htmlSignals.canonicalMismatch,
      citabilityScore: htmlSignals.citabilityScore,
      factDataCount: htmlSignals.factDataCount,
      hasFreshnessSignal: htmlSignals.hasFreshnessSignal,
      hasAuthorSignal: htmlSignals.hasAuthorSignal,
      llmsLinkCount: llmsSpec.llmsLinkCount,
      hasOptionalSection: llmsSpec.hasOptionalSection,
    },
    creditsSpent: input.creditsSpent,
    createdAt: input.createdAt || new Date().toISOString(),
  };
}

// Only these findings have a measurable change in the generated artifacts.
// An editor destination (fixAssetKey) is not evidence that an issue is fixed.
export function forecastAsset(audit: GeoAuditSnapshot, issue: GeoAuditIssue): GeoAssetKey | undefined {
  if (audit.scoringVersion !== GEO_SCORING_VERSION || issue.severity === 'passed') return;
  switch (issue.id) {
    case 'geo_robots_missing':
    case 'geo_crawler_blocked': return 'robots';
    // Edge injection skips existing JSON-LD. Adding fields to it needs a manual edit.
    case 'geo_schema_missing': return audit.signals.httpStatus === 200 && !audit.signals.schemaTypes.length ? 'schema' : undefined;
    case 'seo_sitemap_missing': return 'sitemap';
  }
}

export function simulateRankingLift(
  audit: GeoAuditSnapshot,
  selectedIssueIds?: string[],
  crawlerPolicy?: Record<string, boolean>
): GeoLiftSimulation {
  const keys: GeoAssetKey[] = [];
  for (const issue of audit.issues) {
    if (selectedIssueIds && !selectedIssueIds.includes(issue.id)) continue;
    const key = forecastAsset(audit, issue);
    if (key) keys.push(key);
  }
  const sim = forecastAssets(audit, keys, crawlerPolicy);
  if (selectedIssueIds) sim.selectedIssueIds = sim.selectedIssueIds.filter(id => selectedIssueIds.includes(id));
  return sim;
}

export function forecastAssets(
  audit: GeoAuditSnapshot,
  keys: readonly GeoAssetKey[],
  crawlerPolicy?: Record<string, boolean>
): GeoLiftSimulation {
  const dimensionAfter = { ...audit.dimensionScores };
  const currentReadyEngines = audit.engines.filter(e => e.status === 'ready').length;
  const sim: GeoLiftSimulation = {
    currentScore: audit.overallScore,
    projectedScore: audit.overallScore,
    scoreGain: 0,
    currentGeoScore: audit.geoScore,
    projectedGeoScore: audit.geoScore,
    currentSeoScore: audit.seoScore,
    projectedSeoScore: audit.seoScore,
    currentReadyEngines,
    projectedReadyEngines: currentReadyEngines,
    totalEngines: audit.engines.length,
    selectedIssueIds: [],
    dimensionBefore: { ...audit.dimensionScores },
    dimensionAfter,
  };
  if (audit.scoringVersion !== GEO_SCORING_VERSION || !keys.length) return sim;
  const { signals } = audit;
  for (const issue of audit.issues) {
    const key = forecastAsset(audit, issue);
    if (key && keys.includes(key)) sim.selectedIssueIds.push(issue.id);
  }
  // No invented HTML, body, IndexNow or visibility changes. For existing JSON-LD
  // we cannot assume missing fields are repaired by adding a separate graph.
  if (sim.selectedIssueIds.includes('geo_schema_missing')) dimensionAfter.entitySchema = 100;
  if (keys.includes('sitemap') && !signals.hasSitemapXml) dimensionAfter.indexPush += 55;
  const reachable = signals.httpStatus >= 200 && signals.httpStatus < 400;
  let allowed = audit.engines.filter(e => e.crawlerAllowed).length;
  if (keys.includes('robots')) {
    const robots = parseRobotsTxt(generateRobotsTxt(audit.domain, buildDefaultCrawlerPolicy(crawlerPolicy)));
    const target = new URL(audit.targetUrl);
    allowed = GEO_ENGINE_REGISTRY.filter(eng => allowsEngine(robots, eng, target.pathname + target.search)).length;
    dimensionAfter.crawlerAccess = Math.round(75 * allowed / GEO_ENGINE_REGISTRY.length) + 25;
    if (signals.hasSitemapDeclaration === false) dimensionAfter.indexPush += 20;
    sim.projectedReadyEngines = reachable && !signals.noindexDetected && !signals.isJsShell &&
      (signals.citabilityScore ?? 0) >= 45 ? allowed : 0;
  }
  const projected = aggregateScores(dimensionAfter, reachable, signals, allowed);
  sim.projectedScore = projected.overallScore;
  sim.projectedGeoScore = projected.geoScore;
  sim.projectedSeoScore = projected.seoScore;
  sim.scoreGain = projected.overallScore - audit.overallScore;
  return sim;
}

/**
 * Compare technical scores and readiness with the baseline. Improvements include blocked to partial.
 */
export function compareBaselineVsLatest(
  baseline: GeoAuditSnapshot,
  latest: GeoAuditSnapshot
): GeoDomainComparison {
  // A new rubric starts its own baseline, even for callers passing an older snapshot directly.
  if (!sameScoringVersion(baseline, latest)) baseline = latest;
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

