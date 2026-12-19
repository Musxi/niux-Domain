/** v5 项目库交互：环境、类型、排序、卡片/列表视图；数据全部来自 #nx-home-data。 */
import { envLabel, shell, esc, fmtNum, v5Data, syncLanguageLink, type V5Project } from './terminalV5Data';
import {libraryShelf,repositoryTotals} from './terminalDiscovery';

function initLibrary(): void {
  const maybeRoot = document.querySelector<HTMLElement>('[data-v5-projects]');
  const maybeData = v5Data();
  if (!maybeRoot || !maybeData) return;
  const root = maybeRoot;
  const data = maybeData;
  const isEn = data.lang === 'en';
  const overview = data.overview;
  const projects = data.projects;
  const params = new URLSearchParams(window.location.search);
  const TYPES = ['cloud', 'selfhost', 'ai', 'dev'];
  const unique = <T,>(list: T[]): T[] => Array.from(new Set(list));
  const ALL_ENVS = ['全部', ...unique(projects.flatMap((p) => p.env))];
  const rawEnv = params.get('env') ?? params.get('lib_env') ?? '';
  const rawType = params.get('type') ?? params.get('lib_type') ?? '';
  const rawSort = params.get('sort') ?? params.get('lib_sort') ?? '';
  const rawLayout = params.get('layout') ?? params.get('lib_layout') ?? '';
  const state = {
    env: ALL_ENVS.includes(rawEnv) ? rawEnv : '全部',
    type: TYPES.includes(rawType) ? rawType : '全部',
    sort: ['commits', 'stars', 'news'].includes(rawSort) ? rawSort : 'commits',
    view: rawLayout === 'list' ? 'list' : 'blocks',
  };
  const $ = <T extends HTMLElement = HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;
  const copy = isEn ? {
    stats: [
      { label: 'Projects', unit: 'deduplicated' },
      { label: 'Environments', unit: 'targets' },
      { label: 'Recorded commits', unit: 'commits' },
      { label: 'Linked news', unit: 'items linked to projects' },
    ],
    allEnvs: 'All environments',
    allTypes: 'All types',
    openProject: (name: string) => `Open ${name} project details`,
    previewAlt: (name: string) => `${name} project preview`,
    projectsCount: (n: number) => `${n} projects`,
    commitsCount: (n: string) => `${n} commits`,
    newsCount: (n: number) => `${n} updates`,
    trend52: '52-week commit trend',
    weekShort: '52w',
    stackTitle: 'Language mix',
    viewDetails: 'View details',
    domain: 'Domain',
    geo: 'GEO audit',
    details: 'Details',
    save: 'Save',
    envAria: 'environment',
    viewLabel: 'NiuX view',
    needsLabel: 'Before you deploy',
  } : {
    stats: [
      { label: '收录项目', unit: '个（去重）' },
      { label: '部署环境', unit: '种' },
      { label: '快照累计提交', unit: '次' },
      { label: '关联开源头条', unit: '条已连接到项目' },
    ],
    allEnvs: '全部环境',
    allTypes: '全部类型',
    openProject: (name: string) => `查看 ${name} 项目详情`,
    previewAlt: (name: string) => `${name} 项目配图`,
    projectsCount: (n: number) => `${n} 个项目`,
    commitsCount: (n: string) => `${n} 次提交`,
    newsCount: (n: number) => `${n} 条快讯`,
    trend52: '近 52 周提交趋势',
    weekShort: '52 周',
    stackTitle: '技术栈语言占比',
    viewDetails: '查看详情',
    domain: '配域名',
    geo: '测 GEO',
    details: '详情',
    save: '收藏',
    envAria: '部署环境',
    viewLabel: 'NiuX 观点',
    needsLabel: '部署前置',
  };
  const newsCount = (slug: string) => data.news.filter((n) => n.relatedSlug === slug).length;
  const repos = repositoryTotals(projects);
  const typeLabel = (key: string) => overview.trends[key]?.label || key;

  function renderStats(): void {
    const stats = [
      { label: copy.stats[0].label, value: String(projects.length), unit: copy.stats[0].unit },
      { label: copy.stats[1].label, value: String(unique(projects.flatMap((p) => p.env)).length), unit: copy.stats[1].unit },
      {label:isEn?'Repository commits':'仓库提交合计',value:fmtNum(repos.commits),unit:repos.count+(isEn?' repos':' 个仓库去重')},
      { label: copy.stats[3].label, value: String(data.news.filter((n) => n.relatedSlug).length), unit: copy.stats[3].unit },
    ];
    const el = $('libStats');
    if (el) el.innerHTML = stats.map((s) => `<div class="libStat"><small>${esc(s.label)}</small><b>${esc(s.value)}</b><span>${esc(s.unit)}</span></div>`).join('');
  }

  function renderEnvs(): void {
    const el = $('libEnvs');
    if (!el) return;
    el.innerHTML = ALL_ENVS.map((env) => {
      const count = env === '全部' ? projects.length : projects.filter((p) => p.env.includes(env)).length;
      return `<button type="button" class="libEnvChip" data-env-chip="${esc(env)}" aria-pressed="${state.env === env}">${env === '全部' ? copy.allEnvs : esc(envLabel(env, data.lang))}<span>${count}</span></button>`;
    }).join('');
  }

  function renderTypeSelect(): void {
    const sel = $<HTMLSelectElement>('libType');
    if (!sel) return;
    sel.innerHTML = `<option value="全部">${copy.allTypes}</option>${TYPES.map((k) => `<option value="${k}">${esc(typeLabel(k))}</option>`).join('')}`;
    sel.value = state.type;
  }

  function filteredList(): V5Project[] {
    return projects.filter((p) => (state.env === '全部' || p.env.includes(state.env)) && (state.type === '全部' || p.types.includes(state.type)));
  }
  function sortList(list: V5Project[]): V5Project[] {
    return list.slice().sort((a, b) => {
      if (state.sort === 'stars') return b.stars - a.stars;
      if (state.sort === 'news') return newsCount(b.slug) - newsCount(a.slug) || b.commits - a.commits;
      return b.commits - a.commits || b.stars - a.stars;
    });
  }


  function renderShelf(): void {
    const items = sortList(filteredList());
    root.querySelectorAll<HTMLElement>('#libView [data-view]').forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.view === state.view)));
    const shelf = $('libShelf');
    if (shelf) shelf.innerHTML = libraryShelf(data, items, state.view);
    shell()?.syncSavedUi();
    const target = Array.from(shelf?.querySelectorAll<HTMLElement>('[data-slug]') || []).find(x=>x.dataset.slug===params.get('project'));
    target?.classList.add('located');
    const empty = $('libEmpty');
    if (empty) empty.hidden = items.length > 0;
    const p = new URLSearchParams(window.location.search);
    ['lib_env', 'lib_type', 'lib_sort', 'lib_layout'].forEach((key) => p.delete(key));
    if (state.view === 'blocks') p.delete('layout'); else p.set('layout', state.view);
    if (state.sort === 'commits') p.delete('sort'); else p.set('sort', state.sort);
    if (state.type === '全部') p.delete('type'); else p.set('type', state.type);
    if (state.env === '全部') p.delete('env'); else p.set('env', state.env);
    syncLanguageLink(p);
    const q = p.toString();
    try {
      window.history.replaceState(null, '', `${window.location.pathname}${q ? `?${q}` : ''}${window.location.hash || ''}`);
    } catch (error) {
      console.warn('[terminalLibrary] unable to update URL state', error);
    }
  }

  function bindEvents(): void {
    document.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null;
      if (!target || !root.contains(target)) return;
      const chip = target.closest<HTMLElement>('[data-env-chip]');
      if (chip) {
        const nextEnv = chip.dataset.envChip || '全部';
        if (nextEnv !== state.env) { state.env = nextEnv; renderEnvs(); renderShelf(); }
        return;
      }
      const viewBtn = target.closest<HTMLElement>('[data-view]');
      if (viewBtn) {
        const nextView = viewBtn.dataset.view === 'list' ? 'list' : 'blocks';
        if (nextView !== state.view) { state.view = nextView; renderShelf(); }
        return;
      }
    });
    const sort = $<HTMLSelectElement>('libSort');
    if (sort) {
      sort.value = state.sort;
      sort.addEventListener('change', () => { state.sort = sort.value; renderShelf(); });
    }
    const type = $<HTMLSelectElement>('libType');
    type?.addEventListener('change', () => { state.type = type.value; renderShelf(); });
  }

  renderStats();
  renderEnvs();
  renderTypeSelect();
  renderShelf();
  root.querySelector('.located')?.scrollIntoView({block:'center'});
  bindEvents();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initLibrary);
else initLibrary();
