import type { APIRoute } from 'astro';
import {
  dispatchPendingFeedAcks,
  inboxErrorResponse,
  readInboxBody,
  syncFeedChanges,
} from '../../../../lib/server/bandIntelligence';
import { assertCsrf, isValidCronBearer, json, requireAdmin } from '../../../../lib/server/http';

export const POST: APIRoute = async (ctx) => {
  const isCron = isValidCronBearer(ctx.request, ctx.locals.env);
  if (!isCron) {
    const { response } = requireAdmin(ctx);
    if (response) return response;
    const csrf = assertCsrf(ctx);
    if (csrf) return csrf;
  }

  try {
    const raw = await readInboxBody(ctx.request, 2048);
    let maxPages: number | undefined = isCron ? 1 : undefined;
    if (raw.trim()) {
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        return json({ ok: false, code: 'INVALID_JSON', error: 'Invalid JSON' }, 400);
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return json({ ok: false, code: 'INVALID_BODY', error: 'Expected a JSON object' }, 400);
      }
      const requested = (body as { maxPages?: unknown }).maxPages;
      if (requested !== undefined) {
        if (!Number.isSafeInteger(requested) || Number(requested) < 1 || Number(requested) > 10) {
          return json({ ok: false, code: 'INVALID_PAGE_LIMIT', error: 'maxPages must be an integer from 1 to 10' }, 400);
        }
        maxPages = Number(requested);
      }
    }
    const result = maxPages === undefined
      ? await syncFeedChanges(ctx.locals.env)
      : await syncFeedChanges(ctx.locals.env, maxPages);
    const acks = await dispatchPendingFeedAcks(ctx.locals.env);
    return json({ ok: true, ...result, acks });
  } catch (error) {
    return inboxErrorResponse(error);
  }
};
