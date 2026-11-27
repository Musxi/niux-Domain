import type { APIRoute } from 'astro';
import { assertCsrf, errorJson, json, readJsonBody, requireAdmin } from '../../lib/server/http';
import { ServerStore } from '../../lib/server/store';

export const GET: APIRoute = async (ctx) => {
  const { response } = requireAdmin(ctx);
  if (response) return response;

  const data = await ServerStore.getGlobalDnsRecords(ctx.locals.env);
  return json(data);
};

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;

  const body = await readJsonBody<{ action?: 'retry' | 'retry_failed'; recordId?: string }>(ctx.request);
  const operator = user.email || user.id;

  if (body.action === 'retry_failed') {
    const { records } = await ServerStore.getGlobalDnsRecords(ctx.locals.env);
    const targets = records.filter((r) => r.syncStatus === 'failed' || r.syncStatus === 'pending');
    let syncedCount = 0;
    let failedCount = 0;
    for (const t of targets) {
      const res = await ServerStore.retryGlobalDnsRecord(ctx.locals.env, t.id, operator);
      if (res?.syncStatus === 'synced') syncedCount += 1;
      else failedCount += 1;
    }
    return json({ ok: true, retried: targets.length, syncedCount, failedCount });
  }

  if (!body.recordId) return errorJson('Missing recordId', 400);
  const res = await ServerStore.retryGlobalDnsRecord(ctx.locals.env, body.recordId, operator);
  if (!res) return errorJson('DNS record not found', 404);
  return json({ ok: true, record: res });
};

export const PUT: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;

  try {
    const body = await readJsonBody<{ recordId: string; pause: boolean }>(ctx.request);
    if (!body.recordId) return errorJson('Missing recordId', 400);
    await ServerStore.toggleGlobalDnsPause(ctx.locals.env, body.recordId, Boolean(body.pause), user.email || user.id);
    return json({ ok: true });
  } catch (err: any) {
    return errorJson(err?.message || '更新 DNS 记录状态失败', 400);
  }
};

export const DELETE: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAdmin(ctx);
  if (response || !user) return response!;

  const domainId = ctx.url.searchParams.get('domainId');
  const recordId = ctx.url.searchParams.get('recordId');
  const reason = ctx.url.searchParams.get('reason') || '管理员全局合规强制清理';
  if (!domainId || !recordId) return errorJson('Missing domainId or recordId', 400);

  try {
    await ServerStore.deleteDomainRecord(ctx.locals.env, user, domainId, recordId, reason);
    return json({ ok: true });
  } catch (err: any) {
    return errorJson(err?.message || '强删 DNS 记录失败', 400);
  }
};
