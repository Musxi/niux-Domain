/**
 * 首页项目库 + 开源头条的服务端读取层。
 *
 * 项目库：env.DB 存在时读 oss_projects + 最新 oss_snapshots 并拼装；
 *         无 D1（本地 dev）或查询失败时读 ossSeed 种子快照，来源分列标注。
 * 头条：  env.DB 存在时读 band_feed_inbox 审核通过、非撤回的投递；
 *         无 D1 或查询失败时读 ossSeed 的种子头条。
 *
 * 项目与头条来源分别标记（projectsSource / newsSource），绝不把种子伪装成实时数据。
 */
import {
  OSS_NEWS_SEED,
  OSS_PROJECT_SEED,
  OSS_SEED_SNAPSHOT_DATE,
  type OssNewsItem,
  type OssProject,
  type OssSnapshot,
} from '../ossSeed';

export type DataSource = 'd1' | 'seed';

export interface OssProjectView extends OssProject {
  starsText: string;
  source: DataSource;
  snapshotDate: string;
}

export interface OssNewsView extends OssNewsItem {
  year: string;
  source_kind: DataSource;
}

export interface OssHomeData {
  projects: OssProjectView[];
  news: OssNewsView[];
  source: DataSource;
  projectsSource: DataSource;
  newsSource: DataSource;
  snapshotDate: string;
  degraded?: string;
}

const parseJson = <T>(value: unknown, fallback: T): T => {
  if (typeof value !== 'string') return fallback;
  try {
    return JSON.parse(value) as T;
  } catch (error) {
    console.warn('[ossStore] invalid JSON payload; using fallback', error);
    return fallback;
  }
};

