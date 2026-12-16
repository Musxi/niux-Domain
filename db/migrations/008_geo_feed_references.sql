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
