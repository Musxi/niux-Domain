/** 开源头条与项目库共用的纯筛选模型：SSR 与客户端保持同一套单选项语义。 */

export type NewsTab = 'headlines' | 'updates';

export interface NewsFilterState {
  tab: NewsTab;
  tag: string;
  env: string;
  type: string;
  lang: string;
  source: string;
  project: string;
}

export const NEWS_TYPE_KEYS = ['cloud', 'selfhost', 'ai', 'dev'] as const;

export interface NewsFilterProject {
  slug: string;
  env: string[];
  types: string[];
  language: string;
}

export interface NewsFilterItem {
  isoDate?: string;
  kind?: 'release' | 'feed';
  headline?: boolean;
  tags?: string[];
  source: string;
  relatedSlug?: string;
  date: string;
}

export interface NewsFilterOptions {
  tags: string[];
  envs: string[];
  types: string[];
  langs: string[];
  sources: string[];
}

const unique = <T,>(list: T[]): T[] => Array.from(new Set(list));

export function initialNewsTab(items: readonly NewsFilterItem[], requested: string | null): NewsTab {
  const curated = items.filter(item => item.headline).length;
  if (!curated || requested === 'updates') return 'updates';
  if (requested === 'headlines' || curated === items.length) return 'headlines';
  return curated >= 3 && items.some(n => n.headline && n.kind !== 'release') ? 'headlines' : 'updates';
}

export function defaultNewsFilterState(): NewsFilterState {
  return { tab: 'headlines', tag: '', env: '', type: '', lang: '', source: '', project: '' };
}

export function newsFilterOptions(
  news: NewsFilterItem[],
  projects: NewsFilterProject[],
): NewsFilterOptions {
  const tagCount = new Map<string, number>();
  for (const item of news) {
    for (const tag of item.tags || []) {
      const clean = String(tag || '').trim();
      if (!clean) continue;
      tagCount.set(clean, (tagCount.get(clean) || 0) + 1);
    }
  }
  const tags = Array.from(tagCount.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tag]) => tag);
  return {
    tags,
    envs: unique(projects.flatMap((p) => p.env)),
    types: [...NEWS_TYPE_KEYS],
    langs: unique(projects.map((p) => p.language).filter(Boolean)),
    sources: unique(news.map((n) => n.source).filter(Boolean)),
  };
}

export function sanitizeNewsFilterState(
  input: NewsFilterState,
  options: NewsFilterOptions,
  projectSlugs: string[],
): NewsFilterState {
  return {
    tab: input.tab === 'updates' ? 'updates' : 'headlines',
    tag: options.tags.includes(input.tag) ? input.tag : '',
    env: options.envs.includes(input.env) ? input.env : '',
    type: options.types.includes(input.type) ? input.type : '',
    lang: options.langs.includes(input.lang) ? input.lang : '',
    source: options.sources.includes(input.source) ? input.source : '',
    project: projectSlugs.includes(input.project) ? input.project : '',
  };
}

export function hasNewsDims(state: Pick<NewsFilterState, 'env' | 'type' | 'lang'>): boolean {
  return Boolean(state.env || state.type || state.lang);
}

export function newsFilterActive(state: NewsFilterState): boolean {
  return Boolean(state.tag || state.env || state.type || state.lang || state.source || state.project);
}

export function matchesNewsFilter(
  item: NewsFilterItem,
  project: NewsFilterProject | undefined,
  state: Pick<NewsFilterState, 'tag' | 'env' | 'type' | 'lang' | 'source' | 'project'>,
): boolean {
  if (state.tag && !(item.tags || []).includes(state.tag)) return false;
  if (state.source && item.source !== state.source) return false;
  if (state.project && item.relatedSlug !== state.project) return false;
  if (!hasNewsDims(state)) return true;
  if (!project) return false;
  if (state.env && !project.env.includes(state.env)) return false;
  if (state.type && !project.types.includes(state.type)) return false;
  if (state.lang && project.language !== state.lang) return false;
  return true;
}

export function filterNewsItems<T extends NewsFilterItem>(
  items: T[],
  projects: NewsFilterProject[],
  state: Pick<NewsFilterState, 'tab' | 'tag' | 'env' | 'type' | 'lang' | 'source' | 'project'>,
): T[] {
  const bySlug = new Map(projects.map((p) => [p.slug, p]));
  return items
    .filter((item) => (state.tab === 'updates' ? true : Boolean(item.headline)))
    .filter((item) => matchesNewsFilter(item, bySlug.get(item.relatedSlug || ''), state))
    .sort((a, b) => (b.isoDate || b.date).localeCompare(a.isoDate || a.date));
}
