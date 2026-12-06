import type { APIRoute } from 'astro';
import type { AbuseReportStatus } from '../../../../types';
import { assertCsrf, errorJson, json, readJsonBody, requireAdmin } from '../../../../lib/server/http';
import { evaluateDomainSafety } from '../../../../lib/server/safetyScanner';
import { ServerStore } from '../../../../lib/server/store';

function isValidCronBearer(request: Request, env: CloudflareEnv): boolean {
  const expected = env.CRON_SECRET?.trim();
  if (!expected) return false;
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return false;
  const provided = auth.slice(7).trim();
  if (provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

export const GET: APIRoute = async (ctx) => {
  if (!isValidCronBearer(ctx.request, ctx.locals.env)) {
    const { response } = requireAdmin(ctx);
    if (response) return response;
  }

  const [scans, reports] = await Promise.all([
    ServerStore.getSafetyScans(ctx.locals.env, 60),
    ServerStore.getAbuseReports(ctx.locals.env, 60),
  ]);

  return json({ ok: true, scans, reports });
};

export const POST: APIRoute = async (ctx) => {
  const isCron = isValidCronBearer(ctx.request, ctx.locals.env);
  let operator = 'cron:safety-scanner';

  if (!isCron) {
    const csrf = assertCsrf(ctx);
    if (csrf) return csrf;
    const { user, response } = requireAdmin(ctx);
    if (response || !user) return response!;
    operator = user.email || user.id;
  }

  const body = await readJsonBody<{
    action?: 'scan_batch' | 'scan_one' | 'whitelist' | 'suspend' | 'resolve_report';
    limit?: number;
    domainId?: string;
    domainName?: string;
    scanId?: string;
    registrationId?: string;
    reason?: string;
    reportId?: string;
    status?: AbuseReportStatus;
    resolutionNote?: string;
    suspendDomain?: boolean;
  }>(ctx.request);

  const action = body.action || 'scan_batch';

  try {
    if (action === 'scan_batch') {
      // Strictly cap per-request batch size at 2 domains to stay within Workers 10ms CPU budget
      const limit = Math.max(1, Math.min(2, Math.floor(Number(body.limit) || 2)));
      const [config, targets] = await Promise.all([
        ServerStore.getConfig(ctx.locals.env),
        ServerStore.getDomainsForSafetyScan(ctx.locals.env, limit),
      ]);

      const results = [];
      for (const target of targets) {
        const evalRes = await evaluateDomainSafety(
          ctx.locals.env,
          target.domainName,
          config,
          target.lastCleanContentHash
        );
        const saved = await ServerStore.recordSafetyScan(
          ctx.locals.env,
          {
            domainId: target.domainId,
            domainName: target.domainName,
            registrationId: target.registrationId,
            result: evalRes,
          },
          operator
        );
        results.push(saved);
      }

      return json({ ok: true, scannedCount: results.length, results, scanned: results });
    }

    if (action === 'scan_one') {
      const lookup = (body.domainId || body.domainName || '').trim();
      if (!lookup) {
        return errorJson('Missing domainId or domainName.', 400);
      }
      const [config, domains, regs, priorScans] = await Promise.all([
        ServerStore.getConfig(ctx.locals.env),
        ServerStore.getDomains(ctx.locals.env),
        ServerStore.getRegistrations(ctx.locals.env),
        ServerStore.getSafetyScans(ctx.locals.env, 100),
      ]);
      const dom = domains.find(
        (d) => d.id === lookup || d.fullAddress.toLowerCase() === lookup.toLowerCase()
      );
      const domainName = dom?.fullAddress || lookup.toLowerCase();
      const domainId = dom?.id || `dom_${domainName.replace(/[^a-z0-9]/g, '_')}`;
      const reg = regs.find(
        (r) => r.domainId === domainId || r.domainName.toLowerCase() === domainName.toLowerCase()
      );
      const lastClean = priorScans.find(
        (s) => s.domainId === domainId && s.verdict === 'clean' && s.contentHash
      );

      const evalRes = await evaluateDomainSafety(
        ctx.locals.env,
        domainName,
        config,
        lastClean?.contentHash
      );
      const saved = await ServerStore.recordSafetyScan(
        ctx.locals.env,
        {
          domainId,
          domainName,
          registrationId: reg?.id,
          result: evalRes,
        },
        operator
      );
      return json({ ok: true, scan: saved });
    }

    if (action === 'whitelist') {
      const scanId = body.scanId?.trim();
      if (!scanId) return errorJson('Missing scanId.', 400);
      const updated = await ServerStore.whitelistSafetyScan(ctx.locals.env, scanId, operator);
      if (!updated) return errorJson('Safety scan record not found.', 404);
      return json({ ok: true, scan: updated });
    }

    if (action === 'suspend') {
      const regs = await ServerStore.getRegistrations(ctx.locals.env);
      const target = body.registrationId
        ? regs.find((r) => r.id === body.registrationId)
        : body.domainId
        ? regs.find((r) => r.domainId === body.domainId!.trim())
        : body.domainName
        ? regs.find((r) => r.domainName.toLowerCase() === body.domainName!.trim().toLowerCase())
        : undefined;
      if (!target) return errorJson('Target registration not found.', 404);

      const res = await ServerStore.mutateRegistration(
        ctx.locals.env,
        target.id,
        'suspend',
        operator,
        body.reason?.trim() || '安全巡检人工确认违规挂起'
      );
      return json({ ok: true, ...res });
    }

    if (action === 'resolve_report') {
      const reportId = body.reportId?.trim();
      if (!reportId) return errorJson('Missing reportId.', 400);
      const status: AbuseReportStatus =
        body.status === 'investigating' ||
        body.status === 'resolved_suspended' ||
        body.status === 'dismissed' ||
        body.status === 'open'
          ? body.status
          : 'resolved_suspended';
      const updated = await ServerStore.resolveAbuseReport(
        ctx.locals.env,
        reportId,
        status,
        body.resolutionNote || '',
        operator,
        Boolean(body.suspendDomain)
      );
      if (!updated) return errorJson('Abuse report not found.', 404);
      return json({ ok: true, report: updated });
    }

    return errorJson('Unsupported safety scan action.', 400);
  } catch (err: any) {
    return errorJson(err?.message || 'Safety scan action failed.', 400);
  }
};
