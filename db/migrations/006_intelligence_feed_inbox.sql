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
  last_error TEXT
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
