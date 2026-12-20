# NIUX Domain 代码全量审计报告（Code Audit Report）

> **审计对象**：`Musxi/niux-Domain`  
> **审计分支 / 基准提交**：`arena/9228eb5a-niux-domain`（基准 `76ccc53`）  
> **审计日期**：2026-11-28  
> **技术栈**：Astro 5 SSR + `@astrojs/cloudflare` + Cloudflare D1 (SQLite) / KV + Tailwind CSS v3 + TypeScript  
> **审计模式**：全量源码静态审计 + 依赖安装构建校验 + 自动化测试验证 + 交互/IA/设计系统/UI 专项走查（源码未做任何改动）

---

## 1. 执行摘要（Executive Summary）

`niux-Domain` 已完成从早期 React + Vite SPA 向 **Astro 5 SSR + Cloudflare Pages 边缘架构（D1 数据库与本地内存双态回退）** 的核心迁移，实现了多后缀二级域名查注、Cloudflare DNS 多记录同步、KV 302 边缘跳转、管理/用户双控制台，以及 10 引擎 GEO/SEO 诊断与积分钱包体系。

然而，本次全量审查在工程安全维度发现 **19 项工程与安全缺陷**（其中 **P0 级 4 大类**、**P1 级 6 项**、**P2 级 6 项**、**P3 级 3 项**），并在交互体验、信息架构（IA）、设计系统与 UI 专项走查中额外识别出 **11 项高价值体验与视觉缺陷**（含首页核心遥测 SVG 曲线/地图着色在浏览器实际渲染失效的严重视觉 Bug、中英双语控制台路由断层、主题色对比度不足与无焦点陷阱弹窗）。在解决 **D1 Schema 约束冲突、多处无校验付费/升级绕过、Preview 免密越权边界、`upgrade_tier` 会话失同步、积分并发双花竞态** 以及 **首屏 SVG 渲染修复** 之前，**不建议直接发布至生产环境**。

### 缺陷严重度统计

| 严重级别 | 数量 | 核心风险概览 | 是否阻断上线 |
| --- | :---: | --- | :---: |
| **P0（严重）** | 4 类（共 12 项细项） | D1 `CHECK` 约束与 `'enterprise'` 写操作冲突崩溃；订单/升级/注册付费绕过；Preview 模式无 D1 即开放超级管理员免密；多接口越权读写与敏感配置暴露 | **是（必须阻断）** |
| **P1（高优）** | 6 项 | 升级套餐后 Cookie/Preview Token 未刷新导致权益仍被拦截；积分扣减与月度领取并发竞态；`apiFetch` 丢弃 `status` 导致 402 弹窗成死代码；`FormActionBar` `cancelAction="close"` 失效；注册页硬编码伪验证码；GEO 探测对站内故障域伪造 `HTTP 200` | **是（高优先级修复）** |
| **P2（中优）** | 6 项 | `wrangler.toml` 缺 `SESSION`/占位 `DB`；SSRF 缺端口限制与动态域名 DNS 重绑定防护；`robots.txt` 子串误匹配；社区刷赞未去重；单 Isolate 访客限流与信任 `X-Forwarded-For`；DNS `host` 校验/CNAME 互斥与 `syncRecordToEdge` 重复建记录 | **建议上线前修复** |
| **P3（低优）** | 3 项 | `bun.lock` 与失配 `package-lock.json` 并存；残留未用 React/`recharts` 依赖；死代码 `functions/api/system/bootstrap.ts` 与过时文档/文案漂移 | **可排期清理** |
| **UX / IA / 设计 / UI** | 11 项（另附 6 维评测） | **首页 `HeroTelemetryPanel` SVG 变量漏包 `rgb(...)` 导致曲线与地图失效**；`.glass-panel` `rgba()` Safari 14 语法隐患；中英双语至控制台全中文断层；`forest` 主题同色冲突及 AA 对比度不足；Modal 缺 Focus Trap；`GeoStudioView` 3,684 行信息超载 | **建议纳入上线前后双阶段修复** |

---

## 2. 自动化构建与测试验证实况

审计过程中在不修改仓库 `package-lock.json` 的前提下临时安装依赖完成校验（事后已清理 `node_modules/` 与 `dist/`，保持工作区干净）。

| 检查命令 | 执行结果 | 实测细节与发现的问题 |
| --- | --- | --- |
| `npm ci --no-audit --no-fund` | **失败（`EUSAGE`）** | `package-lock.json` 与 `package.json` 严重失配，缺失 `astro@5`、`@astrojs/cloudflare@12` 等新版本锁记录，且 `wrangler`、`esbuild` 版本冲突，导致 CI 标准安装无法直接通过 |
| `npm run lint`（`tsc --noEmit`） | **通过（0 错误）** | `tsc` 不解析 `.astro` 模板属性，因此遗漏了 `.astro` 中的 Prop 类型错误（如 `GeoStudioView.astro:1423` 的 `cancelAction="close"`） |
| `npm test` | **33/33 通过** | `test:core`（10 项）、`test:ui`（12 项）、`test:unit`（11 项）全部通过；但测试范围多覆盖单函数与正则规范，未覆盖 D1 真库约束与权限越权链路 |
| `npm run build`（`astro build`） | **成功（含警告）** | 输出警告：`Enabling sessions with Cloudflare KV with the "SESSION" KV binding...`，提示 `wrangler.toml` 中未配置 `SESSION` KV 绑定，生产部署时可能触发绑定异常 |
| `npm run test:e2e` | **未运行** | `scripts/verify-e2e.ts` 需依赖已启动的服务实例，本次静态审计阶段未拉起后台进程实测 |

---

## 3. 值得肯定的工程基础（正向亮点）

1. **XSS 与结构化数据注入防护到位**：`src/lib/seo.ts:16-24` 的 `safeJsonLd` 对 `<`、`>`、`&`、`\u2028`、`\u2029` 做了统一 Unicode 转义，所有 SSR 内联 `<script type="application/json">` 均经此输出；客户端 `escapeHtml`（`src/scripts/ui.ts:161-168`）覆盖了动态 DOM 渲染；CSV 导出（`src/utils/csvExport.ts`）考虑了公式注入前缀转义。
2. **轻量化 SSR 与前端状态机设计**：后台与用户端图表完全由原生零依赖 SVG 实现，避免加载庞大的 `recharts` 运行时；`src/scripts/uiControllers.ts` 与 `src/scripts/ui.ts` 抽象了 `ModalStateMachine`、`FormDirtyTracker` 与 `ToastQueueManager`，具备未保存表单离开拦截与可访问性焦点恢复能力。
3. **手动重定向追踪与流截断设计**：`src/lib/geo/probe.ts:25-115` 的 `safeProbeFetch` 使用 `redirect: 'manual'` 逐跳重校验 `validateAndNormalizeTargetUrl`，并结合 `AbortController` 超时和字节上限截断流式读取，规避了大文件 OOM 与简单 302 跳转 SSRF。

---

## 4. P0 严重缺陷详述（阻断生产部署）

### [P0-1] D1 数据库 `CHECK` 约束与 `'enterprise'` 套餐冲突，生产写库必败

* **精确位置**：
  * `db/schema.sql:22-23`
  * `src/types.ts`（`UserPlan = 'free' | 'pro' | 'enterprise'`、`GeoTierId = 'free' | 'pro' | 'enterprise'`）
  * `src/lib/server/store.ts:1765-1778`（`_ensureGeoUserRecord`）、`2040-2090`（`upgradeGeoTier`）、`1697-1725`（`getUsers`、`updateUser`）
  * `src/lib/server/security.ts:406-411`（`resolveAuthenticatedUser` Logto OIDC 分支）
