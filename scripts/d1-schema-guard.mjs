import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

// Compare the full catalog, including column definitions, CHECKs and named indexes.
// Only execute repository SQL locally. Live DDL is data, never executable input.
const schema = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8');
// Fresh installs include 007. Only a complete 006 catalog may run its ALTER.
const migration006 = readFileSync(new URL('../db/migrations/006_intelligence_feed_inbox.sql', import.meta.url), 'utf8').trim();
const migration007 = readFileSync(new URL('../db/migrations/007_feed_sync_progress.sql', import.meta.url), 'utf8');
const migration008 = readFileSync(new URL('../db/migrations/008_geo_feed_references.sql', import.meta.url), 'utf8').trim();
const migration009 = readFileSync(new URL('../db/migrations/009_oss_project_library.sql', import.meta.url), 'utf8').trim();
const migration010 = readFileSync(new URL('../db/migrations/010_oss_project_editorial_fields.sql', import.meta.url), 'utf8').trim();
const migration011 = readFileSync(new URL('../db/migrations/011_oss_projects_seed.sql', import.meta.url), 'utf8').trim();
const migration012 = readFileSync(new URL('../db/migrations/012_oss_gallery_and_editorial.sql', import.meta.url), 'utf8').trim();
const migration013 = readFileSync(new URL('../db/migrations/013_oss_growth.sql', import.meta.url), 'utf8').trim();
const migration014 = readFileSync(new URL('../db/migrations/014_oss_news_locale.sql', import.meta.url), 'utf8').trim();
const progressColumn = 'has_more INTEGER CHECK (has_more IN (0, 1))';
// 014 是追加到 schema.sql 末尾的最新迁移；依次剥离它和历史迁移，再按既有 006–008 链校验。
const schema013 = schema.trimEnd().slice(0, -migration014.length).trimEnd();
const schema012 = schema013.slice(0, -migration013.length).trimEnd();
const schema011 = schema012.slice(0, -migration012.length).trimEnd();
const schema010 = schema011.slice(0, -migration011.length).trimEnd();
const schema009 = schema010.slice(0, -migration010.length).trimEnd();
const schema008 = schema009.slice(0, -migration009.length).trimEnd();
const schema007 = schema008.slice(0, -migration008.length).trimEnd();
const schema006 = schema007.replace(`,\n  ${progressColumn}`, '');
if (!migration014 || !schema.trimEnd().endsWith(migration014) ||
    !migration013 || !schema013.endsWith(migration013) ||
    !migration012 || !schema012.endsWith(migration012) ||
    !migration011 || !schema011.endsWith(migration011) ||
    !migration010 || !schema010.endsWith(migration010) ||
    !migration009 || !schema009.endsWith(migration009) ||
    !migration008 || !schema008.endsWith(migration008) ||
    !migration006 || !schema006.endsWith(migration006) || schema006 === schema007 ||
    migration007.replace(/^--.*$/gm, '').trim() !== `ALTER TABLE band_feed_sync_state ADD COLUMN ${progressColumn};`) {
  throw new Error('Expected db/schema.sql to match migrations 006 through 014');
}
const before006 = schema006.slice(0, -migration006.length);

function catalog(rows) {
  const objects = new Map();
  for (const { type, name, sql } of rows) {
    if (!['table', 'index'].includes(type) || !name || typeof sql !== 'string' || objects.has(name)) {
      throw new Error('Unexpected, duplicate or incomplete schema object');
    }
    // SQLite quotes the new table name after RENAME. Preserve spaces and case in literals.
    const ddl = sql.replace(/^CREATE TABLE "(\w+)" /, 'CREATE TABLE $1 ')
      .replace(/'(?:''|[^'])*'|\s+/g, token => token.startsWith("'") ? token : ' ');
    objects.set(name, `${type}:${ddl}`);
  }
  return objects;
}

function readSnapshot(raw) {
  const response = parseJson(raw);
  const result = response?.[0];
  if (!Array.isArray(response) || response.length !== 1 || result?.success !== true ||
      result.error != null || (result.errors !== undefined && (!Array.isArray(result.errors) || result.errors.length)) ||
      !Array.isArray(result.results) || result.results.length !== 1) {
    throw new Error('Expected exactly one successful Wrangler query and one aggregate row');
  }
  const { object_count, objects } = result.results[0] ?? {};
  if (!Number.isSafeInteger(object_count) || object_count < 0 || typeof objects !== 'string') {
    throw new Error('Invalid D1 schema aggregate');
  }
  const rows = parseJson(objects);
  if (!Array.isArray(rows) || rows.length !== object_count) {
    throw new Error('Incomplete schema query result');
  }
  return catalog(rows);
}

