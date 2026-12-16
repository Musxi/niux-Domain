# NiuX V16 全站终端主题与交互实施方案

> 状态：已与用户确认四项决策，按本方案实施（不 commit / push / tag / release / deploy，不改版本号）。
> 日期：2026-12-16
> 关联：`design/niux-terminal.theme.json`（站点主题唯一 hex 源）、`tests/browser-v16-smoke.py`、`scripts/verify-ui-standards.ts`。

## 1. 目标与已确认决策

把 NiuX 前台、用户控制台、管理后台统一到同一套 V16 终端壳层（terminal 主题），清除前端硬编码颜色，补齐真实交互，并让主题可被 auth / feed 复用。

| 编号 | 决策 | 落地口径 |
| --- | --- | --- |
| D1 | 路由 | 正式详情 `/projects/[slug]`（及 `/en/projects/[slug]`）；旧 `/p/[slug]` 保留并 301 跳转；`/register` 作为域名查询入口并进入现有 `/register/[domain]` 真实流程。 |
| D2 | 字体 | 标题/正文 `Plus Jakarta Sans`，代码与元信息 `JetBrains Mono`（自托管 woff2）。旧的 `system/mono` 语义槽位映射到品牌字体栈，ThemeSpec 结构不变。 |
| D3 | 交互 | 用统一设计理念补齐命令面板、抽屉栈与焦点管理、持久收藏、GEO 表单、域名查询、新闻 URL 状态、复制/灯箱、账号退出、路由进度、空/错/载状态；参考 biquan.li 的键盘与状态模式，不照搬其代码/色值。 |
| D4 | auth / 数据 | auth 优先走官方 branding API（`PUT /platform/sites/:siteId/branding` 或 pool 级），必要时按用户授权直接改本地 auth D1，生产由可重复脚本完成并如实标注是否已执行；OSS 数据修 D1 映射与来源标注，补齐种子入库和定时采集。Feed 公开页继续服务端读 `band_feed_inbox` 并用终端样式自绘，不改 Feed 源码。 |

## 2. 现状问题基线

| 域 | 现状 | 本方案修复 |
| --- | --- | --- |
| 全站壳层 | 46 个页面里仅 `/`、`/news`、`/p/[slug]` 使用 `TerminalLayout`；28 个 `BaseLayout`、4 个 `UserLayout`、11 个 `AdminLayout` 仍是旧顶栏/旧侧栏。 | `TerminalLayout` 升级为全站唯一壳层；三个旧布局改为参数适配层，保留权限门与 activeNav。 |
| 字体 | `index.css` 定义了 @font-face，但 `TerminalLayout` 不导入 `index.css`；`FONT_STACKS.system` 仍是系统字体。 | 抽 `src/styles/fonts.css`，两套 CSS 均导入；`TerminalLayout` preload Jakartakarta/JetBrains/Material；`ThemeSpec` 字体槽位映射品牌字体栈。 |
| 硬编码 | `src` 内 4 个文件含 hex；`index.css` 含旧浅/深色板与裸 rgba；`ThemeSpec` 预设/默认色板内嵌 TS。 | 预设与默认色板移到 `design/theme-contract.json` 保留 ThemeSpec v1 行为；CSS 全部 token/color-mix；静态门禁扩展扫描全 `src`。 |
| 路由 | 详情靠 `getStaticPaths` 只支持 seed slug；首页查域名跳不存在的 `/register?name=`；无 `/en/news`。 | 动态 SSR 路由；`/p` 301；新增 `/register`、`/en/projects/[slug]`、`/en/news`；首页 lookup 跳 `/register/<fqdn>`。 |
| 交互 | 收藏仅内存；无 GEO URL 表单；搜索无键盘选择；抽屉无焦点陷阱/真实回退栈；无退出；新闻筛选不写 URL；GEO 首页无入口链接状态。 | 重写 `terminalShell.ts` 为全站增强层（见 §6）。 |
| 数据 | D1 项目 `desc=''`、`headline=name`；项目 D1 + 新闻 seed 混用仍标 `source='d1'`；异常静默 catch；collector 不写 `oss_projects`；维护工作流不跑 OSS 采集。 | 映射修正；分来源 `projectsSource`/`newsSource`+`snapshotDate`；日志显式；collector upsert 种子项目；工作流增加 `/api/admin/oss/sync`；新增种子迁移。 |
| auth 主题 | auth 站点 branding.theme 与 `design/niux-terminal.theme.json` 未同步。 | 提供 `scripts/sync-auth-branding.mjs`（API 优先、可选本地 DB 直写），在本地可用范围执行并验证 `/api/auth/band/platform/branding` 返回一致。 |

