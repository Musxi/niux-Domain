import type { APIRoute } from 'astro';
import type { DomainListing, DomainRegistrationData, RecordType, SystemConfig, User } from '../../../../types';
import { DEFAULT_SECURITY_CONFIG } from '../../../../lib/defaults';
import { checkRateLimit, isValidApiKeyFormat } from '../../../../lib/server/apiKeys';
import { errorJson, json, readJsonBody } from '../../../../lib/server/http';
import { ServerStore } from '../../../../lib/server/store';

const ALLOWED_V1_RECORD_TYPES: RecordType[] = ['REDIRECT', 'A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'];

function hasSessionCookie(request: Request): boolean {
  const cookieHeader = request.headers.get('Cookie') || '';
  return /(?:^|;\s*)niux_session=/i.test(cookieHeader);
}

function extractBearerApiKey(request: Request): string | null {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  return token || null;
}

async function authenticateV1Request(
  request: Request,
  env: CloudflareEnv
): Promise<
  | { ok: true; user: User; config: SystemConfig }
  | { ok: false; response: Response }
> {
  if (hasSessionCookie(request)) {
    return {
      ok: false,
      response: errorJson(
        'Browser niux_session cookies are forbidden on /api/v1/* endpoints. Use Authorization: Bearer <api_key> only.',
        403
      ),
    };
  }

  const token = extractBearerApiKey(request);
  if (!token || !isValidApiKeyFormat(token)) {
    return {
      ok: false,
      response: errorJson('Missing or invalid Bearer API key (expected niux_dns_...).', 401),
    };
  }

  const resolved = await ServerStore.resolveApiKeyUser(env, token);
  if (!resolved) {
    return {
      ok: false,
      response: errorJson('Invalid, expired, or revoked API key.', 401),
    };
  }

  const config = await ServerStore.getConfig(env);
  const plan = config.plans[resolved.user.plan || 'free'];
  if (resolved.user.role !== 'admin' && !plan?.apiEnabled) {
    return {
      ok: false,
      response: errorJson('Developer DNS API is not enabled for your current plan.', 403),
    };
  }

  return { ok: true, user: resolved.user, config };
}

async function resolveOwnedActiveDomain(
  env: CloudflareEnv,
  user: User,
  rawDomain: string
): Promise<
  | { ok: true; domain: DomainListing; registration?: DomainRegistrationData }
  | { ok: false; response: Response }
> {
  const cleanDomain = (rawDomain || '').trim().toLowerCase().replace(/\.+$/, '');
  if (!cleanDomain || !cleanDomain.includes('.')) {
    return { ok: false, response: errorJson('Missing or invalid domain parameter.', 400) };
  }

  const dom = await ServerStore.getDomainByIdOrAddress(env, cleanDomain);
  if (!dom) {
    return { ok: false, response: errorJson('Domain not found.', 404) };
  }
  if (dom.ownerId !== user.id) {
    return { ok: false, response: errorJson('Forbidden. API keys can only manage domains you own.', 403) };
  }

  const regs = await ServerStore.getRegistrations(env, user.id);
  const reg = regs.find(
    (r) => r.domainId === dom.id || r.domainName.toLowerCase() === dom.fullAddress.toLowerCase()
  );
  if (reg && reg.status !== 'active') {
    return {
      ok: false,
      response: errorJson(`Domain registration is currently "${reg.status}". Only active domains may be modified via API.`, 403),
    };
  }

  return { ok: true, domain: dom, registration: reg };
}

async function enforceWriteRateLimits(
  env: CloudflareEnv,
  user: User,
  config: SystemConfig
): Promise<Response | null> {
  const plan = config.plans[user.plan || 'free'];
  const dailyLimit =
    typeof plan?.apiDailyWriteLimit === 'number' ? plan.apiDailyWriteLimit : 30;
  const globalBudget =
    config.security.globalApiDailyWriteBudget ??
    DEFAULT_SECURITY_CONFIG.globalApiDailyWriteBudget ??
    30000;

  const rl = await checkRateLimit(env, {
    bucketKey: `v1:dns:write:min:${user.id}`,
    limit: 10,
    windowSeconds: 60,
    dailyBucketKey: `v1:dns:write:day:${user.id}`,
    dailyLimit,
    globalDailyBudget: globalBudget,
    globalBudgetBucketKey: 'global:api_daily_writes',
  });

  if (!rl.allowed) {
    return json(
      {
        error: rl.error || 'Rate limit exceeded.',
        reason: rl.reason,
        retryAfterSeconds: rl.retryAfterSeconds,
      },
      rl.status,
      {
        'Retry-After': String(rl.retryAfterSeconds),
        'X-RateLimit-Limit': String(rl.limit),
        'X-RateLimit-Remaining': String(rl.remaining),
      }
    );
  }
  return null;
}

