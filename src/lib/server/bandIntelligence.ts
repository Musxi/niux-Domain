import { getBandFeedSettings, readFeedReferenceSite, type StoredBandFeedSettings } from './bandConfig';
import { geoReferencePreview } from './geoFeedReferences';
import { readBoundedText } from './boundedText';
import { bandFeedApiFetch, BandFeedError } from './bandFeed';
import { json } from './http';

const PAGE_SIZE = 10;
const DEFAULT_SYNC_PAGES = 4;
const MAX_SYNC_PAGES = 10;
const ID_LIMIT = 256;
const MAX_CURSOR = 2048;
interface SyncFlight {
  promise: Promise<FeedSyncResult>;
  rerun: boolean;
}

const syncFlights = new Map<string, SyncFlight>();

class InboxError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryable = status >= 500
  ) {
    super(message);
  }
}

export function inboxErrorResponse(error: unknown): Response {
  if (error instanceof InboxError) {
    return json({ ok: false, error: error.message, code: error.code, retryable: error.retryable }, error.status);
  }
  const message = error instanceof Error ? `${error.message} ${error.cause ?? ''}` : String(error);
  if (/no such (table|column)|has no column named/i.test(message)) {
    return json({
      ok: false, code: 'FEED_MIGRATION_REQUIRED', retryable: true,
      error: 'Feed 收件箱迁移未就绪，请检查数据库结构并按需完成 006 至 008 迁移后重试。',
    }, 503);
  }
  // D1 exceptions can include bound data. Keep the response free of SQL and payloads.
  console.error('Feed inbox operation failed', error instanceof Error ? error.name : 'unknown error');
  return json({ ok: false, code: 'FEED_STORAGE_ERROR', retryable: true, error: 'Feed 收件箱操作失败，请重试。' }, 503);
}

function database(env: CloudflareEnv): D1Database {
  if (!env.DB) throw new InboxError(503, 'FEED_DB_UNAVAILABLE', '数据存储尚未配置，请完成持久化存储绑定后重试。');
  return env.DB;
}

function checked<T>(result: D1Result<T>): D1Result<T> {
  if (!result.success) throw new Error(result.error || 'D1 operation failed');
  return result;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= ID_LIMIT &&
    value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
}

export async function readInboxBody(request: Request, maxBytes: number): Promise<string> {
  if (Number(request.headers.get('content-length')) > maxBytes) {
    throw new InboxError(413, 'PAYLOAD_TOO_LARGE', 'Payload too large');
  }
  const { text, truncated } = await readBoundedText(new Response(request.body), {
    maxBytes, signal: request.signal,
  });
  if (truncated) throw new InboxError(413, 'PAYLOAD_TOO_LARGE', 'Payload too large');
  return text;
}

function parseBody(text: string): Record<string, unknown> {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new InboxError(400, 'INVALID_JSON', 'Invalid JSON');
  }
  if (!isObject(body)) throw new InboxError(400, 'INVALID_BODY', 'Expected a JSON object');
  return body;
}

export async function persistFeedNotice(env: CloudflareEnv, webhookId: string, raw: string) {
  const body = parseBody(raw);
  const data = body.data ?? body;
  if (!validId(webhookId) || !isObject(data) || !validId(data.deliveryId) ||
      (body.id !== undefined && body.id !== webhookId)) {
    throw new InboxError(400, 'INVALID_FEED_NOTICE', 'Invalid Feed notification');
  }
  const db = database(env);
  const result = checked(await db.prepare(`
    INSERT INTO band_feed_webhook_events (webhook_id, delivery_id, raw_payload)
    VALUES (?, ?, ?)
    ON CONFLICT(webhook_id) DO UPDATE SET raw_payload = excluded.raw_payload
    WHERE band_feed_webhook_events.delivery_id = excluded.delivery_id
      AND band_feed_webhook_events.raw_payload <> excluded.raw_payload
  `).bind(webhookId, data.deliveryId, raw).run());
  const existing = await db.prepare(`
    SELECT delivery_id AS deliveryId FROM band_feed_webhook_events WHERE webhook_id = ?
  `).bind(webhookId).first<{ deliveryId: string }>();
  if (!existing || existing.deliveryId !== data.deliveryId) {
    throw new InboxError(409, 'FEED_WEBHOOK_ID_REUSED', 'Webhook ID 已关联其他投递，请检查 Feed 通知。', false);
  }
  const changed = Number(result.meta.changes ?? 0) === 1;
  const sync = await db.prepare(`
    SELECT status, last_error AS lastError FROM band_feed_sync_state WHERE site_id = ?
  `).bind((await getBandFeedSettings(env)).siteId)
    .first<{ status: string; lastError: string | null }>();
  const recoverableError = sync?.status === 'failed' &&
    /^(FEED_TIMEOUT|FEED_UNAVAILABLE|FEED_HTTP_ERROR|FEED_INVALID_PAGE|FEED_PAGE_TOO_LARGE|FEED_STORAGE_ERROR|FEED_MIGRATION_REQUIRED|FEED_SYNC_CONFLICT):/
      .test(sync.lastError ?? '');
  return {
    accepted: true,
    deliveryId: data.deliveryId,
    deduplicated: !changed,
    shouldSync: changed || recoverableError,
  };
}

function invalidPage(): never {
  throw new InboxError(502, 'FEED_INVALID_PAGE', 'Feed 变更页不完整或格式不符，游标未推进，请重试。');
}