## 3. 信息架构与路由

- 公共导航（侧栏）：首页 `/`、开源头条 `/news`、开发者域名 `/#domains`、GEO 检测与优化 `/geo-studio`。
- 用户控制台导航：数据看板 `/dashboard`、域名与解析 `/dashboard/domains`、GEO / SEO 工作台 `/dashboard/geo`、积分与账本 `/dashboard/credits`。
- 管理后台导航：保持现有 10 项（overview / registrations / dns-monitor / geo / intelligence / inventory / inquiries / content / users / settings），带未处理徽标。
- 页面路由：
  - `/`、`/en`：终端首页（`HomeTerminalView`，支持 `lang` 文案）。
  - `/news`、`/en/news`：终端头条页。
  - `/projects/[slug]`、`/en/projects/[slug]`：SSR 动态详情，D1 优先 + seed；不存在时 404/重定向首页（中文 `/`、英文 `/en`）。
  - `/p/[slug]`：301 → `/projects/[slug]`（保留 query）。
  - `/register`：域名查询入口（`?name=` 服务端 302 到 `/register/<name>`；无参数展示终端查询表单并可通过 `/api/domains/check` 查询）。
  - `/register/[domain]`：保持现有真实注册向导与权限/审核逻辑。
  - `/geo-studio?domain=`：已有参数自动回填并支持直接点击检查。
- SEO：全站 hreflang / canonical / OG / twitter / robots / JSON-LD 由统一布局生成；sitemap 增加 `/news`、`/projects/*`，保留旧路由。

## 4. 视觉与主题规范

### 4.1 Token 单源
- 唯一站点 hex 源：`design/niux-terminal.theme.json`（colors、radius、font、density、shadow）。
- `design/theme-contract.json`：仅承载 auth/ThemeSpec v1 兼容测试所需的预设与默认色板，不参与站点 CSS；避免 TS 内硬编码。
- `ThemeStyle.astro` 继续注入 `--color-*` RGB 通道与 `--font-sans` / `--font-mono`；`html` 锁定 `data-theme="terminal"`。
- 所有 `src/**/*.css`、`.astro`、`.ts`（脚本）不得出现 hex 颜色字面量；CSS 只用 `var(--token)` / `color-mix()`；禁止 `rgb(数字...)` 裸色。
- `theme-spec.ts` 中白色/深色兜底常量也来自契约 JSON；保留 ThemeSpec v1 的 normalize/resolve/derive 行为与全部 auth 向量一致。

### 4.2 字体
- `src/styles/fonts.css`：Plus Jakarta Sans（200–800）、JetBrains Mono（100–800）、Material Symbols Outlined（旧图标兼容）。
- `src/index.css` 与 `src/styles/nx-terminal.css` 顶部导入 `fonts.css`；`TerminalLayout` preload Jakarta + JetBrains + Material。
- `FONT_STACKS.system` → `"Plus Jakarta Sans", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif`；`mono` → `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`。
- 验收：`document.fonts.check('16px "Plus Jakarta Sans"')`、computed `font-family` 首项为品牌字体；`--mono` 首项 JetBrains Mono；字体资源 200。

### 4.3 组件样式
- 新增：`.nx-topbar`（search/save/面包屑/积分）、`.nx-toast`、`.nx-progress`、`.nx-search*`、`.nx-saved`、`.nx-formError`、`.nx-legacy`（旧页面内容在终端壳内的排版/卡片/表格适配）、`.nx-lightbox`。
- 旧 UI primitives 与 Tailwind token 映射继续生效（`bg-surface`、`text-text-main` 等），不另建第二套色板。
- 响应式断点沿用 1100/1040/860/760/600/520/420；390px 无横向溢出。

