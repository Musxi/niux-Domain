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

export interface V5ProjectUpdate {
  kind: string; label: string; text: string; date: string; full: string;
}

export interface V5Project {
  repoDescription?: string;
  slug: string; order: number; name: string; desc: string; headline: string; lead: string; view: string; autoAdvice?: boolean; category?: string;
  repo: string; tags: string[]; env: string[]; types: string[]; typeLabels: string[];
  art: V5Art; gallery: V5Art[]; repoUrl: string; docsUrl: string;
  action: string; needs: string; cloud: boolean; tryUrl: string; modelUrl: string;
  stars: number; starsText: string; forks: number; issues: number; license: string;
  language: string; langs: V5LangShare[]; weeks: number[]; commits: number;
  activeWeeks: number; peak: number; release: { tag: string; date: string } | null;
  updated: string; snapshotDate: string; source: string; updateSummary: string;
  projectUpdate?: V5ProjectUpdate;
}

export interface V5NewsCitation { label: string; url: string }

export interface V5NewsDetail extends V5News {
  originalTitle?: string;
  body?: string;
  citations?: V5NewsCitation[];
}

export interface V5News {
  kind?: 'release' | 'feed'; translatedFrom?: 'zh' | 'en';
  id: string; locale: string; tags: string[];
  topic: string; year: string; date: string; isoDate?: string; source: string; title: string; url: string;
  relatedSlug: string; brief: string; note: string; opinion: string;
  editorial: boolean; headline: boolean; badge: string; source_kind: string;
}

export interface V5Overview {
  trends: Record<string, { key: string; label: string; count: number; weeks: number[]; commits: number }>;
  ranking: Array<{ slug: string; name: string; commits: number; stars: number; language: string }>;
  eco: { weekly: number[]; langs: V5LangShare[]; envs: Array<{ name: string; count: number }>; totalCommits: number; repositories:number; validWeeks:number; validLanguages:number; weekEnd:string };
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

let fetchedData: V5Data | null = null;
export function setSearchData(data: V5Data) { fetchedData = data; }

export function envLabel(value: string, lang: string) {
  if (lang !== 'en') return value;
  return value === '本地部署' ? 'Local' : value === '算力' ? 'Compute' : value;
}

/** The header link is server-rendered, but filtering updates the current URL in place. */
export function syncLanguageLink(params: URLSearchParams, newsTab?: string) {
  const anchor = document.querySelector<HTMLAnchorElement>('[data-nx-language]');
  if (!anchor) return;
  const link = new URL(anchor.href);
  link.search = params.toString();
  if (newsTab) {
    link.searchParams.set('tab', newsTab);
    const tag = link.searchParams.get('tag');
    if (tag === '版本发布' || tag === 'Release') link.searchParams.set('tag', tag === 'Release' ? '版本发布' : 'Release');
  }
  anchor.href = link.href;
}

export function libraryHref(slug: string, lang: string) {
  return (lang === 'en' ? '/en' : '') + '/projects?project=' + encodeURIComponent(slug);
}

export function v5Data(): V5Data | null {
  const node = document.getElementById('nx-home-data');
  if (!node?.textContent) return fetchedData;
  try {
    return JSON.parse(node.textContent) as V5Data;
  } catch (error) {
    console.warn('[terminalV5] invalid client data', error);
    return null;
  }
}

export type NxShell = {
  pushDrawer: (entry: { key?: string; kind: 'project' | 'news' | 'saved' | 'search'; context: string; title: string; body: string; wide?: boolean; after?: (body: HTMLElement) => void; onClose?: () => void }) => void;
  closeDrawer: () => void;
  openLightbox: (src: string, alt: string) => void;
  escapeHtml: (value: string) => string;
  syncSavedUi: () => void;
  isSaved: (slug: string) => boolean;
  toggleSaved: (slug: string) => boolean;
};

export function shell(): NxShell | null {
  return (window as Window & { NX_V5?: NxShell }).NX_V5 || null;
}

export const esc = (value: unknown): string => String(value ?? '')
  .replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] || char);

export const fmtNum = (value: number): string => Number(value || 0).toLocaleString('en-US');

export const fmtStars = (value: number): string => {
  const n = Number(value || 0);
  if (n < 1000) return String(n);
  const k = n / 1000;
  return `${k >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`;
};

export const icon = (id: string, cls = ''): string =>
  `<svg class="nx-ico${cls ? ` ${cls}` : ''}" aria-hidden="true"><use href="#nx-${id}"></use></svg>`;

export const unique = <T,>(list: T[]): T[] => Array.from(new Set(list));

export function spark(weeks: number[], cls = 'miniSpark'): string {
  const max = Math.max(1, ...weeks);
  return `<span class="${cls}" aria-hidden="true">${weeks.map((v) => `<i style="height:${Math.max(0, Math.round((v / max) * 100))}%"></i>`).join('')}</span>`;
}

export const sparkHtml = spark;

