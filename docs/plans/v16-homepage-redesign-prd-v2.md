# NiuX 首页改版落地方案 v2.0（聚焦首页 · 复用 feed · 增长型项目库）

> 版本：v2.0 · 2026-12-16 · 作者：司南（产品）
> 取代 `v16-full-redesign-prd.md`（v1.0）。v1.0 的问题：没读关联项目就臆测方案，把 feed 已解决的内容问题重造了一遍、把增长型项目库当成固定 10 个项目的迁移、把已基本完成的后台又规划了一遍。
> 本版所有结论来自实际读取的设计稿与四个项目源码/工作记录，逐条附证据位置。

---

## 0. 先纠错：v1.0 错在哪，v2.0 怎么改

| # | 用户纠正 | v1.0 的错误 | v2.0 的修正（有据） |
|---|---|---|---|
| 1 | feed 解决了内容问题 | 要新建 `oss_news` 表、标注页、新闻采集器 | **头条直接复用现有 `band_feed_inbox`**：feed 采集/聚类/AI 改写/审核/发布已完整（`feed-api-band/docs/architecture.md` §4、§8），niux 侧收件箱同步 + `news_status` 审核 + ACK 回执已落地（`src/lib/server/bandIntelligence.ts` 全 895 行）。不造新表、不造后台。 |
| 2 | 每天更新、无限增加，本来就是个项目库 | 问"先迁 10 个还是扩充"，把设计稿 10 条当全部 | **项目库是持续增长的数据集**：设计稿 `app.js` 的 10 个只是示例（`projects{}` + `gh-data.js` 8 条快照）。真实分工早已写明：niux 自采 GitHub/HF 结构化数据、存 Star 每日快照算增量、分析部署兼容性；feed 只给通用资讯，新闻↔项目关联由 niux 处理（`workstodo/projects/niux.com/TODO.md` L30）。 |
| 3 | 令牌自己的 | 问个人 PAT vs GitHub App | **用用户自己的 GitHub token**，走环境变量/Secrets，不再做选型问答。 |
| 4 | 后台是"自有内容管理 + feed 能力"结合体，本次主要做首页 | 规划后台标注页、内容评审责任人 | **本次范围收缩到首页**（+ 首页点进去的项目详情、news 页）。后台按"已基本完成"处理，不列入本期。 |

**一句话定位**：本期是「首页换骨」——照 v16 设计稿把首页重做成"左侧栏 + 项目库货架 + 开源头条 + 域名/GEO 双 Tab"，数据接到真实来源；后台不动、feed 不动、auth 不动。

---

## 1. 范围（本期做什么 / 不做什么）

### 做
| 页面 | 对应设计稿 | 关键结构 |
|---|---|---|
| `/` 首页 | `v16/index.html` | 左侧固定侧栏（品牌 / 首页 / 开源头条 / 开发者域名 / GEO / 登录态）；主区「项目介绍」货架（卡片含 stars、语言、Forks、提交热力条）；右侧「开源头条」栏；底部「开发者域名 / GEO」双 Tab；搜索、收藏、分类筛选、详情抽屉 |
| `/news` 开源头条 | `v16/news.html` | 同一左侧栏；头条列表按 topic（精选/最新/项目更新/AI/开源生态）+ 来源筛选；标题打开侧栏看摘要/NiuX 观点/关联项目 |
| `/p/{slug}` 项目详情 | `v16/immich.html` | 项目长文（headline / lead / NiuX 观点 / 分节正文）+ 右侧「项目资料」facts 卡（部署方式、许可、正式版、Star、快照日期）+ 截图灯箱 |

### 不做（明确排除，避免再跑偏）
- **后台改造**：`/admin/*`、内容管理、feed 收件箱后台 —— 按现状复用，本期不碰。
- **feed 项目**：不改 `feed-api-band` 任何代码；头条消费它已有的投递。
- **auth 项目**：不改登录/主题下发，沿用已完成的 `@band-auth/web` 接入。
- **GEO 业务**：双 Tab 的 GEO 只做入口链接到现有 `/geo-studio`，不改检测逻辑。
- **主题**：继续 terminal 单主题（ThemeSpec v1，`design/niux-terminal.theme.json` 唯一 hex 源），不再引入 editorial/directory 切换。

