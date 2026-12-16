# NiuX v16 改版全局方案（PRD）：信息架构 · 数据联络 · 实现路径

| 项 | 内容 |
|---|---|
| 文档版本 | v1.0 |
| 日期 | 2026-12-16 |
| 设计源（权威） | `~/.codex/visualizations/2026/12/12/01a26b33-.../niux-morning/v16/`：`index.html`、`news.html`、`immich.html`、`app.css`、`app.js`、`gh-data.js`、`art/` |
| 技术方案依据 | `docs/plans/v16-terminal-design-landing.md` v1.3（ThemeSpec v1、三仓归属、D1–D6 决策） |
| 项目说明依据 | `AGENTS.md`、`SPECIFICATION.md`、`db/schema.sql` + `db/migrations/002–008`、`src/lib/server/{store,bandFeed,bandIntelligence}.ts`、`.github/workflows/platform-maintenance.yml` |
| 目标 | 按 v16 设计原文重建信息架构（左侧导航 + 项目首页 + 头条页 + 项目详情），把"数据联络"落到真实表与定时任务，给出可验收的实现路径 |
| 状态 | 待评审 |

**变更记录**

| 版本 | 日期 | 内容 |
|---|---|---|
| v1.0 | 2026-12-16 | 初稿。纠正信息架构偏差；补齐数据联络设计；给出五波次实现与结构验收 |

---

## 1. 背景与现状纠偏

### 1.1 为什么有这份文档

2026-12-16 的浏览器核查发现：当前 `/` 是**域名注册营销页 + 顶部横向导航**，而 v16 设计原文是**左侧侧栏 + 开源项目列表首页**。两者不是同一套信息架构。此前工作完成了 ThemeSpec 标准化、auth/feed 接线、工程化与安全修复（地基），但**页面结构与内容（房子）未落地**。本方案以设计原文为准重建，并把数据从原型常量改为真实来源。

### 1.2 设计原文的事实核对（逐项，避免再次跑偏）

| 页面 | 设计原文结构 | 依据 |
|---|---|---|
| `index.html` | 左侧 `aside.sidebar`（品牌 + 折叠 + 4 项主导航 + 账号区）；顶栏仅"搜索 ⌘K + 收藏"；`<main>` = 紧凑 hero → `#projects` 项目列表（可筛选/展开）→ 右侧 `#digest` 开源头条栏 → `#domains` 域名/GEO 双 Tab 面板 → 页脚 | `index.html` L25–121 |
| `news.html` | 同款左侧栏；`<main class="newsPage">` = 页头 + `#dispatches` 头条列表（精选/最新/项目更新/AI/开源生态 分类 + 来源筛选 + 展开）+ "怎么读开源头条"说明 | `news.html` L26–48 |
| `immich.html` | 另一套文章版式：hero（标题/导语/行动按钮/封面图集）→ `NiuX 观点` → 分节正文（外部图库/备份/查找/共享/部署）→ 侧栏"项目资料 + 目录" → 代码活跃度图 | `immich.html` L12–49 |
| 数据原型 | `gh-data.js`（8 个 repo 的 stars/forks/issues/license/languages/weeks/commits/release）；`app.js` 内 `projects`（10 个项目的编辑文案）与 `news`（10 条头条）均为客户端常量 | `app.js` L6–76 |

**结论**：项目介绍文案 + GitHub 客观数据 + 头条是三类不同性质的数据，生产环境必须分层落地（见 §4）。

### 1.3 现状能力盘点（可复用，不重造）

| 能力 | 现状 | 复用方式 |
|---|---|---|
| ThemeSpec v1 主题 | 已标准化，terminal 单主题生效，实测 primary `61 220 151`、bg `rgb(11,17,23)` | 直接复用，不改 |
| auth 登录弹窗 / feed 主题 | 按 SDK 配置，已通过浏览器验证 | 直接复用，不改 |
| D1 / Store | 39+ 张表，`band_feed_*`（deliveries/revisions/inbox/ack/sync_state）、`geo_*`、域名/用户/审计齐全 | 头条复用 Feed 表族；新增 3 张内容表 |
| 定时任务 | `.github/workflows/platform-maintenance.yml` 6 小时 cron，带 `CRON_SECRET` 与 `FEED_SYNC_BATCHES` 参数 | 新增项目同步批次，沿用同一鉴权与并发组 |
| Feed 同步 | webhook 验签 + `syncFeedChanges` + `dispatchPendingFeedAcks` | 头条入库复用，不重写采集 |
| 浏览器测试 | `tests/browser-smoke.py`（本次新增，8 桌面页 + 3 移动页） | 扩展结构断言（见 §7） |

