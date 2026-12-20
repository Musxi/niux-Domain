import { readFeedReferenceSite } from './bandConfig';
import { CANDIDATES, originOf, qualifyNews, rankStories, releaseStories, textLocale } from './ossNewsPolicy';
import { localizedNews, readTranslations } from './newsTranslations';
import { shanghaiDate } from '../ossInsights';
import { recentPicks } from '../homeRecommendations';
import { publicContent } from './siteContent';
import { englishProject } from '../ossEnglish';
import {
  OSS_NEWS_SEED,
  OSS_PROJECT_SEED,
  OSS_SEED_SNAPSHOT_DATE,
  type OssNewsItem,
  type OssNewsLocale,
  type OssNewsCitation,
  type OssCategory,
  type OssProject,
  type OssSnapshot,
} from '../ossSeed';
import type { OssStarWeek } from '../ossInsights';

const demo = (env?: CloudflareEnv) => !import.meta.env?.PROD && !env?.DB && env?.ALLOW_OSS_DEMO === 'true';
export type DataSource = 'd1' | 'seed' | 'unavailable';

export interface OssProjectView extends OssProject {
  verifiedRelease?: boolean;
  autoAdvice?: boolean;
  repoDescription?: string;
  starsText: string;
  source: DataSource;
  activityDate?: string;
  snapshotDate: string;
}

export interface OssNewsView extends OssNewsItem {
  originalTitle?: string;
  year: string;
  publishedAt?: string;
  source_kind: DataSource;
}

export interface OssHomeData {
  automaticPicks?: string[];
  edition?: { revision: number; heroTitle?: string; heroSubtitle?: string };
  projects: OssProjectView[];
  news: OssNewsView[];
  source: DataSource;
  projectsSource: DataSource;
  newsSource: DataSource;
  snapshotDate: string;
  starWeeks: OssStarWeek[];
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
  intro: string; view: string; art: string | null; gallery_json: string | null; tags_json: string; env_json: string; cloud: number;
  try_url: string | null; model_url: string | null; status: string; display_order: number;
  category: string | null;
};