---

## 2. 数据联络（本期核心，全部落到真实表 / 真实能力）

数据分两条线，**互不混用**：一条是"项目库"（niux 自己的，持续增长），一条是"开源头条"（feed 的，niux 只做筛选展示）。

### 2.1 项目库线（niux 自采，每天增长）

```
GitHub REST API / Hugging Face API
        │  你自己的 token，定时增量拉取
        ▼
  D1: oss_projects（项目主档，一行一个项目）
        │  一个项目多行快照
        ▼
  D1: oss_snapshots（每日快照：stars/forks/issues/langs/weeks/commits/release）
        │  按 slug 拼装
        ▼
  首页项目货架 / 项目详情 facts 卡
```

- **来源**：GitHub 仓库结构化数据（stars/forks/issues/license/languages/52 周提交/release）+ Hugging Face 模型数据。字段严格对齐设计稿 `gh-data.js`（`stars/forks/issues/license/langs/weeks/commits/activeWeeks/peak/release/updated`）。
- **增长方式**：不是"导入 10 个"。采集器按配置清单（`content/projects.yaml`：repo 地址 + 是否展示 + 排序）增量拉取；新项目加一行配置即进入库，无需改代码。首页货架默认展示最新/精选 N 条，可"展开更多"——设计稿 `#shelf` + `#more` 就是这个交互。
- **令牌**：用用户自己的 GitHub token，存 Cloudflare Secrets（`GITHUB_TOKEN`）。匿名 60 次/小时只够演示，正式每日增量必须带 token；不做 PAT/App 选型，后续要升 App 是运维层面的替换，不影响表结构。
- **频率**：每日一次（复用现有 GitHub Actions 6 小时维护任务或新增一条 cron），失败读上一份快照并在页面标注"数据快照 · YYYY.MM.DD"（设计稿 facts 卡已有此行）。
- **编辑性内容**（headline / lead / NiuX 观点 / 部署前置 needs / 分节正文）：这是"项目介绍"的灵魂，GitHub 抓不到。作为 `oss_projects` 的字段随项目走，在**现有后台**的项目编辑能力里维护（用户：后台已基本差不多了），本期不新建内容评审流程。设计稿 `app.js` 的 `projects{}`、`intros{}`、`copy{}` 提供了 10 条现成文案可直接作为初始数据。

### 2.1.1 SDK 归属硬约束（用户三次强调，最高优先级）

**原则**：auth 和 feed 的 SDK 接进来，就用**对方提供的界面和内容**；niux 不重复写这两个库已经提供的东西，只做**风格匹配**。

SDK 提供两类能力，分界必须先分清，"不重复写"对两者的含义不同：

| SDK 提供 | 怎么用 | 风格怎么匹配 | niux 禁止做什么 |
|---|---|---|---|
| **auth 官方登录弹窗**（`@band-auth/web`） | 直接挂载官方弹窗（`AuthModalRoot` + `bandAuthModal` 已落地） | auth 管理台下发 `branding.theme`（ThemeSpec v1），或宿主按 SDK 契约传主题 | ✗ 不自绘登录表单/验证码/注册页；✗ 不在本地重写弹窗交互 |
| **feed 官方 Studio 界面**（`mountFeedEmbed` / `<feed-studio-embed>` / `FeedStudio` iframe） | 需要 feed 管理/创作界面时，挂官方组件；**iframe 只挂载一次**，`themeSpec` 驱动 | 宿主传 `ThemeSpec v1`（`design/niux-terminal.theme.json`），`setThemeSpec` 热更新不重载 | ✗ 不在 niux 重画 feed 的 apps/catalog/agents/deliveries 等管理界面；✗ 不注入 CSS/HTML 改其样式 |
| **feed 纯数据**（`/v1/signals`、`/v1/delivery-changes`；SDK `listSignals`） | 取干净信号/投递数据，**按本站组件自己绘制**（`embed-theme-guide.md` L19 官方允许） | 沿用 niux terminal 组件与样式 | ✗ 不重写 feed 的采集/聚类/改写/审核逻辑；✗ 不在客户端重造内容 |