* **问题描述**：
  1. `db/schema.sql:22-23` 中建表约束与代码枚举脱节：
     ```sql
     plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro')),
     geo_plan TEXT NOT NULL DEFAULT 'free' CHECK (geo_plan IN ('free', 'pro', 'growth', 'flagship')),
     ```
  2. 系统当前已将最高档位统一命名为 `'enterprise'`（`normalizeGeoTierId` 会将传入的 `'flagship'` 映射为 `'enterprise'`）。当线上启用 D1 后，用户在 `/pricing` 或 `/dashboard/credits` 升级至企业旗舰版，或管理员在 `/admin/users` 将用户设为 `'enterprise'`，执行 `ServerStore.upgradeGeoTier`（`UPDATE users SET geo_plan = ?, plan = ?`）或 `_ensureGeoUserRecord`（`INSERT OR IGNORE INTO users ...`）均会直接触发 SQLite `CHECK constraint failed` 报错。
  3. 即便数据库存在历史记录，`ServerStore.getUsers`（`store.ts:1703`）和 `resolveAuthenticatedUser` 的 Logto 查询分支（`security.ts:409`）均写死 `r.plan === 'pro' ? 'pro' : 'free'`，不仅无法识别 `'enterprise'`，还会将其静默降级为 `'free'`；`getUsers` 也未返回用户的 `geoTier`/`geoCredits` 字段。
  4. `ServerStore.updateUser`（`store.ts:1710-1725`）仅更新 `users.plan`，不更新 `geo_plan` 与对应积分额度，造成管理员改套餐后两端权益分裂。
* **修复建议**：
  ```sql
  -- D1 迁移脚本（重建表或迁移数据时更新 CHECK 约束）
  -- 将 users.plan 与 users.geo_plan 统一约束为:
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro', 'enterprise')),
  geo_plan TEXT NOT NULL DEFAULT 'free' CHECK (geo_plan IN ('free', 'pro', 'enterprise'))
  ```
  并将 `getUsers` 与 `resolveAuthenticatedUser` 统一改用 `normalizeGeoTierId(row.plan)`；在 `updateUser` 修改 `plan` 时同步更新 `geo_plan`（及根据策略同步月度额度）。

---

### [P0-2] 多处支付 / 套餐升级 / 订单生成接口存在客户端定价信任与直接绕过漏洞

* **精确位置**：
  * `src/pages/api/orders.ts:16-42`（`POST /api/orders`）
  * `src/pages/api/users.ts:26-47`（`PUT /api/users` 的 `selfUpgradePro` 分支）
  * `src/pages/api/domains/register.ts:45-58` 与 `src/lib/server/store.ts:635-636`（`registerDomain`）
  * `src/pages/api/geo/credits.ts:38-77`（`upgrade_tier` / `buy_pack`）
* **问题描述**：
  1. **任意伪造已支付订单（`POST /api/orders`）**：任何已登录用户可任意提交 `{ domainName, amount, orderType }`（包括 `amount: 0` 或负数），服务端不做任何域名价格、订单归属或支付凭据验证，直接调用 `ServerStore.createOrder` 写为 `status: 'paid'`。
  2. **无支付直接升级 Pro（`PUT /api/users`）**：任何已登录用户发送 `{ selfUpgradePro: true }` 即可跳过任何支付流程将自己升至 `'pro'`，仅留下一笔 `paymentMethod: 'simulated_card'` 账单，且该路径不同步发放 GEO 月度积分。
  3. **域名注册客户端定价信任（`registerDomain`）**：`src/lib/server/store.ts:635` 逻辑为：
     ```ts
     const price = existing?.salePrice ?? input.paymentAmount ?? 0;
     const isPaid = Boolean(price > 0 || input.isPaid);
     ```
     当注册尚未提前入库的新二级域名时，`existing` 为 `undefined`。此时即使目标后缀 `matchedZone` 配置了 `salePrice > 0`，也会 fallback 到客户端传入的 `input.paymentAmount`（可被篡改为 `0`）与 `input.isPaid`。
  4. **升级与积分包购买未接可信支付确认（`POST /api/geo/credits`）**：`upgrade_tier` 和 `buy_pack` 直接记为 `'paid'` 并即刻发放套餐与永久积分。
* **修复建议**：
  * **下线危险端点/分支**：删除 `PUT /api/users` 中的 `selfUpgradePro` 逻辑；对 `POST /api/orders` 限制仅管理员创建或由服务端内部流程调用，不向普通用户直接开放无验证 `paid` 写接口。
  * **服务端统一定价**：`registerDomain` 中 `price` 必须按 `existing?.salePrice ?? matchedZone?.salePrice ?? 0` 从服务端配置读取，完全忽略客户端传入的 `paymentAmount` 和 `isPaid`。
  * **真实支付闭环**：上线真实支付前，付费类订单先生成 `status: 'pending'` 订单并返回支付会话，待支付网关服务端回调（Webhook 验签确认实付金额与币种）后再原子性激活域名/套餐/积分。

---

### [P0-3] Preview 免密边界过宽、生产无 `SESSION_SECRET` 失稳、CSRF 检查可绕过

* **精确位置**：
  * `src/lib/server/security.ts:8-28`（`getSessionSecret`、`isPreviewAuthAllowed`）
  * `src/lib/server/security.ts:160-183`（`verifyMutationOrigin`）
  * `src/lib/server/security.ts:380-405`（`resolveAuthenticatedUser` 的 `mock_token_dev_` 与 `_niux_s`）
  * `src/middleware.ts:173-196`（`/admin` 路由守卫）
  * `src/scripts/ui.ts:10-150`（`_niux_s` URL Query 与 `localStorage`/`window.name` 存储）
  * `astro.config.mjs:23-27`（`security.checkOrigin: false`）
* **问题描述**：
  1. **`!env.DB` 即启用免密超级管理员**：`isPreviewAuthAllowed(env)` 规定只要 `!env.DB` 就返回 `true`。即使 `wrangler.toml` 已配置 `ALLOW_DEV_MOCK_AUTH = "false"`，一旦某个 Cloudflare Pages 预览分支或新环境忘记绑定 `DB`，系统即自动开启**硬编码常量密钥**、允许前端免密以 `admin@niux.com` 登录、放行 `Bearer mock_token_dev_admin`，并在 `middleware.ts:188` 允许未登录用户访问 `/admin`。
  2. **生产缺失 `SESSION_SECRET` 导致跨 Isolate 会话失效**：`.env.example` 与 `wrangler.toml` 未声明 `SESSION_SECRET`。在绑定了 `DB` 的生产环境下，若未手动配置长度 $\ge 16$ 的 `SESSION_SECRET`，`getSessionSecret` 会在各 Worker Isolate 的 `globalThis` 生成各自独立随机密钥，导致多节点/冷启动后用户 Cookie 验签失败被迫下线。
  3. **CSRF 校验在缺失 `Origin` 时仅依赖自定义请求头**：`astro.config.mjs` 关闭了内置 Origin 保护；`verifyMutationOrigin` 在请求头不含 `Origin` 时仅检查 `X-Requested-With === 'fetch' || 'XMLHttpRequest'`（`security.ts:182`），或在有 `Bearer`/`X-NIUX-Preview-Session`/`_niux_s` 时直接跳过 Origin 检查（`security.ts:161-175`）。
  4. **会话 Token 暴露在 URL Query 与多处前端存储**：Preview 模式将签名 Token 写入 `localStorage`、`sessionStorage`、`window.name`，并在所有页面跳转和 `apiFetch` URL 中附加 `?_niux_s=<token>`，易通过浏览历史、跨标签页 `window.name` 残留或同源日志造成凭证泄露。
* **修复建议**：
  * 将 `isPreviewAuthAllowed(env)` 收紧为仅在 `env.ALLOW_DEV_MOCK_AUTH === 'true'` 且明确为非生产环境时开启；生产环境下 `SESSION_SECRET` 缺失应快速失败或拒绝签发凭证。
  * `verifyMutationOrigin` 在浏览器写操作（Cookie 鉴权）时必须要求合法 `Origin`（或回退校验同源 `Referer` + `Sec-Fetch-Site`），拒绝无来源凭证的写请求。
  * Preview 会话统一采用 `SameSite=None; Secure; HttpOnly` Cookie（在必要时提供短效一次性 Code 交换），彻底移除 URL Query `_niux_s` 与 `window.name` 传递。