export function langBar(langs: V5LangShare[], cls = 'langBar'): string {
  return `<span class="${cls}" aria-hidden="true">${langs.map((l) => `<i style="width:${Math.max(0, Math.min(100, Number(l.pct) || 0))}%"></i>`).join('')}</span>`;
}

export const langBarHtml = langBar;

export function langLegendHtml(langs: V5LangShare[]): string {
  return `<div class="langLegend">${langs.map((l) => `<span><i class="langDot"></i>${esc(l.name)} <b>${Number(l.pct) || 0}%</b></span>`).join('')}</div>`;
}

export function resolveArt(p: Pick<V5Project, 'art' | 'gallery'>): { src: string; isExternal: boolean; caption: string } {
  const first = p.gallery?.[0];
  if (first?.src) return { src: first.src, isExternal: !!first.isExternal, caption: first.caption || '' };
  if (p.art?.src) return { src: p.art.src, isExternal: !!p.art.isExternal, caption: p.art.caption || '' };
  return { src: '', isExternal: false, caption: '' };
}

export function projectUpdateOf(p: Pick<V5Project, 'projectUpdate' | 'updateSummary'>): V5ProjectUpdate {
  if (p.projectUpdate) return p.projectUpdate;
  return { kind: 'snapshot', label: '快照', text: '仓库活跃快照', date: '', full: p.updateSummary || '' };
}

export function storySource(n: V5News) {
  const kind = n.translatedFrom ? (n.locale === 'en' ? 'Machine translation' : '机器翻译')
    : !n.brief && !n.headline ? (n.locale === 'en' ? 'Brief' : '简讯') : '';
  return kind ? n.source + ' · ' + kind : n.source;
}

export function relatedNewsFor(data: Pick<V5Data, 'news'>, slug: string): Array<V5News & { index: number }> {
  const seen = new Set<string>();
  const out: Array<V5News & { index: number }> = [];
  data.news.forEach((n, index) => {
    if (n.relatedSlug !== slug) return;
    const key = `${n.source}|${n.date}|${n.title}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ...n, index });
  });
  return out;
}

export function newsProjectHref(slug: string, lang: string): string {
  return `${lang === 'en' ? '/en/news' : '/news'}?tab=updates&project=${encodeURIComponent(slug)}#feedTitle`;
}

export function typeLabelOf(data: Pick<V5Data, 'overview'>, key: string): string {
  return data.overview.trends[key]?.label || key;
}

export function ecoBarsSvg(weekly: number[], lang = 'zh', cutoff = ''): string {
  const w = 400, h = 84, n = Math.max(1, weekly.length), max = Math.max(1, ...weekly), gap = 2, bw = (w - gap * (n - 1)) / n;
  const bars = weekly.map((v, i) => {
    const end = new Date(cutoff);
    const week = Number.isFinite(end.getTime()) ? new Date(end.getTime() - (end.getUTCDay() + 7 * (n-1-i)) * 86400000).toISOString().slice(0,10) : String(i+1);
    const label = week + ' · ' + v + (lang === 'en' ? ' commits' : ' 次提交');
    const bh = Math.max(2, (Number(v || 0) / max) * (h - 8));
    return `<rect x="${(i * (bw + gap)).toFixed(1)}" y="${(h - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="1" fill="var(--accent)" opacity="${i >= n - 13 ? '.92' : '.42'}" tabindex="0" aria-label="${label}"><title>${label}</title></rect>`;
  }).join('');
  const label = lang === 'en' ? '52-week commit bars' : '全库 52 周提交柱图';
  return `<svg class="ecoBars" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="${label}">${bars}</svg>`;
}

let chartSeq = 0;
const chartPrefix = Math.random().toString(36).slice(2, 7);

export function trendSvg(weeks: number[], lang = 'zh'): string {
  if (!weeks.length) return '';
  const w = 520, h = 160, pad = 8, max = Math.max(1, ...weeks);
  const step = (w - pad * 2) / Math.max(1, weeks.length - 1);
  const pts = weeks.map((v, i) => [pad + i * step, h - pad - (Number(v || 0) / max) * (h - pad * 2)]);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const area = `${line} L ${(pad + (weeks.length - 1) * step).toFixed(1)} ${h - pad} L ${pad} ${h - pad} Z`;
  const grid = [0.25, 0.5, 0.75].map((f) => `<line x1="${pad}" x2="${w - pad}" y1="${(h * f).toFixed(1)}" y2="${(h * f).toFixed(1)}" stroke="currentColor" stroke-opacity=".12" stroke-dasharray="3 5"/>`).join('');
  const peakIdx = Math.max(0, weeks.indexOf(max));
  const gid = `nx-trend-fill-${chartPrefix}-${++chartSeq}`;
  const label = lang === 'en' ? `${weeks.length}-week commit trend` : `${weeks.length} 周提交趋势`;
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="${label}"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".32"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>${grid}<path d="${area}" fill="url(#${gid})"/><path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${pts[peakIdx][0].toFixed(1)}" cy="${pts[peakIdx][1].toFixed(1)}" r="3.2" fill="var(--accent)"/></svg>`;
}
