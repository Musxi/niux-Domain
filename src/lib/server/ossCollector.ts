/**
 * GitHub OSS collector: restartable small batches, real star history, explicit partial states.
 * - Requires a server token or a verified scheduler batch of public GitHub results.
 * - Batch cursor keeps each Workers invocation within GitHub/D1 subrequest limits.
 * - Stage failures preserve the last valid snapshot values and record coverage/errors.
 */
import { OSS_PROJECT_SEED, type OssCategory, type OssLangShare } from '../ossSeed';

const GITHUB_API = 'https://api.github.com';
const DAY = 24 * 60 * 60 * 1000;
const WEEK_SECONDS = 7 * 24 * 60 * 60;
const WEEK_MS = WEEK_SECONDS * 1000;
const DEFAULT_BATCH_LIMIT = 3;
const MAX_BATCH_LIMIT = 5;

interface GitHubRepoResponse {
  full_name?: string;
  description?: string | null;
  stargazers_count?: number;
  forks_count?: number;
  open_issues_count?: number;
  license?: { spdx_id?: string } | null;
  language?: string | null;
  updated_at?: string;
  pushed_at?: string | null;
  archived?: boolean;
}

interface GitHubLanguagesResponse { [name: string]: number }
interface GitHubCommitWeek { week?: number; total?: number; days?: number[] }
interface GitHubCommitActivity { total?: number; weeks?: GitHubCommitWeek[] }
interface GitHubReleaseResponse { tag_name?: string; published_at?: string }
interface GitHubStarHistoryBucket { week?: number; total?: number; days?: number[] }

interface GitHubSearchItem {
  full_name?: string; html_url?: string; name?: string; description?: string | null;
  topics?: string[]; stargazers_count?: number; language?: string | null;
  license?: { spdx_id?: string } | null; pushed_at?: string | null; archived?: boolean;
}
interface GitHubSearchResponse { total_count?: number; incomplete_results?: boolean; items?: GitHubSearchItem[] }

type StageName = 'repo' | 'languages' | 'activity' | 'releases' | 'starHistory';
interface StageError { slug: string; stage: StageName; status: number | null; code: string; pending?: boolean }
type StageResult<T> = { ok: true; data: T; status: number; pending?: boolean } | { ok: false; status: number; code: string; pending?: boolean };

interface PreviousSnapshot {
  snapshot_date: string; langs_json: string | null; weeks_json: string | null;
  commits: number | null; active_weeks: number | null; peak: number | null; release_json: string | null;
  coverage_json: string | null;
}

export interface CollectOptions { batch?: GitHubBatch; limit?: number; afterSlug?: string | null }
export interface CollectResult {
  ok: boolean;
  captured: number;
  failed: string[];
  pending: string[];
  processed: number;
  skipped: string[];
  nextCursor: string | null;
  runId?: string;
  reason?: string;
}
export interface CandidateResult {
  ok: boolean; discovered: number; errors: Array<{ category: string; code: string }>; reason?: string;
}

const authHeaders = (token: string): Record<string, string> => ({
  Accept: 'application/vnd.github+json',
  Authorization: `Bearer ${token}`,
  'User-Agent': 'niux-com-oss-collector',
  'X-GitHub-Api-Version': '2022-11-28',
});

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export type GitHubBatch = Record<string, { status: number; data?: unknown }>;
type Source = string | GitHubBatch;