---

### [P0-4] 越权操作、资产归属覆盖与未鉴权敏感数据暴露

* **精确位置**：
  * `src/pages/api/geo/push.ts:14-149`
  * `src/pages/api/geo/assets.ts:44-169`
  * `src/pages/api/geo/overview.ts:170-200`
  * `src/pages/api/system/config.ts:4-8`
  * `src/pages/admin/{registrations,dns-monitor,inventory,inquiries,content,users,settings}.astro`
* **问题描述**：
  1. **`POST /api/geo/push` 缺少域名归属校验**：任意登录用户只需通过格式校验，即可对**任意他人域名或第三方网站**发起 IndexNow / 百度主动推送并在 `geo_push_logs` 记账。
  2. **`POST /api/geo/assets` 归属权问题**：
     * `action: 'publish'`（`assets.ts:91-155`）：若管理员协助发布或更新某用户持有的二级域名边缘资产，`saveHostedGeoAsset` 会传入当前管理员的 `ownerId: user.id`，直接覆写数据库 `geo_hosted_assets.owner_id`，导致原域名持有人丢失该资产的更新配额判定与所有权。
     * `action: 'generate'`（`assets.ts:44-76`）：未校验证明用户持有该域名即可耗点生成资产并读取已有 `existingHosted?.indexNowKey` 作为默认值。
  3. **`GET /api/geo/overview` 匿名用户泄露测试账号全量数据**：当 `user === null` 时（`overview.ts:173-199`），仍查询并下发 `ownerId = 'u_mock_123'` 的历史体检记录、边缘托管资产（含 `indexNowKey`）与推送日志。
  4. **`GET /api/system/config` 未鉴权暴露内部配置**：任意未登录访客请求即可获取完整配置对象，包含 `d1.databaseId`、`d1.apiBaseUrl`、`logto.appId`，以及安全风控黑名单 `security.blockedTargets` 和 `security.reservedPrefixes`。
  5. **7 个 `/admin/*.astro` 页面缺少组件级 `isAdmin` 权限短路**：仅有 `admin/index.astro` 和 `admin/geo.astro` 在 Frontmatter 中校验 `isAdmin` 并设置 `401/403` 及跳过查询；其余 7 个子页面无条件全量查询 `users`、`registrations`、`inquiries`、`orders`、`auditLogs` 并返回 HTTP 200（仅依赖布局隐藏 `<slot />` 与中间件重定向；在 Preview 模式或中间件异常时造成越权查询及信息边界隐患）。
* **修复建议**：
  * `POST /api/geo/push` 与 `assets` 的敏感写动作需验证域名属于当前用户名下的站内域名或已登记的 `geo_projects`（高危推送可要求 DNS TXT 或托管验证）；管理员代发布 `publish` 时保留 `owned.ownerId` 作为 `ownerId`。
  * `GET /api/geo/overview` 在未登录且非显式示例模式时返回空工作台或仅返回脱敏静态样例，不查询 `'u_mock_123'` 真实存储行（尤其在 D1 模式下）。
  * `GET /api/system/config` 对非管理员仅返回前端渲染所需的公开字段（`branding`、`content`、`plans`、`geoConfig` 定价、以及安全脱敏的公开参数），剥离 `d1`、`logto.appId`（非必要）、`security.blockedTargets` 等风控黑名单。
  * 为所有 `/admin/*.astro` 抽取统一的 `requireAdminPage(Astro)` 守卫，非管理员直接短路返回 `403/401` 且零数据库查询。

---

## 5. P1 高优先级缺陷详述（核心功能失效与竞态漏洞）

### [P1-1] 套餐升级后未刷新 Session Cookie 与 Preview Token，权益无法即时生效

* **精确位置**：
  * `src/lib/server/security.ts:340-445`（`resolveAuthenticatedUser`）
  * `src/pages/api/geo/credits.ts:38-67`（`upgrade_tier`）
  * `src/pages/api/users.ts:45-61`（`PUT /api/users`）
* **问题描述**：
  系统把用户对象的 `plan` 字段编码进 HMAC 签名的 `niux_session` Cookie 与 `previewToken` 中，`resolveAuthenticatedUser` 解析 Token 后直接信任该缓存值，**不会在每个请求时回查 D1 `users.plan`**。  
  而当用户在 `/pricing` 或 `/dashboard/credits` 调用 `POST /api/geo/credits`（`action: 'upgrade_tier'`）升级到 `pro` 或 `enterprise` 时，后端虽更新了数据库 `users.plan`，但**未签发新的 `Set-Cookie` 或返回新 `previewToken`**。结果用户回到 `/register/[domain]`、`/settings/[id]`、`/dashboard/domains` 时，`Astro.locals.user.plan` 依然是旧的 `'free'`，导致所有后续注册和 A/CNAME DNS 操作继续被拦截。同理，管理员在 `/admin/users` 修改他人套餐或 Preview 下使用 `selfUpgradePro` 时也存在相同失步问题。
* **修复建议**：
  * **根本方案**：`resolveAuthenticatedUser` 在 `env.DB` 可用时，依据验签后的 `user.id` 从 D1 查询最新 `role`、`plan`、`geo_plan`（单主键点查耗时极低），彻底避免会话内权限陈旧；
  * **双保险方案**：在 `upgrade_tier` 接口响应中同时刷新 `Set-Cookie: niux_session=...` 并附带最新 `previewToken` 供前端更新存储。

---

### [P1-2] 积分扣减、月度领取与多表注册存在并发 Read-Modify-Write 竞态漏洞

* **精确位置**：`src/lib/server/store.ts`
  * `consumeGeoCredits`（`1912-1988`）
  * `claimFreeMonthlyGeoCredits`（`1990-2040`）
  * `registerDomain`（`645-755`）、`mutateRegistration`（`835-945`）、`releaseRegistration`（`955-995`）、`upgradeGeoTier`（`2042-2100`）、`purchaseGeoCreditPack`（`2102-2155`）
* **问题描述**：
  1. **积分双花 / 负余额**：`consumeGeoCredits` 先读出 `geo_credits` 与 `geo_permanent_credits`，在 JS 内存计算扣减结果后执行无条件 `UPDATE users SET geo_credits = ?, geo_permanent_credits = ? WHERE id = ?`。并发发起多个探测/生成/发布请求时，后写入请求会覆盖先写入请求，导致只扣一次款却执行多次操作。
  2. **同月免费积分重复领取**：`claimFreeMonthlyGeoCredits` 先读取 `geo_last_free_claim` 对比当前月份后再 `UPDATE`，高并发点击可在一个月内多次领取免费积分。
  3. **多表变更缺少原子事务**：`registerDomain` 等依次执行 `domains`、`registrations`、`domain_records`、`domain_orders` 4 条独立 `.run()`，未使用 D1 `env.DB.batch([...])`。一旦中间环节失败（如唯一索引冲突），前面表写入不会回滚，留下半成品脏数据。
* **修复建议**：
  * 在 D1 中对月度领取使用条件原子更新：
    ```sql
    UPDATE users
    SET geo_credits = MIN(?, geo_credits + ?), geo_last_free_claim = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND COALESCE(geo_last_free_claim, '') != ? AND geo_credits < ?
    ```
    校验 `res.meta.changes === 1` 方可确认成功；
  * 对积分扣减通过 SQL 原子表达式（先扣 `geo_credits` 不足部分再扣 `geo_permanent_credits`）并加上条件 `WHERE id = ? AND (geo_credits + geo_permanent_credits) >= ?`；
  * 将多表注册、过户、调账写操作合并入 `env.DB.batch([...])` 提交。

---

