// Run from the repository root:
// node_modules/.bin/esbuild scripts/verify-geo-feed.ts --bundle --platform=node --format=esm | node --input-type=module
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { APIRoute } from 'astro';
import { applyFeedAction, dispatchPendingFeedAcks, getFeedInboxSummary, inboxErrorResponse, listFeedInbox, resetFeedCursor,
  retryFeedAcks, syncFeedChanges } from '../src/lib/server/bandIntelligence';
import { POST as confirmAckRoute } from '../src/pages/api/admin/intelligence/ack';
import { POST as referenceRoute } from '../src/pages/api/admin/intelligence/geo-reference';
import { GET as gapRoute } from '../src/pages/api/geo/gaps';
import { POST as retryAcksRoute } from '../src/pages/api/admin/intelligence/ack-retry';
import { POST as feedWebhookRoute } from '../src/pages/api/webhooks/feed';

const SITE_ID = 'niux';
const TENANT_ID = 'tenant-niux';
const WEBHOOK_SECRET = 'geo-feed-regression-secret';

function createSqliteD1(): { sqlite: DatabaseSync; db: D1Database } {
  const sqlite = new DatabaseSync(':memory:');
  const changes = sqlite.prepare('SELECT total_changes() AS n');
  const totalChanges = () => Number(changes.get()!.n);
  const makeStatement = (sql: string, args: unknown[]) => ({
    execute() {
      const before = totalChanges();
      const results = sqlite.prepare(sql).all(...args);
      return { success: true, results, meta: { changes: totalChanges() - before } };
    },
    async first<T = unknown>() {
      const row = sqlite.prepare(sql).get(...args);
      return (row === undefined ? null : row) as T | null;
    },
    async all<T = unknown>() {
      const results = sqlite.prepare(sql).all(...args);
      return { success: true, results: results as T[], meta: {} };
    },
    async run<T = unknown>() {
      const info = sqlite.prepare(sql).run(...args);
      return {
        success: true,
        results: [] as T[],
        meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) },
      };
    },
  });
  const db = {
    prepare(sql: string) {
      const statement = makeStatement(sql, []);
      return {
        ...statement,
        bind(...args: unknown[]) {
          return makeStatement(sql, args);
        },
      };
    },
    async batch(statements: D1PreparedStatement[]) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map(statement => (statement as unknown as { execute(): D1Result }).execute());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
    async dump() {
      return new ArrayBuffer(0);
    },
    async exec(sql: string) {
      sqlite.exec(sql);
      return { success: true, results: [], meta: { changes: 0 } };
    },
  } as unknown as D1Database;
  return { sqlite, db };
}

function makeChanges(count: number) {
  return Array.from({ length: count }, (_, index) => {
    const changeId = (index + 1).toString(16).padStart(32, '0');
    const deliveryId = `delivery-${index + 1}`;
    const revision = 1;
    const delivery = {
      id: deliveryId,
      tenantId: TENANT_ID,
      kind: 'news',
      revision,
      lifecycle: 'active',
      content: { title: `Feed story ${index + 1}`, summary: 'Summary', body: 'Body' },
      clocks: { publishedAt: '2026-12-14T00:00:00.000Z' },
      citations: [{ label: 'Source', url: 'https://source.example/story' }],
      conflict: { status: 'none' },
      extensions: index === 0 ? { language: 'en-US' } : {},
    };
    return {
      changeId,
      deliveryId,
      op: 'upsert',
      revision,
      lifecycle: 'active',
      changedAt: '2026-12-14T00:00:01.000Z',
      superseded: false,
      delivery,
    };
  });
}

function makeUpstream(changes: ReturnType<typeof makeChanges>) {
  let feedStatus: number | null = null;
  let ackStatuses: number[] = [];
  const feedRequests: { since: string | null; limit: string | null }[] = [];
  const ackRequests: { path: string; body: Record<string, unknown> }[] = [];
  const acknowledgements = new Map<string, { ackId: string; outcome: unknown }>();

  const binding: Fetcher = {
    async fetch(input, init) {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.pathname === '/v1/delivery-changes') {
        feedRequests.push({ since: url.searchParams.get('since'), limit: url.searchParams.get('limit') });
        if (feedStatus !== null) {
          return new Response(JSON.stringify({ ok: false, error: { code: `HTTP_${feedStatus}` } }), { status: feedStatus });
        }
        const since = url.searchParams.get('since');
        const cursorId = since?.startsWith('dc1.') ? since.slice(4) : null;
        const cursorIndex = cursorId ? changes.findIndex(change => change.changeId === cursorId) : -1;
        if (cursorId && cursorIndex < 0) {
          return new Response(JSON.stringify({ ok: false, error: { code: 'CURSOR_EXPIRED' } }), { status: 410 });
        }
        const limit = Number(url.searchParams.get('limit'));
        const items = changes.slice(cursorIndex + 1, cursorIndex + 1 + limit);
        const last = items.at(-1);
        return Response.json({
          ok: true,
          tenantId: TENANT_ID,
          items,
          nextCursor: last ? `dc1.${last.changeId}` : since,
          hasMore: cursorIndex + 1 + items.length < changes.length,
        });
      }
      if (url.pathname.endsWith('/ack')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        ackRequests.push({ path: url.pathname, body });
        const status = ackStatuses.shift() ?? 200;
        const key = body.outcome === 'edited' ? `${url.pathname}:edited:${body.revision}` : url.pathname;
        const prior = acknowledgements.get(key);
        if (prior && prior.outcome !== body.outcome) {
          return Response.json({ ok: false, error: { code: 'TERMINAL_ACK_CONFLICT' } }, { status: 409 });
        }
        const ackId = prior?.ackId ?? `ack-${acknowledgements.size + 1}`;
        acknowledgements.set(key, { ackId, outcome: body.outcome });
        return status === 200
          ? Response.json({ ok: true, ackId, deduplicated: Boolean(prior) })
          : Response.json({ ok: false, error: { code: `ACK_${status}`, message: 'fixture response' } }, { status });
      }
      return new Response(null, { status: 404 });
    },
  };

  return {
    binding,
    feedRequests,
    ackRequests,
    setFeedStatus(status: number | null) { feedStatus = status; },
    queueAckStatuses(...statuses: number[]) { ackStatuses.push(...statuses); },
  };
}

