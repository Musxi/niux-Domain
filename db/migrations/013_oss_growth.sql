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
