# NiuX v16 终端风格改版技术落地方案（niux.com × auth × feed）

| 项 | 内容 |
|---|---|
| 文档版本 | v1.3（归属修正版） |
| 日期 | 2026-12-16 |
| 设计源 | `~/.codex/visualizations/2026/12/12/01a26b33-.../niux-morning/v16/`（index.html / news.html / immich.html / app.css / app.js / gh-data.js / art/） |
| 涉及仓库 | `niux.com`（主站，Astro 5 + Tailwind 3）、`auth-api-band`（登录 UI，ThemeSpec v1）、`feed-api-band`（管理界面，React 19 + Tailwind 4） |
| 目标 | v16 的 terminal 视觉在三处 UI 一致落地，且不破坏既有功能、门禁与 SEO |
| 状态 | 决策已确认，主题标准化已定，待实施 |

**变更记录**

| 版本 | 日期 | 变更内容 |
|---|---|---|
| v1.0 | 2026-12-16 | 初稿：设计基线、三仓方案、风险与 4 个待确认决策点 |
| v1.1 | 2026-12-16 | 锁定 4 项决策：全站换壳（含管理后台）、只保留 terminal 单主题、真实数据对接、feed 管理台 opt-in 换肤；重排范围与工期（约 25–35 人日） |
| v1.2 | 2026-12-16 | 主题改用标准 **ThemeSpec v1** 定义（契约同 auth `spec/theme/v1`），三端各自经 SDK 解析器消费；组件/样式禁止硬编码色值（仅 ThemeSpec JSON 含 hex）；v16 其余变量全部由标准令牌 `color-mix` 派生 |
| v1.3 | 2026-12-16 | 按 D6 修正归属：auth 登录界面只在 auth 侧配置（品牌编辑器 / `PUT /platform/pools|sites/:id/branding` 写 `branding.theme`），feed 界面只按 `docs/embed-theme-guide.md` 由宿主传 `themeSpec`；删除改 feed 源码/ThemeSwitch/别名块方案，删除 niux 重排登录表单方案；补 v16 三页（index/news/immich）全部本期做的范围 |

---

## 0. 决策记录（已确认）

| # | 决策点 | 用户决定 | 对方案的约束 |
|---|---|---|---|
| D1 | 落地范围 | **全站换壳（含管理后台 /admin）** | 44 个 Astro 页面 + 11 个视图组件全部迁入 terminal 壳；不再只做 4 类页面 |
| D2 | 主题模式 | **只保留终端黑（terminal）** | 不启用 v16 的 `editorial` / `directory` 两套半成品主题，不提供主题切换入口 |
| D3 | feed 管理界面换肤 | **只在 niux 场景变黑（opt-in）** | 通过 feed SDK 的 `themeSpec` 由宿主传入（`docs/embed-theme-guide.md`）；不改 feed 源码与默认样式 |
| D4 | 数据来源 | **真实对接** | 项目列表、开源头条、域名、GEO、登录态全部走真实数据源，不用写死的假数据 |
| D5 | 主题定义方式 | **标准 ThemeSpec v1 + SDK 解析，不硬编码** | 全仓唯一带 hex 的文件是 `design/niux-terminal.theme.json`；三端用 SDK 解析器生成 CSS 变量；组件/样式只引用变量或 `color-mix` 派生 |
| D6 | auth / feed 的归属 | **auth 的配置 auth，feed 的配置 feed，按各自说明** | 不在 niux 重写登录界面 / feed 管理界面；不改 auth、feed 源码；niux 只做宿主接线与传参（见 §5、§6） |

---

## 1. 背景与目标

v16 是 NiuX 新版设计：深色终端风（`#0b1117` 画布、`#3ddc97` 绿色主色、Jakarta + JetBrains Mono），信息架构改为「左侧导航栏 + 顶部搜索条 + 主内容壳」，首页拆分出「开源项目介绍 / 开源头条 / 开发者域名与 GEO」三块，并把域名查询、GEO 检测、账号、套餐等收进统一的弹窗视图体系。

本次落地要解决三件事：

1. **niux.com 用上 v16 设计**：把静态原型（3 个 HTML + 一份 438 条规则的 CSS + 一份 57KB 的 SPA 脚本）迁成 Astro SSR 的生产页面。
2. **auth 登录界面风格同步**：niux 的 `/login` 页与 Band Auth 托管/嵌入登录界面，视觉要与 terminal 一致。
3. **feed 管理界面风格同步**：feed 控制台（`/console/*`）与登录壳层，视觉要与 terminal 一致。

**非目标（本期不做）**：不改现有业务接口契约；不重写 auth / feed 的组件库；不引入新的运行时依赖；不改变 niux 的 URL 结构、SEO 输出与既有测试门禁。**例外（按 D4）**：为真实数据对接新增的数据管道（GitHub/HF 采集、D1 快照表、定时任务）属于本期新增后端范围，单独列任务（见 §4.6）。

---

## 2. 设计基线（v16 拆解）

### 2.1 资产清单

| 文件 | 内容 | 迁移判断 |
|---|---|---|
| `index.html`（12KB） | 首页：侧栏 + 顶部条 + hero + 项目列表 + 头条侧栏 + 域名/GEO 服务面板 + 页脚 + 弹窗容器 | 结构可复用，需拆成 Astro 组件 |
| `news.html` | 开源头条独立页 | 新建路由 |
| `immich.html` | 项目详情页（深度介绍：hero / 正文 / NiuX 观点 / 分节图文） | **本期做**：按 redesign 新建 `/projects/[slug]`（+ `/en/projects/[slug]`）页面 |
| `app.css`（38.8KB，438 条规则） | 三套主题（editorial / directory / terminal）+ 全站样式 | **必须做作用域隔离**后复用 |
| `app.js`（56.9KB） | 视图路由、弹窗栈、模拟数据、登录/收藏/域名/GEO 交互 | 不整体搬；按页面拆小脚本 |
| `gh-data.js` | GitHub 项目快照数据 | 生产改接真实数据源 |

