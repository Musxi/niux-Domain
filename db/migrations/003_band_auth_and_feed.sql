-- ============================================================================
-- Migration 003: Band Auth (OIDC State & Back-Channel Logout JTI) + Band Feed
--
-- Safe to run on an existing Cloudflare D1 database:
-- npx wrangler d1 execute niux_db --remote --file=./db/migrations/003_band_auth_and_feed.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS oidc_auth_states (
  state TEXT PRIMARY KEY,
  nonce TEXT NOT NULL,
  code_verifier TEXT NOT NULL,
  redirect_to TEXT DEFAULT '/',
  expires_at INTEGER NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_oidc_auth_states_exp ON oidc_auth_states(expires_at);

CREATE TABLE IF NOT EXISTS oidc_logout_jtis (
  jti TEXT PRIMARY KEY,
  sub TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_oidc_logout_jtis_exp ON oidc_logout_jtis(expires_at);

CREATE TABLE IF NOT EXISTS band_feed_deliveries (
  delivery_id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL DEFAULT 'platform',
  lifecycle TEXT NOT NULL DEFAULT 'active',
  canonical_url TEXT DEFAULT '',
  title TEXT DEFAULT '',
  payload_json TEXT NOT NULL,
  ack_status TEXT NOT NULL DEFAULT 'pending',
  received_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_band_feed_deliveries_url ON band_feed_deliveries(canonical_url);
