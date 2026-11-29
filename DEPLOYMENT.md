# NIUX - Cloudflare Pages Dashboard 部署与 Better Auth 接入指南

本项目已完全适配 **Cloudflare Pages Dashboard（零 `wrangler.toml` 托管模式）**，全部数据库绑定与环境变量均由 Cloudflare 后台可视化管理，无需在 Git 仓库维护 `wrangler.toml`。

---

## 1. Cloudflare Pages Dashboard 基础构建配置

在 Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** 选择本仓库后，填写以下固定参数：

| 配置项 | 推荐值 | 说明 |
| --- | --- | --- |
| **Framework preset** | `Astro`（或 `None`） | 使用自定义命令即可 |
| **Build command** | `npm run build` | 仓库已统一使用单一 `package-lock.json`（npm） |
| **Build output directory** | `dist` | Astro Cloudflare 适配器自动输出 `_worker.js` 与静态资源 |
| **Environment Variable (`NODE_VERSION`)** | `20` | 与根目录 `.nvmrc` 保持一致（要求 Node ≥ 18.20.8） |

> 提示：如果尚未绑定 D1 数据库，首次部署完成后即自动以「无数据库预览模式」启动，可立即验证页面与交互。

---

## 2. 绑定 Cloudflare D1 数据库（推荐生产模式）

1. 在 Cloudflare Dashboard → **Storage & Databases** → **D1 SQL Database** 创建数据库（如 `niux-db`）。
2. 初始化或升级表结构（可通过 Dashboard Console 执行，或本地 CLI 执行）：
   - **全新建库**：执行 `./db/schema.sql`（已包含业务表、GEO 表、`geo_projects`、`sitemap` 推送约束及 Better Auth 标准 4 张认证表）。
   - **老库升级**：执行 `./db/migrations/002_better_auth_and_sitemap_push.sql`。
3. 打开你的 Pages 项目 → **Settings** → **Bindings** → **Add** → **D1 database**：
   - **Variable name**：`DB`（必须为全大写 `DB`）
   - **D1 database**：选择刚创建的数据库
4. 可选：如需启用边缘 302 跳转缓存，可再添加一个 **KV Namespace** 绑定，Variable name 为 `REDIRECTS_KV`。
5. 重新触发一次部署即可生效。

---

## 3. Better Auth 后台环境变量配置（预置就绪）

本项目已在服务端预置 Better Auth 适配层（`/api/auth/session`、`/api/auth/[...all]` 及 D1 标准 `user` / `session` / `account` / `verification` 四表，含 Admin 插件的 `role`、`banned`、`ban_reason`、`ban_expires`、`impersonated_by` 字段）。

后续启用 Better Auth 时，在 Pages 项目 → **Settings** → **Variables and Secrets** 中添加以下**服务端加密变量（Secrets）**：

| 变量名 | 用途 | 必填 |
| --- | --- | --- |
| `BETTER_AUTH_SECRET` | 会话签名密钥（至少 32 位随机字符） | 启用 Better Auth 必填 |
| `BETTER_AUTH_URL` | 线上站点完整地址，如 `https://niux.com` | 启用 Better Auth 必填 |
| `ADMIN_EMAILS` | 初始管理员邮箱列表（逗号分隔），服务端自动提权为 `admin` | 推荐配置 |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | GitHub OAuth 登录凭证（回调地址：`<站点>/api/auth/callback/github`） | 按需配置 |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth 登录凭证（回调地址：`<站点>/api/auth/callback/google`） | 按需配置 |
| `ALLOW_DEV_MOCK_AUTH` | 生产环境请保持 `false`（绑定 D1 后自动关闭预览免密登录） | 生产设为 `false` |

配置完成并挂载 `better-auth` SDK 到 `src/pages/api/auth/[...all].ts` 后，现有中间件与所有 `/admin`、`/dashboard` 接口会自动识别 Better Auth 会话并同步 `users` 业务档案与 RBAC 权限，无需修改任何业务页面代码。

---

## 4. 常见问题排查

- **构建时提示 `npm ci` 锁文件不同步**：请确认只使用 `npm` 更新依赖（不要混用 `bun install` 生成 `bun.lock`），保持仓库仅有一份最新的 `package-lock.json`。
- **误创建为 Cloudflare Workers 而非 Pages**：本项目输出目录为 `dist`（含 `_worker.js`），请务必在 Dashboard 中选择 **Pages** 项目类型，不要在 Workers 里执行 `npx wrangler deploy`。