### 2.2 主题定义（标准 ThemeSpec v1，不硬编码）

NiuX Terminal 是标准 **ThemeSpec v1** 的一份实例，契约权威在 auth 仓库 `spec/theme/v1/{schema.json,vectors.json,mapping.md}`；auth 的 `@band-auth/js/theme` 与 feed 的 `@band-feed/sdk/theme` 都以它为同一份契约实现解析器。标准只有 10 个语义色 + `radius/font/density/shadow/layout`，v16 里其余变量全部由标准令牌派生，不另造色板。

**唯一带色值的文件**：`design/niux-terminal.theme.json`

```json
{
  "schemaVersion": 1,
  "mode": "dark",
  "preset": "dark-terminal",
  "color": {
    "primary": "#3ddc97",
    "background": "#0b1117",
    "surface": "#111a22",
    "foreground": "#e6edf3",
    "muted": "#8b9cae",
    "border": "#22303d",
    "ring": "#3ddc97",
    "danger": "#fb7185",
    "success": "#3ddc97",
    "warning": "#f5a65b"
  },
  "radius": "8px",
  "font": "system",
  "density": "compact",
  "shadow": "none"
}
```

- `color` 是两套模式的共享基础色板（mapping.md §2）：暗色下 `colorDark` 缺省时逐字段回退到 `color`，无需重复写一份 `colorDark`。
- `mode: "dark"` 必填：`preset: dark-terminal` 本身不改变明暗状态（mapping.md §4）。
- 对比度已用 feed SDK `resolveThemeTokens` 实测（2026-12-16），均高于 mapping.md §3 门槛、不会触发整组回退：foreground/background 16.06、foreground/surface 14.88、muted/background 6.74、danger 7.05、success 10.74、warning 9.48。

**v16 变量与标准令牌的归属**（v16 的 hex 仅作视觉核对，实现时不写进组件）：

| 语义 | v16 变量 | v16 值（核对用） | ThemeSpec v1 归属 |
|---|---|---|---|
| 画布 | `--bg` | `#0b1117` | `color.background` |
| 面板 / 卡片 | `--panel` / `--card-bg` | `#111a22` / `#111922` | `color.surface`（卡片可 `color-mix` 微调） |
| 侧栏底 | `--side-bg` | `#0d141c` | 派生 `color-mix(background, foreground 3%)` |
| 主文字 | `--ink` | `#e6edf3` | `color.foreground` |
| 次文字 | `--muted` | `#8b9cae` | `color.muted` |
| 分割线 | `--line` | `#22303d` | `color.border` |
| 纸色块 | `--paper` | `#16212b` | 派生 `color-mix(surface, foreground 6%)` |
| 主色 | `--accent` | `#3ddc97` | `color.primary` |
| 主色前景 | `--accent-ink` | `#062017` | SDK `pickContrastForeground(primary)` 计算（不硬编码） |
| 强调橙 | `--orange` | `#f5a65b` | `color.warning` |
| 导航激活底 | `--nav-active-bg` | `#142b24` | 派生 `color-mix(primary 14%, background)` |
| 星标 | `--star-color` / `--star-fill` | `#f5b942` | `color.warning` |
| 域名面板 | `--domain-bg` / `--domain-soft` / `--domain-btn` | `#0f2b25` / `#a9c7bc` / `#3ddc97` | 派生 `color-mix(primary 10%, background)` / `color-mix(foreground, primary)` / `color.primary` |
| 圆角 | `--card-radius` / `--nav-radius` / `--tag-radius` / `--thumb-radius` | `8 / 6 / 4 / 6` px | SDK `deriveThemeRadii(R)`：panel=R、control=R−2、badge=R−4 |
| 字体 | `--font-body` / `--display` / `--mono` | Jakarta + PingFang / Jakarta / JetBrains Mono | `font` 枚举（`system` 或 `mono`）；Jakarta 作为站点自有品牌字体只在宿主层使用 |
| 侧栏宽 | `--sidebar-w` | `232px`（折叠 `66px`） | 布局常量（不属于主题色，只定义一次） |

> v16 的 `editorial` / `directory` 两套主题不启用（D2）。ThemeSpec `font` 枚举只有 system/serif/rounded/mono（不含 Jakarta）；本方案取 `system` 保证中文可读，若取 `mono` 需实测中文回退。

### 2.3 布局与交互清单

- **壳层**：固定左侧栏（品牌 + 折叠按钮 + 主导航 + 账号区 + 主题切换）、顶部操作条（搜索 `⌘K` + 我的收藏）、内容区（最大 1180px）。
- **导航**：首页 / 开源头条 / 开发者域名 / GEO 检测与优化。
- **首页**：hero（紧凑）→ 项目列表（可筛选、可展开更多）→ 右侧「开源头条」栏 → 「开发者域名与 GEO」双 Tab 服务面板（域名查询表单 / GEO 表单 + 三步骤）。
- **弹窗视图**：搜索、收藏、我的域名与 DNS、GEO 步骤、申请条件、套餐、积分账本、登录、设计说明等，带返回栈（`← 上一步`）。
- **响应式**：断点 1100 / 1040 / 860 / 760 / 600 / 420；移动端侧栏变抽屉；`prefers-reduced-motion` 降级。
- **已知与 niux 规范冲突**：v16 用原生 `<dialog>` + `.showModal()`，niux 的 UI 规范明令禁止（Safari 14 不兼容，`npm run test:ui` 会拦），落地时改为标准 `Modal.astro` 原语。

