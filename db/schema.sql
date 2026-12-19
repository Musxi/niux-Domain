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
  geo_plan TEXT NOT NULL DEFAULT 'free' CHECK (geo_plan IN ('free', 'pro', 'enterprise', 'growth', 'flagship')),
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

-- 15b. AI Answer Visibility & Citation Check History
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

CREATE INDEX IF NOT EXISTS idx_api_rate_limits_window ON api_rate_limits(window_start);

-- ============================================================================
-- 19. Band Feed intelligence inbox (migrations 006–008)
-- ============================================================================
-- Apply after 005_geo_enterprise_and_visibility.sql. The old
-- band_feed_deliveries table may contain thin webhook notices, not deliveries.
-- Never backfill the review queue from it.
CREATE TABLE IF NOT EXISTS band_feed_webhook_events (
  webhook_id TEXT PRIMARY KEY NOT NULL,
  delivery_id TEXT NOT NULL,
  raw_payload TEXT NOT NULL,
  received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Pin a Feed tenant to each site. sync_id is the transactional cursor CAS.
CREATE TABLE IF NOT EXISTS band_feed_sync_state (
  site_id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT,
  cursor TEXT,
  sync_id TEXT,
  status TEXT NOT NULL DEFAULT 'never' CHECK (status IN ('never', 'ok', 'failed')),
  last_success_at DATETIME,
  last_attempt_at DATETIME,
  last_error TEXT,
  has_more INTEGER CHECK (has_more IN (0, 1))
);

-- Immutable Feed change snapshots. Local seq is for stable NIUX pagination;
-- change_id and sync cursors remain opaque upstream strings.
CREATE TABLE IF NOT EXISTS band_feed_revisions (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id TEXT NOT NULL,
  change_id TEXT NOT NULL,
  sync_id TEXT NOT NULL,
  delivery_id TEXT NOT NULL,
  op TEXT NOT NULL CHECK (op IN ('upsert', 'lifecycle', 'withdraw')),
  revision INTEGER NOT NULL CHECK (revision > 0),
  lifecycle TEXT NOT NULL CHECK (lifecycle IN ('active', 'archived', 'withdrawn')),
  superseded INTEGER NOT NULL CHECK (superseded IN (0, 1)),
  -- Withdrawn and superseded changes are explicit bodyless tombstones.
  delivery_json TEXT,
  source_names_json TEXT NOT NULL DEFAULT '[]',
  received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (site_id, change_id),
  UNIQUE (site_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_band_feed_revision_history
  ON band_feed_revisions(site_id, delivery_id, seq);
CREATE INDEX IF NOT EXISTS idx_band_feed_revision_batch
  ON band_feed_revisions(site_id, sync_id, seq);

-- Current reviewable item or withdrawn tombstone. Superseded bodyless changes
-- stay in the revision ledger but never replace a newer current projection.
CREATE TABLE IF NOT EXISTS band_feed_inbox (
  site_id TEXT NOT NULL,
  delivery_id TEXT NOT NULL,
  change_seq INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  lifecycle TEXT NOT NULL CHECK (lifecycle IN ('active', 'archived', 'withdrawn')),
  news_status TEXT NOT NULL DEFAULT 'pending' CHECK (news_status IN ('pending', 'ignored')),
  geo_status TEXT NOT NULL DEFAULT 'none' CHECK (geo_status IN ('none', 'candidate', 'approved', 'rejected')),
  PRIMARY KEY (site_id, delivery_id),
  FOREIGN KEY (site_id, change_seq) REFERENCES band_feed_revisions(site_id, seq)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_band_feed_inbox_page
  ON band_feed_inbox(site_id, change_seq DESC);
CREATE INDEX IF NOT EXISTS idx_band_feed_inbox_review
  ON band_feed_inbox(site_id, news_status, change_seq DESC)
  WHERE lifecycle IN ('active', 'archived');

CREATE TABLE IF NOT EXISTS band_feed_inbox_actions (
  id INTEGER PRIMARY KEY,
  site_id TEXT NOT NULL,
  change_seq INTEGER NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('ignore', 'geo_candidate', 'geo_approve', 'geo_reject')),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (site_id, change_seq) REFERENCES band_feed_revisions(site_id, seq)
);

-- Feed ACK is a durable outbox. An ACK is created only after an operator
-- records a real product decision, never merely when a delivery is received.
CREATE TABLE IF NOT EXISTS band_feed_ack_outbox (
  id TEXT PRIMARY KEY NOT NULL,
  site_id TEXT NOT NULL,
  delivery_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  outcome TEXT NOT NULL CHECK (outcome IN ('adopted', 'rejected', 'merged', 'edited')),
  external_id TEXT,
  edited_fields_json TEXT NOT NULL DEFAULT '[]',
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'dead')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_retry_at DATETIME,
  locked_until DATETIME,
  last_error TEXT,
  ack_id TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (site_id, delivery_id, outcome, revision)
);
CREATE INDEX IF NOT EXISTS idx_band_feed_ack_outbox_due
  ON band_feed_ack_outbox(site_id, status, next_retry_at, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_band_feed_ack_outcome_terminal
  ON band_feed_ack_outbox(site_id, delivery_id) WHERE outcome != 'edited';

-- A local review or delivery ACK is not permission to display material.
-- One explicit opt-in per immutable Feed snapshot. Never copy the body.
CREATE TABLE IF NOT EXISTS geo_feed_references (
  site_id TEXT NOT NULL,
  change_seq INTEGER NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  published_at TEXT NOT NULL,
  PRIMARY KEY (site_id, change_seq),
  FOREIGN KEY (site_id, change_seq) REFERENCES band_feed_revisions(site_id, seq)
) WITHOUT ROWID;
-- V16 首页改版：增长型开源项目库。
-- 项目主档（编辑性内容 + 静态元数据）与每日快照（客观数据）分离，
-- 数字每天增长但不污染人工撰写的介绍文案。slug 是稳定主键。
CREATE TABLE IF NOT EXISTS oss_projects (
  slug          TEXT PRIMARY KEY NOT NULL,
  name          TEXT NOT NULL,
  display_name  TEXT,
  repo          TEXT NOT NULL,
  repo_url      TEXT NOT NULL,
  docs_url      TEXT,
  action_label  TEXT,
  needs         TEXT NOT NULL DEFAULT '',
  intro         TEXT NOT NULL DEFAULT '',
  view          TEXT NOT NULL DEFAULT '',
  art           TEXT,
  tags_json     TEXT NOT NULL DEFAULT '[]',
  env_json      TEXT NOT NULL DEFAULT '[]',
  cloud         INTEGER NOT NULL DEFAULT 0,
  try_url       TEXT,
  model_url     TEXT,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'hidden')),
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 每日一份快照，(slug, snapshot_date) 唯一；采集失败时保留上一份。
CREATE TABLE IF NOT EXISTS oss_snapshots (
  slug          TEXT NOT NULL,
  snapshot_date TEXT NOT NULL,
  stars         INTEGER NOT NULL DEFAULT 0,
  forks         INTEGER NOT NULL DEFAULT 0,
  issues        INTEGER NOT NULL DEFAULT 0,
  license       TEXT,
  language      TEXT,
  langs_json    TEXT NOT NULL DEFAULT '[]',
  weeks_json    TEXT NOT NULL DEFAULT '[]',
  commits       INTEGER NOT NULL DEFAULT 0,
  active_weeks  INTEGER NOT NULL DEFAULT 0,
  peak          INTEGER NOT NULL DEFAULT 0,
  release_json  TEXT,
  updated       TEXT,
  captured_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (slug, snapshot_date),
  FOREIGN KEY (slug) REFERENCES oss_projects(slug)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS idx_oss_projects_list
  ON oss_projects(status, display_order);
CREATE INDEX IF NOT EXISTS idx_oss_snapshots_latest
  ON oss_snapshots(slug, snapshot_date DESC);

-- 010: 项目主档补齐首页/详情需要的编辑文案字段。
-- desc 用于卡片与详情副标题，headline 用于详情导语；旧数据默认空串由读取层兜底。
ALTER TABLE oss_projects ADD COLUMN desc TEXT NOT NULL DEFAULT '';
ALTER TABLE oss_projects ADD COLUMN headline TEXT NOT NULL DEFAULT '';

-- 011: 种子项目与初始 GitHub 快照入库（幂等）。
-- 人工维护的字段以代码种子为准写入一次；后续采集只更新 oss_snapshots，不覆盖编辑文案。

INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('chat', 'LLM Chat', '用 Cloudflare Workers 搭一个 AI 聊天页', 'LLM Chat：用一个官方模板搭出 AI 聊天页', 'cloudflare/templates', 'https://github.com/cloudflare/templates/tree/main/llm-chat-app-template', NULL, '部署方式', '先在自己的 Cloudflare 账号开通 Workers AI。模型调用计入该账号的用量，本地调试也可能产生费用。', 'Cloudflare 的 LLM Chat 模板把对话界面、聊天接口和 Workers AI 串在一起。适合想先给站点加一个对话框、再慢慢改提示词和界面的开发者。', '别从零搭聊天框。先用模板跑通“提问—模型—回复”的链路，再决定要不要换成自己的界面或模型。', NULL, '["Cloudflare Workers","Workers AI","官方模板"]', '["Cloudflare"]', 1, NULL, NULL, 'active', 1);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('immich', 'Immich', '把手机相册自动备份到自己的 NAS', 'Immich：把手机相册备份回自己的 NAS', 'immich-app/immich', 'https://github.com/immich-app/immich', 'https://docs.immich.app/install/', '部署方式', '需要持久化存储，提前规划好照片、数据库与独立备份的位置。先阅读当前稳定版的安装要求。', 'Immich 把手机自动备份、相册浏览、人脸与地点检索放在同一个自托管服务里。已有照片目录可以保留，家人也能通过网页或 App 一起整理。', '先用外部图库接住旧照片，再迁移手机备份。相册之外，仍然需要一份独立的冷备份。', '/images/project-story/folder-view-1.webp', '["Docker Compose","NAS / Linux"]', '["VPS","本地部署"]', 0, NULL, NULL, 'active', 2);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('portfolio', 'Portfolio Starter', '把作品和博客放进同一个站点', 'Portfolio Starter Kit：把作品与博客收进同一个站点', 'vercel/examples', 'https://github.com/vercel/examples/tree/main/solutions/blog', 'https://vercel.com/templates/next.js/portfolio-starter-kit', '查看模板', '在自己的 Vercel 账号导入官方模板。发布前替换作者、文章与网站地址，核对账号中的部署用量。', 'Vercel 的 Portfolio Starter Kit 基于 Next.js 和 MDX：项目案例、文章与个人介绍都在一个仓库里维护，部署到自己的 Vercel 账号即可。', '作品集的重点是内容结构，不是换皮。先写清三个项目案例，再考虑改样式。', NULL, '["Vercel"]', '["Vercel"]', 0, NULL, NULL, 'active', 3);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('phonon', 'Phonon / ptts', '先在浏览器试听语音合成，再下载模型离线用', 'Phonon / ptts：先在浏览器试听，再决定是否本地合成', 'gradium-ai/xn-ptts', 'https://github.com/gradium-ai/xn-ptts', NULL, '试听与安装', '先选语言并下载对应权重。本机 CPU 即可运行，无需专用 GPU。ptts 代码提供 MIT / Apache 2.0 许可；此处 40M 模型为 CC BY-NC 4.0，限非商用。', 'Phonon 提供可试听的语音合成模型，ptts 让模型在本机 CPU 上运行。按语言下载对应权重即可离线生成语音。', '做产品配音前，先用自己的文案试听，并分别核对引擎代码与模型权重的许可。', NULL, '["本机 CPU","浏览器","Docker"]', '["本地部署"]', 0, 'https://huggingface.co/spaces/gradium/phonon', 'https://huggingface.co/gradium/phonon-40m-ja', 'active', 4);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('kuma', 'Uptime Kuma', '监控网站是否在线，发布服务状态页', 'Uptime Kuma：给博客和自建服务做状态监控', 'louislam/uptime-kuma', 'https://github.com/louislam/uptime-kuma', NULL, '部署方式', '需要持续运行的主机和持久化数据目录。状态页可以公开，管理面板应保持私有。', '用 Docker 或 Node 部署后，Uptime Kuma 按设定间隔检查网站、API 和端口；出现故障时发送通知，并把历史记录展示在公开状态页。', '自建服务上线后最缺的是一个能持续盯着的探针。它不替你做托管，但能把“什么时候挂了”讲清楚。', NULL, '["Docker","服务器"]', '["VPS","本地部署"]', 0, NULL, NULL, 'active', 5);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('ollama', 'Ollama', '在自己的电脑上下载和运行大模型', 'Ollama：在自己的电脑上运行大模型', 'ollama/ollama', 'https://github.com/ollama/ollama', 'https://ollama.com/download', '本地安装', '先看目标模型的体积、内存和显存需求。下载的模型可能采用不同许可证。', '一条命令下载模型并在本机运行，也能通过本地接口被自己的应用调用。不同模型的体积、内存与许可证需要分别核对。', '本地模型适合隐私敏感或离线试验；真要长期提供服务，再把算力、模型许可和运维成本一起算。', NULL, '["本机","Docker"]', '["本地部署"]', 0, NULL, NULL, 'active', 6);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('kitesurf', 'Kitesurf', '让 AI 智能体用浏览器引擎读取网页', 'Kitesurf：让智能体借浏览器引擎读网页', 'cloudflare/kitesurf', 'https://github.com/cloudflare/kitesurf', NULL, '部署方式', '项目采用 Apache 2.0 许可。可以本地运行；部署到自己账号时需要 Workers 付费计划，按项目文档操作。', 'Cloudflare 开源的浏览器引擎面向 AI 智能体：读取需要执行脚本才能显示的页面，把内容交给应用处理。可以本地运行，也能部署到自己的 Workers 账号。', '先在本地用自己的目标网页试效果；要长期部署到 Workers，记得核对套餐和账号用量。', NULL, '["本机开发","Cloudflare Workers","需付费计划"]', '["Cloudflare","本地部署"]', 0, NULL, NULL, 'active', 7);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('d1', 'Worker + D1', '用一个 Worker 查询 D1 数据库', 'Worker + D1：从一次数据库查询开始', 'cloudflare/templates', 'https://github.com/cloudflare/templates/tree/main/d1-template', NULL, '部署方式', '需要 Cloudflare 账号和 D1 数据库。按官方说明核对绑定和数据初始化，读写与存储用量记在你的账号。', 'Cloudflare 的官方模板展示如何让 Worker 绑定 D1 数据库、执行查询并把结果作为接口返回。', '想了解 Cloudflare 上的应用与数据怎样放一起，这个模板比文档更直观。', NULL, '["Cloudflare Workers","D1","官方模板"]', '["Cloudflare"]', 1, NULL, NULL, 'active', 8);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('coolify', 'Coolify', '在自己的服务器上部署应用和数据库', 'Coolify：把应用和数据库部署在自己的服务器', 'coollabsio/coolify', 'https://github.com/coollabsio/coolify', 'https://coolify.io/docs/installation', '部署方式', '准备由你管理的服务器，确认主机资源与系统要求，按官方指南安装。', 'Coolify 连接你管理的服务器与 Git 仓库，用网页管理应用、环境变量、数据库和发布记录，接近 Heroku 式体验的自托管方案。', '需要一台你真正负责的服务器。先把备份与升级节奏定好，再往上放生产服务。', NULL, '["Docker","Linux / VPS"]', '["VPS"]', 0, NULL, NULL, 'active', 9);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('infire', 'Infire', '研究 Rust 推理引擎如何让多张 GPU 分工', 'Infire：读懂多张 GPU 怎样分担长提示词', 'cloudflareresearch/infire', 'https://github.com/cloudflareresearch/infire', NULL, '查看源码', '研究用参考实现，需准备兼容的 GPU 环境与模型权重。没有适配的 Workers 部署模板。', 'Cloudflare 开源的 Rust 推理引擎研究实现，展示长提示词如何切分到多张 GPU，以及推理过程中的任务调度。它不是开箱即用的产品，而是一份可以读的工程实现。', '关心推理性能的人值得看代码和说明；只想给网站加对话框，可以从 LLM Chat 模板开始。', NULL, '["GPU","研究参考"]', '["算力"]', 0, NULL, NULL, 'active', 10);

INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('chat', '2026-12-14', 2192, 1085, 125, 'MIT', 'TypeScript', '[{"name":"TypeScript","pct":66},{"name":"JavaScript","pct":21},{"name":"CSS","pct":6},{"name":"其他","pct":7}]', '[0,0,8,1,1,0,1,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,1,8,0,0,0,0,0,0,0,1,1,8,0,0,1,9,0,3,1,1,0,1,0,6,0,2,0,0,0,0]', 55, 18, 9, '{"tag":"13.0.0","date":"2026-11-04"}', '2026-12-11');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('immich', '2026-12-14', 121526, 7878, 668, 'AGPL-3.0', 'TypeScript', '[{"name":"TypeScript","pct":56},{"name":"Dart","pct":26},{"name":"Svelte","pct":11},{"name":"其他","pct":7}]', '[24,8,90,56,85,579,109,136,106,78,87,64,138,79,103,78,115,42,39,60,66,28,49,82,230,102,95,53,190,67,100,147,46,54,75,145,37,35,54,45,157,94,52,79,120,89,81,114,88,117,51,5]', 4823, 52, 579, '{"tag":"v3.4.2","date":"2026-11-18"}', '2026-12-15');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('portfolio', '2026-12-14', 5176, 1862, 333, 'MIT', 'TypeScript', '[{"name":"TypeScript","pct":66},{"name":"JavaScript","pct":12},{"name":"HTML","pct":6},{"name":"其他","pct":16}]', '[1,0,1,4,8,2,2,0,2,4,6,11,0,1,14,2,2,3,1,1,0,0,0,0,0,14,6,5,2,2,1,3,6,2,2,0,0,0,5,5,0,2,1,0,0,1,0,0,1,0,0,0]', 123, 33, 14, '{"tag":"@vercel/examples-ui@2.0.4","date":"2025-12-12"}', '2026-12-14');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('phonon', '2026-12-14', 604, 76, 20, 'Apache-2.0', 'Rust', '[{"name":"Rust","pct":73},{"name":"JavaScript","pct":12},{"name":"Kotlin","pct":4},{"name":"其他","pct":11}]', '[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,17,0,11,11,0,15,1,1,1,3,3,1,0,0,0,0,1,5,17,14,66,90,108,71,64,35,18,13,30,11,46,28,20]', 701, 27, 108, '{"tag":"v0.8.5","date":"2026-12-11"}', '2026-12-15');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('kuma', '2026-12-14', 95579, 8956, 887, 'MIT', 'JavaScript', '[{"name":"JavaScript","pct":51},{"name":"Vue","pct":35},{"name":"TypeScript","pct":13},{"name":"其他","pct":1}]', '[38,130,151,50,19,58,19,25,32,33,25,18,5,23,1,2,24,2,33,8,7,5,24,5,8,18,6,2,2,12,2,26,7,17,23,15,16,16,14,2,1,35,7,9,50,10,27,29,26,18,2,15]', 1152, 52, 151, '{"tag":"2.5.13","date":"2026-12-01"}', '2026-12-15');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('ollama', '2026-12-14', 190231, 19627, 5181, 'MIT', 'Go', '[{"name":"Go","pct":78},{"name":"C","pct":15},{"name":"TypeScript","pct":4},{"name":"其他","pct":3}]', '[2,4,18,36,33,16,34,28,23,23,30,33,25,31,19,28,38,17,14,10,16,8,9,47,14,11,20,15,14,19,31,23,16,30,24,29,26,24,33,15,20,32,46,29,16,22,11,16,8,38,51,8]', 1183, 52, 51, '{"tag":"v0.40.22","date":"2026-12-05"}', '2026-12-15');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('kitesurf', '2026-12-14', 2876, 182, 30, 'Apache-2.0', 'TypeScript', '[{"name":"TypeScript","pct":64},{"name":"Rust","pct":26},{"name":"JavaScript","pct":6},{"name":"其他","pct":4}]', '[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3,1,0,0,0,0,0,0,10,1,23,82,53,267,116,222,56,37,13]', 884, 13, 267, NULL, '2026-12-15');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('d1', '2026-12-14', 2192, 1085, 125, 'MIT', 'TypeScript', '[{"name":"TypeScript","pct":66},{"name":"JavaScript","pct":21},{"name":"CSS","pct":6},{"name":"其他","pct":7}]', '[0,0,8,1,1,0,1,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,1,8,0,0,0,0,0,0,0,1,1,8,0,0,1,9,0,3,1,1,0,1,0,6,0,2,0,0,0,0]', 55, 18, 9, '{"tag":"13.0.0","date":"2026-11-04"}', '2026-12-11');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('coolify', '2026-12-14', 68325, 6293, 39, 'Apache-2.0', 'PHP', '[{"name":"PHP","pct":84},{"name":"Blade","pct":12},{"name":"JavaScript","pct":2},{"name":"其他","pct":2}]', '[48,84,123,63,16,20,36,32,57,118,70,125,60,150,121,63,51,96,93,39,70,79,79,172,27,58,28,81,80,45,55,7,81,208,222,74,80,118,81,183,270,222,187,411,363,357,100,198,89,88,30,26]', 5634, 52, 411, '{"tag":"v4.7.11","date":"2026-12-14"}', '2026-12-15');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('infire', '2026-12-14', 132, 13, 0, 'Apache-2.0', 'Rust', '[{"name":"Rust","pct":78},{"name":"Python","pct":12},{"name":"其他","pct":10}]', '[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,1,0,0,0,0,0,0,3,2,0,1,0,0,0,0,0,0,0]', 9, 4, 3, NULL, '2026-12-15');

-- 012: v5 项目库图集与开源头条编辑字段。
-- 所有新增列带默认值，旧数据/种子数据无需回填即可继续读取。
-- gallery_json 只存项目图集 URL 数组；采集器未来可在空值时写入，不覆盖人工精选。
ALTER TABLE oss_projects ADD COLUMN gallery_json TEXT NOT NULL DEFAULT '[]';

-- 本地精选图集先写入 Immich：生产公共路径为 /images/...，不使用 /public/ 前缀。
UPDATE oss_projects
   SET gallery_json = '["/images/project-story/folder-view-1.webp","/images/project-story/immich-screenshots.webp","/images/project-story/backup-album-selection.webp","/images/project-story/facial-recognition-1.webp","/images/project-story/public-shared-link-form.webp","/images/project-story/shared-album-mobile.webp"]'
 WHERE slug = 'immich' AND gallery_json = '[]';

-- Feed 审核态只保留 pending/ignored；头条精选与编辑文案是独立展示层字段。
ALTER TABLE band_feed_inbox ADD COLUMN headline INTEGER NOT NULL DEFAULT 0 CHECK (headline IN (0, 1));
ALTER TABLE band_feed_inbox ADD COLUMN badge TEXT;
ALTER TABLE band_feed_inbox ADD COLUMN opinion TEXT;
ALTER TABLE band_feed_inbox ADD COLUMN note TEXT;

-- 013: OSS star growth history, single project category, collection observability and discovery candidates.
-- Growth metrics require 8 complete weekly buckets from GitHub stargazers/history; never backfill with seed data.

CREATE TABLE IF NOT EXISTS oss_star_weeks (
  slug TEXT NOT NULL,
  week_start INTEGER NOT NULL,
  stars_added INTEGER NOT NULL DEFAULT 0 CHECK (stars_added >= 0),
  fetched_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (slug, week_start),
  FOREIGN KEY (slug) REFERENCES oss_projects(slug)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS idx_oss_star_weeks_window ON oss_star_weeks(week_start, slug);

ALTER TABLE oss_projects ADD COLUMN category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('cloud', 'selfhost', 'ai', 'dev', 'other'));
ALTER TABLE oss_projects ADD COLUMN category_source TEXT NOT NULL DEFAULT 'seed' CHECK (category_source IN ('seed', 'manual', 'discovery'));
ALTER TABLE oss_projects ADD COLUMN category_reviewed_at DATETIME;

ALTER TABLE oss_snapshots ADD COLUMN coverage_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE oss_snapshots ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1));
ALTER TABLE oss_snapshots ADD COLUMN pushed_at TEXT;

CREATE TABLE IF NOT EXISTS oss_collect_runs (
  run_id TEXT PRIMARY KEY NOT NULL,
  started_at DATETIME NOT NULL,
  finished_at DATETIME,
  status TEXT NOT NULL CHECK (status IN ('running', 'ok', 'partial', 'failed')),
  captured INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  pending INTEGER NOT NULL DEFAULT 0,
  next_cursor TEXT
);

CREATE INDEX IF NOT EXISTS idx_oss_collect_runs_started ON oss_collect_runs(started_at DESC);

CREATE TABLE IF NOT EXISTS oss_collect_errors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  slug TEXT,
  stage TEXT NOT NULL,
  http_status INTEGER,
  error_code TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_oss_collect_errors_slug ON oss_collect_errors(slug, created_at DESC);

CREATE TABLE IF NOT EXISTS oss_project_candidates (
  repo TEXT PRIMARY KEY NOT NULL,
  name TEXT,
  url TEXT NOT NULL,
  description TEXT,
  topics_json TEXT NOT NULL DEFAULT '[]',
  stars INTEGER NOT NULL DEFAULT 0,
  language TEXT,
  license TEXT,
  pushed_at TEXT,
  category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('cloud', 'selfhost', 'ai', 'dev', 'other')),
  status TEXT NOT NULL DEFAULT 'candidate' CHECK (status IN ('candidate', 'approved', 'rejected')),
  first_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_oss_project_candidates_status ON oss_project_candidates(status, category, stars DESC);

UPDATE oss_projects SET category = 'cloud' WHERE slug IN ('chat', 'kitesurf', 'd1') AND category = 'other';
UPDATE oss_projects SET category = 'selfhost' WHERE slug IN ('immich', 'kuma', 'coolify') AND category = 'other';
UPDATE oss_projects SET category = 'ai' WHERE slug IN ('phonon', 'ollama', 'infire') AND category = 'other';
UPDATE oss_projects SET category = 'dev' WHERE slug IN ('portfolio') AND category = 'other';
-- 014: 开源头条按站点语言环境分流（zh / en），并为按语言查询补索引。
-- 按当前投递版本的 extensions.language 回填英文，其余保留默认中文。
ALTER TABLE band_feed_inbox ADD COLUMN locale TEXT NOT NULL DEFAULT 'zh' CHECK (locale IN ('zh', 'en'));

CREATE INDEX IF NOT EXISTS idx_band_feed_inbox_site_locale
  ON band_feed_inbox(site_id, locale, news_status, change_seq DESC);

UPDATE band_feed_inbox AS i SET locale = 'en'
WHERE EXISTS (
  SELECT 1 FROM band_feed_revisions AS r
  WHERE r.site_id = i.site_id AND r.seq = i.change_seq AND r.delivery_id = i.delivery_id
    AND json_valid(r.delivery_json)
    AND (lower(replace(coalesce(nullif(trim(json_extract(r.delivery_json, '$.extensions.language')), ''), trim(json_extract(r.delivery_json, '$.extensions.locale'))), '_', '-')) || '-') LIKE 'en-%'
);