### [P1-3] `apiFetch` 丢弃 HTTP 状态码，导致额度不足 402 引导弹窗成死代码

* **精确位置**：
  * `src/scripts/ui.ts:206-210`
  * `src/components/views/GeoStudioView.astro:3017, 3304`
* **问题描述**：
  `src/scripts/ui.ts:207-209` 在 `!res.ok` 时仅抛出普通错误对象：`throw new Error(data?.error || \`Request failed (\${res.status})\`);`，丢弃了 HTTP 状态码 `res.status` 和业务错误码 `data?.code`。而 `GeoStudioView.astro:3017` 和 `3304` 在 `catch (err: any)` 中依赖 `if (err?.status === 402)` 自动弹出积分充值弹窗 `#geo-credits-dialog`。由于 `err.status` 始终为 `undefined`，用户在点数耗尽时只会看到错误 Toast，充值弹窗永远不会自动打开。
* **修复建议**：
  ```ts
  // src/scripts/ui.ts
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
      data?: unknown;
    };
    err.status = res.status;
    err.code = data?.code;
    err.data = data;
    throw err;
  }
  ```

---

### [P1-4] `GeoStudioView.astro` 弹窗取消按钮参数名写错导致无法关闭

* **精确位置**：
  * `src/components/views/GeoStudioView.astro:1423`
  * `src/components/ui/FormActionBar.astro:11, 35-43`
* **问题描述**：
  `FormActionBar` 的 `cancelAction` Prop 仅定义 `'close-dialog' | 'reset' | 'cancel'` 三种合法值，只有 `'close-dialog'` 会输出 `data-close-dialog` 属性供全局 `Modal` 关闭事件监听器捕获。  
  但 `GeoStudioView.astro:1423` 在「添加外部站点项目」弹窗中传入了 `cancelAction="close"`，导致渲染为 `data-form-cancel` 而无任何事件绑定，点击「取消」按钮毫无反应。由于 `npm run lint` 未执行 `astro check`，该模板 Prop 错误逃过了编译检查。
* **修复建议**：
  * 将 `src/components/views/GeoStudioView.astro:1423` 改为 `cancelAction="close-dialog"`；
  * 安装 `@astrojs/check`，将 `package.json` 的 `lint` 脚本升级为 `astro check && tsc --noEmit`。

---

### [P1-5] 注册向导写死伪验证码 `captchaToken: 'preview_ok'`，启用真实 Captcha 后注册全面阻塞

* **精确位置**：
  * `src/pages/register/[domain].astro:172, 256`
  * `src/pages/api/domains/register.ts:31-42`
  * `src/lib/server/cloudflare.ts:16-54`（`verifyCaptchaToken`）
* **问题描述**：
  注册向导模板将人机验证做成了一个纯勾选框 `<input id="captcha-preview-check" type="checkbox" />`，客户端脚本直接硬编码提交 `captchaToken: 'preview_ok'`。当生产环境在管理员配置中启用验证码并填写 `TURNSTILE_SECRET_KEY` 或 `HCAPTCHA_SECRET_KEY` 后，所有普通用户的注册请求均会被 `verifyCaptchaToken` 拦截报错 `Human verification failed`。
* **修复建议**：
  在开启 `config.security.captcha.enabled` 且配置了有效 `siteKey` 时，动态渲染 Cloudflare Turnstile 或 hCaptcha 官方 Widget，并在 `submit` 时读取真实的响应 Token 提交至服务端。

---

### [P1-6] `executeSixStageProbe` 对失败的站内域名伪造 `HTTP 200` 探测结果

* **精确位置**：`src/lib/geo/probe.ts:183-197`
* **问题描述**：
  当检测用户持有的 NIUX 二级域名（`opts.isOwnedNiuxDomain === true`）时，如果源站 `safeProbeFetch` 实际返回失败（如 `502`、`404`、DNS 未配置或网络超时，`!htmlRes.ok`），代码会强行构造一个 `effectiveStatus = 200` 且包含完整 SEO 元信息（`<title>`、`<meta description>`、`<link canonical>`、`<h1>`、`<h2>`、`og:*` 等）的假 HTML 字符串去执行评分和阶段检测。这使得即使真实网站已宕机或 DNS 配置错误，体检页面依然展示 `HTTP 200` 和高分快照，严重误导用户。
* **修复建议**：
  删除静默伪造 `HTTP 200` 的兜底分支；如果源站真实不可达，就应如实返回连通性失败状态（并提示用户先完成 DNS 绑定与部署）；若仅用于本地离线调试模拟，必须通过独立的 `sandboxMock` 显式标志并在 UI 明确标注「离线模拟数据，非线上实测」。

---

## 6. P2 中优先级缺陷详述

### [P2-1] `wrangler.toml` 与环境变量模板存在部署缺失

* **精确位置**：`wrangler.toml:6-23`、`astro.config.mjs:8-13`、`.env.example`
* **问题描述**：
  1. `@astrojs/cloudflare` 在 `astro build` 时默认绑定名为 `SESSION` 的 KV 命名空间用于 Astro Session，但 `wrangler.toml` 未定义 `SESSION` KV 绑定。
  2. `wrangler.toml` 中 `DB` 的 `database_id` 仍为占位符，`REDIRECTS_KV` 处于注释状态（未绑定时 Edge 302 跳转功能在生产无效）。
  3. `.env.example` 未列出服务端实际使用的 `SESSION_SECRET`（关键密钥）及相关配置说明。
* **修复建议**：在 `wrangler.toml` 中按需补充 `SESSION`（或配置适配器）、`REDIRECTS_KV` 绑定指引，并在 `.env.example` 与部署文档明确列出 `SESSION_SECRET` 生成及配置步骤。

---

### [P2-2] SSRF 防护与 `robots.txt` 解析存在边界漏洞

* **精确位置**：
  * `src/lib/geo/engine.ts:35-77`（`isBlockedHost`）、`85-145`（`validateAndNormalizeTargetUrl`）
  * `src/lib/geo/engine.ts:207-231`（`matchRobotsPath`、`evaluateCrawlerAccess`）
* **问题描述**：
  1. **出站端口未限制且存在 DNS 重绑定盲区**：`validateAndNormalizeTargetUrl` 未校验 `parsed.port`（可允许探测非 Web 端口如 `:22`、`:6379`、`:3306`），且 `isBlockedHost` 仅做字符串匹配，无法防范 `*.nip.io`、`*.sslip.io`、`localtest.me` 或普通域名将 A/AAAA 记录指向 `127.0.0.1` / `169.254.169.254` 的 DNS 重绑定攻击。
  2. **`robots.txt` Agent 匹配偏宽**：`evaluateCrawlerAccess`（`engine.ts:223`）使用 `botLower.includes(a)`，例如 `User-agent: google` 会误匹配所有名字含 `google` 的爬虫，不符合 RFC 9309 最长精确前缀/产品令牌匹配原则；同时 `matchRobotsPath` 使用动态 `new RegExp(anchored)`，面对恶意构造的多 `*` 通配规则存在性能开销风险。
* **修复建议**：默认仅放行空端口或 `80`/`443`；阻断常见本地映射通配域（如 `nip.io`、`sslip.io`、`xip.io`、`localtest.me`）并在必要时通过 DoH 预解析目标 IP 是否落入私网/回环段；`evaluateCrawlerAccess` 改为按规范匹配完整产品 Token 并限制通配符正则数量。

---

### [P2-3] 社区点赞未去重（可无限刷赞）与访客限流内存隔离

* **精确位置**：
  * `src/pages/api/community.ts:36-46`、`src/lib/server/store.ts:1674-1686`（`likePost`）、`db/schema.sql:148-154`（`community_likes`）
  * `src/pages/api/geo/guest-check.ts:10-37, 89-93`