---

## 2. 产品目标与成功指标

| 目标 | 成功指标（可测） | 口径 |
|---|---|---|
| G1 信息架构对齐 v16 | 首页存在左侧栏（4 项导航、`aria-current`）、项目列表 ≥10 项、头条栏、域名/GEO 双 Tab；浏览器 DOM 断言全过 | `tests/browser-smoke.py` 结构用例 |
| G2 数据真实化 | 项目卡片 stars/forks/提交图来自 D1 快照且标注"更新于 YYYY-MM-DD"；无客户端硬编码项目常量 | 页面文本 + code grep `gh-data.js|const projects=` 无命中 |
| G3 闭环可达 | 项目首页 → 项目详情 → 部署链接/GEO 检测；头条 → 关联项目；左侧栏四项均可达 | 点击流用例 |
| G4 不破坏既有 | lint / test / build 全过；域名、GEO、后台、中英文路由无回归 | CI + 全站回归 |

**非目标（本期不做）**：不引入 editorial/directory 主题；不改 auth/feed 源码；不改 URL 与 SEO 输出；不做项目评分/部署难度评级（设计原文明确不做）。

---

## 3. 信息架构与页面清单

### 3.1 导航结构（对齐设计原文，层级 ≤2）

```
左侧栏（全站固定，232px / 折叠 66px）
├── 首页            → /            项目介绍 + 头条栏 + 域名/GEO 双 Tab
├── 开源头条        → /news        头条列表（分类 + 来源筛选）
├── 开发者域名      → /#domains    现有域名查询能力，锚点进入双 Tab
└── GEO 检测与优化  → /geo-studio  现有 GEO 工作台
   账号区（SSR）：登录/用户名 + 我的域名/收藏/GEO/积分/套餐 + 退出
顶栏：搜索 ⌘K（查项目与头条）+ 我的收藏
```

### 3.2 页面清单与优先级（MoSCoW）

| 编号 | 页面/路由 | 核心内容 | 优先级 | 数据依赖 |
|---|---|---|---|---|
| R-01 | `/` 首页 | 左侧栏 + hero + 项目列表 + 头条栏 + 双 Tab | Must | §4 A/B/C |
| R-02 | `/news`、`/en/news` | 头条列表 + 分类筛选 + 详情侧栏 | Must | §4 C |
| R-03 | `/projects/[slug]`、`/en/projects/[slug]` | Immich 式文章详情 + 项目资料 + 活跃度图 | Must | §4 A/B |
| R-04 | 左侧栏/顶栏/账号区/搜索弹窗组件 | 全站复用壳层 | Must | `Astro.locals.user` |
| R-05 | `/geo-studio`、`/marketplace`、`/pricing`、`/guides`、`/suffix`、`/domain`、`/help`、`/report`、`/login`、`404` | 换 terminal 壳，保功能 | Should | 现有 |
| R-06 | `/dashboard/*`、`/settings/[id]` | 换壳，保留功能 | Should | 现有 |
| R-07 | `/admin/*`（11 页） | 换壳，保留权限/表格/批量操作 | Should | 现有 |
| R-08 | 英文版 `/en/**` 对齐 | 文案补全 + 回归 | Could | 现有 |
| R-09 | 项目列表筛选/展开、头条分类/来源筛选、收藏、⌘K 搜索 | 交互完整 | Should | §4 |

> 范围控制：R-01~R-04 构成最小可行闭环（首页即 v16 原样），先交付；R-05~R-09 按波次跟进。

---

## 4. 数据联络（核心）

### 4.1 数据分层模型

| 层 | 性质 | 内容 | 落地位置 | 更新方式 |
|---|---|---|---|---|
| A. 编辑内容 | 人工撰写、需评审 | 项目介绍 headline/lead/NiuX 观点/部署前置 needs/行动文案；详情长文 | 仓库内 `content/projects/{slug}.md` + 清单 `content/projects/index.json`（**代码化内容**，随版本走评审） | 人工改稿 → PR |
| B. 客观快照 | 机器采集、可过期 | stars/forks/issues/license/language/langs/weeks/commits/activeWeeks/peak/release | D1 新表 `oss_snapshots` | 定时任务拉取，失败读上一份 |
| C. 开源头条 | 采集 + 编辑筛选 | topic/date/source/title/url/关联项目 | D1 新表 `oss_news`；原始流复用 `band_feed_inbox` | Feed webhook + 定时任务 + 人工标注 |
| D. 既有业务 | 无需新建 | 域名/GEO/登录态/积分/套餐 | 现有表 | 现有流程 |

