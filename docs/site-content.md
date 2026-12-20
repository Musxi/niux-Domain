# 站点内容更新

首页、项目库、搜索和项目详情共用项目数据。GitHub 快照和 Feed 投递由现有维护任务更新。自动推荐从在架项目中取最近有新版本或当前语言报道的四个项目，同日按项目库顺序排列。无 D1 时，只有开发环境显式设置 `ALLOW_OSS_DEMO=true` 才显示演示数据。

## 开源头条与项目关联

每站点从最新 96 条有效投递中按语言、来源和开源相关性筛选，去重后每种语言最多显示 40 条。超过上限时，为最近有报道的至多 10 个项目各保留一条最新动态，其余按时间补足，最终仍按日期倒序展示。列表外的有效原稿仍可按 ID 查看详情。忽略、撤回、被取代的版本均退出列表和详情。上游若能提供准确的 `extensions.language`、单篇原文地址及项目 `relatedSlug`，可以减少误筛。聚合来源的多个链接不能唯一确认原文时，稿件留在收件箱。来源缺少正文时显示简讯。

项目关联使用有效的项目标识、GitHub 仓库地址或明确的 owner/repo。共享仓库的根版本不会分配给子模板。项目快照确认成功采集的独立仓库发版在最近 30 天内可生成双语动态，普通发版只进入动态流。默认显示精选，零精选时显示动态流。首页推荐、项目库和新闻侧栏使用同一项目和稿件标识。

## 翻译和巡检

现有 `platform-maintenance.yml` 每六小时执行一次。Feed、项目采集、编辑内容同步完成后，翻译任务向 `POST /api/admin/intelligence/translations` 请求待译稿件。只有请求计划与提交结果的步骤接收维护凭据。翻译进程只拿标题和短摘要，机器译稿保留来源、日期、原始标题和项目关联，不复制未经翻译的正文、意见和精选标记。机器翻译可能误译术语或语气，读者可回看原题和原文。

- 翻译缓存使用现有 `system_settings`，按站点、投递 ID 和变更序号核验。更新原稿后旧译稿立即失效，重复执行只处理缺失或无效译文。无需 D1 迁移。
- 在 Linux runner 用 CPU 执行 Qwen3-4B-Instruct-2507 Q4_K_M。模型首次下载约 2.50 GB，以 `scripts/news/models.json` 中的版本和 SHA-256 校验，缓存仅含权重。无待译稿件时跳过下载和推理。需计入 GitHub Actions 运行时间、网络与缓存占用。
- `NIUX_NEWS_TRANSLATION=false` 暂停新译稿生成，已存译稿继续按当前投递版本读取。生产环境设置 NIUX_NEWS_TRANSLATION_READ=false 可独立停止读取译文。健康接口 newsContract 为 1 时才运行补译和新版巡检。翻译中断时，原文、已核验译稿和项目发版仍可展示。
- 使用 `NIUX_SITE_URL=https://niux.com node scripts/news/audit.mjs` 只读检查。每种语言至少 3 条内容、至少 1 条关联在架项目，最近两个上海日期日差内有 Feed 原稿或译稿。快照不能早于 UTC 昨天。公开首条、详情、源地址和语言都需匹配。两版 Feed 原稿至少 80% 有同源、同项目译稿。发版不计入该比例。
- 供稿数量、时效、关联及配对率不达标时告警。语言、来源和首篇一致性等检查失败时，Actions 任务失败并在运行摘要和错误注解中列出原因。外部邮件或聊天提醒取决于现有通知设置。先核对 Feed 是否有相关投递，再核对采集覆盖率、译稿拒收数量和公开页面。发布后先手动执行一次，再核对下一轮自然触发记录与新增投递。

## 发布一版编辑内容

在已部署新版接口后，设置 Actions 变量 NIUX_SITE_CONTENT_SYNC=true。维护任务每六小时使用已有 NIUX_SITE_URL 和 CRON_SECRET 运行 node scripts/sync-site-content.mjs。仓库模式使用 site-content.json 作为唯一来源。外部自动化也可以直接提交完整 JSON 到 POST /api/admin/site-content，使用维护任务的 Bearer 认证。独立发布时关闭仓库模式，避免旧版本重复提交。

每次提交完整覆盖层，revision 为递增正整数。相同版本和内容可以重复执行。相同版本不同内容或旧版本返回 409。撤销更新时用更高版本重新提交上一版。省略字段会恢复基础数据，遗漏前一版的新增文章也会移除该文章。单次上限 900000 字节。后台「系统设置 → 品牌与 CMS 文案」显示已同步版本。手动推荐优先于清单 picks，清单省略 picks 时使用动态排序，空数组关闭推荐。标题和副标题留空时使用清单文案。

```json
{
  "revision": 2,
  "projects": [{
    "slug": "immich",
    "zh": { "desc": "在自己的服务器上备份手机照片" },
    "en": { "desc": "Back up phone photos to your own server" }
  }],
  "zh": { "heroTitle": "发现值得部署的开源项目" },
  "en": { "heroTitle": "Discover open source projects to deploy" }
}
```

项目支持按语言覆盖 desc、headline、lead、view、needs、action、tags。两种语言共用 env、art、gallery、docsUrl、tryUrl、modelUrl。图片使用已有 /images/ 路径或 HTTPS 地址。仅接受项目库内已有项目。新增项目走候选审核流程。

zh 和 en 下可写 faqs（整组问答）及 guides（按 slug 覆盖或新增，两个语言必须配对）。指南字段和校验规则见 src/lib/server/siteContent.ts。帮助列表、详情、价格页问答、结构化数据、站点地图和 llms 索引使用同一份指南数据。社区、用户作品、域名和价格配置仍走各自的业务接口。

定时采集读取公开仓库 README 的功能列表和同仓库截图，最多各三项。子目录和共享仓库跳过仓库级介绍与配图。保留人工图集和文案。暂时读取失败沿用已有功能与截图。没有观点时按算力标签或发布版本给出部署建议，可通过 view 覆盖。