* **问题描述**：
  1. `db/schema.sql` 已建好 `community_likes(post_id, user_id)` 联合主键去重表，但 `likePost` 从未插入或检查该表，而是每次请求直接执行 `likes = likes + 1`，任何登录用户可无限并发刷赞。
  2. `guest-check.ts` 限流使用单 Worker Isolate 的内存 `Map`（`guestRateBuckets`），在多节点边缘调度下极易绕过；且缺失 `cf-connecting-ip` 时直接回退信任易伪造的 `x-forwarded-for` 首个 IP。
* **修复建议**：将 `likePost` 改为以 `(post_id, user_id)` 插入 `community_likes` 并重算/条件更新 `likes`（支持点赞/取消赞幂等）；访客限流迁移至 Cloudflare Rate Limiting Binding 或 D1/KV 计数，并优先仅采信 `CF-Connecting-IP` 与 `clientAddress`。

---

### [P2-4] DNS 记录缺乏 `host` 标签校验、CNAME 互斥与 Cloudflare 同步孤儿记录隐患

* **精确位置**：
  * `src/lib/server/store.ts:1079-1115`（`saveDomainRecord`）
  * `src/lib/server/cloudflare.ts:147-169`（`syncRecordToEdge`）
* **问题描述**：
  1. `saveDomainRecord` 对 `host` 仅做 `trim().toLowerCase()`，未检验其标签合法性（如非法符号、`..`、越界长度或 `host` 为 `*.` 嵌套规则是否允许），也未校检 RFC 1034 互斥约束（同一 `host` 不能同时存在 `CNAME` 与 `A`/`TXT`/`MX` 等其他记录，或重复的 `(domainId, host, type, value)`）。
  2. `syncRecordToEdge` 在已有 `record.cfRecordId` 执行 `PUT` 更新失败时（例如遇到字段冲突/限流/验证报错），代码没有中止报错而是直接 fallthrough 继续执行 `POST` 创建新记录，容易在 Cloudflare Zone 上产生重复或孤儿解析记录。
* **修复建议**：对 `host` 增加正则校验（仅允许 `@`、`*` 或符合 RFC 1123 的子标签序列）与 CNAME 互斥判断；`syncRecordToEdge` 仅在 `PUT` 明确返回记录不存在（404 / 81044）时才降级执行 `POST` 重建，其它错误直接返回 `failed`。

---

### [P2-5] 用户端与后台业务边界细节 Bug

* **涉及位置**：
  * `src/pages/dashboard/domains.astro:69`：`{user?.plan !== 'pro' && (<a href="/pricing">升级 Pro 提升配额 →</a>)}` —— 对已经是 `'enterprise'` 最高档的用户错误展示「升级 Pro」。应改为 `user?.plan === 'free'`。
  * `src/lib/server/store.ts:1728-1735`（`getStats`）：使用 `regs.length - 1` 与 `users.length - 3` 等硬编码初始种子偏移量推算统计数据，D1 真实环境下删除或初始化数据时会导致统计数值偏差或始终贴底。
  * `src/lib/seo.ts:128`（`buildDomainProductJsonLd`）：硬编码 `priceCurrency: domain.currency || 'USD'`，未像 `buildHomeJsonLd` 一样按语言解析币种或显式传递，在后续多币种市场定价扩展时易造成页面文案与 JSON-LD 币种不一致。

---

## 7. P3 低优先级与技术债清单

1. **双包管理器锁文件冲突与遗留依赖冗余（`package.json`、`package-lock.json`、`bun.lock`）**
   * 仓库同时提交 `bun.lock` 与已失配的 `package-lock.json`（导致 `npm ci` 报错）。
   * `package.json` 仍保留了 Astro 迁移前的 React 依赖（`react`、`react-dom`、`@logto/react`、`recharts`、`@vitejs/plugin-react`、`@types/react*`），目前 `src/` 下没有任何 `.tsx`/React 组件或 `recharts` 引用，移除后可大幅精简依赖体积并修复过时依赖链。
2. **残留死代码文件（`functions/api/system/bootstrap.ts`）**
   * 该 Cloudflare Pages Function 引用了已删除的 `../../types.d.ts` 与 `../../utils/security`（因 `tsconfig.json` 未包含 `functions/` 而在 `tsc` 检查时隐身）。保留在 `functions/` 目录在 Cloudflare Pages 部署时易造成路由冲突或困惑。
3. **文档与过时文案漂移**
   * `SPECIFICATION.md`、`DEPLOYMENT.md`、`README.md` 仍大量描述旧版 React + Vite SPA 架构及早期变量；
   * `src/pages/api/geo/push.ts:76` 与 `src/pages/api/geo/assets.ts:110` 报错文案仍残留旧档位名 `'GEO Growth'`（现套餐体系已改为 `Free` / `Pro` / `Enterprise`）。

---

## 8. 重点路由权限与风险矩阵汇总

| 路由 / 页面 | 预期权限 | 实际现状与风险评估 |
| --- | --- | --- |
| `POST /api/auth/session` | 登录鉴权 | **高危（条件性）**：若部署漏绑 `DB`，`!env.DB` 会强制激活 Preview 免密管理员登录 |
| `POST /api/orders` | 仅可信服务端或管理员 | **高危**：任意已登录用户可直接伪造 `status: 'paid'`、任意金额/类型的订单 |
| `PUT /api/users` | 管理员 / 本人安全修改 | **高危**：`selfUpgradePro` 允许用户零成本直升 Pro；修改他人生效但对方 Cookie 未刷新 |
| `POST /api/domains/register` | 已登录用户 | **高危**：未预置域名读取客户端 `paymentAmount`/`isPaid`；注册页硬编码伪 Captcha Token |
| `POST /api/geo/credits` | 已登录用户 | **高危**：直接标记 `paid`；D1 升级 `'enterprise'` 触发 `CHECK` 报错；未刷新会话 Cookie/Token |
| `POST /api/geo/push` | 域名持有人 / 管理员 | **高危**：无域名归属校验，任意登录用户可推送第三方域名 |
| `POST /api/geo/assets` | 域名持有人 / 管理员 | **高危**：管理员 `publish` 会覆写原 `owner_id`；`generate` 无归属验证 |
| `GET /api/geo/overview` | 公开展示 / 个人数据 | **中危**：未登录直接查询并下发 `'u_mock_123'` 审计与 `indexNowKey` |
| `GET /api/system/config` | 公开基础配置 | **中危**：暴露 `d1.databaseId`、`logto.appId` 与风控黑名单详情 |
| `PUT /api/community` | 已登录用户 | **中危**：未写 `community_likes` 去重表，可无限刷赞 |
| `POST /api/geo/guest-check` | 匿名访客 | **中危**：单 Isolate 内存限流，缺端口与 DNS 重绑定防护 |
| `/admin/*.astro`（7 个子页） | 管理员 | **高危（防御纵深不足）**：缺少组件内 `isAdmin` 短路与 `401/403` 状态码，直接执行全表查库 |

---

## 9. 交互、信息架构（IA）、设计系统与 UI 专项评测

本节从 **视觉设计与渲染实现、信息架构（IA）、核心交互流、组件工程一致性与可访问性（A11y）** 五个维度，对项目全部页面布局（`BaseLayout` / `UserLayout` / `AdminLayout`）、核心视图组件（`views/*`、`astro/*`、`ui/*`）及交互控制器（`src/scripts/ui.ts`、`uiControllers.ts`）进行逐项走查评测。

### 9.1 值得肯定的产品与设计实践

1. **高契合度的基础设施精密美学（Direction A）**：
   全站以浅灰/纯白高净度背景搭配 Cobalt Blue（`#2563EB`）主色及曜石黑（`#09090B`）暗色基调，结合 `.bg-hairline-grid` `1px` 细线网格、`font-mono tabular-nums` 等宽数字对齐与零依赖原生 SVG 数据图表，与 Cloudflare / DNS 基础设施类开发者产品的专业心智高度一致。
