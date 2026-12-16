// node_modules/.bin/esbuild scripts/verify-geo-index.ts --bundle --platform=node --format=esm | node --input-type=module
// Append - --miniflare to the node command to also measure local D1 reads.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { getGeoPublicIndex } from '../src/lib/server/geoPublicIndex';
import { ServerStore } from '../src/lib/server/store';
import { GET as short } from '../src/pages/llms.txt';
import { GET as full } from '../src/pages/llms-full.txt';
import { GET as sitemap } from '../src/pages/sitemap.xml';

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(readFileSync('db/schema.sql', 'utf8'));
const statements: string[] = [];
// Adapt D1's call shape only. SQLite parses and executes every production query.
const env: CloudflareEnv = {
  DB: {
    prepare(sql: string) {
      const stmt = sqlite.prepare(sql);
      return {
        first: async () => stmt.get() ?? null,
        all: async () => {
          statements.push(sql);
          return { success: true, results: stmt.all() };
        },
      };
    },
    batch: (queries: D1PreparedStatement[]) => Promise.all(queries.map(q => q.all())),
  } as unknown as D1Database,
};

const fixture = `
  INSERT INTO domains (id, name, full_address, allow_registration, is_marketplace_listed,
                       status, owner_id, approval_policy, description, cf_zone_id)
  VALUES
    ('z', 'z', 'z.test', 1, 1, 'available', NULL, 'manual', 'Public suffix', 'PRIVATE'),
    ('a', 'a', 'a.test', 1, 0, 'available', NULL, 'inherit', NULL, 'PRIVATE'),
    ('hidden', 'x', 'hidden.test', 0, 0, 'available', NULL, 'auto', 'PRIVATE', NULL),
    ('sold', 'x', 'sold.test', 0, 1, 'sold', NULL, 'auto', 'PRIVATE', NULL),
    ('reserved', 'x', 'reserved.test', 0, 1, 'reserved', NULL, 'auto', 'PRIVATE', NULL),
    ('owned', 'x', 'owned.test', 0, 1, 'available', 'PRIVATE', 'auto', 'PRIVATE', NULL),
    ('owned-zone', 'x', 'owned-zone.test', 1, 0, 'available', 'PRIVATE', 'auto', 'PRIVATE', NULL)`;
const inventory = `
  WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i + 1 FROM n WHERE i < 15)
  INSERT INTO domains (id, name, full_address, is_marketplace_listed, sale_price, currency, created_at, is_premium)
  SELECT 'm'||i, 'm', 'm'||i||'.test', 1, i, 'ETH', printf('2026-01-%02d', (i+1)/2), i%2 FROM n`;
const privateRows = `
  WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i + 1 FROM n WHERE i < 2000)
  INSERT INTO domains (id, name, full_address, owner_id, status, description)
  SELECT 'p'||i, 'p', 'p'||i||'.test', 'user'||i, 'sold', 'PRIVATE' FROM n`;
const data = [fixture, inventory, privateRows];

async function render(route: typeof short, bindings: CloudflareEnv) {
  const response = await route({ locals: { env: bindings, origin: 'https://example.test/' } } as Parameters<typeof short>[0]);
  assert.equal(response.status, 200);
  return response.text();
}