## 5. 全站壳层与迁移

### 5.1 组件
- `TerminalLayout.astro`（全站唯一）：
  - Props：`title/description/lang/config/user/ogType/ogImage/noindex/includeHreflang/canonicalPath/jsonLd/area('public'|'dashboard'|'admin')/activeNav/topbarTitle/topbarSubtitle/walletPoints/domainCount/adminBadges/sidebarBadges/footerNote/showFooter`。
  - 结构：`<ThemeStyle>` + 完整 SEO + preload + icons-ready → `<body class="nx-shell ...">` → `TerminalIcons` → `Sidebar` → `.shell` → `TerminalTopBar` → `<main class="content ...">` slot → `SiteFooter`（可选）→ 全局 Drawer/Overlay → Toast stack → ConfirmModal → DomainSearchModal（兼容旧页面）→ AuthModalRoot → scripts：`initGlobalUi()` + `terminalShell`。
  - 登录弹窗页 `LoginView` 保持既有契约，仅换壳。
- `Sidebar.astro`：支持 `area`/`active`/`lang`/`badges`；公共/控制台/管理三组导航；账号区含我的域名、GEO、控制台、管理后台（管理员）、退出登录（`data-nx-signout`）与登录按钮；`#mobileMenu`、`#railToggle`、`#sidebar`、`aria-current` 保留。
- `TerminalTopBar.astro`：全局 `data-nx-search`（⌘K）与 `data-nx-saved` 收藏计数；控制台/后台显示标题、副标题与积分/徽标；不重复渲染于各视图。
- `SiteFooter.astro`：品牌、来源标注（分项目/头条来源与快照日期）、回到顶部；控制台/后台不显示公共页脚。
- 全局 Overlay/Drawer 由壳层提供，页面视图不再自行输出抽屉与页脚。

### 5.2 布局适配
- `BaseLayout.astro`：保留全部 Props 与对外 import 路径，内部渲染 `TerminalLayout`（`area="public"`，`noindex`/hreflang/og 透传，`zones` 传给 DomainSearchModal，`footerNote` 可选）。
- `UserLayout.astro`：未登录 → 终端壳内登录引导卡；已登录 → `area="dashboard"`，导航/active/badge/积分/退出由壳层提供；slug 页面 slot 不变。
- `AdminLayout.astro`：非管理员 → 终端壳内权限提示；管理员 → `area="admin"`，10 项导航与徽标由 Sidebar 提供。
- 旧页面内容包裹 `.nx-legacy`，保证标题、表格、卡片、按钮在深色终端主题下可读；旧脚本 `initGlobalUi()` 仍由壳层加载。

## 6. 交互规格（`terminalShell.ts` 重构）

