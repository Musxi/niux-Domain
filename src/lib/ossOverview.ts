/**
 * 开源生态聚合：类型由 tags/env 派生，不新增数据库字段。
 * 所有统计基于传入的 SSR 数据（D1 优先、种子降级），不在客户端写死。
 */
export type OssTypeKey = 'cloud' | 'selfhost' | 'ai' | 'dev' | 'other';
export type TerminalLang = 'zh' | 'en';

interface TypeDef {
  key: OssTypeKey;
  zh: string;
  en: string;
  tags: string[];
  envs: string[];
}

const TYPE_DEFS: TypeDef[] = [
  { key: 'cloud', zh: '云端与边缘', en: 'Cloud & Edge', tags: ['cloudflare workers', 'vercel', '需付费计划', 'paid plan required'], envs: ['cloudflare', 'vercel'] },
  { key: 'selfhost', zh: '自托管服务', en: 'Self-hosted', tags: ['docker', 'docker compose', 'nas / linux', 'linux / vps', 'nas', 'linux', 'vps', '服务器', 'server'], envs: ['vps'] },
  { key: 'ai', zh: 'AI 与本地模型', en: 'AI & Local Models', tags: ['workers ai', '本机 cpu', '本机', 'gpu', '模型', 'local cpu', 'local'], envs: ['算力'] },
  { key: 'dev', zh: '开发与模板', en: 'Dev & Templates', tags: ['官方模板', '浏览器', '本机开发', '研究参考', 'd1', 'official template', 'browser', 'local development', 'research'], envs: [] },
  { key: 'other', zh: '其他', en: 'Other', tags: [], envs: [] },
];

interface OverviewProject {
  repo?: string;
  snapshotDate?: string;
  activityDate?: string;
  slug: string;
  name: string;
  category?: string;
  tags: string[];
  env: string[];
  snapshot: {
    stars: number;
    language: string;
    langs: Array<{ name: string; pct: number }>;
    weeks: number[];
    commits: number;
    release?: { tag: string; date: string } | null;
    updated: string;
  };
}

interface OverviewNews {
  publishedAt?: string;
  year?: string;
  kind?: 'release' | 'feed';
  relatedSlug?: string;
  headline?: boolean;
  date: string;
  title: string;
}

export interface OssTypeTrend {
  key: OssTypeKey | 'all';
  label: string;
  count: number;
  weeks: number[];
  commits: number;
}

export interface OssOverview {
  trends: Record<string, OssTypeTrend>;
  ranking: Array<{ slug: string; name: string; commits: number; stars: number; language: string }>;
  eco: {
    weekly: number[];
    langs: Array<{ name: string; pct: number }>;
    envs: Array<{ name: string; count: number }>;
    totalCommits: number;
    repositories: number;
    validWeeks: number;
    validLanguages: number;
    weekEnd: string;
  };
}

const norm = (value: string): string => String(value || '').trim().toLowerCase();

export function typeLabel(key: OssTypeKey | 'all', lang: TerminalLang = 'zh'): string {
  if (key === 'all') return lang === 'en' ? 'All types' : '全部类型';
  const def = TYPE_DEFS.find((item) => item.key === key);
  return def ? (lang === 'en' ? def.en : def.zh) : key;
}

export function deriveOssTypes(project: Pick<OverviewProject, 'tags' | 'env'>): OssTypeKey[] {
  const tags = project.tags.map(norm);
  const envs = project.env.map(norm);
  const keys = TYPE_DEFS.filter((def) => def.tags.length && (
    tags.some((tag) => def.tags.includes(tag)) || envs.some((env) => def.envs.includes(env))
  )).map((def) => def.key);
  return keys.length ? keys : ['other'];
}

const sumWeeks = (projects: OverviewProject[]): number[] =>
  Array.from({ length: 52 }, (_, i) => projects.reduce((sum, project) => sum + (project.snapshot.weeks[i] || 0), 0));