function parseChanges(text: string, tenantId: string | null, currentCursor: string | null) {
  let page: unknown;
  try {
    page = JSON.parse(text);
  } catch {
    invalidPage();
  }
  if (!isObject(page) || page.ok !== true || !validId(page.tenantId) ||
      (tenantId !== null && page.tenantId !== tenantId) ||
      !Array.isArray(page.items) || page.items.length > PAGE_SIZE ||
      typeof page.hasMore !== 'boolean' ||
      !(page.nextCursor === null || (typeof page.nextCursor === 'string' &&
        page.nextCursor.trim() && page.nextCursor.length <= MAX_CURSOR &&
        /^dc1\.[0-9a-f]{32}$/.test(page.nextCursor)))) invalidPage();
  if (page.hasMore && page.items.length === 0) invalidPage();

  const changes = page.items.map((item: unknown) => {
    if (!isObject(item) || typeof item.changeId !== 'string' || !/^[0-9a-f]{32}$/.test(item.changeId) ||
        !validId(item.deliveryId) || typeof item.revision !== 'number' ||
        !Number.isSafeInteger(item.revision) || item.revision < 1 ||
        (item.op !== 'upsert' && item.op !== 'lifecycle' && item.op !== 'withdraw') ||
        (item.lifecycle !== 'active' && item.lifecycle !== 'archived' && item.lifecycle !== 'withdrawn') ||
        typeof item.changedAt !== 'string' || !Number.isFinite(Date.parse(item.changedAt)) ||
        typeof item.superseded !== 'boolean' ||
        !(item.delivery === null || isObject(item.delivery))) invalidPage();
    const d = item.delivery;
    if ((item.op === 'withdraw') !== (item.lifecycle === 'withdrawn') ||
        (item.superseded && d !== null) || (item.op === 'withdraw' && d !== null) ||
        (!item.superseded && item.op !== 'withdraw' && d === null)) invalidPage();
    const changeId = item.changeId;
    if (`dc1.${changeId}` === currentCursor) invalidPage();
    if (d === null) {
      return [changeId, item.deliveryId, item.op, item.revision, item.lifecycle,
        Number(item.superseded), null, '[]'];
    }
    if (!validId(d.id) || !validId(d.tenantId) || !validId(d.kind) ||
        typeof d.revision !== 'number' || !Number.isSafeInteger(d.revision) || d.revision < 1 ||
        (d.lifecycle !== 'active' && d.lifecycle !== 'archived' && d.lifecycle !== 'withdrawn') ||
        !isObject(d.content) || typeof d.content.title !== 'string' || !d.content.title.trim() ||
        d.content.title.length > 1024 || typeof d.content.summary !== 'string' || d.content.summary.length > 16384 ||
        typeof d.content.body !== 'string' || !isObject(d.clocks) || !validId(d.clocks.publishedAt) ||
        !Number.isFinite(Date.parse(d.clocks.publishedAt)) || !Array.isArray(d.citations) ||
        !isObject(d.conflict) || !validId(d.conflict.status) || !isObject(d.extensions)) invalidPage();
    if (d.id !== item.deliveryId || d.revision !== item.revision || d.lifecycle !== item.lifecycle) invalidPage();
    if (d.tenantId !== page.tenantId || (tenantId !== null && d.tenantId !== tenantId)) {
      throw new InboxError(502, 'FEED_TENANT_MISMATCH', 'Feed 租户与当前站点不匹配，请核对配置后重试。');
    }
    tenantId = d.tenantId;
    const sources = new Set<string>();
    for (const citation of d.citations) {
      if (!isObject(citation) || typeof citation.label !== 'string' || typeof citation.url !== 'string') invalidPage();
      const name = citation.label.trim();
      if (name && sources.size < 50) sources.add(name.slice(0, 256));
    }
    const raw = JSON.stringify(d);
    if (new TextEncoder().encode(raw).length > 512 * 1024) invalidPage();
    return [changeId, item.deliveryId, item.op, item.revision, item.lifecycle,
      Number(item.superseded), raw, JSON.stringify([...sources])];
  });
  if (new Set(changes.map((change) => change[0])).size !== changes.length) invalidPage();
  const lastChangeId = changes.at(-1)?.[0];
  const expectedCursor = lastChangeId ? `dc1.${lastChangeId}` : currentCursor;
  if ((page.nextCursor ?? null) !== (expectedCursor ?? null)) invalidPage();
  return {
    changes,
    tenantId: page.tenantId,
    nextCursor: page.nextCursor as string | null,
    hasMore: page.hasMore,
  };
}

// bandFeedFetch is private to the AI client. Use the same site and tenant
// credentials here, independently of the AI feature switch.
async function fetchChanges(env: CloudflareEnv, cfg: StoredBandFeedSettings, cursor: string | null) {
  if (!cfg.token || (!env.BAND_FEED && !cfg.baseUrl)) {
    throw new InboxError(503, 'FEED_UNCONFIGURED', '请配置 Band Feed 连接和具备 deliveries:read 权限的 Token 后重试。');
  }
  const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
  if (cursor) query.set('since', cursor);
  const origin = env.BAND_FEED ? 'https://band-feed.internal' : cfg.baseUrl.replace(/\/+$/, '');
  const url = `${origin}/v1/delivery-changes?${query}`;
  const controller = new AbortController();
  const timeout = new InboxError(504, 'FEED_TIMEOUT', 'Feed 拉取超时，请重试。');
  let timer: ReturnType<typeof setTimeout>;
  // A service binding may ignore abort until headers arrive.
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(timeout);
      controller.abort();
    }, 15000);
  });
  try {
    const options: RequestInit = {
      method: 'GET', redirect: 'manual', signal: controller.signal,
      headers: { Authorization: `Bearer ${cfg.token}`, 'X-Site-Id': cfg.siteId, Accept: 'application/json' },
    };
    const response = await Promise.race([
      env.BAND_FEED ? env.BAND_FEED.fetch(url, options) : fetch(url, options), deadline,
    ]);
    if (!response.ok) {
      void response.body?.cancel().catch(() => console.warn('Feed response cancellation failed'));
      if (response.status === 401 || response.status === 403) {
        throw new InboxError(502, 'FEED_ACCESS_DENIED', `Feed HTTP ${response.status}，请检查 Token 和 deliveries:read 权限后重试。`, false);
      }
      if (response.status === 404) {
        throw new InboxError(503, 'FEED_CHANGE_FEED_UNSUPPORTED',
          'Feed 尚未提供 /v1/delivery-changes，请升级上游后再同步。', false);
      }
      if (response.status === 410 && cursor) {
        throw new InboxError(410, 'FEED_CURSOR_EXPIRED',
          'Feed 变更游标已过期，请管理员重置游标后重新同步。', false);
      }
      const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
      throw new InboxError(502, 'FEED_HTTP_ERROR',
        `Feed 拉取失败（HTTP ${response.status}）${retryable ? '，请稍后重试。' : '，请检查上游响应。'}`, retryable);
    }
    const { text, truncated } = await readBoundedText(response, {
      signal: controller.signal, maxBytes: 8 * 1024 * 1024,
    });
    if (truncated) throw new InboxError(502, 'FEED_PAGE_TOO_LARGE', 'Feed 变更页超过 8 MiB，请调整上游数据后重试。');
    return text;
  } catch (error) {
    if (controller.signal.aborted) throw timeout;
    if (error instanceof InboxError) throw error;
    throw new InboxError(502, 'FEED_UNAVAILABLE', 'Feed 连接失败，请稍后重试。');
  } finally {
    clearTimeout(timer!);
  }
}