**逐处归属判定（本期三页）**：

| niux 页面元素 | 归属 | 依据 |
|---|---|---|
| 侧栏「登录」→ 登录弹窗 | **auth 官方弹窗** | 已接入，风格 = auth `branding.theme` |
| 开源头条栏 `#digest` / `/news` 列表 | **feed 数据 + niux 自绘** | 官方明确允许"只取数据自己画"；且需叠加 niux 特有的"关联项目/NiuX 观点"，官方 UI 不含这些 |
| 项目库货架 `#shelf` / 详情页 | **niux 自有**（GitHub/HF 数据，非 SDK 范畴） | SDK 无项目库能力 |

**验收加一条门禁**：全站 grep 不得出现自绘登录表单（`sign-in/email` 自绘 `<form>`）、feed 管理界面的本地重画组件；feed 若需官方 UI，必须是 `@band-feed/sdk/embed` 挂载或 `themeSpec` 配置，不得手搓。

### 2.2 开源头条线（feed 提供，niux 只筛选展示）

```
feed-api-band（采集/聚类/AI改写/审核/发布）
        │  已有 /v1/delivery-changes 增量同步
        ▼
  D1: band_feed_inbox（已落地：revisions + inbox + news_status 审核）
        │  news_status=通过 + 非 withdrawn
        ▼
  首页头条栏 #digest  /  /news 列表 #dispatches
```

- **不造轮子**：头条内容 fully 由 feed 供给。niux 现有 `bandIntelligence.ts` 已经完成"拉取变更→版本化入库→news/GEO 双维审核→ACK 回执"全链路。本期首页只读 `news_status` 审核通过的条目。
- **topic 分类**：设计稿 topic = 精选/最新/项目更新/AI/开源生态。feed 投递带 `content` + `citations` + `tags`；分类用投递自带标签映射，不新造标注后台（复用现有 inbox 的 review 操作即可）。
- **新闻↔项目关联**：设计稿每条头条可关联一个项目（`id` 字段）。niux 侧按 feed 投递的 URL/来源与 `oss_projects` 的 repo URL 做匹配（工作记录 L30：新闻与项目关联由 niux 处理），匹配不到就展示为纯资讯条目。
- **来源可查**：每条头条展示 source + 日期 + 原文链接（设计稿 `news[]` 的 `source/date/url`），对应 feed 投递的 `citations[0]`。

### 2.3 两条线的分工边界（写进页面注释，防止混淆）

> 项目库回答"它是什么、适合谁、怎么开始"；开源头条记录"版本变化、维护动态、我们的判断"。两者互补不重复——这正是设计稿 `index.html` L55-56「项目介绍与头条怎么分工」的原话。

### 2.4 新增 D1 表（仅项目库，迁移 009）

| 表 | 主键 | 关键字段 |
|---|---|---|
| `oss_projects` | slug | name, desc, headline, lead, view（NiuX 观点）, needs, docs_url, repo_url, tags_json, deploy_tags_json, display_order, status, updated_at |
| `oss_snapshots` | (slug, snapshot_date) | stars, forks, issues, license, langs_json, weeks_json, commits, active_weeks, peak, release_json, captured_at |

头条**不新增表**，只读 `band_feed_inbox`。迁移号落地前与 `db/migrations/` 现有最大号核对（当前 008）。

---

## 3. 如何实现（四波次，可并行项标注）

