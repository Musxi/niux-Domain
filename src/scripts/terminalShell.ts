/**
 * V16 全站客户端交互：项目货架/头条筛选、命令搜索、收藏、详情抽屉栈、
 * 域名/GEO 表单、复制/灯箱/目录高亮、移动导航与侧栏折叠持久化。
 * 数据来自服务端注入的 #nx-home-data，客户端不写死项目/新闻常量。
 * 登录走 @band-auth/web 官方弹窗（openAuthDialog 原地打开，失败时页面内提示），不自绘表单。
 */
import { escapeHtml, openAuthDialog, showToast } from './ui';

interface LangShare { name: string; pct: number }
interface Project {
  slug: string; name: string; desc: string; headline: string; lead: string; view: string;
  tags: string[]; env: string[]; art: string; repoUrl: string; docsUrl: string; action: string;
  needs: string; cloud: boolean; tryUrl: string; modelUrl: string;
  stars: number; starsText: string; forks: number; issues: number; license: string;
  langs: LangShare[]; weeks: number[]; commits: number; activeWeeks: number; peak: number;
  release: { tag: string; date: string } | null; updated: string;
}
interface NewsItem {
  topic: string; year?: string; date: string; source: string; title: string; url: string;
  relatedSlug: string; brief: string; note: string; opinion: string; editorial: boolean;
}
interface HomeData {
  projects: Project[];
  news: NewsItem[];
  source: string;
  projectsSource?: string;
  newsSource?: string;
  snapshotDate: string;
  degraded?: string;
  lang?: string;
}

const SAVED_KEY = 'niux:terminal:saved:v1';
const RAIL_KEY = 'niux:terminal:rail';
const VALID_TOPICS = ['pick', 'all', 'updates', 'ai', 'community'];
const NEWS_BATCH = 5;
const DIGEST_BATCH = 5;

const TOPIC_LABELS: Record<string, { zh: string; en: string }> = {
  all: { zh: '最新', en: 'Latest' },
  pick: { zh: '精选', en: 'Picks' },
  feature: { zh: '精选', en: 'Featured' },
  updates: { zh: '项目更新', en: 'Project updates' },
  ai: { zh: 'AI', en: 'AI' },
  community: { zh: '开源生态', en: 'Ecosystem' },
};

function matchesNewsTopic(n: NewsItem, topic: string): boolean {
  if (topic === 'all') return true;
  if (topic === 'pick') return n.editorial || n.topic === 'feature' || n.topic === 'ai';
  return n.topic === topic;
}

function newsTopicCounts(items: NewsItem[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const topic of VALID_TOPICS) {
    counts[topic] = items.filter((n) => matchesNewsTopic(n, topic)).length;
  }
  return counts;
}

function readData(): HomeData | null {
  const node = document.getElementById('nx-home-data');
  if (!node?.textContent) return null;
  try {
    return JSON.parse(node.textContent) as HomeData;
  } catch (error) {
    console.error('[terminalShell] invalid home data', error);
    return null;
  }
}

let data = readData();

const isEnLang = (): boolean => data?.lang === 'en' || document.documentElement.lang === 'en';
const topicLabel = (topic: string): string => {
  const label = TOPIC_LABELS[topic];
  if (!label) return isEnLang() ? 'Open source news' : '开源头条';
  return isEnLang() ? label.en : label.zh;
};
const itemYear = (n: NewsItem): string => n.year || (data?.snapshotDate || new Date().getFullYear().toString()).slice(0, 4);
const dateIso = (n: NewsItem): string => `${itemYear(n)}-${String(n.date || '').replace('.', '-')}`;
const dateDisplay = (n: NewsItem, fallback = '—'): string => {
  if (!n.date) return fallback;
  return isEnLang() ? n.date.replace('.', ' / ') : `${n.date.replace('.', ' 月 ')} 日`;
};
const fmtNum = (n: number) => Number(n || 0).toLocaleString('en-US');
const shortDate = (d: string) => d ? String(d).slice(5, 10).replace('-', '.') : '—';

function sparkBars(weeks: number[], cls = 'micro'): string {
  const max = Math.max(1, ...weeks);
  return `<div class="spark ${cls}" role="img" aria-label="${isEnLang() ? 'Weekly commits over 52 weeks' : '近 52 周每周提交次数'}">${weeks.map((v) =>
    `<i style="height:${v ? Math.max(9, Math.round(v / max * 100)) : 3}%" title="${v} ${isEnLang() ? 'commits' : '次提交'}"></i>`,
  ).join('')}</div>`;
}

function langBar(langs: LangShare[]): string {
  return `<div class="langBar" role="img" aria-label="${isEnLang() ? 'Main language share' : '主要编程语言占比'}">${langs.map((l) =>
    `<i style="width:${l.pct}%" title="${escapeHtml(l.name)} ${l.pct}%"></i>`,
  ).join('')}</div>`;
}

/* ---------- saved (localStorage, cross-tab sync) ---------- */
function loadSaved(): Set<string> {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      console.warn('[terminalShell] saved items payload is not an array; ignored');
      return new Set();
    }
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch (error) {
    console.warn('[terminalShell] unable to read saved items', error);
    return new Set();
  }
}

const saved = loadSaved();

function persistSaved(): void {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(Array.from(saved)));
  } catch (error) {
    console.warn('[terminalShell] unable to persist saved items', error);
  }
}

function syncSavedUi(): void {
  const en = isEnLang();
  const count = document.querySelector<HTMLElement>('[data-nx-saved] span');
  if (count) {
    count.hidden = saved.size === 0;
    count.textContent = String(saved.size);
  }
  document.querySelectorAll<HTMLElement>('[data-nx-save]').forEach((el) => {
    const slug = el.dataset.nxSave || '';
    const isSaved = saved.has(slug);
    const label = en ? (isSaved ? 'Remove bookmark' : 'Bookmark project') : (isSaved ? '取消收藏' : '收藏项目');
    el.setAttribute('aria-pressed', String(isSaved));
    el.setAttribute('aria-label', label);
    el.title = label;
    const text = el.querySelector<HTMLElement>('[data-nx-save-label]');
    if (text) text.textContent = en ? (isSaved ? 'Saved' : 'Save') : (isSaved ? '已收藏' : '收藏');
  });
}

/* ---------- drawer stack + focus management ---------- */
interface DrawerEntry {
  kind: 'search' | 'saved' | 'project' | 'news' | 'checklist' | 'connect';
  context: string;
  title: string;
  body: string;
  wide?: boolean;
  after?: (body: HTMLElement) => void;
}

const MODAL_KINDS: ReadonlySet<DrawerEntry['kind']> = new Set(['search', 'saved']);

const overlay = document.querySelector<HTMLElement>('[data-nx-overlay]');
const drawer = document.querySelector<HTMLElement>('[data-nx-drawer]');
const drawerBody = document.querySelector<HTMLElement>('[data-nx-drawer-body]');
const drawerContext = document.querySelector<HTMLElement>('[data-nx-context]');
const backBtn = document.querySelector<HTMLButtonElement>('[data-nx-back]');
let drawerEntries: DrawerEntry[] = [];
let drawerOpener: HTMLElement | null = null;
let lightbox: HTMLElement | null = null;
let lightboxOpener: HTMLElement | null = null;