interface SyncState {
  cursor: string | null;
  tenant_id: string | null;
  sync_id: string | null;
}

async function markSyncFailure(
  db: D1Database,
  siteId: string,
  expectedSyncId: string | null,
  error: unknown
) {
  const safeMessage = error instanceof InboxError
    ? `${error.code}: ${error.message}`
    : error instanceof Error ? `${error.name}: Feed 同步失败，请检查配置或稍后重试。` : 'Feed 同步失败，请检查配置或稍后重试。';
  checked(await db.prepare(`
    INSERT INTO band_feed_sync_state
      (site_id, tenant_id, cursor, sync_id, status, last_attempt_at, last_error)
    VALUES (?, NULL, NULL, NULL, 'failed', CURRENT_TIMESTAMP, ?)
    ON CONFLICT(site_id) DO UPDATE SET
      status = 'failed', has_more = NULL, last_attempt_at = CURRENT_TIMESTAMP, last_error = excluded.last_error
    WHERE band_feed_sync_state.sync_id IS ?
      AND COALESCE(band_feed_sync_state.last_error, '') NOT GLOB 'FEED_CURSOR_EXPIRED:*'
  `).bind(siteId, safeMessage.slice(0, 300), expectedSyncId).run());
}

interface FeedSyncResult {
  received: number;
  applied: number;
  nextCursor: string | null;
  hasMore: boolean;
  pages: number;
}

async function syncFeedChangesForSite(
  env: CloudflareEnv,
  cfg: StoredBandFeedSettings,
  maxPages: number
): Promise<FeedSyncResult> {
  const db = database(env);
  const previous = await db.prepare(`
    SELECT cursor, tenant_id, sync_id
    FROM band_feed_sync_state WHERE site_id = ?
  `).bind(cfg.siteId).first<SyncState>();
  let cursor = previous?.cursor ?? null;
  let expectedSyncId = previous?.sync_id ?? null;
  let tenantId = previous?.tenant_id ?? null;
  let received = 0;
  let applied = 0;
  let pages = 0;
  let hasMore = false;
  try {
    do {
      const page = parseChanges(await fetchChanges(env, cfg, cursor), tenantId, cursor);
      const syncId = crypto.randomUUID();
      const statements = [db.prepare(`
        INSERT INTO band_feed_sync_state
          (site_id, tenant_id, cursor, sync_id, status, last_success_at, last_attempt_at, last_error, has_more)
        VALUES (?, ?, ?, ?, 'ok', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL, ?)
        ON CONFLICT(site_id) DO UPDATE SET
          tenant_id = COALESCE(band_feed_sync_state.tenant_id, excluded.tenant_id),
          cursor = excluded.cursor, sync_id = excluded.sync_id, status = 'ok', has_more = excluded.has_more,
          last_success_at = CURRENT_TIMESTAMP, last_attempt_at = CURRENT_TIMESTAMP, last_error = NULL
        WHERE band_feed_sync_state.sync_id IS ?
          AND (band_feed_sync_state.tenant_id IS NULL OR band_feed_sync_state.tenant_id = excluded.tenant_id)
      `).bind(cfg.siteId, page.tenantId, page.nextCursor ?? cursor, syncId, Number(page.hasMore), expectedSyncId)];

      // Keep statements small to respect SQLite bind limits.
      for (let offset = 0; offset < page.changes.length; offset += 10) {
        const rows = page.changes.slice(offset, offset + 10);
        const placeholders = rows.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
        statements.push(db.prepare(`
          WITH incoming(change_id, delivery_id, op, revision, lifecycle, superseded, delivery_json, source_names_json)
            AS (VALUES ${placeholders})
          INSERT INTO band_feed_revisions
            (site_id, sync_id, change_id, delivery_id, op, revision, lifecycle, superseded, delivery_json, source_names_json)
          SELECT s.site_id, s.sync_id, i.* FROM incoming i CROSS JOIN band_feed_sync_state s
          WHERE s.site_id = ? AND s.sync_id = ?
          ON CONFLICT(site_id, change_id) DO NOTHING
        `).bind(...rows.flat(), cfg.siteId, syncId));
      }

      // Opaque upstream IDs are never sorted. Local seq preserves Feed order.
      // Bodyless superseded events stay in the ledger but do not replace current state.
      statements.push(db.prepare(`
        INSERT INTO band_feed_inbox (site_id, delivery_id, change_seq, revision, lifecycle, locale)
        SELECT site_id, delivery_id, seq, revision, lifecycle,
          CASE WHEN (lower(replace(coalesce(nullif(trim(json_extract(delivery_json, '$.extensions.language')), ''), trim(json_extract(delivery_json, '$.extensions.locale'))), '_', '-')) || '-') LIKE 'en-%'
            THEN 'en' ELSE 'zh' END
        FROM band_feed_revisions
        WHERE site_id = ? AND sync_id = ? AND superseded = 0
        ORDER BY seq DESC
        ON CONFLICT(site_id, delivery_id) DO UPDATE SET
          change_seq = excluded.change_seq, revision = excluded.revision, lifecycle = excluded.lifecycle,
          locale = CASE WHEN excluded.lifecycle = 'withdrawn' THEN band_feed_inbox.locale ELSE excluded.locale END,
          news_status = CASE WHEN excluded.revision > band_feed_inbox.revision THEN 'pending' ELSE news_status END,
          geo_status = CASE WHEN excluded.revision > band_feed_inbox.revision OR excluded.lifecycle = 'withdrawn'
                            THEN 'none' ELSE geo_status END
        WHERE excluded.change_seq > band_feed_inbox.change_seq
          AND excluded.revision >= band_feed_inbox.revision
      `).bind(cfg.siteId, syncId));

      const results = (await db.batch(statements)).map(checked);
      if (results[0].meta.changes !== 1) {
        throw new InboxError(409, 'FEED_SYNC_CONFLICT', '其他同步已完成，请从最新游标重试。', true);
      }
      received += page.changes.length;
      applied += Number(results.at(-1)?.meta.changes ?? 0);
      pages += 1;
      cursor = page.nextCursor ?? cursor;
      tenantId = page.tenantId;
      expectedSyncId = syncId;
      hasMore = page.hasMore;
    } while (hasMore && pages < maxPages);

    return { received, applied, nextCursor: cursor, hasMore, pages };
  } catch (error) {
    await markSyncFailure(db, cfg.siteId, expectedSyncId, error);
    throw error;
  }
}

