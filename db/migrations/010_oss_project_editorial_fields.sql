-- 010: 项目主档补齐首页/详情需要的编辑文案字段。
-- desc 用于卡片与详情副标题，headline 用于详情导语；旧数据默认空串由读取层兜底。
ALTER TABLE oss_projects ADD COLUMN desc TEXT NOT NULL DEFAULT '';
ALTER TABLE oss_projects ADD COLUMN headline TEXT NOT NULL DEFAULT '';