| 模块 | 行为 | 键盘/无障碍/状态 |
| --- | --- | --- |
| 全局导航 | 内部链接点击显示顶部进度条；`pageshow` 移除；`prefers-reduced-motion` 不阻塞。 | 进度条 `aria-hidden`；外链/新窗口/修饰键/纯锚点不触发。 |
| 命令面板/搜索 | 抽屉内 `#nx-query`，按“项目 / 开源头条”分组；输入即筛选；无结果显示空态与建议词；点击结果打开项目或新闻抽屉。 | 打开后自动聚焦输入；↑/↓ 移动高亮、Enter 打开、Esc 关闭；高亮项 `aria-selected`；关闭后焦点回到触发按钮。 |
| 抽屉栈 | `openDrawer` 压栈；项目→相关新闻/头条→关联项目可逐级返回；`data-nx-back` 仅在栈深度>1 显示；Esc/遮罩/关闭按钮关闭。 | 打开时 `body.nx-modal-open` 锁滚动、`inert` 主内容；焦点陷阱 Tab 循环；返回后焦点回到上一级标题/触发点。 |
| 收藏 | localStorage `niux:terminal:saved:v1`；首页卡片 `aria-pressed` 与计数 hydration；顶栏收藏打开“我的收藏”抽屉（列项目、移除、打开详情）；`storage` 事件跨标签同步；损坏数据记录 warning 后重置。 | 移除后计数即时更新；空收藏显示空态文案。 |
| 域名查询（首页 `#lookup`） | 校验前缀（小写字母/数字/中间短横线）；拼接后缀跳 `/register/<fqdn>`；非法时内联 `role=alert` 错误并 `aria-invalid`；不预留名称提示保留。 | 输入时清除错误；Enter 提交；支持 `.niux.com/.dev.niux.com/.vip.niux.com`。 |
| GEO 表单（首页 `#geoForm`） | 输入 URL 或域名，规范化协议并用 `URL` 校验；合法跳 `/geo-studio?domain=<hostname>`（英文页 `/en/geo-studio`）；非法/空显示内联错误。 | 错误 `role=alert`、`aria-invalid`；提交按钮 loading 文案；保留“检测与优化在工作台完成”说明。 |
| 双 Tab | 域名/GEO 切换 `aria-selected`、panel `hidden`；`←/→/Home/End` 切换。 | 已选 Tab `tabindex=0`，另一个 `-1`；panel `aria-labelledby` 对应。 |
| 开源头条 | topic/source 初始从 URL `?topic=&source=` 读取；变更 `history.replaceState`；支持 pick/all/updates/ai/community；来源下拉动态；展开/收起正确文案；无结果空态；相关项目链接 `/projects/slug`。 | 无匹配时保留筛选控件；加载更多按钮 `aria-expanded`。 |
| 详情页 | 目录高亮（IntersectionObserver）；复制部署准备清单 `[data-nx-copy]` 成功/失败 toast；截图点击灯箱（抽屉内大图）；相关头条可打开抽屉；返回 `/projects` 列表入口（首页锚点）。 | 复制失败有错误提示不静默；灯箱可 Esc 关闭。 |
| 账号 | 未登录按钮 `data-nx-login` 调 `openNiuxAuthModal(returnTo)`，失败回退 `/login`；已登录退出按钮 `data-nx-signout` 调 `signOut()`（含确认脏表单）。 | 不在前端自绘 auth 表单；不出现明文邮箱。 |
| 移动端 | `#mobileMenu` 切换 `nav-open` + `aria-expanded`；遮罩/点击外部/Esc/点击导航关闭；侧栏折叠持久化 `niux:terminal:rail`。 | 390px 打开侧栏可见、无横向滚动。 |
| Toast | `showToast(message, type)` 复用 `#niux-toast-stack`，兼容 `ui.ts` 样式类；自动消失与手动关闭。 | `role=status/alert`。 |

## 7. 数据、auth、Feed

### 7.1 OSS 数据
- `ossStore.ts`：
  - `readProjectsFromD1`：`name/resolve`，`desc` 与 `headline` 优先取新增文案（见下），缺失时用 `intro` 首段/`display_name` 推导且不返回空串。
  - `readNewsFromD1`：`mapTopic` 支持 feature/ai/updates/community；`published_at` 优先 payload。
  - `OssHomeData` 新增 `projectsSource`、`newsSource`（保留 `source` = projects 来源），页面分别展示来源与日期。
  - D1 查询失败：`console.warn('[ossStore] ...', error)` 后回退 seed，并在数据中标记 `degraded: true`（页面角标可见“种子快照”，不伪装 D1）。
  - `getOssProject` 支持 D1 + seed 动态 slug；`listOssSlugs` 保留同步 seed，新增异步 D1 union 供 sitemap。
- 数据迁移：
  - `db/migrations/010_oss_project_editorial_fields.sql`：`ALTER TABLE oss_projects ADD COLUMN desc TEXT NOT NULL DEFAULT ''`、`ADD COLUMN headline TEXT NOT NULL DEFAULT ''`（同步 `db/schema.sql` 与 schema guard）。
  - `db/migrations/011_oss_projects_seed.sql`：基于 `OSS_PROJECT_SEED` 生成 `INSERT OR IGNORE oss_projects` + 初始 `oss_snapshots`（2026-12-14），保证 D1 有项目主档和快照。
- `ossCollector.ts`：采集前 `INSERT OR IGNORE` 种子项目（含 desc/headline），再抓取/写入快照；缺 `GITHUB_TOKEN` 继续返回 422 原因。
- `.github/workflows/platform-maintenance.yml`：在维护任务中加入 `POST /api/admin/oss/sync`（Bearer `CRON_SECRET`），非 2xx 使任务失败并输出响应。
- `sitemap.xml.ts`：加入 `/news`、`/en/news` 与动态 `/projects/[slug]`（D1 union seed）。

