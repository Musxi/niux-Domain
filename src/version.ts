/**
 * niux.com 全项目统一版本号单一真相源（Single Source of Truth）。
 *
 * 版本号格式：`<SemVer> (<YYYYMMDD>v<N>)`，日期按北京时间；Git Tag 为 `v<SemVer>-<YYYYMMDD>v<N>`。
 * 日常开发不要改本文件，只有 `node scripts/release.mjs` 可以改（pre-commit 钩子会拒绝其他改动）。
 */

export const APP_VERSION = "1.0.0";
export const BUILD_VERSION = "20261217v2";
export const DISPLAY_VERSION = "1.0.0 (20261217v2)";
export const GIT_TAG = "v1.0.0-20261217v2";
