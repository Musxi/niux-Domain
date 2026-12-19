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