function parseJson(value) {
  try {
    return JSON.parse(value);
  } catch {
    // Do not echo snippets of a malformed remote response into Actions logs.
    throw new Error('Invalid JSON in D1 schema query response');
  }
}

function snapshot(db) {
  return catalog(db.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT GLOB 'sqlite_*'").all());
}

// Only skip an exact, reviewed ADD COLUMN when the full pre-004 catalog matches.
const domainAdds = [
  "ALTER TABLE domains ADD COLUMN dns_provider TEXT NOT NULL DEFAULT 'cloudflare';",
  'ALTER TABLE domains ADD COLUMN last_scanned_at DATETIME;',
];

function prepare004(state) {
  const skip = { 'modern-dns': 1, 'modern-domains': 2 }[state];
  if (![1, 2].includes(skip)) throw new Error('Unexpected 004 compatibility plan');
  const file = new URL('../db/migrations/004_security_safety_lifecycle_and_api.sql', import.meta.url);
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  for (const statement of domainAdds) {
    if (lines.filter(line => line === statement).length !== 1) throw new Error('Unexpected 004 domain DDL');
  }
  return lines.filter(line => !domainAdds.slice(0, skip).includes(line)).join('\n');
}

// 004 appends columns, whereas fresh installs put them before the timestamps.
// Enumerate the known positions without treating any unrecognized columns as safe.
function domainLayouts() {
  const db = new DatabaseSync(':memory:');
  const ddl = () => snapshot(db).get('domains');
  try {
    db.exec(schema);
    const complete = new Set([ddl()]);
    db.exec('ALTER TABLE domains DROP COLUMN last_scanned_at');
    const dns = new Set([ddl()]);
    db.exec(domainAdds[1]);
    complete.add(ddl());
    db.exec('ALTER TABLE domains DROP COLUMN last_scanned_at; ALTER TABLE domains DROP COLUMN dns_provider');
    db.exec(domainAdds[0]);
    dns.add(ddl());
    db.exec(domainAdds[1]);
    complete.add(ddl());
    return { complete, dns };
  } finally {
    db.close();
  }
}

function* modernSchemas(sql, state, domains) {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(sql);
    if (state === '004') db.exec('DROP TABLE geo_citation_checks; DROP INDEX idx_api_rate_limits_window');
    for (const layout of ['fresh', 'upgraded']) {
      if (layout === 'upgraded') {
        for (const column of ['renewal_count', 'last_renewed_at', 'grace_until']) {
          const definition = sql.match(new RegExp(`^  (${column} .+),$`, 'm'))[1];
          db.exec(`ALTER TABLE registrations DROP COLUMN ${column}; ALTER TABLE registrations ADD COLUMN ${definition}`);
        }
      }
      const expected = snapshot(db);
      if (layout === 'upgraded') expected.set('domains', domains);
      yield [state, expected];
      if (state !== '004') {
        // Only schema.sql creates this index. A migration-only database can
        // have a complete catalog but still need that final step.
        const migrationsOnly = new Map(expected);
        migrationsOnly.delete('idx_api_rate_limits_window');
        yield [state === 'current' ? '009' : state, migrationsOnly];
      }
    }
  } finally {
    db.close();
  }
}

