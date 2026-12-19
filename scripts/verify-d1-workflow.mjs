import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { load } from 'js-yaml';

const read = path => readFileSync(path, 'utf8');
const schema = read('db/schema.sql');
const migration006 = read('db/migrations/006_intelligence_feed_inbox.sql');
const progressMigration = 'db/migrations/007_feed_sync_progress.sql';
const schema005 = schema.slice(0, schema.indexOf('-- 19. Band Feed intelligence inbox'));
const init = load(read('.github/workflows/d1-init.yml'));
const maintenance = load(read('.github/workflows/platform-maintenance.yml'));
const job = init.jobs.init;
const [inspect, apply, verify] = job.steps.filter(step => step.run);
const inputs = init.on.workflow_dispatch.inputs;
const migrations = [
  'db/migrations/002_better_auth_and_sitemap_push.sql',
  'db/migrations/003_band_auth_and_feed.sql',
  'db/migrations/004_security_safety_lifecycle_and_api.sql',
  'db/migrations/005_geo_enterprise_and_visibility.sql',
];
const migration009 = read('db/migrations/009_oss_project_library.sql').trim();
const migration010 = read('db/migrations/010_oss_project_editorial_fields.sql').trim();
const migration011 = read('db/migrations/011_oss_projects_seed.sql').trim();
const migration012 = read('db/migrations/012_oss_gallery_and_editorial.sql').trim();
const migration012Path = 'db/migrations/012_oss_gallery_and_editorial.sql';
const migration013 = read('db/migrations/013_oss_growth.sql').trim();
const migration013Path = 'db/migrations/013_oss_growth.sql';
const migration014 = read('db/migrations/014_oss_news_locale.sql').trim();
const migration014Path = 'db/migrations/014_oss_news_locale.sql';

test('manual only, opt-in writes and verification, shared maintenance lock, no expressions in shell', () => {
  assert.deepEqual(Object.keys(init.on), ['workflow_dispatch']);
  assert.equal(inputs.dry_run.type, 'boolean');
  assert.equal(inputs.dry_run.default, true);
  assert.equal(inputs.apply_acknowledged.type, 'boolean');
  assert.equal(inputs.apply_acknowledged.default, false);
  assert.equal(inspect.if, undefined);
  assert.equal(apply.if, '${{ inputs.dry_run == false && inputs.apply_acknowledged == true }}');
  assert.equal(verify.if, apply.if);
  assert.deepEqual(init.concurrency, { group: 'niux-d1-operations', 'cancel-in-progress': false });
  assert.deepEqual(maintenance.concurrency, init.concurrency);
  assert.equal(maintenance.on.schedule[0].cron, '0 */6 * * *');
  const maintenanceRun = maintenance.jobs.maintain.steps.find(step => step.run).run;
  assert.match(maintenanceRun, /POST "\$\{BASE_URL\}\/api\/admin\/oss\/sync"/);
  assert.match(maintenanceRun, /Authorization: Bearer \$\{CRON_SECRET\}/);
  assert.match(maintenanceRun, /OSS snapshot batch failed/);
  assert.match(maintenanceRun, /\/api\/admin\/oss\/discover/);
  assert.match(maintenanceRun, /date -u \+%u/);
  assert.match(maintenanceRun, /date -u \+%H/);
  assert.match(maintenanceRun, /Invalid OSS sync response fields/);
  assert.match(maintenanceRun, /reported failed or pending stages/);
  assert.equal(job.env.DB_NAME, '${{ inputs.database }}');
  assert.match(job.env.SCHEMA_QUERY, /^SELECT\b[^;]*\bFROM sqlite_master\b[^;]*$/);
  assert.equal(inspect.id, 'inspect');
  assert.equal(inspect.env.DRY_RUN, '${{ inputs.dry_run }}');
  assert.equal(inspect.env.APPLY_ACKNOWLEDGED, '${{ inputs.apply_acknowledged }}');
  assert.equal(apply.env.SCHEMA_STATE, '${{ steps.inspect.outputs.schema_state }}');
  assert.equal(apply.env.NEEDS_005, '${{ steps.inspect.outputs.needs_005_migration }}');
  assert.equal(job.steps.filter(step => step.run).length, 3);
  assert.doesNotMatch(read('scripts/d1-schema-guard.mjs'), /catch\s*(?:\([^)]*\))?\s*\{\s*\}/);
  for (const step of [inspect, apply, verify]) {
    assert.equal(step['continue-on-error'], undefined);
    assert.equal(step.env.CLOUDFLARE_API_TOKEN, '${{ secrets.CLOUDFLARE_API_TOKEN }}');
    assert.equal(step.env.CLOUDFLARE_ACCOUNT_ID, '${{ secrets.CLOUDFLARE_ACCOUNT_ID }}');
  }
  for (const step of [...job.steps, ...maintenance.jobs.maintain.steps]) {
    if (!step.run) continue;
    assert.doesNotMatch(step.run, /\$\{\{/);
    assert.doesNotMatch(step.run, /catch\s*(?:\([^)]*\))?\s*\{\s*\}/);
    assert.equal(spawnSync('/bin/bash', ['-n'], { input: step.run }).status, 0);
  }
  assert.match(read(migrations[3]), /004_security_safety_lifecycle_and_api\.sql before 005/);
});

