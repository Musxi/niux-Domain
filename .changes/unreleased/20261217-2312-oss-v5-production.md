---
type: added
---
首页新增今日内容区块，开源头条新增品类热度/增速看板并把项目库收拢到 /news#library；新增 GitHub 星标周桶采集、批次游标、候选项目池与 012/013 D1 迁移；修复页脚明文邮箱、miniSpark 转义与英文跳转等问题。
- 上线动作：需先备份并按顺序在 D1 应用 012_oss_gallery_and_editorial.sql 与 013_oss_growth.sql，核对 GITHUB_TOKEN/维护工作流配置后运行一次采集
- 下游影响：无
