/**
 * Pure Web-Standard, ReDoS-safe HTML / llms.txt / Sitemap parser for GEO & SEO evaluation.
 * Zero node:* or heavy DOM dependencies; runs identically in Cloudflare Workers and Node.
 * Absorbs bounded-regex & O(n) container extraction techniques from feed-api-band/html-markdown.ts.
 */

const MAX_INPUT_HTML_CHARS = 524_288;
const MAX_PRIMARY_HTML_CHARS = 150_000;
const RAWTEXT_NOISE_TAGS = new Set(['script', 'style']);
const ALL_NOISE_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'svg',
  'iframe',
  'canvas',
  'nav',
  'footer',
  'aside',
  'form',
  'button',
]);

export function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/<!\[CDATA\[([\s\S]{0,100000}?)\]\]>/g, '$1')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d{1,7});/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]{1,6});/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function stripInlineTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]{0,1000}>/g, ' '))
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .trim();
}

function resolveMaybeRelativeUrl(href: string, baseUrl?: string): string {
  const clean = decodeHtmlEntities(href).trim();
  if (!clean || /^javascript:/i.test(clean) || /^mailto:/i.test(clean) || /^tel:/i.test(clean) || clean.startsWith('#')) {
    return '';
  }
  if (/^https?:\/\//i.test(clean)) return clean;
  if (!baseUrl) return clean;
  try {
    return new URL(clean, baseUrl).toString();
  } catch {
    return '';
  }
}

/** Find closing '>' of an HTML start tag linearly (quote-aware, bounded). */
function findTagCloseBracket(html: string, attrStart: number): { end: number; selfClosing: boolean } | null {
  let quote: string | null = null;
  const limit = Math.min(html.length, attrStart + 16_384);
  for (let i = attrStart; i < limit; i++) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      let k = i - 1;
      while (k >= attrStart && /\s/.test(html[k])) k--;
      return { end: i + 1, selfClosing: k >= attrStart && html[k] === '/' };
    }
  }
  const fallback = html.indexOf('>', attrStart);
  if (fallback >= 0 && fallback - attrStart <= 16_384) {
    let k = fallback - 1;
    while (k >= attrStart && /\s/.test(html[k])) k--;
    return { end: fallback + 1, selfClosing: k >= attrStart && html[k] === '/' };
  }
  return null;
}

/**
 * O(n) linear comment & noise-block stripper without regex backtracking or length truncation cliffs.
 * Only truncates trailing content when a <script> or <style> block is genuinely unclosed.
 */
function stripCommentsAndNoiseBlocks(html: string, rawtextOnly = false): string {
  const tags = rawtextOnly ? RAWTEXT_NOISE_TAGS : ALL_NOISE_TAGS;
  const chunks: string[] = [];
  const openRx = rawtextOnly
    ? /<!--|<(script|style)(?=[\s/>])/gi
    : /<!--|<(script|style|noscript|svg|iframe|canvas|nav|footer|aside|form|button)(?=[\s/>])/gi;

  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = openRx.exec(html)) !== null) {
    if (match.index < cursor) continue;
    chunks.push(html.slice(cursor, match.index));

    if (match[0] === '<!--') {
      const closeComment = html.indexOf('-->', match.index + 4);
      if (closeComment < 0) {
        cursor = html.length;
        break;
      }
      chunks.push(' ');
      cursor = closeComment + 3;
      openRx.lastIndex = cursor;
      continue;
    }

    const tagName = (match[1] || '').toLowerCase();
    if (!tags.has(tagName)) {
      cursor = match.index + match[0].length;
      openRx.lastIndex = cursor;
      continue;
    }

    const openTagEnd = findTagCloseBracket(html, match.index + match[0].length);
    if (!openTagEnd) {
      if (RAWTEXT_NOISE_TAGS.has(tagName)) {
        cursor = html.length;
        break;
      }
      chunks.push(' ');
      cursor = match.index + match[0].length;
      openRx.lastIndex = cursor;
      continue;
    }

    if (openTagEnd.selfClosing && !RAWTEXT_NOISE_TAGS.has(tagName)) {
      chunks.push(' ');
      cursor = openTagEnd.end;
      openRx.lastIndex = cursor;
      continue;
    }

    if (RAWTEXT_NOISE_TAGS.has(tagName)) {
      const closeRx = new RegExp(`</${tagName}\\s*>`, 'gi');
      closeRx.lastIndex = openTagEnd.end;
      const closeMatch = closeRx.exec(html);
      if (!closeMatch) {
        // Only truncate after a genuinely unclosed <script> or <style>
        cursor = html.length;
        break;
      }
      chunks.push(' ');
      cursor = closeMatch.index + closeMatch[0].length;
      openRx.lastIndex = cursor;
      continue;
    }

    // Balanced nested scan for structural noise containers (nav, footer, svg, etc.)
    const nestedRx = new RegExp(`<(/?)${tagName}(?=[\\s/>])`, 'gi');
    nestedRx.lastIndex = openTagEnd.end;
    let depth = 1;
    let closedAt = -1;
    let nm: RegExpExecArray | null;
    while ((nm = nestedRx.exec(html)) !== null) {
      const isClosing = nm[1] === '/';
      const tagEnd = findTagCloseBracket(html, nm.index + nm[0].length);
      if (!tagEnd) break;
      nestedRx.lastIndex = tagEnd.end;
      if (isClosing) {
        depth--;
        if (depth === 0) {
          closedAt = tagEnd.end;
          break;
        }
      } else if (!tagEnd.selfClosing) {
        depth++;
      }
    }

    chunks.push(' ');
    // If non-rawtext tag (e.g. unclosed <button>) lacks a closing tag, strip only its opening tag rather than wiping body
    cursor = closedAt >= 0 ? closedAt : openTagEnd.end;
    openRx.lastIndex = cursor;
  }

  if (cursor < html.length) {
    chunks.push(html.slice(cursor));
  }
  return chunks.join('');
}

