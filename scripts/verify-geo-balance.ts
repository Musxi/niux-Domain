// Run from the repo root with pipefail:
// node_modules/.bin/esbuild scripts/verify-geo-balance.ts --bundle --platform=node --format=cjs | node -
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { User } from '../src/types';
import { DEFAULT_GEO_CONFIG } from '../src/lib/geo/registry';
import { resetConfigMemo, ServerStore } from '../src/lib/server/store';
import { PUT as updateUser } from '../src/pages/api/users';

// Use Wrangler's local D1 runtime. Keep its native worker and dependencies out of the bundle.
const { Miniflare } = createRequire(`${process.cwd()}/package.json`)('miniflare') as typeof import('miniflare');
const mf = new Miniflare({
  host: '127.0.0.1', port: 0, modules: true, d1Databases: ['DB'], d1Persist: false,
  script: 'export default { fetch() { return new Response(null, { status: 404 }); } };',
});
const user: User = { id: 'balance', name: 'Test', email: 'balance@example.invalid', role: 'user', plan: 'free' };
const env: CloudflareEnv = {};
let db: D1Database;
const claim = () => ServerStore.claimFreeMonthlyGeoCredits(env, user);
const buy = () => ServerStore.purchaseGeoCreditPack(env, user, 'pack_starter');
const upgrade = (tier = 'pro') => ServerStore.upgradeGeoTier(env, user, tier);
const adjust = (delta: number, bucket: 'monthly' | 'permanent' = 'permanent') =>
  ServerStore.adminAdjustGeoCredits(env, 'operator', { userId: user.id, delta, bucket, reason: 'balance regression' });

async function initialize() {
  db = await mf.getD1Database('DB') as unknown as D1Database;
  env.DB = db;
  // Parse actual schema statements with SQLite instead of splitting multiline SQL on semicolons.
  const schema = new DatabaseSync(':memory:');
  try {
    schema.exec(readFileSync('db/schema.sql', 'utf8'));
    const ddl = schema.prepare(`SELECT sql FROM sqlite_master WHERE sql IS NOT NULL
      AND tbl_name IN ('users','domain_orders','geo_credit_ledger','system_settings','audit_logs','geo_hosted_assets')
      ORDER BY rowid`).all();
    await db.batch(ddl.map(row => db.prepare(String(row.sql))));
  } finally {
    schema.close();
  }
}
async function reset() {
  resetConfigMemo();
  await db.batch([
    db.prepare('DELETE FROM geo_credit_ledger'),
    db.prepare('DELETE FROM domain_orders'),
    db.prepare('DELETE FROM users'),
    db.prepare(`INSERT INTO users (id, name, email, geo_credits, geo_permanent_credits)
                VALUES (?, ?, ?, 43, 7)`).bind(user.id, user.name, user.email),
  ]);
}

interface BalanceState {
  plan: string;
  geo_plan: string;
  geo_credits: number;
  geo_permanent_credits: number;
  geo_last_free_claim: string | null;
  orders: number;
  entries: number;
}

const state = () => db.prepare(`SELECT plan, geo_plan, geo_credits, geo_permanent_credits, geo_last_free_claim,
  (SELECT COUNT(*) FROM domain_orders) AS orders, (SELECT COUNT(*) FROM geo_credit_ledger) AS entries
  FROM users WHERE id = ?`).bind(user.id).first<BalanceState>();

async function checkLedger(expected: number) {
  const rows = (await db.prepare('SELECT delta, balance_after FROM geo_credit_ledger ORDER BY rowid')
    .all<{ delta: number; balance_after: number }>()).results;
  let total = 50;
  for (const row of rows) {
    total += row.delta;
    assert.equal(row.balance_after, total);
  }
  assert.equal(total, expected);
  assert.equal((await ServerStore.getUserGeoWallet(env, user)).totalPoints, total);
}

const cases: [string, () => Promise<void>][] = [];
function regression(name: string, run: () => Promise<void>) {
  cases.push([name, run]);
}

regression('parallel claims issue one capped monthly grant and mark exactly that month', async () => {
  const results = await Promise.all(Array.from({ length: 6 }, claim));
  const wins = results.filter(result => result.ok);
  assert.equal(wins.length, 1);
  const winner = wins[0];
  assert.ok(winner.ok);
  assert.equal(winner.granted, 7);
  assert.equal(winner.wallet.monthlyPoints, 50);
  assert.equal(winner.wallet.permanentPoints, 7);
  assert.equal(winner.wallet.lastFreeClaim, new Date().toISOString().slice(0, 7));
  assert.equal(winner.wallet.canClaimFreeThisMonth, false);
  assert.equal((await state())?.entries, 1);
  await checkLedger(57);
});

regression('a stale claim cannot move a newer month backwards; null is still unclaimed', async () => {
  const next = new Date();
  next.setUTCMonth(next.getUTCMonth() + 1, 1);
  await db.prepare('UPDATE users SET geo_last_free_claim = ?').bind(next.toISOString().slice(0, 7)).run();
  const before = await state();
  assert.equal((await claim()).ok, false);
  assert.deepEqual(await state(), before);
  await db.prepare('UPDATE users SET geo_last_free_claim = NULL').run();
  assert.ok((await claim()).ok);
  await checkLedger(57);
});

regression('unrepresentable totals reject the whole purchase, upgrade or adjustment', async () => {
  await db.prepare('UPDATE users SET geo_permanent_credits = ?').bind(Number.MAX_SAFE_INTEGER - 43).run();
  const before = await state();
  for (const action of [buy, upgrade, () => adjust(1)]) {
    await assert.rejects(async () => action());
    assert.deepEqual(await state(), before);
  }
});

