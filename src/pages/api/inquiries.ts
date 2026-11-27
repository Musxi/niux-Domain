import type { APIRoute } from 'astro';
import type { InquiryStatus } from '../../types';
import { assertCsrf, errorJson, json, readJsonBody, requireAdmin, requireAuth } from '../../lib/server/http';
import { ServerValidators } from '../../lib/server/security';
import { ServerStore } from '../../lib/server/store';

export const GET: APIRoute = async (ctx) => {
  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const inquiries =
    user.role === 'admin'
      ? await ServerStore.getInquiries(ctx.locals.env)
      : await ServerStore.getInquiries(ctx.locals.env, { userId: user.id, email: user.email });
  return json({ inquiries });
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;

  const body = await readJsonBody<{
    domainName: string;
    buyerName: string;
    buyerEmail: string;
    offerAmount: number;
    message?: string;
  }>(ctx.request);

  const domainName = String(body.domainName || '').trim().toLowerCase();
  const buyerName = String(body.buyerName || '').trim().slice(0, 80);
  const buyerEmail = String(body.buyerEmail || '').trim().toLowerCase().slice(0, 120);
  const offerAmount = Number(body.offerAmount);
  const message = String(body.message || '').trim().slice(0, 600);

  if (
    !ServerValidators.isValidHostname(domainName) ||
    !buyerName ||
    !EMAIL_RE.test(buyerEmail) ||
    !Number.isFinite(offerAmount) ||
    offerAmount < 1 ||
    offerAmount > 10_000_000
  ) {
    return errorJson('请填写有效的域名、联系邮箱与报价金额（1 - 10,000,000 USD）。', 400);
  }

  const inquiry = await ServerStore.createInquiry(ctx.locals.env, {
    domainName,
    buyerId: ctx.locals.user?.id,
    buyerName,
    buyerEmail,
    offerAmount: Math.round(offerAmount * 100) / 100,
    message,
  });
  return json({ ok: true, inquiry }, 201);
};

export const PUT: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;

  try {
    const body = await readJsonBody<{ id: string; status: InquiryStatus; adminNote?: string }>(ctx.request);
    if (!body.id || !['approved', 'rejected', 'pending'].includes(body.status)) {
      return errorJson('Invalid inquiry review payload', 400);
    }
    const updated = await ServerStore.reviewInquiry(
      ctx.locals.env,
      body.id,
      body.status,
      body.adminNote || '',
      user.email || user.id
    );
    return json({ ok: true, inquiry: updated });
  } catch (err: any) {
    return errorJson(err?.message || '审核报价失败', 400);
  }
};