const isDrawerOpen = (): boolean => !!drawer && !drawer.hidden;
const isLightboxOpen = (): boolean => !!lightbox && !lightbox.hidden;
const hasOpenUiModal = (): boolean =>
  document.documentElement.dataset.authModalOpen === '1' ||
  !!document.querySelector('[data-modal-backdrop][aria-hidden="false"]');

function syncBodyLock(): void {
  document.body.classList.toggle('nx-modal-open', isDrawerOpen() || isLightboxOpen());
}

function closeDrawer(): void {
  if (!drawer || !overlay) return;
  overlay.hidden = true;
  drawer.hidden = true;
  drawer.classList.remove('open', 'is-modal', 'nx-drawer--wide');
  drawer.setAttribute('aria-hidden', 'true');
  drawerEntries = [];
  syncBodyLock();
  const opener = drawerOpener;
  drawerOpener = null;
  if (opener?.isConnected) opener.focus({ preventScroll: true });
}

function renderDrawerTop(): void {
  if (!drawer || !drawerBody || !drawerContext) return;
  const entry = drawerEntries[drawerEntries.length - 1];
  if (!entry) { closeDrawer(); return; }
  drawerContext.textContent = entry.context;
  drawer.classList.toggle('is-modal', MODAL_KINDS.has(entry.kind));
  drawer.classList.toggle('nx-drawer--wide', entry.wide === true);
  drawerBody.innerHTML = `<h2 tabindex="-1">${escapeHtml(entry.title)}</h2>${entry.body}`;
  if (backBtn) backBtn.hidden = drawerEntries.length <= 1;
  entry.after?.(drawerBody);
  if (entry.kind !== 'search') {
    window.requestAnimationFrame(() => drawerBody.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true }));
  }
}

function pushDrawer(entry: DrawerEntry): void {
  if (!drawer || !overlay || !drawerBody || !drawerContext) return;
  if (!isDrawerOpen()) {
    drawerOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    drawerEntries = [];
    overlay.hidden = false;
    drawer.hidden = false;
    drawer.setAttribute('aria-hidden', 'false');
    drawer.classList.remove('open', 'is-modal');
    void drawer.offsetWidth;
    drawer.classList.add('open');
    drawer.classList.toggle('is-modal', MODAL_KINDS.has(entry.kind));
  }
  drawerEntries.push(entry);
  syncBodyLock();
  renderDrawerTop();
}

function popDrawer(): void {
  if (drawerEntries.length > 1) {
    drawerEntries.pop();
    renderDrawerTop();
    return;
  }
  closeDrawer();
}

function refreshSavedDrawer(): void {
  if (!isDrawerOpen()) return;
  const top = drawerEntries[drawerEntries.length - 1];
  if (top?.kind !== 'saved') return;
  drawerEntries[drawerEntries.length - 1] = buildSavedEntry();
  renderDrawerTop();
}

function trapDrawerFocus(event: KeyboardEvent): void {
  if (event.key !== 'Tab' || !isDrawerOpen() || !drawer || hasOpenUiModal()) return;
  const focusable = Array.from(drawer.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]):not([hidden]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )).filter((el) => !el.hidden && el.offsetParent !== null);
  if (!focusable.length) { event.preventDefault(); drawer.focus({ preventScroll: true }); return; }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;
  if (event.shiftKey) {
    if (active === first || !drawer.contains(active)) { event.preventDefault(); last.focus(); }
  } else if (active === last) {
    event.preventDefault(); first.focus();
  }
}

/* ---------- home render ---------- */
let environment = '全部';
let expanded = false;
let digestTopic = 'all';
let digestVisible = DIGEST_BATCH;

function starsChip(p: Project): string {
  return `<span class="stars" title="GitHub stars"><svg aria-hidden="true"><use href="#nx-star"></use></svg>${escapeHtml(p.starsText)}</span>`;
}

function microData(p: Project): string {
  const en = isEnLang();
  return `<div class="microData">
    ${starsChip(p)}
    <span>${escapeHtml(p.langs[0]?.name || '—')} ${p.langs[0]?.pct || 0}%</span>
    <span>${fmtNum(p.forks)} forks</span>
    <span>${en ? 'Updated' : '更新'} ${shortDate(p.updated)}</span>
    <span class="microSpark" title="${en ? '52-week commits' : '近 52 周提交'} ${fmtNum(p.commits)}${en ? '' : ' 次'}">${sparkBars(p.weeks)}</span>
  </div>`;
}

function renderShelf(): void {
  const shelf = document.getElementById('shelf');
  if (!shelf || !data) return;
  const current = data;
  const en = isEnLang();
  const ids = current.projects.filter((p) => environment === '全部' || p.env.includes(environment));
  const shown = expanded ? ids : ids.slice(0, 4);
  shelf.innerHTML = shown.map((p) => {
    const no = String(current.projects.indexOf(p) + 1).padStart(2, '0');
    const isSaved = saved.has(p.slug);
    const art = p.art
      ? `<button type="button" class="introArt" data-nx-project="${escapeHtml(p.slug)}" aria-label="${en ? 'View' : '查看'} ${escapeHtml(p.name)} ${en ? 'details' : '详情'}"><img src="${escapeHtml(p.art)}" alt="" /></button>`
      : '';
    return `<article class="introCard" data-slug="${escapeHtml(p.slug)}">
      <div class="introMeta">
        <span class="kicker">${en ? 'Project' : '项目介绍'} ${no}</span>
        ${environment !== '全部' ? `<span class="newTag">${escapeHtml(environment)}</span>` : ''}
        <span class="introTags">${p.tags.map((t) => `<span>${escapeHtml(t)}</span>`).join('')}</span>
      </div>
      <div class="introBody">
        <div class="introCopy">
          <h3><button type="button" data-nx-project="${escapeHtml(p.slug)}">${escapeHtml(p.headline)}</button></h3>
          <p class="introLead">${escapeHtml(p.lead)}</p>
          <div class="introWhy"><b><svg aria-hidden="true"><use href="#nx-spark"></use></svg>${en ? 'NiuX view' : 'NiuX 观点'}</b><p>${escapeHtml(p.view)}</p></div>
        </div>
        ${art}
      </div>
      <div class="introFoot">
        ${microData(p)}
        <div class="introActions">
          <button type="button" class="bookmark" data-nx-save="${escapeHtml(p.slug)}" aria-label="${isSaved ? (en ? 'Remove bookmark' : '取消收藏') : (en ? 'Bookmark project' : '收藏项目')} ${escapeHtml(p.name)}" aria-pressed="${isSaved}" title="${isSaved ? (en ? 'Remove bookmark' : '取消收藏') : (en ? 'Bookmark project' : '收藏项目')}"><svg aria-hidden="true"><use href="#nx-save"></use></svg></button>
          <button type="button" class="deploy" data-nx-project="${escapeHtml(p.slug)}">${p.cloud ? (en ? 'View template' : '查看模板') : escapeHtml(p.action)} <svg aria-hidden="true"><use href="#nx-next"></use></svg></button>
        </div>
      </div>
    </article>`;
  }).join('');

  const more = document.getElementById('more') as HTMLButtonElement | null;
  if (more) {
    const clear = ids.length <= 4 && environment !== '全部';
    more.dataset.clear = String(clear);
    more.hidden = ids.length <= 4 && environment === '全部';
    more.setAttribute('aria-expanded', String(expanded && !clear));
    more.innerHTML = clear
      ? (en ? 'Clear filter' : '清除筛选')
      : expanded
        ? (en ? 'Collapse projects ↑' : '收起项目介绍 ↑')
        : ids.length > 4
          ? (en ? `Read ${ids.length - 4} more introductions <svg aria-hidden="true"><use href="#nx-down"></use></svg>` : `继续阅读其余 ${ids.length - 4} 篇介绍 <svg aria-hidden="true"><use href="#nx-down"></use></svg>`)
          : '';
  }
}

