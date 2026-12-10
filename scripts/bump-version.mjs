#!/usr/bin/env node
/**
 * biquan.li 版本号推进与一致性校验脚本（精简版，单一真相源 src/version.ts + package.json）。
 *
 * 用法：
 *   node scripts/bump-version.mjs --check
 *   node scripts/bump-version.mjs --same --dry-run
 *   node scripts/bump-version.mjs --patch --date 20261211 --build 20261211v1
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, "..");

const VERSION_TS_REL = "src/version.ts";
const PACKAGE_JSONS = ["package.json"];
const CHANGELOG_REL = "CHANGELOG.md";

const SEMVER_RX = /^(\d+)\.(\d+)\.(\d+)$/;
const BUILD_RX = /^(\d{8})v([1-9]\d*)$/;
const DATE_RX = /^(\d{4})(\d{2})(\d{2})$/;

// 构建号日期统一按北京时间（Asia/Shanghai）计算，避免北京凌晨 0～8 点发版落到前一天。
function formatTodayYyyymmdd(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const pick = (type) => parts.find((p) => p.type === type).value;
  return `${pick("year")}${pick("month")}${pick("day")}`;
}

function isValidCalendarDate(dateStr) {
  const match = DATE_RX.exec(dateStr);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

function assertValidDate(dateStr) {
  if (!DATE_RX.test(dateStr) || !isValidCalendarDate(dateStr)) {
    throw new Error(`--date 需要合法的 YYYYMMDD，收到："${dateStr}"`);
  }
  return dateStr;
}

function parseArgs(argv) {
  let mode = "same";
  let modeExplicit = false;
  let explicitVersion = null;
  let dateOverride = null;
  let buildOverride = null;
  let dryRun = false;
  let checkOnly = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (["--same", "--patch", "--minor", "--major"].includes(arg)) {
      mode = arg.slice(2);
      modeExplicit = true;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--check") {
      checkOnly = true;
    } else if (arg === "--set" || arg.startsWith("--set=")) {
      const next = arg === "--set" ? argv[++i] : arg.slice("--set=".length);
      if (!next || !SEMVER_RX.test(next.trim())) {
        throw new Error(`--set 需要合法语义化版本号 x.y.z，收到："${next ?? ""}"`);
      }
      mode = "set";
      modeExplicit = true;
      explicitVersion = next.trim();
    } else if (arg === "--date" || arg.startsWith("--date=")) {
      const next = arg === "--date" ? argv[++i] : arg.slice("--date=".length);
      if (!next) throw new Error("--date 缺少 YYYYMMDD 参数");
      dateOverride = assertValidDate(next.trim());
    } else if (arg === "--build" || arg.startsWith("--build=")) {
      const next = arg === "--build" ? argv[++i] : arg.slice("--build=".length);
      if (!next || !BUILD_RX.test(next.trim())) {
        throw new Error(`--build 需要 YYYYMMDDvN 格式，收到："${next ?? ""}"`);
      }
      buildOverride = next.trim();
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "biquan.li 版本号推进与校验工具",
          "用法: node scripts/bump-version.mjs [--same|--patch|--minor|--major|--set x.y.z] [--date YYYYMMDD] [--build YYYYMMDDvN] [--dry-run] [--check]",
        ].join("\n"),
      );
      process.exit(0);
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }

  if (checkOnly && (modeExplicit || dateOverride !== null || buildOverride !== null || dryRun)) {
    throw new Error("--check 模式不能与版本推进参数（--same/--patch/--minor/--major/--set/--date/--build/--dry-run）混用");
  }

  return {
    mode,
    explicitVersion,
    todayYyyymmdd: dateOverride ?? formatTodayYyyymmdd(),
    buildOverride,
    dryRun,
    checkOnly,
  };
}

function computeNextSemver(currentVersion, mode, explicitVersion) {
  if (mode === "set" && explicitVersion) return explicitVersion;
  const m = SEMVER_RX.exec(currentVersion);
  if (!m) throw new Error(`当前版本号格式非法："${currentVersion}"`);
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  if (mode === "major") return `${major + 1}.0.0`;
  if (mode === "minor") return `${major}.${minor + 1}.0`;
  if (mode === "patch") return `${major}.${minor}.${patch + 1}`;
  return currentVersion;
}

function computeNextBuild(currentBuild, todayYyyymmdd, semverChanged = false) {
  if (semverChanged) return `${todayYyyymmdd}v1`;
  const m = BUILD_RX.exec(currentBuild);
  if (m && m[1] === todayYyyymmdd) return `${todayYyyymmdd}v${Number(m[2]) + 1}`;
  return `${todayYyyymmdd}v1`;
}

function readVersionTsConstants() {
  const versionTsPath = join(ROOT_DIR, VERSION_TS_REL);
  if (!existsSync(versionTsPath)) throw new Error(`缺失版本真相源文件：${VERSION_TS_REL}`);
  const raw = readFileSync(versionTsPath, "utf8");
  const extract = (name) => new RegExp(`export const ${name} = "([^"]+)";`).exec(raw)?.[1] ?? null;
  return {
    absPath: versionTsPath,
    raw,
    appVersion: extract("APP_VERSION"),
    buildVersion: extract("BUILD_VERSION"),
    displayVersion: extract("DISPLAY_VERSION"),
    gitTag: extract("GIT_TAG"),
  };
}

function deriveMeta(version, buildVersion) {
  return {
    version,
    buildVersion,
    displayVersion: `${version} (${buildVersion})`,
    gitTag: `v${version}-${buildVersion}`,
  };
}

function runCheck() {
  const errors = [];
  const meta = readVersionTsConstants();

  if (!meta.appVersion || !SEMVER_RX.test(meta.appVersion)) {
    errors.push(`${VERSION_TS_REL}: APP_VERSION 非法 (${String(meta.appVersion)})`);
  }
  const buildMatch = meta.buildVersion ? BUILD_RX.exec(meta.buildVersion) : null;
  if (!buildMatch || !isValidCalendarDate(buildMatch[1])) {
    errors.push(`${VERSION_TS_REL}: BUILD_VERSION 非法 (${String(meta.buildVersion)})`);
  }

  if (meta.appVersion && meta.buildVersion && SEMVER_RX.test(meta.appVersion) && buildMatch) {
    const expected = deriveMeta(meta.appVersion, meta.buildVersion);
    if (meta.displayVersion !== expected.displayVersion) {
      errors.push(`${VERSION_TS_REL}: DISPLAY_VERSION 不一致，期望 "${expected.displayVersion}"，实际 "${String(meta.displayVersion)}"`);
    }
    if (meta.gitTag !== expected.gitTag) {
      errors.push(`${VERSION_TS_REL}: GIT_TAG 不一致，期望 "${expected.gitTag}"，实际 "${String(meta.gitTag)}"`);
    }
  }

  for (const relPath of PACKAGE_JSONS) {
    const absPath = join(ROOT_DIR, relPath);
    if (!existsSync(absPath)) {
      errors.push(`${relPath}: 文件缺失`);
      continue;
    }
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(absPath, "utf8"));
    } catch (err) {
      errors.push(`${relPath}: JSON 解析失败 (${err instanceof Error ? err.message : String(err)})`);
      continue;
    }
    if (parsed.version !== meta.appVersion) {
      errors.push(`${relPath}: version 不一致，期望 "${String(meta.appVersion)}"，实际 "${String(parsed.version)}"`);
    }
    if (parsed.buildVersion !== meta.buildVersion) {
      errors.push(`${relPath}: buildVersion 不一致，期望 "${String(meta.buildVersion)}"，实际 "${String(parsed.buildVersion)}"`);
    }
  }

  // 更新日志必须包含当前版本的章节（由 release 命令归档生成）
  const changelogPath = join(ROOT_DIR, CHANGELOG_REL);
  if (meta.displayVersion) {
    if (!existsSync(changelogPath)) {
      errors.push(`${CHANGELOG_REL}: 文件缺失`);
    } else {
      const esc = meta.displayVersion.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const headingRe = new RegExp(`^##\\s+\\[?${esc}\\]?(?:\\s|$)`, "m");
      if (!headingRe.test(readFileSync(changelogPath, "utf8"))) {
        errors.push(`${CHANGELOG_REL}: 缺少当前版本 ${meta.displayVersion} 的章节（用 node scripts/release.mjs 发版会自动生成）`);
      }
    }
  }

  if (errors.length > 0) {
    console.error(`[version] FAIL — 发现 ${errors.length} 处版本号不一致或格式错误：`);
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  console.log(`[version] PASS — ${meta.appVersion} (${meta.buildVersion}) 与 package.json、${CHANGELOG_REL} 完全一致`);
}

function buildUpdatedVersionTs(raw, next) {
  const replacements = [
    [/export const APP_VERSION = "[^"]+";/, `export const APP_VERSION = "${next.version}";`, "APP_VERSION"],
    [/export const BUILD_VERSION = "[^"]+";/, `export const BUILD_VERSION = "${next.buildVersion}";`, "BUILD_VERSION"],
    [/export const DISPLAY_VERSION = "[^"]+";/, `export const DISPLAY_VERSION = "${next.displayVersion}";`, "DISPLAY_VERSION"],
    [/export const GIT_TAG = "[^"]+";/, `export const GIT_TAG = "${next.gitTag}";`, "GIT_TAG"],
  ];

  let updated = raw;
  for (const [rx, replacement, label] of replacements) {
    if (!rx.test(updated)) throw new Error(`${VERSION_TS_REL} 缺少常量声明 ${label}`);
    updated = updated.replace(rx, replacement);
  }
  return updated;
}

function buildUpdatedPackageJson(relPath, nextVersion, nextBuild) {
  const absPath = join(ROOT_DIR, relPath);
  if (!existsSync(absPath)) throw new Error(`缺失清单文件：${relPath}`);
  const raw = readFileSync(absPath, "utf8");
  const parsed = JSON.parse(raw);

  // 仅更新顶层 version 与 buildVersion（紧跟 version 后），绝不改动任何依赖版本或 lockfile
  const rebuilt = {};
  let insertedBuild = false;
  for (const [k, v] of Object.entries(parsed)) {
    if (k === "version") {
      rebuilt.version = nextVersion;
      rebuilt.buildVersion = nextBuild;
      insertedBuild = true;
    } else if (k === "buildVersion") {
      if (!insertedBuild) {
        rebuilt.buildVersion = nextBuild;
        insertedBuild = true;
      }
    } else {
      rebuilt[k] = v;
    }
  }
  if (!insertedBuild) {
    rebuilt.version = nextVersion;
    rebuilt.buildVersion = nextBuild;
  }

  return { absPath, relPath, raw, nextContent: `${JSON.stringify(rebuilt, null, 2)}\n` };
}

function main() {
  const { mode, explicitVersion, todayYyyymmdd, buildOverride, dryRun, checkOnly } = parseArgs(process.argv.slice(2));

  if (checkOnly) {
    runCheck();
    return;
  }

  const current = readVersionTsConstants();
  if (!current.appVersion || !current.buildVersion) {
    throw new Error(`无法从 ${VERSION_TS_REL} 解析 APP_VERSION 或 BUILD_VERSION`);
  }

  const nextVersion = computeNextSemver(current.appVersion, mode, explicitVersion);
  const nextBuild =
    buildOverride ?? computeNextBuild(current.buildVersion, todayYyyymmdd, nextVersion !== current.appVersion);
  const nextMeta = deriveMeta(nextVersion, nextBuild);

  // 原子预构建所有变更，全部成功后再统一写盘
  const plannedWrites = [
    {
      absPath: current.absPath,
      relPath: VERSION_TS_REL,
      raw: current.raw,
      nextContent: buildUpdatedVersionTs(current.raw, nextMeta),
    },
    ...PACKAGE_JSONS.map((relPath) => buildUpdatedPackageJson(relPath, nextMeta.version, nextMeta.buildVersion)),
  ];

  if (!dryRun) {
    for (const item of plannedWrites) {
      if (item.nextContent !== item.raw) writeFileSync(item.absPath, item.nextContent, "utf8");
    }
  }

  console.log(dryRun ? "[DRY-RUN] 未写入任何文件，预览发版结果：" : "[OK] 版本号已同步更新：");
  console.log(`  Previous       : ${current.appVersion} (${current.buildVersion})`);
  console.log(`  Display Version: ${nextMeta.displayVersion}`);
  console.log(`  Git Tag        : ${nextMeta.gitTag}`);
  console.log(`  Target Files   : ${plannedWrites.length} files (${plannedWrites.map((i) => i.relPath).join(", ")})`);
}

try {
  main();
} catch (err) {
  console.error(`[ERROR] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