2. **完备的前端状态守卫与反馈分层**：
   * `docs/UI_ENGINEERING_STANDARDS.md` 明确划分了四级反馈层级（Page / Inline Alert、Field Error、Toast 队列最多 4 条且悬停暂停、Confirm Dialog 危险操作确认），并在 `Modal.astro`、`Alert.astro`、`FormActionBar.astro`、`ConfirmModal.astro` 与 `src/scripts/uiControllers.ts` 中落地；
   * `FormDirtyTracker` 实现了跨页签关闭（`beforeunload`）、外链导航拦截、`Escape` 二次确认以及编辑回填横幅与一键还原；
   * 支持 `requestStorageAccess()` 降级与 `_niux_s` Preview 沙盒无 Cookie 兼容链路。
3. **转化设计合理的访客漏斗**：
   `/geo-studio`（`GeoMarketingView.astro`）以零门槛、零积分免费探测吸引访客，在报告下方附带模糊锁定的「5 维雷达图 / AI 资产工坊」演示卡片（登录后直通 `/dashboard/geo`），兼顾体验诚意与注册转化。

---

### 9.2 视觉设计与渲染层核心缺陷

#### [UX/UI-1 严重视觉渲染缺陷] `HeroTelemetryPanel.astro` SVG 属性漏包 `rgb(...)`，导致首屏核心曲线图与全球拓扑图着色失效

* **精确位置**：
  * `src/components/astro/HeroTelemetryPanel.astro:195-265`（60 分钟流量曲线区域：`stop-color`、`stroke`、`fill` 共 9 处）
  * `src/components/astro/HeroTelemetryPanel.astro:325-361`（世界点阵、区域连线与节点标签共 6 处）
  * 对比参照：`src/index.css:11-94`、`src/pages/dashboard.astro:248-272`、`src/pages/admin/geo.astro:194-214`
* **问题描述**：
  `src/index.css` 中所有语义色板变量均定义为**纯空格分隔的 RGB 数值三元组**，例如 `--color-primary: 37 99 235;`（供 Tailwind `<alpha-value>` 插值使用，本身不是合法 CSS `<color>` 值）。`dashboard.astro` 与 `admin/geo.astro` 均正确包裹了 `rgb(var(--color-primary))`；然而，作为全站首屏最重要视觉锚点的 `HeroTelemetryPanel.astro`，其 15 处 SVG 属性直接传入了裸变量：
  ```astro
  <stop offset="0%" stop-color="var(--color-primary)" stop-opacity="0.22"></stop>
  <line ... stroke="var(--color-border)" />
  <path id="telemetry-line-path" ... stroke="var(--color-primary)" />
  <g fill="var(--color-text-muted)" opacity="0.28">
  ```
  当浏览器解析为 `stroke="37 99 235"` 或 `fill="100 116 139"` 时，因语法无效：
  * `stroke` / `stop-color` 会被直接忽略，导致 **流量曲线描边不可见、区域渐变失效、十字准星与网格线消失**；
  * `fill` 会回退为浏览器默认纯黑 `#000000`，导致暗色主题下节点点阵与文字几乎隐形、浅色主题下完全丢失主色高亮。
* **修复建议**：
  将 `HeroTelemetryPanel.astro` 第 195–361 行全部 15 处 SVG 颜色属性统一改为 `rgb(var(--color-*))`（或采用 `class="text-primary"` + `currentColor`）。

---

#### [UX/UI-2] `.glass-panel` 混合 `rgba()` 语法与 Safari 14 基线不兼容

* **精确位置**：`src/index.css:133-138`、`astro.config.mjs:31`（构建目标 `safari14`）
* **问题描述**：
  `.glass-panel` 写为 `background: rgba(var(--color-surface), 0.82);` 与 `border: 1px solid rgba(var(--color-border), 0.7);`。因为 `--color-surface` 值为空格分隔 `255 255 255`，展开后成为 `rgba(255 255 255, 0.82)`——将 CSS Color 4 空格参数与传统逗号 Alpha 混写，不符合标准语法且在项目声明支持的 Safari 14 引擎上会被整条丢弃，导致玻璃拟态容器变为完全透明。
* **修复建议**：统一替换为标准 CSS Color 4 写法：`rgb(var(--color-surface) / 0.82)` 与 `rgb(var(--color-border) / 0.7)`。

---

#### [UX/UI-3] 6 套主题体系可用性割裂，且 `forest` / `warning` 语义色存在 WCAG 对比度不达标与状态撞色

* **精确位置**：
  * `src/scripts/ui.ts:1023-1035`（`toggleTheme`）
  * `tailwind.config.js:16`（`darkMode: ['class', '[data-theme="dark"]']`）
  * `src/index.css:71-85`（`forest` 主题）、`11-16`（`light` 主题）
* **问题描述**：
  1. **主题能力半开放**：后台配置支持 `light`、`dark`、`midnight`、`forest`、`ocean`、`system` 六种主题模式，但顶栏切换逻辑 `toggleTheme()` 仅在 `light` 与 `dark` 间二元翻转，普通用户无法选择或体验其他 3 套主题（甚至若管理员设置了 `midnight`，用户点一下切换就只能切回 `light` 而无法复原）。
  2. **Tailwind `dark:` 变体失配**：`tailwind.config.js:16` 仅匹配 `[data-theme="dark"]`，使 `midnight` 与 `forest` 这两个同样是深色底的主题无法触发任何 `dark:*` 类。
  3. **对比度与语义撞色**：
     * `forest` 主题（`src/index.css:72-73`）将 `--color-primary` 与 `--color-success` 设为完全相同的 `16 185 129`（`#10B981`），普通主操作按钮与成功状态在视觉上毫无区分；且 `#10B981` 作为主按钮背景搭配白色文字时对比度仅约 **`2.54:1`**，远低于 WCAG AA（`4.5:1`）。
     * `light` 主题多处（如 `SuffixLandingView.astro`、`MarketplaceView.astro`）直接用 `text-warning`（`#F59E0B`）渲染小号状态文字，白底对比度仅 **`2.15:1`**，可辨识度明显偏低。
* **修复建议**：
  * 为 `darkMode` 覆盖所有深色主题或完全禁用裸 `dark:` 统一走语义 Token；
  * 为 `forest` 主色选用更高对比度的浅翠/薄荷亮色或深文字组合，并将 `success` 与 `primary` 解耦；
  * 浅底环境下的警告/成功标签文字建议加深至琥珀深色（如 `#B45309`）与翠绿深色（如 `#047857`），底色保持低透明芯片（`bg-warning/15`）。

---

#### [UX/UI-4] 全站图标强依赖 Google Fonts CDN，离线/高延迟网络下退化为英文原始标识文本

* **精确位置**：`src/layouts/BaseLayout.astro`、`src/layouts/UserLayout.astro`、`src/layouts/AdminLayout.astro`（外链 `fonts.googleapis.com` 加载 `Material Symbols Outlined`）
* **问题描述**：
  全站导航、按钮前缀图标、折叠箭头、弹窗状态图标全部依赖 `<span class="material-symbols-outlined">admin_panel_settings</span>` 这类字体连字（Ligature）。一旦访客处于离线沙盒、内网环境或 Google Fonts 链路受阻，图标会直接裸露显示成 `admin_panel_settings`、`dark_mode`、`expand_more` 等长英文串，严重挤压紧凑型按钮排版与圆角卡片视觉秩序。
* **修复建议**：将高频使用的核心功能图标抽取为轻量内联 SVG Sprite / 组件（如 `Icon.astro`），字体库仅作为可选增强或本地静态资产自托管于 `public/fonts/`。

---

#### [UX/UI-5] 标准化 UI 原语遵循存在局部漂移

* **精确位置**：
  * `docs/UI_ENGINEERING_STANDARDS.md`（规定页面统一采用 `<Button>`、`<EmptyState>`、`<FormActionBar>`）
  * `src/components/views/MarketplaceView.astro:121`、`src/components/views/HomeView.astro`、`src/components/views/SuffixLandingView.astro`、`src/components/views/GeoStudioView.astro`
