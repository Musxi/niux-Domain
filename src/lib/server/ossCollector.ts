/**
 * GitHub 项目库每日增量采集。
 *
 * 令牌：优先 env.GITHUB_TOKEN（用户自己的 token，Cloudflare Secret）；
 *       没有令牌时不发起请求（匿名 60 次/小时只够演示，正式采集必须带令牌）。
 * 输入：oss_projects 表里的 repo 字段（增长型清单，加项目只加一行数据）。
 * 输出：每个项目当天一份 oss_snapshots；同一天重复采集覆盖（幂等）。
 * 失败：单项目失败不影响其他项目，也不删除上一份快照。
 */
import { OSS_PROJECT_SEED, type OssLangShare } from '../ossSeed';

const GITHUB_API = 'https://api.github.com';
const DAY = 24 * 60 * 60 * 1000;

interface GitHubRepoResponse {
  stargazers_count?: number;
  forks_count?: number;
  open_issues_count?: number;
  license?: { spdx_id?: string } | null;
  language?: string | null;
  updated_at?: string;
}

interface GitHubLanguagesResponse {
  [name: string]: number;
}

interface GitHubCommitWeek {
  w?: number;
  c?: number;
}

interface GitHubCommitActivity {
  total?: number;
  weeks?: GitHubCommitWeek[];
}

interface GitHubReleaseResponse {
  tag_name?: string;
  published_at?: string;
}

export interface CollectResult {
  ok: boolean;
  captured: number;
  failed: string[];
  reason?: string;
}

const authHeaders = (token: string): Record<string, string> => ({
  Accept: 'application/vnd.github+json',
  Authorization: `Bearer ${token}`,
  'User-Agent': 'niux-com-oss-collector',
  'X-GitHub-Api-Version': '2022-11-28',
});

async function fetchJson<T>(url: string, token: string): Promise<T> {
  const response = await fetch(url, { headers: authHeaders(token) });
  if (!response.ok) throw new Error(`GitHub ${response.status} for ${url}`);
  return (await response.json()) as T;
}

/** 52 周提交热力：GitHub 的 commit-activity 只有 52 周桶，按周取 c。 */
async function collectWeeks(repo: string, token: string): Promise<{ weeks: number[]; commits: number; activeWeeks: number; peak: number }> {
  const raw = await fetchJson<GitHubCommitWeek[]>(`${GITHUB_API}/repos/${repo}/stats/commit_activity`, token);
  const weeks = Array.isArray(raw) ? raw.slice(-52).map((w) => w.c ?? 0) : [];
  const padded = Array.from({ length: 52 }, (_, i) => weeks[i] ?? 0);
  return {
    weeks: padded,
    commits: padded.reduce((sum, n) => sum + n, 0),
    activeWeeks: padded.filter((n) => n > 0).length,
    peak: padded.length ? Math.max(...padded) : 0,
  };
}

function topLanguages(raw: GitHubLanguagesResponse): OssLangShare[] {
  const entries = Object.entries(raw).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, bytes]) => sum + bytes, 0) || 1;
  const top: OssLangShare[] = entries.slice(0, 3).map(([name, bytes]) => ({
    name,
    pct: Math.round((bytes / total) * 100),
  }));
  const rest = 100 - top.reduce((sum, l) => sum + l.pct, 0);
  if (rest > 0) top.push({ name: '其他', pct: rest });
  return top;
}

function todayIso(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

async function ensureSeedProjects(db: D1Database): Promise<void> {
  const statement = db.prepare(
    `INSERT OR IGNORE INTO oss_projects
       (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art,
        tags_json, env_json, cloud, try_url, model_url, status, display_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
  );
  for (const project of OSS_PROJECT_SEED) {
    await statement.bind(
      project.slug, project.name, project.desc, project.headline, project.repo, project.repoUrl,
      project.docsUrl ?? null, project.action, project.needs, project.lead, project.view, project.art ?? null,
      JSON.stringify(project.tags), JSON.stringify(project.env), project.cloud ? 1 : 0,
      project.tryUrl ?? null, project.modelUrl ?? null, project.order,
    ).run();
  }
}

export async function collectOssSnapshots(env: CloudflareEnv, nowMs = Date.now()): Promise<CollectResult> {
  const token = env.GITHUB_TOKEN;
  if (!env.DB) return { ok: false, captured: 0, failed: [], reason: 'D1 not bound' };
  if (!token) return { ok: false, captured: 0, failed: [], reason: 'GITHUB_TOKEN not configured' };

  await ensureSeedProjects(env.DB);

  // 采集清单来自 D1 的项目表；新增项目只需向 oss_projects 加一行（或更新种子清单）。
  const rows = await env.DB.prepare('SELECT slug, repo FROM oss_projects WHERE status = ? ORDER BY display_order')
    .bind('active').all<{ slug: string; repo: string }>();
  const targets = rows.success && rows.results.length
    ? rows.results
    : OSS_PROJECT_SEED.map((p) => ({ slug: p.slug, repo: p.repo }));

  const date = todayIso(nowMs);
  const failed: string[] = [];
  let captured = 0;

  for (const target of targets) {
    try {
      const [meta, langs, activity, releases] = await Promise.all([
        fetchJson<GitHubRepoResponse>(`${GITHUB_API}/repos/${target.repo}`, token),
        fetchJson<GitHubLanguagesResponse>(`${GITHUB_API}/repos/${target.repo}/languages`, token),
        collectWeeks(target.repo, token),
        fetchJson<GitHubReleaseResponse[]>(`${GITHUB_API}/repos/${target.repo}/releases?per_page=1`, token).catch(() => []),
      ]);
      const release = releases[0]?.tag_name
        ? { tag: releases[0].tag_name, date: (releases[0].published_at || '').slice(0, 10) }
        : null;
      const license = meta.license?.spdx_id && meta.license.spdx_id !== 'NOASSERTION'
        ? meta.license.spdx_id : '';
      const langsJson = JSON.stringify(topLanguages(langs));
      const weeksJson = JSON.stringify(activity.weeks);

      await env.DB.prepare(
        `INSERT INTO oss_snapshots
           (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json,
            commits, active_weeks, peak, release_json, captured_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(slug, snapshot_date) DO UPDATE SET
           stars=excluded.stars, forks=excluded.forks, issues=excluded.issues,
           license=excluded.license, language=excluded.language,
           langs_json=excluded.langs_json, weeks_json=excluded.weeks_json,
           commits=excluded.commits, active_weeks=excluded.active_weeks, peak=excluded.peak,
           release_json=excluded.release_json, captured_at=excluded.captured_at`,
      ).bind(
        target.slug, date,
        meta.stargazers_count ?? 0, meta.forks_count ?? 0, meta.open_issues_count ?? 0,
        license, meta.language ?? '', langsJson, weeksJson,
        activity.commits, activity.activeWeeks, activity.peak,
        release ? JSON.stringify(release) : null,
      ).run();
      captured += 1;
    } catch {
      failed.push(target.slug);
    }
  }

  return { ok: failed.length === 0, captured, failed };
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
