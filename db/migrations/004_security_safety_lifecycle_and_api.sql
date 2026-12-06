-- ============================================================================
-- Migration 004: Security Hardening (7-day Revocations), Multi-DNS Credentials,
-- Enterprise Plan & AAAA Record Support, Lifecycle Tracking, Safety Scans,
-- Abuse Reports, and Developer DNS API Keys & Rate Limits.
--
-- Safe to run on an existing Cloudflare D1 database:
-- npx wrangler d1 execute niux_db --remote --file=./db/migrations/004_security_safety_lifecycle_and_api.sql
-- ============================================================================

PRAGMA defer_foreign_keys = true;

-- 1. Independent 7-day session revocation table for OIDC Back-Channel Logout
CREATE TABLE IF NOT EXISTS user_session_revocations (
  sub TEXT PRIMARY KEY,
  revoked_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_session_revocations_exp ON user_session_revocations(expires_at);

-- 2. Rebuild `users` to support `plan = 'enterprise'` and `last_active_at`
CREATE TABLE users_new (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  username TEXT,
  avatar TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro', 'enterprise')),
  geo_plan TEXT NOT NULL DEFAULT 'free' CHECK (geo_plan IN ('free', 'pro', 'growth', 'flagship')),
  geo_credits INTEGER NOT NULL DEFAULT 30,
  geo_permanent_credits INTEGER NOT NULL DEFAULT 0,
  geo_last_free_claim TEXT DEFAULT '',
  wallet_address TEXT,
  last_active_at DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO users_new (
  id, name, email, username, avatar, role, plan,
  geo_plan, geo_credits, geo_permanent_credits, geo_last_free_claim,
  wallet_address, last_active_at, created_at, updated_at
)
SELECT
  id, name, email, username, avatar, role, plan,
  geo_plan, geo_credits, geo_permanent_credits, geo_last_free_claim,
  wallet_address, NULL, created_at, updated_at
FROM users;

DROP TABLE users;
ALTER TABLE users_new RENAME TO users;
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- 3. Multi-DNS provider & safety scan cursor on `domains`; isolated admin-only credentials table
ALTER TABLE domains ADD COLUMN dns_provider TEXT NOT NULL DEFAULT 'cloudflare';
ALTER TABLE domains ADD COLUMN last_scanned_at DATETIME;

CREATE TABLE IF NOT EXISTS zone_dns_credentials (
  domain_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('cloudflare', 'dnspod', 'alidns')),
  upstream_zone TEXT NOT NULL DEFAULT '',
  key_id_enc TEXT NOT NULL DEFAULT '',
  secret_enc TEXT NOT NULL DEFAULT '',
  key_hint TEXT NOT NULL DEFAULT '',
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (domain_id) REFERENCES domains(id) ON DELETE CASCADE
);

-- 4. Rebuild `domain_records` to allow `'AAAA'` record type
CREATE TABLE domain_records_new (
  id TEXT PRIMARY KEY,
  domain_id TEXT NOT NULL,
  host TEXT NOT NULL DEFAULT '@',
  type TEXT NOT NULL CHECK (type IN ('REDIRECT', 'A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS')),
  value TEXT NOT NULL,
  ttl INTEGER NOT NULL DEFAULT 300,
  proxied INTEGER NOT NULL DEFAULT 0,
  priority INTEGER,
  cf_record_id TEXT,
  sync_status TEXT NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('synced', 'pending', 'failed', 'paused', 'local')),
  last_error TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (domain_id) REFERENCES domains(id) ON DELETE CASCADE
);

INSERT INTO domain_records_new (
  id, domain_id, host, type, value, ttl, proxied, priority,
  cf_record_id, sync_status, last_error, is_active, created_at, updated_at
)
SELECT
  id, domain_id, host, type, value, ttl, proxied, priority,
  cf_record_id, sync_status, last_error, is_active, created_at, updated_at
FROM domain_records;

DROP TABLE domain_records;
ALTER TABLE domain_records_new RENAME TO domain_records;
CREATE INDEX IF NOT EXISTS idx_domain_records_domain_id ON domain_records(domain_id);
CREATE INDEX IF NOT EXISTS idx_domain_records_domain_type ON domain_records(domain_id, type);
CREATE INDEX IF NOT EXISTS idx_domain_records_sync_status ON domain_records(sync_status);

-- 5. Renewal tracking & grace period on `registrations`
ALTER TABLE registrations ADD COLUMN renewal_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE registrations ADD COLUMN last_renewed_at DATETIME;
ALTER TABLE registrations ADD COLUMN grace_until DATETIME;

-- 6. Automated Subdomain Content Safety Scans
CREATE TABLE IF NOT EXISTS domain_safety_scans (
  id TEXT PRIMARY KEY,
  domain_id TEXT NOT NULL,
  domain_name TEXT NOT NULL,
  registration_id TEXT,
  http_status INTEGER NOT NULL DEFAULT 0,
  final_url TEXT DEFAULT '',
  redirect_hops INTEGER NOT NULL DEFAULT 0,
  content_hash TEXT DEFAULT '',
  verdict TEXT NOT NULL DEFAULT 'clean' CHECK (verdict IN ('clean', 'suspicious', 'malicious', 'dangling', 'unreachable')),
  category TEXT NOT NULL DEFAULT 'legit',
  risk_score INTEGER NOT NULL DEFAULT 0,
  signals_json TEXT NOT NULL DEFAULT '[]',
  ai_provider TEXT DEFAULT 'heuristic',
  evidence TEXT DEFAULT '',
  action_taken TEXT NOT NULL DEFAULT 'none' CHECK (action_taken IN ('none', 'flagged', 'auto_suspended', 'whitelisted')),
  scanned_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_safety_scans_domain ON domain_safety_scans(domain_id, scanned_at DESC);
CREATE INDEX IF NOT EXISTS idx_safety_scans_verdict ON domain_safety_scans(verdict, scanned_at DESC);

-- 7. Public Abuse Reports (/report)
CREATE TABLE IF NOT EXISTS abuse_reports (
  id TEXT PRIMARY KEY,
  domain_name TEXT NOT NULL,
  reason_category TEXT NOT NULL CHECK (reason_category IN ('phishing', 'malware', 'gambling_adult', 'impersonation', 'other')),
  evidence_url TEXT DEFAULT '',
  description TEXT NOT NULL,
  reporter_email TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'resolved_suspended', 'dismissed')),
  resolution_note TEXT DEFAULT '',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_abuse_reports_status ON abuse_reports(status, created_at DESC);

-- 8. Developer Personal DNS API Keys & Two-Tier Rate Limit Buckets
CREATE TABLE IF NOT EXISTS user_api_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes_json TEXT NOT NULL DEFAULT '["dns:read","dns:write"]',
  last_used_at DATETIME,
  expires_at DATETIME,
  revoked_at DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_user_api_keys_user ON user_api_keys(user_id);

CREATE TABLE IF NOT EXISTS api_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 1
);