export async function syncFeedChanges(env: CloudflareEnv, requestedMaxPages = DEFAULT_SYNC_PAGES) {
  const maxPages = Number.isFinite(requestedMaxPages)
    ? Math.max(1, Math.min(MAX_SYNC_PAGES, Math.floor(requestedMaxPages)))
    : DEFAULT_SYNC_PAGES;
  const cfg = await getBandFeedSettings(env);
  const active = syncFlights.get(cfg.siteId);
  if (active) {
    active.rerun = true;
    return active.promise;
  }
  const flight: SyncFlight = { promise: Promise.resolve({
    received: 0, applied: 0, nextCursor: null, hasMore: false, pages: 0,
  }), rerun: false };
  flight.promise = (async () => {
    let combined: FeedSyncResult = {
      received: 0, applied: 0, nextCursor: null, hasMore: false, pages: 0,
    };
    do {
      flight.rerun = false;
      const current = await syncFeedChangesForSite(env, cfg, maxPages - combined.pages);
      combined = {
        received: combined.received + current.received,
        applied: combined.applied + current.applied,
        nextCursor: current.nextCursor,
        hasMore: current.hasMore,
        pages: combined.pages + current.pages,
      };
    } while (flight.rerun && combined.pages < maxPages);
    return combined;
  })().finally(() => {
    if (syncFlights.get(cfg.siteId) === flight) syncFlights.delete(cfg.siteId);
  });
  syncFlights.set(cfg.siteId, flight);
  return flight.promise;
}

interface TerminalAck {
  ackOutcome: 'adopted' | 'rejected' | 'merged' | null;
  ackRevision: number | null;
  ackStatus: 'pending' | 'sending' | 'sent' | 'failed' | 'dead' | null;
}

// A terminal decision belongs to the delivery, even after the inbox moves to another revision.
const terminalJoin = `LEFT JOIN band_feed_ack_outbox a ON a.site_id = i.site_id
  AND a.delivery_id = i.delivery_id AND a.outcome != 'edited'`;
const terminalFields = 'a.outcome AS ackOutcome, a.revision AS ackRevision, a.status AS ackStatus';

interface InboxRow extends TerminalAck {
  changeSeq: number;
  deliveryId: string;
  title: string;
  summary: string;
  body: string;
  sourceNames: string;
  publishedAt: string;
  lifecycle: string;
  revision: number;
  newsStatus: string;
  geoStatus: string;
  conflict: number;
  sourceUrl: string | null;
  shared: number;
}

export async function listFeedInbox(env: CloudflareEnv, params: URLSearchParams) {
  const status = params.get('status') ?? 'pending';
  const cursor = params.get('cursor');
  if (status !== 'all' && status !== 'pending' && status !== 'ignored') {
    throw new InboxError(400, 'INVALID_STATUS', '无效的收件箱状态。');
  }
  if (cursor && (!/^[1-9]\d{0,15}$/.test(cursor) || !Number.isSafeInteger(Number(cursor)))) {
    throw new InboxError(400, 'INVALID_CURSOR', '无效的收件箱游标。');
  }
  const db = database(env);
  const { siteId } = await getBandFeedSettings(env);
  const conditions = ['i.site_id = ?'];
  const bindings: (string | number)[] = [siteId];
  if (status !== 'all') {
    conditions.push("i.lifecycle IN ('active', 'archived')", 'i.news_status = ?');
    bindings.push(status);
  }
  if (cursor) {
    conditions.push('i.change_seq < ?');
    bindings.push(Number(cursor));
  }
  const { results } = checked(await db.prepare(`
    SELECT i.change_seq AS changeSeq, i.delivery_id AS deliveryId,
      json_extract(r.delivery_json, '$.content.title') AS title,
      json_extract(r.delivery_json, '$.content.summary') AS summary,
      json_extract(r.delivery_json, '$.content.body') AS body,
      r.source_names_json AS sourceNames,
      json_extract(r.delivery_json, '$.clocks.publishedAt') AS publishedAt,
      i.lifecycle, i.revision, i.news_status AS newsStatus, i.geo_status AS geoStatus,
      json_extract(r.delivery_json, '$.conflict.status') IS NOT 'none' AS conflict,
      json_extract(r.delivery_json, '$.citations[0].url') AS sourceUrl,
      g.change_seq IS NOT NULL AS shared, ${terminalFields}
    FROM band_feed_inbox i JOIN band_feed_revisions r
      ON r.site_id = i.site_id AND r.seq = i.change_seq
    LEFT JOIN geo_feed_references g ON g.site_id = i.site_id AND g.change_seq = i.change_seq
    ${terminalJoin}
    WHERE ${conditions.join(' AND ')}
    ORDER BY i.change_seq DESC LIMIT ?
  `).bind(...bindings, PAGE_SIZE + 1).all<InboxRow>());
  const items = results.slice(0, PAGE_SIZE).map(({ sourceNames, conflict, sourceUrl, shared, ...row }) => {
    const geoSource = row.lifecycle === 'active' && !conflict
      ? geoReferencePreview(row.title, sourceUrl, row.publishedAt) : null;
    return {
      ...row, sourceNames: JSON.parse(sourceNames) as string[], conflict: Boolean(conflict), syncStatus: 'synced',
      geoSource, geoShared: Boolean(shared && geoSource),
    };
  });
  return { items, nextCursor: results.length > PAGE_SIZE ? String(results[PAGE_SIZE - 1].changeSeq) : null };
}

