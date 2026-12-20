import type { OssNewsCitation, OssNewsLocale } from '../ossSeed';
import type { OssNewsView, OssProjectView } from './ossStore';

type ProjectRef = Pick<OssProjectView, 'slug' | 'repo' | 'repoUrl' | 'name'>;
type Lang = OssNewsLocale;
export const MAX_NEWS = 40;
export const CANDIDATES = 96;
const repoPattern = /^[a-z0-9][a-z0-9_.-]*\/[a-z0-9][a-z0-9_.-]*$/i;
const safeUrl = (input?: string) => {
  if (!input || input.length > 2048 || !/^https?:\/\//i.test(input) || !URL.canParse(input)) return '';
  const u = new URL(input);
  if (u.username || u.password) return '';
  return u.href;
};

export function textLocale(title: string, _excerpt: string, hint?: unknown): Lang | undefined {
  const sample = title.replace(/https?:\/\/\S+|\b[\w.-]+\/[\w.-]+|\bv?\d+(?:\.\d+)*\b/gi, ' ').trim();
  const declared = typeof hint === 'string' ? hint.trim().toLowerCase().split(/[-_]/)[0] : '';
  if (declared && !['zh','en','und'].includes(declared)) return;
  // Locale metadata is a hint. A mixed cluster may have inherited another item's locale.
  if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Thai}]/u.test(sample)) return;
  const han = sample.match(/\p{Script=Han}/gu)?.length ?? 0;
  const words = sample.match(/[a-z]{2,}/gi)?.length ?? 0;
  if (han) return han >= 2 && words <= han * 2 ? 'zh' : undefined;
  if (words < 2) return;
  if (!/[a-z]{2}/i.test(sample)) return;
  if (declared !== 'en' && (/[¿¡ßñçœ]/i.test(sample) ||
      /\b(?:der|die|das|für|und|avec|une|pour|des|les|est|sur|los|las|para|una|del|uma|com|que|gli|della)\b/i.test(sample.replace(/[\w.-]+\/[\w.-]+/g,'')))) return;
  return 'en';
}

function repoFromLink(link: string): string {
  if (!link || !URL.canParse(link)) return '';
  const u = new URL(link);
  if (u.host !== 'github.com') return '';
  const repo = u.pathname.slice(1).split('/').slice(0,2).join('/').replace(/\.git$/i,'');
  return repoPattern.test(repo) && !/^(topics|orgs|search|users|features|marketplace|sponsors|settings|collections|login)\//i.test(repo) ? repo : '';
}

/** Pass-through clusters can contain several unrelated links, even from the same source. */
export function originOf(title: string, text: string, tags: string[], explicit: string, citations: OssNewsCitation[]) {
  const links = citations.flatMap(c => {
    const url = safeUrl(c.url);
    return url ? [{...c, url}] : [];
  });
  const articleField = text.match(/^Article URL:\s*(\S+)/i);
  const article = safeUrl(articleField?.[1]);
  const direct = safeUrl(explicit);
  const namedRepo = repoPattern.test(title) ? title.toLowerCase() : '';
  const matching = namedRepo ? links.filter(c => repoFromLink(c.url).toLowerCase() === namedRepo) : [];
  const tagged = links.filter(c => tags.some(tag => tag.toLowerCase() === c.label.toLowerCase()));
  const evidence = matching.length ? matching : tagged.length ? tagged : links;
  const url = articleField ? article : direct || (evidence.length === 1 ? evidence[0].url : '');
  const primary = links.find(c => c.url === url);
  const source = primary?.label || (url ? new URL(url).hostname : '');
  const selected = url ? [primary ?? {url, label: source}] : [];
  return { url, source, selected, article: Boolean(article) };
}

function matchProject(item: OssNewsView, catalog: ProjectRef[]) {
  const repo = repoFromLink(item.url).toLowerCase();
  const declared = catalog.find(p => p.slug === item.relatedSlug);
  if (declared && (!repo || declared.repo.toLowerCase() === repo)) return declared;
  if (repo) {
    const exact = catalog.filter(p => p.repo.toLowerCase() === repo);
    if (exact.length === 1 && !exact[0].repoUrl.includes('/tree/')) return exact[0];
    const scoped = exact.filter(p => p.repoUrl.includes('/tree/') &&
      (item.url === p.repoUrl || item.url.startsWith(p.repoUrl + '/')));
    return scoped.length === 1 ? scoped[0] : undefined;
  }
  // Require a full owner/repo token. Common display names are not evidence.
  const tokens = item.title.toLowerCase().split(/[^a-z0-9_.\/-]+/);
  const hits = catalog.filter(p => !p.repoUrl.includes('/tree/') && tokens.includes(p.repo.toLowerCase()));
  return hits.length === 1 ? hits[0] : undefined;
}