### 7.2 auth 品牌主题
- 目标：auth 平台对 niux 站点的品牌 `theme` 与 `design/niux-terminal.theme.json` 一致（color/colorDark/radius/font/density/shadow/layout）。
- 首选：`PUT /api/platform/sites/:siteId/branding`（经 auth 基址）携带 `{ branding: { brandName: 'NiuX', theme: <ThemeSpec> } }`，需要管理员会话/授权。
- 本地/无 API 凭据时：`scripts/sync-auth-branding.mjs` 支持 `--sqlite <path> --site <id|clientId>` 直接更新 `cidTenantSite.brandingJson`（合并保留其它字段，校验 JSON）；输出变更摘要不打印敏感值。
- 验证：读取 auth `/platform/branding?client_id=...` 或本地 DB，确认 `theme.color.primary === '#3ddc97'` 等与 JSON 一致；若生产未执行，明确标注“生产未应用，待凭据/上线后执行”，不伪造。

### 7.3 Feed
- 公开页继续经 `ossStore` 读 `band_feed_inbox` 并自绘；不改 Feed 源码、不新增 Feed 密钥。
- 来源标注分开：`Feed 快照 · 日期` 与 `设计稿种子快照 · 日期`；D1 项目 + 种子新闻分别标注。

## 8. 实施阶段

| 阶段 | 内容 | 主要文件 |
| --- | --- | --- |
| P0 主题/字体/契约 | `fonts.css`；`index.css` 清色板；`theme-contract.json`；`theme-spec.ts` 字体栈；门禁扩展 | `src/styles/fonts.css`、`src/index.css`、`design/theme-contract.json`、`src/lib/theme-spec.ts`、`scripts/verify-ui-standards.ts` |
| P1 全站壳层 | 通用 TerminalLayout/Sidebar/TopBar/Footer/Overlays；Base/User/Admin 委托；样式补全 | `src/layouts/*`、`src/components/terminal/*`、`src/styles/nx-terminal.css` |
| P2 页面与路由 | 首页/news/详情升级；`/projects`、`/en/projects`、`/en/news`、`/register`、`/p` 跳转；GEO 表单；sitemap | `src/pages/*`、`src/components/terminal/*`、`src/lib/server/ossStore.ts` |
| P3 交互重构 | `terminalShell.ts` 全部模块、i18n 文案、a11y | `src/scripts/terminalShell.ts`、`src/styles/nx-terminal.css` |
| P4 数据/auth/验收 | OSS 映射/迁移/collector/工作流；auth 品牌同步脚本尝试本地写入；lint/test/build + Playwright | `src/lib/server/*`、`db/*`、`.github/workflows/platform-maintenance.yml`、`scripts/sync-auth-branding.mjs`、`tests/*`、auth 仓库本地 DB（按授权） |

## 9. 细颗粒度验收标准

### A. 静态门禁（必须全绿）
1. `node scripts/bump-version.mjs --check` 通过，`src/version.ts` 未变化。
2. `npm run lint`（tsc）0 error。
3. `npm run test` 全部通过（d1/core/ui/unit/geo）；其中 ThemeSpec 9 个 auth 向量、默认主题、Band Auth 代理断言保持通过。
4. 新增/扩展 UI 门禁：
   - 扫描 `src/**` 下 `.astro/.ts/.css` 无 `#[0-9a-fA-F]{3,8}` hex（除注释中的反例说明需移除或改为描述）。
   - `index.css` 无旧 `[data-theme="midnight|forest|ocean"]`、无硬编码 `rgb(数字)` 色值；`--color-ring` 与 `:focus-visible` 仍存在。
   - 存在 `src/styles/fonts.css` 且被 `index.css`、`nx-terminal.css` 导入；`TerminalLayout/BaseLayout/UserLayout/AdminLayout` 均引用统一布局。
   - 路由文件存在：`/projects/[slug]`、`/en/projects/[slug]`、`/en/news`、`/register/index`、`/p/[slug]` 含 301。
   - `terminalShell.ts` 无 raw hex、无静默空 catch（catch 必须 console.error/warn 或展示错误）。