export async function getFeedInboxSummary(env: CloudflareEnv) {
  const db = database(env);
  const { siteId } = await getBandFeedSettings(env);
  // One snapshot: a page can commit between separate counts and cursor reads.
  const row = await db.prepare(`
    WITH inbox AS (
      SELECT COUNT(*) AS total,
        COUNT(*) FILTER (WHERE lifecycle IN ('active', 'archived') AND news_status = 'pending') AS pending,
        COUNT(*) FILTER (WHERE lifecycle IN ('active', 'archived') AND news_status = 'ignored') AS ignored,
        COUNT(*) FILTER (WHERE lifecycle = 'withdrawn') AS withdrawn,
        COUNT(*) FILTER (WHERE geo_status = 'candidate') AS geoCandidates,
        COUNT(*) FILTER (WHERE geo_status = 'approved') AS geoApproved
      FROM band_feed_inbox WHERE site_id = ?
    ), ack AS (
      SELECT COUNT(*) FILTER (WHERE status = 'pending') AS ackPending,
        COUNT(*) FILTER (WHERE status = 'sending') AS ackSending,
        COUNT(*) FILTER (WHERE status = 'failed') AS ackFailed,
        COUNT(*) FILTER (WHERE status = 'dead') AS ackDead,
        COUNT(*) FILTER (WHERE status = 'sent') AS ackSent
      FROM band_feed_ack_outbox WHERE site_id = ?
    )
    SELECT inbox.*, ack.*, s.status, s.last_success_at AS lastSuccessAt, s.last_attempt_at AS lastAttemptAt,
      s.last_error AS lastError, s.cursor IS NOT NULL AS hasCursor, s.has_more AS hasMore,
      (SELECT last_error FROM band_feed_ack_outbox
       WHERE site_id = ? AND status IN ('failed', 'dead') AND last_error IS NOT NULL
       ORDER BY updated_at DESC, rowid DESC LIMIT 1) AS ackLastError
    FROM inbox CROSS JOIN ack LEFT JOIN band_feed_sync_state s ON s.site_id = ?
  `).bind(siteId, siteId, siteId, siteId).first<{
    total: number; pending: number; ignored: number; withdrawn: number; geoCandidates: number; geoApproved: number;
    status: string | null; lastSuccessAt: string | null; lastAttemptAt: string | null; lastError: string | null;
    hasCursor: number; hasMore: number | null;
    ackPending: number; ackSending: number; ackFailed: number; ackDead: number; ackSent: number; ackLastError: string | null;
  }>();
  if (!row) throw new InboxError(503, 'FEED_STORAGE_ERROR', '无法读取 Feed 同步状态。');
  const status = row.status ?? 'never';
  const hasMore = status === 'ok' && row.hasMore !== null ? row.hasMore === 1 : null;
  let reason: string | null = null;
  if (status === 'failed') reason = row.lastError;
  else if (status === 'never') reason = row.lastAttemptAt ? '游标已重置，等待重新同步。' : '尚未执行同步';
  else if (hasMore === null) reason = '上次未记录分页状态，请重新同步。';
  else if (hasMore) reason = '上游还有下一页，请继续同步。';
  return {
    counts: {
      total: row.total, pending: row.pending, ignored: row.ignored, withdrawn: row.withdrawn,
      geoCandidates: row.geoCandidates, geoApproved: row.geoApproved,
    },
    sync: {
      status, reason, hasMore, backlog: hasMore,
      lastSuccessAt: row.lastSuccessAt, lastAttemptAt: row.lastAttemptAt,
      lastError: row.lastError, hasCursor: Boolean(row.hasCursor),
    },
    ack: {
      pending: row.ackPending, sending: row.ackSending, failed: row.ackFailed,
      dead: row.ackDead, sent: row.ackSent, lastError: row.ackLastError,
    },
  };
}

export async function resetFeedCursor(env: CloudflareEnv) {
  const db = database(env);
  const { siteId } = await getBandFeedSettings(env);
  const sync = await db.prepare(`
    SELECT sync_id AS syncId, status, last_error AS lastError
    FROM band_feed_sync_state WHERE site_id = ?
  `).bind(siteId).first<{ syncId: string | null; status: string; lastError: string | null }>();
  if (!sync || sync.status !== 'failed' || !sync.lastError?.startsWith('FEED_CURSOR_EXPIRED:')) {
    throw new InboxError(409, 'FEED_CURSOR_RESET_NOT_ALLOWED',
      '只有变更游标过期后才能重置 Feed 游标，请先执行同步并确认 410 错误。', false);
  }
  const result = checked(await db.prepare(`
    UPDATE band_feed_sync_state
    SET cursor = NULL, sync_id = ?, status = 'never', has_more = NULL,
        last_success_at = NULL, last_error = NULL,
        last_attempt_at = CURRENT_TIMESTAMP
    WHERE site_id = ? AND sync_id IS ? AND status = 'failed'
      AND last_error LIKE 'FEED_CURSOR_EXPIRED:%'
  `).bind(crypto.randomUUID(), siteId, sync.syncId).run());
  if (Number(result.meta.changes ?? 0) !== 1) {
    throw new InboxError(409, 'FEED_SYNC_CONFLICT', '同步状态已变化，请刷新后重试。', true);
  }
  // A pre-reset fetch cannot commit against the new sync_id. Do not hand
  // its promise to the immediate replay either.
  syncFlights.delete(siteId);
  return { reset: true, preservedHistory: true };
}