// Only explicit open-source evidence qualifies a raw aggregation for publication.
// A news publisher's own local editorial choice takes precedence over the heuristic.
export function qualifyNews(item: OssNewsView, projects: ProjectRef[], passthrough: boolean): OssNewsView | undefined {
  const project = matchProject(item, projects);
  const repo = repoFromLink(item.url);
  const text = [item.title, ...item.tags].join(' ');
  const isOss = Boolean(project || repo || ((item.source.includes('OSCHINA') || item.url.startsWith('https://www.oschina.net/news/')) && /发布|首发|项目|开源|框架|工具/.test(text)) || /开源|自由软件|自托管|\b(?:open[- ]source|self[- ]host(?:ing|ed)?|FOSS|OSS|GNU|OpenWrt|Kubernetes|PostgreSQL|Debian|GNOME|FreeBSD|LLVM|Linux kernel)\b/i.test(text));
  if (!item.url || (!item.editorial && !isOss)) return;
  if (passthrough && repoPattern.test(item.title) && item.title.toLowerCase() !== repo.toLowerCase()) return;
  const en = item.locale === 'en';
  const important = isOss && /首次开源|新项目|重大更新|基金会|治理|\b(?:first release|new project|major release|open[- ]sources|foundation|governance)\b/i.test(item.title);
  const headline = Boolean(item.editorial || (important && item.url && (item.body || item.brief || '').trim().length >= (en ? 160 : 60)));
  const badge = item.editorial ? item.badge || (en ? 'Editor’s pick' : '编辑精选')
    : headline ? en ? 'Open source' : '开源动态' : '';
  return {...item, relatedSlug: project?.slug, headline, badge};
}

export function releaseStories(projects: OssProjectView[], lang: Lang, now = Date.now()): OssNewsView[] {
  const en = lang === 'en';
  const out: OssNewsView[] = [];
  for (const p of projects) {
    const r = p.snapshot.release;
    if (!r || !p.verifiedRelease || p.source !== 'd1' || !repoPattern.test(p.repo) || p.repoUrl.includes('/tree/') ||
      projects.filter(x => x.repo.toLowerCase() === p.repo.toLowerCase()).length !== 1) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || !/^[\w.-]{1,60}$/.test(r.tag) || /^\.{1,2}$/.test(r.tag)) continue;
    const age = (now - Date.parse(r.date)) / 86400000;
    if (!Number.isFinite(age) || age < 0 || age > 30) continue;
    const id = 'release.' + p.slug + '.' + r.date + '.' + r.tag;
    if (id.length > 128) continue;
    const url = 'https://github.com/' + p.repo + '/releases/tag/' + r.tag;
    const preview = r.prerelease || /(?:^|[.-])(?:alpha|beta|rc|preview|canary|dev|nightly)\d*/i.test(r.tag);
    const headline = false;
    const badge = '';
    const title = en ? p.name + ' ' + r.tag + (preview ? ' preview' : ' released')
      : p.name + ' 发布' + (preview ? '预览版 ' : ' ') + r.tag;
    const brief = en ? 'See the release notes for changes and upgrade instructions.' : '具体变更和升级说明请查阅原始发布记录。';
    const body = en
      ? 'On ' + r.date + ', ' + p.repo + ' published ' + r.tag + ' on GitHub. ' +
        (preview ? 'This is a pre-release. ' : '') + 'See the release notes for changes and upgrade instructions.'
      : p.repo + ' 于 ' + r.date + ' 在 GitHub 发布了 ' + r.tag + '。' +
        (preview ? '这是预发布版本。' : '') + '具体变更和升级说明请查阅原始发布记录。';
    out.push({id, locale: lang, year: r.date.slice(0,4), date: r.date.slice(5).replace('-','.'),
      publishedAt: r.date, topic: 'updates', source: 'GitHub Releases', source_kind:'d1', kind:'release',
      title, url, relatedSlug: p.slug, tags: [en ? 'Release' : '版本发布'], brief, body, note:'', opinion:'',
      headline, badge, citations:[{label: p.repo, url}]});
  }
  return out;
}

export function rankStories(items: OssNewsView[]): OssNewsView[] {
  const urls = new Set<string>();
  const titles = new Set<string>();
  const ranked = items.sort((a,b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''))
    .filter(item => {
      const title = item.title.trim().toLowerCase();
      if (titles.has(title) || (item.url && urls.has(item.url))) return false;
      titles.add(title);
      if (item.url) urls.add(item.url);
      return true;
    });
  if (ranked.length <= MAX_NEWS) return ranked;

  // A burst of unlinked Feed stories must not orphan the project library.
  // Keep at most one slot per project for up to a quarter of the window.
  const projects = new Set<string>();
  const keep = new Set<OssNewsView>();
  for (const item of ranked) {
    if (!item.relatedSlug || projects.has(item.relatedSlug)) continue;
    projects.add(item.relatedSlug);
    keep.add(item);
    if (keep.size >= MAX_NEWS / 4) break;
  }
  for (const item of ranked) {
    if (keep.size >= MAX_NEWS) break;
    keep.add(item);
  }
  return ranked.filter(item => keep.has(item));
}
