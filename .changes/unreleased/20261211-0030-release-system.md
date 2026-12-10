---
type: added
---
接入统一发版体系：`node scripts/release.mjs`、`src/version.ts`、`.changes/` 更新碎片、`.githooks/` 与 `release.config.json`。

- 新增 `src/version.ts` 作为版本号单一真相源，`package.json` 增加 `buildVersion`；新增公开接口 `/api/health` 返回当前版本
- 新增 `ci.yml`（推 `main` 只跑 lint、测试与构建）与 `deploy-production.yml`（推 `v*` Tag 才部署，部署前校验 Tag 与 `src/version.ts` 一致）
- 构建号按北京时间，以远端已有 Tag 为准防两台机器撞号
- 上线动作：需先在 Cloudflare 后台关闭该 Pages 项目的"自动部署生产分支"，并把 Pages 项目名配置到 GitHub Actions 变量 `CLOUDFLARE_PAGES_PROJECT`
- 下游影响：无
