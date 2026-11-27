import type { APIRoute } from 'astro';
import { validateAndNormalizeTargetUrl } from '../../../lib/geo/engine';
import { safeProbeFetch } from '../../../lib/geo/probe';
import { assertCsrf, errorJson, json, readJsonBody } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

// Strictly zero-cost sliding-window per-IP rate limiter for unauthenticated guest checks
const GUEST_WINDOW_MS = 10 * 60 * 1000;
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
  if (hasLlmsTxt) basicScore += 10;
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

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  const clientIp =
    ctx.request.headers.get('cf-connecting-ip') ||
    ctx.request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    ctx.clientAddress ||
    'guest';

  const rate = checkGuestRateLimit(clientIp);
  if (!rate.allowed) {
    return json(
      {
        error: `访客免费基础检测已达当前窗口上限（${GUEST_MAX_REQUESTS} 次 / 10 分钟）。请登录领取免费积分，解锁不限频深度检测与完整 10 引擎报告。`,
        code: 'GUEST_RATE_LIMITED',
        retryAfterSec: rate.retryAfterSec,
      },
      429
    );
  }

  const body = await readJsonBody<{ targetUrl?: string; demoSelfCheck?: boolean }>(ctx.request);
  let rawTarget = (body.targetUrl || '').trim();
  const isSelfCheck = Boolean(body.demoSelfCheck);
  let allowOrigin: string | undefined;

  if (isSelfCheck) {
    rawTarget = ctx.locals.origin || new URL(ctx.request.url).origin;
    allowOrigin = new URL(rawTarget).origin;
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

  // Check if this domain already has active platform edge-hosted assets (free local lookup)
  const hosted = await ServerStore.getHostedGeoAssetByDomain(ctx.locals.env, domain);
  const activeHosted = hosted && hosted.isActive ? hosted : null;

  const [htmlRes, robotsRes, llmsRes] = await Promise.all([
    safeProbeFetch(validated.normalizedUrl, guestLimits, { allowOrigin }),
    activeHosted
      ? Promise.resolve({
          ok: true,
          status: 200,
          body: activeHosted.robotsTxt,
          latencyMs: 6,
          finalUrl: `${origin}/robots.txt`,
        })
      : safeProbeFetch(`${origin}/robots.txt`, guestLimits, { allowOrigin }),
    activeHosted
      ? Promise.resolve({
          ok: true,
          status: 200,
          body: activeHosted.llmsTxt,
          latencyMs: 6,
          finalUrl: `${origin}/llms.txt`,
        })
      : safeProbeFetch(`${origin}/llms.txt`, guestLimits, { allowOrigin }),
  ]);

  const effectiveHtml =
    htmlRes.ok && activeHosted?.schemaJsonLd && !/application\/ld\+json/i.test(htmlRes.body)
      ? `${htmlRes.body}\n<script type="application/ld+json">${activeHosted.schemaJsonLd}</script>`
      : htmlRes.body;

  const signals = extractGuestSignals(
    htmlRes.ok ? effectiveHtml : '',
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
        ? activeHosted
          ? `已启用平台边缘托管 v${activeHosted.version}`
          : '已检测到 /llms.txt，登录后查看语料质量评分'
        : '缺失 /llms.txt（AI 搜索引用核心信号）',
      detailEn: signals.hasLlmsTxt
        ? activeHosted
          ? `Edge-hosted v${activeHosted.version}`
          : 'Found /llms.txt; sign in for quality score'
        : 'Missing /llms.txt (key AI citation signal)',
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