// Run the actual Bash with no inherited credentials and no executable search path.
// Only simulate the Wrangler boundary: capture file choices and supply SQLite results.
function run(step, response, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'niux-d1-'));
  const output = join(dir, 'output');
  try {
    writeFileSync(output, '');
    const result = spawnSync('/bin/bash', ['-c', `
      node() { "$NODE" "$@"; }
      npx() {
        [[ "$1" == --yes && "$2" == "$WRANGLER" && "$3 $4" == 'd1 execute' &&
           "$5" == "$DB_NAME" && "$6" == --remote ]] || exit 91
        if [[ "$7 $8" == '--json --command' && "$9" == "$SCHEMA_QUERY" ]]; then
          printf '%s\\n' "$RESPONSE"
          return "$QUERY_STATUS"
        fi
        [[ "$7" == --yes && "$8" == --file=* ]] || exit 92
        echo "WRITE \${8#--file=}"
        if [[ "\${8#--file=}" == "$FAIL_ON" ]]; then return 1; fi
      }
      ${step.run}
    `], {
      encoding: 'utf8',
      env: {
        ...job.env, PATH: '', NODE: process.execPath, DB_NAME: inputs.database.default,
        CLOUDFLARE_API_TOKEN: 'fixture', CLOUDFLARE_ACCOUNT_ID: 'fixture',
        DRY_RUN: String(inputs.dry_run.default), APPLY_ACKNOWLEDGED: String(inputs.apply_acknowledged.default),
        RUNNER_TEMP: dir, GITHUB_OUTPUT: output, RESPONSE: response, QUERY_STATUS: '0', FAIL_ON: '', ...env,
      },
    });
    if (result.error) throw result.error;
    const outputs = Object.fromEntries(read(output).split('\n').filter(Boolean).map(line => line.split('=')));
    const files = [...result.stdout.matchAll(/^WRITE (.+)$/gm)].map(match => match[1]);
    const generated = join(dir, basename(migrations[2]));
    const prepared = files.includes(generated) ? read(generated) : undefined;
    return { ...result, outputs, prepared, files: files.map(file => file === generated ? migrations[2] : file) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function snapshot(db) {
  return JSON.stringify([{ success: true, results: db.prepare(job.env.SCHEMA_QUERY).all() }]);
}

function assertRejected(result) {
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.files, []);
  assert.deepEqual(result.outputs, {});
}

test('dispatch refuses missing confirmation, bad inputs, missing credentials and failed or truncated queries', () => {
  const db = new DatabaseSync(':memory:');
  const empty = snapshot(db);
  db.close();
  for (const env of [
    { DRY_RUN: 'false' }, { DRY_RUN: '' }, { DRY_RUN: 'false', APPLY_ACKNOWLEDGED: '' },
    { DB_NAME: '--help' }, { DB_NAME: 'invalid\nname' }, { CLOUDFLARE_API_TOKEN: '' }, { CLOUDFLARE_ACCOUNT_ID: '' },
  ]) assertRejected(run(inspect, empty, env));
  assertRejected(run(inspect, empty, { QUERY_STATUS: '1' }));
  const [ok] = JSON.parse(empty);
  const duplicate = { type: 'table', name: 'users', sql: 'CREATE TABLE users(id TEXT)' };
  for (const bad of ['', '[]', 'null', 'not JSON', '[{"success":true,"results":[]}]', `warning\n${empty}`,
    JSON.stringify([ok, ok]), JSON.stringify([{ ...ok, error: 'failed' }]),
    JSON.stringify([{ ...ok, errors: ['failed'] }]),
    JSON.stringify([{ ...ok, results: [...ok.results, ...ok.results] }]),
    JSON.stringify([{ ...ok, results: [{ object_count: 2, objects: JSON.stringify([duplicate, duplicate]) }] }]),
    JSON.stringify([{ ...ok, results: [{ object_count: 0, objects: ['[]'] }] }]),
    JSON.stringify([{ ...ok, results: [{ object_count: 0, objects: '[' }] }]),
    empty.replace('"success":true', '"success":false'), empty.replace('"object_count":0', '"object_count":1')]) {
    assertRejected(run(inspect, bad, { DRY_RUN: 'false', APPLY_ACKNOWLEDGED: 'true' }));
    assertRejected(run(verify, bad));
  }
  assertRejected(run(apply, '', { SCHEMA_STATE: 'unknown', NEEDS_005: 'true' }));
  assertRejected(run(apply, '', { SCHEMA_STATE: '004', NEEDS_005: '' }));
  assertRejected(run(apply, '', { SCHEMA_STATE: 'empty', NEEDS_005: 'true' }));
  assertRejected(run(apply, '', { SCHEMA_STATE: '006', NEEDS_005: 'true' }));
});

test('a failed 004 import stops before 005 and schema.sql', () => {
  const result = run(apply, '', { SCHEMA_STATE: '003', NEEDS_005: 'true', FAIL_ON: migrations[2] });
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.files, [migrations[2]]);
});

