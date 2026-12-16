// From the repo root (Node 22.13+), with pipefail enabled:
// node_modules/.bin/esbuild scripts/verify-geo-failures.ts --bundle --platform=node --format=esm | node --input-type=module
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, beforeEach, test } from 'node:test';
import type { APIContext, APIRoute } from 'astro';
import { resetConfigMemo, ServerStore } from '../src/lib/server/store';
import { POST as audit } from '../src/pages/api/geo/audit';
import { POST as push } from '../src/pages/api/geo/push';
import { POST as visibility } from '../src/pages/api/geo/visibility-check';

const domain = 'geo.niux.com';
const user = { id: 'geo-failures', name: 'GEO Test', plan: 'pro', role: 'user' } as const;
const target = { targetUrl: `https://${domain}/` };
const question = { domain, queries: ['Which DNS services are available?'] };
const schema = readFileSync('db/schema.sql', 'utf8');
const realFetch = globalThis.fetch;
let sqlite: DatabaseSync;
let env: CloudflareEnv;
let requests: string[];
let respond: (url: URL) => Response;

// Execute the production statements, including changes(), RETURNING and transactional batches.
function database(sqlite: DatabaseSync): D1Database {
  const total = sqlite.prepare('SELECT total_changes() AS n');
  const changes = () => Number(total.get()!.n);
  const prepare = (sql: string, args: SQLInputValue[] = []) => {
    const stmt = sqlite.prepare(sql);
    const execute = () => {
      const before = changes();
      const results = stmt.all(...args);
      return { success: true, results, meta: { changes: changes() - before } };
    };
    return {
      bind: (...values: SQLInputValue[]) => prepare(sql, values),
      first: async () => stmt.get(...args) ?? null,
      all: async () => execute(),
      run: async () => execute(),
      execute,
    };
  };
  return {
    prepare,
    async batch(statements: ReturnType<typeof prepare>[]) {
      sqlite.exec('BEGIN');
      try {
        const rows = statements.map(s => s.execute());
        sqlite.exec('COMMIT');
        return rows;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  } as unknown as D1Database;
}

beforeEach(() => {
  resetConfigMemo();
  sqlite = new DatabaseSync(':memory:');
  sqlite.exec(schema);
  sqlite.prepare(`INSERT INTO users (id, name, email, plan, geo_plan, geo_credits, geo_permanent_credits)
    VALUES (?, ?, 'geo@example.invalid', 'pro', 'pro', 1, 10)`).run(user.id, user.name);
  sqlite.prepare(`INSERT INTO domains (id, name, full_address, owner_id) VALUES ('geo', 'geo', ?, ?)`)
    .run(domain, user.id);
  env = { DB: database(sqlite), BAND_FEED_TOKEN: 'local-test-only', BAND_FEED_BASE_URL: 'https://feed.example' };
  requests = [];
  respond = () => new Response('Not found', { status: 404 });
  globalThis.fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    requests.push(url.hostname);
    return respond(url);
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
  resetConfigMemo();
  sqlite.close();
});

async function post(route: APIRoute, body: unknown, status: number, admin = false) {
  const url = new URL(`https://niux.com/api/geo/${route === audit ? 'audit' : route === push ? 'push' : 'visibility-check'}`);
  const request = new Request(url, {
    method: 'POST',
    headers: { Origin: url.origin, 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const response = await route({
    request, url, locals: { env, origin: url.origin, user: admin ? { ...user, role: 'admin' } : user },
  } as APIContext);
  const data = await response.json() as any;
  assert.equal(response.status, status, `${url.pathname}: ${data.error || response.status}`);
  return data;
}

function checkBalance(monthly: number, permanent: number, deltas: number[]) {
  const row = sqlite.prepare('SELECT geo_credits, geo_permanent_credits FROM users WHERE id = ?').get(user.id)!;
  assert.deepEqual([row.geo_credits, row.geo_permanent_credits], [monthly, permanent]);
  const ledger = sqlite.prepare('SELECT id, delta FROM geo_credit_ledger WHERE user_id = ? ORDER BY rowid').all(user.id);
  assert.deepEqual(ledger.map(entry => entry.delta), deltas);
  return ledger;
}

function checkRefund(data: any, cost: number) {
  const [spent, returned] = checkBalance(1, 10, [-cost, cost]);
  assert.equal(data.spendId, spent.id);
  assert.equal(data.refunded, true);
  assert.equal(data.refundedPoints, cost);
  assert.equal(data.ledgerEntry.id, returned.id);
  assert.equal(data.wallet.monthlyPoints, 1);
  assert.equal(data.wallet.permanentPoints, 10);
}

test('Malformed fields and oversized batches fail before probes, model calls and billing', async () => {
  for (const route of [audit, push, visibility]) {
    for (const body of [null, [], 'invalid']) await post(route, body, 400);
  }
  for (const fields of [{ targetUrl: {} }, { mode: 'other' }, { demoSelfCheck: 'false' }, { adminDiagnostic: 1 }]) {
    await post(audit, { ...target, ...fields }, 400);
  }
  await post(audit, { ...target, adminDiagnostic: true }, 403);
  for (const fields of [{ domain: 5 }, { channel: null }, { indexNowKey: {} }, { baiduToken: 123456 },
    { urls: {} }, { urls: [target.targetUrl, null] }, { urls: Array(21).fill(target.targetUrl) }]) {
    await post(push, { domain, channel: 'sitemap', ...fields }, 400);
  }
  for (const fields of [{ domain: {} }, { brandName: 123 }, { aliases: [true] }, { aliases: 'alias' },
    { queries: ['Valid question?', {}] }, { queries: ['x'.repeat(241)] }, { queries: Array(4).fill('Question?') }]) {
    await post(visibility, { ...question, ...fields }, 400);
  }
  assert.deepEqual(requests, []);
  checkBalance(1, 10, []);
});

test('Unreadable hosted assets and missing gateway configuration never start a paid action', async () => {
  sqlite.prepare(`INSERT INTO geo_hosted_assets
    (id, domain, owner_id, llms_txt, llms_full_txt, robots_txt, schema_json_ld, sitemap_xml, indexnow_key, crawler_policy_json)
    VALUES ('broken', ?, ?, '', '', '', '', '', '', '{')`).run(domain, user.id);
  await post(audit, target, 503);
  await post(push, { domain, channel: 'sitemap' }, 503);
  delete env.BAND_FEED_TOKEN;
  const missing = await post(visibility, question, 503);
  assert.equal(missing.code, 'BAND_FEED_UNCONFIGURED');
  assert.deepEqual(requests, []);
  checkBalance(1, 10, []);
});

for (const reason of ["ABORT, 'audit not saved'", 'IGNORE']) {
  test(`Audit write rejected (${reason}) cannot fall back to memory or keep a charge`, async () => {
    sqlite.exec(`CREATE TRIGGER fail_audit BEFORE INSERT ON geo_audits BEGIN SELECT RAISE(${reason}); END`);
    const data = await post(audit, target, 500);
    assert.equal(data.code, 'GEO_AUDIT_SAVE_FAILED');
    assert.equal(requests.length, 4);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM geo_audits').get()!.n, 0);
    assert.deepEqual(await ServerStore.getGeoAudits({}, { ownerId: user.id }), []);
    checkRefund(data, 2);
  });
}

test('Free admin diagnostic with a failed write creates no charge or refund', async () => {
  sqlite.exec('CREATE TRIGGER fail_audit BEFORE INSERT ON geo_audits BEGIN SELECT RAISE(IGNORE); END');
  const data = await post(audit, { ...target, adminDiagnostic: true }, 500, true);
  assert.equal(data.refunded, false);
  assert.equal(data.refundedPoints, 0);
  checkBalance(1, 10, []);
});

test('A saved audit is still returned when optional history and logging fail', async (t) => {
  t.mock.method(ServerStore, 'getGeoAudits', async () => { throw new Error('history unavailable'); });
  t.mock.method(ServerStore, 'logAudit', async () => { throw new Error('log unavailable'); });
  const data = await post(audit, target, 200);
  assert.equal(data.ok, true);
  assert.equal(data.baselineAudit.id, data.audit.id);
  assert.equal(sqlite.prepare('SELECT id FROM geo_audits').get()!.id, data.audit.id);
  checkBalance(0, 9, [-2]);
});

test('A committed audit with a lost write receipt is returned without refunding', async (t) => {
  const save = ServerStore.saveGeoAudit.bind(ServerStore);
  t.mock.method(ServerStore, 'saveGeoAudit', async (...args: Parameters<typeof save>) => {
    await save(...args);
    throw new Error('lost write receipt');
  });
  const data = await post(audit, target, 200);
  assert.equal(data.audit.id, sqlite.prepare('SELECT id FROM geo_audits').get()!.id);
  checkBalance(0, 9, [-2]);
});

test('An unknown write outcome is reported for review instead of issuing a speculative refund', async () => {
  sqlite.exec('DROP TABLE geo_audits');
  const data = await post(audit, target, 503);
  const [spent] = checkBalance(0, 9, [-2]);
  assert.equal(data.code, 'GEO_RESULT_UNCONFIRMED');
  assert.equal(data.spendId, spent.id);
  assert.equal(data.refundPending, true);
  assert.equal(data.refunded, false);
});

test('IndexNow verification failure does not submit, debit or refund', async () => {
  const data = await post(push, { domain, indexNowKey: 'test-key' }, 422);
  assert.equal(data.code, 'INDEXNOW_KEY_UNVERIFIED');
  assert.deepEqual(requests, [domain]);
  checkBalance(1, 10, []);
});

test('A failed push keeps the channel receipt and restores both balances without resubmitting', async () => {
  respond = url => url.hostname === domain
    ? new Response('test-key', { headers: { 'content-type': 'text/plain' } })
    : new Response('upstream error', { status: 503 });
  const data = await post(push, { domain, indexNowKey: 'test-key' }, 200);
  assert.equal(data.log.status, 'failed');
  assert.equal(data.log.httpStatus, 503);
  assert.deepEqual(requests, [domain, 'api.indexnow.org']);
  assert.equal(sqlite.prepare('SELECT credits_spent FROM geo_push_logs').get()!.credits_spent, 0);
  checkRefund(data, 2);
});

test('A delivered push is not retried or refunded when history fails', async (t) => {
  respond = () => new Response('accepted');
  t.mock.method(ServerStore, 'saveGeoPushLog', async () => { throw new Error('log unavailable'); });
  const data = await post(push, { domain, channel: 'baidu', baiduToken: 'local-only' }, 200);
  assert.equal(data.log.status, 'delivered');
  assert.equal(data.log.creditsSpent, 2);
  assert.deepEqual(requests, ['data.zz.baidu.com']);
  checkBalance(0, 9, [-2]);
});

test('Failed push with an unavailable refund ledger reports the original spend for review', async () => {
  sqlite.exec(`CREATE TRIGGER block_refund BEFORE INSERT ON geo_credit_ledger
    WHEN NEW.action = 'credit_refund' BEGIN SELECT RAISE(ABORT, 'refund failed'); END`);
  const data = await post(push, { domain, channel: 'baidu', baiduToken: 'local-only' }, 200);
  const [spent] = checkBalance(0, 9, [-2]);
  assert.equal(data.spendId, spent.id);
  assert.equal(data.refunded, false);
  assert.equal(data.refundPending, true);
  assert.equal(data.log.creditsSpent, 2);
  assert.deepEqual(requests, ['data.zz.baidu.com']);
});

const answer = () => Response.json({ choices: [{ message: { content: 'Test response' } }] });

test('Citation batch failure leaves no partial records and refunds one mixed spend', async () => {
  respond = answer;
  sqlite.exec(`CREATE TRIGGER fail_visibility BEFORE INSERT ON geo_citation_checks
    WHEN NEW.query_text = 'Second prompt' BEGIN SELECT RAISE(ABORT, 'write failed'); END`);
  const data = await post(visibility, { domain, queries: [...question.queries, 'Second prompt'] }, 500);
  assert.equal(requests.length, 2);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM geo_citation_checks').get()!.n, 0);
  checkRefund(data, 4);
});

test('A lost citation batch receipt is reconciled without repeating prompts or refunding', async (t) => {
  respond = answer;
  const save = ServerStore.saveGeoCitationChecks.bind(ServerStore);
  t.mock.method(ServerStore, 'saveGeoCitationChecks', async (...args: Parameters<typeof save>) => {
    await save(...args);
    throw new Error('lost batch receipt');
  });
  const data = await post(visibility, { domain, queries: [...question.queries, 'Second prompt'] }, 200);
  assert.equal(requests.length, 2);
  assert.equal(data.results.length, 2);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM geo_citation_checks').get()!.n, 2);
  checkBalance(0, 7, [-4]);
});

test('Saved partial visibility results stay billed once even if reading history fails', async (t) => {
  respond = () => requests.length === 1 ? answer() : new Response('unavailable', { status: 502 });
  t.mock.method(ServerStore, 'getGeoCitationChecks', async () => { throw new Error('history unavailable'); });
  const data = await post(visibility, { domain, queries: [...question.queries, 'Another question?'] }, 200);
  assert.equal(data.results.length, 1);
  assert.equal(data.failedQueries.length, 1);
  assert.deepEqual(data.history, data.results);
  assert.equal(sqlite.prepare('SELECT credits_spent FROM geo_citation_checks').get()!.credits_spent, 4);
  checkBalance(0, 7, [-4]);
});

test('A lost refund receipt is pending, never retried or represented as a confirmed refund', async (t) => {
  const refund = ServerStore.refundGeoCredits.bind(ServerStore);
  const attempt = t.mock.method(ServerStore, 'refundGeoCredits', async (...args: Parameters<typeof refund>) => {
    await refund(...args);
    throw new Error('receipt unavailable');
  });
  respond = () => new Response('unavailable', { status: 502 });
  const data = await post(visibility, question, 502);
  const [spent] = checkBalance(1, 10, [-4, 4]);
  assert.equal(attempt.mock.callCount(), 1);
  assert.equal(data.spendId, spent.id);
  assert.equal(data.refundPending, true);
  assert.equal(data.refunded, false);
  assert.equal(data.refundedPoints, 0);
});