function digestFiltered(): NewsItem[] {
  if (!data) return [];
  return data.news.filter((n) => matchesNewsTopic(n, digestTopic));
}

function renderDigest(): void {
  if (!data) return;
  const en = isEnLang();
  const filtered = digestFiltered();
  const visible = Math.min(digestVisible, filtered.length);
  const el = document.getElementById('digest');
  if (el) {
    el.innerHTML = filtered.length
      ? filtered.slice(0, visible).map((n) => `<article class="railItem">
    <div class="details"><strong>${topicLabel(n.topic)}</strong><span>${escapeHtml(n.source)}</span><time datetime="${escapeHtml(dateIso(n))}">${escapeHtml(dateDisplay(n))}</time></div>
    <h3><button type="button" class="read" data-nx-news="${escapeHtml(n.title)}">${escapeHtml(n.title)}</button></h3>
  </article>`).join('')
      : `<p class="searchEmpty">${en ? 'No news in this category.' : '当前分类下暂无头条。'}</p>`;
  }

  const counts = newsTopicCounts(data.news);
  document.querySelectorAll<HTMLElement>('[data-nx-digest-topic]').forEach((btn) => {
    const topic = btn.dataset.nxDigestTopic || 'all';
    btn.setAttribute('aria-pressed', String(topic === digestTopic));
    const count = btn.querySelector<HTMLElement>('.topicCount');
    if (count) count.textContent = String(counts[topic] ?? 0);
  });

  const more = document.getElementById('digestMore') as HTMLButtonElement | null;
  if (more) {
    const collapsible = filtered.length > DIGEST_BATCH;
    const expandedNow = collapsible && visible >= filtered.length;
    const remaining = Math.max(0, filtered.length - visible);
    more.hidden = !collapsible;
    more.setAttribute('aria-expanded', String(expandedNow));
    more.textContent = expandedNow
      ? (en ? 'Collapse news ↑' : '收起头条 ↑')
      : (en ? `Load ${remaining} more ↓` : `加载更多（还剩 ${remaining} 条）↓`);
  }

  const summary = document.getElementById('digestSummary');
  if (summary) {
    summary.textContent = filtered.length
      ? (en ? `Showing ${visible} of ${filtered.length}` : `当前分类 ${filtered.length} 条 · 已显示 ${visible} 条`)
      : (en ? `0 items in this category` : '当前分类 0 条');
  }
}

/* ---------- drawer content ---------- */
function ghPanel(p: Project): string {
  const en = isEnLang();
  return `<section class="ghPanel" aria-label="GitHub">
    <div class="ghMetrics">
      <div><b>${fmtNum(p.stars)}</b><small>GitHub stars</small></div>
      <div><b>${fmtNum(p.forks)}</b><small>Forks</small></div>
      <div><b>${fmtNum(p.issues)}</b><small>Open issues</small></div>
      <div><b>${escapeHtml(p.license || '—')}</b><small>${en ? 'License' : '许可证'}</small></div>
    </div>
    <div class="ghChartHead"><span>${en ? '52-week commits' : '近 52 周提交'} · ${en ? 'total' : '共'} ${fmtNum(p.commits)}${en ? '' : ' 次'}</span><small>${en ? 'Active weeks' : '活跃周'} ${p.activeWeeks} / 52 · ${en ? 'Peak week' : '峰值周'} ${p.peak}${en ? '' : ' 次'}</small></div>
    ${sparkBars(p.weeks, 'big')}
    <div class="ghChartHead"><span>${en ? 'Language share' : '语言构成'}</span><small>${en ? 'By GitHub repository byte share' : '按 GitHub 仓库代码字节占比'}</small></div>
    ${langBar(p.langs)}
    <div class="ghFine"><span>${en ? 'Updated' : '最近更新'} ${escapeHtml(p.updated)}</span><span>${p.release ? `${en ? 'Latest release' : '最新版本'} ${escapeHtml(p.release.tag)} · ${escapeHtml(p.release.date)}` : (en ? 'No GitHub release yet' : '暂无 GitHub Release')}</span></div>
  </section>`;
}

function checklistText(p: Project, en: boolean): string {
  return [
    p.name,
    p.tags.join(' / '),
    p.needs,
    p.docsUrl || p.repoUrl,
    p.cloud
      ? (en ? 'Confirm required resources in Cloudflare, then verify access using the platform URL after deployment.' : '在 Cloudflare 确认所需资源，部署后用平台地址验证访问。')
      : (en ? 'Install following the author instructions and confirm the project runs.' : '按作者说明安装，确认项目可以正常运行。'),
  ].filter(Boolean).join('\n');
}

function showChecklist(slug: string): void {
  const p = data?.projects.find((x) => x.slug === slug);
  if (!p) return;
  const en = isEnLang();
  const text = checklistText(p, en);
  const body = `<textarea class="checklistArea" aria-label="${en ? 'Deployment checklist' : '部署清单'}" readonly>${escapeHtml(text)}</textarea>
    <button type="button" class="primary" data-nx-checklist-copy>${en ? 'Copy checklist' : '复制清单'}</button>
    <p role="status" data-nx-checklist-status></p>`;
  pushDrawer({
    kind: 'checklist',
    context: en ? 'Deployment checklist' : '部署清单',
    title: en ? `${p.name} · Deployment checklist` : `${p.name} · 部署清单`,
    body,
    after: (root) => {
      const area = root.querySelector<HTMLTextAreaElement>('.checklistArea');
      const status = root.querySelector<HTMLElement>('[data-nx-checklist-status]');
      root.querySelector<HTMLButtonElement>('[data-nx-checklist-copy]')?.addEventListener('click', () => {
        void copyText(text).then((ok) => {
          if (status) {
            status.textContent = ok
              ? (en ? 'Checklist copied.' : '已复制清单。')
              : (en ? 'Clipboard unavailable. The checklist is selected; copy it manually.' : '浏览器未能复制。清单已选中，请手动复制。');
          }
          if (!ok && area) { area.focus(); area.select(); }
        });
      });
    },
  });
}

function showConnect(slug: string): void {
  const p = data?.projects.find((x) => x.slug === slug);
  if (!p) return;
  const en = isEnLang();
  const body = `<p>${en ? `Already deployed ${escapeHtml(p.name)} on your own domain? Keep the original URL, or apply for a developer domain to give it a memorable entry point.` : `${escapeHtml(p.name)} 已经上线？可以继续沿用原网址，也可以申请一个开发者域名作为易记入口。查询不预留名称，验证账号与网站管理权并通过审核后才会启用跳转。`}</p>
    <div class="actions">
      <a class="primary" href="${en ? '/en/#domains' : '/#domains'}">${en ? 'Developer domains' : '申请开发者域名'} →</a>
      <a href="${en ? '/en/geo-studio' : '/geo-studio'}">${en ? 'GEO check & optimize' : 'GEO 检测与优化'} →</a>
    </div>`;
  pushDrawer({ kind: 'connect', context: en ? 'Developer domains' : '开发者域名', title: en ? `${p.name} is live` : `${p.name} 已经上线？`, body });
}