**关键决策**：编辑文案放仓库 Markdown（可评审、可 diff、避免运营误改 D1）；客观数字放 D1（可定时刷新）；两者在页面按 `slug` 拼装。这样"改文案走 PR、改数字走同步"，职责清晰。

### 4.2 新增表设计（字段对齐 gh-data.js 真实结构，迁移号 009）

```sql
-- 009_oss_content.sql（草案，落地前与 db/migrations 现有号核对）
CREATE TABLE IF NOT EXISTS oss_projects (
  slug          TEXT PRIMARY KEY,           -- app.js 的 id：portfolio/chat/immich...
  repo          TEXT NOT NULL,              -- owner/repo，采集键
  name          TEXT NOT NULL,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  env_tags_json TEXT NOT NULL DEFAULT '[]',  -- 部署方式标签：VPS/本地部署/Cloudflare...
  created_at    DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS oss_snapshots (
  repo          TEXT NOT NULL,
  captured_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  stars         INTEGER NOT NULL DEFAULT 0,
  forks         INTEGER NOT NULL DEFAULT 0,
  issues        INTEGER NOT NULL DEFAULT 0,
  license       TEXT DEFAULT '',
  language      TEXT DEFAULT '',
  langs_json    TEXT NOT NULL DEFAULT '[]',  -- [["TypeScript",66],...]
  weeks_json    TEXT NOT NULL DEFAULT '[]',  -- 52 周提交数
  commits       INTEGER NOT NULL DEFAULT 0,
  active_weeks  INTEGER NOT NULL DEFAULT 0,
  peak          INTEGER NOT NULL DEFAULT 0,
  release_tag   TEXT DEFAULT '',
  release_date  TEXT DEFAULT '',
  PRIMARY KEY (repo, captured_at)
);
CREATE INDEX IF NOT EXISTS idx_oss_snapshot_repo_latest ON oss_snapshots(repo, captured_at DESC);

CREATE TABLE IF NOT EXISTS oss_news (
  id            TEXT PRIMARY KEY,
  topic         TEXT NOT NULL CHECK (topic IN ('pick','ai','updates','community','all')),
  published_on  TEXT NOT NULL,
  source        TEXT NOT NULL,
  project_slug  TEXT,                       -- 关联项目，可空
  title         TEXT NOT NULL,
  url           TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at    DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_oss_news_topic ON oss_news(topic, published_on DESC);
```

> 内容字段（headline/lead/view/needs）不进 D1，走 `content/projects/*.md`；`oss_projects` 只存采集与排序所需的键。

### 4.3 同步链路（如何实现）

```
GitHub Actions（复用 platform-maintenance.yml，新增 job 步）
  │  env: CRON_SECRET / GITHUB_TOKEN / NIUX_SITE_URL
  ▼
POST /api/admin/oss/sync   （Bearer CRON_SECRET，沿用 checkRateLimit）
  ├─ 采集：GitHub REST（repo + languages + stats/commit_activity + releases）
  │        匿名 60/h → 带 Token 5000/h；HF 模型数据用 HF API（同源结构）
  ├─ 写入：oss_snapshots（当日一份；同日 upsert 覆盖）
  ├─ 增量：与昨日快照比 stars 差 / activeWeeks → 首页"新增量"标记
  └─ 失败：保留上一份快照 + 写错误日志；页面显示"数据更新于 X"，不空白
  ▼
页面读取（SSR）
  ServerStore.getOssProjects()  → 读 content/index.json + oss_projects 排序
  ServerStore.getLatestSnapshots() → 每 repo 取最新一条（窗口函数或 GROUP BY）
  ServerStore.getOssNews(topic) → 按分类/时间取头条
  ▼
Astro 页面按 slug 拼装 Markdown 正文 + D1 数字 → 首页/详情/头条
```

**头条数据来源**：优先复用 `band_feed_inbox` 的 active 条目（`news_status != 'ignored'`），由运营在现有 Feed 后台标注 topic 与关联项目后写入 `oss_news`；自采 GitHub Release/Blog 作为补充。不重造采集器。

### 4.4 数据契约（页面消费的最小字段）

