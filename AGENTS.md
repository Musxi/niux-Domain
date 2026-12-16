# AGENTS.md（niux.com）

私有仓库。任何 AI 工具打开本仓库先读这一页。

## 技术栈与命令
- 只用 `npm`（`package-lock.json`），**禁止** `pnpm` / `yarn` / `bun install`。CI 用 Node 22（`.nvmrc` 写的是 20，`engines` 允许 18.20.8 / ^20.3.0 / >=22）。
- 全量校验：`node scripts/bump-version.mjs --check && npm run lint && npm run test`（与 `release.config.json` 的 `verify` 一致）；CI 还会跑 `npm run build`。
- 部署后核对线上版本：`curl -sS "$NIUX_SITE_URL/api/health"`，返回的 `version` 应等于 `src/version.ts` 的 `DISPLAY_VERSION`。
- **真实 API 路由都在 `src/pages/api/**`（由 Astro 输出的 `dist/_worker.js` 提供）。仓库根的 `functions/` 是残留目录**（只有一个引用了不存在模块的 `functions/api/system/bootstrap.ts`），不要往里加代码。

## 开工与收工（跨设备、跨应用共享的工作记录）
工作记录和待办不在本仓库，在与本仓库并排的 `../workstodo/`（Gitee 私库 `musxi/workstodo`，各设备一份克隆）：
1. **开工**：读 `../workstodo/AGENTS.md`，然后按其中的开工协议执行并读 `../workstodo/projects/niux.com/TODO.md` 与最近两天的 `worklog`。
2. **收工**：用 `../workstodo/scripts/log.sh niux.com <你的应用名> --done ... --verified ... --todo ... --next ...` 追加一条记录，更新 `TODO.md`，再执行 `../workstodo/scripts/sync.sh`。
3. 如果读不到 `../workstodo/`（没克隆或当前工具只能访问本目录），在回复里说明，不要编造待办。

## 版本与发版（重要）
- 版本格式 `1.0.0 (20261207v1)`（`<SemVer> (<YYYYMMDD>v<N>)`），日期按**北京时间**；Git Tag `v1.0.0-20261207v1`。
- 当前版本以 `src/version.ts` 和 `git tag` 为准，不要信文档或聊天记录里的版本号；自查用 `npm run version:check`。
- **日常开发、修复一律不要改版本号**（`pre-commit` 钩子会拒绝）。
- **推送 `main` 只跑 CI，不会上线。只有推 `v*` Tag 才会触发 `deploy-production.yml` 部署**，部署前 CI 会校验 Tag 与 `src/version.ts` 的 `GIT_TAG` 一致。
- **一次性前置条件**：在 Cloudflare 后台关闭该 Pages 项目的"自动部署生产分支"，否则推 `main` 仍会被 Cloudflare 的 Git 集成自动部署；并把 Pages 项目名配置到 GitHub Actions 变量 `CLOUDFLARE_PAGES_PROJECT`（`CLOUDFLARE_API_TOKEN` 需带 Pages 编辑权限）。
- 每完成一个值得记录的改动，写一个更新碎片：`node scripts/release.mjs --new-change <type> <slug> "说明"`（见 `.changes/README.md`）。
- 发版只用一条命令：`npm run release`（先加 `--dry-run` 预览）。它会计算构建号（以 GitHub 上已有 Tag 为准，防两台机器撞号）、归档更新日志、跑全量校验、提交、打 Tag 并推送。**未经用户确认不要真正发版。**
- 每台机器克隆后执行一次 `npm run setup:hooks` 启用仓库内的 Git 钩子。

## 浏览器验证（用户可见优先，强制）

- 涉及前台交互或用户可见内容（页面、样式、文案、组件、路由、交互与加载/错误状态）的改动，交付与上线验收必须通过用户可见的真实浏览器完成，不能以构建通过、单测或静态检查代替；未实际验证的项明确标为未测，不得声称已完成。
- 本机验收优先用 Qoder 内置浏览器（Browser 面板可见，让用户实时看到操作与截图反馈），复用已有标签页，不新建窗口；面板未打开时先请用户打开。需要真实已登录的 Chrome 环境时用 Chrome 工具：只操作已运行的 Chrome 进程，复用已有标签页，不要新建窗口，也不要为常规检查另启 Chrome；不要改动无关标签页。
- **禁止用 Playwright / Puppeteer / headless 等不可见自动化替代用户可见验收，也不得把自动化通过当作“已完成可见验收”**。Playwright 仅用于 CI 回归、隔离环境回归或辅助取证；报告中必须分开列明“可见浏览器验收”和“自动化测试”，未做可见验收的项标为未测。
- 不得自动输入真实凭据或读取 Cookie/Token；验证使用测试数据，检查操作后的页面状态，区分已通过、失败和未测的步骤。
- 如果浏览器在启动阶段崩溃，记录错误并停止重复启动；改用其他可用方式验证可覆盖的步骤并注明实际环境，未完成的可见验收明确标为受阻，不得用不可见方式静默顶替。

## 仓库同步顺序（强制）

- 所有同步一律严格按顺序：**git 本地提交落盘 → 推送 Gitee（`gitee`）成功 → 再推送 GitHub（`origin`）**；不得跳过 Gitee 直接推 GitHub，不得只推 GitHub 后补 Gitee。
- 发版脚本通过 `release.config.json` 的 `prePushRemotes: ["gitee"]` 强制执行：Gitee 推送失败即中止，不推 GitHub、不触发部署。
- 手工推送同样适用：pre-push 钩子会校验 Gitee 已包含待推送的 `main`/Tag，否则拒绝推送 `origin`；修复后按 `git push gitee main [refs/tags/<tag>]` → `git push origin main [refs/tags/<tag>]` 重试。

## 禁止事项
- 不得提交密钥、Token、`.env`、`.wrangler/`。
- 更新日志、碎片与文档里不得写未修复漏洞的利用步骤（只写哪个模块有什么类型的风险、是否已修）。
- 空 `catch {}`、缺密钥时静默降级、用单测 Mock 代替真实运行时验收：一律不允许。
- 凭记忆猜第三方 API 字段或手写标准算法：先检索官方文档和成熟开源实现再动手。
