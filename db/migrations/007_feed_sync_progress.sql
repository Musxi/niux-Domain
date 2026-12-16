-- Apply once to a complete 006 database. Old cursors carry no information
-- about whether the last page was final. The next successful pull sets it.
ALTER TABLE band_feed_sync_state ADD COLUMN has_more INTEGER CHECK (has_more IN (0, 1));
