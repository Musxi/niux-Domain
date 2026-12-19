/**
 * OSS growth insights: 8 complete weekly star buckets (4 recent vs prior 4).
 * Only real GitHub stargazers/history rows enter rankings; seed snapshots never do.
 * Small samples stay visible with an explicit status instead of a fabricated rate.
 */
import type { OssCategory } from './ossSeed';
import { typeLabel, type TerminalLang } from './ossOverview';

export const OSS_CATEGORIES: OssCategory[] = ['cloud', 'selfhost', 'ai', 'dev', 'other'];
const WEEK_SECONDS = 7 * 24 * 60 * 60;
const WEEK_MS = WEEK_SECONDS * 1000;
export const GROWTH_WEEKS = 4;
export const MIN_PROJECT_PREV_STARS = 20;
export const MIN_CATEGORY_PROJECTS = 3;
export const MIN_CATEGORY_PREV_STARS = 100;

export interface OssStarWeek {
  slug: string;
  weekStart: number;
  starsAdded: number;
}

export type InsightStatus = 'ok' | 'insufficient_history' | 'small_base' | 'insufficient_sample' | 'no_data';

export interface OssProjectGrowth {
  slug: string;
  name: string;
  category: OssCategory;
  recent4w: number;
  prev4w: number;
  delta: number;
  rate: number | null;
  weeksCovered: number;
  status: InsightStatus;
}

export interface OssCategoryInsight {
  key: OssCategory;
  label: string;
  recent4w: number;
  prev4w: number;
  delta: number;
  rate: number | null;
  projects: number;
  contributingProjects: number;
  eligibleProjects: number;
  status: InsightStatus;
}

export interface OssInsights {
  generatedAt: string;
  window: { weeks: number; asOfWeek: number | null; recentStartWeek: number | null; prevStartWeek: number | null };
  coverage: { activeProjects: number; projectsWithRecentData: number; categoriesWithGrowth: number; source: 'd1' | 'none' };
  categories: OssCategoryInsight[];
  projectGrowth: OssProjectGrowth[];
}

export interface InsightProject {
  slug: string;
  name?: string;
  description?: string;
  category?: string;
  snapshot?: { updated?: string; release?: { tag: string; date: string } | null };
}

export interface InsightNews {
  kind?: 'release' | 'feed';
  year?: string;
  date?: string;
  publishedAt?: string | null;
  source?: string;
  title?: string;
  url?: string;
  relatedSlug?: string;
  brief?: string;
  opinion?: string;
  headline?: boolean;
  badge?: string;
}

export interface OssTodayItem {
  kind: 'headline' | 'update' | 'release';
  index: number;
  slug: string;
  projectName: string;
  title: string;
  source: string;
  date: string;
  badge: string;
  url: string;
  brief: string;
  opinion: string;
}

export interface OssToday {
  date: string;
  items: OssTodayItem[];
  headlines: OssTodayItem[];
  updates: OssTodayItem[];
  releases: OssTodayItem[];
}

const asCategory = (value: unknown): OssCategory =>
  OSS_CATEGORIES.includes(value as OssCategory) ? (value as OssCategory) : 'other';

export function projectCategory(project: Pick<InsightProject, 'category'>): OssCategory {
  return asCategory(project.category);
}

export function newsIsoDate(item: Pick<InsightNews, 'year' | 'date' | 'publishedAt'>): string {
  const published = typeof item.publishedAt === 'string' ? item.publishedAt.trim() : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(published)) return published;
  if (published) {
    const parsed = Date.parse(published);
    if (Number.isFinite(parsed)) return shanghaiDate(parsed);
  }
  const year = typeof item.year === 'string' ? item.year.slice(0, 4) : '';
  const date = typeof item.date === 'string' ? item.date.replace(/\./g, '-') : '';
  return /^\d{4}$/.test(year) && /^\d{2}-\d{2}$/.test(date) ? `${year}-${date}` : '';
}

