import type { APIRoute } from 'astro';
import { validateAndNormalizeTargetUrl } from '../../../lib/geo/engine';
import { safeProbeFetch } from '../../../lib/geo/probe';
import { checkRateLimit } from '../../../lib/server/apiKeys';
import { assertCsrf, errorJson, json, readJsonBody } from '../../../lib/server/http';
import { isPreviewAuthAllowed } from '../../../lib/server/security';
import { ServerStore } from '../../../lib/server/store';

// Strictly zero-cost sliding-window per-IP rate limiter helper (retained for unit tests)
const GUEST_WINDOW_SECONDS = 10 * 60;
const GUEST_WINDOW_MS = GUEST_WINDOW_SECONDS * 1000;
const GUEST_MAX_REQUESTS = 8;
const guestRateBuckets = new Map<string, number[]>();

export function checkGuestRateLimit(clientKey: string, now = Date.now()): {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
} {
  const prev = guestRateBuckets.get(clientKey) || [];
  const active = prev.filter((ts) => now - ts < GUEST_WINDOW_MS);
  if (active.length >= GUEST_MAX_REQUESTS) {
    const oldest = active[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((GUEST_WINDOW_MS - (now - oldest)) / 1000));
    guestRateBuckets.set(clientKey, active);
    return { allowed: false, remaining: 0, retryAfterSec };
  }
  active.push(now);
  guestRateBuckets.set(clientKey, active);
  // Prevent unbounded memory growth in long-running processes
  if (guestRateBuckets.size > 2000) {
    const firstKey = guestRateBuckets.keys().next().value;
    if (firstKey) guestRateBuckets.delete(firstKey);
  }
  return {
    allowed: true,
    remaining: Math.max(0, GUEST_MAX_REQUESTS - active.length),
    retryAfterSec: 0,
  };
}

export function resetGuestRateLimiterForTests(): void {
  guestRateBuckets.clear();
}

function extractGuestSignals(html: string, robotsBody: string, llmsBody: string) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = (titleMatch?.[1] || '').replace(/\s+/g, ' ').trim().slice(0, 140);

  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
  const description = (descMatch?.[1] || '').replace(/\s+/g, ' ').trim().slice(0, 220);

  const canonicalMatch = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i);
  const canonical = (canonicalMatch?.[1] || '').trim();

  const h1Count = (html.match(/<h1[\s>]/gi) || []).length;
  const hasJsonLd = /application\/ld\+json/i.test(html);
  const hasOpenGraph = /property=["']og:title["']/i.test(html);
  const hasRobotsTxt = robotsBody.trim().length > 10;
  const hasLlmsTxt = llmsBody.trim().length > 40;

  // Lightweight deterministic baseline score (strictly basic zero-cost signals only)
  let basicScore = 10;
  if (title.length >= 10) basicScore += 18;
  if (description.length >= 30) basicScore += 16;
  if (h1Count === 1) basicScore += 10;
  else if (h1Count > 1) basicScore += 5;
  if (canonical) basicScore += 10;
  if (hasOpenGraph) basicScore += 8;
  if (hasJsonLd) basicScore += 10;
  if (hasRobotsTxt) basicScore += 8;
  basicScore = Math.min(100, Math.max(0, basicScore));

  const grade: 'A' | 'B' | 'C' | 'D' =
    basicScore >= 82 ? 'A' : basicScore >= 64 ? 'B' : basicScore >= 44 ? 'C' : 'D';

  return {
    basicScore,
    grade,
    title,
    titleLength: title.length,
    description,
    descriptionLength: description.length,
    canonical,
    h1Count,
    hasOpenGraph,
    hasJsonLd,
    hasRobotsTxt,
    hasLlmsTxt,
  };
}

