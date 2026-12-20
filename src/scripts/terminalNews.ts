/** v5 开源头条页：双 Tab（精选 / 动态流）+ 标签与项目维度单选筛选 + 右栏生态看板与项目库索引。 */
import { envLabel, storySource } from './terminalV5Data';
import { relatedPanel } from './terminalDiscovery';
import {
  filterNewsItems, initialNewsTab, newsFilterActive, newsFilterOptions, sanitizeNewsFilterState,
  type NewsFilterOptions, type NewsFilterState,
} from '../lib/ossNewsFilter';
import { ecoBarsSvg, esc, fmtNum, fmtStars, projectUpdateOf, resolveArt, spark, typeLabelOf, v5Data, syncLanguageLink, type V5News, type V5Project } from './terminalV5Data';

function initNews(): void {
  const maybeData = v5Data();
  const maybePage = document.querySelector<HTMLElement>('[data-v5-news-page]');
  if (!maybeData || !maybePage) return;
  const data = maybeData;
  const page = maybePage;
  const isEn = data.lang === 'en';
  const overview = data.overview;
  if (window.innerWidth <= 1040) {
    page.querySelectorAll<HTMLDetailsElement>('.newsSide details').forEach(el=>el.open=false);
  }
  const params = new URLSearchParams(window.location.search);
  const state: NewsFilterState & { limit: number; libEnv: string } = {
    tab: initialNewsTab(data.news, params.get('tab')),
    tag: params.get('tag') || '',
    env: params.get('env') || '',
    type: params.get('type') || '',
    lang: params.get('lang') || '',
    source: params.get('source') || '',
    project: params.get('project') || '',
    limit: 5,
    libEnv: '全部',
  };
  const sortedNews = data.news.map((n, index) => ({ ...n, index }));
  const $ = <T extends HTMLElement = HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;
  let filterOpen = $('filterToggle')?.getAttribute('aria-expanded') === 'true';
  const projectBySlug = (slug: string) => data.projects.find((p) => p.slug === slug);
  const projectOf = (n: Pick<V5News, 'relatedSlug'>) => (n.relatedSlug ? projectBySlug(n.relatedSlug) : undefined);

  const projectSlugs = data.projects.map((p) => p.slug);

  const copy = isEn ? {
    kindHeadlines: 'Curated',
    kindUpdates: 'Live',
    reset: 'Reset filters',
    filterToggle: 'Filters',
    filterHide: 'Hide filters',
    activeLabel: 'Selected',
    removeFilter: (label: string) => `Remove filter: ${label}`,
    allFilter: 'All',
    tagFilter: 'Tags',
    envFilter: 'Deploy',
    typeFilter: 'Type',
    languageFilter: 'Language',
    sourceFilter: 'Source',
    tagLabel: 'Filter by tag',
    envLabel: 'Filter by deployment environment',
    typeLabel: 'Filter by project type',
    langLabel: 'Filter by primary language',
    sourceLabel: 'Filter by source',
    relatedProject: 'Related project',
    clearProject: 'Clear related project filter',
    clearProjectText: 'Clear ✕',
    loadMore: (n: number) => `Load more (${n} left) ↓`,
    summary: (kind: string, total: number, shown: number) => `${kind} ${total} · showing ${shown}`,
    empty: 'No items match this filter.',
    emptyReset: 'Reset filters',
    ecoTotal: (commits: string, count: number) => `<b>${commits}</b><span>52-week commits · ${count} project snapshots</span>`,
    why: 'Why it matters',
    ecoStory: 'Ecosystem story',
    ecoUpdate: 'Ecosystem update',
    badgeDefault: 'Curated',
    openProject: (name: string) => `Open ${name} project details`,
    enlargeProject: (name: string) => `Enlarge ${name} preview`,
    libNote: (list: number, total: number) => `Dedup index: ${list} / ${total} projects · sorted by 52-week commits · click a project for its profile and related items`,
    libMeta: (type: string, language: string, count: number) => `${type} · ${language} · ${count} updates`,
  } : {
    kindHeadlines: '精选',
    kindUpdates: '动态流',
    reset: '重置筛选',
    filterToggle: '筛选',
    filterHide: '收起筛选',
    activeLabel: '已选',
    removeFilter: (label: string) => `移除筛选：${label}`,
    allFilter: '全部',
    tagFilter: '标签',
    envFilter: '部署',
    typeFilter: '类型',
    languageFilter: '语言',
    sourceFilter: '来源',
    tagLabel: '按标签筛选',
    envLabel: '按部署环境筛选',
    typeLabel: '按项目类型筛选',
    langLabel: '按主语言筛选',
    sourceLabel: '按来源筛选',
    relatedProject: '关联项目',
    clearProject: '清除关联项目筛选',
    clearProjectText: '清除 ✕',
    loadMore: (n: number) => `加载更多（还剩 ${n} 条）↓`,
    summary: (kind: string, total: number, shown: number) => `${kind} ${total} 条 · 已显示 ${shown} 条`,
    empty: '当前筛选没有符合条件的内容。',
    emptyReset: '重置筛选',
    ecoTotal: (commits: string, count: number) => `<b>${commits}</b><span>52 周累计提交 · ${count} 个项目快照</span>`,
    why: 'NiuX 观点',
    ecoStory: '生态',
    ecoUpdate: '生态动态',
    badgeDefault: '精选',
    openProject: (name: string) => `查看 ${name} 项目详情`,
    enlargeProject: (name: string) => `放大查看 ${name} 配图`,
    libNote: (list: number, total: number) => `去重索引：${list} / ${total} 个项目 · 按 52 周提交排序 · 点击项目查看档案与相关内容`,
    libMeta: (type: string, language: string, count: number) => `${type} · ${language} · ${count} 条快讯`,
  };


  function chipHtml(attr: string, value: string, label: string, pressed: boolean): string {
    return `<button type="button" class="filterChip" ${attr}="${esc(value)}" aria-pressed="${pressed}">${esc(label)}</button>`;
  }

  type FilterFocusAttr = 'data-filter-tag' | 'data-filter-env' | 'data-filter-type' | 'data-filter-lang' | 'data-filter-source' | 'data-clear-filter';
  const FILTER_FOCUS_ATTRS: FilterFocusAttr[] = ['data-filter-tag', 'data-filter-env', 'data-filter-type', 'data-filter-lang', 'data-filter-source', 'data-clear-filter'];
  const CLEAR_TO_FILTER: Record<string, FilterFocusAttr> = {
    tag: 'data-filter-tag', env: 'data-filter-env', type: 'data-filter-type', lang: 'data-filter-lang', source: 'data-filter-source',
  };

  function captureFilterFocus(): { attr: FilterFocusAttr; value: string } | null {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !page.contains(active)) return null;
    for (const attr of FILTER_FOCUS_ATTRS) {
      if (active.hasAttribute(attr)) return { attr, value: active.getAttribute(attr) || '' };
    }
    return null;
  }

  function restoreFilterFocus(focus: { attr: FilterFocusAttr; value: string } | null): void {
    if (!focus) return;
    const findChip = (attr: FilterFocusAttr, value: string) => Array.from(page.querySelectorAll<HTMLElement>(`[${attr}]`))
      .find((el) => (el.getAttribute(attr) || '') === value);
    const target = findChip(focus.attr, focus.value)
      || (focus.attr === 'data-clear-filter' ? findChip(CLEAR_TO_FILTER[focus.value] || 'data-filter-tag', '') : undefined);
    if (target) target.focus({ preventScroll: true });
    else if (focus.attr === 'data-clear-filter') $('filterToggle')?.focus({ preventScroll: true });
  }

  function renderFilters(options: NewsFilterOptions): void {
    const tags = $('fTags');
    if (tags) tags.innerHTML = [chipHtml('data-filter-tag', '', copy.allFilter, !state.tag), ...options.tags.map((tag) => chipHtml('data-filter-tag', tag, tag, state.tag === tag))].join('');
    const envs = $('fEnvChips');
    if (envs) envs.innerHTML = [chipHtml('data-filter-env', '', copy.allFilter, !state.env), ...options.envs.map((env) => chipHtml('data-filter-env', env, envLabel(env, data.lang), state.env === env))].join('');
    const types = $('fTypeChips');
    if (types) types.innerHTML = [chipHtml('data-filter-type', '', copy.allFilter, !state.type), ...options.types.map((value) => chipHtml('data-filter-type', value, typeLabelOf(data, value), state.type === value))].join('');
    const langs = $('fLangChips');
    if (langs) langs.innerHTML = [chipHtml('data-filter-lang', '', copy.allFilter, !state.lang), ...options.langs.map((value) => chipHtml('data-filter-lang', value, value, state.lang === value))].join('');
    const sources = $('fSourceChips');
    if (sources) sources.innerHTML = [chipHtml('data-filter-source', '', copy.allFilter, !state.source), ...options.sources.map((value) => chipHtml('data-filter-source', value, value, state.source === value))].join('');
  }

  function applyFilterOpen(open: boolean): void {
    filterOpen = open;
    const toggle = $('filterToggle');
    if (toggle) toggle.setAttribute('aria-expanded', String(open));
    const panel = $('feedFilters');
    if (panel) panel.hidden = !open;
    const label = $('filterToggleText');
    if (label) label.textContent = open ? copy.filterHide : copy.filterToggle;
  }

  function renderActiveFilters(): void {
    const active = [
      state.tag ? { key: 'tag', label: copy.tagFilter, value: state.tag } : null,
      state.env ? { key: 'env', label: copy.envFilter, value: envLabel(state.env, data.lang) } : null,
      state.type ? { key: 'type', label: copy.typeFilter, value: typeLabelOf(data, state.type) } : null,
      state.lang ? { key: 'lang', label: copy.languageFilter, value: state.lang } : null,
      state.source ? { key: 'source', label: copy.sourceFilter, value: state.source } : null,
    ].filter((entry): entry is { key: string; label: string; value: string } => Boolean(entry));
    const wrap = $('activeFilters');
    if (wrap) {
      wrap.hidden = !active.length;
      wrap.innerHTML = active.length
        ? `<span class="filterActiveLabel">${esc(copy.activeLabel)}</span>${active.map(({ key, label, value }) => `<button type="button" class="filterActiveChip" data-clear-filter="${key}" aria-label="${esc(copy.removeFilter(label))}"><span class="filterActiveKey">${esc(label)}</span>${esc(value)}<span class="filterActiveX" aria-hidden="true">✕</span></button>`).join('')}`
        : '';
    }
    const count = $('filterCount');
    if (count) {
      const total = active.length + (state.project ? 1 : 0);
      count.hidden = total === 0;
      count.textContent = String(total);
    }
  }

  function syncUrl(): void {
    const p = new URLSearchParams(window.location.search);
    const set = (key: string, value: string, defaultValue: string) => {
      if (value === defaultValue) p.delete(key);
      else p.set(key, value);
    };
    set('tab', state.tab, initialNewsTab(data.news, null));
    set('tag', state.tag, '');
    set('env', state.env, '');
    set('type', state.type, '');
    set('lang', state.lang, '');
    set('source', state.source, '');
    set('project', state.project, '');
    syncLanguageLink(p, state.tab);
    const q = p.toString();
    try {
      window.history.replaceState(null, '', `${window.location.pathname}${q ? `?${q}` : ''}${window.location.hash || ''}`);
    } catch (error) {
      console.warn('[terminalNews] unable to update URL state', error);
    }
  }

  function feedThumbHtml(project: V5Project, n: V5News, cls = ''): string {
    const art = resolveArt(project);
    const img = art.src ? `<img src="${esc(art.src)}" alt="${esc(project.name)} ${isEn ? 'project preview' : '项目配图'}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.hidden=true;this.parentElement.classList.add('is-fallback')">` : '';
    const zoom = project.gallery.some(a=>a.src===art.src);
    const action = zoom ? `data-nx-lightbox="${esc(art.src)}"` : `data-news-id="${esc(n.id)}"`;
    const label = zoom ? copy.enlargeProject(project.name) : (isEn?'Read: ':'阅读头条：')+n.title;
    return `<button type="button" class="nx-thumb feedThumb${cls ? ` ${cls}` : ''}${art.src ? ' is-zoomable' : ' is-fallback'}" data-lang="${esc(project.language.toLowerCase())}" ${action} aria-label="${esc(label)}">${img}<span class="nx-fallback" aria-hidden="true"><b>${esc(project.name)}</b><small>${esc(project.repo)}</small><em>${esc(project.language)}</em></span></button>`;
  }

  function headlineItemHtml(n: V5News & { index: number }): string {
    const project = projectOf(n);
    return `<article class="hlItem${project ? ' hasProject' : ''}">
      <div class="hlBody">
        <div class="feedMeta"><span class="hlBadge">${esc(n.badge || copy.badgeDefault)}</span><strong>${esc(storySource(n))}</strong><span>${esc(n.date)}</span>${project ? `<button type="button" class="feedProjectTag" data-nx-detail="${esc(project.slug)}">${isEn?"Project":"查看项目"} · ${esc(project.name)}</button>` : `<span class="hlEco">${copy.ecoStory}</span>`}</div>
        <h3><button type="button" data-news-id="${esc(n.id)}">${esc(n.title)}</button></h3>
        ${n.brief ? `<p class="feedBrief" data-news-id="${esc(n.id)}">${esc(n.brief)}</p>` : ''}
        ${n.opinion ? `<div class="hlPoint"><b>${copy.why}</b><span>${esc(n.opinion)}</span></div>` : ''}
      </div>
      ${project ? feedThumbHtml(project, n, 'hlThumb') : ''}
    </article>`;
  }

  function updateItemHtml(n: V5News & { index: number }): string {
    const project = projectOf(n);
    return `<article class="feedItem${project ? ' hasProject' : ''}">
      <div class="feedBody">
        <div class="feedMeta"><strong>${esc(storySource(n))}</strong><span>${esc(n.date)}</span>${project ? `<button type="button" class="feedProjectTag" data-nx-detail="${esc(project.slug)}">${isEn?"Project":"查看项目"} · ${esc(project.name)}</button>` : `<span class="hlEco">${copy.ecoUpdate}</span>`}</div>
        <h3><button type="button" data-news-id="${esc(n.id)}">${esc(n.title)}</button></h3>
        ${n.brief ? `<p class="feedBrief" data-news-id="${esc(n.id)}">${esc(n.brief)}</p>` : ''}
      </div>
      ${project ? feedThumbHtml(project, n) : ''}
    </article>`;
  }

  function renderFeed(): void {
    const isHeadlines = state.tab === 'headlines';
    const focusSnapshot = captureFilterFocus();
    const options = newsFilterOptions(data.news, data.projects);
    Object.assign(state, sanitizeNewsFilterState(state, options, projectSlugs));
    const countH = $('tabCountHeadlines');
    if (countH) countH.textContent = String(data.news.filter((n) => n.headline).length);
    const countU = $('tabCountUpdates');
    if (countU) countU.textContent = String(data.news.length);
    page.querySelectorAll<HTMLElement>('[data-news-tab]').forEach((tab) => {
      const on = tab.dataset.newsTab === state.tab;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
    });
    renderFilters(options);
    renderActiveFilters();
    restoreFilterFocus(focusSnapshot);

    const chip = $('feedProjectChip');
    if (chip) {
      if (state.project) {
        const p = projectBySlug(state.project);
        chip.hidden = false;
        chip.innerHTML = `<span>${copy.relatedProject} <button type="button" class="feedProjectName" data-nx-detail="${esc(state.project)}">${esc(p ? p.name : state.project)}</button></span><button type="button" class="chipClear" data-clear-project aria-label="${copy.clearProject}">${copy.clearProjectText}</button>`;
      } else {
        chip.hidden = true;
        chip.innerHTML = '';
      }
    }
    const reset = $('feedReset');
    if (reset) reset.hidden = !newsFilterActive(state);

    const list = filterNewsItems(sortedNews, data.projects, state);
    const side = page.querySelector<HTMLElement>('.newsSide');
    if (side) {
      const expanded = new Map(Array.from(side.querySelectorAll('details'), el=>[el.className, el.open]));
      const html = relatedPanel(data,list,state.project,state);
      side.hidden = !html;
      side.parentElement?.classList.toggle('noRelated',!html);
      side.innerHTML = html;
      for (const el of side.querySelectorAll('details')) el.open = expanded.get(el.className) ?? window.innerWidth > 1040;
    }
    const visible = list.slice(0, state.limit);
    const summary = $('feedSummary');
    if (summary) summary.textContent = list.length ? copy.summary(isHeadlines ? copy.kindHeadlines : copy.kindUpdates, list.length, visible.length) : (isEn ? '0 items' : '0 条');
    const feedList = $('v5FeedList');
    if (feedList) {
      feedList.innerHTML = visible.length
        ? visible.map((n) => (isHeadlines ? headlineItemHtml(n) : updateItemHtml(n))).join('')
        : !data.news.length ? `<div class="newsEmpty">${data.newsSource === 'unavailable'
        ? (data.lang === 'en' ? 'News is temporarily unavailable.' : '头条暂时不可用，请稍后再试。')
        : (data.lang === 'en' ? 'No news yet.' : '暂无头条。')}</div>`
        : `<div class="newsEmpty">${copy.empty}<br><button type="button" class="nx-act nx-act--primary" data-reset-feed>${copy.emptyReset}</button></div>`;
    }
    const more = $<HTMLButtonElement>('feedMore');
    const remain = list.length - visible.length;
    if (more) {
      more.hidden = remain <= 0;
      more.textContent = remain > 0 ? copy.loadMore(remain) : '';
      more.setAttribute('aria-expanded', 'false');
    }
    syncUrl();
  }


  function resetFilters(): void {
    state.tag = '';
    state.env = '';
    state.type = '';
    state.lang = '';
    state.source = '';
    state.project = '';
    state.limit = 5;
  }

  function bindEvents(): void {
    document.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null;
      if (!target || !page.contains(target)) return;
      const tab = target.closest<HTMLElement>('[data-news-tab]');
      if (tab) {
        const next = tab.dataset.newsTab === 'updates' ? 'updates' : 'headlines';
        if (next !== state.tab) { state.tab = next; state.limit = 5; renderFeed(); }
        return;
      }
      const tagChip = target.closest<HTMLElement>('[data-filter-tag]');
      if (tagChip) {
        const next = tagChip.dataset.filterTag || '';
        state.tag = state.tag === next ? '' : next;
        state.limit = 5;
        renderFeed();
        return;
      }
      const envChip = target.closest<HTMLElement>('[data-filter-env]');
      if (envChip) {
        const next = envChip.dataset.filterEnv || '';
        state.env = state.env === next ? '' : next;
        state.limit = 5;
        renderFeed();
        return;
      }
      const typeChip = target.closest<HTMLElement>('[data-filter-type]');
      if (typeChip) {
        const next = typeChip.dataset.filterType || '';
        state.type = state.type === next ? '' : next;
        state.limit = 5;
        renderFeed();
        return;
      }
      const langChip = target.closest<HTMLElement>('[data-filter-lang]');
      if (langChip) {
        const next = langChip.dataset.filterLang || '';
        state.lang = state.lang === next ? '' : next;
        state.limit = 5;
        renderFeed();
        return;
      }
      const sourceChip = target.closest<HTMLElement>('[data-filter-source]');
      if (sourceChip) {
        const next = sourceChip.dataset.filterSource || '';
        state.source = state.source === next ? '' : next;
        state.limit = 5;
        renderFeed();
        return;
      }
      if (target.closest('#filterToggle')) { applyFilterOpen(!filterOpen); return; }
      const clearChip = target.closest<HTMLElement>('[data-clear-filter]');
      if (clearChip) {
        const key = clearChip.dataset.clearFilter;
        if (key === 'tag') state.tag = '';
        else if (key === 'env') state.env = '';
        else if (key === 'type') state.type = '';
        else if (key === 'lang') state.lang = '';
        else if (key === 'source') state.source = '';
        else if (key === 'project') state.project = '';
        state.limit = 5;
        renderFeed();
        return;
      }
      if (target.closest('[data-clear-project]')) { state.project = ''; state.limit = 5; renderFeed(); return; }
      if (target.closest('#feedReset') || target.closest('[data-reset-feed]')) { resetFilters(); renderFeed(); return; }
      if (target.closest('#feedMore')) { state.limit += 5; renderFeed(); return; }
      const only = target.closest<HTMLElement>('[data-only]');
      if (only) { state.project = only.dataset.only || ''; state.limit = 5; renderFeed(); $('feedProjectChip')?.scrollIntoView({block:'center'}); }
    });
    document.addEventListener('keydown', (event) => {
      const target = event.target as HTMLElement | null;
      const tab = target && page.contains(target) ? target.closest<HTMLElement>('[data-news-tab]') : null;
      if (!tab) return;
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'Home' && event.key !== 'End') return;
      event.preventDefault();
      const tabs = Array.from(page.querySelectorAll<HTMLElement>('[data-news-tab]'));
      const current = tabs.indexOf(tab);
      const nextIdx = event.key === 'Home' ? 0
        : event.key === 'End' ? tabs.length - 1
          : event.key === 'ArrowRight' ? (current + 1) % tabs.length
            : (current - 1 + tabs.length) % tabs.length;
      const nextTab = tabs[nextIdx];
      state.tab = nextTab?.dataset.newsTab === 'updates' ? 'updates' : 'headlines';
      state.limit = 5;
      renderFeed();
      tabs[nextIdx]?.focus({ preventScroll: true });
    });
    applyFilterOpen(filterOpen);
  }


  renderFeed();

  bindEvents();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initNews);
else initNews();
