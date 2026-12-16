-- ============================================================================
-- Migration 005: Relax users.geo_plan CHECK to allow 'enterprise' & add
-- AI Answer Visibility / Citation Check persistence (`geo_citation_checks`).
--
-- Prerequisite: apply 004_security_safety_lifecycle_and_api.sql before 005.
-- The copy below reads users.last_active_at, which migration 004 adds.
-- npx wrangler d1 execute niux_db --remote --file=./db/migrations/005_geo_enterprise_and_visibility.sql
-- ============================================================================

PRAGMA defer_foreign_keys = true;

-- 1. Rebuild `users` to include 'enterprise' in `geo_plan` CHECK while preserving `last_active_at`
-- (Verified: no child tables in the schema declare FOREIGN KEY REFERENCES users)
DROP TABLE IF EXISTS users_new;
CREATE TABLE users_new (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  username TEXT,
  avatar TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro', 'enterprise')),
  geo_plan TEXT NOT NULL DEFAULT 'free' CHECK (geo_plan IN ('free', 'pro', 'enterprise', 'growth', 'flagship')),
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
  id,
  name,
  email,
  username,
  avatar,
  CASE WHEN role IN ('user', 'admin') THEN role ELSE 'user' END,
  CASE WHEN plan IN ('free', 'pro', 'enterprise') THEN plan ELSE 'free' END,
  CASE WHEN geo_plan IN ('free', 'pro', 'enterprise', 'growth', 'flagship') THEN geo_plan ELSE 'free' END,
  COALESCE(geo_credits, 30),
  COALESCE(geo_permanent_credits, 0),
  COALESCE(geo_last_free_claim, ''),
  wallet_address,
  last_active_at,
  created_at,
  updated_at
FROM users;

DROP TABLE users;
ALTER TABLE users_new RENAME TO users;
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- 2. AI Answer Visibility & Citation Check History (`geo_citation_checks`)
CREATE TABLE IF NOT EXISTS geo_citation_checks (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  domain TEXT NOT NULL,
  brand_name TEXT NOT NULL DEFAULT '',
  query_text TEXT NOT NULL,
  prompt_type TEXT NOT NULL DEFAULT 'neutral_category' CHECK (prompt_type IN ('neutral_category', 'branded_control')),
  model_used TEXT NOT NULL DEFAULT '',
  mentioned INTEGER NOT NULL DEFAULT 0,
  mention_rank INTEGER DEFAULT NULL,
  domain_cited INTEGER NOT NULL DEFAULT 0,
  cited_urls_json TEXT NOT NULL DEFAULT '[]',
  competitor_domains_json TEXT NOT NULL DEFAULT '[]',
  answer_excerpt TEXT NOT NULL DEFAULT '',
  credits_spent INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_geo_citation_owner_domain ON geo_citation_checks(owner_id, domain, created_at DESC);