export function buildOssOverview(projects: OverviewProject[], lang: TerminalLang = 'zh'): OssOverview {
  const trends: Record<string, OssTypeTrend> = {};
  for (const def of TYPE_DEFS) {
    if (def.key === 'other') continue;
    const list = projects.filter((project) => deriveOssTypes(project).includes(def.key));
    const weeks = sumWeeks(list);
    trends[def.key] = { key: def.key, label: typeLabel(def.key, lang), count: list.length, weeks, commits: weeks.reduce((a, b) => a + b, 0) };
  }
  const allWeeks = sumWeeks(projects);
  trends.all = { key: 'all', label: typeLabel('all', lang), count: projects.length, weeks: allWeeks, commits: allWeeks.reduce((a, b) => a + b, 0) };

  const ranking = projects.slice().sort((a, b) =>
    b.snapshot.commits - a.snapshot.commits || b.snapshot.stars - a.snapshot.stars,
  ).slice(0, 5).map((p) => ({ slug: p.slug, name: p.name, commits: p.snapshot.commits, stars: p.snapshot.stars, language: p.snapshot.language }));

  // A shared repository contributes one snapshot. Keep the freshest snapshot for each.
  const unique = new Map<string, OverviewProject>();
  for (const p of projects) {
    const key = p.repo?.toLowerCase() || p.slug;
    if (!unique.has(key) || (unique.get(key)?.snapshotDate || '') < (p.snapshotDate || '')) unique.set(key,p);
  }
  const repos = [...unique.values()];
  const cutoff = repos.map(p=>p.activityDate || p.snapshotDate || '').sort().at(-1) || '';
  const weekOf = (date: string) => Math.floor((Date.parse(date) + 4 * 86400000) / 604800000);
  const complete = repos.filter(p => p.snapshot.weeks.length === 52 &&
    p.snapshot.weeks.every(v=>Number.isSafeInteger(v) && v>=0) &&
    (!cutoff || weekOf(p.activityDate || p.snapshotDate || '') === weekOf(cutoff)));
  const weekly = complete.length ? sumWeeks(complete) : [];
  const langMap = new Map<string,number>();
  let validLanguages = 0;
  const other = lang === 'en' ? 'Other' : '其他';
  for (const {snapshot} of repos) {
    const rows = snapshot.langs.filter(x => x.name && Number.isFinite(x.pct) && x.pct > 0);
    const total = rows.reduce((sum,x)=>sum+x.pct,0);
    if (!total) continue;
    validLanguages++;
    for (const row of rows) {
      const name = ['其他','Other'].includes(row.name) ? other : row.name;
      langMap.set(name,(langMap.get(name) || 0) + row.pct / Math.max(100,total));
    }
    if (total < 100) langMap.set(other,(langMap.get(other)||0) + 1-total/100);
  }
  const langs = [...langMap].filter(([k])=>k!==other).sort((a,b)=>b[1]-a[1]).slice(0,5)
    .map(([name,value])=>({name,pct:Math.round(value*1000/validLanguages)/10}));
  const rest = Math.round((100-langs.reduce((sum,x)=>sum+x.pct,0))*10)/10;
  if (validLanguages && rest>0) langs.push({name:other,pct:rest});
  const envMap = new Map<string,number>();
  for (const project of new Map(projects.map(p=>[p.slug,p])).values()) {
    for (const env of new Set(project.env)) envMap.set(env,(envMap.get(env)||0)+1);
  }
  const envs = Array.from(envMap,([name,count])=>({name,count})).sort((a,b)=>b.count-a.count || a.name.localeCompare(b.name));
  const totalCommits = weekly.reduce((sum,v)=>sum+v,0);
  return { trends, ranking, eco: { weekly, langs, envs, totalCommits, repositories:repos.length,
    validWeeks:complete.length, validLanguages, weekEnd:cutoff } };
}

export type ProjectUpdateKind = 'update' | 'version' | 'snapshot';

export interface ProjectUpdate {
  kind: ProjectUpdateKind;
  label: string;
  text: string;
  date: string;
  full: string;
}

/** 项目最新更新结构化结果：优先最新非精选动态，其次最新 release，兜底快照日期。 */
export function projectUpdate(project: OverviewProject, news: OverviewNews[], lang: TerminalLang = 'zh'): ProjectUpdate {
  const dateOf = (n: OverviewNews) => n.publishedAt || (n.year || String(new Date().getUTCFullYear())) + '-' + n.date.replace('.', '-');
  const related = news.filter(n => n.relatedSlug === project.slug && n.kind !== 'release')
    .sort((a,b) => dateOf(b).localeCompare(dateOf(a)));
  const latest = related[0];
  const newsIso = latest ? dateOf(latest) : '';
  const release = project.snapshot.release;
  const t = lang === 'en'
    ? { update: 'Update', version: 'Release', snapshot: 'Snapshot', published: 'published', active: 'Repository activity snapshot' }
    : { update: '更新', version: '版本', snapshot: '快照', published: '发布', active: '仓库活跃快照' };
  if (latest && (!release || newsIso >= release.date)) {
    return { kind: 'update', label: t.update, text: latest.title, date: latest.date, full: `${t.update} · ${latest.title} · ${latest.date}` };
  }
  if (release) {
    const text = lang === 'en' ? `${release.tag} ${t.published}` : `${release.tag} ${t.published}`;
    return { kind: 'version', label: t.version, text, date: release.date, full: `${t.version} · ${text} · ${release.date}` };
  }
  return { kind: 'snapshot', label: t.snapshot, text: t.active, date: project.snapshot.updated, full: `${t.snapshot} · ${t.active} · ${project.snapshot.updated}` };
}

/** 每条项目的最新更新总结：优先最新非精选动态，其次最新 release，兜底快照日期。 */
export function projectUpdateSummary(project: OverviewProject, news: OverviewNews[], lang: TerminalLang = 'zh'): string {
  return projectUpdate(project, news, lang).full;
}
