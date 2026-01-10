
# NIUX - Zero-Dependency Deployment Guide

**核心结论：本项目推荐使用 Cloudflare Pages 进行部署。**

> **关于 Workers 的说明**：
> Cloudflare Pages 的后端功能（即 `functions/` 目录下的代码）**本质上就是 Cloudflare Workers**。
> 使用 Pages 部署可以让你在一个项目中同时管理 "React 前端" 和 "Worker 后端"，并自动解决跨域（CORS）问题。

## 第一步：准备数据库 (Cloudflare D1)

1.  登录 [Cloudflare Dashboard](https://dash.cloudflare.com)。
2.  进入 **Workers & Pages** -> **D1**。
3.  点击 **Create Database**，命名为 `niux-db`。
4.  复制 **Database ID**。

## 第二步：初始化数据库 (本地一次性操作)

```bash
# 登录 Cloudflare
npx wrangler login

# 创建数据库 (如果未创建)
npx wrangler d1 create niux-db

# 初始化表结构
npx wrangler d1 execute niux-db --remote --file=./db/schema.sql
```

## 第三步：部署应用 (Deploy)

### 方式一：使用 Git 自动部署 (推荐)
1.  将代码推送到 GitHub/GitLab。
2.  在 Cloudflare Dashboard -> **Workers & Pages** -> **Create Application** -> **Pages** -> **Connect to Git**。
3.  **Build Settings**:
    *   **Framework preset**: Vite / Create React App
    *   **Build command**: `npm run build`
    *   **Output directory**: `dist`
4.  **绑定数据库 (关键)**:
    *   部署完成后，进入项目 **Settings** -> **Functions** -> **D1 Database Bindings**。
    *   Variable name: `DB` (必须是大写)。
    *   Value: 选择 `niux-db`。
    *   **重新部署 (Redeploy)** 以使绑定生效。

### 方式二：使用命令行部署 (手动)

如果你习惯使用 CLI，请使用 `wrangler pages` 命令，而不是普通的 `wrangler deploy`：

```bash
# 1. 构建前端
npm run build

# 2. 部署到 Cloudflare Pages
# 注意：这里会同时上传 dist (前端) 和 functions (后端 Worker)
npx wrangler pages deploy dist --project-name=niux
```

部属完成后，你需要去 Cloudflare 后台手动绑定 D1 数据库（参考方式一的第4步）。

## 第四步：环境变量配置 (Logto)

为了启用登录功能，必须配置以下环境变量：

1.  在项目设置 -> **Settings** -> **Environment variables**。
2.  添加变量：
    *   `LOGTO_ENDPOINT`: 你的 Logto 租户地址 (例如 `https://xxx.logto.app`)。

## 第五步：高级 - 纯 Workers 模式 (不推荐)

如果你**坚持**只把 API 部署为纯 Cloudflare Worker，而把前端放在别处（如 Vercel）：

1.  你需要重构 `functions/` 目录，移除文件路由，改用 `Hono` 或 `Itty-Router` 编写单一入口 `worker.ts`。
2.  你需要修改前端 `constants.ts` 或 `ConfigContext`，将 `apiBaseUrl` 指向你的 Worker 地址。
3.  你需要手动处理复杂的 CORS 问题。

**因此，直接用 Pages 是最简单的 "全栈 Workers" 方案。**
