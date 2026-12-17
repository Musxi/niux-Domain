/** v5 客户端共享数据结构与工具：只读 #nx-home-data，不写死任何项目或新闻。 */

export interface V5Art {
  src: string;
  isExternal: boolean;
  caption: string;
  fallbackTitle: string;
  fallbackRepo: string;
  fallbackLanguage: string;
}

export interface V5LangShare { name: string; pct: number }

export interface V5CategoryInsight {
  key: string; label: string; recent4w: number; prev4w: number; delta: number;
  rate: number | null; projects: number; contributingProjects: number; eligibleProjects: number; status: string;
}

export interface V5ProjectGrowth {
  slug: string; name: string; category: string; recent4w: number; prev4w: number;
  delta: number; rate: number | null; weeksCovered: number; status: string;
}

export interface V5Insights {
  generatedAt: string;
  window: { weeks: number; asOfWeek: number | null; recentStartWeek: number | null; prevStartWeek: number | null };
  coverage: { activeProjects: number; projectsWithRecentData: number; categoriesWithGrowth: number; source: string };
  categories: V5CategoryInsight[];
  projectGrowth: V5ProjectGrowth[];
}

export interface V5TodayItem {
  kind: 'headline' | 'update' | 'release'; index: number; slug: string; projectName: string;
  title: string; source: string; date: string; badge: string; url: string;
}

export interface V5Today {
  date: string; items: V5TodayItem[]; headlines: V5TodayItem[];
  updates: V5TodayItem[]; releases: V5TodayItem[];
}

export interface V5Project {
  slug: string; name: string; desc: string; headline: string; lead: string; view: string; category?: string;
  repo: string; tags: string[]; env: string[]; types: string[]; typeLabels: string[];
  art: V5Art; gallery: V5Art[]; repoUrl: string; docsUrl: string;
  action: string; needs: string; cloud: boolean; tryUrl: string; modelUrl: string;
  stars: number; starsText: string; forks: number; issues: number; license: string;
  language: string; langs: V5LangShare[]; weeks: number[]; commits: number;
  activeWeeks: number; peak: number; release: { tag: string; date: string } | null;
  updated: string; snapshotDate: string; source: string; updateSummary: string;
}

export interface V5News {
  topic: string; year: string; date: string; isoDate?: string; source: string; title: string; url: string;
  relatedSlug: string; brief: string; note: string; opinion: string;
  editorial: boolean; headline: boolean; badge: string; source_kind: string;
}

export interface V5Overview {
  trends: Record<string, { key: string; label: string; count: number; weeks: number[]; commits: number }>;
  ranking: Array<{ slug: string; name: string; commits: number; stars: number; language: string }>;
  eco: { weekly: number[]; langs: V5LangShare[]; envs: Array<{ name: string; count: number }>; totalCommits: number };
}

export interface V5Data {
  projects: V5Project[];
  news: V5News[];
  overview: V5Overview;
  insights?: V5Insights;
  today?: V5Today;
  snapshotDate: string;
  source: string;
  projectsSource: string;
  newsSource: string;
  degraded?: string;
  lang: string;
}

export function v5Data(): V5Data | null {
  const node = document.getElementById('nx-home-data');
  if (!node?.textContent) return null;
  try {
    return JSON.parse(node.textContent) as V5Data;
  } catch (error) {
    console.warn('[terminalV5] invalid client data', error);
    return null;
  }
}

export type NxShell = {
  pushDrawer: (entry: { kind: 'project' | 'news' | 'saved' | 'search'; context: string; title: string; body: string; wide?: boolean }) => void;
  closeDrawer: () => void;
  openLightbox: (src: string, alt: string) => void;
  escapeHtml: (value: string) => string;
  isSaved: (slug: string) => boolean;
  toggleSaved: (slug: string) => boolean;
};

export function shell(): NxShell | null {
  return (window as Window & { NX_V5?: NxShell }).NX_V5 || null;
}

export const esc = (value: unknown): string => String(value ?? '')
  .replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] || char);

export const fmtNum = (value: number): number | string => Number(value || 0).toLocaleString('en-US');

export function spark(weeks: number[], cls = 'miniSpark'): string {
  const max = Math.max(1, ...weeks);
  return `<span class="${cls}" aria-hidden="true">${weeks.map((v) => `<i style="height:${Math.max(6, Math.round((v / max) * 100))}%"></i>`).join('')}</span>`;
}

export function langBar(langs: V5LangShare[], cls = 'langBar'): string {
  return `<span class="${cls}" aria-hidden="true">${langs.map((l) => `<i style="width:${l.pct}%"></i>`).join('')}</span>`;
}

export function trendSvg(weeks: number[]): string {
  const width = 520, height = 160, pad = 8;
  const max = Math.max(1, ...weeks);
  const step = (width - pad * 2) / Math.max(1, weeks.length - 1);
  const points = weeks.map((v, i) => [pad + i * step, height - pad - (v / max) * (height - pad * 2)]);
  const line = points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const area = `${line} L ${(pad + (weeks.length - 1) * step).toFixed(1)} ${height - pad} L ${pad} ${height - pad} Z`;
  return `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="52-week commit trend"><path d="${area}" fill="var(--accent)" opacity=".2"/><path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/></svg>`;
}
