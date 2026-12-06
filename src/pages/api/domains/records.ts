import type { APIRoute } from 'astro';
import type { RecordType } from '../../../types';
import { assertCsrf, errorJson, json, readJsonBody, requireAuth } from '../../../lib/server/http';
import { ServerStore } from '../../../lib/server/store';

export const GET: APIRoute = async (ctx) => {
  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const domainId = ctx.url.searchParams.get('domainId');
  if (!domainId) return errorJson('Missing domainId', 400);

  const dom = await ServerStore.getDomainByIdOrAddress(ctx.locals.env, domainId);
  if (!dom) return errorJson('Domain not found', 404);
  if (user.role !== 'admin' && dom.ownerId !== user.id) {
    return errorJson('Forbidden', 403);
  }

  const records = await ServerStore.getDomainRecords(ctx.locals.env, dom.id);
  return json({ records });
};

export const POST: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  try {
    const body = await readJsonBody<{
      id?: string;
      domainId: string;
      host?: string;
      recordType: RecordType;
      value: string;
      ttl?: number;
      proxied?: boolean;
      priority?: number;
      allowDuplicateTxt?: boolean;
    }>(ctx.request);

    if (!body.domainId || !body.recordType || !body.value) {
      return errorJson('请填写完整的 DNS 记录类型与解析值。', 400);
    }

    const saved = await ServerStore.saveDomainRecord(ctx.locals.env, user, body);
    return json({ ok: true, record: saved });
  } catch (err: any) {
    return errorJson(err?.message || '保存 DNS 记录失败', 400);
  }
};

export const DELETE: APIRoute = async (ctx) => {
  const csrf = assertCsrf(ctx);
  if (csrf) return csrf;
  const { user, response } = requireAuth(ctx);
  if (response || !user) return response!;

  const domainId = ctx.url.searchParams.get('domainId');
  const recordId = ctx.url.searchParams.get('recordId');
  if (!domainId || !recordId) return errorJson('Missing domainId or recordId', 400);

  try {
    await ServerStore.deleteDomainRecord(ctx.locals.env, user, domainId, recordId);
    return json({ ok: true });
  } catch (err: any) {
    return errorJson(err?.message || '删除 DNS 记录失败', 400);
  }
};
