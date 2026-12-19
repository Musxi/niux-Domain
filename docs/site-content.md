# 站点内容更新

首页、项目库、搜索和项目详情共用项目数据。GitHub 快照和 Feed 投递由现有维护任务更新。自动推荐从在架项目中取最近有新版本或当前语言报道的四个项目，同日按项目库顺序排列。开发环境缺少 D1 时使用演示数据。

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