```ts
interface OssProjectView {
  slug: string; name: string; desc: string; tags: string[];
  headline: string; lead: string; view: string; needs: string;
  starsLabel: string;      // 5.2k / 121.5k，展示用
  snapshot: { stars:number; forks:number; issues:number; license:string;
              langs:[string,number][]; weeks:number[]; commits:number;
              updatedAt:string };  // 来自 D1
  repo: string; docs?: string; action: string;
}
interface OssNewsView {
  id:string; topic:string; date:string; source:string;
  title:string; url:string; projectSlug?:string;
}
```

---

## 5. 实现路径（文件落点）

### 5.1 组件/文件清单（新增为主，旧页保留至验收后删）

| 文件 | 职责 |
|---|---|
| `src/layouts/TerminalLayout.astro` | 全站 terminal 壳：sprite、`nx-terminal.css`、SEO head 复用、左侧栏 + 顶栏 + 账号区 |
| `src/components/terminal/Sidebar.astro` | 左侧栏（品牌/折叠/4 项导航 `aria-current`/账号区 SSR） |
| `src/components/terminal/TopBar.astro` | 搜索 ⌘K + 收藏 |
| `src/components/terminal/ProjectCard.astro` | 项目卡（编辑文案 + D1 数字脚注 + 收藏 + 部署入口） |
| `src/components/terminal/NewsRail.astro` | 首页右侧头条栏 |
| `src/components/terminal/ServicePanel.astro` | 域名/GEO 双 Tab（复用现有查询与 GEO 表单） |
| `src/components/terminal/NewsDesk.astro` | 头条页列表 + 筛选 |
| `src/components/terminal/ProjectDetail.astro` | Immich 式详情（正文 + 资料侧栏 + 活跃度图） |
| `src/components/astro/TerminalIcons.astro` | SVG sprite（16 个 symbol） |
| `src/styles/nx-terminal.css` | v16 样式全部收进 `.nx-t` 作用域，禁全局选择器 |
| `src/scripts/terminal/*.ts` | 折叠、Tab、搜索、筛选、收藏（不整搬 57KB app.js） |
| `content/projects/{slug}.md`、`index.json` | 编辑内容（代码化） |
| `src/lib/server/ossStore.ts` | 内容 + 快照 + 头条读取（拼装 `OssProjectView`） |
| `src/pages/api/admin/oss/sync.ts` | 同步任务入口（CRON_SECRET 鉴权） |
| `src/pages/{news,projects/[slug]}.astro` + `/en/**` | 新路由 |
| `db/migrations/009_oss_content.sql` | 三张新表 |

### 5.2 五波次实施（可并行项标注）

| 波次 | 内容 | 依赖 | 验收 |
|---|---|---|---|
| W0 地基修复 | ① vendor tarball 纳入 git + 修 lock（P0）；② `test:ui` hex 断言改为扫 `src/index.css`/真实文件；③ 543KB modal chunk 改动态 import | 无 | `npm ci` 成功；测试非空跑；chunk <500KB |
| W1 壳层 + 首页 | TerminalLayout/Sidebar/TopBar/ProjectCard/NewsRail/ServicePanel + `/` 重建 | W0 | §7 首页结构断言全过 |
| W2 头条 + 详情 | `/news`、`/projects/[slug]` + NewsDesk/ProjectDetail | W1 | 分类筛选 + 详情资料/活跃度图可用 |
| W3 全站换壳 | R-05/06/07 + 英文版 | W1 | 44 页无旧样式残留 |
| W4 数据联络 | `009` 迁移 + `ossStore` + `/api/admin/oss/sync` + CI job + 内容 Markdown | W1（可与 W2/W3 并行） | 首页数字来自 D1、标注更新时间；断源降级 |
| W5 全站回归 | 浏览器桌面/移动、对比度、SEO、权限 | W1–W4 | §7 全绿 |

> 关键顺序：W1 先把"首页长对"，数据用 W4 补真；但 W4 的接口契约（§4.4）需在 W1 前冻结，避免返工。

---

## 6. 依赖就绪度与风险

### 6.1 依赖评估（三档）

| 依赖 | 所属 | 状态 | 分级 | 最晚就绪 | 替代方案 |
|---|---|---|---|---|---|
| GITHUB_TOKEN | Secrets | 待配 | 阻塞（B） | W4 开发前 | 匿名 60/h 仅够少量 repo，先 8 个可跑 |
| Band Feed 接口 | feed-api-band | 已配置 | 并行（P） | W2 联调前 | 无 Feed 时用自采 GitHub Release |
| `CRON_SECRET` / `NIUX_SITE_URL` | Secrets | 已配置（现有 cron 在用） | 可绕过（W） | — | 手动触发同步 API |
| 编辑内容评审 | 人工 | 待启动 | 阻塞（B） | W1 验收前 | 先用设计原文 10 个项目文案迁移，标注"待审" |
| HF API | 外部 | 可用 | 可绕过（W） | — | 暂不接入，仅 GitHub 源 |