function actionRequest(deliveryId: string, action: string, revision = 1, changeSeq: number) {
  return new Request('https://niux.example/api/admin/intelligence/inbox', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deliveryId, action, revision, changeSeq }),
  });
}

async function resultRow(db: D1Database, deliveryId: string) {
  return db.prepare(`
    SELECT revision, change_seq AS changeSeq, lifecycle, news_status AS newsStatus, geo_status AS geoStatus
    FROM band_feed_inbox WHERE site_id = ? AND delivery_id = ?
  `).bind(SITE_ID, deliveryId).first<{
    revision: number; changeSeq: number; lifecycle: string; newsStatus: string; geoStatus: string;
  }>();
}

async function requestSignature(id: string, timestamp: string, raw: string) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(WEBHOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const signature = await crypto.subtle.sign(
    'HMAC', key, new TextEncoder().encode(`${id}.${timestamp}.${raw}`)
  );
  return `v1,${Buffer.from(signature).toString('base64')}`;
}

async function postWebhook(
  env: CloudflareEnv,
  id: string,
  raw: string,
  waits: Promise<unknown>[],
  clientAddress = '192.0.2.10',
  signatureOverride?: string
) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = signatureOverride ?? await requestSignature(id, timestamp, raw);
  const url = new URL('https://niux.example/api/webhooks/feed');
  const request = new Request(url, {
    method: 'POST',
    headers: {
      'webhook-id': id,
      'webhook-timestamp': timestamp,
      'webhook-signature': signature,
      'Content-Type': 'application/json',
    },
    body: raw,
  });
  const response = await feedWebhookRoute({
    request,
    url,
    locals: {
      env,
      runtime: { ctx: { waitUntil(promise: Promise<unknown>) { waits.push(promise); } } },
    },
    clientAddress,
  } as Parameters<APIRoute>[0]);
  await Promise.all(waits.splice(0));
  return response;
}

async function apiError(work: () => Promise<unknown>) {
  try {
    await work();
    assert.fail('Expected Feed operation to fail');
  } catch (error) {
    return { status: inboxErrorResponse(error).status, body: await inboxErrorResponse(error).json() as Record<string, unknown> };
  }
}

