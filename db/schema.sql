-- ============================================================================
-- NIUX Subdomain Registry & DNS Platform - Cloudflare D1 Schema (SQLite)
-- Run locally:  npx wrangler d1 execute niux-db --local --file=./db/schema.sql
-- Run remote:   npx wrangler d1 execute niux-db --remote --file=./db/schema.sql
-- ============================================================================

PRAGMA foreign_keys = ON;

-- 1. System Settings (Dynamic Configuration Store)
CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 2. Users (Synced from Logto OIDC / Business Profile Layer)
CREATE TABLE IF NOT EXISTS users (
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

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- 3. Domains & Zones Inventory (Multi-Suffix + Per-Zone CF Zone ID & Approval Policy)
CREATE TABLE IF NOT EXISTS domains (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tld TEXT NOT NULL DEFAULT '.niux.com',
  root_domain TEXT DEFAULT 'niux.com',
  zone_prefix TEXT DEFAULT '',
  full_address TEXT NOT NULL UNIQUE,
  description TEXT DEFAULT '',
  price REAL NOT NULL DEFAULT 0,
  sale_price REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'ETH')),
  category TEXT NOT NULL DEFAULT 'other',
  gradient_class TEXT DEFAULT 'from-blue-500 to-cyan-500',
  letter TEXT DEFAULT 'N',
  is_premium INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'sold', 'reserved')),
  listing_type TEXT NOT NULL DEFAULT 'buy_now' CHECK (listing_type IN ('buy_now', 'negotiate')),
  dns_status TEXT NOT NULL DEFAULT 'pending' CHECK (dns_status IN ('verified', 'pending', 'failed')),
  is_marketplace_listed INTEGER NOT NULL DEFAULT 0,
  allow_registration INTEGER NOT NULL DEFAULT 0,
  registration_quota INTEGER NOT NULL DEFAULT 0,
  cf_zone_id TEXT,
  dns_provider TEXT NOT NULL DEFAULT 'cloudflare',
  approval_policy TEXT NOT NULL DEFAULT 'inherit' CHECK (approval_policy IN ('inherit', 'auto', 'manual')),
  owner_id TEXT,
  registered_date TEXT,
  expiry_date TEXT,
  last_scanned_at DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_domains_full_address ON domains(full_address);
CREATE INDEX IF NOT EXISTS idx_domains_owner_id ON domains(owner_id);
CREATE INDEX IF NOT EXISTS idx_domains_status_premium ON domains(status, is_premium);

-- 4. DNS Records (Multi-Record + Cloudflare Record ID Sync + Paused Snapshots)
CREATE TABLE IF NOT EXISTS domain_records (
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

CREATE INDEX IF NOT EXISTS idx_domain_records_domain_id ON domain_records(domain_id);
CREATE INDEX IF NOT EXISTS idx_domain_records_domain_type ON domain_records(domain_id, type);
CREATE INDEX IF NOT EXISTS idx_domain_records_sync_status ON domain_records(sync_status);

-- 5. Domain Registrations (WHOIS-like Registry Ledger + Suspension Reason)
CREATE TABLE IF NOT EXISTS registrations (
  id TEXT PRIMARY KEY,
  domain_id TEXT,
  domain_name TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  registrant_name TEXT NOT NULL,
  registrant_email TEXT NOT NULL,
  registrant_organization TEXT,
  registrant_phone TEXT,
  registrant_address TEXT,
  initial_record_type TEXT NOT NULL DEFAULT 'REDIRECT',
  initial_record_value TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'pending_verification', 'expired')),
  suspend_reason TEXT,
  is_paid INTEGER NOT NULL DEFAULT 0,
  payment_amount REAL NOT NULL DEFAULT 0,
  renewal_count INTEGER NOT NULL DEFAULT 0,
  last_renewed_at DATETIME,
  grace_until DATETIME,
  registered_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_registrations_owner_id ON registrations(owner_id);
CREATE INDEX IF NOT EXISTS idx_registrations_domain_name ON registrations(domain_name);
CREATE INDEX IF NOT EXISTS idx_registrations_status ON registrations(status);