---

## 3. 总体架构：一份 ThemeSpec v1，三端经 SDK 解析

```
design/niux-terminal.theme.json      ← 唯一事实源：ThemeSpec v1 实例（全仓唯一出现 hex 的地方）
        │  契约：auth spec/theme/v1/{schema.json, vectors.json, mapping.md}
        │
        ├── auth-api-band   Tenant branding.theme（同一份 JSON）
        │                   → @band-auth/js/theme：normalizeThemeSpecV1 → resolveThemeTokens → resolveThemeCssVariables
        │
        ├── feed-api-band   仅按 docs/embed-theme-guide.md 由宿主传 themeSpec（不改 feed 源码）
        │                   → @band-feed/sdk/theme：normalizeThemeSpecV1 → resolveThemeTokens → buildFeedThemeCssVariables
        │                     输出 66 个 --feed-* 变量；控制台现有 token 在 terminal 作用域内只做 var(--feed-*) 别名
        │
        └── niux.com        ThemeSpec 解析器（现有 src/lib/theme-spec.ts 为同一契约的镜像实现，用 vectors.json 断言一致）
                            → resolveThemeCssVariables / withHostAliases（已有 --color-* RGB 通道别名）
                            → nx-terminal.css 只引用变量或 color-mix 派生，组件与样式不写 hex
```

- 三端都不自己发明 token 名与色值；改主题只改这一份 JSON，三端跑各自解析器并对比 `vectors.json`。
- 仓库分工不变（npm / pnpm / Tailwind 4），不新增跨仓运行时包；niux 是否改用 vendor tarball 引入 SDK 主题解析器，见 §11 细节项。

---

## 4. niux.com 落地方案

### 4.1 样式隔离（最高优先级风险项）

v16 的 `app.css` 含全局元素选择器（`body`、`a`、`button,select,input`、`svg`、`h1,h2,h3,p`）和大量通用类名（`.content`、`.sidebar`、`.hero`、`.brand`、`.avatar`、`.section`、`.actions` 等）。直接全局引入会污染现有 Tailwind 页面。

方案：

1. 新建 `src/styles/nx-terminal.css`，**所有选择器收进 `.nx-t` 作用域**（如 `.nx-t .sidebar`、`.nx-t a`、`.nx-t svg`），token 写到 `.nx-t { --bg:…; --ink:… }`，不写 `html` / `body` / `html[data-theme=…]` 全局规则。
2. 新页面统一用 `<div class="nx-t" data-nx-theme="terminal">…</div>` 包裹（或新建 `TerminalLayout.astro` 负责包壳），旧页面完全不受影响。
3. 与 Tailwind 3 共存：Tailwind preflight 已做 reset，`nx-terminal.css` 里只保留 v16 需要的差异化规则；加载上只在 terminal 页面按需引入（`import '../styles/nx-terminal.css'`），不进全局 `index.css`。
4. 图标：v16 用内联 SVG symbol sprite（`#s-search`、`#s-save` 等 16 个），抽成 `TerminalIcons.astro` 注入 `<svg><defs>`，新壳不再使用 Material Symbols 字体图标。
5. 字体：v16 引用 `../assets/*.woff2`，改为复用 niux 已有自托管字体 `/fonts/plus-jakarta-sans-latin.woff2`、`/fonts/jetbrains-mono-latin.woff2`，不新增字体文件；`--display` 用 Jakarta（terminal 主题如此）。

### 4.2 Token 映射（ThemeSpec v1 → niux 变量，不写 hex）

niux 的 Tailwind 用 RGB 通道变量（`rgb(var(--color-primary) / <alpha>)`）。`src/lib/theme-spec.ts` 里 `resolveThemeCssVariables` / `withHostAliases` 已经把 ThemeSpec 解析出的标准变量自动写成 niux 别名（`--color-primary`、`--color-background`、`--color-surface`、`--color-text-main`、`--color-text-muted`、`--color-border`、`--color-success`、`--color-warning`、`--color-error`、`--color-ring`），**不需要手填 RGB 数字**，只需让 `.nx-t` 作用域消费这些变量：

| niux 变量 | 取值来源（全部来自 ThemeSpec 解析结果或 color-mix 派生） |
|---|---|
| `--color-primary` / `--color-background` / `--color-surface` | 解析器输出（RGB 通道） |
| `--color-text-main` / `--color-text-muted` / `--color-border` | 解析器输出（RGB 通道） |
| `--color-ring` / `--color-success` / `--color-warning` / `--color-error` | 解析器输出（RGB 通道） |
| `--radius-lg` / `--radius-md` / `--radius-sm` | 解析器派生：R / R−2 / R−4 |

v16 专属变量在 `src/styles/nx-terminal.css` 的 `.nx-t` 块内**只做一次**别名 / 派生（组件样式只引用 `var(--…)`）：

| v16 变量 | 写法（无 hex） |
|---|---|
| `--bg` | `var(--background)` |
| `--panel` / `--card-bg` | `var(--surface)` |
| `--side-bg` | `color-mix(in srgb, var(--background), var(--foreground) 3%)` |
| `--ink` | `var(--foreground)` |
| `--muted` | `var(--muted-foreground)` |
| `--line` | `var(--border)` |
| `--paper` | `color-mix(in srgb, var(--surface), var(--foreground) 6%)` |
| `--accent` | `var(--primary)` |
| `--accent-ink` | `var(--primary-foreground)`（SDK 对比度计算） |
| `--orange` | `var(--warning)` |
| `--nav-active-bg` | `color-mix(in srgb, var(--primary) 14%, var(--background))` |
| `--star-color` / `--star-fill` | `var(--warning)` |
| `--domain-bg` | `color-mix(in srgb, var(--primary) 10%, var(--background))` |
| `--domain-soft` | `color-mix(in srgb, var(--foreground) 70%, var(--primary))` |
| `--domain-btn` | `var(--primary)` |
| `--card-radius` / `--nav-radius` / `--tag-radius` / `--thumb-radius` | `var(--radius-lg)` / `var(--radius-md)` / `var(--radius-sm)` / `var(--radius-md)` |
| `--sidebar-w` | `232px`（布局常量，不属于主题色，仅此一处） |