function normalizeClientIpForRateLimit(rawIp: string): string {
  let cleaned = (rawIp || '').trim();
  if (!cleaned) return 'guest';

  // Strip IPv6 bracket notation [addr]:port or zone id (%eth0)
  if (cleaned.startsWith('[')) {
    const closeIdx = cleaned.indexOf(']');
    if (closeIdx > 1) {
      cleaned = cleaned.slice(1, closeIdx);
    }
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(cleaned)) {
    cleaned = cleaned.slice(0, cleaned.lastIndexOf(':'));
  }

  const zoneIdx = cleaned.indexOf('%');
  if (zoneIdx > 0) {
    cleaned = cleaned.slice(0, zoneIdx);
  }

  // IPv4-mapped IPv6 (e.g. ::ffff:203.0.113.5) -> extract IPv4 so different IPv4 users don't share one /64 bucket
  const v4Mapped = cleaned.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (v4Mapped) {
    return v4Mapped[1];
  }

  // Pure IPv4
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(cleaned)) {
    return cleaned;
  }

  // IPv6 -> aggregate to /64 prefix to prevent single-host rotation bypass
  if (cleaned.includes(':')) {
    const halves = cleaned.split('::');
    if (halves.length <= 2) {
      const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
      const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
      let expanded: string[] | null = null;
      if (halves.length === 1 && left.length === 8) {
        expanded = left;
      } else if (halves.length === 2 && left.length + right.length <= 8) {
        const missing = 8 - (left.length + right.length);
        expanded = [...left, ...Array(missing).fill('0'), ...right];
      }
      if (expanded && expanded.length === 8 && expanded.every((seg) => /^[0-9a-f]{1,4}$/i.test(seg))) {
        const prefix64 = expanded
          .slice(0, 4)
          .map((seg) => seg.padStart(4, '0').toLowerCase())
          .join(':');
        return `${prefix64}/64`;
      }
    }
  }

  return cleaned.replace(/[^a-z0-9.:/_-]/gi, '').slice(0, 50) || 'guest';
}

function isLocalLoopbackOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  const env = ctx.locals.env;
  const config = await ServerStore.getConfig(env);
  if (!config.geoConfig.enabled) {
    return errorJson('GEO / SEO 服务当前已暂停维护。', 503);
  }

  const rawClientIp =
    ctx.request.headers.get('cf-connecting-ip') ||
    (isPreviewAuthAllowed(env)
      ? ctx.request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
      : '') ||
    ctx.clientAddress ||
    'guest';
  const normalizedIp = normalizeClientIpForRateLimit(rawClientIp);
  const bucketKey = `geo_guest:${normalizedIp}`.slice(0, 64);

  const rate = await checkRateLimit(env, {
    bucketKey,
    limit: GUEST_MAX_REQUESTS,
    windowSeconds: GUEST_WINDOW_SECONDS,
    globalDailyBudget: 5000,
    globalBudgetBucketKey: 'global:geo_guest_daily',
  });
  if (!rate.allowed) {
    if (rate.status === 503 || rate.reason === 'global_budget_exceeded') {
      return json(
        {
          error: '今日访客免费基础检测配额已达平台全局预算上限，请明日再试或登录后使用积分检测。',
          code: 'GUEST_GLOBAL_BUDGET_EXCEEDED',
          retryAfterSec: rate.retryAfterSeconds,
        },
        503,
        { 'Retry-After': String(rate.retryAfterSeconds) }
      );
    }
    return json(
      {
        error: `访客免费基础检测已达当前窗口上限（${GUEST_MAX_REQUESTS} 次 / 10 分钟）。请登录领取免费积分，解锁不限频深度检测与完整 10 引擎报告。`,
        code: 'GUEST_RATE_LIMITED',
        retryAfterSec: rate.retryAfterSeconds,
      },
      429,
      { 'Retry-After': String(rate.retryAfterSeconds) }
    );
  }

  const body = await readJsonBody<{ targetUrl?: string; demoSelfCheck?: boolean }>(ctx.request);
  let rawTarget = (body.targetUrl || '').trim();
  const isSelfCheck = Boolean(body.demoSelfCheck);
  let allowOrigin: string | undefined;

  if (isSelfCheck) {
    // NEVER derive SSRF allowOrigin from client-controlled ctx.locals.origin (X-Forwarded-Host).
    const reqUrlOrigin = new URL(ctx.request.url).origin;
    if (isPreviewAuthAllowed(env) && isLocalLoopbackOrigin(reqUrlOrigin)) {
      rawTarget = reqUrlOrigin;
      allowOrigin = reqUrlOrigin;
    } else {
      rawTarget = ctx.locals.origin || reqUrlOrigin;
      allowOrigin = undefined;
    }
  }

  const validated = validateAndNormalizeTargetUrl(rawTarget, { allowOrigin });
  if (!validated.ok) {
    return errorJson(validated.error, 400);
  }

  const domain = isSelfCheck ? 'niux.com' : validated.hostname;
  const origin = new URL(validated.normalizedUrl).origin;

  // Tight zero-cost probe limits for guests: short timeout & capped 96KB HTML body
  const guestLimits = {
    timeoutMs: 4500,
    maxBodyBytes: 98304,
    maxRedirects: 2,
  };

  // Always perform genuine public network probes (no local DB short-circuit or synthetic JSON-LD injection)
  const [htmlRes, robotsRes, llmsRes] = await Promise.all([
    safeProbeFetch(validated.normalizedUrl, guestLimits, { allowOrigin }),
    safeProbeFetch(`${origin}/robots.txt`, guestLimits, { allowOrigin }),
    safeProbeFetch(`${origin}/llms.txt`, guestLimits, { allowOrigin }),
  ]);

  const signals = extractGuestSignals(
    htmlRes.ok ? htmlRes.body : '',
    robotsRes.ok ? robotsRes.body : '',
    llmsRes.ok ? llmsRes.body : ''
  );

  const checks = [
    {
      key: 'connectivity',
      labelZh: '站点可达性与响应',
      labelEn: 'Reachability & TTFB',
      passed: htmlRes.ok,
      detailZh: htmlRes.ok
        ? `HTTP ${htmlRes.status} · TTFB ${htmlRes.latencyMs}ms`
        : `源站暂不可达 (${htmlRes.error || `HTTP ${htmlRes.status || 'Timeout'}`})`,
      detailEn: htmlRes.ok
        ? `HTTP ${htmlRes.status} · TTFB ${htmlRes.latencyMs}ms`
        : `Unreachable (${htmlRes.error || `HTTP ${htmlRes.status || 'Timeout'}`})`,
    },
    {
      key: 'tdk',
      labelZh: '基础 TDK 与标题结构',
      labelEn: 'Basic TDK & Headings',
      passed: signals.titleLength >= 10 && signals.descriptionLength >= 30 && signals.h1Count >= 1,
      detailZh: signals.title
        ? `Title ${signals.titleLength} 字 · Meta ${signals.descriptionLength} 字 · H1 × ${signals.h1Count}`
        : '未检测到有效 Title 或 Meta Description',
      detailEn: signals.title
        ? `Title ${signals.titleLength} chars · Meta ${signals.descriptionLength} chars · H1 × ${signals.h1Count}`
        : 'Missing valid Title or Meta Description',
    },
    {
      key: 'schema',
      labelZh: '结构化实体标记 (JSON-LD)',
      labelEn: 'Structured Data (JSON-LD)',
      passed: signals.hasJsonLd,
      detailZh: signals.hasJsonLd ? '已检测到 JSON-LD 结构化数据' : '未检测到 JSON-LD，AI 实体抽取受限',
      detailEn: signals.hasJsonLd ? 'JSON-LD markup detected' : 'No JSON-LD detected for AI entities',
    },
    {
      key: 'robots',
      labelZh: '爬虫策略文件 (/robots.txt)',
      labelEn: 'Crawler Policy (/robots.txt)',
      passed: signals.hasRobotsTxt,
      detailZh: signals.hasRobotsTxt
        ? `已部署 (${robotsRes.latencyMs}ms)，完整 AI 爬虫细则需登录查看`
        : '未找到 /robots.txt 文件',
      detailEn: signals.hasRobotsTxt
        ? `Found (${robotsRes.latencyMs}ms); sign in for AI bot breakdown`
        : 'Missing /robots.txt',
    },
    {
      key: 'llms',
      labelZh: '大模型语料索引 (/llms.txt)',
      labelEn: 'AI Corpus Index (/llms.txt)',
      passed: signals.hasLlmsTxt,
      detailZh: signals.hasLlmsTxt
        ? '公网已检测到 /llms.txt，登录后查看语料规范与质量评分'
        : '缺失 /llms.txt（可选 AI 语料索引信号）',
      detailEn: signals.hasLlmsTxt
        ? 'Found live /llms.txt; sign in for corpus quality score'
        : 'Missing /llms.txt (optional AI corpus signal)',
    },
  ];

  return json({
    ok: true,
    guestMode: true,
    domain,
    targetUrl: validated.normalizedUrl,
    checkedAt: new Date().toISOString(),
    remainingGuestChecks: rate.remaining,
    reachable: htmlRes.ok,
    httpStatus: htmlRes.status,
    ttfbMs: htmlRes.latencyMs,
    basicScore: signals.basicScore,
    grade: signals.grade,
    signals: {
      title: signals.title,
      description: signals.description,
      canonical: signals.canonical,
      h1Count: signals.h1Count,
      hasOpenGraph: signals.hasOpenGraph,
      hasJsonLd: signals.hasJsonLd,
      hasRobotsTxt: signals.hasRobotsTxt,
      hasLlmsTxt: signals.hasLlmsTxt,
    },
    checks,
    lockedModules: [
      'radar_5d',
      'engine_matrix_10',
      'lift_simulator',
      'asset_generator',
      'edge_hosting',
      'push_channels',
    ],
  });
};