function* knownSchemas(domains) {
  const layouts = domainLayouts();
  const before005 = before006.replace("'pro', 'enterprise', 'growth'", "'pro', 'growth'");
  if (layouts.complete.has(domains)) {
    yield* modernSchemas(schema, 'current', domains);
    // SQLite stores different whitespace around the appended column. The
    // migration path must include 009 to reach current; without it, it is 008.
    const upgraded007 = `${schema006}\n${migration007}`;
    yield* modernSchemas(`${upgraded007}\n${migration008}\n${migration009}\n${migration010}\n${migration011}\n${migration012}\n${migration013}\n${migration014}`, 'current', domains);
    yield* modernSchemas(schema013, '013', domains);
    yield* modernSchemas(`${upgraded007}\n${migration008}\n${migration009}\n${migration010}\n${migration011}\n${migration012}\n${migration013}`, '013', domains);
    yield* modernSchemas(schema012, '012', domains);
    yield* modernSchemas(`${upgraded007}\n${migration008}\n${migration009}\n${migration010}\n${migration011}\n${migration012}`, '012', domains);
    yield* modernSchemas(schema011, '011', domains);
    yield* modernSchemas(`${upgraded007}\n${migration008}\n${migration009}\n${migration010}\n${migration011}`, '011', domains);
    yield* modernSchemas(`${upgraded007}\n${migration008}\n${migration009}\n${migration010}`, '010', domains);
    yield* modernSchemas(`${upgraded007}\n${migration008}\n${migration009}`, '009', domains);
    yield* modernSchemas(`${upgraded007}\n${migration008}`, '008', domains);
    yield* modernSchemas(schema008, '008', domains);
    yield* modernSchemas(schema007, '007', domains);
    yield* modernSchemas(upgraded007, '007', domains);
    yield* modernSchemas(schema006, '006', domains);
    yield* modernSchemas(before006, '005', domains);
    yield* modernSchemas(before005, '004', domains);
  }

  // Reverse the remaining schema deltas, retaining every unrelated table and index.
  const before004 = before005
    .replace("'free', 'pro', 'enterprise'", "'free', 'pro'")
    .replace("'A', 'AAAA', 'CNAME'", "'A', 'CNAME'")
    .replace(/^  (last_active_at|dns_provider|last_scanned_at|renewal_count|last_renewed_at|grace_until) .*\n/gm, '');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(before004);
    db.exec(`DROP TABLE geo_citation_checks; DROP TABLE user_session_revocations;
      DROP TABLE zone_dns_credentials; DROP TABLE domain_safety_scans;
      DROP TABLE abuse_reports; DROP TABLE user_api_keys; DROP TABLE api_rate_limits`);
    for (const version of ['003', '002']) {
      if (version === '002') {
        db.exec('DROP TABLE oidc_auth_states; DROP TABLE oidc_logout_jtis; DROP TABLE band_feed_deliveries');
      }
      const expected = snapshot(db);
      yield [version, expected];
      // dns_provider alone was formerly classified as "modern". Only accept
      // this exception when every other object matches a complete 002 or 003.
      if (layouts.dns.has(domains) || layouts.complete.has(domains)) {
        expected.set('domains', domains);
        yield [layouts.dns.has(domains) ? 'modern-dns' : 'modern-domains', expected];
      }
    }
    db.exec('DROP TABLE session; DROP TABLE account; DROP TABLE user; DROP TABLE verification');
    const legacy = snapshot(db);
    legacy.set('geo_push_logs', legacy.get('geo_push_logs').replace("'indexnow', 'sitemap', 'baidu'", "'indexnow', 'baidu'"));
    yield ['001', legacy];
    // geo_projects was also shipped independently before 002.
    legacy.delete('geo_projects');
    legacy.delete('idx_geo_projects_owner');
    yield ['001', legacy];
  } finally {
    db.close();
  }
}

function classify(actual) {
  if (actual.size === 0) return 'empty';
  for (const [state, expected] of knownSchemas(actual.get('domains'))) {
    if (actual.size === expected.size && [...expected].every(([name, ddl]) => actual.get(name) === ddl)) {
      return state;
    }
  }
  throw new Error('Unknown or incomplete D1 schema; check tables, constraints and indexes before retrying');
}

const mode = process.argv[2];
if (mode === 'prepare-004') {
  process.stdout.write(prepare004(process.argv[3]));
} else {
  inspect(mode);
}

function inspect(mode) {
  if (mode !== 'inspect' && mode !== 'verify') throw new Error('Expected inspect or verify');
  const state = classify(readSnapshot(readFileSync(0, 'utf8')));
  if (mode === 'verify' && state !== 'current') throw new Error(`Expected current D1 schema, got ${state}`);
  console.error(`D1 ${mode}: schema_state=${state}`);
  if (mode === 'verify') return;
  // Pre-006 layouts create the Feed tables directly from schema.sql.
  const versions = ['001', '002', '003', '004', '005'];
  const upgrades = state === '006' ? ['007']
    : state === '013' ? ['014']
    : state === '012' ? ['013', '014']
    : state === '009' ? ['010', '011', '012', '013', '014']
    : state === '010' ? ['011', '012', '013', '014']
    : state === '011' ? ['012', '013', '014']
    : state.startsWith('modern-') ? ['003', '004', '005']
    : versions.includes(state) ? versions.slice(versions.indexOf(state) + 1) : [];
  const completesViaMigrations = state === '009' || state === '010' || state === '011' || state === '012' || state === '013';
  const plan = state === 'current' ? [] : completesViaMigrations ? upgrades : [...upgrades, 'schema.sql'];
  console.error(`Planned SQL: ${plan.join(' -> ') || 'none'}`);
  console.log(`schema_state=${state}`);
  console.log(`needs_005_migration=${upgrades.includes('005')}`);
}
