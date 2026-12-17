# Changelog

每次正式发版一个章节，由 `node scripts/release.mjs` 从 `.changes/unreleased/` 里的更新碎片自动归档。
版本号格式：`<SemVer> (<YYYYMMDD>v<N>)`，日期按北京时间计算；Git Tag 为 `v<SemVer>-<YYYYMMDD>v<N>`。

> `1.0.0 (20261207v1)` 是版本体系启用前的历史汇总，对应 2026-12-07 及之前 `main` 上的全部改动。
> 当时没有打 Tag，所以这一节没有对应的 Git Tag；从下一次 `node scripts/release.mjs` 开始每个版本都有 Tag。

## [1.0.0 (20261217v3)] - 2026-12-17

### Fixed
- 修复首页读取 D1 头条时引用不存在的列导致整体回退种子快照的问题

  - 上线动作：重新部署生产站点
  - 下游影响：无

## [1.0.0 (20261217v2)] - 2026-12-17

### Fixed
- 移除仓库根残留的 functions 目录，避免 wrangler pages deploy 在打包阶段因失效的 bootstrap 引用而中断生产部署

## [1.0.0 (20261217v1)] - 2026-12-17

### Added
- 接入统一发版体系：`node scripts/release.mjs`、`src/version.ts`、`.changes/` 更新碎片、`.githooks/` 与 `release.config.json`。

  - 新增 `src/version.ts` 作为版本号单一真相源，`package.json` 增加 `buildVersion`；新增公开接口 `/api/health` 返回当前版本
  - 新增 `ci.yml`（推 `main` 只跑 lint、测试与构建）与 `deploy-production.yml`（推 `v*` Tag 才部署，部署前校验 Tag 与 `src/version.ts` 一致）
  - 构建号按北京时间，以远端已有 Tag 为准防两台机器撞号
  - 上线动作：需先在 Cloudflare 后台关闭该 Pages 项目的"自动部署生产分支"，并把 Pages 项目名配置到 GitHub Actions 变量 `CLOUDFLARE_PAGES_PROJECT`
  - 下游影响：无
- Feed 变更流支持分页追赶、游标恢复及回执重试；总览保留上次同步进度和失败原因。新闻与 GEO 各自审核，确认实际采用结果后才写入终态回执。

  - 上线动作：先用 D1 初始化工作流预检结构，按计划升级至 008。已有完整 006 的库会保留旧游标，下次成功同步后显示进度。确认 Feed 已提供变更流及 ACK 接口，核对租户的 Site ID。
  - 下游影响：仅新闻忽略或 GEO 审核不会发送 Feed 终态回执。
- GEO 引用缺口支持按问题展示管理员审核并单独公开的 Feed 选题参考，含标题、原文及发布日期，不计入引用命中。

  - 上线动作：通过 D1 初始化工作流检查并按需升级至 008，确认 Feed 同步已追平。
  - 下游影响：已批准的历史材料不会自动展示。管理员可单独撤下，修订、撤回或发布超过 30 天的材料不再进入新报告；展示与撤下不发送回执。
- 补充 GEO 产出质量优化方案，列出事实覆盖、引用证据与资源消耗的验收标准（仅文档）。

### Changed
- GEO 深度诊断复用页面响应并按目录抽样，最多检查 500 条同源路径的抓取规则；工作台按用户读取域名，生成资产时优先采用近期实测信息，公开索引使用双语独立链接与可核实的日期。
- 区分 GEO 技术评估与实际引用证据，避免就绪、提交和模拟结果被误读为收录或引用保证

  - 盲测命中只认属于目标域名的直接搜索来源；标题推断、旧格式记录单独标示
  - What-If 和营销页只描述技术评分与平台就绪估算；实际 AI 来源由同题联网盲测核验
  - 上线动作：无
  - 下游影响：无
- Align Feed admin configuration and intelligence screens with the multi-page sync, cursor reset, local review, webhook deduplication, and rate-limit contract

  - 上线动作：无
  - 下游影响：管理端会展示 Webhook 来源限流的 Retry-After 等待提示；不改变服务端限流策略。
