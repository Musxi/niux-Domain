import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { collectOssSnapshots } from '../src/lib/server/ossCollector.ts';

function createSqliteD1(): { sqlite: DatabaseSync; db: D1Database } {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'db/schema.sql'), 'utf-8'));
  const changes = sqlite.prepare('SELECT total_changes() AS n');
  const totalChanges = () => Number((changes.get() as { n: number }).n);
  const make = (sql: string, args: unknown[]) => ({
    execute() {
      const before = totalChanges();
      const results = sqlite.prepare(sql).all(...(args as never[]));
      return { success: true, results, meta: { changes: totalChanges() - before } };
    },
    async first() {
      const row = sqlite.prepare(sql).get(...(args as never[]));
      return row === undefined ? null : row;
    },
    async all() {
      return { success: true, results: sqlite.prepare(sql).all(...(args as never[])), meta: {} };
    },
    async run() {
      const info = sqlite.prepare(sql).run(...(args as never[]));
      return { success: true, results: [], meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) } };
    },
  });
  const db = {
    prepare(sql: string) {
      return { ...make(sql, []), bind(...args: unknown[]) { return make(sql, args); } };
    },
    async batch(statements: Array<{ execute(): unknown }>) {
      sqlite.exec('BEGIN');
      try { const results = statements.map((statement) => statement.execute()); sqlite.exec('COMMIT'); return results; }
      catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    },
    async exec(sql: string) { sqlite.exec(sql); return { success: true, results: [], meta: { changes: 0 } }; },
    async dump() { return new ArrayBuffer(0); },
  };
  return { sqlite, db: db as unknown as D1Database };
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const WEEK = 7 * 24 * 60 * 60;
const NOW = Date.UTC(2027, 0, 10, 12, 0, 0);
const baseWeek = Math.floor(Math.floor(NOW / 1000) / WEEK) * WEEK;
const week = (offset: number) => baseWeek - offset * WEEK;

function installFetch(options: {
  activity: (call: number) => Response;
  releases?: () => Response;
  history?: (page: string | null) => Response;
}): { calls: { activity: number; history: number } } {
  const calls = { activity: 0, history: 0 };
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const pathname = new URL(String(input)).pathname;
    if (/\/stats\/commit_activity$/.test(pathname)) { calls.activity += 1; return options.activity(calls.activity); }
    if (/\/languages$/.test(pathname)) return json({ TypeScript: 80, CSS: 20 });
    if (/\/releases$/.test(pathname)) return options.releases ? options.releases() : json([]);
    if (/\/stargazers\/history$/.test(pathname)) {
      calls.history += 1;
      const page = new URL(String(input)).searchParams.get('page');
      if (options.history) return options.history(page);
      if (page !== '1') return json([]);
      return json(Array.from({ length: 8 }, (_, index) => ({ week: week(8 - index), total: 10 + index, days: [] })));
    }
    return json({
      stargazers_count: 1234, forks_count: 56, open_issues_count: 7,
      license: { spdx_id: 'MIT' }, language: 'TypeScript', updated_at: '2027-01-09T00:00:00Z',
      pushed_at: '2027-01-09T00:00:00Z', archived: false,
    });
  }) as typeof fetch;
  return { calls };
}

const activityBody = (count: number) => Array.from({ length: 52 }, () => ({ total: count, days: [] }));