5. `npm run build` 成功，产出 `dist/_worker.js`。

### B. 主题与字体（真实浏览器 computed）
1. 任意公共/控制台/管理页面：`document.documentElement.dataset.theme === 'terminal'`；`--color-primary === '61 220 151'`；body 背景为 `rgb(11, 17, 23)`。
2. body computed `font-family` 首项为 `"Plus Jakarta Sans"`；`--mono` 首项为 `"JetBrains Mono"`；`document.fonts.check('16px "Plus Jakarta Sans"') === true`（字体 200 且无 404）。
3. 无主题切换按钮残留；页面无裸 hex 内联颜色；控制台无 error/warning 级资源失败。
4. 登录弹窗挂载后（若可触发）主题随 terminal 为 dark；`/api/auth/band/platform/branding` 返回的 theme 与 `design/niux-terminal.theme.json` 字段一致（已应用环境下）。

### C. 路由与页面冒烟（HTTP + 浏览器）
1. `/`：hero、`#shelf` ≥4 卡片、`#digest` ≥3 头条、双 Tab 两个 panel、`#lookup`、`#geoForm`、侧栏 4 导航且 `aria-current` 指向首页。
2. `/news`：`#topics` 5 项、`#dispatches` ≥3、来源下拉可用、侧栏 active=开源头条；`/en/news` 200 且文案英文、结构一致。
3. `/projects/immich`：200，`.facts` ≥4 项且含“快照”，`.ghPanel`/活跃度图存在，目录/清单/相关头条/灯箱入口存在；不存在 slug 返回 404 或跳首页。
4. `/en/projects/immich`：200，英文标签，返回 `/en`。
5. `/p/immich`：HTTP 301 Location `/projects/immich`；curl 不跟随验证 301，跟随最终 200。
6. `/register/studio.niux.com`：真实向导 200（未登录显示登录引导，已登录/可用时显示注册表单，无 mock 提交）；`/register?name=studio.niux.com` → 302 `/register/studio.niux.com`。
7. `/geo-studio?domain=example.com`：`#guest-geo-domain-input` 回填 `example.com`。
8. 全站抽检：`/login`、`/dashboard`、`/admin`、`/help`、`/pricing`、`/en/`、`/404` 均带统一 `aside.sidebar#sidebar`、`.nx-shell`、terminal 主题；`/dashboard` 未登录/`/admin` 非管理员显示终端壳内权限卡且不泄露后台数据；登录后 activeNav 分别正确。
9. sitemap.xml 包含 `/news`、`/en/news`、`/projects/immich`、`/en/projects/immich`；旧 `/p/immich` 不在 sitemap。

### D. 交互逐步验收（Playwright 1440×900 与 390×844）
1. 首页筛选：选一个部署方式 → 卡片仅匹配项，标签与 `#more` 文案更新；切回全部恢复。
2. 展开：点击 `#more` 卡片数增加且 `aria-expanded=true`；再点收起。
3. 收藏：点首卡收藏 → `aria-pressed=true`、顶栏计数=1；刷新页面后仍为 true 且计数=1；打开收藏抽屉见该项目；移除后计数消失；另一标签页触发 `storage` 更新。
4. 双 Tab：点击 GEO → 域名 panel hidden、GEO panel visible、`aria-selected` 正确；键盘左右切换生效。
5. 域名查询：输入 `My Studio!` → 内联错误、不跳转；输入 `studio` 选 `.niux.com` 提交 → 跳 `/register/studio.niux.com`。
6. GEO 表单：空提交/`ftp://`/`not a domain` → 内联错误不跳转；输入 `example.com/path` → 跳 `/geo-studio?domain=example.com`，目标输入框回填。
7. 详情抽屉：点卡片标题 → 抽屉可见、`aria-hidden=false`、`.ghPanel`、`.ghMetrics` 存在；Tab 焦点留在抽屉内；Esc 关闭后焦点回到触发按钮；点相关头条进入二级，`← 上一步` 返回一级。
8. 命令面板：`Ctrl/Cmd+K` 打开且 `#nx-query` 聚焦；输入 `immich` 有项目结果；`ArrowDown` 高亮、`Enter` 打开详情；输入不存在词显示空态；Esc 关闭。
9. 新闻页：点 AI → 列表仅 AI 且 URL `?topic=ai`；选来源后 URL 带 source；刷新保留筛选；无结果时显示空态；展开/收起文案正确。
10. 详情页：复制清单按钮点击出成功 toast（授权/不支持时出错误 toast，不静默）；点截图打开灯箱，Esc 关闭；目录点击滚动且高亮；相关头条打开抽屉。
11. 账号：未登录点击登录触发 `window.__niuxOpenAuthModal`（或回退 `/login`），不出现自绘密码表单；已登录显示退出按钮，点击后调用退出流程。
12. 移动端 390px：无横向溢出（`scrollWidth <= clientWidth + 2`）；`#mobileMenu` 打开侧栏 `nav-open` 且侧栏可见；点遮罩/Esc 关闭；抽屉全宽可滚动。
13. 进度条：点击内部链接出现并消失；外链/新窗口不触发。
14. 控制台/后台：`initGlobalUi` 与 `terminalShell` 同时加载无重复绑定错误、无 console error；确认弹窗/旧模态仍可用。

