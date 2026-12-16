// From the repository root (with pipefail):
// node_modules/.bin/esbuild scripts/verify-geo-publish.ts --bundle --platform=node --format=cjs | node -
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { after, before, beforeEach, test } from 'node:test';
import type { GeoCreditLedgerEntry, GeoHostedAsset, User, UserGeoWallet } from '../src/types';
import { resetConfigMemo } from '../src/lib/server/store';
import { POST } from '../src/pages/api/geo/assets';

const { Miniflare } = createRequire(`${process.cwd()}/package.json`)('miniflare') as typeof import('miniflare');
const mf = new Miniflare({
  host: '127.0.0.1', port: 0, modules: true, d1Databases: ['DB'], d1Persist: false,
  script: 'export default { fetch() { return new Response(null, { status: 404 }); } };',
});
const domain = 'publish.niux.com';
const user: User = { id: 'publisher', name: 'Publisher', email: 'publisher@example.invalid', role: 'user', plan: 'pro' };
let db: D1Database;

after(() => mf.dispose());
before(async () => {
  db = await mf.getD1Database('DB') as unknown as D1Database;
  // SQLite parses the repository DDL only. All requests and assertions run against D1.
  const schema = new DatabaseSync(':memory:');
  try {
    schema.exec(readFileSync('db/schema.sql', 'utf8'));
    const ddl = schema.prepare(`SELECT sql FROM sqlite_master WHERE sql IS NOT NULL
      AND tbl_name IN ('users','domains','registrations','system_settings','geo_credit_ledger',
                       'geo_hosted_assets','audit_logs','geo_audits') ORDER BY rowid`).all();
    await db.batch(ddl.map(row => db.prepare(String(row.sql))));
  } finally {
    schema.close();
  }
});

beforeEach(async () => {
  resetConfigMemo();
  await db.batch([
    ...['audit_logs', 'geo_credit_ledger', 'geo_hosted_assets', 'registrations', 'domains', 'users']
      .map(table => db.prepare(`DELETE FROM ${table}`)),
    db.prepare(`INSERT INTO users (id,name,email,plan,geo_plan,geo_credits,geo_permanent_credits)
      VALUES (?,?,?,'pro','pro',2,18)`).bind(user.id, user.name, user.email),
    db.prepare(`INSERT INTO domains (id,name,full_address,owner_id,status,allow_registration,expiry_date)
      VALUES ('d','publish',?,?,'sold',0,date('now','+1 year'))`).bind(domain, user.id),
    db.prepare(`INSERT INTO registrations (id,domain_id,domain_name,owner_id,registrant_name,registrant_email,
      initial_record_value,status,expires_at) VALUES ('reg','d',?,?,?,?,'example.invalid','active',datetime('now','+1 year'))`)
      .bind(domain, user.id, user.name, user.email),
  ]);
});

// A supplied robots file needs neither a live probe nor an AI service.
function payload(operationId = 'publish-0001', expectedVersion = 0, content = 'first') {
  return { action: 'publish', domain, operationId, expectedVersion, selectedAssets: ['robots'],
    bundle: { robotsTxt: `User-agent: *\nDisallow: /${content}\n` } };
}

interface Receipt {
  ok: boolean;
  operationId: string;
  replayed: boolean;
  wallet: UserGeoWallet;
  ledgerEntry: GeoCreditLedgerEntry;
  asset: GeoHostedAsset;
  code?: string;
  error?: string;
}