-- 6. Ecosystem Showcase Items
CREATE TABLE IF NOT EXISTS showcase_items (
  id TEXT PRIMARY KEY,
  domain TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  image_url TEXT,
  owner_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  tags TEXT DEFAULT '[]',
  submitted_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_showcase_status ON showcase_items(status);

-- 7. Community Posts, Comments & Likes
CREATE TABLE IF NOT EXISTS community_posts (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_avatar TEXT,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('general', 'announcement', 'support', 'showcase')),
  likes INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS community_comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_avatar TEXT,
  content TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (post_id) REFERENCES community_posts(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS community_likes (
  post_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (post_id, user_id),
  FOREIGN KEY (post_id) REFERENCES community_posts(id) ON DELETE CASCADE
);

-- 8. Security & Operations Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  operator TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'info' CHECK (status IN ('success', 'warning', 'error', 'info')),
  details TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);

-- 9. Domain Brokerage Inquiries (Negotiation Offers)
CREATE TABLE IF NOT EXISTS domain_inquiries (
  id TEXT PRIMARY KEY,
  domain_name TEXT NOT NULL,
  buyer_id TEXT,
  buyer_name TEXT NOT NULL,
  buyer_email TEXT NOT NULL,
  offer_amount REAL NOT NULL DEFAULT 0,
  message TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_note TEXT DEFAULT '',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_inquiries_status ON domain_inquiries(status);
CREATE INDEX IF NOT EXISTS idx_inquiries_buyer ON domain_inquiries(buyer_id);

-- 10. Domain Orders (Paid Domain Acquisitions, Brokerage Deals & Plan Upgrades)
CREATE TABLE IF NOT EXISTS domain_orders (
  id TEXT PRIMARY KEY,
  domain_name TEXT NOT NULL,
  buyer_id TEXT NOT NULL,
  buyer_name TEXT NOT NULL,
  buyer_email TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  payment_method TEXT NOT NULL DEFAULT 'simulated_card',
  order_type TEXT NOT NULL DEFAULT 'domain_purchase' CHECK (order_type IN ('domain_purchase', 'plan_upgrade', 'brokerage_deal', 'geo_subscription', 'geo_credits')),
  status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'pending', 'refunded')),
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_domain_orders_buyer ON domain_orders(buyer_id);
CREATE INDEX IF NOT EXISTS idx_domain_orders_created_at ON domain_orders(created_at DESC);

-- 11. GEO & SEO Audit Snapshots (Monitoring History & Baseline/Latest Verification)
CREATE TABLE IF NOT EXISTS geo_audits (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  domain TEXT NOT NULL,
  target_url TEXT NOT NULL,
  is_owned_niux INTEGER NOT NULL DEFAULT 0,
  mode TEXT NOT NULL DEFAULT 'liteAudit',
  overall_score INTEGER NOT NULL DEFAULT 0,
  geo_score INTEGER NOT NULL DEFAULT 0,
  seo_score INTEGER NOT NULL DEFAULT 0,
  grade TEXT NOT NULL DEFAULT 'C',
  payload_json TEXT NOT NULL,
  credits_spent INTEGER NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_geo_audits_owner_domain ON geo_audits(owner_id, domain, created_at DESC);

-- 12. Native Edge-Hosted GEO/SEO Assets for NIUX Subdomains
CREATE TABLE IF NOT EXISTS geo_hosted_assets (
  id TEXT PRIMARY KEY,
  domain TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL,
  llms_txt TEXT NOT NULL,
  llms_full_txt TEXT NOT NULL,
  robots_txt TEXT NOT NULL,
  schema_json_ld TEXT NOT NULL,
  sitemap_xml TEXT NOT NULL,
  indexnow_key TEXT NOT NULL,
  crawler_policy_json TEXT NOT NULL DEFAULT '{}',
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  published_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_geo_hosted_owner ON geo_hosted_assets(owner_id);

-- 13. Multi-Channel Push Logs (IndexNow, Sitemap Wakeup & Baidu — tokens never stored)
CREATE TABLE IF NOT EXISTS geo_push_logs (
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

CREATE INDEX IF NOT EXISTS idx_geo_push_owner ON geo_push_logs(owner_id, created_at DESC);

-- 14. Transparent GEO/SEO Points Economy Ledger
CREATE TABLE IF NOT EXISTS geo_credit_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  bucket TEXT NOT NULL DEFAULT 'monthly',
  domain TEXT DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_geo_ledger_user ON geo_credit_ledger(user_id, created_at DESC);

-- 15. User Managed External GEO Website Projects (Internal DNS domains sync automatically)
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

-- ============================================================================
-- 16. Better Auth Core + Admin Plugin Tables (SQLite / Cloudflare D1 Standard)
-- Decoupled from business profile table `users` (plural) for zero collision;
-- `user.id` syncs 1:1 with `users.id` for quotas, plans & GEO credits.
-- Supports Email/Password, GitHub/Google OAuth, and Admin RBAC / Ban controls.
-- ============================================================================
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

-- ============================================================================
-- 17. Band Auth (OIDC State / Back-Channel Logout) & Band Feed (Webhook/Deliveries)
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

-- ============================================================================
-- 18. Security Hardening (7-Day Revocation), Multi-DNS Credentials,
--     Content Safety Scans, Abuse Reports & Developer DNS API
-- ============================================================================
CREATE TABLE IF NOT EXISTS user_session_revocations (
  sub TEXT PRIMARY KEY,
  revoked_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_session_revocations_exp ON user_session_revocations(expires_at);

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
