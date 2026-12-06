import type { APIRoute } from 'astro';
import type { AbuseReasonCategory } from '../../../types';
import { checkRateLimit } from '../../../lib/server/apiKeys';
import { verifyCaptchaToken } from '../../../lib/server/cloudflare';
import { assertCsrf, errorJson, json, readJsonBody } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  const clientIp =
    ctx.request.headers.get('CF-Connecting-IP')?.trim() ||
    ctx.request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'anonymous';

  const rl = await checkRateLimit(ctx.locals.env, {
    bucketKey: `abuse:report:${clientIp}`,
    limit: 5,
    windowSeconds: 600,
  });
  if (!rl.allowed) {
    return json(
      { error: '提交过于频繁，请稍后再试或发送邮件至 abuse@niux.com。' },
      429,
      { 'Retry-After': String(rl.retryAfterSeconds) }
    );
  }

  try {
    const body = await readJsonBody<{
      domainName?: string;
      reasonCategory?: AbuseReasonCategory;
      evidenceUrl?: string;
      description?: string;
      reporterEmail?: string;
      captchaToken?: string;
    }>(ctx.request);

    const config = await ServerStore.getConfig(ctx.locals.env);
    if (config.security.captcha.enabled) {
      const captchaRes = await verifyCaptchaToken(
        ctx.locals.env,
        config.security.captcha.provider,
        body.captchaToken,
        clientIp === 'anonymous' ? null : clientIp
      );
      if (!captchaRes.valid) {
        return errorJson(captchaRes.error || '人机验证未通过，请重试。', 400);
      }
    }

    const report = await ServerStore.submitAbuseReport(ctx.locals.env, {
      domainName: body.domainName || '',
      reasonCategory: (body.reasonCategory || 'other') as AbuseReasonCategory,
      evidenceUrl: body.evidenceUrl,
      description: body.description || '',
      reporterEmail: body.reporterEmail,
    });

    return json({ ok: true, reportId: report.id }, 201);
  } catch (err: any) {
    return errorJson(err?.message || '提交违规举报失败', 400);
  }
};