- GEO 公开索引仅查询可注册后缀和公开在售域名；诊断排除 HTML 占位页、失效事实及不完整地图，保留零跳转配置。
- 对齐 Auth 1.0.0 登录形态（hosted/custom 与 loginUiMode）及端点登记说明、Feed 1.0.0 /v1/selfcheck 平台版本与额度信息，并清理公开登录、GEO、帮助指南与举报页面中的服务商名称或旧大写品牌，统一可见品牌为 NiuX；修复保存 Feed 配置后 badge 更新的客户端脚本引用错误

  - 上线动作：无（Auth 应用控制台需确认 Redirect URI、Post Logout Redirect URI、Back-Channel Logout 已登记；/t/ 兜底 Issuer 仅支持 hosted）
  - 下游影响：公开认证、GEO、帮助指南与举报页不再出现第三方服务商名称，可见品牌统一为 NiuX；管理后台 Band 生态接入页补充 Post Logout Redirect URI 与 /t/ 兜底路径限制提示，Feed 自检显示平台版本、额度、来源数与建议。
- 统一公开联系方式规范：中英文页脚与举报页安全联络入口改为语义化链接文字（联系安全团队 / Contact Security、联系我们 / Contact），邮箱仅保留在 mailto 链接目标中；举报接口限流与预算提示移除邮箱明文并引导回举报页安全联络入口。

  - 上线动作：无
  - 下游影响：无
- 接入 auth ThemeSpec v1 配置主题，统一登录/控制台语义色、圆角、字体与禁用/焦点/错误态，并补充 9 组契约向量测试。

  - 上线动作：无（现有主题写入会经 `validateThemeSpecForWrite` 严格校验，沿用 admin 配置通道）
  - 下游影响：无（未修改 auth 仓库；`@band-auth/js/theme` 发布后可直接替换本地同契约解析器）

### Fixed
- AI 可见度实测区分盲测与品牌对照、搜索来源与正文链接，标明标题推断，支持回填近期问题进行同题复测。
- D1 初始化默认只检查，写入需显式确认；迁移前后校验库结构，并与每六小时的维护任务互斥。
- GEO 发布在同一笔事务中核对注册状态、版本、名额和余额，保存托管文件和扣费回执；同一操作号重试不再重复扣费。

  - 领取、升级、购买与调账同步记录积分流水。生成配置前先检查余额，生成成功后再扣费。
  - 接口调用方重试发布时复用 `operationId` 和原始请求，传入 `expectedVersion` 防止覆盖新版本。
- 修复登录入口使用自绘兜底表单、缺少真实统一账号弹窗与社交/人机校验的问题：接入已 vendored 的 `@band-auth/web` 官方登录弹窗及同源 BFF 桥接路由，登录页只作为弹窗宿主，并移除本地演示账号快捷登录与自绘密码/验证码/注册表单。

  - 上线动作：无（`@band-auth/web` 已随仓库 vendored 打包；社交登录与人机校验由统一账号租户配置决定，未配置时弹窗仅展示邮箱密码）
  - 下游影响：无

## [1.0.0 (20261207v1)] - 2026-12-07

### Added
- 平台能力：管理端生命周期与套餐控制、v1 DNS API、滥用举报中心与测试套件（提交 b8e7277）
- 004 schema 重建、多 DNS 适配器、安全扫描器与 API 限流（提交 f3f861f）
- 匿名 HTML 边缘缓存、自托管字体与 WebP 资源（提交 af2400c）

### Changed
- 强制主加密密钥、7 天吊销、代理白名单与 12KB 图标子集（提交 abe9efd）

### Fixed
- 付费标记、DNS 记录守卫、上游更新处理与维护任务韧性加固（提交 0f0da8e）
- 上游吊销 / 解密失败改为 fail-closed，并支持多 NS 记录（提交 4f1baae）
