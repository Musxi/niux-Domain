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