regression('two independent purchases both settle and return their own balances', async () => {
  const receipts = await Promise.all([buy(), buy()]);
  assert.notEqual(receipts[0].order.id, receipts[1].order.id);
  assert.deepEqual(receipts.map(r => r.wallet.totalPoints).sort((a, b) => a - b), [250, 450]);
  for (const r of receipts) assert.equal(r.wallet.totalPoints, r.ledgerEntry.balanceAfter);
  assert.equal((await state())?.orders, 2);
  await checkLedger(450);
});

regression('concurrent upgrades including a legacy alias issue one order and grant', async () => {
  const results = await Promise.allSettled([upgrade(), upgrade('growth'), upgrade()]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  const row = await state();
  assert.equal(row?.plan, 'pro');
  assert.equal(row?.geo_plan, 'pro');
  assert.equal(row?.orders, 1);
  assert.equal(row?.entries, 1);
  await checkLedger(50 + DEFAULT_GEO_CONFIG.tiers.pro.monthlyPointsGrant);
  await db.prepare("UPDATE users SET geo_plan = 'growth'").run();
  await assert.rejects(upgrade('pro'), /无需重复/);
  assert.equal((await upgrade('free')).ledgerEntry.delta, 0);
  await assert.rejects(upgrade('free'), /免费基础版/);
  assert.equal((await state())?.orders, 2);
});

regression('parallel adjustments preserve other buckets and cannot overdraw', async () => {
  const additions = await Promise.all([adjust(3), adjust(3), adjust(4, 'monthly')]);
  for (const result of additions) {
    assert.ok(result.ok);
    assert.equal(result.wallet.totalPoints, result.ledgerEntry.balanceAfter);
  }
  const debits = await Promise.all([adjust(-10), adjust(-10)]);
  assert.equal(debits.filter(r => r.ok).length, 1);
  assert.equal((await adjust(1.5)).ok, false);
  const row = await state();
  assert.equal(row?.geo_credits, 47);
  assert.equal(row?.geo_permanent_credits, 3);
  assert.equal(row?.entries, 4);
  await checkLedger(50);
});

regression('mixed purchases, adjustments and claims preserve both buckets and every receipt', async () => {
  const results = await Promise.all([claim(), buy(), adjust(3), adjust(-4, 'monthly')]);
  const grant = results[0];
  assert.ok(grant.ok);
  assert.ok([7, 11].includes(grant.granted));
  for (const r of results) {
    if ('ok' in r) assert.ok(r.ok);
    assert.equal(r.wallet.totalPoints, r.ledgerEntry.balanceAfter);
  }
  const row = await state();
  assert.equal(row?.geo_credits, 39 + grant.granted);
  assert.equal(row?.geo_permanent_credits, 210);
  assert.equal(row?.orders, 1);
  assert.equal(row?.entries, 4);
  await checkLedger(249 + grant.granted);
});

for (const failure of ["ABORT, 'write blocked'", 'IGNORE']) {
  regression(`failed or skipped writes leave no partial balance, claim, order or ledger: ${failure}`, async () => {
    const initial = await state();
    for (const target of ['INSERT ON geo_credit_ledger', 'INSERT ON domain_orders', 'UPDATE ON users']) {
      await db.prepare(`CREATE TRIGGER block_write BEFORE ${target} BEGIN SELECT RAISE(${failure}); END`).run();
      try {
        const actions = target.endsWith('domain_orders') ? [buy, upgrade] : [claim, buy, upgrade, () => adjust(3)];
        for (const action of actions) {
          await assert.rejects(async () => action());
          assert.deepEqual(await state(), initial, `${target}: ${action.name}`);
        }
      } finally {
        await db.prepare('DROP TRIGGER block_write').run();
      }
    }
  });
}

function put(body: object, actor: User = user, preview = false) {
  const url = new URL('https://niux.com/api/users');
  return updateUser({
    request: new Request(url, {
      method: 'PUT', headers: { Origin: url.origin, 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    url, locals: { user: actor, lang: 'zh', origin: url.origin, env: { DB: db, ALLOW_DEV_MOCK_AUTH: String(preview) } },
  } as Parameters<typeof updateUser>[0]);
}

regression('admin plan edit synchronizes entitlements without purchase or recurring grant', async () => {
  const admin = { ...user, id: 'operator', role: 'admin' as const };
  const response = await put({ id: user.id, plan: 'enterprise' }, admin);
  assert.equal(response.status, 200);
  const wallet = await ServerStore.getUserGeoWallet(env, user);
  assert.equal(wallet.tier, 'enterprise');
  assert.equal(wallet.maxHostedDomains, -1);
  const row = await state();
  assert.equal(row?.plan, 'enterprise');
  assert.equal(row?.geo_plan, 'enterprise');
  assert.equal(row?.orders, 0);
  assert.equal(row?.entries, 0);
  await checkLedger(50);
});

regression('legacy checkout respects the payment gate and shares the single tier grant', async () => {
  const body = { selfUpgradePro: true };
  assert.equal((await put(body)).status, 403);
  assert.equal((await state())?.plan, 'free');
  const responses = await Promise.all([put(body, user, true), put(body, user, true)]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 400]);
  const row = await state();
  assert.equal(row?.plan, 'pro');
  assert.equal(row?.geo_plan, 'pro');
  assert.equal(row?.orders, 1);
  assert.equal(row?.entries, 1);
  await checkLedger(50 + DEFAULT_GEO_CONFIG.tiers.pro.monthlyPointsGrant);
});

async function main() {
  try {
    await initialize();
    for (const [name, run] of cases) {
      await test(name, async () => {
        await reset();
        await run();
      });
    }
  } finally {
    await mf.dispose();
  }
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