/** O(n) linear extraction of top-level matching container blocks (supports nested same-name tags). */
function extractAllContainersInner(html: string, tagName: string, maxItems = 40): string[] {
  const results: string[] = [];
  const tagRx = new RegExp(`<(/?)${tagName}(?=[\\s/>])`, 'gi');
  let m: RegExpExecArray | null;
  while ((m = tagRx.exec(html)) !== null && results.length < maxItems) {
    if (m[1] === '/') continue;
    const openEnd = findTagCloseBracket(html, m.index + m[0].length);
    if (!openEnd) break;
    tagRx.lastIndex = openEnd.end;
    if (openEnd.selfClosing) continue;

    let depth = 1;
    let innerEnd = html.length;
    let nm: RegExpExecArray | null;
    while ((nm = tagRx.exec(html)) !== null) {
      const isClose = nm[1] === '/';
      const endInfo = findTagCloseBracket(html, nm.index + nm[0].length);
      if (!endInfo) break;
      tagRx.lastIndex = endInfo.end;
      if (isClose) {
        depth--;
        if (depth === 0) {
          innerEnd = nm.index;
          break;
        }
      } else if (!endInfo.selfClosing) {
        depth++;
      }
    }
    results.push(html.slice(openEnd.end, innerEnd));
  }
  return results;
}

/** O(n) linear extraction of the first matching container inner HTML without catastrophic backtracking. */
function extractFirstContainerInner(html: string, tagName: string): string | undefined {
  return extractAllContainersInner(html, tagName, 1)[0];
}

/** Count Latin alphanumeric tokens + CJK characters as effective word count. */
export function countEffectiveWords(text: string): number {
  if (!text) return 0;
  const latinWords = (text.match(/[a-zA-Z0-9]+/g) || []).length;
  const cjkChars = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  return latinWords + cjkChars;
}

export interface HtmlMarkdownResult {
  title: string;
  markdown: string;
  textLength: number;
  cleanWordCount: number;
  looksLikeJsShell: boolean;
  isJsShell: boolean;
  hasJsShellMarker: boolean;
}

/**
 * Strips comments and non-content noise tags (script/style/noscript/svg/iframe/canvas/nav/footer/aside/form/button),
 * focuses on <article>/<main>/<body>, converts to clean Markdown, and detects CSR/SPA JS shells.
 */
