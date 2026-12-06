import type { APIRoute } from 'astro';
import type { RecordType } from '../../../types';
import { verifyCaptchaToken } from '../../../lib/server/cloudflare';
import { assertCsrf, errorJson, json, readJsonBody, requireAuth } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  try {
    const body = await readJsonBody<{
      domainName: string;
      preferredSuffix?: string;
      registrantName: string;
      registrantEmail: string;
      initialRecordType: RecordType;
      initialRecordValue: string;
      paymentMethod?: string;
      paymentAmount?: number;
      isPaid?: boolean;
      captchaToken?: string;
    }>(ctx.request);

    if (!body.domainName || !body.registrantName || !body.registrantEmail || !body.initialRecordValue) {
      return errorJson('请完整填写域名、注册人信息与初始 DNS 解析配置。', 400);
    }

    const config = await ServerStore.getConfig(ctx.locals.env);
    if (config.security.captcha.enabled && user.role !== 'admin') {
      const ip = ctx.request.headers.get('CF-Connecting-IP');
      const captchaRes = await verifyCaptchaToken(
        ctx.locals.env,
        config.security.captcha.provider,
        body.captchaToken,
        ip
      );
      if (!captchaRes.valid) {
        return errorJson(captchaRes.error || '人机验证未通过，请重试。', 400);
      }
    }

    const isAdmin = user.role === 'admin';
    const result = await ServerStore.registerDomain(ctx.locals.env, user, {
      domainName: body.domainName,
      preferredSuffix: body.preferredSuffix,
      registrantName: body.registrantName,
      registrantEmail: body.registrantEmail,
      initialRecordType: body.initialRecordType || 'REDIRECT',
      initialRecordValue: body.initialRecordValue,
      paymentMethod: isAdmin ? body.paymentMethod : undefined,
      paymentAmount: isAdmin ? body.paymentAmount : undefined,
      isPaid: isAdmin ? body.isPaid : undefined,
    });

    return json({ ok: true, ...result }, 201);
  } catch (err: any) {
    return errorJson(err?.message || '域名注册失败', 400);
  }
};