function showProject(slug: string): void {
  const p = data?.projects.find((x) => x.slug === slug);
  if (!p) return;
  const en = isEnLang();
  const isSaved = saved.has(p.slug);
  const saveLabel = en ? (isSaved ? 'Remove bookmark' : 'Bookmark project') : (isSaved ? '取消收藏' : '收藏项目');
  const detailHref = `${en ? '/en' : ''}/projects/${encodeURIComponent(p.slug)}`;
  const actionLink = p.docsUrl
    ? `<a class="primary" href="${escapeHtml(p.docsUrl)}" target="_blank" rel="noopener noreferrer">${en ? 'Official docs' : '官方安装说明'} ↗</a>`
    : p.tryUrl
      ? `<a class="primary" href="${escapeHtml(p.tryUrl)}" target="_blank" rel="noopener noreferrer">${en ? 'Try online' : '在线试听'} ↗</a>`
      : `<a class="primary" href="${escapeHtml(p.repoUrl)}" target="_blank" rel="noopener noreferrer">${p.action === '查看源码' ? (en ? 'View source' : '查看源码') : (en ? 'Source & docs' : '源码与说明')} ↗</a>`;
  const sourceLink = p.docsUrl
    ? `<a href="${escapeHtml(p.repoUrl)}" target="_blank" rel="noopener noreferrer">${en ? 'Source & docs' : '源码与说明'} ↗</a>`
    : '';
  const newsLinks = data?.news.filter((n) => n.relatedSlug === slug)
    .map((n) => `<p><button type="button" class="op" data-nx-news="${escapeHtml(n.title)}">${escapeHtml(n.title)} <span>→</span></button></p>`).join('') || '';
  const body = `<p class="detailStars"><span class="stars"><svg aria-hidden="true"><use href="#nx-star"></use></svg>${fmtNum(p.stars)} GitHub stars</span></p>
    <p>${escapeHtml(p.desc)}${en ? '. ' : '。'}${escapeHtml(p.lead)}</p>
    <div class="introTags" style="margin:10px 0">${p.tags.map((t) => `<span>${escapeHtml(t)}</span>`).join('')}</div>
    <button type="button" class="bookmark drawerBookmark" data-nx-save="${escapeHtml(p.slug)}" aria-label="${saveLabel} ${escapeHtml(p.name)}" aria-pressed="${isSaved}" title="${saveLabel}"><svg aria-hidden="true"><use href="#nx-save"></use></svg></button>
    ${ghPanel(p)}
    <h3>${en ? 'What to prepare before running' : '运行前要准备什么'}</h3><p>${escapeHtml(p.needs)}</p>
    <div class="opinion"><b><svg aria-hidden="true"><use href="#nx-edit"></use></svg>${en ? 'NiuX view' : 'NiuX 观点'}</b><p>${escapeHtml(p.view)}</p></div>
    <div class="actions">${actionLink}${p.modelUrl ? `<a href="${escapeHtml(p.modelUrl)}" target="_blank" rel="noopener noreferrer">${en ? 'Models & license' : '模型与许可'} ↗</a>` : ''}${sourceLink}<a href="${detailHref}">${en ? 'Read full guide' : '阅读完整介绍'} →</a></div>
    ${p.cloud ? `<p class="note">${en ? 'Templates open in a new tab. Sign in with your own account and verify resources and billing before deploying.' : '模板会在新标签页打开。用自己的账号登录，核对资源和费用后再确认部署。'}</p>` : ''}
    <button type="button" class="op" data-nx-checklist="${escapeHtml(p.slug)}">${en ? 'View deployment checklist' : '查看部署清单'} <span>${en ? 'Copy locally' : '复制到本地'}</span></button>
    <button type="button" class="op" data-nx-connect="${escapeHtml(p.slug)}">${en ? 'Already deployed?' : '项目已经上线？'} <span>${en ? 'Keep URL or apply a domain' : '沿用原网址或申请域名'}</span></button>
    ${newsLinks ? `<h3>${en ? 'Related news' : '相关动态'}</h3>${newsLinks}` : ''}`;
  pushDrawer({ kind: 'project', context: en ? 'Open source project' : '开源项目', title: p.name, body });
}

function showNewsItem(n: NewsItem): void {
  const en = isEnLang();
  const related = n.relatedSlug ? data?.projects.find((p) => p.slug === n.relatedSlug) : null;
  const relatedHtml = related
    ? `<h3>${en ? 'Related project' : '关联项目'}</h3><button type="button" class="op" data-nx-project="${escapeHtml(related.slug)}">${escapeHtml(related.name)} <span>${escapeHtml(related.action)}</span></button><p>${escapeHtml(related.lead)}</p>`
    : '';
  const body = `<p class="stamp">${topicLabel(n.topic)} · ${escapeHtml(n.source)} · ${escapeHtml(itemYear(n))}.${escapeHtml(n.date)}</p>
    <p>${escapeHtml(n.note || n.brief)}</p>
    ${n.opinion ? `<section class="opinion"><b><svg aria-hidden="true"><use href="#nx-edit"></use></svg>${en ? 'NiuX view' : 'NiuX 观点'}</b><p>${escapeHtml(n.opinion)}</p></section>` : ''}
    <div class="actions">${n.url.startsWith('/') ? `<a class="primary" href="${escapeHtml(n.url)}">${en ? 'Read more' : '阅读全文'} →</a>` : `<a class="primary" href="${escapeHtml(n.url)}" target="_blank" rel="noopener noreferrer">${en ? 'Read original' : '阅读原文'} ↗</a>`}</div>
    ${relatedHtml}`;
  pushDrawer({ kind: 'news', context: en ? 'Open source news' : '开源头条', title: n.title, body });
}

function showNews(title: string): void {
  const n = data?.news.find((x) => x.title === title);
  if (n) showNewsItem(n);
}