> `color-mix` 的百分比是按 v16 色值反推的初始值，实现时与截图逐项核对一次后固定；要调只改 `.nx-t` 这一处，组件不动。**不改** `:root` 与 `[data-theme="dark"]` 现有值，避免旧页回归。

### 4.3 组件与文件清单

| 新增文件 | 职责 |
|---|---|
| `src/layouts/TerminalLayout.astro` | terminal 壳：`<html data-theme="terminal">`（或页面容器 `.nx-t`）、sprite 注入、`TerminalIcons`、`nx-terminal.css`、SEO head 复用 BaseLayout 能力 |
| `src/components/terminal/Sidebar.astro` | 侧栏（品牌/logo、折叠、主导航 aria-current、账号区 SSR 渲染、主题切换） |
| `src/components/terminal/TopBar.astro` | 搜索按钮（⌘K）+ 收藏入口 |
| `src/components/terminal/TerminalFooter.astro` | 页脚 |
| `src/components/terminal/ProjectCard.astro` | 项目卡（GitHub 数据脚注、标签、收藏、部署入口） |
| `src/components/terminal/NewsRail.astro` | 开源头条侧栏 |
| `src/components/terminal/NewsDesk.astro` | 开源头条页列表（对应 `news.html` 的 `feedDesk`） |
| `src/components/terminal/ProjectDetail.astro` | 项目详情正文（对应 `immich.html`：hero / 正文 / NiuX 观点 / 分节图文） |
| `src/components/terminal/ServicePanel.astro` | 域名 / GEO 双 Tab 面板（对应 `#domains`：查询表单、GEO 表单） |
| `src/components/astro/TerminalIcons.astro` | SVG sprite |
| `src/pages/news.astro`（+ `en/news.astro`） | 开源头条页 |
| `src/pages/projects/[slug].astro`（+ `en/projects/[slug].astro`） | 项目详情页 |
| `src/scripts/terminal/*.ts` | 侧栏折叠、Tab、搜索弹窗、表单交互（按页拆小模块） |

### 4.4 全站页面清单与壳层映射（按 D1：全站换壳，含管理后台）

niux 现有 **44 个 Astro 页面 + 11 个视图组件**，全部迁入 terminal 壳。按「壳」「视图」「后台」三类归并：

**A. 前台页面（BaseLayout → TerminalLayout）**

| 页面/路由 | 视图组件 | 处理 |
|---|---|---|
| `/` 首页 | `HomeView` | 新建 `HomeTerminalView`，完全替换（含 `#domains` 开发者域名与 GEO 双 Tab） |
| `/news`（新增）+ `/en/news` | 新建 | 开源头条页（对应 `news.html`：`feedDesk` 列表） |
| `/projects/[slug]`（新增）+ `/en/projects/[slug]` | 新建 `ProjectDetailTerminalView` | 项目详情页（对应 `immich.html`：hero + 正文 + NiuX 观点 + 分节图文） |
| `/geo-studio`、`/en/geo-studio` | `GeoStudioView` | 保留功能，套新壳 |
| `/marketplace`、`/en/marketplace` | `MarketplaceView` | 套新壳 |
| `/pricing`、`/en/pricing` | `PricingView` | 套新壳 |
| `/guides`、`/guides/[slug]` 及 `/en/*` | `GuidesIndexView`、`GuideDetailView` | 套新壳 |
| `/community`、`/en/community` | `CommunityView` | 套新壳 |
| `/suffix/[zone]`、`/en/suffix/[zone]` | `SuffixLandingView` | 套新壳 |
| `/domain/[name]`、`/en/domain/[name]` | `DomainDetailsView` | 套新壳 |
| `/help`、`/help/[slug]` 及 `/en/*` | 页面内联 | 套新壳 |
| `/report`、`/en/report` | 页面内联 | 套新壳 |
| `/login`、`/en/login`、`/register/[domain]` | `LoginView` 等 | 外框套 terminal 壳；登录表单不重写，走 auth 品牌配置（见 §5） |
| `404` | 页面内联 | 套新壳 |

**B. 用户控制台（UserLayout → TerminalLayout）**

| 路由 | 处理 |
|---|---|
| `/dashboard`、`/dashboard/domains`、`/dashboard/credits`、`/dashboard/geo` | 套新壳（保留全部功能与数据） |
| `/settings/[id]` | 套新壳 |

**C. 管理后台（AdminLayout → TerminalLayout，按 D1 一并换）**

| 路由（`/admin/*`） | 处理 |
|---|---|
| `index`、`inventory`、`registrations`、`inquiries`、`users`、`content`、`dns-monitor`、`geo`、`intelligence`、`intelligence/inbox`、`settings` | 换上终端壳与 token；保留表格/表单/弹窗等既有业务交互与权限 |

**共同约束**