* **问题描述**：
  `MarketplaceView.astro:121` 筛选空状态使用手写 `<div>` 而非 `<EmptyState>`；`HomeView.astro`、`SuffixLandingView.astro`、`GeoStudioView.astro` 的多数核心提交和引导按钮仍手写 `<button class="... bg-primary ...">` 而非 `<Button>` 组件，导致不同页面间的聚焦环（`focus-visible:ring-2`）、按压缩放（`active:scale-[0.98]`）及加载旋转器占位行为存在细微分裂。
* **修复建议**：逐步将全站手写按钮与空状态收敛到 `<Button>` 与 `<EmptyState>` 原语，保证焦点环、尺寸阶梯和禁用态绝对一致。

---

### 9.3 信息架构（Information Architecture, IA）评测

#### [IA-1 高优先级] 中英双语信息架构在转化漏斗处发生严重断层

* **精确位置**：
  * `src/layouts/UserLayout.astro:57` 与 `src/layouts/AdminLayout.astro:77`（写死 `<html lang="zh-CN">`）
  * `src/pages/en/` 目录（仅有 8 个公开营销路由，缺失 `dashboard/*`、`register/*`、`settings/*`）
  * `src/components/views/GeoMarketingView.astro:25-26, 163, 174, 265, 319, 380, 429, 691`（硬编码跳转 `/dashboard/geo`）
  * `src/components/views/PricingView.astro:259, 339, 481, 516`（硬编码跳转 `/dashboard/geo`、`/dashboard/credits`）
  * `src/components/views/DomainDetailsView.astro:211, 227`、`src/components/views/CommunityView.astro:229`、`src/scripts/ui.ts:480, 737`
* **问题描述**：
  1. 公开页面（首页、市场、后缀页、定价、帮助中心、GEO 入口、社区）均支持流畅的 `/en/*` 双语切换，但所有登录后的业务页面（`/dashboard/*`、`/register/[domain]`、`/settings/[id]`）**完全没有英文版本**。英文访客在 `/en/pricing` 购买方案或 `/en/geo-studio` 点击深入诊断时，会被硬性抛进全中文工作台，品牌国际化和转化连续性在最后一公里断裂。
  2. 甚至在已有 `/en/*` 公开页中，客户端脚本仍残留大量硬编码中文：`DomainDetailsView.astro:211, 227` 在英文 `/en/domain/[name]` 页点击提交报价时提示 `'提交中...'` 和 `'报价已提交...'`；`CommunityView.astro:229` 发布后在英文页弹出 `'发布成功！'`；`ui.ts:737` Toast 关闭按钮固定写 `aria-label="关闭通知"`。
* **修复建议**：将核心用户路由（至少注册向导、DNS 设置与用户控制台）接入 `lang` 上下文（通过 Cookie/URL 参数或 `/en/dashboard/*` 路由复用共享视图）；清理所有客户端脚本中的硬编码中文 Toast/Loading 字符串，统一通过 `data-i18n-*` 或轻量字典传入。

---

#### [IA-2] `/guides/*` 与 `/help/*` 同源双路由冗余及控制台快捷入口未直达场景

* **精确位置**：
  * `src/pages/guides/` 与 `src/pages/help/`（以及 `/en/guides/*` 与 `/en/help/*`）
  * `src/components/views/HomeView.astro:319`、`src/components/views/SuffixLandingView.astro:600`
* **问题描述**：
  1. `/guides/*` 与 `/help/*` 读取同一份 `GUIDES_DATA`，全站 CTA 全部链接向 `/help/*`，而 `/guides/*` 作为历史保留路径同时暴露且未做 301 重定向至 `/help/*`，既分散站内权重也容易在搜索结果中产生重复内容。
  2. `HomeView.astro:319` 与 `SuffixLandingView.astro:600` 的「提交作品 →」按钮仅指向 `/dashboard` 总览页，用户点击后仍需二次定位「域名列表 → 提交作品橱窗」，任务路径长且缺乏上下文引导。
* **修复建议**：将 `/guides/*` 统一 301 重定向至 `/help/*`；首页与后缀页的「提交作品」链接直达 `/dashboard/domains?action=showcase` 并自动预打开对应提交弹窗。

---

#### [IA-3] 精品域名交易与免费二级域名注册共用向导，导致交易心智错位

* **精确位置**：`src/components/views/DomainDetailsView.astro` → `/register/[domain]`
* **问题描述**：
  在 `/marketplace` 或 `/domain/[name]` 浏览「精品域名（如高价值前缀待售）」时，用户心理模型属于**资产买断与竞价过户**；但点击立即购买或注册后却进入 `/register/[domain]` 的「1-2-3 免费子域申请流程」，被强制要求先填写初始 DNS 预设或勾选平台规则，且在未登录/低档位下还会显示无关的普通子域配额提示。
* **修复建议**：将精品域名购买与普通子域注册的交互容器做轻重分离（或按 `listingType` 在向导内隐藏无关的初始解析预设步骤，突出成交总价与交割周期）。

---

### 9.4 交互体验与可访问性（Interaction & A11y）评测

#### [IX-1 关键交互断点] 弹窗关闭失效、402 充值弹窗失灵与升级后权限提示冲突

* **精确位置**：`src/components/views/GeoStudioView.astro:1423, 3017, 3304`、`src/scripts/ui.ts:206-210`、`src/pages/settings/[id].astro`
* **问题描述**：
  前文 P1 工程缺陷直接表现在终端用户的交互卡点上：
  1. 在 GEO 工作台打开「添加外部网站项目」弹窗并输入字符后，点击底部「取消」按钮无任何响应（因 `cancelAction="close"` 拼写错误）；
  2. 积分耗尽触发探测或 AI 改写时，前端只提示一句冷冰冰的报错 Toast，无法自动拉起充值套餐弹窗；
  3. 在 `/pricing` 成功购买 Pro 后进入 `/settings/[id]` 配置 DNS，因 Session Cookie 仍保留旧的 `free` 档位，页面依然锁定 A/CNAME/MX 选项卡并提示「请先升级 Pro」，导致强烈的「已付费却被拒」挫败感。

---

#### [IX-2 A11y 无障碍缺陷] 模态窗缺失键盘 Focus Trap，顶栏折叠菜单缺 ARIA 展开态

* **精确位置**：
  * `src/components/ui/Modal.astro` 与 `src/scripts/ui.ts:588-655`
  * `src/components/astro/Header.astro:82, 174`
* **问题描述**：
  1. `openModal` 实现了打开自动聚焦与关闭焦点恢复（`restoreFocusId`），但**未拦截弹窗内的 `Tab` / `Shift+Tab` 键盘焦点循环（Focus Trap）**。依赖键盘或屏幕阅读器的用户在弹窗最后一个按钮继续按 `Tab`，焦点会穿出遮罩落到背景页面元素上。
  2. `Header.astro:82` 的用户下拉菜单按钮 `#niux-user-menu-btn` 和 `174` 行的移动端汉堡按钮 `#niux-mobile-nav-btn` **均未设置 `aria-expanded`、`aria-controls` 状态同步**，点击展开后也没有角色菜单（`role="menu"`）的方向键控制与统一 `Escape` 焦点退回机制。
* **修复建议**：在 `ModalStateMachine` 的键盘监听中补充可聚焦元素（`[href], button:not([disabled]), input...`）首尾循环截获；为 `Header` 下拉与移动端抽屉按钮补全动态 `aria-expanded` 和 `Escape` 关闭回归按钮焦点。

---

#### [IX-3 认知负荷过高] `GeoStudioView.astro`（3,684 行）单页重型工作台缺少渐进披露与锚点导航