type SnapshotRow = {
  coverage_json: string | null;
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

const seedNews = (lang: OssNewsLocale): OssNewsView[] =>
  OSS_NEWS_SEED.filter((item) => item.locale === lang).map((item) => ({
    ...item,
    year: OSS_SEED_SNAPSHOT_DATE.slice(0, 4),
    source_kind: 'seed' as DataSource,
  }));

async function readProjectsFromD1(db: D1Database): Promise<OssProjectView[]> {
  const projectResult = await db.prepare(
    `SELECT slug, name, display_name, desc, headline, repo, repo_url, docs_url, action_label,
            needs, intro, view, art, gallery_json, tags_json, env_json, cloud, try_url, model_url, status, display_order, category
     FROM oss_projects WHERE status = 'active' ORDER BY display_order ASC`,
  ).all<ProjectRow>();

  if (!projectResult.success || !projectResult.results.length) return [];

  // 每个项目取最新一份快照；用相关子查询避免跨项目错配。
  const snapResult = await db.prepare(
    `SELECT s.slug, s.snapshot_date, s.stars, s.forks, s.issues, s.license, s.language,
            s.langs_json, s.weeks_json, s.commits, s.active_weeks, s.peak, s.release_json, s.updated, s.coverage_json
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
    const coverage = parseJson<Record<string,string>>(snapRow?.coverage_json, {});
    const standalone = !row.repo_url.includes('/tree/') && projectResult.results.filter(p =>
      p.repo.toLowerCase() === row.repo.toLowerCase()).length === 1;
    // A monorepo tag belongs to the repository, not each template. A failed refresh
    // can retain an earlier release in D1 but cannot prove it is still current.
    if (!standalone || coverage.releases !== 'ok') snapshot.release = null;
    const gallery = parseJson<string[]>(row.gallery_json, []);
    const name = row.display_name || row.name;
    return {
      activityDate: coverage.activityFrom || snapshotDate,
      verifiedRelease: standalone && coverage.releases === 'ok',
      repoDescription: standalone ? [coverage.repoDescription, ...parseJson<string[]>(coverage.features, [])]
        .filter(Boolean).join(' · ') : undefined,
      slug: row.slug,
      category: (row.category || 'other') as OssCategory,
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
      gallery: standalone && !gallery.length && !row.art ? parseJson<string[]>(coverage.images, []) : gallery,
      order: row.display_order,
      snapshot,
      starsText: formatStars(snapshot.stars),
      source: 'd1' as DataSource,
      snapshotDate,
    };
  });
}

type NewsRow = {
  delivery_id: string; change_seq: number; revision: number; lifecycle: string; locale: string | null;
  delivery_json: string | null; source_names_json: string | null; published_at: string | null;
  headline: number; badge: string | null; opinion: string | null; note: string | null;
};

/** feed 投递字段：列表只带摘要，详情接口按需返回正文与全部引用。 */
interface FeedDelivery {
  extensions?: { language?: unknown; locale?: unknown; passthrough?: boolean; generationMode?: string };
  title?: string;
  url?: string;
  summary?: string;
  publishedAt?: string;
  tags?: string[];
  relatedSlug?: string;
  content?: {
    title?: string;
    summary?: string;
    body?: string;
    seo?: { keywords?: unknown };
  };
  citations?: Array<{ url?: string; label?: string }>;
  clocks?: { publishedAt?: string; capturedAt?: string };
}

const asString = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const normalizeTags = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    const tag = asString(item).replace(/\s+/g, ' ');
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 12) break;
  }
  return out;
};

const normalizeCitations = (value: unknown): OssNewsCitation[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: OssNewsCitation[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const url = asString((item as { url?: unknown }).url);
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    let label = asString((item as { label?: unknown }).label);
    if (!label) {
      try {
        label = new URL(url).hostname;
      } catch {
        continue;
      }
    }
    seen.add(url);
    out.push({ label, url });
    if (out.length >= 10) break;
  }
  return out;
};

const normalizeDelivery = (payload: FeedDelivery) => {
  const content = payload.content && typeof payload.content === 'object' ? payload.content : null;
  const title = asString(content?.title) || asString(payload.title);
  const body = asString(content?.body);
  const summary = asString(content?.summary) || asString(payload.summary);
  const citations = normalizeCitations(payload.citations);
  const publishedAt =
    asString(payload.clocks?.publishedAt) ||
    asString(payload.clocks?.capturedAt) ||
    asString(payload.publishedAt);
  const keywords = normalizeTags(content?.seo?.keywords);
  const tags = normalizeTags(payload.tags);
  return { title, summary, body, publishedAt, tags: tags.length ? tags : keywords, citations };
};

function mapTopic(tags: string[]): OssNewsItem['topic'] {
  const normalized = tags.map((tag) => String(tag).trim().toLowerCase()).filter(Boolean);
  const any = (pattern: RegExp): boolean => normalized.some((tag) => pattern.test(tag));
  if (any(/^(release|releases|update|updates|版本|更新|发布)$/) || any(/\b(release|releases|update|updates)\b/)) return 'updates';
  if (any(/^(ai|llm|model|models|模型|人工智能)$/) || any(/\b(ai|llm|models?)\b/)) return 'ai';
  if (any(/^(community|ecosystem|governance|生态|治理|社区)$/) || any(/\b(community|ecosystem|governance)\b/)) return 'community';
  return 'updates';
}

function newsViewFromRow(row: NewsRow, payload: FeedDelivery, projects: OssProjectView[]): OssNewsView | undefined {
  const n = normalizeDelivery(payload);
  if (!n.title || n.title.length > 360 || row.delivery_id.startsWith('release.') || !/^[\w.:-]{1,128}$/.test(row.delivery_id) || ['.', '..'].includes(row.delivery_id)) return;
  const ext = payload.extensions;
  const raw = Boolean(ext?.passthrough || ext?.generationMode === 'passthrough');
  const origin = originOf(n.title, n.body || n.summary, n.tags, asString(payload.url), n.citations);
  const editorial = row.headline === 1;
  const clean = (value: string) => /^(?:Article URL:|Comments URL:|Comments$|点击查看原文|Read more\b)/i.test(value) ? '' : value;
  const lang = textLocale(n.title, '', ext?.language || ext?.locale);
  if (!lang) return;
  const localized = (text: string) => textLocale(text, '') === lang ? text : '';
  const brief = localized(clean(n.summary));
  const body = localized(clean(n.body));
  const date = new Date(n.publishedAt || row.published_at || '');
  if (!Number.isFinite(date.valueOf()) || date.valueOf() > Date.now() + 3600000) return;
  const published = shanghaiDate(date.valueOf());
  const sources = parseJson<string[]>(row.source_names_json, []);
  return qualifyNews({
    id: row.delivery_id, kind: 'feed', locale: lang, topic: mapTopic(n.tags),
    year: published.slice(0,4), date: published.slice(5).replace('-','.'), publishedAt: published,
    source: origin.source.startsWith('OSCHINA ') ? 'OSCHINA' : origin.source || sources[0] || 'Feed',
    url: origin.url, title: n.title,
    relatedSlug: asString(payload.relatedSlug) || undefined,
    tags: raw ? n.tags.filter(x => !n.citations.some(c => c.label === x)) : n.tags,
    brief: brief || (raw ? body.slice(0,240) : ''), body: body || undefined,
    note: localized(asString(row.note)), opinion: localized(asString(row.opinion)),
    citations: raw || origin.article ? origin.selected : n.citations,
    editorial, badge: asString(row.badge), source_kind: 'd1',
  }, projects, raw);
}

const NEWS_SELECT = `SELECT r.delivery_id, i.change_seq, r.revision, r.lifecycle, i.locale, r.delivery_json,
       r.source_names_json, r.received_at AS published_at, i.headline, i.badge, i.opinion, i.note
  FROM band_feed_inbox i
  JOIN band_feed_revisions r ON r.site_id = i.site_id AND r.seq = i.change_seq
  WHERE i.site_id = ? AND i.news_status = 'pending' AND i.lifecycle != 'withdrawn'
    AND r.lifecycle != 'withdrawn' AND i.delivery_id = r.delivery_id AND r.superseded = 0
    AND r.delivery_json IS NOT NULL`;

export type NewsCandidate = { item: OssNewsView; seq: number };

async function newsRows(db: D1Database, site: string, id?: string) {
  const query = id ? db.prepare(NEWS_SELECT + ' AND i.delivery_id = ? LIMIT 1').bind(site, id)
    : db.prepare(NEWS_SELECT + ' ORDER BY i.change_seq DESC LIMIT ?').bind(site, CANDIDATES);
  const result = await query.all<NewsRow>();
  if (!result.success) throw new Error('Feed news read failed');
  return result.results;
}

type Exclusions = { language:number; source:number; other:number };
function selectCandidates(rows: NewsRow[], projects: OssProjectView[], excluded?:Exclusions): NewsCandidate[] {
  const results: NewsCandidate[] = [];
  for (const row of rows) {
    const payload = parseJson<FeedDelivery | null>(row.delivery_json, null);
    const item = payload && newsViewFromRow(row, payload, projects);
    if (item) results.push({item, seq: row.change_seq});
    else if (excluded && payload) {
      const n = normalizeDelivery(payload);
      if (!textLocale(n.title,'',payload.extensions?.language || payload.extensions?.locale)) excluded.language++;
      else if (!originOf(n.title,n.body || n.summary,n.tags,asString(payload.url),n.citations).url) excluded.source++;
      else excluded.other++;
    } else if (excluded) excluded.other++;
  }
  return results;
}

export async function translationCandidates(env: CloudflareEnv) {
  if (!env.DB) throw new Error('D1 unavailable');
  const site = await readFeedReferenceSite(env);
  const [rows, projects] = await Promise.all([newsRows(env.DB, site), readProjectsFromD1(env.DB)]);
  const excluded = {language:0,source:0,other:0};
  return {site, candidates: selectCandidates(rows, projects, excluded), received:rows.length,excluded};
}

async function readNewsFromD1(env: CloudflareEnv, site: string, id?: string) {
  const db = env.DB!;
  const [rows, translations] = await Promise.all([newsRows(db,site,id), env.NIUX_NEWS_TRANSLATION_READ === 'false' ? new Map() : readTranslations(db,site)]);
  return {rows, translations};
}

export async function getOssNewsDetail(env: CloudflareEnv, id: string, lang: OssNewsLocale): Promise<OssNewsView | null> {
  if (!env.DB && !demo(env)) throw new Error("Feed database unavailable");
  if (env.DB) {
    if (id.startsWith('release.')) {
      const data = await getOssHomeData(env, lang);
      return releaseStories(data.projects,lang).find(n => n.id === id) ?? null;
    }
    const [feed, projects] = await Promise.all([
      readFeedReferenceSite(env).then(site => readNewsFromD1(env, site, id)),
      readProjectsFromD1(env.DB),
    ]);
    const [candidate] = selectCandidates(feed.rows, projects);
    return candidate ? localizedNews(candidate, feed.translations, lang) ?? null : null;
  }
  const seedMatch = demo(env) && OSS_NEWS_SEED.find((item) => item.id === id && item.locale === lang);
  return seedMatch
    ? { ...seedMatch, year: OSS_SEED_SNAPSHOT_DATE.slice(0,4), source_kind: 'seed' as DataSource }
    : null;
}

async function readStarWeeksFromD1(db: D1Database): Promise<OssStarWeek[]> {
  const result = await db.prepare(
    `SELECT slug, week_start, stars_added FROM oss_star_weeks ORDER BY week_start ASC, slug ASC`,
  ).all<{ slug: string; week_start: number; stars_added: number }>();
  if (!result.success) {
    throw new Error(`oss_star_weeks query failed: ${result.error || 'unknown error'}`);
  }
  return result.results.map((row) => ({ slug: row.slug, weekStart: Number(row.week_start), starsAdded: Number(row.stars_added) }));
}

export async function getOssHomeData(env: CloudflareEnv, lang: OssNewsLocale = 'zh'): Promise<OssHomeData> {
  let d1Projects: OssProjectView[] = [];
  let feed: Awaited<ReturnType<typeof readNewsFromD1>> | undefined;
  let d1StarWeeks: OssStarWeek[] = [];
  const preview = demo(env);
  let projectsSource: DataSource = preview ? 'seed' : 'unavailable';
  let newsSource: DataSource = projectsSource;
  let degraded: string | undefined;
  const unavailable = lang === 'en' ? 'Some data is temporarily unavailable.' : '部分内容暂时不可用';
  if (!env.DB && !preview) degraded = unavailable;

  if (env.DB) {
    const [catalog, headlines, stars] = await Promise.allSettled([
      readProjectsFromD1(env.DB),
      readFeedReferenceSite(env).then(site => readNewsFromD1(env, site)),
      readStarWeeksFromD1(env.DB),
    ]);
    if (catalog.status === 'fulfilled') { d1Projects = catalog.value; projectsSource = 'd1'; }
    if (headlines.status === 'fulfilled') { feed = headlines.value; newsSource = 'd1'; }
    if (stars.status === 'fulfilled') d1StarWeeks = stars.value;
    for (const result of [catalog, headlines, stars]) {
      if (result.status === 'rejected') {
        degraded = unavailable;
        console.warn('[ossStore] D1 read failed', result.reason);
      }
    }
  }

  const catalog = preview ? seedProjects() : d1Projects;
  const content = await publicContent(env);
  const overrides = new Map(content?.projects.map(row => [row.slug, row]));
  const projects = catalog.map(original => {
    const project: OssProjectView = { ...(lang === 'en' ? englishProject(original) : original) };
    if (project.repoDescription && !project.lead?.trim()) project.lead = project.repoDescription;
    if (!project.view?.trim()) {
      project.autoAdvice = !overrides.get(project.slug)?.[lang]?.view?.trim();
      const tag = !project.repoUrl.includes('/tree/') && project.snapshot.release?.tag;
      const compute = project.env.includes('算力');
      project.view = lang === 'en'
        ? compute ? 'Run a sample workload and measure memory use before choosing hardware.'
          : tag ? 'Test ' + tag + ' with a copy of your data and verify rollback before upgrading.'
            : 'Pin a commit and verify the installation steps before deploying.'
        : compute ? '先用一份样本测量内存和显存占用，再决定用什么设备跑。'
          : tag ? '升级到 ' + tag + ' 前，先用数据副本试跑，确认可以回退。'
            : '先固定一次提交，按安装说明跑通后再部署。';
    }
    const row = overrides.get(project.slug);
    if (!row) return project;
    const { zh, en, ...common } = row;
    return { ...project, ...common, ...(common.art && !common.gallery ? { gallery: [] } : {}),
      ...(lang === 'en' ? en : zh) };
  });
  const stories = feed ? selectCandidates(feed.rows, projects)
    .map(candidate => localizedNews(candidate, feed.translations, lang))
    .filter((item): item is OssNewsView => !!item) : [];
  const news = preview ? seedNews(lang) : rankStories([...stories, ...releaseStories(projects,lang)]);
  const source = projectsSource === 'd1' || newsSource === 'd1' ? 'd1' : projectsSource;
  const snapshotDate = projects.map(p => p.snapshotDate).filter(Boolean).sort().at(-1) || '—';
  return {
    projects, news, source, projectsSource, newsSource, snapshotDate,
    automaticPicks: content?.picks ?? (projectsSource === 'd1' ? recentPicks(projects, news) : undefined),
    edition: content && { revision: content.revision,
      heroTitle: content[lang].heroTitle, heroSubtitle: content[lang].heroSubtitle },
    starWeeks: projectsSource === 'd1' ? d1StarWeeks : [], degraded,
  };
}

/** 详情页：单项目按 slug 取（按当前目录选择）。 */
export async function getOssProject(env: CloudflareEnv, slug: string, lang: OssNewsLocale = 'zh'): Promise<OssProjectView | null> {
  const data = await getOssHomeData(env, lang);
  return data.projects.find((p) => p.slug === slug) ?? null;
}

/** 动态路由与 sitemap 只能索引在架项目。 */
export async function listOssSlugs(env?: CloudflareEnv): Promise<string[]> {
  const slugs = new Set(demo(env) ? OSS_PROJECT_SEED.map((p) => p.slug) : []);
  if (env?.DB) {
    try {
      const result = await env.DB.prepare(
        `SELECT slug FROM oss_projects WHERE status = 'active'`,
      ).all<{ slug: string }>();
      if (result.success) {
        for (const row of result.results) slugs.add(row.slug);
      }
    } catch (error) {
      console.warn('[ossStore] failed to list D1 project slugs', error);
    }
  }
  return Array.from(slugs);
}

export type { OssNewsLocale };