async function publish(body: object, DB = db) {
  const url = new URL('https://niux.com/api/geo/assets');
  const response = await POST({
    request: new Request(url, {
      method: 'POST', headers: { Origin: url.origin, 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    url, params: {}, clientAddress: '203.0.113.10',
    locals: { user, lang: 'zh', origin: url.origin, env: { DB } },
  } as Parameters<typeof POST>[0]);
  return { status: response.status, body: await response.json() as Receipt };
}

// Keep the original D1 statement objects and transaction boundary, even on faults.
function interceptBatch(batch: D1Database['batch']): D1Database {
  return { prepare: (sql: string) => db.prepare(sql), batch } as D1Database;
}

async function state() {
  const [wallet, ledger, assets, audits] = await db.batch([
    db.prepare('SELECT geo_credits, geo_permanent_credits FROM users WHERE id = ?').bind(user.id),
    db.prepare('SELECT * FROM geo_credit_ledger ORDER BY rowid'),
    db.prepare('SELECT * FROM geo_hosted_assets ORDER BY rowid'),
    db.prepare('SELECT * FROM audit_logs ORDER BY rowid'),
  ]);
  return { wallet: wallet.results, ledger: ledger.results, assets: assets.results, audits: audits.results };
}

type Result = Awaited<ReturnType<typeof publish>>;
type Payload = ReturnType<typeof payload>;

async function checkPublished(result: Result, request: Payload, replayed = false) {
  const { body } = result;
  assert.equal(result.status, 200, JSON.stringify(body));
  const version = request.expectedVersion + 1;
  const total = 20 - 5 * version;
  assert.equal(body.ok, true);
  assert.equal(body.operationId, request.operationId);
  assert.equal(body.replayed, replayed);
  assert.equal(body.asset.version, version);
  assert.equal(body.asset.robotsTxt, request.bundle.robotsTxt);
  assert.deepEqual([body.wallet.monthlyPoints, body.wallet.permanentPoints, body.wallet.totalPoints], [0, total, total]);
  const s = await state();
  assert.deepEqual(s.wallet, [{ geo_credits: 0, geo_permanent_credits: total }]);
  assert.equal(s.ledger.length, version);
  assert.equal(s.audits.length, version);
  for (const [i, row] of s.ledger.entries()) {
    assert.deepEqual([row.user_id, row.domain, row.action, row.delta, row.bucket, row.balance_after],
      [user.id, domain, 'edgePublish', -5, i === 0 ? 'mixed' : 'permanent', 15 - 5 * i]);
    assert.equal(s.audits[i].status, 'success');
  }
  const entry = s.ledger[version - 1];
  assert.deepEqual(body.ledgerEntry, { id: entry.id, userId: user.id, action: 'edgePublish', delta: -5,
    balanceAfter: total, bucket: entry.bucket, domain, detail: entry.detail, createdAt: entry.created_at });
  assert.equal(s.assets.length, 1);
  const asset = s.assets[0];
  assert.deepEqual([asset.id, asset.owner_id, asset.domain, asset.is_active, asset.version, asset.robots_txt],
    [body.asset.id, user.id, domain, 1, version, request.bundle.robotsTxt]);
  return s;
}

function conflict(result: Result) {
  assert.equal(result.status, 409);
  assert.equal(result.body.code, 'PUBLISH_CONFLICT');
}

// Both requests must complete preflight before either gets to commit.
async function race(a: Payload, b: Payload) {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    release();
  }, 3000);
  let arrivals = 0;
  const binding = interceptBatch(async statements => {
    if (++arrivals === 2) release();
    await gate;
    return db.batch(statements);
  });
  try {
    const results = await Promise.all([publish(a, binding), publish(b, binding)]);
    assert.equal(timedOut, false, 'requests did not reach the batch barrier together');
    assert.equal(arrivals, 2, JSON.stringify(results));
    return results;
  } finally {
    clearTimeout(timer);
    release();
  }
}

test('same operation races: one mixed debit, one version, identical receipts', async () => {
  const request = payload();
  const results = await race(request, request);
  const original = results.find(r => !r.body.replayed)!;
  const replay = results.find(r => r.body.replayed)!;
  assert.ok(original && replay, JSON.stringify(results));
  await checkPublished(original, request);
  await checkPublished(replay, request, true);
  assert.deepEqual(replay.body.ledgerEntry, original.body.ledgerEntry);
});

test('changing only content under a committed operation ID conflicts', async () => {
  const request = payload();
  const before = await checkPublished(await publish(request), request);
  conflict(await publish(payload(request.operationId, 0, 'other')));
  assert.deepEqual(await state(), before);
});

test('different payloads racing under one ID cannot share a successful receipt', async () => {
  const requests = [payload(), payload('publish-0001', 0, 'other')];
  const results = await race(requests[0], requests[1]);
  const win = results[0].status === 200 ? 0 : 1;
  conflict(results[1 - win]);
  await checkPublished(results[win], requests[win]);
});

test('competing edits of v1 produce exactly one v2 and reject stale retries', async () => {
  const first = await checkPublished(await publish(payload()), payload());
  const a = payload('publish-0002', 1, 'left');
  const b = payload('publish-0003', 1, 'right');
  const results = await race(a, b);
  const win = results[0].status === 200 ? 0 : 1;
  conflict(results[1 - win]);
  const second = await checkPublished(results[win], [a, b][win]);
  assert.deepEqual(second.ledger[0], first.ledger[0]);
  assert.equal(second.assets[0].id, first.assets[0].id);
  conflict(await publish([a, b][1 - win]));
  // Replaying the successful v1 must not present v2 as its own content.
  conflict(await publish(payload()));
  assert.deepEqual(await state(), second);
});

for (const [event, sql, status] of [
  ['release', "UPDATE domains SET owner_id = NULL, status = 'available'", 403],
  ['registration expiry', "UPDATE registrations SET expires_at = datetime('now','-1 day')", 403],
  ['registration suspension', "UPDATE registrations SET status = 'suspended'", 403],
  ['new registration for same owner', "UPDATE registrations SET id = 'replacement'", 409],
] as const) {
  test(`${event} between preflight and commit prevents debit and overwrite`, async () => {
    const before = await checkPublished(await publish(payload()), payload());
    let changed = 0;
    const binding = interceptBatch(async statements => {
      changed += (await db.prepare(sql).run()).meta.changes;
      return db.batch(statements);
    });
    const result = await publish(payload('publish-0002', 1, 'blocked'), binding);
    assert.equal(changed, 1);
    assert.deepEqual(await state(), before);
    assert.equal(result.status, status);
    if (status === 409) conflict(result);
  });
}

test('lost batch response after commit recovers the original receipt, including on retry', async () => {
  const request = payload();
  let lost = 0;
  const binding = interceptBatch(async statements => {
    await db.batch(statements);
    lost++;
    throw new Error('injected response loss after D1 commit');
  });
  const recovered = await publish(request, binding);
  assert.equal(lost, 1);
  const before = await checkPublished(recovered, request, true);
  const retry = await publish(request);
  await checkPublished(retry, request, true);
  assert.deepEqual(retry.body.ledgerEntry, recovered.body.ledgerEntry);
  assert.deepEqual(await state(), before);
});

for (const fault of ["ABORT, 'injected SQL failure'", 'IGNORE']) {
  for (const target of ['INSERT ON geo_credit_ledger', 'UPDATE ON users', 'INSERT ON geo_hosted_assets',
    'UPDATE ON geo_hosted_assets', 'INSERT ON audit_logs']) {
    test(`${fault}: ${target} leaves no partial charge, asset or receipt`, async () => {
      const update = target === 'UPDATE ON geo_hosted_assets';
      if (update) await checkPublished(await publish(payload()), payload());
      const before = await state();
      const request = payload('publish-0002', update ? 1 : 0, 'blocked');
      await db.prepare(`CREATE TRIGGER fault BEFORE ${target} BEGIN SELECT RAISE(${fault}); END`).run();
      let result: Result;
      try {
        result = await publish(request);
      } finally {
        await db.prepare('DROP TRIGGER fault').run();
      }
      const afterFault = await state();
      const retry = await publish(request);
      const describe = (r: Result) => `${r.status} ${r.body.code ?? ''}`;
      assert.deepEqual(afterFault, before, `fault: ${describe(result)}, retry: ${describe(retry)}; ` +
        `wallet=${JSON.stringify(afterFault.wallet)}, ledger=${afterFault.ledger.length}, ` +
        `versions=${JSON.stringify(afterFault.assets.map(a => a.version))}, audits=${afterFault.audits.length}`);
      if (result.status === 409) conflict(result);
      else {
        assert.equal(result.status, 503);
        assert.equal(result.body.code, 'PUBLISH_UNCONFIRMED');
      }
      await checkPublished(retry, request);
    });
  }
}

test('an oversized generated schema fails before the batch and costs nothing', async () => {
  const before = await state();
  let batches = 0;
  const binding = interceptBatch(async statements => {
    batches++;
    return db.batch(statements);
  });
  const result = await publish({ ...payload(), selectedAssets: ['schema'], siteTitle: 'Local test',
    description: 'x'.repeat(17000) }, binding);
  assert.equal(result.status, 400);
  assert.match(result.body.error ?? '', /Schema JSON-LD.*32KB/);
  assert.equal(batches, 0);
  assert.deepEqual(await state(), before);
});

test('generation exception before publish does not debit or advance the asset', async () => {
  const before = await checkPublished(await publish(payload()), payload());
  // A malformed description from D1 breaks the local fallback generator, without a network probe.
  await db.prepare("UPDATE domains SET description = CAST('bad data' AS BLOB)").run();
  const result = await publish(payload('publish-0002', 1, 'unpublished'));
  assert.deepEqual(await state(), before);
  assert.equal(result.status, 503);
  assert.match(result.body.error ?? '', /生成配置失败/);
  assert.notEqual(result.body.code, 'PUBLISH_UNCONFIRMED');
});