/* ---------- search ---------- */
function mountSearch(body: HTMLElement): void {
  const input = body.querySelector<HTMLInputElement>('#nx-query');
  const results = body.querySelector<HTMLElement>('#nx-results');
  if (!input || !results) return;
  let activeIndex = -1;

  const renderResults = (): void => {
    if (!results.isConnected) return;
    const en = isEnLang();
    if (!data) {
      results.innerHTML = `<p class="searchEmpty">${en ? 'Loading search data…' : '正在加载搜索数据…'}</p>`;
      return;
    }
    const q = input.value.toLowerCase().trim();
    const projects = data.projects.filter((p) =>
      !q || [p.name, p.headline, p.lead, p.desc, ...p.tags, ...p.env].join(' ').toLowerCase().includes(q),
    ).slice(0, q ? 10 : 6);
    const news = data.news.filter((n) =>
      !q || [n.title, n.source, topicLabel(n.topic), n.brief].join(' ').toLowerCase().includes(q),
    ).slice(0, q ? 10 : 6);

    const projectHtml = projects.length
      ? `<p class="searchGroup">${en ? 'Projects' : '开源项目'}</p><div class="searchResults" role="listbox" aria-label="${en ? 'Project results' : '项目结果'}">${projects.map((p) =>
        `<button type="button" class="searchResult" role="option" aria-selected="false" data-nx-project="${escapeHtml(p.slug)}"><b>${escapeHtml(p.name)}</b><small>${escapeHtml(p.headline || p.desc)}</small></button>`,
      ).join('')}</div>`
      : '';
    const newsHtml = news.length
      ? `<p class="searchGroup">${en ? 'News' : '开源头条'}</p><div class="searchResults" role="listbox" aria-label="${en ? 'News results' : '头条结果'}">${news.map((n) =>
        `<button type="button" class="searchResult" role="option" aria-selected="false" data-nx-news="${escapeHtml(n.title)}"><b>${escapeHtml(n.title)}</b><small>${escapeHtml(n.source)} · ${escapeHtml(topicLabel(n.topic))}</small></button>`,
      ).join('')}</div>`
      : '';
    results.innerHTML = projectHtml + newsHtml ||
      `<p class="searchEmpty">${en ? 'No matching projects or news. Try a project name or keyword.' : '没找到匹配的项目或头条。试试项目名、VPS 或 Cloudflare。'}</p>`;
    activeIndex = -1;
  };

  const moveActive = (step: number): void => {
    const buttons = Array.from(results.querySelectorAll<HTMLElement>('.searchResult'));
    if (!buttons.length) return;
    activeIndex = (activeIndex + step + buttons.length) % buttons.length;
    buttons.forEach((btn, i) => {
      const isActive = i === activeIndex;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    });
    buttons[activeIndex].scrollIntoView({ block: 'nearest' });
  };

  input.addEventListener('input', renderResults);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); moveActive(1); return; }
    if (event.key === 'ArrowUp') { event.preventDefault(); moveActive(-1); return; }
    if (event.key === 'Enter') {
      const buttons = Array.from(results.querySelectorAll<HTMLElement>('.searchResult'));
      if (!buttons.length) return;
      event.preventDefault();
      (buttons[Math.max(activeIndex, 0)] as HTMLButtonElement | undefined)?.click();
    }
  });

  renderResults();
  input.focus();

  if (!data) {
    void fetch('/api/oss/home', { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<HomeData>;
      })
      .then((payload) => {
        if (!payload || !Array.isArray(payload.projects) || !Array.isArray(payload.news)) {
          throw new Error('invalid search payload');
        }
        data = { ...payload, lang: isEnLang() ? 'en' : 'zh' };
        renderResults();
      })
      .catch((error) => {
        console.warn('[terminalShell] search data load failed', error);
        if (!results.isConnected) return;
        results.innerHTML = `<p class="searchEmpty">${isEnLang() ? 'Search is temporarily unavailable. Please retry shortly.' : '搜索数据暂时加载失败，请稍后重试。'}</p>`;
      });
  }
}

function showSearch(): void {
  const top = drawerEntries[drawerEntries.length - 1];
  if (isDrawerOpen() && top?.kind === 'search') {
    const current = document.getElementById('nx-query') as HTMLInputElement | null;
    current?.focus();
    current?.select();
    return;
  }
  const en = isEnLang();
  const body = `<input id="nx-query" class="searchInput" type="search" placeholder="${en ? 'e.g. Immich, TTS or VPS' : '如 Immich、语音合成或 VPS'}" aria-label="${en ? 'Keyword' : '关键词'}" autocomplete="off" spellcheck="false" />
    <div id="nx-results" aria-live="polite"></div>`;
  pushDrawer({ kind: 'search', context: en ? 'Site search' : '站内搜索', title: en ? 'Search projects & news' : '搜索项目与头条', body, after: mountSearch });
}

/* ---------- saved drawer ---------- */
function buildSavedEntry(): DrawerEntry {
  const en = isEnLang();
  const slugs = Array.from(saved);
  let body: string;
  if (!slugs.length) {
    body = `<p class="savedEmpty">${en ? 'No saved items yet. Tap the bookmark icon on a project card to save it here.' : '还没有收藏项目。在首页项目卡片点击书签图标即可保存到本地。'}</p>`;
  } else {
    body = slugs.map((slug) => {
      const p = data?.projects.find((x) => x.slug === slug);
      const name = p?.name || slug;
      const desc = p?.headline || p?.desc || slug;
      const href = `${en ? '/en' : ''}/projects/${encodeURIComponent(slug)}`;
      return `<div class="savedItem">
        <a href="${escapeHtml(href)}"><b>${escapeHtml(name)}</b><small>${escapeHtml(desc)}</small></a>
        <button type="button" class="savedRemove" data-nx-remove-save="${escapeHtml(slug)}">${en ? 'Remove' : '移除'}</button>
      </div>`;
    }).join('');
  }
  return { kind: 'saved', context: en ? 'Saved' : '我的收藏', title: en ? 'Saved projects' : '收藏的项目', body };
}

function showSaved(): void {
  pushDrawer(buildSavedEntry());
}

/* ---------- copy + lightbox ---------- */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          navigator.clipboard.writeText(text),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('clipboard request timed out')), 1000);
          }),
        ]);
        return true;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
  } catch (error) {
    console.warn('[terminalShell] clipboard API failed; trying fallback', error);
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch (error) {
    console.warn('[terminalShell] clipboard fallback failed', error);
    return false;
  }
}

function ensureLightbox(): HTMLElement {
  if (lightbox) return lightbox;
  const el = document.createElement('div');
  el.className = 'nx-lightbox';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', isEnLang() ? 'Screenshot preview' : '截图预览');
  el.innerHTML = `<button type="button" data-lightbox-close aria-label="${isEnLang() ? 'Close' : '关闭'}">×</button><img alt="" />`;
  document.body.appendChild(el);
  el.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target === el || target.closest('[data-lightbox-close]')) closeLightbox();
  });
  lightbox = el;
  return el;
}

function openLightbox(src: string, alt: string): void {
  const el = ensureLightbox();
  const img = el.querySelector<HTMLImageElement>('img');
  if (img) { img.src = src; img.alt = alt; }
  lightboxOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  el.hidden = false;
  syncBodyLock();
  el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
}

function closeLightbox(): void {
  if (!lightbox || lightbox.hidden) return;
  lightbox.hidden = true;
  const img = lightbox.querySelector<HTMLImageElement>('img');
  if (img) img.removeAttribute('src');
  syncBodyLock();
  lightboxOpener?.focus({ preventScroll: true });
  lightboxOpener = null;
}

/* ---------- news page ---------- */
let newsTopic = 'all';
let newsSource = '';
let newsVisible = NEWS_BATCH;

function updateNewsUrl(): void {
  const params = new URLSearchParams(window.location.search);
  if (newsTopic === 'all') params.delete('topic');
  else params.set('topic', newsTopic);
  if (newsSource) params.set('source', newsSource);
  else params.delete('source');
  const qs = params.toString();
  const next = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
  try {
    window.history.replaceState(null, '', next);
  } catch (error) {
    console.warn('[terminalShell] unable to update news URL state', error);
  }
}

function filteredDispatches(): NewsItem[] {
  if (!data) return [];
  return data.news
    .filter((n) => matchesNewsTopic(n, newsTopic))
    .filter((n) => !newsSource || n.source === newsSource);
}

