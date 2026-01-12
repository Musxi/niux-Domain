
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
# 注意：这会自动执行 'vite build' 和 'wrangler pages deploy dist'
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

## ⚠️ 常见错误排查

* **错误**: `Missing entry-point to Worker script`
  * **原因**: 您可能直接运行了 `wrangler deploy` 或 `npx wrangler deploy`。
  * **解决**: 请务必使用 **`npm run deploy`** 或 **`wrangler pages deploy dist`**。本项目是 Pages 应用，不是纯 Worker。