export const formatStars = (n: number): string => {
  if (n >= 1000) {
    const k = n / 1000;
    return `${k >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(n);
};

type ProjectRow = {
  slug: string; name: string; display_name: string | null; desc: string | null; headline: string | null;
  repo: string; repo_url: string; docs_url: string | null; action_label: string | null; needs: string;
  intro: string; view: string; art: string | null; tags_json: string; env_json: string; cloud: number;
  try_url: string | null; model_url: string | null; status: string; display_order: number;
};

type SnapshotRow = {
  slug: string; snapshot_date: string; stars: number; forks: number; issues: number;
  license: string | null; language: string | null; langs_json: string; weeks_json: string;
  commits: number; active_weeks: number; peak: number; release_json: string | null; updated: string | null;
};

function snapshotFromRow(row: SnapshotRow): OssSnapshot {
  return {
    stars: row.stars ?? 0,
    forks: row.forks ?? 0,
    issues: row.issues ?? 0,
    license: row.license ?? '',
    language: row.language ?? '',
    langs: parseJson(row.langs_json, []),
    weeks: parseJson(row.weeks_json, []),
    commits: row.commits ?? 0,
    activeWeeks: row.active_weeks ?? 0,
    peak: row.peak ?? 0,
    release: parseJson<OssSnapshot['release']>(row.release_json, null),
    updated: row.updated ?? row.snapshot_date,
  };
}

const seedProjects = (): OssProjectView[] =>
  OSS_PROJECT_SEED.map((p) => ({
    ...p,
    starsText: formatStars(p.snapshot.stars),
    source: 'seed' as DataSource,
    snapshotDate: OSS_SEED_SNAPSHOT_DATE,
  }));

const seedNews = (): OssNewsView[] =>
  OSS_NEWS_SEED.map((item) => ({
    ...item,
    year: OSS_SEED_SNAPSHOT_DATE.slice(0, 4),
    source_kind: 'seed' as DataSource,
  }));

async function readProjectsFromD1(db: D1Database): Promise<OssProjectView[]> {
  const projectResult = await db.prepare(
    `SELECT slug, name, display_name, desc, headline, repo, repo_url, docs_url, action_label,
            needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order
     FROM oss_projects WHERE status = 'active' ORDER BY display_order ASC`,
  ).all<ProjectRow>();

  if (!projectResult.success || !projectResult.results.length) return [];

  // 每个项目取最新一份快照；用相关子查询避免跨项目错配。
  const snapResult = await db.prepare(
    `SELECT s.slug, s.snapshot_date, s.stars, s.forks, s.issues, s.license, s.language,
            s.langs_json, s.weeks_json, s.commits, s.active_weeks, s.peak, s.release_json, s.updated
     FROM oss_snapshots s
     WHERE s.snapshot_date = (
       SELECT MAX(s2.snapshot_date) FROM oss_snapshots s2 WHERE s2.slug = s.slug
     )`,
  ).all<SnapshotRow>();

  const snaps = new Map<string, SnapshotRow>();
  if (!snapResult.success) {
    throw new Error(`oss_snapshots query failed: ${snapResult.error || 'unknown error'}`);
  }
  for (const row of snapResult.results) snaps.set(row.slug, row);

  return projectResult.results.map((row) => {
    const snapRow = snaps.get(row.slug);
    const snapshot: OssSnapshot = snapRow
      ? snapshotFromRow(snapRow)
      : {
          stars: 0, forks: 0, issues: 0, license: '', language: '', langs: [], weeks: [],
          commits: 0, activeWeeks: 0, peak: 0, release: null, updated: '',
        };
    const snapshotDate = snapRow?.snapshot_date ?? '';
    const name = row.display_name || row.name;
    return {
      slug: row.slug,
      name,
      desc: row.desc || name,
      headline: row.headline || row.name,
      lead: row.intro,
      view: row.view,
      tags: parseJson<string[]>(row.tags_json, []),
      env: parseJson<string[]>(row.env_json, []),
      repo: row.repo,
      repoUrl: row.repo_url,
      docsUrl: row.docs_url ?? undefined,
      action: row.action_label || '查看详情',
      needs: row.needs,
      cloud: Boolean(row.cloud),
      tryUrl: row.try_url ?? undefined,
      modelUrl: row.model_url ?? undefined,
      art: row.art ?? undefined,
      order: row.display_order,
      snapshot,
      starsText: formatStars(snapshot.stars),
      source: 'd1' as DataSource,
      snapshotDate,
    };
  });
}

type NewsRow = {
  delivery_id: string; change_seq: number; revision: number; lifecycle: string;
  delivery_json: string | null; source_names_json: string | null; published_at: string | null;
};

/** feed 投递字段；只取展示所需，正文不复制，标题/摘要来自 feed 的改写结果。 */
interface FeedDelivery {
  title?: string;
  url?: string;
  summary?: string;
  publishedAt?: string;
  tags?: string[];
  relatedSlug?: string;
}

function mapTopic(tags: string[]): OssNewsItem['topic'] {
  const normalized = tags.map((tag) => String(tag).trim().toLowerCase()).filter(Boolean);
  const any = (pattern: RegExp): boolean => normalized.some((tag) => pattern.test(tag));
  if (any(/^(release|releases|update|updates|版本|更新|发布)$/) || any(/\b(release|releases|update|updates)\b/)) return 'updates';
  if (any(/^(ai|llm|model|models|模型|人工智能)$/) || any(/\b(ai|llm|models?)\b/)) return 'ai';
  if (any(/^(community|ecosystem|governance|生态|治理|社区)$/) || any(/\b(community|ecosystem|governance)\b/)) return 'community';
  return 'updates';
}

async function readNewsFromD1(db: D1Database, siteId: string | undefined): Promise<OssNewsView[]> {
  if (!siteId) return [];
  // news_status 只有 pending / ignored 两态：feed 投递默认 pending（保留展示），
  // 运营点「忽略新闻」才置 ignored（不采用）。头条只取未忽略、非撤回项。
  const result = await db.prepare(
    `SELECT r.delivery_id, i.change_seq, r.revision, r.lifecycle, r.delivery_json, r.source_names_json,
            r.received_at AS published_at
     FROM band_feed_inbox i
     JOIN band_feed_revisions r ON r.site_id = i.site_id AND r.seq = i.change_seq
     WHERE i.site_id = ? AND i.news_status = 'pending' AND i.lifecycle != 'withdrawn'
       AND r.delivery_json IS NOT NULL
     ORDER BY i.change_seq DESC LIMIT 40`,
  ).bind(siteId).all<NewsRow>();

  if (!result.success) {
    throw new Error(`band_feed_inbox query failed: ${result.error || 'unknown error'}`);
  }
  const out: OssNewsView[] = [];
  for (const row of result.results) {
    const payload = parseJson<FeedDelivery | null>(row.delivery_json, null);
    if (!payload || !payload.title) continue;
    const sources = parseJson<string[]>(row.source_names_json, []);
    const tags = Array.isArray(payload.tags) ? payload.tags : [];
    const published = payload.publishedAt || row.published_at || '';
    out.push({
      topic: mapTopic(tags),
      year: published.slice(0, 4) || OSS_SEED_SNAPSHOT_DATE.slice(0, 4),
      date: published.slice(5, 10).replace('-', '.'),
      source: sources[0] || 'Feed',
      title: payload.title,
      url: payload.url || '#',
      relatedSlug: payload.relatedSlug,
      brief: payload.summary || '',
      note: payload.summary || '',
      opinion: '',
      source_kind: 'd1',
    });
  }
  return out;
}

export async function getOssHomeData(env: CloudflareEnv): Promise<OssHomeData> {
  let d1Projects: OssProjectView[] = [];
  let d1News: OssNewsView[] = [];
  let degraded: string | undefined;

  if (env.DB) {
    try {
      [d1Projects, d1News] = await Promise.all([
        readProjectsFromD1(env.DB),
        readNewsFromD1(env.DB, env.BAND_FEED_SITE_ID),
      ]);
    } catch (error) {
      degraded = 'D1 读取失败，已回退种子快照';
      console.warn('[ossStore] D1 read failed; falling back to seed snapshots', error);
    }
  }

  const projects = d1Projects.length ? d1Projects : seedProjects();
  const news = d1News.length ? d1News : seedNews();
  const projectsSource: DataSource = d1Projects.length ? 'd1' : 'seed';
  const newsSource: DataSource = d1News.length ? 'd1' : 'seed';
  const source: DataSource = projectsSource === 'd1' || newsSource === 'd1' ? 'd1' : 'seed';
  const snapshotDate = projects.find((p) => p.snapshotDate)?.snapshotDate || OSS_SEED_SNAPSHOT_DATE;

  return { projects, news, source, projectsSource, newsSource, snapshotDate, degraded };
}

/** 详情页：单项目按 slug 取（D1 优先，种子兜底）。 */
export async function getOssProject(env: CloudflareEnv, slug: string): Promise<OssProjectView | null> {
  const data = await getOssHomeData(env);
  return data.projects.find((p) => p.slug === slug) ?? null;
}

/** D1 active slug 与种子项目并集；用于动态路由与 sitemap。 */
export async function listOssSlugs(env?: CloudflareEnv): Promise<string[]> {
  const slugs = new Set(OSS_PROJECT_SEED.map((p) => p.slug));
  if (env?.DB) {
    try {
      const result = await env.DB.prepare(
        `SELECT slug FROM oss_projects WHERE status = 'active'`,
      ).all<{ slug: string }>();
      if (result.success) {
        for (const row of result.results) slugs.add(row.slug);
      }
    } catch (error) {
      console.warn('[ossStore] failed to list D1 project slugs; using seed slugs', error);
    }
  }
  return Array.from(slugs);
}
