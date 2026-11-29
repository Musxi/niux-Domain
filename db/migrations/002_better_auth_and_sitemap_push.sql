-- ============================================================================
-- Migration 002: Better Auth Core + Admin Plugin Tables, geo_projects,
-- and geo_push_logs 'sitemap' channel constraint upgrade.
--
-- Safe to run on an existing Cloudflare D1 database via Dashboard Console
-- or: npx wrangler d1 execute <DB_NAME> --remote --file=./db/migrations/002_better_auth_and_sitemap_push.sql
-- ============================================================================

PRAGMA foreign_keys = OFF;

-- 1. Ensure geo_projects exists
CREATE TABLE IF NOT EXISTS geo_projects (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  domain TEXT NOT NULL,
  target_url TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(owner_id, domain)
);
CREATE INDEX IF NOT EXISTS idx_geo_projects_owner ON geo_projects(owner_id, updated_at DESC);

-- 2. Upgrade geo_push_logs CHECK constraint to allow 'sitemap' alongside 'indexnow' & 'baidu'
CREATE TABLE IF NOT EXISTS geo_push_logs_v2 (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  domain TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('indexnow', 'sitemap', 'baidu')),
  urls_count INTEGER NOT NULL DEFAULT 0,
  urls_json TEXT NOT NULL DEFAULT '[]',
  http_status INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'delivered',
  response_snippet TEXT DEFAULT '',
  credits_spent INTEGER NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO geo_push_logs_v2 (
  id, owner_id, domain, channel, urls_count, urls_json,
  http_status, latency_ms, status, response_snippet, credits_spent, created_at
)
SELECT
  id, owner_id, domain, channel, urls_count, urls_json,
  http_status, latency_ms, status, response_snippet, credits_spent, created_at
FROM geo_push_logs;

DROP TABLE IF EXISTS geo_push_logs;
ALTER TABLE geo_push_logs_v2 RENAME TO geo_push_logs;
CREATE INDEX IF NOT EXISTS idx_geo_push_owner ON geo_push_logs(owner_id, created_at DESC);

-- 3. Create Better Auth Core + Admin Plugin Tables (SQLite / D1 standard)
CREATE TABLE IF NOT EXISTS user (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  email_verified INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  banned INTEGER NOT NULL DEFAULT 0,
  ban_reason TEXT,
  ban_expires INTEGER,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_auth_user_email ON user(email);
CREATE INDEX IF NOT EXISTS idx_auth_user_role ON user(role);

CREATE TABLE IF NOT EXISTS session (
  id TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  token TEXT NOT NULL UNIQUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ip_address TEXT,
  user_agent TEXT,
  user_id TEXT NOT NULL,
  impersonated_by TEXT,
  FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_auth_session_token ON session(token);
CREATE INDEX IF NOT EXISTS idx_auth_session_user_id ON session(user_id);

CREATE TABLE IF NOT EXISTS account (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  access_token TEXT,
  refresh_token TEXT,
  id_token TEXT,
  access_token_expires_at INTEGER,
  refresh_token_expires_at INTEGER,
  scope TEXT,
  password TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_auth_account_user_id ON account(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_account_provider ON account(provider_id, account_id);

CREATE TABLE IF NOT EXISTS verification (
  id TEXT PRIMARY KEY,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_auth_verification_identifier ON verification(identifier);

PRAGMA foreign_keys = ON;