- 所有页面换壳，**URL 不变**：`/sitemap.xml`、`/robots.txt`、`/llms.txt`、`/llms-full.txt`、`/api/**`、`/en/**` 路径保持原样。
- 旧 `Header.astro` / `Footer.astro` / `HomeView.astro` 保留在仓库中直至全站验收通过后删除；新壳在 `components/terminal/` 与 `TerminalLayout.astro`。
- 视图组件是替换内部标记与 class，不是重写业务逻辑；每个视图的 props 与 API 调用保持不变。

### 4.5 交互与脚本策略

- **不整段搬 `app.js`**（56KB 含模拟数据与 SPA 状态机）。按页拆成 `src/scripts/terminal/` 小模块：侧栏折叠（localStorage 持久化）、Tab 切换、`lookup` / `geoForm` 表单校验、搜索弹窗（`⌘K`）、收藏。
- **弹窗统一走 `Modal.astro` 原语**（`data-ui-modal`、`aria-modal`、焦点恢复、`dirtyGuard`），不用 v16 的原生 `<dialog>`；`ConfirmModal` 用于危险操作；表单提交走 `FormActionBar` + `setButtonLoading`。
- 账号区由 Astro SSR 输出（`Astro.locals.user`），不再像原型那样客户端渲染 `#accountZone`，避免首屏闪烁。
- 保留 aria 属性（`aria-current`、`aria-expanded`、`aria-controls`）、键盘可达与 `focus-visible`；滚动、折叠动画在 `prefers-reduced-motion` 下关闭。

### 4.6 数据对接（按 D4：全部真实对接，不用假数据）

| 区块 | 真实数据源 | 落地方式 | 备注 |
|---|---|---|---|
| 项目列表（首页） | GitHub REST API：repo 元数据、languages、commit activity（weekly stats）+ 平台自维护的项目清单 | 定时任务拉取 → D1 每日快照（stars/forks/issues/licenses/language/langs/weeks/commits）→ 页面只读快照 | GitHub 匿名限流 60 次/时，需配 Token（走 Secrets，不入库） |
| 项目新增量 / 热门 | 自身快照对比 + GitHub / Hugging Face 数据 | 定时任务对比昨日快照算 Star 增量、活跃周数；HF 模型数据同表结构 | 按工作记录已确认的分工 |
| 开源头条 | Band Feed 通用资讯（已有 `src/lib/server/bandFeed.ts`、`/api/webhooks/feed.ts`）+ 自采 GitHub/HF 动态 | 调 feed 接口 / webhook 入 D1，按选题与项目关联；新闻与项目关联由 niux 处理 | 不重造 feed 采集能力 |
| 域名后缀 / 配额 / 市场 | 现有 `ServerStore.getZones` / `getDomains`（D1） | 直接复用 | |
| 域名查询 / 跳转 | 现有查询 API 与 Edge KV | 直接复用 | |
| GEO 检测 | 现有 `visibility-check` 等 GEO API + D1 | 直接复用；未接入的步骤显示真实状态，不写「演示」文案 | |
| 登录态 / 收藏 | `Astro.locals.user` + Band Auth；收藏落 D1 或 localStorage（按现有能力） | 直接复用 | |

**数据管道（独立后端任务，不混在换壳前端工时里）**：
- 新增 D1 表（草案，需与现有 schema/迁移核对后定稿）：`oss_projects`（项目清单）、`oss_snapshots`（每日 Star/提交/语言快照）、`oss_news`（头条条目与项目关联）。
- 定时任务（Cloudflare Cron Trigger / 现有维护工作流）：拉 GitHub → 写快照 → 算增量；拉 Band Feed → 写入库；失败保留上一份快照并在页面标注「数据更新于 X」。
- 依赖：GitHub Token 配额、Band Feed 接口可用性、Hugging Face API（模型数据）。任一失败可降级到昨日快照，不阻塞换壳上线。

### 4.7 i18n / SEO / 门禁

- 新组件文案走 `terminal-i18n.ts` 字典，先中文上线、补英文；`<html lang>`、canonical、hreflang、JSON-LD 沿用 BaseLayout 逻辑，不改 SEO 输出。
- 语义与可访问性：每页唯一 `h1`、`<aside aria-label>`、`<nav>`、`<main>`；对比度按 §2.2 估算值复核（主文字 ≥ 7:1，次文字 ≥ 4.5:1）。
- 交付前跑：`npm run lint`、`npm test`（`test:ui` 会拦 `<dialog>`/`window.alert` 等）、`npm run build`，并用真实浏览器验证桌面/移动与旧页回归。

### 4.8 上线顺序与回滚

- 按 D1 全站换壳：不再按「只换几类页面」分批，但仍按模块顺序推进——① 样式与壳层 → ② 前台营销页 → ③ 控制台 → ④ 管理后台 → ⑤ 英文版收口。每个模块完成即验收，问题就地修。
- 回滚：`TerminalLayout` 与旧 `BaseLayout` 并存；新页面通过 `src/pages` 替换前先验证，出问题可回退到旧组件（保留旧 `Header/Footer/HomeView` 直到全站验收完成后再删除）。
- 数据管道与换壳解耦：数据接入失败时读上一份快照（带更新时间），不阻塞页面换壳。

---

## 5. auth-api-band 登录界面风格对齐

### 5.1 现状与可用机制