async function main() {
  const origFetch = globalThis.fetch;
  try {
    // 1) 202 twice then 200: commit_activity must retry and persist real values.
    {
      const { sqlite, db } = createSqliteD1();
      const env = { DB: db, GITHUB_TOKEN: 'test-token' } as unknown as CloudflareEnv;
      const stub = installFetch({ activity: (call) => call < 3 ? new Response('', { status: 202, headers: { 'retry-after': '0' } }) : json(activityBody(2)) });
      const result = await collectOssSnapshots(env, NOW, { limit: 1 });
      assert.equal(stub.calls.activity, 3, '202 responses must be retried');
      assert.equal(result.ok, true);
      assert.equal(result.captured, 1);
      const row = sqlite.prepare('SELECT commits, coverage_json FROM oss_snapshots WHERE snapshot_date = ? ORDER BY captured_at DESC LIMIT 1').get('2027-01-10') as { commits: number; coverage_json: string };
      assert.equal(row.commits, 104);
      assert.equal(JSON.parse(row.coverage_json).activity, 'ok');
      assert.equal((sqlite.prepare('SELECT COUNT(*) AS n FROM oss_collect_errors').get() as { n: number }).n, 0);
      const stars = sqlite.prepare('SELECT COUNT(*) AS n FROM oss_star_weeks').get() as { n: number };
      assert.equal(stars.n, 8);
      sqlite.close();
    }

    // 2) Persistent 202 and release 500: keep previous values, mark partial, persist error rows.
    {
      const { sqlite, db } = createSqliteD1();
      const env = { DB: db, GITHUB_TOKEN: 'test-token' } as unknown as CloudflareEnv;
      installFetch({ activity: () => json(activityBody(2)) });
      const base = await collectOssSnapshots(env, NOW, { limit: 1 });
      assert.equal(base.ok, true);
      const slug = (sqlite.prepare('SELECT slug FROM oss_snapshots WHERE snapshot_date = ? LIMIT 1').get('2027-01-10') as { slug: string }).slug;
      const before = sqlite.prepare('SELECT commits, weeks_json, release_json FROM oss_snapshots WHERE slug = ? AND snapshot_date = ?').get(slug, '2027-01-10') as { commits: number; weeks_json: string; release_json: string | null };
      const stub = installFetch({
        activity: () => new Response('', { status: 202, headers: { 'retry-after': '0' } }),
        releases: () => new Response('{}', { status: 500 }),
      });
      const result = await collectOssSnapshots(env, NOW + 86400000, { limit: 1 });
      assert.equal(stub.calls.activity, 3);
      assert.equal(result.ok, false);
      assert.deepEqual(result.failed, [slug]);
      const after = sqlite.prepare('SELECT commits, weeks_json, release_json, coverage_json FROM oss_snapshots WHERE slug = ? AND snapshot_date = ?').get(slug, '2027-01-11') as { commits: number; weeks_json: string; release_json: string | null; coverage_json: string };
      const coverage = JSON.parse(after.coverage_json);
      assert.equal(coverage.activity, 'pending');
      assert.equal(coverage.releases, 'failed');
      assert.equal(after.commits, before.commits);
      assert.equal(after.weeks_json, before.weeks_json);
      assert.equal(after.release_json, before.release_json);
      const errors = sqlite.prepare('SELECT stage, error_code FROM oss_collect_errors WHERE slug = ? ORDER BY id').all(slug) as Array<{ stage: string; error_code: string }>;
      assert.ok(errors.some((e) => e.stage === 'activity' && e.error_code === 'GITHUB_202_PENDING'));
      assert.ok(errors.some((e) => e.stage === 'releases' && e.error_code === 'HTTP_500'));
      const run = sqlite.prepare('SELECT status FROM oss_collect_runs ORDER BY rowid DESC LIMIT 1').get() as { status: string };
      assert.equal(run.status, 'partial');
      sqlite.close();
    }

    // 3) 200 with all-zero activity must not overwrite a non-zero previous snapshot.
    {
      const { sqlite, db } = createSqliteD1();
      const env = { DB: db, GITHUB_TOKEN: 'test-token' } as unknown as CloudflareEnv;
      installFetch({ activity: () => json(activityBody(2)) });
      await collectOssSnapshots(env, NOW, { limit: 1 });
      const slug = (sqlite.prepare('SELECT slug FROM oss_snapshots WHERE snapshot_date = ? LIMIT 1').get('2027-01-10') as { slug: string }).slug;
      const before = sqlite.prepare('SELECT commits FROM oss_snapshots WHERE slug = ? AND snapshot_date = ?').get(slug, '2027-01-10') as { commits: number };
      assert.ok(before.commits > 0);
      installFetch({ activity: () => json(activityBody(0)) });
      const result = await collectOssSnapshots(env, NOW + 86400000, { limit: 1 });
      assert.equal(result.ok, false);
      assert.deepEqual(result.failed, []);
      assert.deepEqual(result.pending, [slug]);
      const after = sqlite.prepare('SELECT commits, coverage_json FROM oss_snapshots WHERE slug = ? AND snapshot_date = ?').get(slug, '2027-01-11') as { commits: number; coverage_json: string };
      assert.equal(after.commits, before.commits);
      assert.equal(JSON.parse(after.coverage_json).activity, 'pending');
      const err = sqlite.prepare("SELECT error_code FROM oss_collect_errors WHERE slug = ? AND stage = 'activity' ORDER BY id DESC LIMIT 1").get(slug) as { error_code: string };
      assert.equal(err.error_code, 'GITHUB_EMPTY_ACTIVITY');
      sqlite.close();
    }

    // 4) Star history refreshes at most once per UTC day while snapshots still refresh.
    {
      const { sqlite, db } = createSqliteD1();
      const env = { DB: db, GITHUB_TOKEN: 'test-token' } as unknown as CloudflareEnv;
      const firstStub = installFetch({ activity: () => json(activityBody(2)) });
      const first = await collectOssSnapshots(env, NOW, { limit: 1 });
      assert.equal(first.ok, true);
      assert.ok(firstStub.calls.history > 0, 'first run must fetch star history');
      const firstCalls = firstStub.calls.history;
      const sameDayStub = installFetch({ activity: () => json(activityBody(3)) });
      const repeat = await collectOssSnapshots(env, NOW + 6 * 60 * 60 * 1000, { limit: 1 });
      assert.equal(repeat.ok, true);
      assert.equal(sameDayStub.calls.history, 0, 'same-day batch must not refetch star history');
      const nextDayStub = installFetch({ activity: () => json(activityBody(4)) });
      const nextDay = await collectOssSnapshots(env, NOW + 86400000, { limit: 1 });
      assert.equal(nextDay.ok, true);
      assert.ok(nextDayStub.calls.history > 0, 'next UTC day must refresh star history');
      const slug = (sqlite.prepare('SELECT slug FROM oss_snapshots WHERE snapshot_date = ? LIMIT 1').get('2027-01-10') as { slug: string }).slug;
      const snapshots = sqlite.prepare('SELECT snapshot_date, commits FROM oss_snapshots WHERE slug = ? AND snapshot_date >= ? ORDER BY snapshot_date ASC').all(slug, '2027-01-01') as Array<{ snapshot_date: string; commits: number }>;
      assert.deepEqual(snapshots.map((row) => row.snapshot_date), ['2027-01-10', '2027-01-11']);
      assert.equal(snapshots[1].commits, 208);
      assert.ok(firstCalls > 0);
      sqlite.close();
    }

    // 5) Invalid or duplicate star buckets are skipped and persisted as an error summary.
    {
      const { sqlite, db } = createSqliteD1();
      sqlite.exec('DELETE FROM oss_star_weeks');
      const env = { DB: db, GITHUB_TOKEN: 'test-token' } as unknown as CloudflareEnv;
      installFetch({
        activity: () => json(activityBody(2)),
        history: (page) => page === '1' ? json([
          { week: week(2), total: 5, days: [] },
          { week: week(2), total: 6, days: [] },
          { week: week(3), total: -1, days: [] },
          { week: week(4), total: 2.5, days: [] },
          { week: 0, total: 3, days: [] },
          { week: week(5), total: 4, days: [1, 1, 1, 1, 0, 0, 0] },
        ]) : json([]),
      });
      const result = await collectOssSnapshots(env, NOW, { limit: 1 });
      assert.equal(result.ok, true);
      assert.deepEqual(result.failed, []);
      assert.deepEqual(result.pending, []);
      const rows = sqlite.prepare('SELECT week_start, stars_added FROM oss_star_weeks ORDER BY week_start').all() as Array<{ week_start: number; stars_added: number }>;
      assert.deepEqual(rows.map((row) => ({ week_start: row.week_start, stars_added: row.stars_added })), [
        { week_start: week(5), stars_added: 4 },
        { week_start: week(2), stars_added: 5 },
      ]);
      const err = sqlite.prepare("SELECT stage, error_code FROM oss_collect_errors WHERE stage = 'starHistory'").all() as Array<{ stage: string; error_code: string }>;
      assert.ok(err.some((row) => row.error_code === 'GITHUB_INVALID_STAR_WEEK'));
      sqlite.close();
    }

    // 6) Twelve active projects drain through bounded batches without skipping or duplication.
    {
      const { sqlite, db } = createSqliteD1();
      sqlite.exec(`INSERT INTO oss_projects (slug, name, repo, repo_url, status, display_order) VALUES
        ('extra-a', 'Extra A', 'demo/extra-a', 'https://github.com/demo/extra-a', 'active', 90),
        ('extra-b', 'Extra B', 'demo/extra-b', 'https://github.com/demo/extra-b', 'active', 91)`);
      const env = { DB: db, GITHUB_TOKEN: 'test-token' } as unknown as CloudflareEnv;
      installFetch({ activity: () => json(activityBody(2)) });
      let cursor: string | null = null;
      let batches = 0;
      let captured = 0;
      do {
        const result = await collectOssSnapshots(env, NOW, { limit: 3, afterSlug: cursor });
        assert.equal(result.ok, true);
        assert.ok(result.processed <= 3, 'each batch must stay within the configured limit');
        captured += result.processed;
        cursor = result.nextCursor;
        batches += 1;
      } while (cursor && batches < 10);
      assert.equal(batches, 4, '12 projects at limit 3 must finish in 4 batches');
      assert.equal(cursor, null);
      assert.equal(captured, 12);
      const rows = sqlite.prepare('SELECT slug FROM oss_snapshots WHERE snapshot_date = ? ORDER BY slug').all('2027-01-10') as Array<{ slug: string }>;
      assert.equal(rows.length, 12);
      assert.equal(new Set(rows.map((row) => row.slug)).size, 12, 'batch cursors must not repeat projects');
      const runs = sqlite.prepare('SELECT COUNT(*) AS n FROM oss_collect_runs').get() as { n: number };
      assert.equal(runs.n, 4);
      sqlite.close();
    }

    // Scheduled collection uses public data supplied by Actions, with no server-side token.
    {
      const { sqlite, db } = createSqliteD1();
      sqlite.exec("UPDATE oss_projects SET status='active', display_order=-1 WHERE slug='immich'");
      const env = { DB: db } as unknown as CloudflareEnv;
      const root = 'https://api.github.com/repos/immich-app/immich';
      const ok = (data: unknown) => ({status:200, data});
      const batch = process.env.NIUX_TEST_PUBLIC_BATCH
        ? JSON.parse(fs.readFileSync(process.env.NIUX_TEST_PUBLIC_BATCH, 'utf8')).batch
        : {
          [root]: ok({full_name:"immich-app/immich", stargazers_count:99, description:'Verified description',updated_at:'2026-12-17T12:00:00Z'}),
          [root+'/languages']: ok({TypeScript:100}),
          [root+'/stats/commit_activity']: ok(activityBody(2)),
          [root+'/releases?per_page=1']: ok([]),
          [root+'/stargazers/history?per_page=30&page=1']: ok([{week:week(2),total:10}]),
          [root+'/stargazers/history?per_page=30&page=2']: ok([]),
        };
      const result = await collectOssSnapshots(env, NOW, {limit:1,batch});
      assert.ok(result.ok && result.captured === 1, JSON.stringify(result));
      const row = sqlite.prepare("SELECT stars, coverage_json FROM oss_snapshots WHERE slug='immich' AND snapshot_date='2027-01-10'").get()!;
      assert.equal(row.stars,batch[root].data.stargazers_count);
      assert.equal(JSON.parse(String(row.coverage_json)).repoDescription,batch[root].data.description);
      const readme = {features:['Official features'],images:[
        'https://raw.githubusercontent.com/immich-app/immich/main/design/preview.png',
        'https://raw.githubusercontent.com/other/repo/main/preview.png']};
      await collectOssSnapshots(env, NOW+1, {limit:1,batch:{...batch,[root+'/readme']:ok(readme)}});
      await collectOssSnapshots(env, NOW+2, {limit:1,batch:{...batch,[root+'/readme']:{status:503}}});
      const latest = sqlite.prepare("SELECT coverage_json FROM oss_snapshots WHERE slug='immich' AND snapshot_date='2027-01-10'").get()!;
      const retained = JSON.parse(String(latest.coverage_json));
      assert.deepEqual(JSON.parse(retained.images),[readme.images[0]]);
      assert.deepEqual(JSON.parse(retained.features),readme.features);
      const mismatch = {...batch, [root]:ok({full_name:'other/project',stargazers_count:0})};
      const rejected = await collectOssSnapshots(env, NOW+1, {limit:1,batch:mismatch});
      assert.equal(rejected.captured,0);
      assert.equal(sqlite.prepare("SELECT stars FROM oss_snapshots WHERE slug='immich' AND snapshot_date='2027-01-10'").get()?.stars,row.stars);
      sqlite.close();
    }
    console.log('All OSS collector tests passed.');
  } finally {
    globalThis.fetch = origFetch;
  }
}

await main();