export async function applyFeedAction(env: CloudflareEnv, actorId: string, request: Request) {
  const { deliveryId, action, revision, changeSeq } = parseBody(await readInboxBody(request, 4096));
  if (!validId(deliveryId) || (action !== 'ignore' && action !== 'geo_candidate' &&
      action !== 'geo_approve' && action !== 'geo_reject') ||
      !Number.isSafeInteger(revision) || Number(revision) < 1 ||
      !Number.isSafeInteger(changeSeq) || Number(changeSeq) < 1) {
    throw new InboxError(400, 'INVALID_ACTION', '投递 ID 或操作无效。');
  }
  const db = database(env);
  const { siteId } = await getBandFeedSettings(env);
  const column = action === 'ignore' ? 'news_status' : 'geo_status';
  const target = { ignore: 'ignored', geo_candidate: 'candidate', geo_approve: 'approved', geo_reject: 'rejected' }[action];
  const allowedCurrent = {
    ignore: ['pending'],
    geo_candidate: ['none', 'rejected'],
    geo_approve: ['candidate'],
    geo_reject: ['none', 'candidate'],
  }[action];
  const current = await db.prepare(`
    SELECT revision, change_seq AS changeSeq, lifecycle, news_status AS newsStatus, geo_status AS geoStatus
    FROM band_feed_inbox WHERE site_id = ? AND delivery_id = ?
  `).bind(siteId, deliveryId).first<{
    revision: number; changeSeq: number; lifecycle: string; newsStatus: string; geoStatus: string;
  }>();
  if (!current) throw new InboxError(404, 'DELIVERY_NOT_FOUND', '未找到此投递。');
  if (current.lifecycle === 'withdrawn') throw new InboxError(409, 'DELIVERY_WITHDRAWN', '投递已撤回，不可审核。');
  if (current.revision !== revision || current.changeSeq !== changeSeq) {
    throw new InboxError(409, 'DELIVERY_CHANGED', '投递已更新，请刷新后重新审核。');
  }
  const currentStatus = column === 'news_status' ? current.newsStatus : current.geoStatus;
  if (currentStatus === target) {
    return { deliveryId, newsStatus: current.newsStatus, geoStatus: current.geoStatus, lifecycle: current.lifecycle };
  }
  if (!allowedCurrent.includes(currentStatus)) {
    if (action === 'geo_approve') {
      throw new InboxError(409, 'GEO_CANDIDATE_REQUIRED', '请先将投递标为 GEO 候选。', false);
    }
    throw new InboxError(409, 'DELIVERY_CHANGED', '投递已由其他操作更新，请刷新后重新审核。', false);
  }
  // Compare only the reviewed dimension so independent news/GEO actions can both commit.
  const reviewable = `site_id = ? AND delivery_id = ? AND revision = ? AND change_seq = ?
    AND lifecycle IN ('active', 'archived') AND ${column} = ?`;
  const reviewBindings = [siteId, deliveryId, revision, changeSeq, currentStatus];
  const results = await db.batch<{ newsStatus: string; geoStatus: string; lifecycle: string }>([
    db.prepare(`
      INSERT INTO band_feed_inbox_actions (site_id, change_seq, actor_id, action)
      SELECT site_id, change_seq, ?, ? FROM band_feed_inbox WHERE ${reviewable}
    `).bind(actorId, action, ...reviewBindings),
    db.prepare(`UPDATE band_feed_inbox SET ${column} = ? WHERE ${reviewable}
      RETURNING news_status AS newsStatus, geo_status AS geoStatus, lifecycle`)
      .bind(target, ...reviewBindings),
  ]);
  results.forEach(checked);
  const item = results[1].results[0];
  if (!item) throw new InboxError(409, 'DELIVERY_CHANGED', '投递已更新，请刷新后重新审核。');
  return { deliveryId, ...item };
}