export function extractMarkdownFromHtml(html: string, baseUrl?: string): HtmlMarkdownResult {
  const raw = String(html || '').slice(0, MAX_INPUT_HTML_CHARS);
  if (!raw.trim()) {
    return {
      title: '',
      markdown: '',
      textLength: 0,
      cleanWordCount: 0,
      looksLikeJsShell: true,
      isJsShell: false,
      hasJsShellMarker: false,
    };
  }

  const noScriptStyle = stripCommentsAndNoiseBlocks(raw, true);
  const headSlice = noScriptStyle.slice(0, 64_000);
  const ogTitleMatch =
    /<meta[^>]{0,1000}(?:property|name)=["']og:title["'][^>]{0,1000}content=["']([^"']{1,500})["'][^>]{0,1000}>/i.exec(
      headSlice
    ) ??
    /<meta[^>]{0,1000}content=["']([^"']{1,500})["'][^>]{0,1000}(?:property|name)=["']og:title["'][^>]{0,1000}>/i.exec(
      headSlice
    );
  const titleTagMatch = /<title[^>]{0,400}>([\s\S]{0,500}?)<\/title>/i.exec(headSlice);
  const title = stripInlineTags(ogTitleMatch?.[1] || titleTagMatch?.[1] || '').slice(0, 240);

  // Bounded SPA / JS-shell markers
  const hasEmptyMountNode =
    /<(?:div|main|section)[^>]{0,600}\bid=["'](?:__next|__nuxt|root|app|mount)["'][^>]{0,600}>\s*<\/(?:div|main|section)>/i.test(
      raw
    );
  const hasEnableJsNoscript =
    /<noscript[^>]{0,400}>[\s\S]{0,2000}?(?:enable\s+javascript|javascript\s+is\s+required|turn\s+on\s+javascript|需要启用\s*javascript|请开启\s*javascript)/i.test(
      raw
    );
  const hasFrameworkHydration =
    raw.includes('__NEXT_DATA__') ||
    raw.includes('__NUXT__') ||
    /<script[^>]{0,600}\btype=["']module["'][^>]{0,600}\bsrc=/i.test(raw) ||
    /<script[^>]{0,600}\bsrc=["'][^"']{1,250}(?:bundle|app|main|chunk|vite|react|vue)[^"']{0,150}\.js/i.test(raw);
  const hasJsShellMarker = hasEmptyMountNode || hasEnableJsNoscript || hasFrameworkHydration;

  // Linear O(n) stripping of comments and non-content noise blocks (handles >100KB inline style/script cleanly)
  let cleaned = stripCommentsAndNoiseBlocks(raw, false);

  // Prefer single long <article>, otherwise aggregate multi-card <article> blocks or fall back to <main>/<body>
  const articles = extractAllContainersInner(cleaned, 'article', 40);
  const mainInner = extractFirstContainerInner(cleaned, 'main');
  const bodyInner = extractFirstContainerInner(cleaned, 'body');

  const firstArticle = articles[0];
  const firstArticleWords = firstArticle ? countEffectiveWords(stripInlineTags(firstArticle)) : 0;
  let selectedBlock: string;

  if (firstArticle && firstArticleWords >= 120) {
    selectedBlock = firstArticle;
  } else {
    const combinedArticles = articles.join('\n\n');
    const combinedArticlesWords = combinedArticles
      ? countEffectiveWords(stripInlineTags(combinedArticles))
      : 0;
    const mainWords = mainInner ? countEffectiveWords(stripInlineTags(mainInner)) : 0;

    if (mainInner && mainWords >= Math.max(40, combinedArticlesWords)) {
      selectedBlock = mainInner;
    } else if (articles.length > 1 && combinedArticlesWords >= 80) {
      selectedBlock = combinedArticles;
    } else if (mainInner && mainWords >= 40) {
      selectedBlock = mainInner;
    } else {
      selectedBlock = bodyInner ?? (combinedArticles || cleaned);
    }
  }

  const primaryBlock = selectedBlock.slice(0, MAX_PRIMARY_HTML_CHARS);

  cleaned = primaryBlock;

  // Bounded HTML -> Markdown conversion
  cleaned = cleaned.replace(/<h([1-6])\b[^>]{0,1000}>([\s\S]{0,1000}?)<\/h\1>/gi, (_m, lvl, inner) => {
    const hashes = '#'.repeat(Math.min(6, Math.max(1, Number(lvl))));
    return `\n\n${hashes} ${stripInlineTags(inner)}\n\n`;
  });

  if (/<\/a>/i.test(cleaned)) {
    cleaned = cleaned.replace(
      /<a\b[^>]{0,1000}href=["']([^"']{1,2000})["'][^>]{0,1000}>([\s\S]{0,2000}?)<\/a>/gi,
      (_m, href, inner) => {
        const label = stripInlineTags(inner);
        const url = resolveMaybeRelativeUrl(href, baseUrl);
        if (!label) return '';
        return url ? `[${label}](${url})` : label;
      }
    );
  }

  cleaned = cleaned
    .replace(/<li\b[^>]{0,1000}>([\s\S]{0,2000}?)<\/li>/gi, (_m, inner) => `\n- ${stripInlineTags(inner)}`)
    .replace(
      /<blockquote\b[^>]{0,1000}>([\s\S]{0,5000}?)<\/blockquote>/gi,
      (_m, inner) => `\n> ${stripInlineTags(inner)}\n`
    )
    .replace(
      /<pre\b[^>]{0,1000}>([\s\S]{0,10000}?)<\/pre>/gi,
      (_m, inner) => `\n\`\`\`\n${decodeHtmlEntities(inner.replace(/<[^>]{0,1000}>/g, ''))}\n\`\`\`\n`
    )
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|tr|figure|figcaption)>/gi, '\n\n');

  const markdown = decodeHtmlEntities(cleaned.replace(/<[^>]{0,1000}>/g, ''))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const textLength = markdown.replace(/\s+/g, '').length;
  const cleanWordCount = countEffectiveWords(markdown);
  const looksLikeJsShell = textLength < 180 || (hasJsShellMarker && textLength < 400);
  // Strict SPA/CSR shell detection: requires an actual JS-shell / hydration indicator combined with low static body content
  const isJsShell =
    (hasEmptyMountNode && cleanWordCount < 180) ||
    (hasEnableJsNoscript && cleanWordCount < 180) ||
    (hasFrameworkHydration && cleanWordCount < 80);

  return {
    title,
    markdown,
    textLength,
    cleanWordCount,
    looksLikeJsShell,
    isJsShell,
    hasJsShellMarker,
  };
}