export const GET: APIRoute = async (ctx) => {
  const auth = await authenticateV1Request(ctx.request, ctx.locals.env);
  if (!auth.ok) return auth.response;

  const readRl = await checkRateLimit(ctx.locals.env, {
    bucketKey: `v1:dns:read:min:${auth.user.id}`,
    limit: 30,
    windowSeconds: 60,
    skipD1: true,
  });
  if (!readRl.allowed) {
    return json(
      { error: readRl.error || 'Read rate limit exceeded.' },
      429,
      { 'Retry-After': String(readRl.retryAfterSeconds) }
    );
  }

  const domainParam = ctx.url.searchParams.get('domain') || '';
  const ownership = await resolveOwnedActiveDomain(ctx.locals.env, auth.user, domainParam);
  if (!ownership.ok) return ownership.response;

  const records = await ServerStore.getDomainRecords(ctx.locals.env, ownership.domain.id);
  return json({
    ok: true,
    domain: ownership.domain.fullAddress,
    records,
  });
};

export const POST: APIRoute = async (ctx) => {
  const auth = await authenticateV1Request(ctx.request, ctx.locals.env);
  if (!auth.ok) return auth.response;

  const limited = await enforceWriteRateLimits(ctx.locals.env, auth.user, auth.config);
  if (limited) return limited;

  const body = await readJsonBody<{
    domain?: string;
    type?: string;
    host?: string;
    value?: string;
    ttl?: number;
    proxied?: boolean;
    priority?: number;
    upsert?: boolean;
  }>(ctx.request);

  const ownership = await resolveOwnedActiveDomain(ctx.locals.env, auth.user, body.domain || '');
  if (!ownership.ok) return ownership.response;

  const recordType = String(body.type || '').trim().toUpperCase() as RecordType;
  if (!ALLOWED_V1_RECORD_TYPES.includes(recordType)) {
    return errorJson('Invalid or unsupported DNS record type.', 400);
  }
  const value = String(body.value || '').trim();
  if (!value) {
    return errorJson('Record value is required.', 400);
  }

  const host = (body.host || '@').trim().toLowerCase() || '@';
  const upsert = Boolean(body.upsert);

  let existingId: string | undefined;
  if (upsert) {
    const existingRecords = await ServerStore.getDomainRecords(ctx.locals.env, ownership.domain.id);
    const matched = existingRecords.find(
      (r) => (r.host || '@').toLowerCase() === host && r.recordType === recordType
    );
    existingId = matched?.id;
  }

  try {
    const saved = await ServerStore.saveDomainRecord(ctx.locals.env, auth.user, {
      id: existingId,
      domainId: ownership.domain.id,
      host,
      recordType,
      value,
      ttl: body.ttl,
      proxied: body.proxied,
      priority: body.priority,
      allowDuplicateTxt:
        !upsert &&
        (recordType === 'TXT' ||
          recordType === 'A' ||
          recordType === 'AAAA' ||
          recordType === 'MX' ||
          recordType === 'NS'),
    });
    return json({ ok: true, record: saved }, existingId ? 200 : 201);
  } catch (err: any) {
    return errorJson(err?.message || 'Failed to save DNS record.', 400);
  }
};

export const DELETE: APIRoute = async (ctx) => {
  const auth = await authenticateV1Request(ctx.request, ctx.locals.env);
  if (!auth.ok) return auth.response;

  const limited = await enforceWriteRateLimits(ctx.locals.env, auth.user, auth.config);
  if (limited) return limited;

  const domainParam = ctx.url.searchParams.get('domain') || '';
  const ownership = await resolveOwnedActiveDomain(ctx.locals.env, auth.user, domainParam);
  if (!ownership.ok) return ownership.response;

  const recordId = ctx.url.searchParams.get('id')?.trim();
  const typeParam = ctx.url.searchParams.get('type')?.trim().toUpperCase();
  const hostParam = ctx.url.searchParams.get('host')?.trim().toLowerCase();
  const valueParam = ctx.url.searchParams.get('value')?.trim();

  const existingRecords = await ServerStore.getDomainRecords(ctx.locals.env, ownership.domain.id);

  let targets = [];
  if (recordId) {
    targets = existingRecords.filter((r) => r.id === recordId);
  } else if (typeParam && hostParam) {
    targets = existingRecords.filter((r) => {
      if (r.recordType !== typeParam) return false;
      if ((r.host || '@').toLowerCase() !== hostParam) return false;
      if (valueParam && r.value.trim() !== valueParam) return false;
      return true;
    });
  } else {
    return errorJson('Specify either `id` or both `type` and `host` query parameters.', 400);
  }

  if (targets.length === 0) {
    return errorJson('No matching DNS record found.', 404);
  }

  try {
    for (const rec of targets) {
      await ServerStore.deleteDomainRecord(
        ctx.locals.env,
        auth.user,
        ownership.domain.id,
        rec.id
      );
    }
    return json({ ok: true, deletedCount: targets.length });
  } catch (err: any) {
    return errorJson(err?.message || 'Failed to delete DNS record.', 400);
  }
};
