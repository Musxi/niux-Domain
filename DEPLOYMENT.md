# NIUX - 快速部署指南 (No D1 Mode)

本项目已配置为 **Cloudflare Pages** 应用。为了快速上线预览，您可以暂时跳过数据库配置，直接以 "Mock 模式" 部署。

## 🚀 极速部署 (推荐)

您不需要 `wrangler.toml`，也不需要配置 D1 数据库。应用会自动检测环境，如果连接不上数据库，将自动使用本地模拟数据。

### 1. 命令行直接部署

在项目根目录运行以下命令：

```bash
# 1. 安装依赖
npm install

# 2. 构建并部署到 Cloudflare Pages
# 注意：这会执行 'astro build' 和 'wrangler pages deploy dist'
npm run deploy
```

*如果这是您第一次运行，终端会提示您登录 Cloudflare 授权。*

---

## ⚙️ 进阶：连接真实数据库 (可选)

当您准备好上线生产环境数据时：

1. 在 Cloudflare Dashboard 创建 D1 数据库。
2. 在 Pages 项目设置中 -> **Settings** -> **Functions** -> **D1 Database Bindings**。
   * Variable name: `DB`
   * Value: 选择您的数据库。
3. 重新部署应用。系统会自动探测到 `DB` 绑定并切换为生产模式。

## ✅ 当前生产数据库 (D1)

| 项目 | 值 |
| --- | --- |
| Binding | `DB` |
| 数据库名 | `niux_db` |
| Database ID | `2412f518-ef42-48e4-9bf0-0c7c3413084f` |
| 迁移文件 | `db/schema.sql`（17 张表 + 索引，幂等，可重复执行） |

状态：**schema 已导入生产库（17 张表，2026-11-29）**。

### 配置归属：统一在 Cloudflare Dashboard 管理（仓库内无 wrangler.toml）

本项目**已从仓库删除 `wrangler.toml`**。原因：Pages 把 wrangler 配置文件当作「事实源」——只要仓库里存在该文件，构建日志会打印 `Found wrangler.toml file. Reading build configuration...`，并**忽略 Dashboard 里配置的绑定**（Dashboard 对应字段变为只读）。删除该文件后，Dashboard 成为唯一配置入口。

当前 Dashboard 中的实际配置（Production 与 Preview 均已配置）：

| 类型 | 名称 | 值 |
| --- | --- | --- |
| D1 binding | `DB` | `niux_db` / `2412f518-ef42-48e4-9bf0-0c7c3413084f` |
| KV binding | `SESSION` | `c7987f6fbe084ef8b0bcf47f56eeb492`（Astro 会话驱动，adapter 默认读取该绑定） |
| KV binding | `REDIRECTS_KV` | `2512d86324784a738e69773f68a580a5`（边缘跳转，未命中时自动降级） |
| 变量 | `NODE_VERSION` | `20` |
| 变量 | `SITE_URL` | `https://niux.com` |
| 变量 | `PRIMARY_APP_HOSTS` | `niux.com,www.niux.com` |
| 变量 | `ALLOW_DEV_MOCK_AUTH` | `false` |
| 密钥 | `SESSION_SECRET` | 已设为 Secret（未设置时程序会退回内置 dev 密钥） |
| 运行时 | `compatibility_date` | `2024-11-01` |

构建配置（Settings → Build）：构建命令 `npm run build`、输出目录 `dist`、根目录 `/`。

修改绑定/变量后必须**重新部署**才会生效（Deployments → 最新一次 → Retry deployment）。

### 重新初始化表结构（仅在需要时）

```bash
# A. 本地终端（需先 npx wrangler login 授权）
npx wrangler d1 execute niux_db --remote --file=./db/schema.sql
# 校验：table_count 应为 17
npx wrangler d1 execute niux_db --remote \
  --command "SELECT count(*) AS table_count FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"

# B. GitHub Actions（无需本地环境）
# Settings > Secrets and variables > Actions 添加 CLOUDFLARE_API_TOKEN（D1:Edit）
# 与 CLOUDFLARE_ACCOUNT_ID，然后 Actions > "D1 Schema Init" > Run workflow

# C. Dashboard
# Workers & Pages > D1 > niux_db > Console，粘贴 db/schema.sql 全文执行
```

若 API 日志出现 `D1_ERROR: no such table: users`，即表示 schema 尚未导入。

> D1 数据库**创建后不可改名**：`database_name` 仅供展示，真实标识是 `database_id`；改名只能新建库再迁移数据。

## ⚠️ 常见错误排查

* **错误**: `Missing entry-point to Worker script`
  * **原因**: 您可能直接运行了 `wrangler deploy` 或 `npx wrangler deploy`。
  * **解决**: 请务必使用 **`npm run deploy`** 或 **`wrangler pages deploy dist`**。本项目是 Pages 应用，不是纯 Worker。

* **错误**: `lockfile had changes, but lockfile is frozen`
  * **原因**: `bun.lock` 与 `package.json` 的 overrides/resolutions 不一致（Cloudflare 检测到 bun.lock 会强制用 `bun install --frozen-lockfile`）。
  * **解决**: 删除 `bun.lock`，保留并更新 `package-lock.json`，让 Cloudflare 走 npm ci。

---

## 💻 macOS 11 (Big Sur) 本地编译说明

项目已锁定兼容 macOS 11 的原生编译工具链（`esbuild@0.25.12` 与 `wrangler@3.78.9` / `workerd@1.20240909.0`），并配置了 Safari 14 构建目标：

1. 推荐使用 **Node.js 20 LTS**（原生支持 macOS 11）。
2. 如之前在 macOS 11 上安装失败，请清理旧依赖后重新安装：
   ```bash
   rm -rf node_modules
   SHARP_IGNORE_GLOBAL_LIBVIPS=1 npm install
   npm run build
   ```