export interface RobotsDirectivesResult {
  noindexDetected: boolean;
  noaiDetected: boolean;
  nosnippetDetected: boolean;
  directives: string[];
}

export function parseRobotsDirectives(html: string, xRobotsTag?: string): RobotsDirectivesResult {
  const headSlice = stripCommentsAndNoiseBlocks(String(html || '').slice(0, MAX_INPUT_HTML_CHARS), true).slice(
    0,
    64_000
  );
  const rawTokens: string[] = [];

  if (xRobotsTag && xRobotsTag.trim()) {
    rawTokens.push(...xRobotsTag.toLowerCase().split(/[,;\s]+/));
  }

  const metaRx1 =
    /<meta[^>]{0,1000}\bname=["'](?:robots|googlebot|bingbot|baiduspider)["'][^>]{0,1000}\bcontent=["']([^"']{1,300})["'][^>]{0,1000}>/gi;
  const metaRx2 =
    /<meta[^>]{0,1000}\bcontent=["']([^"']{1,300})["'][^>]{0,1000}\bname=["'](?:robots|googlebot|bingbot|baiduspider)["'][^>]{0,1000}>/gi;

  for (const rx of [metaRx1, metaRx2]) {
    let m: RegExpExecArray | null;
    while ((m = rx.exec(headSlice)) !== null) {
      if (m[1]) rawTokens.push(...m[1].toLowerCase().split(/[,;\s]+/));
    }
  }

  const directives = Array.from(
    new Set(
      rawTokens
        .map((t) => t.replace(/^[^:]+:/, '').trim())
        .filter(Boolean)
    )
  );

  const noindexDetected = directives.includes('noindex') || directives.includes('none');
  const noaiDetected = directives.includes('noai') || directives.includes('noimageai');
  const nosnippetDetected = directives.includes('nosnippet');

  return {
    noindexDetected,
    noaiDetected,
    nosnippetDetected,
    directives,
  };
}

export function checkCanonicalMismatch(canonical: string, targetUrl: string): boolean {
  const clean = (canonical || '').trim();
  if (!clean) return false;
  try {
    const target = new URL(targetUrl);
    const resolved = new URL(clean, target.origin);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return true;
    const normHost = (h: string) => h.toLowerCase().replace(/^www\./, '');
    if (normHost(resolved.hostname) !== normHost(target.hostname)) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

export interface SchemaAnalysisResult {
  schemaTypes: string[];
  completenessScore: number; // 0..100
  missingFields: string[];
  hasFreshnessInSchema: boolean;
  hasAuthorInSchema: boolean;
}

function collectSchemaNodes(node: unknown, out: Array<Record<string, unknown>>): void {
  if (!node || out.length >= 40) return;
  if (Array.isArray(node)) {
    for (const item of node) collectSchemaNodes(item, out);
    return;
  }
  if (typeof node === 'object') {
    const rec = node as Record<string, unknown>;
    if (rec['@type']) out.push(rec);
    if (rec['@graph']) collectSchemaNodes(rec['@graph'], out);
  }
}

export function extractSchemaAnalysis(html: string): SchemaAnalysisResult {
  const raw = String(html || '').slice(0, MAX_INPUT_HTML_CHARS);
  const nodes: Array<Record<string, unknown>> = [];
  const schemaSet = new Set<string>();

  const ldRx = /<script[^>]{0,300}\btype=["']application\/ld\+json["'][^>]{0,300}>([\s\S]{1,65536}?)<\/script>/gi;
  let match: RegExpExecArray | null;
  let blocks = 0;
  while ((match = ldRx.exec(raw)) !== null && blocks < 20) {
    blocks++;
    try {
      const parsed = JSON.parse(match[1].trim());
      collectSchemaNodes(parsed, nodes);
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  let hasFreshnessInSchema = false;
  let hasAuthorInSchema = false;
  const missingFields: string[] = [];
  let checkedEntities = 0;
  let validEntities = 0;

  for (const node of nodes) {
    const rawType = node['@type'];
    const types = Array.isArray(rawType)
      ? rawType.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).map((t) => t.trim())
      : typeof rawType === 'string' && rawType.trim()
        ? [rawType.trim()]
        : [];

    for (const t of types) schemaSet.add(t);

    if (typeof node.datePublished === 'string' || typeof node.dateModified === 'string') {
      hasFreshnessInSchema = true;
    }
    if (node.author || types.includes('Organization') || types.includes('Person')) {
      hasAuthorInSchema = true;
    }

    for (const t of types) {
      if (t === 'Organization') {
        checkedEntities++;
        const missing: string[] = [];
        if (typeof node.name !== 'string' || !node.name.trim()) missing.push('Organization.name');
        if (typeof node.url !== 'string' || !node.url.trim()) missing.push('Organization.url');
        if (missing.length === 0) validEntities++;
        else missingFields.push(...missing);
      } else if (t === 'WebSite') {
        checkedEntities++;
        const missing: string[] = [];
        if (typeof node.name !== 'string' || !node.name.trim()) missing.push('WebSite.name');
        if (typeof node.url !== 'string' || !node.url.trim()) missing.push('WebSite.url');
        if (missing.length === 0) validEntities++;
        else missingFields.push(...missing);
      } else if (t === 'FAQPage') {
        checkedEntities++;
        const mainEntity = Array.isArray(node.mainEntity) ? node.mainEntity : [];
        const hasValidQa = mainEntity.some((item: any) => {
          if (!item || typeof item !== 'object') return false;
          const q = typeof item.name === 'string' && item.name.trim().length > 0;
          const a =
            item.acceptedAnswer &&
            typeof item.acceptedAnswer === 'object' &&
            typeof item.acceptedAnswer.text === 'string' &&
            item.acceptedAnswer.text.trim().length > 0;
          return q && a;
        });
        if (hasValidQa) validEntities++;
        else missingFields.push('FAQPage.mainEntity');
      } else if (t === 'Article' || t === 'BlogPosting' || t === 'NewsArticle') {
        checkedEntities++;
        const missing: string[] = [];
        if (typeof node.headline !== 'string' || !node.headline.trim()) missing.push(`${t}.headline`);
        if (typeof node.datePublished !== 'string' || !node.datePublished.trim()) missing.push(`${t}.datePublished`);
        if (missing.length === 0) validEntities++;
        else missingFields.push(...missing);
      } else if (t === 'SoftwareApplication' || t === 'Product') {
        checkedEntities++;
        const missing: string[] = [];
        if (typeof node.name !== 'string' || !node.name.trim()) missing.push(`${t}.name`);
        if (!node.description && !node.offers) missing.push(`${t}.description`);
        if (missing.length === 0) validEntities++;
        else missingFields.push(...missing);
      }
    }
  }

  const completenessScore =
    schemaSet.size === 0
      ? 0
      : checkedEntities === 0
        ? 75
        : Math.round((validEntities / checkedEntities) * 100);

  return {
    schemaTypes: [...schemaSet],
    completenessScore,
    missingFields: Array.from(new Set(missingFields)),
    hasFreshnessInSchema,
    hasAuthorInSchema,
  };
}

export interface LlmsTxtLinkEntry {
  title: string;
  url: string;
  description: string;
  hasDescription: boolean;
  section: string;
}

export interface ParsedLlmsTxtSpec {
  exists: boolean;
  hasH1: boolean;
  hasSummaryQuote: boolean;
  hasSections: boolean;
  hasOptionalSection: boolean;
  links: LlmsTxtLinkEntry[];
  llmsLinkCount: number;
  describedLinkCount: number;
  isSpecCompliant: boolean;
}

/**
 * Validates /llms.txt against llmstxt.org v2 spec:
 * # H1 title, > summary blockquote, ## Section headings, - [Title](URL): Brief description, ## Optional.
 */
export function parseLlmsTxtSpec(llmsTxt: string): ParsedLlmsTxtSpec {
  const raw = String(llmsTxt || '').slice(0, 65_536);
  const exists = raw.trim().length > 40;
  if (!exists) {
    return {
      exists: false,
      hasH1: false,
      hasSummaryQuote: false,
      hasSections: false,
      hasOptionalSection: false,
      links: [],
      llmsLinkCount: 0,
      describedLinkCount: 0,
      isSpecCompliant: false,
    };
  }

  const hasH1 = /^#\s+\S+/m.test(raw);
  const hasSummaryQuote = /^>\s+\S+/m.test(raw);
  const hasSections = /^##\s+\S+/m.test(raw);
  const hasOptionalSection = /^##\s+Optional\b/im.test(raw);

  const links: LlmsTxtLinkEntry[] = [];
  const seenUrls = new Set<string>();
  let currentSection = 'Root';

  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^##\s+/.test(trimmed)) {
      currentSection = trimmed.replace(/^##\s+/, '').trim();
      continue;
    }
    const m = /^[-*]\s+\[([^\]]{1,160})\]\((https?:\/\/[^\s)]{4,1000})\)(?:\s*[:：—-]\s*(.{1,400}))?$/i.exec(
      trimmed
    );
    if (m && links.length < 50) {
      const url = m[2].trim();
      if (seenUrls.has(url)) continue;
      seenUrls.add(url);
      const description = (m[3] || '').trim();
      links.push({
        title: m[1].trim(),
        url,
        description,
        hasDescription: description.length >= 6,
        section: currentSection,
      });
    }
  }

  const describedLinkCount = links.filter((l) => l.hasDescription).length;
  const isSpecCompliant = hasH1 && (links.length >= 1 || /https?:\/\//.test(raw));

  return {
    exists,
    hasH1,
    hasSummaryQuote,
    hasSections,
    hasOptionalSection,
    links,
    llmsLinkCount: links.length,
    describedLinkCount,
    isSpecCompliant,
  };
}

/** Extracts up to `maxUrls` <loc> URLs from a sitemap.xml safely with bounded regex. */
export function parseSitemapUrls(sitemapXml: string, maxUrls = 20): string[] {
  const raw = String(sitemapXml || '').slice(0, 128_000);
  const urls: string[] = [];
  const seen = new Set<string>();
  const locRx = /<loc[^>]{0,100}>([\s\S]{4,1000}?)<\/loc>/gi;
  let m: RegExpExecArray | null;
  while ((m = locRx.exec(raw)) !== null && urls.length < maxUrls) {
    const url = decodeHtmlEntities(m[1]).trim();
    if (/^https?:\/\//i.test(url) && !seen.has(url)) {
      seen.add(url);
      urls.push(url);
    }
  }
  return urls;
}

export interface ParsedGeoHtmlSignals {
  title: string;
  description: string;
  canonical: string;
  canonicalMismatch: boolean;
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
  schemaCompleteness: number;
  schemaMissingFields: string[];
  hasFaqPattern: boolean;
  wordCount: number;
  cleanMarkdown: string;
  isJsShell: boolean;
  looksLikeJsShell: boolean;
  noindexDetected: boolean;
  noaiDetected: boolean;
  nosnippetDetected: boolean;
  factDataCount: number;
  hasDirectAnswerBlock: boolean;
  hasFreshnessSignal: boolean;
  hasAuthorSignal: boolean;
  citabilityScore: number;
  links: Array<{ text: string; href: string }>;
}

function extractMetaContent(headSlice: string, attrName: 'name' | 'property', value: string): string {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re1 = new RegExp(
    `<meta[^>]{0,1000}\\b${attrName}=["']${escaped}["'][^>]{0,1000}\\bcontent=["']([^"']{0,600})["'][^>]{0,1000}>`,
    'i'
  );
  const re2 = new RegExp(
    `<meta[^>]{0,1000}\\bcontent=["']([^"']{0,600})["'][^>]{0,1000}\\b${attrName}=["']${escaped}["'][^>]{0,1000}>`,
    'i'
  );
  const match = re1.exec(headSlice) || re2.exec(headSlice);
  return match ? decodeHtmlEntities(match[1]).trim() : '';
}

/**
 * Full high-SNR HTML parser for GEO Rubric v2 scoring, deep audit & asset extraction.
 */
export function parseHtmlForGeo(
  html: string,
  baseUrl: string,
  headers?: { xRobotsTag?: string }
): ParsedGeoHtmlSignals {
  const safeHtml = String(html || '').slice(0, MAX_INPUT_HTML_CHARS);
  const cleanForMetaAndSignals = stripCommentsAndNoiseBlocks(safeHtml, true);
  const headSlice = cleanForMetaAndSignals.slice(0, 64_000);

  const titleMatch = /<title[^>]{0,400}>([\s\S]{0,500}?)<\/title>/i.exec(headSlice);
  const title = titleMatch ? stripInlineTags(titleMatch[1]).slice(0, 240) : '';

  const description = extractMetaContent(headSlice, 'name', 'description');
  const ogTitle = extractMetaContent(headSlice, 'property', 'og:title');
  const ogDescription = extractMetaContent(headSlice, 'property', 'og:description');
  const ogImage = extractMetaContent(headSlice, 'property', 'og:image');
  const twitterCard = extractMetaContent(headSlice, 'name', 'twitter:card');

  const canonicalMatch =
    /<link[^>]{0,1000}\brel=["']canonical["'][^>]{0,1000}\bhref=["']([^"']{1,1000})["'][^>]{0,1000}>/i.exec(
      headSlice
    ) ||
    /<link[^>]{0,1000}\bhref=["']([^"']{1,1000})["'][^>]{0,1000}\brel=["']canonical["'][^>]{0,1000}>/i.exec(
      headSlice
    );
  const canonical = canonicalMatch ? decodeHtmlEntities(canonicalMatch[1]).trim() : '';
  const canonicalMismatch = checkCanonicalMismatch(canonical, baseUrl);

  const langMatch = /<html[^>]{0,600}\blang=["']([^"']{1,40})["'][^>]{0,600}>/i.exec(headSlice);
  const lang = langMatch ? langMatch[1].trim() : '';
  const hasHreflang = /<link[^>]{0,1000}\bhreflang=["'][^"']{1,40}["'][^>]{0,1000}>/i.test(headSlice);

  const robotsDir = parseRobotsDirectives(cleanForMetaAndSignals, headers?.xRobotsTag);
  const mdRes = extractMarkdownFromHtml(safeHtml, baseUrl);
  const schemaRes = extractSchemaAnalysis(safeHtml);

  // Extract headings with bounded regex
  const h1Matches = [...cleanForMetaAndSignals.matchAll(/<h1[^>]{0,600}>([\s\S]{0,600}?)<\/h1>/gi)];
  const h2Matches = [...cleanForMetaAndSignals.matchAll(/<h2[^>]{0,600}>([\s\S]{0,600}?)<\/h2>/gi)];
  const h3Matches = [...cleanForMetaAndSignals.matchAll(/<h3[^>]{0,600}>([\s\S]{0,600}?)<\/h3>/gi)];

  const headings = [...h1Matches, ...h2Matches]
    .map((m) => stripInlineTags(m[1]))
    .filter((s) => s.length >= 2)
    .slice(0, 14);

  const hasFaqPattern =
    schemaRes.schemaTypes.includes('FAQPage') ||
    /(常见问题|FAQ|Q&A|为什么|如何|怎么|What is|How to|How does)/i.test(
      `${headings.join(' ')} ${mdRes.markdown.slice(0, 1800)}`
    );

  // Citability signals (split % / Chinese quantifiers from ASCII units to avoid trailing \b failure)
  const factMatches =
    mdRes.markdown.match(
      /(?:\b\d+(?:\.\d+)?\s*(?:%|倍|万|亿|个|项|年|天|小时|分钟)|\b\d+(?:\.\d+)?\s*(?:ms|s|GB|MB|KB|TB|USD|CNY|x)(?![a-zA-Z0-9])|\$\d+(?:,\d{3})*(?:\.\d+)?|\b20[12]\d\b)/gi
    ) || [];
  const tableRows = (cleanForMetaAndSignals.match(/<tr\b/gi) || []).length;
  const factDataCount = Math.min(99, factMatches.length + (tableRows >= 2 ? tableRows : 0));

  const hasBlockquote = /<blockquote\b/i.test(cleanForMetaAndSignals);
  const listItemsCount = (cleanForMetaAndSignals.match(/<li\b/gi) || []).length;
  const firstParagraph = mdRes.markdown.split(/\n{2,}/).find((p) => !p.startsWith('#') && p.length >= 40) || '';
  const hasDefinitionLead =
    firstParagraph.length >= 40 &&
    /(?:is a|is an|provides|enables|helps|offers|platform|service|tool|是指|提供|支持|用于|平台|工具|服务|方案)/i.test(
      firstParagraph
    );
  const hasDirectAnswerBlock = hasFaqPattern || hasBlockquote || listItemsCount >= 3 || hasDefinitionLead;

  const hasFreshnessMeta =
    /<time[^>]{0,400}\bdatetime=["'][^"']{4,60}["']/i.test(cleanForMetaAndSignals) ||
    Boolean(extractMetaContent(headSlice, 'property', 'article:published_time')) ||
    Boolean(extractMetaContent(headSlice, 'property', 'article:modified_time')) ||
    Boolean(extractMetaContent(headSlice, 'name', 'last-modified')) ||
    Boolean(extractMetaContent(headSlice, 'name', 'date'));
  const hasFreshnessSignal = hasFreshnessMeta || schemaRes.hasFreshnessInSchema;

  const hasAuthorMeta =
    Boolean(extractMetaContent(headSlice, 'name', 'author')) ||
    /<a[^>]{0,600}\brel=["']author["']/i.test(cleanForMetaAndSignals);
  const hasAuthorSignal = hasAuthorMeta || schemaRes.hasAuthorInSchema;

  // Composite citability score (0..100)
  let citabilityScore = 0;
  if (!mdRes.isJsShell) citabilityScore += 25;
  if (mdRes.cleanWordCount >= 180) citabilityScore += 20;
  else if (mdRes.cleanWordCount >= 80) citabilityScore += 10;
  if (hasDirectAnswerBlock) citabilityScore += 20;
  if (factDataCount >= 3) citabilityScore += 15;
  else if (factDataCount >= 1) citabilityScore += 8;
  if (hasFreshnessSignal) citabilityScore += 10;
  if (hasAuthorSignal) citabilityScore += 10;

  // Extract internal same-origin links (bounded)
  const links: Array<{ text: string; href: string }> = [];
  const seenHref = new Set<string>();
  let origin = '';
  try {
    origin = new URL(baseUrl).origin;
  } catch {
    origin = '';
  }

  if (/<\/a>/i.test(cleanForMetaAndSignals)) {
    const anchorRx = /<a\b[^>]{0,1000}\bhref=["']([^"'#]{1,1000})["'][^>]{0,1000}>([\s\S]{0,600}?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = anchorRx.exec(cleanForMetaAndSignals)) !== null && links.length < 16) {
      const rawHref = m[1].trim();
      if (
        !rawHref ||
        rawHref.startsWith('mailto:') ||
        rawHref.startsWith('tel:') ||
        rawHref.startsWith('javascript:')
      ) {
        continue;
      }
      try {
        const resolved = new URL(decodeHtmlEntities(rawHref), baseUrl);
        if (origin && resolved.origin !== origin) continue;
        // Skip static asset files
        if (/\.(?:png|jpe?g|gif|svg|webp|ico|css|js|woff2?|pdf|zip)$/i.test(resolved.pathname)) continue;
        const cleanHref = `${resolved.origin}${resolved.pathname}${resolved.search}`;
        if (seenHref.has(cleanHref)) continue;
        seenHref.add(cleanHref);
        const text = stripInlineTags(m[2]).slice(0, 60) || resolved.pathname;
        links.push({ text, href: cleanHref });
      } catch {
        // Ignore invalid URL
      }
    }
  }

  return {
    title,
    description,
    canonical,
    canonicalMismatch,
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
    schemaTypes: schemaRes.schemaTypes,
    schemaCompleteness: schemaRes.completenessScore,
    schemaMissingFields: schemaRes.missingFields,
    hasFaqPattern,
    wordCount: mdRes.cleanWordCount,
    cleanMarkdown: mdRes.markdown,
    isJsShell: mdRes.isJsShell,
    looksLikeJsShell: mdRes.looksLikeJsShell,
    noindexDetected: robotsDir.noindexDetected,
    noaiDetected: robotsDir.noaiDetected,
    nosnippetDetected: robotsDir.nosnippetDetected,
    factDataCount,
    hasDirectAnswerBlock,
    hasFreshnessSignal,
    hasAuthorSignal,
    citabilityScore: Math.min(100, citabilityScore),
    links,
  };
}