export function shanghaiDate(nowMs = Date.now()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(nowMs));
  const get = (type: string) => parts.find((part) => part.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function formatRate(rate: number | null): string {
  if (rate === null || !Number.isFinite(rate)) return '—';
  const pct = rate * 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(pct >= 100 || pct <= -100 ? 0 : 1)}%`;
}

function isValidWeek(row: OssStarWeek): boolean {
  return Number.isFinite(row.weekStart) && row.weekStart > 0 && Number.isFinite(row.starsAdded) && row.starsAdded >= 0 && !!row.slug;
}

export function buildOssInsights(
  projects: InsightProject[],
  starWeeks: OssStarWeek[],
  nowMs = Date.now(),
  lang: TerminalLang = 'zh',
): OssInsights {
  const valid = starWeeks.filter((row) => isValidWeek(row) && row.weekStart * 1000 + WEEK_MS <= nowMs);
  const asOfWeek = valid.length ? Math.max(...valid.map((row) => row.weekStart)) : null;

  const recentStart = asOfWeek === null ? null : asOfWeek - (GROWTH_WEEKS - 1) * WEEK_SECONDS;
  const prevStart = asOfWeek === null ? null : asOfWeek - (GROWTH_WEEKS * 2 - 1) * WEEK_SECONDS;

  const bySlug = new Map<string, Map<number, number>>();
  for (const row of valid) {
    const week = bySlug.get(row.slug) || new Map<number, number>();
    week.set(row.weekStart, row.starsAdded);
    bySlug.set(row.slug, week);
  }

  const projectGrowth: OssProjectGrowth[] = projects.map((project) => {
    const category = projectCategory(project);
    const weeks = bySlug.get(project.slug) || new Map<number, number>();
    let recent4w = 0;
    let prev4w = 0;
    let covered = 0;
    if (recentStart !== null && prevStart !== null) {
      for (let i = 0; i < GROWTH_WEEKS; i += 1) {
        const recentWeek = recentStart + i * WEEK_SECONDS;
        if (weeks.has(recentWeek)) { recent4w += weeks.get(recentWeek) || 0; covered += 1; }
        const prevWeek = prevStart + i * WEEK_SECONDS;
        if (weeks.has(prevWeek)) { prev4w += weeks.get(prevWeek) || 0; covered += 1; }
      }
    }
    const delta = recent4w - prev4w;
    let status: InsightStatus = 'no_data';
    let rate: number | null = null;
    if (covered > 0) {
      if (covered < GROWTH_WEEKS * 2) status = 'insufficient_history';
      else if (prev4w < MIN_PROJECT_PREV_STARS) status = 'small_base';
      else { status = 'ok'; rate = delta / prev4w; }
    }
    return {
      slug: project.slug,
      name: project.name || project.slug,
      category,
      recent4w,
      prev4w,
      delta,
      rate,
      weeksCovered: covered,
      status,
    };
  });

  const categories: OssCategoryInsight[] = OSS_CATEGORIES.map((key) => {
    const members = projectGrowth.filter((item) => item.category === key);
    const withRecent = members.filter((item) => item.weeksCovered >= GROWTH_WEEKS && item.status !== 'no_data');
    const historyComplete = members.filter((item) => item.weeksCovered === GROWTH_WEEKS * 2);
    const recent4w = historyComplete.reduce((sum, item) => sum + item.recent4w, 0);
    const prev4w = historyComplete.reduce((sum, item) => sum + item.prev4w, 0);
    const delta = recent4w - prev4w;
    let status: InsightStatus = 'no_data';
    let rate: number | null = null;
    if (members.some((item) => item.weeksCovered > 0)) {
      if (historyComplete.length < MIN_CATEGORY_PROJECTS) status = 'insufficient_sample';
      else if (prev4w < MIN_CATEGORY_PREV_STARS) status = 'insufficient_sample';
      else { status = 'ok'; rate = delta / prev4w; }
    }
    if (key === 'other' && status === 'ok') { status = 'insufficient_sample'; rate = null; }
    return {
      key,
      label: typeLabel(key, lang),
      recent4w,
      prev4w,
      delta,
      rate,
      projects: members.length,
      contributingProjects: withRecent.length,
      eligibleProjects: historyComplete.length,
      status,
    };
  });

  const projectsWithRecentData = projectGrowth.filter((item) => item.weeksCovered > 0).length;
  return {
    generatedAt: new Date(nowMs).toISOString(),
    window: { weeks: GROWTH_WEEKS, asOfWeek, recentStartWeek: recentStart, prevStartWeek: prevStart },
    coverage: {
      activeProjects: projects.length,
      projectsWithRecentData,
      categoriesWithGrowth: categories.filter((item) => item.status === 'ok').length,
      source: asOfWeek === null ? 'none' : 'd1',
    },
    categories,
    projectGrowth,
  };
}

function buildOssDigest(projects: InsightProject[], news: InsightNews[], date: string): OssToday {
  const projectOf = (slug?: string) => slug ? projects.find((project) => project.slug === slug) : undefined;
  const items: OssTodayItem[] = [];
  news.forEach((item, index) => {
    if (newsIsoDate(item) !== date || !item.title) return;
    const project = projectOf(item.relatedSlug);
    items.push({
      kind: item.kind === 'release' ? 'release' : item.headline ? 'headline' : 'update',
      index,
      slug: item.relatedSlug || '',
      projectName: project?.name || '',
      title: item.title,
      source: item.source || '',
      date: item.date || date.slice(5).replace('-', '.'),
      badge: item.badge || '',
      url: item.url || '#',
      brief: item.brief || '',
      opinion: item.opinion || '',
    });
  });
  for (const project of projects) {
    const release = project.snapshot?.release;
    if (release?.date === date && !news.some(n => n.kind === 'release' && n.relatedSlug === project.slug && newsIsoDate(n) === date)) {
      items.push({
        kind: 'release', index: -1, slug: project.slug, projectName: project.name || '',
        title: `${project.name || project.slug} ${release.tag}`, source: 'Release', date: release.date,
        badge: '', url: '', brief: project.description || '', opinion: '',
      });
    }
  }
  return {
    date,
    items,
    headlines: items.filter((item) => item.kind === 'headline'),
    updates: items.filter((item) => item.kind === 'update'),
    releases: items.filter((item) => item.kind === 'release'),
  };
}

export function buildOssToday(projects: InsightProject[], news: InsightNews[], nowMs = Date.now()): OssToday {
  return buildOssDigest(projects, news, shanghaiDate(nowMs));
}

/** Most recent non-today digest, used only when today has no items (explicitly labelled as not today). */
export function buildOssRecent(projects: InsightProject[], news: InsightNews[], nowMs = Date.now()): OssToday | null {
  const today = shanghaiDate(nowMs);
  const dates = new Set<string>();
  for (const item of news) {
    const date = newsIsoDate(item);
    if (date && date < today) dates.add(date);
  }
  for (const project of projects) {
    const date = project.snapshot?.release?.date;
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date < today) dates.add(date);
  }
  const latest = Array.from(dates).sort().pop();
  if (!latest) return null;
  const digest = buildOssDigest(projects, news, latest);
  return digest.items.length ? digest : null;
}