- auth 是多租户身份平台，登录界面有 `hosted`（托管页）/ `embedded`（`@band-auth/react`）/ `custom`（自建）三档；niux 依赖 `@band-auth/web`，有 `/login` 页 + `AuthModalRoot` + `bandAuthModal.ts`。
- 租户主题走 **ThemeSpec v1**（`branding.theme`），已有 `dark-terminal` 预设：`primary #38BDF8`、`background #0B1120`、`surface #111827`、`foreground #E2E8F0`、`muted #94A3B8`、`border #1E293B`、`ring #38BDF8`、`danger #FB7185`、`success #34D399`、`warning #FBBF24`、`radius 6px`、`font mono`、`density compact`、`shadow none`。
- 与 v16 terminal 的差异：主色蓝 → 绿（`#3ddc97`）、背景 `#0B1120→#0b1117`、面板 `#111827→#111a22`、边框 `#1E293B→#22303d`、圆角 `6→8px`、字体。
- 校验约束（`spec/theme/v1/schema.json`）：只接受 `#RRGGBB`；`color` / `colorDark` 各自 10 个语义键；`font` 只允许 `system|serif|rounded|mono`；未知字段在管理端写入时会被拒绝。

### 5.2 落地方案：在 auth 配品牌，不在 niux 重写登录界面

按 auth 官方接入说明配置（**不改 auth 源码、不在 niux 重写登录/账号页**）：

- **配置入口**：auth 管理台「品牌编辑器」，或管理 API `PUT /platform/pools/{poolId}/branding`、`PUT /platform/sites/{siteId}/branding`（body `{ "branding": { ... } }`，需管理员会话；见 `docs/TENANT-INTEGRATION-GUIDE.md` §3 / §9）。
- **配置内容**：
  - `theme` = §2.2 的 `design/niux-terminal.theme.json`（ThemeSpec v1，`mode: dark` + `preset: dark-terminal` + `color` 组；`schemaVersion: 1`、仅 `#RRGGBB`、≤ 4096 字节，写入口严格校验、未知字段拒绝——`spec/theme/v1/schema.json`）。
  - 其他品牌字段按需：`brandName: "NiuX"`、`hidePlatformBrand: true`、`logoUrl / darkLogoUrl / faviconUrl`、`copy`（登录/注册标题副标题）。
- **覆盖范围**：auth 托管页、`@band-auth/react` 嵌入、`@band-auth/js` 自建页共用同一份 `branding` 与同一解析器（`@band-auth/js/theme`：`normalizeThemeSpecV1` → `resolveThemeTokens` → `resolveThemeCssVariables`），配一次三处生效。
- niux 当前走 `@band-auth/web` 弹窗（`/login` 只是宿主），弹窗视觉由 auth 的 branding 主题决定；**niux 不自绘登录表单、不加登录页自有样式**。

### 5.3 niux 侧只做 3 处接线（不重写 UI）

| 位置 | 现值 | 要改成 |
|---|---|---|
| `src/lib/theme-spec.ts` → `DEFAULT_NIUX_THEME_SPEC` | 浅色蓝（`mode: 'auto'`，`primary #2563EB`，`colorDark #60A5FA`，`radius 12px`） | 改成 `design/niux-terminal.theme.json` 的内容（单一来源，不从 JSON 复制出第二份；构建时可 import JSON），保证 `ThemeStyle.astro` 注入与登录卡一致 |
| `src/lib/theme-spec.ts` → `buildThemeCss` | 只输出 `light/ocean` 与 `dark/midnight/forest` 两组选择器 | 深色组追加 `html[data-theme="terminal"]`，否则 terminal 页面拿不到 ThemeSpec 变量 |
| `src/scripts/bandAuthModal.ts` → `resolveThemeMode` | `dark/midnight/forest` 才算深色 | 加入 `terminal`，否则 terminal 下登录弹窗会被当浅色传 `themeMode` |

- `/login` 页面只保留现有 `@band-auth/web` 弹窗宿主；外框随全站套 terminal 壳即可，**不重排登录表单**。
- 托管页直跳（`/api/auth/oidc/login`）同样读租户 `branding`，无需额外改动。

### 5.4 公开仓约束

- auth 仓库是公开仓库，禁止出现私有品牌名/私有域名；**只通过租户配置传值，不把 niux 的值写进 auth 源码或 preset 默认值**（改 `dark-terminal` 默认会影响其他租户）。
- 若确有必要在 auth 侧增强，只允许做通用能力（例如 ThemeSpec 增可选 `fontFamily` 白名单），不改业务逻辑与默认视觉。

---

## 6. feed-api-band 管理界面风格对齐（按 feed 文档配置 themeSpec，不改 feed 源码）

### 6.1 配置依据（来自 feed 文档）

- `docs/embed-theme-guide.md`：租户自有页面嵌入 Feed 时，**由宿主传 `ThemeSpec v1`**（`FeedStudioProvider themeSpec` / `<feed-studio-embed>` 的 `.themeSpec` / `mountFeedEmbed({ themeSpec })`；更新用 `setThemeSpec`，走带 revision 的 postMessage 热更新，不重载 iframe）；**Feed 自有域名直接打开 `/studio`、`/embed` 时保持官方固定样式，忽略租户主题注入**；不接受任意 CSS、HTML、URL 主题参数或 JSON 字符串。
- `docs/tenant-ui-standard.md` §1.2：网站持有并选择自己的主题，SDK 只消费当前实例配置（`--feed-*` 变量定义在 `.feed-studio-root`）。
- 结论：**不改 feed 的 `web/src/index.css` / 控制台源码 / 不新增 feed 主题表**。

### 6.2 落地方案：niux 作为宿主传同一份 ThemeSpec v1

1. **主题源**：`design/niux-terminal.theme.json`（同一份 ThemeSpec v1，唯一 hex 源）。
2. **接入方式**（按 feed 文档三选一，取决于 niux 如何呈现 Feed 管理界面）：
   - React 宿主：`<FeedStudioProvider transport={...} themeSpec={terminalThemeSpec} locale="zh"><FeedStudio /></FeedStudioProvider>`；
   - iframe / 任意栈：`<feed-studio-embed ...>` 设置 `.themeSpec = terminalThemeSpec`，或 `mountFeedEmbed('#slot', { baseUrl, tokenEndpoint, themeSpec, locale: 'zh' })`；主题变化时调 `handle.setThemeSpec(next)`；
   - 只取 API 自己画：不嵌 Feed UI（niux 现有 `/admin/intelligence` 即走 API，不涉及主题）。