### 6.2 风险登记册（概率×影响 1–5）

| 编号 | 风险 | 概率 | 影响 | 值/级 | 应对 |
|---|---|---|---|---|---|
| RK-01 | 再次只换色不换结构 | 4 | 5 | 20 高 | §7 结构断言进 CI；W1 以 DOM 结构验收，不以配色验收 |
| RK-02 | GitHub 限流导致快照停更 | 3 | 3 | 9 中 | Token + 失败读旧快照 + 页面标注更新时间 |
| RK-03 | 编辑内容与客观数据 slug 对不上 | 3 | 4 | 12 中 | `content/index.json` 与 `oss_projects` 用同一 slug 主键，CI 校验一致性 |
| RK-04 | 左侧栏与旧 Header 双导航并存 | 3 | 3 | 9 中 | TerminalLayout 不做旧 Header；旧组件验收后删 |
| RK-05 | 头条来源合规/版权 | 2 | 4 | 8 中 | 只存标题+外链+来源，不转载正文；来源可查 |
| RK-06 | 三端主题漂移 | 2 | 3 | 6 低 | 单一 ThemeSpec JSON + vectors 断言（现有） |

---

## 7. 验收标准（重点：结构验收，弥补上次遗漏）

### 7.1 首页结构断言（`tests/browser-smoke.py` 扩展）

- [ ] `aside.sidebar[aria-label*="主导航"]` 存在，含 4 项导航且首页项 `aria-current="page"`
- [ ] 左侧栏计算宽度 232px（折叠后 66px），桌面端 `position: fixed/left: 0`
- [ ] 项目列表容器存在且卡片数 ≥10（数据来自 D1 快照，非常量）
- [ ] 首页存在 `#digest` 头条栏、`#domains` 双 Tab（域名/GEO 各可切换）
- [ ] 顶栏仅搜索 + 收藏，无第二套横向主导航
- [ ] 移动端侧栏变抽屉，`document.scrollWidth <= clientWidth`

### 7.2 数据真实性

- [ ] 页面 stars 数字与 `oss_snapshots` 最新记录一致，显示"数据更新于 YYYY-MM-DD"
- [ ] 断网/同步失败时读上一份快照，不出现空白或占位假数据
- [ ] `grep -r "gh-data\|const projects=" src/` 无命中

### 7.3 闭环与回归

- [ ] 项目卡 → 详情 → 部署链接/GEO 检测可达；头条 → 关联项目可达
- [ ] `/news`、`/projects/[slug]` 中英文均 200；分类/来源筛选生效
- [ ] `npm ci` 成功；`npm run lint`、`npm test`、`npm run build` 通过；`test:ui` hex 断言非空跑
- [ ] 44 页 terminal 化，域名/GEO/后台/SEO（sitemap/hreflang/llms.txt/JSON-LD）无回归
- [ ] auth/feed 登录与主题已验证能力保持

---

## 8. 需求追踪矩阵（RTM）

| 需求 | PRD 章节 | 设计/原型 | 实现文件 | 验收用例 |
|---|---|---|---|---|
| R-01 首页 | §3.2 / §5.1 | `index.html` | TerminalLayout + 4 组件 | §7.1 全部 |
| R-02 头条页 | §3.2 | `news.html` | NewsDesk + `/news` | §7.3 |
| R-03 详情页 | §3.2 | `immich.html` | ProjectDetail + `/projects/[slug]` | §7.3 |
| R-04 壳层 | §3.1 | 三页共有 | Sidebar/TopBar/TerminalIcons | §7.1 |
| R-09 数据联络 | §4 | `gh-data.js`/`app.js` | ossStore + 009 + sync API | §7.2 |

---

## 9. 待确认决策（进入开发前）

1. **内容评审责任人**：`content/projects/*.md` 谁写、谁审？（阻塞 W1 验收）
2. **项目范围**：先迁设计原文 10 个项目，还是扩充？（影响 W4 采集量）
3. **GitHub Token**：用个人 PAT 还是GitHub App？（影响限流与运维）
4. **头条运营位**：是否复用现有 Feed 后台做 topic 标注，还是新建标注页？（影响 R-02 工作量）

---

*本方案为产品设计参考，具体实施请结合公司合规与法务要求确认。*