async function requestGitHub<T>(
  url: string,
  token: Source,
  options: { retryPending?: boolean } = {},
): Promise<StageResult<T>> {
  if (typeof token !== 'string') {
    const row = token[url];
    if (!row) return { ok: false, status: 0, code: 'MISSING_GITHUB_RESULT' };
    if (row.status === 200 && row.data != null) return { ok: true, data: row.data as T, status: 200 };
    return { ok: false, status: row.status, code: 'HTTP_' + row.status, pending: row.status === 202 };
  }
  const attempts = options.retryPending ? 3 : 1;
  let lastStatus = 0;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(url, { headers: authHeaders(token) });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'fetch failed';
      console.warn('[ossCollector] GitHub request failed', url, message);
      return { ok: false, status: null as unknown as number, code: 'NETWORK_ERROR' };
    }
    lastStatus = response.status;
    // fetch 的 response.ok 覆盖 200-299，202 必须先于 response.ok 处理，否则会被当成成功 JSON 吞掉。
    if (response.status === 202) {
      if (options.retryPending && attempt < attempts - 1) {
        const retryAfter = Number(response.headers.get('retry-after'));
        await wait(Math.min(1500, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 500 + attempt * 500));
        continue;
      }
      return { ok: false, status: 202, code: 'GITHUB_202_PENDING', pending: true };
    }
    if (response.ok) {
      try {
        return { ok: true, data: (await response.json()) as T, status: response.status };
      } catch (error) {
        console.warn('[ossCollector] invalid GitHub JSON', url, error instanceof Error ? error.message : error);
        return { ok: false, status: response.status, code: 'INVALID_JSON' };
      }
    }
    return { ok: false, status: response.status, code: `HTTP_${response.status}` };
  }
  return { ok: false, status: lastStatus, code: lastStatus === 202 ? 'GITHUB_202_PENDING' : `HTTP_${lastStatus}`, pending: lastStatus === 202 };
}

function topLanguages(raw: GitHubLanguagesResponse): OssLangShare[] {
  const entries = Object.entries(raw)
    .filter(([name, bytes]) => typeof name === 'string' && Number.isFinite(bytes) && bytes > 0)
    .sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, bytes]) => sum + bytes, 0) || 1;
  const top: OssLangShare[] = entries.slice(0, 3).map(([name, bytes]) => ({
    name, pct: Math.round((bytes / total) * 100),
  }));
  const rest = 100 - top.reduce((sum, l) => sum + l.pct, 0);
  if (rest > 0) top.push({ name: '其他', pct: rest });
  return top;
}