for (const route of [short, full, sitemap]) {
  const preview = await render(route, {});
  assert.match(preview, /\/suffix\/niux-com/);
  assert.match(preview, /\/domain\//);
  assert.doesNotMatch(await render(route, env), /\/(?:suffix|domain)\//);
}
for (const sql of data) sqlite.exec(sql);
const expected = [15, 13, 14, 11, 12, 9, 10, 7, 8, 5, 6, 3, 4, 1, 2].map(i => `m${i}.test`);
for (const route of [short, full, sitemap]) {
  const text = await render(route, env);
  assert.doesNotMatch(text, /PRIVATE|(?:hidden|sold|reserved|owned|owned-zone)\.test|\/domain\/z\.test/);
  assert.ok(text.includes('/suffix/a-test') && text.indexOf('/suffix/a-test') < text.indexOf('/suffix/z-test'));
  const addresses = Array.from(text.matchAll(/https:\/\/example\.test\/domain\/([\w.]+)/g), m => m[1]);
  assert.deepEqual([...new Set(addresses)], route === short ? expected.slice(0, 12) : expected);
  if (route !== sitemap) assert.match(text, /\$15 ETH/);
  if (route === short) assert.match(text, /\/en\/suffix\/z-test\): Manual Review/);
}
async function capture(run: () => Promise<unknown>) {
  statements.length = 0;
  await run();
  assert.equal(statements.length, 2);
  return [...statements];
}
const baseline = await capture(() => Promise.all([
  ServerStore.getZones(env), ServerStore.getDomains(env, { marketplaceOnly: true }),
]));
const queries = {
  before: baseline,
  llms: await capture(() => getGeoPublicIndex(env, 'llms')),
  full: await capture(() => getGeoPublicIndex(env, 'full')),
  sitemap: await capture(() => getGeoPublicIndex(env, 'sitemap')),
};
for (const [view, sql] of Object.entries(queries)) {
  if (view === 'before') continue;
  const rows = sql.map(q => sqlite.prepare(q).all());
  assert.deepEqual(rows.map(group => group.length), [2, view === 'llms' ? 12 : 15]);
  for (const [i, group] of rows.entries()) {
    const fields = view === 'sitemap' ? ['fullAddress'] : i === 0
      ? ['fullAddress', 'description', 'registrationQuota', 'approvalPolicy']
      : ['fullAddress', 'description', 'salePrice', 'currency', 'listingType'];
    assert.deepEqual(Object.keys(group[0]).sort(), fields.sort());
  }
}
console.log('SQLite: preview, empty D1, privacy, SQL projections, ordering, short/full counts and policies passed');

async function measure() {
  const { Miniflare } = createRequire(`${process.cwd()}/package.json`)('miniflare') as typeof import('miniflare');
  const ddl = sqlite.prepare(`SELECT sql FROM sqlite_master WHERE tbl_name = 'domains'
    AND sql IS NOT NULL ORDER BY rowid`).all().map(row => String(row.sql));
  const mf = new Miniflare({
    host: '127.0.0.1', port: 0, modules: true, d1Databases: ['DB'], d1Persist: false,
    script: `export default { async fetch(request, { DB }) {
      const batch = sql => DB.batch(sql.map(q => DB.prepare(q)));
      await batch(${JSON.stringify(ddl)});
      const queries = ${JSON.stringify(queries)};
      const empty = await batch(queries.llms);
      await batch(${JSON.stringify(data)});
      const stats = {};
      for (const [view, sql] of Object.entries(queries)) {
        stats[view] = (await batch(sql)).map(r => ({ reads: r.meta.rows_read, count: r.results.length }));
      }
      return Response.json({ empty: empty.map(r => r.results.length), stats });
    } };`,
  });
  try {
    const response = await mf.dispatchFetch('http://localhost/');
    if (!response.ok) throw new Error(await response.text());
    const { empty, stats } = await response.json() as {
      empty: number[]; stats: Record<string, { reads: number; count: number }[]>;
    };
    assert.deepEqual(empty, [0, 0]);
    const totals: Record<string, number> = {};
    for (const [view, results] of Object.entries(stats)) {
      const reads = results.map(r => r.reads);
      assert.ok(reads.every(Number.isFinite));
      totals[view] = reads[0] + reads[1];
      console.log(`Miniflare ${view}: rows_read ${reads.join(' + ')} = ${totals[view]}`);
      if (view !== 'before') {
        assert.deepEqual(results.map(r => r.count), [2, view === 'llms' ? 12 : 15]);
        assert.ok(totals[view] < totals.before);
      }
    }
  } finally {
    await mf.dispose();
  }
}
try {
  if (process.argv.includes('--miniflare')) await measure();
} finally {
  sqlite.close();
}