function renderDispatches(): void {
  const el = document.getElementById('dispatches');
  if (!el || !data) return;
  const en = isEnLang();
  const filtered = filteredDispatches();
  const visible = Math.min(newsVisible, filtered.length);
  el.innerHTML = filtered.length
    ? filtered.slice(0, visible).map((n) => {
        const related = n.relatedSlug ? data?.projects.find((p) => p.slug === n.relatedSlug) : null;
        return `<article class="dispatch ${escapeHtml(n.topic)}">
      <div class="details"><strong>${topicLabel(n.topic)}</strong><span>${escapeHtml(n.source)}</span><time datetime="${escapeHtml(dateIso(n))}">${escapeHtml(dateDisplay(n))}</time></div>
      <h3><button type="button" class="read" data-nx-news="${escapeHtml(n.title)}">${escapeHtml(n.title)}</button></h3>
      <p>${escapeHtml(n.brief)}</p>
      ${related ? `<div class="insight"><b>${en ? 'NiuX view' : 'NiuX 观点'}</b><button type="button" data-nx-project="${escapeHtml(related.slug)}" style="color:inherit;text-decoration:underline">${escapeHtml(related.name)}</button></div>` : ''}
      <div class="entryFoot">${related ? `<button type="button" class="related" data-nx-project="${escapeHtml(related.slug)}"><svg aria-hidden="true"><use href="#nx-repo"></use></svg>${escapeHtml(related.name)}</button>` : ''}${n.url.startsWith('/') ? `<a class="original" href="${escapeHtml(n.url)}">${en ? 'Read more' : '阅读全文'} →</a>` : `<a class="original" href="${escapeHtml(n.url)}" target="_blank" rel="noopener noreferrer">${en ? 'Original' : '原文'} →</a>`}</div>
    </article>`;
      }).join('')
    : `<p class="searchEmpty">${en ? 'No news matches this filter.' : '当前筛选下暂无头条。'} <button type="button" class="op" data-nx-news-reset>${en ? 'Clear filters' : '清除筛选'}</button></p>`;

  const expand = document.getElementById('expand') as HTMLButtonElement | null;
  if (expand) {
    const collapsible = filtered.length > NEWS_BATCH;
    const expandedNow = collapsible && visible >= filtered.length;
    const remaining = Math.max(0, filtered.length - visible);
    expand.hidden = !collapsible;
    expand.setAttribute('aria-expanded', String(expandedNow));
    expand.textContent = expandedNow
      ? (en ? 'Collapse news ↑' : '收起头条 ↑')
      : (en ? `Load ${remaining} more ↓` : `加载更多（还剩 ${remaining} 条）↓`);
  }

  const summary = document.getElementById('feedSummary');
  if (summary) {
    const filterNote = newsSource ? (en ? ` · source: ${newsSource}` : ` · 来源：${newsSource}`) : '';
    summary.textContent = filtered.length
      ? (en ? `Showing ${visible} of ${filtered.length} in this filter${filterNote}` : `当前筛选共 ${filtered.length} 条，已显示 ${visible} 条${filterNote}`)
      : (en ? `No items in this filter · ${data.news.length} total` : `当前筛选暂无头条 · 全部 ${data.news.length} 条`);
  }
}

function syncNewsControls(): void {
  const en = isEnLang();
  const scoped = data ? data.news.filter((n) => !newsSource || n.source === newsSource) : [];
  const counts = newsTopicCounts(scoped);
  document.querySelectorAll<HTMLElement>('[data-nx-topic]').forEach((btn) => {
    const topic = btn.dataset.nxTopic || 'all';
    btn.setAttribute('aria-pressed', String(topic === newsTopic));
    const count = btn.querySelector<HTMLElement>('.topicCount');
    if (count) count.textContent = String(counts[topic] ?? 0);
  });
  const sources = document.getElementById('sources') as HTMLSelectElement | null;
  if (sources) sources.value = newsSource;
  const label = document.getElementById('sourceLabel');
  if (label) label.textContent = newsSource || (en ? 'All sources' : '全部来源');
}

/* ---------- bindings ---------- */
function bindSvcTabs(): void {
  const tabs = Array.from(document.querySelectorAll<HTMLElement>('[data-nx-svc]'));
  if (!tabs.length) return;
  const activate = (tab: HTMLElement, focus = false) => {
    const svc = tab.dataset.nxSvc || '';
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
    });
    document.querySelectorAll<HTMLElement>('.svcBody').forEach((panel) => { panel.hidden = panel.id !== `svc-${svc}`; });
    if (focus) tab.focus();
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activate(tab));
    tab.addEventListener('keydown', (event) => {
      let nextIndex = -1;
      if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = tabs.length - 1;
      if (nextIndex < 0) return;
      event.preventDefault();
      activate(tabs[nextIndex], true);
    });
  });
}

function bindHome(): void {
  if (!document.querySelector('[data-nx-home]')) return;
  const filters = document.getElementById('filters') as HTMLSelectElement | null;
  if (filters && data) {
    const envs = ['全部', ...Array.from(new Set(data.projects.flatMap((p) => p.env)))];
    if (!Array.from(filters.options).some((o) => o.value === '全部')) {
      filters.innerHTML = envs.map((e) => `<option value="${escapeHtml(e)}">${e === '全部' ? '全部环境' : escapeHtml(e)}</option>`).join('');
    }
    filters.addEventListener('change', () => {
      environment = filters.value;
      expanded = false;
      const label = document.getElementById('envLabel');
      if (label) label.textContent = environment === '全部' ? '全部环境' : environment;
      filters.parentElement?.classList.toggle('active', environment !== '全部');
      renderShelf();
    });
  }

  document.getElementById('more')?.addEventListener('click', (event) => {
    const more = event.currentTarget as HTMLButtonElement;
    if (more.dataset.clear === 'true' && filters) {
      environment = '全部';
      filters.value = '全部';
      const label = document.getElementById('envLabel');
      if (label) label.textContent = '全部环境';
      filters.parentElement?.classList.remove('active');
      expanded = false;
      renderShelf();
      return;
    }
    expanded = !expanded;
    renderShelf();
    if (!expanded) {
      document.getElementById('projects')?.scrollIntoView();
    } else {
      document.querySelector<HTMLElement>('#shelf .introCard:nth-child(5) button')?.focus({ preventScroll: true });
    }
  });

  document.getElementById('digestTopics')?.addEventListener('click', (event) => {
    const btn = (event.target as HTMLElement).closest<HTMLElement>('[data-nx-digest-topic]');
    if (!btn) return;
    digestTopic = btn.dataset.nxDigestTopic || 'all';
    digestVisible = DIGEST_BATCH;
    renderDigest();
  });

  document.getElementById('digestMore')?.addEventListener('click', () => {
    const total = digestFiltered().length;
    if (digestVisible >= total) digestVisible = DIGEST_BATCH;
    else digestVisible = Math.min(total, digestVisible + DIGEST_BATCH);
    renderDigest();
  });

  bindSvcTabs();
  renderShelf();
  renderDigest();
}