### E. 数据来源验收
1. 无 D1 时：首页/头条/详情显示“设计稿种子快照 · 2026-12-14”，4+ 项目与 3+ 头条正常。
2. 有 D1 项目+头条时：来源标注 `D1 快照`/`Feed 快照`；D1 项目 `desc/headline` 非空且来自字段（用本地 SQLite 注入测试行验证渲染）。
3. D1 仅项目无头条：项目标 D1，头条标种子快照，不把整页标为纯 D1。
4. D1 查询异常：服务端日志有明确 warn/error，页面回退种子并显示种子来源/降级提示，不冒充实时。
5. `ossCollector`：缺 `GITHUB_TOKEN` 返回 `{ok:false, reason:'GITHUB_TOKEN not configured'}`；有 token 时先确保 `oss_projects` 种子存在再写 snapshot（本地/模拟运行验证 SQL 路径，不用前端 mock）。
6. 种子迁移：本地 D1 初始化后 `oss_projects` 含全部 seed 且 `oss_snapshots` 有初始快照。
7. 维护工作流包含 `POST /api/admin/oss/sync`，失败使任务退出非零。

### F. auth / Feed 验收
1. `scripts/sync-auth-branding.mjs --dry-run` 打印将写入的 ThemeSpec 摘要（无敏感值）。
2. 在可用本地环境执行同步后，auth 本地 DB `cidTenantSite.brandingJson` 的 `brandName==='NiuX'`、`theme.primary==='#3ddc97'`、`theme.background==='#0b1117'`、`radius==='8px'`、`density==='compact'`、`shadow==='none'`；其它已有 branding 字段保留。
3. 若无法确认/连到生产 auth，验收记录明确“生产未应用”，提供管理员执行命令；不将本地成功描述为生产完成。
4. Feed：公开页不请求 Feed 前端 SDK、无第三方 vendor 文案；Feed inbox 行能映射为头条（topic/source/url）并渲染。

### G. 交付记录
- 输出通过/失败/未测清单及实际环境（本地 dev + Playwright Chromium 版本）；未实际验证项明确标注。
- `git status` 确认未新增密钥/`.env`/`.wrangler`；未改版本号；未 commit/push/release/deploy。
- worktodo 收工记录写入并同步。

## 10. 风险与回退
- 全站换壳可能影响旧页面脚本依赖旧 `Header`/`DomainSearchModal`：保留 `DomainSearchModal`、`#niux-toast-stack`、`initGlobalUi()` 作为兼容层；逐一抽检登录/注册/后台。
- D1 schema 变更需同步 `db/schema.sql`、迁移文件与 `d1-schema-guard.mjs`；未应用远端前代码读取缺列时回退 seed 并标注来源。
- auth 本地 DB 直写仅限开发机本地 sqlite；生产不执行未授权写入。
- 主题预设迁 JSON 为纯数据搬运，运行语义不变；auth 向量测试作为回归闸门。