3. **文档要求**：传对象而非 JSON 字符串；`schemaVersion: 1`；≤ 4 KiB；只接受 `#RRGGBB`；对比度不达标整组回退；不要给 Provider 设随主题变化的 `key`（会重建子树丢草稿）。
4. **feed 自有 `/console`（平台管理台）**：按文档属于平台官方样式，不在租户 `themeSpec` 范围内——**不由 niux 改、也不在 niux 重写**；若将来要它变终端黑，属 feed 平台自身皮肤需求，另行在 feed 立项。

### 6.3 明确不做

- 不改 feed 的 `web/src/index.css`，不加 `html[data-theme="terminal"]` 别名块，不改 `ThemeSwitch` / `lib/theme.ts` / 不加 terminal localStorage 值。
- 不在 niux 重画 feed 管理界面（Feed 的租户工作台/微件由 `@band-feed/react` / `<feed-studio-embed>` 提供，主题经 `themeSpec` 传入）。

---

## 7. 统一主题治理（ThemeSpec v1）

1. **单一事实源**：`niux.com/design/niux-terminal.theme.json`（ThemeSpec v1 实例）。**全仓只有这一个文件允许出现主题 hex 值**；组件、样式、模板里不得写 `#0b1117`、`#3ddc97` 之类的终端色，也不得新造自由 hex 变量。
2. **契约对齐**：字段以 auth `spec/theme/v1/schema.json` 为准（10 个语义色 + radius/font/density/shadow/layout）；写入前跑 `normalizeThemeSpecV1` + 对比度校验（`validateThemeContrast` / `validateThemeSpecForWrite`）；三端解析结果须与 `vectors.json` 一致。
3. **三端消费**：auth 租户 `branding.theme` = 该 JSON（auth 管理台/API 下发）；feed 由 niux 宿主按 embed-theme-guide 传 `themeSpec`（feed SDK 解析，不改 feed 源码）；niux = 本地 ThemeSpec 镜像解析器（`src/lib/theme-spec.ts`）输出变量，`nx-terminal.css` 只做 `var()` 别名与 `color-mix()` 派生。
4. **变更流程**：改 JSON → 三端跑各自门禁（niux `npm test`；auth `verify`；feed `lint/test/build`）→ 对比度校验不降级 → 视觉验收。
5. **防硬编码门禁**：在 niux 的 `scripts/verify-ui-standards.ts`（`npm run test:ui`）增加一条断言：`src/styles/nx-terminal.css` 及 `components/terminal/**` 中不得出现终端主题的 hex 字面量；允许的 hex 只出现在 `design/niux-terminal.theme.json`。feed 侧同理在 lint/评审中检查新增 CSS 无 hex。
6. **解析器漂移**：niux 的 `theme-spec.ts` 是 auth `@band-auth/js/theme` 的镜像实现；若长期维护，建议在 niux 打包 vendor 一份 SDK 主题模块（同 `@band-auth/web` 的 tarball 方式），或至少把 `vectors.json` 对照加入单测。

---

## 8. 分期与工作量估算（人日，估算，按全站换壳 + 真实对接重排）

| 阶段 | 内容 | 仓库 | 估算 |
|---|---|---|---|
| P0 | token 提取与源文件、映射表 | niux | 0.5 |
| P1 | `nx-terminal.css` 作用域化（438 条规则加 `.nx-t` 前缀）+ sprite + 字体接入 | niux | 2 |
| P1 | 壳层组件（Sidebar/TopBar/Footer/移动端折叠/账号区 SSR） | niux | 1.5–2 |
| P1 | 前台视图换壳：首页、开源头条页、项目详情、GEO、域名市场、价格、教程、社区、后缀落地页、域名详情、帮助、举报、404、登录注册（12 个视图组件 + 内联页） | niux | 9–11 |
| P1 | 用户控制台：`/dashboard`、domains、credits、geo、settings | niux | 2–3 |
| P1 | 管理后台：AdminLayout 换壳 + 11 个 `/admin/*` 页面 | niux | 2–3 |
| P1 | 英文版路由对齐（`/en/**` 复用同一视图组件，补文案与回归） | niux | 1–2 |
| P2 | 真实数据对接：GitHub/HF 采集、Star 快照表、增量、头条源、缓存/限流/失败兜底 | niux（后端） | 4–6 |
| P2 | auth 品牌配置下发（管理台/API 写入 `branding.theme` = ThemeSpec v1 + 校验） | auth（配置） | 0.5 |
| P2 | niux 侧 auth 接线 3 处（§5.3；不重写登录 UI） | niux | 0.5 |
| P2 | feed：按 embed-theme-guide 在 niux 宿主传 `themeSpec`（不改 feed 源码；若 niux 不嵌 Feed UI 则为 0） | niux / feed（配置） | 0.5 |
| P3 | 全站回归（44 页）、真实浏览器验收、对比度/无障碍、门禁 | 全部 | 2–3 |
| **合计** | | | **约 25–35 人日（估算）** |

> 估算口径：单人投入、不含评审等待；实际排期以页面清单逐项拆解为准。数据管道（P2）可与前台换壳并行，但依赖 GitHub Token 与 feed 接口就绪。

---

## 9. 风险与应对