test('Feed-GEO server regression on a local D1-compatible SQLite runtime', async (t) => {
  const { sqlite, db } = createSqliteD1();
  try {
    sqlite.exec(readFileSync('db/schema.sql', 'utf8'));

    const changes = makeChanges(45);
    const recent = new Date(Date.now() - 86400000).toISOString();
    changes[42].delivery.content.title = 'DNS hosting guide';
    changes[42].delivery.clocks.publishedAt = recent;
    changes[41].delivery.clocks.publishedAt = recent;
    changes[41].delivery.citations[0].url = 'https://source.example/story?private=1';
    changes[40].delivery.clocks.publishedAt = new Date(Date.now() - 31 * 86400000).toISOString();
    const upstream = makeUpstream(changes);
    const env: CloudflareEnv = {
      DB: db,
      BAND_FEED: upstream.binding,
      BAND_FEED_SITE_ID: SITE_ID,
      BAND_FEED_TOKEN: 'local-regression-token',
      BAND_FEED_WEBHOOK_SECRET: WEBHOOK_SECRET,
    };

    const summary = () => getFeedInboxSummary(env);
    await t.test('coalesced sync respects its page budget and the overview follows each committed cursor', async () => {
      const initial = await summary();
      assert.equal(initial.sync.status, 'never');
      assert.equal(initial.sync.backlog, null);
      assert.equal(initial.sync.hasMore, null);
      const [first, overlap] = await Promise.all([syncFeedChanges(env, 2), syncFeedChanges(env, 2)]);
      assert.deepEqual(first, overlap);
      assert.equal(sqlite.prepare("SELECT locale FROM band_feed_inbox WHERE delivery_id='delivery-1'").get()?.locale, 'en');
      assert.equal(sqlite.prepare("SELECT locale FROM band_feed_inbox WHERE delivery_id='delivery-2'").get()?.locale, 'zh');
      assert.deepEqual(
        { received: first.received, pages: first.pages, hasMore: first.hasMore },
        { received: 20, pages: 2, hasMore: true }
      );
      assert.equal(upstream.feedRequests[0].limit, '10');
      assert.equal(upstream.feedRequests[1].since, `dc1.${makeChanges(45)[9].changeId}`);
      const partial = await summary();
      assert.equal(partial.counts.total, 20);
      assert.equal(partial.sync.hasMore, true);
      assert.equal(partial.sync.backlog, true);
      assert.match(partial.sync.reason!, /下一页/);
      assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM band_feed_revisions WHERE site_id = ?')
        .bind(SITE_ID).first<{ n: number }>())?.n, 20);

      const rest = await syncFeedChanges(env, 4);
      assert.deepEqual(
        { received: rest.received, pages: rest.pages, hasMore: rest.hasMore },
        { received: 25, pages: 3, hasMore: false }
      );
      const complete = await summary();
      assert.equal(complete.counts.total, 45);
      assert.equal(complete.sync.hasMore, false);
      assert.equal(complete.sync.backlog, false);
      assert.equal(complete.sync.reason, null);
      assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM band_feed_revisions WHERE site_id = ?')
        .bind(SITE_ID).first<{ n: number }>())?.n, 45);
      assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM band_feed_inbox WHERE site_id = ?')
        .bind(SITE_ID).first<{ n: number }>())?.n, 45);
    });

    await t.test('news ignore and GEO review are independent; concurrent GEO decisions have one winner', async () => {
      const first = await resultRow(db, 'delivery-1');
      assert.ok(first);
      await applyFeedAction(env, 'reviewer-1', actionRequest(
        'delivery-1', 'ignore', first.revision, first.changeSeq
      ));
      const ignored = await resultRow(db, 'delivery-1');
      assert.equal(ignored?.newsStatus, 'ignored');
      assert.equal(ignored?.geoStatus, 'none');

      const actionCount = (await db.prepare(`
        SELECT COUNT(*) AS n FROM band_feed_inbox_actions WHERE site_id = ? AND change_seq = ?
      `).bind(SITE_ID, first.changeSeq).first<{ n: number }>())?.n;
      assert.equal(actionCount, 1);
      await applyFeedAction(env, 'reviewer-1', actionRequest(
        'delivery-1', 'ignore', first.revision, first.changeSeq
      ));
      assert.equal((await db.prepare(`
        SELECT COUNT(*) AS n FROM band_feed_inbox_actions WHERE site_id = ? AND change_seq = ?
      `).bind(SITE_ID, first.changeSeq).first<{ n: number }>())?.n, actionCount);
      assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM band_feed_ack_outbox WHERE site_id = ?')
        .bind(SITE_ID).first<{ n: number }>())?.n, 0, 'review actions must not implicitly create Feed ACKs');

      const second = await resultRow(db, 'delivery-2');
      assert.ok(second);
      await applyFeedAction(env, 'reviewer-1', actionRequest(
        'delivery-2', 'geo_candidate', second.revision, second.changeSeq
      ));
      const review = await resultRow(db, 'delivery-2');
      assert.ok(review);
      const outcomes = await Promise.allSettled([
        applyFeedAction(env, 'reviewer-approve', actionRequest(
          'delivery-2', 'geo_approve', review.revision, review.changeSeq
        )),
        applyFeedAction(env, 'reviewer-reject', actionRequest(
          'delivery-2', 'geo_reject', review.revision, review.changeSeq
        )),
      ]);
      assert.equal(outcomes.filter(outcome => outcome.status === 'fulfilled').length, 1);
      assert.equal(outcomes.filter(outcome => outcome.status === 'rejected').length, 1);
      assert.ok(['approved', 'rejected'].includes((await resultRow(db, 'delivery-2'))!.geoStatus));

      const third = await resultRow(db, 'delivery-3');
      assert.ok(third);
      const independent = await Promise.all([
        applyFeedAction(env, 'reviewer-news', actionRequest(
          'delivery-3', 'ignore', third.revision, third.changeSeq
        )),
        applyFeedAction(env, 'reviewer-geo', actionRequest(
          'delivery-3', 'geo_candidate', third.revision, third.changeSeq
        )),
      ]);
      assert.equal(independent.length, 2);
      const final = await resultRow(db, 'delivery-3');
      assert.equal(final?.newsStatus, 'ignored');
      assert.equal(final?.geoStatus, 'candidate');
      assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM band_feed_ack_outbox').get()!.n, 0);
      assert.equal(upstream.ackRequests.length, 0);
    });

    await t.test('signed webhook deduplicates identical notices but refreshes changed notices', async () => {
      const raw = JSON.stringify({ type: 'delivery.updated', data: { deliveryId: 'delivery-1', revision: 1 } });
      const waits: Promise<unknown>[] = [];
      const before = upstream.feedRequests.length;
      const first = await postWebhook(env, 'evt_delivery-1', raw, waits);
      assert.equal(first.status, 202);
      assert.equal((await first.json() as { deduplicated: boolean }).deduplicated, false);
      assert.equal(upstream.feedRequests.length, before + 1);

      const duplicate = await postWebhook(env, 'evt_delivery-1', raw, waits);
      assert.equal(duplicate.status, 202);
      assert.equal((await duplicate.json() as { deduplicated: boolean }).deduplicated, true);
      assert.equal(upstream.feedRequests.length, before + 1, 'an exact duplicate must not wake another sync');

      const changed = JSON.stringify({ type: 'delivery.updated', data: { deliveryId: 'delivery-1', revision: 2 } });
      const updated = await postWebhook(env, 'evt_delivery-1', changed, waits);
      assert.equal(updated.status, 202);
      assert.equal(upstream.feedRequests.length, before + 2, 'a reused event ID with changed content must wake sync');

      const wrongDelivery = JSON.stringify({ type: 'delivery.updated', data: { deliveryId: 'delivery-2' } });
      const conflict = await postWebhook(env, 'evt_delivery-1', wrongDelivery, waits);
      assert.equal(conflict.status, 409);
      assert.equal((await conflict.json() as { code: string }).code, 'FEED_WEBHOOK_ID_REUSED');

      const retryableRaw = JSON.stringify({
        type: 'delivery.updated', data: { deliveryId: 'delivery-5', revision: 1 },
      });
      upstream.setFeedStatus(503);
      const beforeFailure = upstream.feedRequests.length;
      const failedWake = await postWebhook(env, 'evt_retryable_sync', retryableRaw, waits);
      assert.equal(failedWake.status, 202);
      assert.equal(upstream.feedRequests.length, beforeFailure + 1);
      upstream.setFeedStatus(null);
      const retryWake = await postWebhook(env, 'evt_retryable_sync', retryableRaw, waits);
      assert.equal((await retryWake.json() as { deduplicated: boolean }).deduplicated, true);
      assert.equal(upstream.feedRequests.length, beforeFailure + 2,
        'an identical webhook retries a previously failed transient sync');
    });

    await t.test('signed webhooks are rate limited per source address', async () => {
      const raw = JSON.stringify({ type: 'delivery.updated', data: { deliveryId: 'delivery-4', revision: 1 } });
      const waits: Promise<unknown>[] = [];
      const address = '198.51.100.77';
      const beforeLimit = (await db.prepare(`
        SELECT COUNT(*) AS n FROM api_rate_limits WHERE bucket_key LIKE 'feed:webhook:%'
      `).first<{ n: number }>())?.n ?? 0;
      const invalid = await postWebhook(
        env, 'evt_invalid_signature', raw, waits, '198.51.100.78', 'v1,AA=='
      );
      assert.equal(invalid.status, 401);
      assert.equal((await db.prepare(`
        SELECT COUNT(*) AS n FROM api_rate_limits WHERE bucket_key LIKE 'feed:webhook:%'
      `).first<{ n: number }>())?.n ?? 0, beforeLimit, 'invalid signatures must not consume rate-limit writes');
      for (let i = 0; i < 120; i += 1) {
        const response = await postWebhook(env, `evt_rate_limit_${i}`, raw, waits, address);
        assert.equal(response.status, 202);
      }
      const limited = await postWebhook(env, 'evt_rate_limit_overflow', raw, waits, address);
      assert.equal(limited.status, 429);
      assert.equal((await limited.json() as { code: string }).code, 'FEED_WEBHOOK_RATE_LIMITED');
      assert.ok(Number(limited.headers.get('Retry-After')) >= 1);
    });

    await t.test('ACK retries back off, dead letters stop automatic sends, and manual retry is idempotent', async () => {
      await db.prepare(`
        INSERT INTO band_feed_ack_outbox (id, site_id, delivery_id, revision, outcome, status)
        VALUES ('ack-transient', ?, 'ack-delivery-1', 1, 'adopted', 'pending')
      `).bind(SITE_ID).run();
      upstream.queueAckStatuses(503);
      const transient = await dispatchPendingFeedAcks(env, 1);
      assert.deepEqual(transient, { attempted: 1, sent: 0, failed: 1 });
      const scheduled = await db.prepare(`
        SELECT status, next_retry_at FROM band_feed_ack_outbox WHERE id = 'ack-transient'
      `).first<{ status: string; next_retry_at: string | null }>();
      assert.equal(scheduled?.status, 'failed');
      assert.ok(scheduled?.next_retry_at);
      const countAfterFailure = upstream.ackRequests.length;
      assert.deepEqual(
        await dispatchPendingFeedAcks(env, 1),
        { attempted: 0, sent: 0, failed: 0 },
        'a future retry must not be sent early'
      );
      assert.equal(upstream.ackRequests.length, countAfterFailure);

      await db.prepare(`
        UPDATE band_feed_ack_outbox SET next_retry_at = datetime('now', '-1 second') WHERE id = 'ack-transient'
      `).run();
      upstream.queueAckStatuses(200);
      const retryRequestIndex = upstream.ackRequests.length;
      assert.deepEqual(await dispatchPendingFeedAcks(env, 1), { attempted: 1, sent: 1, failed: 0 });
      assert.deepEqual(
        upstream.ackRequests[retryRequestIndex].body,
        upstream.ackRequests[retryRequestIndex - 1].body
      );
      assert.equal((await db.prepare(`
        SELECT ack_id AS ackId FROM band_feed_ack_outbox WHERE id = 'ack-transient'
      `).first<{ ackId: string }>())?.ackId, 'ack-1',
      'a retry after a lost/ambiguous upstream response must resolve to the same idempotent ACK');

      await db.prepare(`
        INSERT INTO band_feed_ack_outbox (id, site_id, delivery_id, revision, outcome, status)
        VALUES ('ack-dead', ?, 'ack-delivery-2', 1, 'rejected', 'pending')
      `).bind(SITE_ID).run();
      upstream.queueAckStatuses(403);
      assert.deepEqual(await dispatchPendingFeedAcks(env, 1), { attempted: 1, sent: 0, failed: 1 });
      assert.equal((await db.prepare(`
        SELECT status FROM band_feed_ack_outbox WHERE id = 'ack-dead'
      `).first<{ status: string }>())?.status, 'dead');
      assert.equal((await db.prepare(`
        SELECT last_error FROM band_feed_ack_outbox WHERE id = 'ack-dead'
      `).first<{ last_error: string }>())?.last_error, 'FEED_ACK_ACCESS_DENIED: 请检查 Feed Token 和 ack:write 权限。');
      await db.prepare(`
        INSERT INTO band_feed_ack_outbox (id, site_id, delivery_id, revision, outcome, status)
        VALUES ('ack-unsupported', ?, 'ack-delivery-unsupported', 1, 'adopted', 'pending')
      `).bind(SITE_ID).run();
      upstream.queueAckStatuses(404);
      await dispatchPendingFeedAcks(env, 1);
      assert.match((await db.prepare(`
        SELECT last_error FROM band_feed_ack_outbox WHERE id = 'ack-unsupported'
      `).first<{ last_error: string }>())!.last_error, /^FEED_ACK_UNSUPPORTED:/);
      const afterDead = upstream.ackRequests.length;
      assert.deepEqual(
        await dispatchPendingFeedAcks(env, 1),
        { attempted: 0, sent: 0, failed: 0 },
        'dead ACKs must stay out of automatic dispatch'
      );
      assert.equal(upstream.ackRequests.length, afterDead);
      assert.deepEqual(await retryFeedAcks(env, 'ack-dead'), { queued: 1 });
      upstream.queueAckStatuses(200);

      const admin = { id: 'admin', role: 'admin', email: 'admin@example.invalid' };
      const emptyBodyRequest = new Request('https://niux.example/api/admin/intelligence/ack-retry', {
        method: 'POST',
        headers: { Authorization: 'Bearer regression', 'Content-Type': 'application/json' },
      });
      const emptyBodyResponse = await retryAcksRoute({
        request: emptyBodyRequest,
        url: new URL(emptyBodyRequest.url),
        locals: { env, user: admin },
      } as Parameters<APIRoute>[0]);
      assert.equal(emptyBodyResponse.status, 200);
      const retryResult = await emptyBodyResponse.json() as { queued: number; sent: number };
      assert.equal(retryResult.queued, 1, 'only the unqueued dead ACK requires a manual retry');
      assert.equal(retryResult.sent, 2);
      assert.equal((await db.prepare(`SELECT status FROM band_feed_ack_outbox WHERE id = 'ack-dead'`)
        .first<{ status: string }>())?.status, 'sent');
      assert.equal((await db.prepare(`SELECT status FROM band_feed_ack_outbox WHERE id = 'ack-unsupported'`)
        .first<{ status: string }>())?.status, 'sent');

      await db.prepare(`
        INSERT INTO band_feed_ack_outbox (id, site_id, delivery_id, revision, outcome, status)
        VALUES ('ack-edited-1', ?, 'ack-edited-delivery', 1, 'edited', 'pending')
      `).bind(SITE_ID).run();
      await db.prepare(`
        INSERT INTO band_feed_ack_outbox (id, site_id, delivery_id, revision, outcome, status)
        VALUES ('ack-edited-2', ?, 'ack-edited-delivery', 2, 'edited', 'pending')
      `).bind(SITE_ID).run();
      await db.prepare(`
        INSERT OR IGNORE INTO band_feed_ack_outbox (id, site_id, delivery_id, revision, outcome, status)
        VALUES ('ack-edited-duplicate', ?, 'ack-edited-delivery', 2, 'edited', 'pending')
      `).bind(SITE_ID).run();
      assert.equal((await db.prepare(`
        SELECT COUNT(*) AS n FROM band_feed_ack_outbox
        WHERE site_id = ? AND delivery_id = 'ack-edited-delivery'
      `).bind(SITE_ID).first<{ n: number }>())?.n, 2);
      assert.equal(upstream.ackRequests[0].body.outcome, 'adopted');
    });

    await t.test('targeted retry preserves edited fields and leaves other pending ACKs alone', async () => {
      sqlite.exec(`UPDATE band_feed_ack_outbox SET edited_fields_json = '["title"]' WHERE id = 'ack-edited-2'`);
      assert.deepEqual(await dispatchPendingFeedAcks(env, 10, 'ack-edited-2'), { attempted: 1, sent: 1, failed: 0 });
      assert.deepEqual(upstream.ackRequests.at(-1)?.body, { outcome: 'edited', revision: 2, editedFields: ['title'] });
      assert.throws(() => sqlite.exec(`INSERT INTO band_feed_ack_outbox(id,site_id,delivery_id,revision,outcome)
        VALUES ('duplicate-terminal','niux','ack-delivery-1',2,'rejected')`), /UNIQUE/);
    });

    await t.test('410 cursor expiry is explicit and reset preserves local history; 404 is unsupported', async () => {
      const beforeHistory = (await db.prepare(`
        SELECT COUNT(*) AS n FROM band_feed_revisions WHERE site_id = ?
      `).bind(SITE_ID).first<{ n: number }>())?.n;
      upstream.setFeedStatus(410);
      const expired = await apiError(() => syncFeedChanges(env));
      assert.equal(expired.status, 410);
      assert.equal(expired.body.code, 'FEED_CURSOR_EXPIRED');
      assert.equal(expired.body.retryable, false);
      upstream.setFeedStatus(503);
      assert.equal((await apiError(() => syncFeedChanges(env))).body.code, 'FEED_HTTP_ERROR');
      const failed = await summary();
      assert.equal(failed.sync.hasMore, null);
      assert.equal(failed.sync.backlog, null);
      assert.match(failed.sync.reason!, /^FEED_CURSOR_EXPIRED:/);

      assert.deepEqual(await resetFeedCursor(env), { reset: true, preservedHistory: true });
      const cleared = await summary();
      assert.equal(cleared.sync.hasMore, null);
      assert.equal(cleared.sync.backlog, null);
      assert.match(cleared.sync.reason!, /已重置/);
      const reset = await db.prepare(`
        SELECT cursor, tenant_id, status FROM band_feed_sync_state WHERE site_id = ?
      `).bind(SITE_ID).first<{ cursor: string | null; tenant_id: string | null; status: string }>();
      assert.equal(reset?.cursor, null);
      assert.equal(reset?.tenant_id, TENANT_ID);
      assert.equal(reset?.status, 'never');
      assert.equal((await db.prepare(`
        SELECT COUNT(*) AS n FROM band_feed_revisions WHERE site_id = ?
      `).bind(SITE_ID).first<{ n: number }>())?.n, beforeHistory);

      upstream.setFeedStatus(404);
      const unsupported = await apiError(() => syncFeedChanges(env));
      assert.equal(unsupported.status, 503);
      assert.equal(unsupported.body.code, 'FEED_CHANGE_FEED_UNSUPPORTED');
      assert.equal(unsupported.body.retryable, false);
      assert.match((await summary()).sync.reason!, /^FEED_CHANGE_FEED_UNSUPPORTED:/);
      await assert.rejects(resetFeedCursor(env), /只有变更游标过期后才能重置/);

      upstream.setFeedStatus(null);
      const caughtUp = await syncFeedChanges(env, 10);
      assert.equal(caughtUp.hasMore, false);
      const replay = await summary();
      assert.equal(replay.sync.backlog, false);
      assert.equal(replay.sync.reason, null);
      assert.equal(replay.sync.lastError, null);
      assert.equal((await db.prepare(`
        SELECT COUNT(*) AS n FROM band_feed_revisions WHERE site_id = ?
      `).bind(SITE_ID).first<{ n: number }>())?.n, beforeHistory);
    });

    await t.test('cursor reset starts a new sync while a stale pre-reset request is still running', async () => {
      upstream.setFeedStatus(410);
      assert.equal((await apiError(() => syncFeedChanges(env))).status, 410);
      upstream.setFeedStatus(null);
      let start!: () => void;
      let release!: (value: Response) => void;
      const started = new Promise<void>(resolve => { start = resolve; });
      const delayed = new Promise<Response>(resolve => { release = resolve; });
      const oldEnv = { ...env, BAND_FEED: { fetch: async () => { start(); return delayed; } } as Fetcher };
      const oldResult = apiError(() => syncFeedChanges(oldEnv));
      await started;
      try {
        await resetFeedCursor(env);
        const replay = await syncFeedChanges(env, 10);
        assert.equal(replay.received, 45);
        assert.equal(replay.applied, 0);
      } finally {
        release(new Response(null, { status: 410 }));
      }
      assert.equal((await oldResult).status, 410);
      const fresh = await summary();
      assert.equal(fresh.sync.status, 'ok');
      assert.equal(fresh.sync.hasMore, false);
      assert.equal(fresh.sync.reason, null);
    });

    async function confirmAck(deliveryId: string, outcome: string, overrides = {}, role = 'admin') {
      const { revision, changeSeq } = (await resultRow(db, deliveryId))!;
      const url = new URL('https://niux.example/api/admin/intelligence/ack');
      const request = new Request(url, {
        method: 'POST',
        headers: { Authorization: 'Bearer regression', 'Content-Type': 'application/json' },
        body: JSON.stringify({ deliveryId, revision, changeSeq, outcome, confirmed: true, ...overrides }),
      });
      const response = await confirmAckRoute({
        request, url, locals: { env, user: { id: 'operator', role, email: 'admin@example.invalid' } },
      } as Parameters<APIRoute>[0]);
      return { status: response.status, ...await response.json() as Record<string, unknown> };
    }
    async function review(deliveryId: string, action: string) {
      const { revision, changeSeq } = (await resultRow(db, deliveryId))!;
      return applyFeedAction(env, 'reviewer', actionRequest(deliveryId, action, revision, changeSeq));
    }
    const terminal = sqlite.prepare(`SELECT * FROM band_feed_ack_outbox
      WHERE site_id = 'niux' AND delivery_id = ? AND outcome != 'edited'`);
    await t.test('topic references require separate consent and never change citation evidence or ACKs', async () => {
      const id = 'delivery-43';
      const current = (await resultRow(db, id))!;
      const url = new URL('https://niux.example/api/admin/intelligence/geo-reference');
      const share = async (shared: boolean, overrides = {}, role = 'admin') => {
        const request = new Request(url, {
          method: 'POST', headers: { Origin: url.origin, 'Content-Type': 'application/json' },
          body: JSON.stringify({ deliveryId: id, revision: current.revision, changeSeq: current.changeSeq,
            confirmed: true, shared, ...overrides }),
        });
        const response = await referenceRoute({
          request, url, locals: { env, user: { id: 'operator', role } },
        } as Parameters<APIRoute>[0]);
        return response.status;
      };
      sqlite.exec(`INSERT INTO users(id, name, email) VALUES ('reader', 'Reader', 'reader@example.org')`);
      sqlite.prepare(`INSERT INTO geo_citation_checks
        (id,owner_id,domain,query_text,model_used,cited_urls_json,created_at)
        VALUES ('q1','reader','site.example','Best DNS hosting?','QA','[]',?),
               ('q2','reader','site.example','How to buy coffee?','QA','[]',?)`).run(recent, recent);
      const report = async (site = SITE_ID) => {
        const link = new URL('https://niux.example/api/geo/gaps?domain=site.example');
        const response = await gapRoute({ request: new Request(link), url: link, locals: {
          env: { ...env, BAND_FEED_SITE_ID: site }, user: { id: 'reader', role: 'user' },
        } } as Parameters<APIRoute>[0]);
        assert.equal(response.status, 200);
        return await response.json() as { questions: { queryText: string }[]; references: unknown[][]; summary: unknown };
      };
      const inbox = (await listFeedInbox(env, new URLSearchParams('status=all'))).items;
      assert.equal(inbox.find(i => i.deliveryId === 'delivery-42')?.geoSource, null);
      assert.equal(inbox.find(i => i.deliveryId === 'delivery-41')?.geoSource, null);
      assert.equal(await share(true), 409);
      await review(id, 'geo_candidate');
      await review(id, 'geo_approve');
      const before = await report();
      assert.deepEqual(before.references, [[], []]);
      assert.equal(await share(true, {}, 'user'), 403);
      assert.equal(await share(true, { confirmed: false }), 400);
      assert.equal(await share(true, { changeSeq: 1 }), 409);
      assert.equal(await share(true), 200);
      assert.equal(await share(true), 200);
      const visible = await report();
      assert.deepEqual(visible.summary, before.summary);
      assert.deepEqual(visible.questions, before.questions);
      assert.equal(visible.references.flat().length, 1);
      assert.deepEqual(visible.references[visible.questions.findIndex(q => q.queryText.includes('DNS'))],
        [{ title: 'DNS hosting guide', url: 'https://source.example/story', publishedAt: recent }]);
      assert.deepEqual((await report('other-site')).references, [[], []]);
      sqlite.exec('UPDATE band_feed_sync_state SET has_more = 1');
      assert.deepEqual((await report()).references, [[], []]);
      sqlite.exec('UPDATE band_feed_sync_state SET has_more = 0');
      assert.equal(await share(false), 200);
      assert.deepEqual((await report()).references, [[], []]);
      assert.equal(sqlite.prepare(`SELECT count(*) n FROM audit_logs WHERE action LIKE 'geo_reference_%'`).get()!.n, 2);
      assert.equal(terminal.get(id), undefined);
      assert.equal(await share(true), 200);
      sqlite.prepare(`UPDATE band_feed_inbox SET lifecycle = 'withdrawn' WHERE delivery_id = ?`).run(id);
      assert.deepEqual((await report()).references, [[], []]);
      const prior = changes[42];
      changes.push({ ...prior, changeId: 'b'.repeat(32), revision: 2, delivery: { ...prior.delivery, revision: 2 } });
      await syncFeedChanges(env);
      assert.equal(await share(true), 409);
      await review(id, 'geo_candidate');
      await review(id, 'geo_approve');
      assert.deepEqual((await report()).references, [[], []]);
    });
    await t.test('only a separate admin confirmation queues adoption; concurrent replays preserve audit and retries', async () => {
      const id = 'delivery-45';
      const before = upstream.ackRequests.length;
      await review(id, 'geo_candidate');
      assert.equal((await confirmAck(id, 'adopted')).code, 'ACK_REVIEW_REQUIRED');
      assert.deepEqual(await review(id, 'geo_approve'), {
        deliveryId: id, newsStatus: 'pending', geoStatus: 'approved', lifecycle: 'active',
      });
      const snapshot = (await resultRow(db, id))!;
      assert.equal((await confirmAck(id, 'adopted', {}, 'user')).status, 403);
      assert.equal((await confirmAck(id, 'adopted', { confirmed: false })).status, 400);
      assert.equal((await confirmAck(id, 'adopted', { confirmed: undefined })).status, 400);
      assert.equal((await confirmAck(id, 'merged')).status, 400);
      assert.equal((await confirmAck(id, 'adopted', { changeSeq: snapshot.changeSeq + 1 })).code, 'DELIVERY_CHANGED');
      assert.equal((await confirmAck(id, 'adopted', { revision: 2 })).code, 'DELIVERY_CHANGED');
      assert.equal(terminal.get(id), undefined);
      const results = await Promise.all([confirmAck(id, 'adopted'), confirmAck(id, 'adopted')]);
      assert.deepEqual(results.map(r => r.deduplicated).sort(), [false, true]);
      assert.ok(results.every(r => r.status === 200 && r.ackStatus === 'pending' && r.ackOutcome === 'adopted'));
      assert.equal(upstream.ackRequests.length, before);
      assert.deepEqual(await resultRow(db, id), snapshot);
      assert.equal(sqlite.prepare(`SELECT count(*) n FROM audit_logs
        WHERE action = 'feed_ack_confirm' AND operator = 'operator'`).get()!.n, 1);
      const outboxId = String(terminal.get(id)!.id);
      upstream.queueAckStatuses(503, 200);
      assert.equal((await dispatchPendingFeedAcks(env, 1, outboxId)).failed, 1);
      const failed = terminal.get(id)!;
      assert.equal((await confirmAck(id, 'adopted')).ackStatus, 'failed');
      assert.deepEqual(terminal.get(id), failed);
      await retryFeedAcks(env, outboxId);
      assert.equal((await dispatchPendingFeedAcks(env, 1, outboxId)).sent, 1);
      assert.deepEqual(upstream.ackRequests.at(-1), {
        path: `/v1/deliveries/${id}/ack`, body: { outcome: 'adopted', revision: 1 },
      });
      assert.equal((await confirmAck(id, 'adopted')).ackStatus, 'sent');
    });

    await t.test('rejection requires both reviews and a separate confirmation; terminal decisions span revisions', async () => {
      const id = 'delivery-44';
      const before = upstream.ackRequests.length;
      assert.equal((await confirmAck('delivery-1', 'rejected')).code, 'ACK_REVIEW_REQUIRED');
      await review(id, 'geo_reject');
      assert.equal((await confirmAck(id, 'rejected')).code, 'ACK_REVIEW_REQUIRED');
      await review(id, 'ignore');
      assert.equal(terminal.get(id), undefined);
      assert.equal((await confirmAck(id, 'rejected')).ackOutcome, 'rejected');
      assert.equal(upstream.ackRequests.length, before);
      const first = terminal.get(id)!;
      const revision = 2;
      const change = changes[43];
      changes.push({ ...change, changeId: 'a'.repeat(32), revision, delivery: { ...change.delivery, revision } });
      await syncFeedChanges(env);
      await review(id, 'ignore');
      await review(id, 'geo_reject');
      const replay = await confirmAck(id, 'rejected');
      assert.equal(replay.deduplicated, true);
      assert.equal(replay.ackRevision, 1);
      await review(id, 'geo_candidate');
      await review(id, 'geo_approve');
      const conflict = await confirmAck(id, 'adopted');
      assert.equal(conflict.status, 409);
      assert.equal(conflict.code, 'TERMINAL_ACK_CONFLICT');
      const item = (await listFeedInbox(env, new URLSearchParams('status=all'))).items[0];
      assert.equal(item.revision, 2);
      assert.equal(item.ackOutcome, 'rejected');
      assert.equal(item.ackRevision, 1);
      assert.deepEqual(terminal.get(id), first);
      assert.equal((await dispatchPendingFeedAcks(env, 1, String(first.id))).sent, 1);
      assert.deepEqual(upstream.ackRequests.at(-1)?.body, { outcome: 'rejected', revision: 1 });
      sqlite.prepare(`UPDATE band_feed_inbox SET lifecycle = 'withdrawn' WHERE delivery_id = ?`).run(id);
      assert.equal((await confirmAck(id, 'adopted')).code, 'DELIVERY_WITHDRAWN');
    });
  } finally {
    sqlite.close();
  }
});