function plan(db, state, expectedFiles) {
  const response = snapshot(db);
  const dry = run(inspect, response);
  assert.equal(dry.status, 0, dry.stderr);
  assert.deepEqual(dry.files, []);
  assert.equal(dry.outputs.schema_state, state);
  const labels = expectedFiles.map(path => path === 'db/schema.sql' ? 'schema.sql' : path.split('/').at(-1).slice(0, 3));
  assert.ok(dry.stderr.includes(`Planned SQL: ${labels.join(' -> ') || 'none'}`));
  const confirmed = run(inspect, response, { DRY_RUN: 'false', APPLY_ACKNOWLEDGED: 'true' });
  assert.equal(confirmed.status, 0, confirmed.stderr);
  assert.deepEqual(confirmed.outputs, dry.outputs);
  const writes = run(apply, '', {
    SCHEMA_STATE: confirmed.outputs.schema_state, NEEDS_005: confirmed.outputs.needs_005_migration,
  });
  assert.equal(writes.status, 0, writes.stderr);
  assert.deepEqual(writes.files, expectedFiles);
  const checked = run(verify, response);
  assert.equal(checked.status, state === 'current' ? 0 : 1, checked.stderr);
  assert.deepEqual(checked.files, []);
  return writes.files.map(file => file === migrations[2] && writes.prepared !== undefined ? writes.prepared : read(file));
}

