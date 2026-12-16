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