function bindNews(): void {
  if (!document.querySelector('[data-nx-news-page]') || !data) return;
  const en = isEnLang();
  const params = new URLSearchParams(window.location.search);
  const topicParam = params.get('topic') || '';
  newsTopic = VALID_TOPICS.includes(topicParam) ? topicParam : 'all';
  newsSource = params.get('source') || '';
  newsVisible = NEWS_BATCH;

  const sources = document.getElementById('sources') as HTMLSelectElement | null;
  if (sources) {
    const names = Array.from(new Set(data.news.map((n) => n.source).filter(Boolean)));
    if (newsSource && !names.includes(newsSource)) newsSource = '';
    sources.innerHTML = `<option value="">${en ? 'All sources' : '全部来源'}</option>` +
      names.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
    sources.value = newsSource;
    sources.addEventListener('change', () => {
      newsSource = sources.value;
      newsVisible = NEWS_BATCH;
      syncNewsControls();
      updateNewsUrl();
      renderDispatches();
    });
  }

  const topicButtons = Array.from(document.querySelectorAll<HTMLElement>('[data-nx-topic]'));
  const topicsWrap = document.getElementById('topics');
  topicButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      newsTopic = btn.dataset.nxTopic || 'all';
      newsVisible = NEWS_BATCH;
      syncNewsControls();
      updateNewsUrl();
      renderDispatches();
    });
  });
  topicsWrap?.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const idx = topicButtons.indexOf(document.activeElement as HTMLElement);
    if (idx < 0) return;
    event.preventDefault();
    const nextIdx = event.key === 'ArrowLeft'
      ? (idx - 1 + topicButtons.length) % topicButtons.length
      : event.key === 'ArrowRight'
        ? (idx + 1) % topicButtons.length
        : event.key === 'Home' ? 0 : topicButtons.length - 1;
    topicButtons[nextIdx].focus();
    topicButtons[nextIdx].click();
  });

  document.getElementById('expand')?.addEventListener('click', () => {
    const total = filteredDispatches().length;
    if (newsVisible >= total) newsVisible = NEWS_BATCH;
    else newsVisible = Math.min(total, newsVisible + NEWS_BATCH);
    renderDispatches();
  });

  syncNewsControls();
  renderDispatches();
}

function resetNewsFilters(): void {
  newsTopic = 'all';
  newsSource = '';
  newsVisible = NEWS_BATCH;
  syncNewsControls();
  updateNewsUrl();
  renderDispatches();
}

function bindLookup(): void {
  document.querySelectorAll<HTMLFormElement>('form#lookup').forEach((form) => {
    const input = form.querySelector<HTMLInputElement>('#prefix');
    const select = form.querySelector<HTMLSelectElement>('#suffix');
    const errorEl = form.parentElement?.querySelector<HTMLElement>('[data-lookup-error], [data-domain-error]') ||
      document.querySelector<HTMLElement>('[data-lookup-error], [data-domain-error]');
    if (!input) return;
    const clearError = () => {
      if (errorEl) { errorEl.hidden = true; errorEl.textContent = ''; }
      input.removeAttribute('aria-invalid');
    };
    const showError = (message: string) => {
      if (errorEl) { errorEl.textContent = message; errorEl.hidden = false; }
      input.setAttribute('aria-invalid', 'true');
      input.focus();
    };
    input.addEventListener('input', clearError);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const en = isEnLang();
      const value = input.value.trim().toLowerCase();
      if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value)) {
        showError(en
          ? 'Use letters or numbers; hyphens may only appear in the middle, e.g. my-docs.'
          : '使用字母或数字，短横线只能放在中间，例如 my-docs。');
        return;
      }
      const rawSuffix = select?.value || '.niux.com';
      const suffix = rawSuffix.startsWith('.') ? rawSuffix : `.${rawSuffix}`;
      clearError();
      window.location.href = `/register/${encodeURIComponent(`${value}${suffix}`)}`;
    });
  });
}

function bindGeoForm(): void {
  const form = document.getElementById('geoForm') as HTMLFormElement | null;
  if (!form) return;
  const input = form.querySelector<HTMLInputElement>('#geoUrl, [name="domain"]');
  const errorEl = form.querySelector<HTMLElement>('[data-geo-error]') ||
    form.parentElement?.querySelector<HTMLElement>('[data-geo-error]') ||
    document.querySelector<HTMLElement>('[data-geo-error]');
  if (!input) return;
  const clearError = () => {
    if (errorEl) { errorEl.hidden = true; errorEl.textContent = ''; }
    input.removeAttribute('aria-invalid');
  };
  const showError = (message: string) => {
    if (errorEl) { errorEl.textContent = message; errorEl.hidden = false; }
    input.setAttribute('aria-invalid', 'true');
    input.focus();
  };
  input.addEventListener('input', clearError);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const en = isEnLang();
    const raw = input.value.trim();
    if (!raw) {
      showError(en ? 'Enter your project URL, e.g. https://your-project.example' : '请输入项目网址，例如 https://your-project.example');
      return;
    }
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
    let url: URL;
    try {
      url = new URL(withScheme);
    } catch (error) {
      console.warn('[terminalShell] invalid GEO URL input', error);
      showError(en ? 'Enter a valid URL, e.g. https://your-project.example' : '请输入有效网址，例如 https://your-project.example');
      return;
    }
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.') || /\s/.test(url.hostname)) {
      showError(en ? 'Enter a valid http(s) URL, e.g. https://your-project.example' : '请输入有效的 http(s) 网址，例如 https://your-project.example');
      return;
    }
    clearError();
    const base = en ? '/en/geo-studio' : '/geo-studio';
    window.location.href = `${base}?domain=${encodeURIComponent(url.hostname)}`;
  });
}

function bindDetail(): void {
  if (!document.querySelector('[data-nx-detail-page]')) return;
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-nx-toc] [data-toc-link]'));
  if (!links.length) return;
  const map = new Map<string, HTMLAnchorElement>();
  links.forEach((link) => {
    const id = link.dataset.tocLink;
    if (id) map.set(id, link);
  });
  const sections = Array.from(map.keys())
    .map((id) => document.getElementById(id))
    .filter((el): el is HTMLElement => !!el);
  const setActive = (id: string) => {
    links.forEach((link) => {
      const on = link.dataset.tocLink === id;
      link.classList.toggle('is-active', on);
      if (on) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  };
  if (!sections.length) return;
  let ticking = false;
  const pickActive = () => {
    ticking = false;
    const anchor = window.innerHeight * 0.18;
    let current = sections[0].id;
    for (const sec of sections) {
      if (sec.getBoundingClientRect().top <= anchor) current = sec.id;
    }
    setActive(current);
  };
  const schedulePick = () => {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(pickActive);
  };
  links.forEach((link) => {
    link.addEventListener('click', () => {
      const id = link.dataset.tocLink;
      if (id) setActive(id);
      window.requestAnimationFrame(schedulePick);
    });
  });
  window.addEventListener('scroll', schedulePick, { passive: true });
  window.addEventListener('resize', schedulePick);
  pickActive();
}

function bindMobileAndRail(): void {
  const menuBtn = document.getElementById('mobileMenu');
  const setNavOpen = (open: boolean) => {
    document.body.classList.toggle('nav-open', open);
    menuBtn?.setAttribute('aria-expanded', String(open));
  };
  menuBtn?.addEventListener('click', () => setNavOpen(!document.body.classList.contains('nav-open')));

  const railBtn = document.getElementById('railToggle');
  const applyRail = (collapsed: boolean) => {
    document.body.classList.toggle('rail-collapsed', collapsed);
    if (railBtn) {
      railBtn.setAttribute('aria-expanded', String(!collapsed));
      railBtn.setAttribute('aria-label', collapsed
        ? (isEnLang() ? 'Expand sidebar' : '展开侧栏')
        : (isEnLang() ? 'Collapse sidebar' : '收起侧栏'));
    }
  };
  if (railBtn) {
    applyRail(document.body.classList.contains('rail-collapsed'));
    railBtn.addEventListener('click', () => {
      const collapsed = !document.body.classList.contains('rail-collapsed');
      applyRail(collapsed);
      try {
        localStorage.setItem(RAIL_KEY, collapsed ? 'collapsed' : 'expanded');
      } catch (error) {
        console.warn('[terminalShell] unable to persist sidebar preference', error);
      }
    });
  }

  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('.sidebar a')) setNavOpen(false);
    if (target.closest('#mobileMenu') || target.closest('.sidebar')) return;
    setNavOpen(false);
  });
}