test('empty database initializes once; the full schema is a no-op on rerun', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE _cf_KV (key TEXT PRIMARY KEY, value BLOB);
    CREATE TABLE _cf_METADATA (key TEXT PRIMARY KEY, value BLOB)`);
  for (const sql of plan(db, 'empty', ['db/schema.sql'])) db.exec(sql);
  plan(db, 'current', []);
  db.close();
});

test('complete 005 upgrades via schema.sql without replaying 005 or promoting old webhook notices', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(schema005);
  db.exec(`INSERT INTO band_feed_deliveries (delivery_id, payload_json) VALUES ('notice', '{}');
    INSERT INTO api_rate_limits (bucket_key, window_start, hit_count) VALUES ('bucket', 123, 7)`);
  for (const sql of plan(db, '005', ['db/schema.sql'])) db.exec(sql);
  plan(db, 'current', []);
  assert.equal(db.prepare('SELECT delivery_id FROM band_feed_deliveries').get().delivery_id, 'notice');
  assert.equal(db.prepare('SELECT hit_count FROM api_rate_limits').get().hit_count, 7);
  assert.equal(db.prepare('SELECT count(*) AS n FROM band_feed_inbox').get().n, 0);
  db.close();
});

test('006 retains existing cursors and upgrades once through 007 and 008 on both 005 layouts', () => {
  for (const hasWindowIndex of [true, false]) {
    const db = new DatabaseSync(':memory:');
    db.exec(schema005);
    if (!hasWindowIndex) db.exec('DROP INDEX idx_api_rate_limits_window');
    db.exec(migration006);
    db.exec(`INSERT INTO band_feed_sync_state (site_id, sync_id, cursor) VALUES ('site', 'sync', 'cursor')`);
    db.exec(migration006);
    const [upgrade, finish] = plan(db, '006', [progressMigration, 'db/schema.sql']);
    db.exec(upgrade);
    plan(db, '007', ['db/schema.sql']);
    db.exec(read('db/migrations/008_geo_feed_references.sql'));
    if (!hasWindowIndex) plan(db, '008', ['db/schema.sql']);
    db.exec(finish);
    plan(db, 'current', []);
    const state = db.prepare('SELECT cursor, has_more FROM band_feed_sync_state').get();
    assert.equal(state.cursor, 'cursor');
    assert.equal(state.has_more, null);
    assert.throws(() => db.exec('UPDATE band_feed_sync_state SET has_more = 2'), /CHECK/);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    db.close();
  }
});

test('009 and 010 finish through explicit editorial and seed migrations without replaying schema.sql', () => {
  const databaseThrough008 = () => {
    const db = new DatabaseSync(':memory:');
    db.exec(schema005);
    db.exec(migration006);
    db.exec(read(progressMigration));
    db.exec(read('db/migrations/008_geo_feed_references.sql'));
    return db;
  };

  const db009 = databaseThrough008();
  db009.exec(migration009);
  db009.exec(`INSERT INTO oss_projects (slug, name, repo, repo_url)
    VALUES ('legacy', 'Legacy', 'owner/repo', 'https://example.test/repo')`);
  for (const sql of plan(db009, '009', [
    'db/migrations/010_oss_project_editorial_fields.sql',
    'db/migrations/011_oss_projects_seed.sql',
    migration012Path,
    migration013Path,
    migration014Path,
  ])) db009.exec(sql);
  plan(db009, 'current', []);
  assert.deepEqual({ ...db009.prepare(
    `SELECT "desc" AS description, headline FROM oss_projects WHERE slug = 'legacy'`
  ).get() }, { description: '', headline: '' });
  assert.ok(db009.prepare('SELECT count(*) AS n FROM oss_projects').get().n > 1);
  db009.close();

  const db010 = databaseThrough008();
  db010.exec(migration009);
  db010.exec(migration010);
  db010.exec(`INSERT INTO oss_projects (slug, name, repo, repo_url, "desc", headline)
    VALUES ('legacy', 'Legacy', 'owner/repo', 'https://example.test/repo', 'custom', 'Custom')`);
  const writes010 = run(apply, '', { SCHEMA_STATE: '010', NEEDS_005: 'false' });
  assert.equal(writes010.status, 0, writes010.stderr);
  assert.deepEqual(writes010.files, ['db/migrations/011_oss_projects_seed.sql', migration012Path, migration013Path, migration014Path]);
  db010.exec(migration011);
  for (const sql of plan(db010, '011', [migration012Path, migration013Path, migration014Path])) db010.exec(sql);
  plan(db010, 'current', []);
  assert.deepEqual({ ...db010.prepare(
    `SELECT "desc" AS description, headline FROM oss_projects WHERE slug = 'legacy'`
  ).get() }, { description: 'custom', headline: 'Custom' });
  assert.ok(db010.prepare('SELECT count(*) AS n FROM oss_projects').get().n > 1);
  db010.close();
});

test('production-style 011 layout upgrades through 012, 013 and 014 without schema.sql', () => {
  const schema011 = schema.trimEnd().slice(0, -migration014.length).trimEnd().slice(0, -migration013.length).trimEnd().slice(0, -migration012.length).trimEnd();
  const db = new DatabaseSync(':memory:');
  db.exec(schema011);
  const [m12, m13, m14] = plan(db, '011', [migration012Path, migration013Path, migration014Path]);
  db.exec(m12);
  plan(db, '012', [migration013Path, migration014Path]);
  db.exec(m13);
  plan(db, '013', [migration014Path]);
  db.exec(m14);
  plan(db, 'current', []);
  db.close();
});

test('a partial 006 on either 005 layout cannot authorize any writes', () => {
  for (const hasWindowIndex of [true, false]) {
    const db = new DatabaseSync(':memory:');
    db.exec(schema005);
    if (!hasWindowIndex) db.exec('DROP INDEX idx_api_rate_limits_window');
    db.exec(migration006.slice(0, migration006.indexOf('CREATE TABLE IF NOT EXISTS band_feed_sync_state')));
    assertRejected(run(inspect, snapshot(db), { DRY_RUN: 'false', APPLY_ACKNOWLEDGED: 'true' }));
    assertRejected(run(verify, snapshot(db)));
    db.close();
  }
});

test('an unknown object on its own can never authorize full initialization', () => {
  for (const ddl of ['CREATE TABLE _cf_unknown (id TEXT)', 'CREATE VIEW _cf_KV AS SELECT 1',
    'CREATE TABLE unrelated (id TEXT)', 'CREATE TABLE users (id TEXT)']) {
    const db = new DatabaseSync(':memory:');
    db.exec(ddl);
    assertRejected(run(inspect, snapshot(db), { DRY_RUN: 'false', APPLY_ACKNOWLEDGED: 'true' }));
    db.close();
  }
});

function legacyDatabase() {
  const db = new DatabaseSync(':memory:');
  // The original schema ended before geo_projects. Exercise the actual migration files.
  db.exec(schema.slice(0, schema.indexOf('CREATE TABLE IF NOT EXISTS geo_projects'))
    .replaceAll("'pro', 'enterprise'", "'pro'")
    .replace("'A', 'AAAA',", "'A',")
    .replace("'indexnow', 'sitemap',", "'indexnow',"));
  db.exec(`ALTER TABLE users DROP COLUMN last_active_at;
    ALTER TABLE domains DROP COLUMN dns_provider; ALTER TABLE domains DROP COLUMN last_scanned_at;
    ALTER TABLE registrations DROP COLUMN renewal_count; ALTER TABLE registrations DROP COLUMN last_renewed_at;
    ALTER TABLE registrations DROP COLUMN grace_until;
    INSERT INTO users(id, name, email) VALUES ('u', 'Test', 'u@example.test')`);
  return db;
}

test('each historical checkpoint resumes in order, preserving 004 user activity through 005', () => {
  const db = legacyDatabase();
  const sequence = [...migrations, 'db/schema.sql'];
  for (const [i, state] of ['001', '002', '003', '004', '005'].entries()) {
    if (state === '004') db.exec("UPDATE users SET last_active_at='2026-12-10'");
    const [next] = plan(db, state, sequence.slice(i));
    db.exec(next);
  }
  plan(db, 'current', []);
  db.exec("UPDATE users SET geo_plan='enterprise'");
  assert.equal(db.prepare('SELECT last_active_at FROM users').get().last_active_at, '2026-12-10');
  db.close();
});

test('modern DNS columns without 004: apply 003 → compatible 004 → 005 without losing data', () => {
  for (const scanned of [false, true]) {
    const db = legacyDatabase();
    db.exec(read(migrations[0]));
    if (scanned) db.exec(read(migrations[1]));
    db.exec(`ALTER TABLE domains ADD COLUMN dns_provider TEXT NOT NULL DEFAULT 'cloudflare';
      INSERT INTO domains(id, name, full_address, dns_provider) VALUES ('d', 'test', 'test.example', 'dnspod')`);
    if (scanned) db.exec("ALTER TABLE domains ADD COLUMN last_scanned_at DATETIME; UPDATE domains SET last_scanned_at='2026-12-11'");
    const state = scanned ? 'modern-domains' : 'modern-dns';
    const [auth, upgrade, geo, finish] = plan(db, state, [...migrations.slice(1), 'db/schema.sql']);
    db.exec(auth);
    db.exec(upgrade);
    assert.equal(run(inspect, snapshot(db)).outputs.schema_state, '004');
    db.exec(geo);
    assert.equal(run(inspect, snapshot(db)).outputs.schema_state, '005');
    db.exec(finish);
    plan(db, 'current', []);
    const row = db.prepare('SELECT dns_provider, last_scanned_at FROM domains').get();
    assert.equal(row.dns_provider, 'dnspod');
    assert.equal(row.last_scanned_at, scanned ? '2026-12-11' : null);
    db.close();
  }
});

test('a partially executed 004 must never be replayed on a modern-looking database', () => {
  const db = legacyDatabase();
  db.exec(read(migrations[0]));
  db.exec(read(migrations[1]));
  db.exec("ALTER TABLE domains ADD COLUMN dns_provider TEXT NOT NULL DEFAULT 'cloudflare'");
  db.exec("ALTER TABLE users ADD COLUMN last_active_at DATETIME; UPDATE users SET last_active_at='2026-12-12'");
  assertRejected(run(inspect, snapshot(db)));
  assertRejected(run(verify, snapshot(db)));
  db.close();
});

test('reject partial, mixed or unknown schemas both before writing and after migration', () => {
  for (const sql of [
    'CREATE TABLE unrelated (id TEXT)', 'DROP TABLE domains', 'DROP TABLE geo_citation_checks',
    'ALTER TABLE users DROP COLUMN last_active_at', 'ALTER TABLE domains DROP COLUMN last_scanned_at',
    'CREATE TABLE users_new (id TEXT)', 'DROP INDEX idx_geo_citation_owner_domain',
    'ALTER TABLE users ADD COLUMN unexpected TEXT',
    'DROP TABLE verification', 'ALTER TABLE session DROP COLUMN impersonated_by',
    'DROP TABLE oidc_logout_jtis', 'ALTER TABLE band_feed_deliveries DROP COLUMN ack_status',
    'DROP TABLE user_session_revocations', 'ALTER TABLE registrations DROP COLUMN grace_until',
    'ALTER TABLE geo_citation_checks DROP COLUMN competitor_domains_json',
    'DROP TABLE band_feed_inbox_actions', 'DROP INDEX idx_band_feed_revision_batch',
    'ALTER TABLE band_feed_revisions DROP COLUMN superseded',
    'DROP INDEX idx_api_rate_limits_window; DROP INDEX idx_band_feed_inbox_review',
  ]) {
    const db = new DatabaseSync(':memory:');
    db.exec(schema);
    db.exec(sql);
    for (const step of [inspect, verify]) assertRejected(run(step, snapshot(db)));
    db.close();
  }
});

test('inspect and verify reject missing 002–008 constraints even when all columns exist', () => {
  for (const [before, after] of [
    ["'indexnow', 'sitemap', 'baidu'", "'indexnow', 'baidu'"],
    ['CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_account_provider', 'CREATE INDEX IF NOT EXISTS idx_auth_account_provider'],
    ['FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE CASCADE', 'FOREIGN KEY (user_id) REFERENCES user(id)'],
    ['jti TEXT PRIMARY KEY', 'jti TEXT'],
    ["'A', 'AAAA', 'CNAME'", "'A', 'CNAME'"],
    ["'free', 'pro', 'enterprise')", "'free', 'pro')"],
    ["'pro', 'enterprise', 'growth'", "'pro', 'growth'"],
    ["'neutral_category', 'branded_control'", "'neutral_category'"],
    ['UNIQUE (site_id, change_id)', 'UNIQUE (site_id, change_id, seq)'],
    ['CREATE UNIQUE INDEX IF NOT EXISTS idx_band_feed_inbox_page', 'CREATE INDEX IF NOT EXISTS idx_band_feed_inbox_page'],
    ['FOREIGN KEY (site_id, change_seq) REFERENCES band_feed_revisions(site_id, seq)', 'FOREIGN KEY (change_seq) REFERENCES band_feed_revisions(seq)'],
    ['CHECK (superseded IN (0, 1))', 'CHECK (superseded IN (0, 1, 2))'],
    ['CHECK (has_more IN (0, 1))', 'CHECK (has_more IN (0, 1, 2))'],
    ['PRIMARY KEY (site_id, change_seq)', 'PRIMARY KEY (change_seq)'],
  ]) {
    const db = new DatabaseSync(':memory:');
    db.exec(schema.replace(before, after));
    for (const step of [inspect, verify]) assertRejected(run(step, snapshot(db)));
    db.close();
  }
});


test('011 applies gallery and editorial columns without replaying seed data', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(schema005);
  db.exec(migration006);
  db.exec(read(progressMigration));
  db.exec(read('db/migrations/008_geo_feed_references.sql'));
  db.exec(migration009);
  db.exec(migration010);
  db.exec(migration011);
  db.exec(`INSERT INTO oss_projects (slug, name, repo, repo_url, "desc", headline)
    VALUES ('legacy', 'Legacy', 'owner/repo', 'https://example.test/repo', 'custom', 'Custom')`);
  db.exec(`INSERT INTO band_feed_revisions (site_id, change_id, sync_id, delivery_id, op, revision, lifecycle, superseded, delivery_json, source_names_json)
    VALUES ('site', 'change', 'sync', 'delivery', 'upsert', 1, 'active', 0, '{}', '[]')`);
  db.exec(`INSERT INTO band_feed_inbox (site_id, delivery_id, change_seq, revision, lifecycle, news_status)
    VALUES ('site', 'delivery', 1, 1, 'active', 'pending')`);
  db.exec(`INSERT INTO band_feed_revisions (site_id, change_id, sync_id, delivery_id, op, revision, lifecycle, superseded, delivery_json, source_names_json)
    VALUES ('site', 'change-en', 'sync', 'delivery-en', 'upsert', 1, 'active', 0, '{"extensions":{"locale":"EN_GB"}}', '[]');
    INSERT INTO band_feed_inbox (site_id, delivery_id, change_seq, revision, lifecycle, news_status)
    VALUES ('site', 'delivery-en', 2, 1, 'active', 'ignored')`);
  for (const sql of plan(db, '011', [migration012Path, migration013Path, migration014Path])) db.exec(sql);
  plan(db, 'current', []);
  const project = db.prepare('SELECT gallery_json FROM oss_projects WHERE slug = ?').get('immich');
  assert.match(project.gallery_json, /\/images\/project-story\/folder-view-1\.webp/);
  const legacy = db.prepare('SELECT gallery_json FROM oss_projects WHERE slug = ?').get('legacy');
  assert.equal(legacy.gallery_json, '[]');
  const inbox = db.prepare('SELECT headline, badge, opinion, note FROM band_feed_inbox WHERE delivery_id = ?').get('delivery');
  assert.deepEqual({ ...inbox }, { headline: 0, badge: null, opinion: null, note: null });
  assert.throws(() => db.exec('UPDATE band_feed_inbox SET headline = 2'), /CHECK/);
  assert.equal(db.prepare('SELECT locale FROM band_feed_inbox WHERE delivery_id = ?').get('delivery').locale, 'zh');
  assert.deepEqual({...db.prepare("SELECT locale, news_status FROM band_feed_inbox WHERE delivery_id='delivery-en'").get()}, {locale:'en',news_status:'ignored'});
  assert.throws(() => db.exec("UPDATE band_feed_inbox SET locale = 'fr'"), /CHECK/);
  assert.ok(db.prepare('SELECT count(*) AS n FROM oss_projects').get().n > 1);
  db.close();
});