* **精确位置**：`src/components/views/GeoStudioView.astro`（全文共 `3,684` 行）
* **问题描述**：
  工作台在单一长页面内垂直堆叠了「项目切换条 → 历史趋势曲线 → 数据快照表 → 综合仪表盘 → 5 维雷达图 → What-If 推演器 → 5 维火花线对比 → 6 阶段诊断探针 → 10 大引擎矩阵 → 多选修复清单 → 批量流水线 → 粘性执行底栏 → AI 资产工坊 → 推送控制台」等 **14 个以上重型卡片区块**。
  用户执行「选中诊断项 → 批量修复 → 打开资产工坊发布 → 前往推送」时，需要在数千像素高度间反复滚动往返，容易迷失当前操作锚点；在手机端及中低配设备上，单页海量 DOM 节点与内联事件脚本也增加维护和交互延迟风险。
* **修复建议**：引入左侧/吸顶分段导航（如 3 个子 Tab：**① 诊断与评分概览**、**② 批量修复与推演**、**③ 资产工坊与推送日志**），并将多选修复清单和雷达图拆分至独立子组件，降低首屏滚动深度与代码维护复杂度。

---

#### [IX-4 交互持久化缺失与信息透明度不足]

* **精确位置**：
  * `src/components/views/MarketplaceView.astro:125-158`、`CommunityView.astro:246-278`、`GuidesIndexView.astro:186-226`
  * `src/components/astro/HeroTelemetryPanel.astro`（基于 `src/lib/telemetry.ts` 算法模拟）
  * `db/schema.sql:156-163`（`community_comments`）
* **问题描述**：
  1. **筛选态不可分享**：市场域名搜索、社区分类 Tab、帮助中心搜索全部仅修改内存变量与 DOM `hidden` 类，不与 `history.replaceState` 同步 URL Query（如 `?cat=geo&q=vercel`），刷新页面或回退即丢失筛选结果。
  2. **社区交互半闭环**：社区帖子点赞仅能加 1 不能取消（且后端未防刷）；数据库已建好 `community_comments` 表，但前台卡片完全没有查看/发表评论的 UI。
  3. **演示数据属性未透明标注**：首页 `HeroTelemetryPanel` 使用「实时网络态势 / Live DNS Traffic」与绿色脉冲指示灯，配合毫秒级滚动数字展示 `src/lib/telemetry.ts` 生成的确定性伪遥测数据，却未注明「平台模拟监控基线 / Simulated Baseline」，容易让专业开发者误以为这是实时生产监控回传。
* **修复建议**：为筛选列表接入轻量 URL Query 同步；在社区界面补全评论抽屉与幂等赞状态切换；在首页遥测角标旁增补柔和的「演示基线 / Demo Telemetry」提示标签以建立工程诚实感。

---

### 9.5 UX / IA / 设计系统 / UI 维度综合评级

| 评测维度 | 评级 | 优势亮点 | 主要短板与风险点 |
| --- | :---: | --- | --- |
| **视觉美感与设计系统** | **B-** | 精密开发者风（Direction A）干净克制，6 套主题变量架构清晰 | **`HeroTelemetryPanel` 15 处 SVG 属性漏写 `rgb(...)` 致渲染破损**；`forest` 撞色与对比度不足；外链图标强依赖 Google CDN |
| **信息架构（IA）** | **C+** | 前台发现 → 免费试探 → 用户工作台 → 管理运维 4 域结构清晰 | **中英双语断层（英文流中途跳入全中文控制台）**；`/guides` 与 `/help` 双路由冗余；精品购买与免费注册流混用 |
| **交互流程与状态机** | **B** | `FormDirtyTracker` 离开拦截、编辑还原、Preview 无 Cookie 兼容链路成熟 | `cancelAction="close"` 致弹窗关不掉；402 弹窗成死代码；`GeoStudioView`（3,684 行）信息超载；筛选态不进 URL |
| **组件工程一致性** | **B+** | `UI_ENGINEERING_STANDARDS.md` 规范详尽，核心弹窗/Alert/Confirm 较规范 | 部分页面 CTA 按钮与空状态绕过 `<Button>` / `<EmptyState>` 原语，导致焦点环与按压感不完全统一 |
| **可访问性（A11y）** | **C+** | `aria-live` Toast、语义化 `<details>` 手风琴与关闭回归焦点均已考量 | **Modal 缺键盘 Focus Trap**；顶栏下拉/移动按钮缺 `aria-expanded`；`warning` / `forest` 文本对比度不足 AA 标准 |

---

## 10. 分阶段整改路线图与上线前验收标准

### 第一阶段：阻断项修复（上线前必须完成）
1. 修复 `db/schema.sql` 中 `users.plan` 与 `users.geo_plan` 的 `CHECK` 约束为 `('free', 'pro', 'enterprise')`，同步修正 `store.ts` 与 `security.ts` 中的 `'enterprise'` 映射。
2. 移除/改造 `POST /api/orders`、`PUT /api/users`（`selfUpgradePro`）与 `registerDomain` 中的客户端定价信任，补齐真实支付网关预下单 + Webhook 验签闭环（或未接支付前严禁开放付费档自助直通）。
3. 收紧 `isPreviewAuthAllowed`（绝不能仅因 `!env.DB` 开启免密登录），显式要求 `SESSION_SECRET` 配置，加强 `verifyMutationOrigin` 校验。
4. 为 `geo/push`、`geo/assets`、`geo/overview`、`system/config` 与全部 `/admin/*.astro` 页面补全归属权校验、信息裁剪和组件级权限短路。
5. **修复首屏视觉阻断**：将 `HeroTelemetryPanel.astro:195-361` 的 15 处 SVG 颜色变量包裹为 `rgb(var(--color-*))`，同步修正 `src/index.css:134, 137` `.glass-panel` 兼容语法。

### 第二阶段：功能与稳定性闭环
6. 修复 `resolveAuthenticatedUser` 在 D1 模式实时拉取 `role`/`plan`（并在变更套餐时刷新会话凭证），解决升级后权限不生效问题。
7. 将 `consumeGeoCredits`、`claimFreeMonthlyGeoCredits` 改为 SQL 条件原子更新，将多表写操作打包进 `env.DB.batch([...])`。
8. 在 `src/scripts/ui.ts` 中让 `apiFetch` 抛出的错误保留 `status` 与 `code`，修复 `GeoStudioView.astro:1423` 的 `cancelAction="close-dialog"`，并移除 `probe.ts` 中对失败站内域名的虚假 `HTTP 200` 合成响应。
9. 注册页对接真实 Turnstile / hCaptcha Widget，并按规范加强 `validateAndNormalizeTargetUrl` 端口与动态解析宿主拦截、DNS `host` 与 CNAME 互斥验证、`community_likes` 去重。

### 第三阶段：UX / IA / 设计系统与双语体验打磨
10. **补齐英文工作台与交互 i18n**：消除 `/en/*` 用户点进 `/dashboard/*` 跌入中文孤岛的问题，清理 `DomainDetailsView` / `CommunityView` / `ui.ts` 中的硬编码中文交互提示。
11. **可访问性与设计系统收敛**：为 `ModalStateMachine` 补充键盘 Focus Trap，为 `Header` 菜单补全 `aria-expanded`；修复 `forest` 主题撞色及 `warning` 文字对比度，扩展主题切换器支持全部 5 套配色及系统跟随，离线/内联化核心 Material 图标。
12. **工作台拆解与漏斗顺畅化**：将 `GeoStudioView.astro` 按功能拆分为子组件并引入分段标签页；统一收敛 `/guides/*` 至 `/help/*`；为市场/社区/帮助页补齐 URL Query 筛选同步。

### 第四阶段：工程化与配置整理
13. 在 `package.json` 中剔除无用 React/`recharts` 依赖，决定统一使用 `npm` 或 `bun` 后重新生成唯一有效锁文件，使 `npm ci`（或 `bun install --frozen-lockfile`）稳定通过。
14. 在 `lint` 中加入 `astro check`，完善 `wrangler.toml` 与 `.env.example`，移除死代码 `functions/api/system/bootstrap.ts` 并更新项目文档。