export async function setFeedGeoReference(env: CloudflareEnv, actorId: string, request: Request) {
  const { deliveryId, revision, changeSeq, shared, confirmed } = parseBody(await readInboxBody(request, 4096));
  if (!validId(deliveryId) || confirmed !== true || typeof shared !== 'boolean' ||
      typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1 ||
      typeof changeSeq !== 'number' || !Number.isSafeInteger(changeSeq) || changeSeq < 1) {
    throw new InboxError(400, 'INVALID_REFERENCE', '请确认当前投递的选题参考操作。');
  }
  const db = database(env);
  const siteId = await readFeedReferenceSite(env);
  const snapshot = [siteId, deliveryId, revision, changeSeq];
  const current = `i.site_id = ? AND i.delivery_id = ? AND i.revision = ? AND i.change_seq = ?`;
  const eligible = `${current} AND i.lifecycle = 'active' AND i.geo_status = 'approved'
    AND (a.outcome IS NULL OR a.outcome = 'adopted')`;
  let write: D1PreparedStatement;
  if (shared) {
    const row = await db.prepare(`
      SELECT json_extract(r.delivery_json, '$.content.title') AS title,
        json_extract(r.delivery_json, '$.citations[0].url') AS url,
        json_extract(r.delivery_json, '$.clocks.publishedAt') AS publishedAt
      FROM band_feed_inbox i JOIN band_feed_revisions r ON r.site_id = i.site_id AND r.seq = i.change_seq
      JOIN band_feed_sync_state s ON s.site_id = i.site_id
      ${terminalJoin}
      WHERE ${eligible} AND json_extract(r.delivery_json, '$.conflict.status') = 'none'
        AND json_extract(r.delivery_json, '$.tenantId') = s.tenant_id
    `).bind(...snapshot).first<{ title: string; url: string; publishedAt: string }>();
    const preview = row && geoReferencePreview(row.title, row.url, row.publishedAt);
    if (!preview) throw new InboxError(409, 'REFERENCE_UNAVAILABLE', '请核对 GEO 审核、原文与发布日期。');
    // change_seq identifies an immutable revision. Recheck the mutable state at commit.
    write = db.prepare(`
      INSERT INTO geo_feed_references (site_id, change_seq, title, url, published_at)
      SELECT i.site_id, i.change_seq, ?, ?, ? FROM band_feed_inbox i ${terminalJoin}
      WHERE ${eligible} ON CONFLICT DO NOTHING
    `).bind(preview.title, preview.url, preview.publishedAt, ...snapshot);
  } else {
    write = db.prepare(`DELETE FROM geo_feed_references WHERE site_id = ?
      AND change_seq = (SELECT i.change_seq FROM band_feed_inbox i WHERE ${current})`)
      .bind(siteId, ...snapshot);
  }
  const results = await db.batch<{ shared: number }>([
    write,
    db.prepare(`INSERT INTO audit_logs (id, action, operator, status, details)
      SELECT ?, ?, ?, 'success', ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), shared ? 'geo_reference_show' : 'geo_reference_hide', actorId,
        JSON.stringify({ siteId, deliveryId, revision, changeSeq })),
    db.prepare(`SELECT g.change_seq IS NOT NULL AS shared FROM band_feed_inbox i
      LEFT JOIN geo_feed_references g ON g.site_id = i.site_id AND g.change_seq = i.change_seq
      WHERE ${current}`).bind(...snapshot),
  ]);
  results.forEach(checked);
  if (results[2].results[0]?.shared !== Number(shared)) {
    throw new InboxError(409, 'DELIVERY_CHANGED', '投递已更新，请刷新后重新审核。');
  }
  return { deliveryId, geoShared: shared };
}

export async function confirmFeedAck(env: CloudflareEnv, actorId: string, request: Request) {
  const { deliveryId, outcome, revision, changeSeq, confirmed } = parseBody(await readInboxBody(request, 4096));
  if (!validId(deliveryId) || confirmed !== true || (outcome !== 'adopted' && outcome !== 'rejected') ||
      typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1 ||
      typeof changeSeq !== 'number' || !Number.isSafeInteger(changeSeq) || changeSeq < 1) {
    throw new InboxError(400, 'INVALID_ACK_CONFIRMATION', '请明确确认当前投递的实际采用结果。');
  }
  const db = database(env);
  const { siteId } = await getBandFeedSettings(env);
  const id = crypto.randomUUID();
  const eligible = outcome === 'adopted' ? "geo_status = 'approved'"
    : "news_status = 'ignored' AND geo_status = 'rejected'";
  // Check the reviewed snapshot inside the write. The terminal unique index also
  // covers failed, dead and sent rows; a replay must never reset their retry state.
  const results = await db.batch<TerminalAck & {
    revision: number; changeSeq: number; lifecycle: string; eligible: number;
  }>([
    db.prepare(`
      INSERT INTO band_feed_ack_outbox (id, site_id, delivery_id, revision, outcome)
      SELECT ?, site_id, delivery_id, revision, ? FROM band_feed_inbox
      WHERE site_id = ? AND delivery_id = ? AND revision = ? AND change_seq = ?
        AND lifecycle IN ('active', 'archived') AND ${eligible}
      ON CONFLICT DO NOTHING
    `).bind(id, outcome, siteId, deliveryId, revision, changeSeq),
    db.prepare(`
      INSERT INTO audit_logs (id, action, operator, status, details)
      SELECT ?, 'feed_ack_confirm', ?, 'success', ? FROM band_feed_ack_outbox WHERE id = ?
    `).bind(`log_${id}`, actorId, JSON.stringify({ siteId, deliveryId, changeSeq, revision, outcome }), id),
    db.prepare(`
      SELECT i.revision, i.change_seq AS changeSeq, i.lifecycle, (${eligible}) AS eligible, ${terminalFields}
      FROM band_feed_inbox i ${terminalJoin}
      WHERE i.site_id = ? AND i.delivery_id = ?
    `).bind(siteId, deliveryId),
  ]);
  results.forEach(checked);
  const current = results[2].results[0];
  if (!current) throw new InboxError(404, 'DELIVERY_NOT_FOUND', '未找到此投递。');
  if (current.lifecycle === 'withdrawn') throw new InboxError(409, 'DELIVERY_WITHDRAWN', '已撤回的投递不能确认回执。');
  if (current.revision !== revision || current.changeSeq !== changeSeq) {
    throw new InboxError(409, 'DELIVERY_CHANGED', '投递已更新，请刷新后重新核对。');
  }
  const { ackOutcome, ackRevision, ackStatus } = current;
  if (ackOutcome && ackOutcome !== outcome) {
    throw new InboxError(409, 'TERMINAL_ACK_CONFLICT', '该投递已有不同终态，后续修订也不能更改。');
  }
  if (!current.eligible) {
    throw new InboxError(409, 'ACK_REVIEW_REQUIRED', outcome === 'adopted'
      ? '请先批准 GEO，再确认实际采用。' : '仅当新闻已忽略且 GEO 已拒绝时，才能确认均不采用。');
  }
  if (!ackOutcome) throw new InboxError(503, 'ACK_NOT_QUEUED', '回执未入队，请重试。');
  return { deliveryId, ackOutcome, ackRevision, ackStatus, deduplicated: results[0].meta.changes === 0 };
}

interface AckOutboxRow {
  id: string;
  delivery_id: string;
  revision: number;
  outcome: 'adopted' | 'rejected' | 'merged' | 'edited';
  external_id: string | null;
  edited_fields_json: string;
  note: string | null;
  attempts: number;
}

function upstreamError(rawText: string, status: number): string {
  if (status === 401 || status === 403) {
    return 'FEED_ACK_ACCESS_DENIED: 请检查 Feed Token 和 ack:write 权限。';
  }
  try {
    const body = JSON.parse(rawText) as { error?: { code?: string; message?: string } | string };
    const error = body?.error;
    const code = typeof error === 'object' && error ? error.code : '';
    if (code === 'DELIVERY_NOT_FOUND') return 'DELIVERY_NOT_FOUND: Feed 未找到该租户的投递。';
    if (code === 'TERMINAL_ACK_CONFLICT') return 'TERMINAL_ACK_CONFLICT: Feed 已有不同终态回执。';
    if (status !== 404 && typeof code === 'string' && /^[A-Z0-9_]{1,64}$/.test(code)) return `${code}: HTTP ${status}`;
  } catch {
    // Keep upstream response bodies out of logs and retry state.
  }
  if (status === 404) return 'FEED_ACK_UNSUPPORTED: Feed 尚未提供投递 ACK 接口。';
  return `Feed ACK HTTP ${status}`;
}

function ackBackoffSeconds(attempts: number): number {
  return Math.min(6 * 60 * 60, 30 * 2 ** Math.min(10, Math.max(0, attempts - 1)));
}

export async function retryFeedAcks(env: CloudflareEnv, id?: string) {
  const db = database(env);
  const { siteId } = await getBandFeedSettings(env);
  if (id !== undefined && !validId(id)) {
    throw new InboxError(400, 'INVALID_ACK_ID', '回执 ID 无效。', false);
  }
  const where = id
    ? 'site_id = ? AND id = ? AND status IN (?, ?)'
    : 'site_id = ? AND status IN (?, ?)';
  const bindings = id ? [siteId, id, 'failed', 'dead'] : [siteId, 'failed', 'dead'];
  const result = checked(await db.prepare(`
    UPDATE band_feed_ack_outbox
    SET status = 'pending', next_retry_at = NULL, locked_until = NULL, last_error = NULL,
        updated_at = CURRENT_TIMESTAMP
    WHERE ${where}
  `).bind(...bindings).run());
  return { queued: Number(result.meta.changes ?? 0) };
}

export async function dispatchPendingFeedAcks(env: CloudflareEnv, limit = 10, id?: string) {
  const db = database(env);
  const { siteId } = await getBandFeedSettings(env);
  const safeLimit = Math.max(1, Math.min(20, Math.floor(limit)));
  const due = checked(await db.prepare(`
    SELECT id, delivery_id, revision, outcome, external_id, edited_fields_json, note, attempts
    FROM band_feed_ack_outbox
    WHERE site_id = ? AND (? IS NULL OR id = ?) AND (
      status = 'pending'
      OR (status = 'failed' AND next_retry_at IS NOT NULL AND next_retry_at <= CURRENT_TIMESTAMP)
      OR (status = 'sending' AND (locked_until IS NULL OR locked_until <= CURRENT_TIMESTAMP))
    )
    ORDER BY created_at ASC, rowid ASC LIMIT ?
  `).bind(siteId, id ?? null, id ?? null, safeLimit).all<AckOutboxRow>());

  let sent = 0;
  let failed = 0;
  let attempted = 0;
  for (const row of due.results) {
    const claimed = checked(await db.prepare(`
      UPDATE band_feed_ack_outbox
      SET status = 'sending', attempts = attempts + 1,
          locked_until = datetime('now', '+120 seconds'), updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND site_id = ? AND (
        status = 'pending'
        OR (status = 'failed' AND next_retry_at IS NOT NULL AND next_retry_at <= CURRENT_TIMESTAMP)
        OR (status = 'sending' AND (locked_until IS NULL OR locked_until <= CURRENT_TIMESTAMP))
      )
      RETURNING attempts
    `).bind(row.id, siteId).all<{ attempts: number }>());
    if (claimed.results.length !== 1) continue;

    const attempts = Number(claimed.results[0].attempts);
    attempted += 1;
    try {
      const path = `/v1/deliveries/${encodeURIComponent(row.delivery_id)}/ack`;
      const response = await bandFeedApiFetch(env, path, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outcome: row.outcome,
          revision: row.revision,
          ...(row.outcome === 'edited' ? { editedFields: JSON.parse(row.edited_fields_json) } : {}),
          ...(row.external_id ? { externalId: row.external_id } : {}),
          ...(row.note ? { note: row.note } : {}),
        }),
      }, 10000);
      if (!response.res.ok) {
        const retryable = response.res.status === 408 || response.res.status === 429 || response.res.status >= 500;
        const nextRetry = retryable ? `datetime('now', '+${ackBackoffSeconds(attempts)} seconds')` : 'NULL';
        const nextStatus = retryable ? 'failed' : 'dead';
        checked(await db.prepare(`
          UPDATE band_feed_ack_outbox
          SET status = '${nextStatus}', next_retry_at = ${nextRetry}, locked_until = NULL,
              last_error = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND site_id = ? AND status = 'sending' AND attempts = ?
        `).bind(upstreamError(response.rawText, response.res.status), row.id, siteId, attempts).run());
        failed++;
        continue;
      }
      let body: unknown;
      try {
        body = JSON.parse(response.rawText);
      } catch {
        throw new Error('Feed ACK returned invalid JSON');
      }
      if (!isObject(body) || body.ok !== true || !validId(body.ackId)) {
        throw new Error('Feed ACK response was incomplete');
      }
      checked(await db.prepare(`
        UPDATE band_feed_ack_outbox
        SET status = 'sent', next_retry_at = NULL, locked_until = NULL,
            last_error = NULL, ack_id = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND site_id = ? AND status = 'sending' AND attempts = ?
      `).bind(body.ackId, row.id, siteId, attempts).run());
      const state = await db.prepare(`
        SELECT status FROM band_feed_ack_outbox WHERE id = ? AND site_id = ?
      `).bind(row.id, siteId).first<{ status: string }>();
      if (state?.status === 'sent') sent++;
    } catch (error) {
      const message = error instanceof BandFeedError
        ? `${error.code}: ${error.message}`
        : error instanceof Error ? error.message : 'Feed ACK failed';
      const retryable = error instanceof BandFeedError
        ? error.code !== 'BAND_FEED_UNCONFIGURED' &&
          (error.status === 408 || error.status === 429 || error.status >= 500)
        : true;
      const nextStatus = retryable ? 'failed' : 'dead';
      const nextRetry = retryable ? `datetime('now', '+${ackBackoffSeconds(attempts)} seconds')` : 'NULL';
      checked(await db.prepare(`
        UPDATE band_feed_ack_outbox
        SET status = '${nextStatus}', next_retry_at = ${nextRetry}, locked_until = NULL,
            last_error = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND site_id = ? AND status = 'sending' AND attempts = ?
      `).bind(message.slice(0, 300), row.id, siteId, attempts).run());
      failed++;
    }
  }
  return { attempted, sent, failed };
}