function ensureProgress(): HTMLElement {
  let el = document.querySelector<HTMLElement>('.nx-progress');
  if (!el) {
    el = document.createElement('div');
    el.className = 'nx-progress';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  return el;
}

function bindProgress(): void {
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const link = target?.closest<HTMLAnchorElement>('a[href]');
    if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || (event as MouseEvent).button !== 0) return;
    const href = link.getAttribute('href') || '';
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) return;
    try {
      const url = new URL(href, window.location.origin);
      if (url.origin !== window.location.origin || url.pathname.startsWith('/api/')) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      const bar = ensureProgress();
      bar.classList.add('is-active');
      bar.style.width = '70%';
    } catch (error) {
      console.warn('[terminalShell] link navigation check failed', error);
    }
  });
  window.addEventListener('pageshow', () => {
    const bar = document.querySelector<HTMLElement>('.nx-progress');
    if (!bar) return;
    bar.classList.remove('is-active');
    bar.style.width = '0';
  });
}

function bindGlobal(): void {
  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (!target) return;

    if (target.closest('[data-nx-login]')) {
      event.preventDefault();
      openAuthDialog();
      return;
    }
    if (target.closest('[data-nx-close]') || target === overlay) { closeDrawer(); return; }
    if (target.closest('[data-nx-back]')) { popDrawer(); return; }

    const projectBtn = target.closest<HTMLElement>('[data-nx-project]');
    if (projectBtn) { showProject(projectBtn.dataset.nxProject || ''); return; }

    const checklistBtn = target.closest<HTMLElement>('[data-nx-checklist]');
    if (checklistBtn) { showChecklist(checklistBtn.dataset.nxChecklist || ''); return; }

    const connectBtn = target.closest<HTMLElement>('[data-nx-connect]');
    if (connectBtn) { showConnect(connectBtn.dataset.nxConnect || ''); return; }

    const encodedNewsBtn = target.closest<HTMLElement>('[data-nx-news-encoded]');
    if (encodedNewsBtn) {
      try {
        const parsed = JSON.parse(decodeURIComponent(encodedNewsBtn.dataset.nxNewsEncoded || '')) as NewsItem;
        if (parsed?.title) showNewsItem(parsed);
      } catch (error) {
        console.warn('[terminalShell] invalid encoded news payload', error);
        showToast(isEnLang() ? 'Unable to open this item' : '无法打开该头条', 'error');
      }
      return;
    }

    const newsBtn = target.closest<HTMLElement>('[data-nx-news]');
    if (newsBtn) { showNews(newsBtn.dataset.nxNews || ''); return; }

    const removeSavedBtn = target.closest<HTMLElement>('[data-nx-remove-save]');
    if (removeSavedBtn) {
      saved.delete(removeSavedBtn.dataset.nxRemoveSave || '');
      persistSaved();
      syncSavedUi();
      refreshSavedDrawer();
      showToast(isEnLang() ? 'Removed from saved' : '已取消收藏', 'info');
      return;
    }

    const saveBtn = target.closest<HTMLElement>('[data-nx-save]');
    if (saveBtn) {
      const slug = saveBtn.dataset.nxSave || '';
      if (!slug) return;
      const next = !saved.has(slug);
      if (next) saved.add(slug); else saved.delete(slug);
      persistSaved();
      syncSavedUi();
      refreshSavedDrawer();
      showToast(next
        ? (isEnLang() ? 'Saved to your library' : '已收藏，可在右上角收藏夹查看')
        : (isEnLang() ? 'Removed from saved' : '已取消收藏'), next ? 'success' : 'info');
      return;
    }

    if (target.closest('[data-nx-saved]')) { showSaved(); return; }
    if (target.closest('[data-nx-search]')) { showSearch(); return; }

    const copyBtn = target.closest<HTMLElement>('[data-nx-copy]');
    if (copyBtn) {
      const text = copyBtn.dataset.nxCopy || '';
      if (!text) return;
      void copyText(text).then((ok) => {
        showToast(ok
          ? (isEnLang() ? 'Repository URL copied' : '已复制仓库地址')
          : (isEnLang() ? 'Copy failed; select and copy manually' : '复制失败，请手动选择并复制'), ok ? 'success' : 'error');
      });
      return;
    }

    const lightboxBtn = target.closest<HTMLElement>('[data-nx-lightbox]');
    if (lightboxBtn) {
      const src = lightboxBtn.dataset.nxLightbox || '';
      if (!src) return;
      const img = lightboxBtn.querySelector('img');
      openLightbox(src, img?.alt || '');
      return;
    }

    if (target.closest('[data-nx-news-reset]')) { resetNewsFilters(); return; }
  });

  backBtn?.addEventListener('click', popDrawer);

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') { trapDrawerFocus(event); return; }
    if (event.key === 'Escape') {
      if (isLightboxOpen()) { closeLightbox(); return; }
      if (hasOpenUiModal()) return;
      if (isDrawerOpen()) { closeDrawer(); return; }
      if (document.body.classList.contains('nav-open')) {
        document.body.classList.remove('nav-open');
        document.getElementById('mobileMenu')?.setAttribute('aria-expanded', 'false');
      }
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      showSearch();
    }
  });

  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('.sidebar a')) return;
    if (target.closest('#mobileMenu') || target.closest('.sidebar')) return;
    if (document.body.classList.contains('nav-open')) {
      document.body.classList.remove('nav-open');
      document.getElementById('mobileMenu')?.setAttribute('aria-expanded', 'false');
    }
  });

  window.addEventListener('storage', (event) => {
    if (event.key !== SAVED_KEY) return;
    const next = loadSaved();
    saved.clear();
    next.forEach((slug) => saved.add(slug));
    syncSavedUi();
    if (document.querySelector('[data-nx-home]')) renderShelf();
    refreshSavedDrawer();
  });
}

function buildGlobe(): void {
  const globe = document.getElementById('globe-ring');
  if (!globe) return;
  const times = (n: number, fn: (i: number) => string) => Array.from({ length: n }, (_, i) => fn(i)).join('');
  globe.innerHTML = `<g fill="none" stroke="currentColor" stroke-width=".8"><circle r="99"/>${times(8, (i) => `<ellipse rx="${12 * i + 2}" ry="99"/>`)}${times(15, (i) => {
    const y = (i - 7) * 12; const w = Math.sqrt(99 * 99 - y * y);
    return `<path d="M${-w} ${y}Q0 ${y + w * 0.32} ${w} ${y}"/>`;
  })}</g>`;
}

function init(): void {
  buildGlobe();
  syncSavedUi();
  bindGlobal();
  bindMobileAndRail();
  bindProgress();
  bindLookup();
  bindGeoForm();
  bindHome();
  bindNews();
  bindDetail();
}

// v5 视图复用同一套抽屉/灯箱/收藏状态，避免维护两套弹层。
(window as Window & { NX_V5?: Record<string, unknown> }).NX_V5 = {
  pushDrawer,
  closeDrawer,
  openLightbox,
  escapeHtml,
  isSaved: (slug: string) => saved.has(slug),
  toggleSaved: (slug: string) => {
    const next = !saved.has(slug);
    if (next) saved.add(slug); else saved.delete(slug);
    persistSaved();
    syncSavedUi();
    refreshSavedDrawer();
    return next;
  },
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
