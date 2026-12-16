import type { GeoPathCoverage } from '../../types';
import { isPathAllowed, parseRobotsTxt, rulesForCrawler } from './engine';
import { parseSitemapUrls } from './htmlParser';
import { GEO_ENGINE_REGISTRY } from './registry';

const MAX_PATHS = 500;
const MAX_RULE_WORK = 50_000;

/** Check paths against the downloaded policy. This does not fetch or prove indexation. */
export function planDeepPages(input: {
  targetUrl: string;
  sitemapXml: string;
  links: { href: string }[];
  robotsTxt: string;
  robotsComplete: boolean;
}): { pages: string[]; coverage: GeoPathCoverage } {
  const target = new URL(input.targetUrl);
  target.hash = '';
  const paths = new Map<string, URL>();
  const sections = new Map<string, string>();
  let limited = false;
  function add(raw: string) {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return; // A malformed sitemap entry is not a page.
    }
    if (url.origin !== target.origin || url.username || url.password) return;
    url.hash = '';
    const { pathname, href } = url;
    if (href === target.href || pathname === '/' || paths.has(href)) return;
    if (/\.(?:xml|gz|png|jpe?g|gif|svg|webp|ico|css|js|woff2?|pdf|zip|mp4|txt)$/i.test(pathname)) return;
    if (paths.size >= MAX_PATHS) {
      limited = true;
      return;
    }
    paths.set(href, url);
    const section = pathname.split('/', 2)[1];
    if (sections.size < 3 && !sections.has(section)) sections.set(section, href);
  }

  // An index references other sitemaps, not HTML pages. Do not fan out to child maps.
  if (/<urlset\b/i.test(input.sitemapXml) && !/<sitemapindex\b/i.test(input.sitemapXml)) {
    const locations = parseSitemapUrls(input.sitemapXml, MAX_PATHS + 1);
    limited = locations.length > MAX_PATHS || input.sitemapXml.length > 128_000 || !/<\/urlset\s*>/i.test(input.sitemapXml);
    for (const url of locations) add(url);
  }
  for (const { href } of input.links) add(href);
  const pages = [...sections.values()];
  for (const href of paths.keys()) {
    if (pages.length >= 3) break;
    if (!pages.includes(href)) pages.push(href);
  }

  const coverage: GeoPathCoverage = {
    candidates: paths.size, checked: 0, blocked: 0, bots: [], examples: [],
  };
  if (!input.robotsComplete) {
    coverage.limitedBy = 'robots';
    return { pages, coverage };
  }
  if (limited) coverage.limitedBy = 'sample';
  const robots = parseRobotsTxt(input.robotsTxt);
  const bots = [...new Set(GEO_ENGINE_REGISTRY.map((e) => e.primaryBot))];
  // Most sites have just one wildcard group. Evaluate that policy once per path.
  const policies = new Map<string, { groups: typeof robots.groups; bots: string[] }>();
  let workPerPath = 1;
  let wildcardWork = 0;
  for (const bot of bots) {
    const { groups, explicitRule } = rulesForCrawler(robots, bot);
    const key = explicitRule ? bot : '*';
    const shared = policies.get(key);
    if (shared) {
      shared.bots.push(bot);
      continue;
    }
    if (!groups.some((g) => g.disallow.some(Boolean))) continue;
    policies.set(key, { groups, bots: [bot] });
    for (const g of groups) {
      for (const rule of [...g.allow, ...g.disallow]) {
        workPerPath += 1 + Math.floor(rule.length / 32);
        if (rule.includes('*')) wildcardWork += 1 + Math.floor(rule.length / 16);
      }
    }
  }
  const affected = new Set<string>();
  let remaining = MAX_RULE_WORK;
  for (const url of paths.values()) {
    const path = url.pathname + url.search;
    remaining -= workPerPath + wildcardWork * Math.ceil(path.length / 16);
    if (remaining < 0) {
      coverage.limitedBy = 'budget';
      break;
    }
    coverage.checked++;
    const denied: string[] = [];
    for (const policy of policies.values()) {
      if (!isPathAllowed(policy.groups, path)) denied.push(...policy.bots);
    }
    if (!denied.length) continue;
    coverage.blocked++;
    for (const bot of denied) affected.add(bot);
    if (coverage.examples.length < 3) {
      coverage.examples.push({ path: path.length > 160 ? `${path.slice(0, 159)}…` : path, bots: denied });
    }
  }
  coverage.bots = [...affected];
  return { pages, coverage };
}
