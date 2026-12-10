# Changelog

每次正式发版一个章节，由 `node scripts/release.mjs` 从 `.changes/unreleased/` 里的更新碎片自动归档。
版本号格式：`<SemVer> (<YYYYMMDD>v<N>)`，日期按北京时间计算；Git Tag 为 `v<SemVer>-<YYYYMMDD>v<N>`。

> `1.0.0 (20261207v1)` 是版本体系启用前的历史汇总，对应 2026-12-07 及之前 `main` 上的全部改动。
> 当时没有打 Tag，所以这一节没有对应的 Git Tag；从下一次 `node scripts/release.mjs` 开始每个版本都有 Tag。

## [1.0.0 (20261207v1)] - 2026-12-07

### Added
- 平台能力：管理端生命周期与套餐控制、v1 DNS API、滥用举报中心与测试套件（提交 b8e7277）
- 004 schema 重建、多 DNS 适配器、安全扫描器与 API 限流（提交 f3f861f）
- 匿名 HTML 边缘缓存、自托管字体与 WebP 资源（提交 af2400c）

### Changed
- 强制主加密密钥、7 天吊销、代理白名单与 12KB 图标子集（提交 abe9efd）

### Fixed
- 付费标记、DNS 记录守卫、上游更新处理与维护任务韧性加固（提交 0f0da8e）
- 上游吊销 / 解密失败改为 fail-closed，并支持多 NS 记录（提交 4f1baae）