| 波次 | 内容 | 依赖 | 完成判据 |
|---|---|---|---|
| **W1 首页骨架** | 新建 TerminalLayout（左侧栏壳）+ Sidebar.astro + 首页视图重写（项目货架 / 头条栏 / 双 Tab / 搜索 / 收藏 / 抽屉）；样式沿用 terminal token，禁硬编码 hex | 无（token 已就绪） | 首页结构与设计稿逐块对齐；移动端抽屉可用 |
| **W2 数据底座** | 009 迁移 + `ossStore`（按 slug 拼装）+ GitHub/HF 采集任务（用户 token）+ 项目编辑落库；头条读 `band_feed_inbox` | W1（数据契约已冻结） | 首页数字来自 D1 且标注快照日期；头条来自 feed 审核通过条目；无客户端硬编码项目常量 |
| **W3 落点页** | `/news` 头条页 + `/p/{slug}` 项目详情页（长文 + facts 卡 + 截图灯箱） | W1、W2 | 从首页点头条/项目能进对应页，数据一致 |
| **W4 门禁 + 实测** | 浏览器结构断言脚本 + 全量 lint/test/build + 真实浏览器回归 | W1–W3 | 结构门禁全过、0 console error、移动端无溢出 |

**关键实现约定**：
- 左侧栏是**新的壳层组件**，不是改现有顶栏 Header；现有 44 页的顶栏本期不动（只首页三页换壳），避免范围爆炸。
- 项目货架、头条栏的交互（筛选/收藏/抽屉/双 Tab）参考设计稿 `app.js`，但**数据从 SSR 注入**，不在客户端写死 `projects{}`/`news[]`。
- 遵循既有工程约束：禁空 catch、禁缺密钥静默降级、禁 mock 代替真实运行时验收（`feed-api-band/AGENTS.md` L29）。

---

## 4. 验收标准（防"只换色"重演）

上次跑偏的根因是验收只测颜色。这次把**结构**写成硬门禁，进 `tests/browser-smoke.py`：

- [ ] 首页存在 `aside.sidebar#sidebar`，含品牌 + 首页/开源头条/开发者域名/GEO 四项导航 + 登录态区
- [ ] 当前项有 `aria-current`，点击头条/GEO 跳对应路由
- [ ] `section#projects` 项目卡片 ≥ 配置清单条数，卡片含 stars/语言/Forks/提交热力条，数字来自 D1（grep 无 `const projects=`/`gh-data.js` 引用）
- [ ] `aside.newsRail #digest` 头条栏有内容，条目来自 feed 审核通过项
- [ ] `section#domains` 存在两个 `role=tab`（开发者域名 / GEO），切换生效
- [ ] 移动端 390px：抽屉按钮可开合侧栏，无横向溢出
- [ ] `/news` 有 topic 筛选，`/p/{slug}` 有 facts 卡与快照日期
- [ ] 全路由 0 console error / 0 pageerror / 0 失败请求；`data-theme=terminal` 且 primary=61 220 151
- [ ] **SDK 归属门禁**：无自绘登录表单、无本地重画 feed 管理界面；登录走 `@band-auth/web` 官方弹窗，feed 官方 UI（若用）走 `@band-feed/sdk/embed` + `themeSpec`，风格匹配只靠 ThemeSpec 配置

---

## 5. 需要用户确认的（只剩一件，其余已按判断定）

- **项目库初始清单**：用设计稿 `app.js` 的 10 个项目作为第一批入库并展示（推荐，文案现成），还是你另有一份清单？——这决定 W2 的种子数据，不阻塞 W1 首页骨架。

其余已按你的纠正直接定，不再回问：令牌用你自己的 / 头条走现有 feed / 后台本期不碰 / 项目库按增长型设计。

---

## 附录：证据位置（可复查）

- 设计稿结构：`niux-morning/v16/index.html`（L25-123）、`news.html`（L25-66）、`immich.html`（L5-50）
- 数据契约：`v16/app.js`（`projects{}`/`intros{}`/`news[]`/`copy{}`）、`v16/gh-data.js`（8 仓库快照字段）
- feed 能力：`feed-api-band/docs/architecture.md`（§1 双轨、§4 采集/聚类/agent、§8 MCP 内容域）
- niux feed 对接：`niux.com/src/lib/server/bandIntelligence.ts`（同步/审核/ACK 全链路）
- 分工与现状：`workstodo/projects/niux.com/TODO.md`（L7 V16 待实施、L30 开源头条分工）、`worklog/2026-12-16.md`（18:12–19:43 方案与修复演进）
- 主题单一源：`niux.com/design/niux-terminal.theme.json`、`src/lib/theme-spec.ts`