| 编号 | 风险 | 级别（高/中/低） | 应对 |
|---|---|---|---|
| RK-01 | v16 全局选择器/通用类名在换壳期与旧组件冲突 | 高 | 全部规则收进 `.nx-t`；按模块替换并逐页验收 |
| RK-02 | v16 用原生 `<dialog>`，违反 niux UI 规范且 Safari 14 不兼容 | 高 | 改用 `Modal.astro` / `ConfirmModal` 原语；`npm run test:ui` 拦截验证 |
| RK-03 | `data-theme="terminal"` 不在现有 `buildThemeCss` 分组内，登录卡/弹窗拿不到主题变量 | 中 | 深色组追加 `html[data-theme="terminal"]`；`bandAuthModal` 识别 `terminal` |
| RK-04 | 改 auth `dark-terminal` 默认预设会影响其他租户 | 中 | 不动预设默认值，仅用租户级 `color` 覆盖 |
| RK-05 | feed 自有 `/console` 不在租户 themeSpec 范围（按文档） | 中 | 不改 feed 源码；niux 嵌入 Feed 组件时传 `themeSpec`，feed 自有 `/console` 保持官方样式 |
| RK-06 | 真实数据对接失败/限流导致项目列表、头条空白 | 中 | D1 每日快照兜底 + 页面标「数据更新于 X」；GitHub Token 走 Secrets；失败读昨日快照 |
| RK-07 | 英文版/SEO/JSON-LD 回归 | 中 | 保留 BaseLayout SEO 逻辑；回归 `sitemap`/`hreflang`/`llms.txt` |
| RK-08 | 深色主题对比度不足 | 中 | 按 §2.2 估算值复核；关键文字走 WCAG AA 4.5:1 实算 |
| RK-09 | 两套壳并存期样式串扰 | 低 | 新旧壳样式物理隔离（不同文件、不同 class 前缀） |
| RK-10 | 全站 44 页 + 11 个后台页回归量大，漏改导致局部错位 | 中 | 按模块验收清单推进；每模块真实浏览器截图比对；全站完成后统一巡检 |
| RK-11 | 三端各自维护解析器/变量表，出现 token 漂移 | 中 | 只认 `design/niux-terminal.theme.json` 一份；三端跑 `vectors.json` 断言；niux 侧可 vendor SDK 主题模块 |
| RK-12 | 实现时又写死 hex / 私造颜色变量 | 中 | `npm run test:ui` 增断言扫描终端 CSS/组件无 hex；评审 checklist 检查；新色一律 `color-mix` 派生或回 ThemeSpec 提标准字段 |

---

## 10. 验收清单

- [ ] 全站 44 个 Astro 页面（含 `/admin/*`、`/dashboard/*`、`/en/**`）全部为 terminal 样式，无页签/按钮/表格残留旧样式
- [ ] 所有新页面无 `<dialog>`、无 `window.alert/confirm/prompt`；`npm run lint`、`npm test`、`npm run build` 通过
- [ ] 真实浏览器验证：侧栏折叠、移动端抽屉、Tab、搜索弹窗、表单校验、登录态展示、管理后台表格与弹窗
- [ ] 真实数据生效：项目列表/头条/域名/GEO 均来自真实接口或 D1 快照；断网/接口失败时读上一份快照并显示更新时间，不出现空白页
- [ ] 主题：只有 terminal 一套；页面上没有 editorial/directory 切换入口
- [ ] 主题全部来自 `design/niux-terminal.theme.json`（ThemeSpec v1）：`nx-terminal.css` 与 `components/terminal/**` 无终端 hex 字面量、无自造 hex 变量；`npm run test:ui` 的防硬编码断言通过；ThemeSpec 对比度校验不触发整组回退
- [ ] auth 品牌配置下发后（管理台/API 写入 `branding.theme` = ThemeSpec v1），托管页与 `@band-auth/web` 弹窗主色 `#3ddc97`、底色 `#0b1117`、圆角 8px、深色；无蓝色残留（用真实租户或 auth 本地 demo IdP 验证；niux 未重写登录 UI）
- [ ] niux 宿主按 `docs/embed-theme-guide.md` 传 `themeSpec` 后 Feed 组件主题生效；feed 自有 `/console` 保持官方样式（未改 feed 源码）
- [ ] `sitemap.xml`、`robots.txt`、`llms.txt`、`hreflang`、JSON-LD 输出不变

---

## 11. 已确认决策与剩余细节

已确认（见 §0）：D1 全站换壳含管理后台；D2 只保留 terminal；D3 feed 仅宿主传 `themeSpec`；D4 真实数据对接；D5 ThemeSpec v1 标准、不硬编码；D6 auth 的配置 auth、feed 的配置 feed，不在 niux 重写。

进入开发前还需细化的细节（不阻塞，按开发顺序补齐）：
1. **页面清单排期**：44 页逐页归属与先后顺序（建议：首页/头条 → 营销页 → 控制台 → 后台 → 英文版收口）。
2. **数据表结构**：`oss_projects` / `oss_snapshots` / `oss_news` 字段与现有 `db/schema.sql`、迁移号（005–008）的衔接，开发前与现有迁移核对后定稿。
3. **GitHub/HF Token 与配额**：Secrets 配置名、每日调用预算、失败告警。
4. **后台权限回归**：`/admin/*` 换壳后需回归鉴权、表格分页、批量操作与弹窗焦点。
5. **niux 主题解析器**：继续用本地 `src/lib/theme-spec.ts` 镜像（+ `vectors.json` 断言），还是 vendor `@band-auth/js/theme` / `@band-feed/sdk/theme`；`DEFAULT_NIUX_THEME_SPEC` 直接 import `design/niux-terminal.theme.json`，避免在 TS 里再写一份色值。

---

*本方案为产品设计参考，具体实施请结合公司合规与法务要求确认。*