function todayIso(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function parseWeekRows(raw: unknown, nowMs: number): { rows: Array<{ weekStart: number; starsAdded: number }>; invalidWeeks: number } {
  if (!Array.isArray(raw)) return { rows: [], invalidWeeks: 0 };
  const out = new Map<number, number>();
  let invalidWeeks = 0;
  for (const item of raw as GitHubStarHistoryBucket[]) {
    const week = Number(item?.week);
    const rawTotal = item?.total;
    const hasTotal = rawTotal !== undefined && rawTotal !== null;
    const total = Number(rawTotal);
    const days = item?.days;
    const fromDays = Array.isArray(days) && days.every((value) => Number.isSafeInteger(value) && value >= 0)
      ? days.reduce((sum, value) => sum + value, 0)
      : NaN;
    const starsAdded = hasTotal ? (Number.isSafeInteger(total) && total >= 0 ? total : NaN) : fromDays;
    if (!Number.isSafeInteger(week) || week <= 0 || !Number.isSafeInteger(starsAdded) || starsAdded < 0) {
      invalidWeeks += 1;
      continue;
    }
    // Keep native weekly buckets only; drop the incomplete current week.
    if (week * 1000 + WEEK_MS > nowMs) continue;
    if (out.has(week)) {
      invalidWeeks += 1;
      continue;
    }
    out.set(week, starsAdded);
  }
  return {
    rows: Array.from(out, ([weekStart, starsAdded]) => ({ weekStart, starsAdded })).sort((a, b) => a.weekStart - b.weekStart),
    invalidWeeks,
  };
}

async function collectStarHistory(
  slug: string, repo: string, token: Source, backfill: boolean, nowMs: number,
): Promise<{ rows: Array<{ weekStart: number; starsAdded: number }>; error?: StageError; invalidWeeks: number }> {
  const pages = backfill ? [1, 2] : [1];
  const merged = new Map<number, number>();
  let invalidWeeks = 0;
  for (const page of pages) {
    const result = await requestGitHub<unknown>(
      `${GITHUB_API}/repos/${repo}/stargazers/history?per_page=30&page=${page}`, token,
    );
    if (!result.ok) {
      const error: StageError = { slug, stage: 'starHistory', status: result.status ?? null, code: result.code, pending: result.pending };
      if (merged.size > 0) {
        // Page 1 succeeded but backfill page 2 failed: keep valid page 1 rows and surface the error.
        return {
          rows: Array.from(merged, ([weekStart, starsAdded]) => ({ weekStart, starsAdded })).sort((a, b) => a.weekStart - b.weekStart),
          error,
          invalidWeeks,
        };
      }
      return { rows: [], error, invalidWeeks };
    }
    const parsed = parseWeekRows(result.data, nowMs);
    invalidWeeks += parsed.invalidWeeks;
    for (const row of parsed.rows) {
      if (merged.has(row.weekStart)) {
        invalidWeeks += 1;
        continue;
      }
      merged.set(row.weekStart, row.starsAdded);
    }
  }
  return {
    rows: Array.from(merged, ([weekStart, starsAdded]) => ({ weekStart, starsAdded })).sort((a, b) => a.weekStart - b.weekStart),
    invalidWeeks,
  };
}

async function ensureSeedProjects(db: D1Database): Promise<void> {
  const statement = db.prepare(
    `INSERT OR IGNORE INTO oss_projects
       (slug, name, category, category_source, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art,
        tags_json, env_json, cloud, try_url, model_url, status, display_order)
     VALUES (?, ?, ?, 'seed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
  );
  for (const project of OSS_PROJECT_SEED) {
    await statement.bind(
      project.slug, project.name, project.category || 'other', project.desc, project.headline, project.repo, project.repoUrl,
      project.docsUrl ?? null, project.action, project.needs, project.lead, project.view, project.art ?? null,
      JSON.stringify(project.tags), JSON.stringify(project.env), project.cloud ? 1 : 0,
      project.tryUrl ?? null, project.modelUrl ?? null, project.order,
    ).run();
  }
}

async function recordErrors(db: D1Database, runId: string, errors: StageError[]): Promise<void> {
  for (const error of errors) {
    try {
      await db.prepare(
        `INSERT INTO oss_collect_errors (run_id, slug, stage, http_status, error_code) VALUES (?, ?, ?, ?, ?)`,
      ).bind(runId, error.slug, error.stage, error.status, error.code).run();
    } catch (insertError) {
      // Error logging must not hide the original collection failure.
      console.warn('[ossCollector] failed to persist collection error', error.slug, error.stage, insertError);
    }
  }
}

async function upsertStarWeeks(
  db: D1Database, slug: string, rows: Array<{ weekStart: number; starsAdded: number }>,
): Promise<void> {
  if (!rows.length) return;
  const statement = db.prepare(
    `INSERT INTO oss_star_weeks (slug, week_start, stars_added, fetched_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(slug, week_start) DO UPDATE SET
       stars_added = excluded.stars_added, fetched_at = excluded.fetched_at
     WHERE oss_star_weeks.stars_added != excluded.stars_added`,
  );
  for (let i = 0; i < rows.length; i += 20) {
    const chunk = rows.slice(i, i + 20);
    await db.batch(chunk.map((row) => statement.bind(slug, row.weekStart, row.starsAdded)));
  }
}

interface TargetRow { slug: string; repo: string }

async function projectBatch(db: D1Database, options: CollectOptions) {
  const limit = Math.min(MAX_BATCH_LIMIT, Math.max(1, Math.floor(options.limit || DEFAULT_BATCH_LIMIT)));
  const afterSlug = options.afterSlug || null;
  await ensureSeedProjects(db);

  const rows = await db.prepare(
    `SELECT slug, repo FROM oss_projects WHERE status = 'active' ORDER BY display_order ASC, slug ASC`,
  ).all<TargetRow>();
  const allTargets = rows.success && rows.results.length
    ? rows.results
    : OSS_PROJECT_SEED.map((p) => ({ slug: p.slug, repo: p.repo }));
  const startIndex = afterSlug ? allTargets.findIndex((target) => target.slug === afterSlug) + 1 : 0;
  if (afterSlug && !startIndex) throw new Error('Invalid project cursor');
  const targets = allTargets.slice(startIndex, startIndex + limit);
  const hasMore = startIndex + targets.length < allTargets.length;
  const nextCursor = hasMore && targets.length ? targets[targets.length - 1].slug : null;

  return { targets, nextCursor };
}

export async function snapshotPlan(db: D1Database, options: CollectOptions) {
  const { targets } = await projectBatch(db, options);
  return [...new Set(targets.map(t => t.repo))];
}

export async function collectOssSnapshots(
  env: CloudflareEnv, nowMs = Date.now(), options: CollectOptions = {},
): Promise<CollectResult> {
  const token = options.batch ?? env.GITHUB_TOKEN;
  if (!env.DB) return { ok: false, captured: 0, failed: [], pending: [], processed: 0, skipped: [], nextCursor: null, reason: 'D1 not bound' };
  if (!token) return { ok: false, captured: 0, failed: [], pending: [], processed: 0, skipped: [], nextCursor: null, reason: 'GITHUB_TOKEN not configured' };

  const db = env.DB;
  const { targets, nextCursor } = await projectBatch(db, options);

  const runId = globalThis.crypto?.randomUUID?.() || `run-${nowMs}`;
  await db.prepare(
    `INSERT INTO oss_collect_runs (run_id, started_at, status) VALUES (?, datetime('now'), 'running')`,
  ).bind(runId).run();

  const date = todayIso(nowMs);
  const failed: string[] = [];
  const pending: string[] = [];
  const skipped: string[] = [];
  const errors: StageError[] = [];
  let captured = 0;

  for (const target of targets) {
    const previousResult = await db.prepare(
      `SELECT snapshot_date, langs_json, weeks_json, commits, active_weeks, peak, release_json, coverage_json
       FROM oss_snapshots WHERE slug = ? ORDER BY snapshot_date DESC LIMIT 1`,
    ).bind(target.slug).first<PreviousSnapshot>();
    const previous = previousResult || null;

    const meta = await requestGitHub<GitHubRepoResponse>(`${GITHUB_API}/repos/${target.repo}`, token);
    if (!meta.ok) {
      errors.push({ slug: target.slug, stage: 'repo', status: meta.status ?? null, code: meta.code });
      failed.push(target.slug);
      continue;
    }

    if (options.batch && (typeof meta.data.full_name !== 'string' ||
        meta.data.full_name.toLowerCase() !== target.repo.toLowerCase() ||
        !Number.isSafeInteger(meta.data.stargazers_count) || Number(meta.data.stargazers_count) < 0)) {
      errors.push({slug: target.slug, stage: 'repo', status: 200, code: 'INVALID_REPO_RESULT'});
      failed.push(target.slug);
      continue;
    }
    const coverage: Record<string, string> = { repo: 'ok' };
    if (typeof meta.data.description === 'string') {
      coverage.repoDescription = meta.data.description.trim().slice(0, 500);
    }
    let projectFailed = false;
    let projectPending = false;

    const languages = await requestGitHub<GitHubLanguagesResponse>(`${GITHUB_API}/repos/${target.repo}/languages`, token);
    let langsJson = previous?.langs_json || '[]';
    if (languages.ok) {
      langsJson = JSON.stringify(topLanguages(languages.data || {}));
      coverage.languages = 'ok';
    } else {
      errors.push({ slug: target.slug, stage: 'languages', status: languages.status ?? null, code: languages.code, pending: languages.pending });
      coverage.languages = languages.pending ? 'pending' : 'failed';
      if (languages.pending) projectPending = true; else projectFailed = true;
    }

    const activity = await requestGitHub<GitHubCommitWeek[]>(
      `${GITHUB_API}/repos/${target.repo}/stats/commit_activity`, token, { retryPending: true },
    );
    let weeks: number[] = [];
    let commits = 0;
    let activeWeeks = 0;
    let peak = 0;
    if (activity.ok && Array.isArray(activity.data)) {
      const sliced = activity.data.slice(-52).map((week) => Math.max(0, Number(week?.total) || 0));
      weeks = Array.from({ length: 52 }, (_, index) => sliced[index] ?? 0);
      commits = weeks.reduce((sum, value) => sum + value, 0);
      activeWeeks = weeks.filter((value) => value > 0).length;
      peak = weeks.length ? Math.max(...weeks) : 0;
      // GitHub stats cache can briefly return 200 with empty/all-zero rows before real values are ready.
      const suspiciousZero = activity.data.length === 0 || (commits === 0 && Number(previous?.commits) > 0);
      if (suspiciousZero && previous) {
        errors.push({ slug: target.slug, stage: 'activity', status: 200, code: 'GITHUB_EMPTY_ACTIVITY', pending: true });
        coverage.activity = 'pending';
        try {
          const oldWeeks = previous.weeks_json ? JSON.parse(previous.weeks_json) : [];
          weeks = Array.isArray(oldWeeks) ? oldWeeks.map((value: unknown) => Number(value) || 0) : [];
        } catch (parseError) {
          console.warn('[ossCollector] previous weeks_json invalid', target.slug, parseError);
          weeks = [];
        }
        commits = Number(previous.commits) || 0;
        activeWeeks = Number(previous.active_weeks) || 0;
        peak = Number(previous.peak) || 0;
        coverage.activityFrom = previous.snapshot_date;
        projectPending = true;
      } else if (activity.data.length === 0) {
        errors.push({ slug: target.slug, stage: 'activity', status: 200, code: 'GITHUB_EMPTY_ACTIVITY', pending: true });
        coverage.activity = 'pending';
        projectPending = true;
      } else {
        coverage.activity = 'ok';
      }
    } else {
      errors.push({
        slug: target.slug, stage: 'activity',
        status: activity.ok ? 502 : activity.status ?? null,
        code: activity.ok ? 'INVALID_ACTIVITY' : activity.code, pending: activity.pending,
      });
      coverage.activity = activity.pending ? 'pending' : 'failed';
      if (previous) {
        try {
          const oldWeeks = previous.weeks_json ? JSON.parse(previous.weeks_json) : [];
          weeks = Array.isArray(oldWeeks) ? oldWeeks.map((value: unknown) => Number(value) || 0) : [];
        } catch (parseError) {
          console.warn('[ossCollector] previous weeks_json invalid', target.slug, parseError);
          weeks = [];
        }
        commits = Number(previous.commits) || 0;
        activeWeeks = Number(previous.active_weeks) || 0;
        peak = Number(previous.peak) || 0;
        coverage.activityFrom = previous.snapshot_date;
      }
      if (activity.pending) projectPending = true; else projectFailed = true;
    }

    const releases = await requestGitHub<GitHubReleaseResponse[]>(
      `${GITHUB_API}/repos/${target.repo}/releases?per_page=1`, token,
    );
    let releaseJson = previous?.release_json || null;
    if (releases.ok) {
      const first = Array.isArray(releases.data) ? releases.data[0] : null;
      releaseJson = first?.tag_name
        ? JSON.stringify({ tag: first.tag_name, date: (first.published_at || '').slice(0, 10) })
        : null;
      coverage.releases = 'ok';
    } else {
      errors.push({ slug: target.slug, stage: 'releases', status: releases.status ?? null, code: releases.code, pending: releases.pending });
      coverage.releases = releases.pending ? 'pending' : 'failed';
      if (releases.pending) projectPending = true; else projectFailed = true;
    }

    let previousCoverage: Record<string, unknown> = {};
    if (previous?.coverage_json) {
      try {
        const parsed = JSON.parse(previous.coverage_json);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) previousCoverage = parsed as Record<string, unknown>;
      } catch (parseError) {
        console.warn('[ossCollector] previous coverage_json invalid', target.slug, parseError);
      }
    }
    const readme = options.batch?.[GITHUB_API + '/repos/' + target.repo + '/readme'];
    const details = readme?.data as { features?: unknown; images?: unknown } | undefined;
    if (readme?.status === 200 && Array.isArray(details?.features) && Array.isArray(details.images)) {
      coverage.features = JSON.stringify(details.features.filter(x => typeof x === 'string' && x.length <= 160).slice(0,3));
      coverage.images = JSON.stringify(details.images.filter(x => typeof x === 'string' &&
        x.startsWith('https://raw.githubusercontent.com/' + target.repo + '/') &&
        /^https:\/\/raw\.githubusercontent\.com\/[\w./-]+\.(png|webp|jpe?g)$/i.test(x) &&
        !x.includes('/../')).slice(0,3));
    } else if (readme?.status !== 404) {
      for (const key of ['features','images']) {
        if (typeof previousCoverage[key] === 'string') coverage[key] = previousCoverage[key];
      }
    }
    // Star history increments once per UTC day; same-day batches reuse the earlier result.
    if (previous?.snapshot_date === date && previousCoverage.starHistory === 'ok') {
      coverage.starHistory = 'ok';
    } else {
      const existingWeeks = await db.prepare(
        `SELECT COUNT(*) AS cnt FROM oss_star_weeks WHERE slug = ?`,
      ).bind(target.slug).first<{ cnt: number }>();
      const starHistory = await collectStarHistory(target.slug, target.repo, token, (existingWeeks?.cnt ?? 0) === 0, nowMs);
      if (starHistory.invalidWeeks > 0) {
        errors.push({ slug: target.slug, stage: 'starHistory', status: null, code: 'GITHUB_INVALID_STAR_WEEK' });
      }
      if (starHistory.error) {
        errors.push(starHistory.error);
        coverage.starHistory = starHistory.error.pending ? 'pending' : 'failed';
        if (starHistory.error.pending) projectPending = true; else projectFailed = true;
      } else {
        coverage.starHistory = 'ok';
      }
      if (starHistory.rows.length) {
        try {
          await upsertStarWeeks(db, target.slug, starHistory.rows);
        } catch (upsertError) {
          errors.push({ slug: target.slug, stage: 'starHistory', status: null, code: 'D1_STAR_WEEK_UPSERT' });
          coverage.starHistory = 'failed';
          projectFailed = true;
          console.warn('[ossCollector] star week upsert failed', target.slug, upsertError);
        }
      }
    }

    const license = meta.data.license?.spdx_id && meta.data.license.spdx_id !== 'NOASSERTION'
      ? meta.data.license.spdx_id : '';
    try {
      await db.prepare(
        `INSERT INTO oss_snapshots
           (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json,
            commits, active_weeks, peak, release_json, captured_at, coverage_json, archived, pushed_at, updated)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, ?, ?, ?)
         ON CONFLICT(slug, snapshot_date) DO UPDATE SET
           stars=excluded.stars, forks=excluded.forks, issues=excluded.issues,
           license=excluded.license, language=excluded.language,
           langs_json=excluded.langs_json, weeks_json=excluded.weeks_json,
           commits=excluded.commits, active_weeks=excluded.active_weeks, peak=excluded.peak,
           release_json=excluded.release_json, coverage_json=excluded.coverage_json,
           archived=excluded.archived, pushed_at=excluded.pushed_at, updated=excluded.updated, captured_at=excluded.captured_at`,
      ).bind(
        target.slug, date,
        meta.data.stargazers_count ?? 0, meta.data.forks_count ?? 0, meta.data.open_issues_count ?? 0,
        license, meta.data.language ?? '', langsJson, JSON.stringify(weeks),
        commits, activeWeeks, peak, releaseJson,
        JSON.stringify(coverage), meta.data.archived ? 1 : 0, meta.data.pushed_at || null, meta.data.updated_at?.slice(0, 10) || null,
      ).run();
      captured += 1;
      if (projectFailed) failed.push(target.slug);
      else if (projectPending) pending.push(target.slug);
    } catch (writeError) {
      errors.push({ slug: target.slug, stage: 'repo', status: null, code: 'D1_SNAPSHOT_WRITE' });
      failed.push(target.slug);
      console.warn('[ossCollector] snapshot write failed', target.slug, writeError);
    }
  }

  await recordErrors(db, runId, errors);
  const status = failed.length && captured === 0 ? 'failed' : (failed.length || pending.length || skipped.length ? 'partial' : 'ok');
  await db.prepare(
    `UPDATE oss_collect_runs SET finished_at = datetime('now'), status = ?, captured = ?, failed = ?, pending = ?, next_cursor = ?
     WHERE run_id = ?`,
  ).bind(status, captured, failed.length, pending.length, nextCursor, runId).run();

  return {
    ok: status === 'ok', captured, failed, pending, processed: targets.length, skipped, nextCursor, runId,
  };
}

const DISCOVERY_QUERIES: Array<{ category: OssCategory; q: string }> = [
  { category: 'ai', q: 'topic:llm stars:>500 archived:false' },
  { category: 'selfhost', q: 'topic:self-hosted stars:>500 archived:false' },
  { category: 'cloud', q: 'topic:cloudflare-workers stars:>200 archived:false' },
  { category: 'dev', q: 'topic:developer-tools stars:>1000 archived:false' },
];

export function discoveryPlan() {
  return DISCOVERY_QUERIES.map(({ q }) => new URLSearchParams({ q, sort: 'stars', order: 'desc', per_page: '10' }).toString());
}

/** Low-frequency candidate discovery. Writes to a review queue only; never auto-publishes projects. */
export async function collectOssCandidates(env: CloudflareEnv, batch?: GitHubBatch): Promise<CandidateResult> {
  const token = batch ?? env.GITHUB_TOKEN;
  if (!env.DB) return { ok: false, discovered: 0, errors: [], reason: 'D1 not bound' };
  if (!token) return { ok: false, discovered: 0, errors: [], reason: 'GITHUB_TOKEN not configured' };
  const errors: CandidateResult['errors'] = [];
  let discovered = 0;
  for (const { category, q } of DISCOVERY_QUERIES) {
    const params = new URLSearchParams({ q, sort: 'stars', order: 'desc', per_page: '10' });
    const result = await requestGitHub<GitHubSearchResponse>(
      `${GITHUB_API}/search/repositories?${params.toString()}`, token,
    );
    if (!result.ok) {
      errors.push({ category, code: result.code });
      continue;
    }
    for (const item of result.data.items || []) {
      const repo = (item.full_name || '').trim();
      if (!repo || item.archived || !item.html_url) continue;
      const license = item.license?.spdx_id && item.license.spdx_id !== 'NOASSERTION' ? item.license.spdx_id : null;
      await env.DB.prepare(
        `INSERT INTO oss_project_candidates
           (repo, name, url, description, topics_json, stars, language, license, pushed_at, category, status, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'candidate', datetime('now'))
         ON CONFLICT(repo) DO UPDATE SET
           name = excluded.name, url = excluded.url, description = excluded.description,
           topics_json = excluded.topics_json, stars = excluded.stars, language = excluded.language,
           license = excluded.license, pushed_at = excluded.pushed_at, category = excluded.category,
           last_seen_at = datetime('now')
         WHERE oss_project_candidates.status = 'candidate'`,
      ).bind(
        repo, item.name || repo.split('/').pop() || repo, item.html_url,
        item.description || '', JSON.stringify(Array.isArray(item.topics) ? item.topics : []),
        Number(item.stargazers_count) || 0, item.language || null, license,
        item.pushed_at || null, category,
      ).run();
      discovered += 1;
    }
  }
  return { ok: errors.length === 0, discovered, errors };
}

/** 供维护任务判断是否需要采集：距上次快照超过一天。 */
export async function shouldCollect(env: CloudflareEnv, nowMs = Date.now()): Promise<boolean> {
  if (!env.DB) return false;
  const since = new Date(nowMs - DAY).toISOString().slice(0, 10);
  const row = await env.DB.prepare(
    'SELECT COUNT(*) AS cnt FROM oss_snapshots WHERE snapshot_date >= ?',
  ).bind(since).first<{ cnt: number }>();
  return (row?.cnt ?? 0) === 0;
}
