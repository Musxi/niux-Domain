
# NIUX - Zero-Dependency Deployment Guide

**特别注意：本方案无需运行 `npm install`，适用于极简部署环境。**

## 核心原理
1.  **Frontend**: 依赖通过 CDN (`esm.sh`) 在浏览器运行时加载。
2.  **Backend (Functions)**: 移除了第三方库依赖，改用原生 `fetch` 进行在线 Token 验证。

## 第一步：准备数据库 (Cloudflare D1)

1.  登录 [Cloudflare Dashboard](https://dash.cloudflare.com)。
2.  进入 **Workers & Pages** -> **D1**。
3.  点击 **Create Database**，命名为 `niux-db`。
4.  复制 **Database ID**。

## 第二步：初始化数据库 (本地一次性操作)

```bash
npx wrangler d1 execute <YOUR_DATABASE_ID> --remote --file=./db/schema.sql
```

## 第三步：部署到 Pages

1.  将代码推送到 GitHub。
2.  在 Cloudflare Pages 创建项目。
3.  **Build Settings (非常重要)**:
    *   如果你是直接上传文件或使用简单的静态服务器，不需要 Build Command。
    *   如果你使用 Cloudflare 默认构建器，但不想安装依赖，请确保根目录没有 `package.json` 或者构建命令留空（这取决于你的具体构建环境）。
    *   *推荐*: 如果你可以运行简单构建，保留 `npm run build`，但确保你的 `package.json` (如果存在) 只有 `react-scripts` 等开发依赖，而不要在此处依赖 `jose` 或后端库。

## 第四步：环境变量配置 (Environment Variables)

为了让后端能验证 Logto Token，必须设置以下环境变量：

1.  在 Pages 项目设置 -> **Settings** -> **Environment variables**。
2.  添加变量：
    *   `LOGTO_ENDPOINT`: 你的 Logto 租户地址 (例如 `https://x1y2z3.logto.app`)。**末尾不要带斜杠**。

## 第五步：绑定数据库

1.  **Settings** -> **Functions** -> **D1 Database Bindings**。
2.  变量名: `DB`。
3.  选择你的 `niux-db`。
4.  **重新部署**。

## 故障排查
*   如果登录后提示 "Auth Fetch Error"，请检查 `LOGTO_ENDPOINT` 环境变量是否设置正确。
*   如果前端白屏，检查浏览器控制台网络请求，确保 `esm.sh` 的资源加载成功。
