/** v5 开源头条交互：双 Tab、项目维度筛选、加载更多、右栏项目索引筛选。 */
import { esc, v5Data, type V5News, type V5Project } from './terminalV5Data';

function initNews(): void {
  const data = v5Data();
  if (!data || !document.querySelector('[data-v5-news-page]')) return;
  const dataRef: NonNullable<ReturnType<typeof v5Data>> = data;
  const params = new URLSearchParams(window.location.search);
  const valid = (value: string | null, options: string[]) => value && options.includes(value) ? value : '';
  const envs = Array.from(new Set(data.projects.flatMap((p) => p.env)));
  const types = ['cloud', 'selfhost', 'ai', 'dev'];
  const languages = Array.from(new Set(data.projects.map((p) => p.language)));
  const sources = Array.from(new Set(data.news.map((n) => n.source)));
  const slugs = data.projects.map((p) => p.slug);
  const state = {
    tab: params.get('tab') === 'updates' ? 'updates' : 'headlines',
    env: valid(params.get('env'), envs),
    type: valid(params.get('type'), types),
    lang: valid(params.get('lang'), languages),
    source: valid(params.get('source'), sources),
    project: valid(params.get('project'), slugs),
    limit: 5,
  };
  const isEn = data.lang === 'en';
  const projectOf = (n: V5News) => data.projects.find((p) => p.slug === n.relatedSlug);
  const list = document.getElementById('v5FeedList');
  const more = document.getElementById('v5FeedMore') as HTMLButtonElement | null;
  const summary = document.getElementById('v5FeedSummary');
  const title = document.getElementById('v5FeedTitle');

  const filtered = () => data.news.filter((n) => {
    if (state.tab === 'headlines' && !n.headline) return false;
    if (state.source && n.source !== state.source) return false;
    if (state.project && n.relatedSlug !== state.project) return false;
    if (!state.env && !state.type && !state.lang) return true;
    const p = projectOf(n);
    if (!p) return false;
    if (state.env && !p.env.includes(state.env)) return false;
    if (state.type && !p.types.includes(state.type)) return false;
    if (state.lang && p.language !== state.lang) return false;
    return true;
  });

  function syncUrl(): void {
    const next = new URLSearchParams(window.location.search);
    const set = (key: string, value: string) => { if (value) next.set(key, value); else next.delete(key); };
    set('tab', state.tab === 'updates' ? 'updates' : '');
    set('env', state.env); set('type', state.type); set('lang', state.lang);
    set('source', state.source); set('project', state.project);
    window.history.replaceState(null, '', `${window.location.pathname}${next.toString() ? `?${next}` : ''}${window.location.hash}`);
  }

  function rowHtml(n: V5News, p?: V5Project): string {
    const art = p ? (p.gallery[0] || p.art) : null;
    const index = dataRef.news.indexOf(n);
    return `<article class="feedRowV5${p ? ' hasProject' : ''}">
      <div class="feedBodyV5">
        <div class="feedMetaV5"><strong>${esc(n.source)}</strong><span>${esc(n.date)}</span>${n.badge ? `<span class="hlBadgeV5">${esc(n.badge)}</span>` : ''}${p ? `<button type="button" class="feedProjectTagV5" data-nx-detail="${esc(p.slug)}">${esc(p.name)}</button>` : ''}</div>
        <h3><button type="button" data-v5-news="${index}">${esc(n.title)}</button></h3>
        <p class="feedBriefV5">${esc(n.brief)}</p>
        ${state.tab === 'headlines' ? `<div class="hlPointV5"><b>${isEn ? 'Why it matters' : '看点'}</b><span>${esc(n.opinion)}</span></div>` : ''}
      </div>
      ${p && art?.src ? `<span class="nx-thumb feedThumbV5${art.src ? '' : ' is-fallback'}" aria-hidden="true"><img src="${esc(art.src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.hidden=true;this.parentElement.classList.add('is-fallback')"><span class="nx-fallback" aria-hidden="true"><b>${esc(p.name)}</b><small>${esc(p.repo)}</small><em>${esc(p.language)}</em></span></span>` : ''}
    </article>`;
  }

  function render(): void {
    const all = filtered();
    const visible = all.slice(0, state.limit);
    if (list) list.innerHTML = visible.length ? visible.map((n) => rowHtml(n, projectOf(n))).join('') : `<p class="pdEmpty">${isEn ? 'No items in this filter.' : '当前筛选没有符合条件的内容。'}</p>`;
    if (summary) summary.textContent = `${isEn ? (state.tab === 'headlines' ? 'Curated' : 'Live') : (state.tab === 'headlines' ? '精选' : '实时')} ${all.length} · ${isEn ? 'showing' : '已显示'} ${visible.length}`;
    if (title) title.textContent = state.tab === 'headlines' ? (isEn ? 'Curated headlines' : '开源头条（精选）') : (isEn ? 'Live updates' : '动态流（实时播报）');
    if (more) { more.hidden = all.length <= state.limit; more.textContent = `${isEn ? 'Load more' : '加载更多'}（${isEn ? 'remaining' : '还剩'} ${all.length - state.limit}）↓`; more.setAttribute('aria-expanded', 'false'); }
    const reset = document.getElementById('v5FeedReset');
    if (reset) reset.hidden = !(state.env || state.type || state.lang || state.source || state.project);
    const chip = document.getElementById('v5ProjectChip');
    if (chip) chip.hidden = !state.project;
    document.querySelectorAll<HTMLElement>('[data-v5-tab]').forEach((tab) => {
      const active = tab.dataset.v5Tab === state.tab;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    });
    const hint = document.querySelector<HTMLElement>('.newsTabsHintV5');
    if (hint) hint.textContent = state.tab === 'headlines'
      ? (isEn ? 'Major releases, hot and new projects, ecosystem stories' : '精选大更新、热门项目、新项目与生态看点')
      : (isEn ? 'Real-time dispatches; repeat updates are expected' : '项目实时快讯与更新播报，允许同一项目多次出现');
    syncUrl();
  }

  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    const tab = target.closest<HTMLElement>('[data-v5-tab]');
    if (tab) { state.tab = tab.dataset.v5Tab === 'updates' ? 'updates' : 'headlines'; state.limit = 5; render(); return; }
    if (target.closest('#v5FeedMore')) { state.limit += 5; render(); return; }
    if (target.closest('#v5FeedReset')) {
      state.env = ''; state.type = ''; state.lang = ''; state.source = ''; state.project = ''; state.limit = 5;
      (document.getElementById('v5Env') as HTMLSelectElement).value = '';
      (document.getElementById('v5Type') as HTMLSelectElement).value = '';
      (document.getElementById('v5Lang') as HTMLSelectElement).value = '';
      (document.getElementById('v5Source') as HTMLSelectElement).value = '';
      render();
      return;
    }
    if (target.closest('#v5ProjectClear')) { state.project = ''; state.limit = 5; render(); return; }
    const libChip = target.closest<HTMLElement>('[data-v5-lib-env]');
    if (libChip) {
      const env = libChip.dataset.v5LibEnv || '';
      document.querySelectorAll<HTMLElement>('[data-v5-lib-env]').forEach((chip) => chip.setAttribute('aria-pressed', String(chip === libChip)));
      document.querySelectorAll<HTMLElement>('#v5ProjectIndex .pIdxRowV5').forEach((row) => {
        row.hidden = Boolean(env) && !(row.dataset.env || '').split('|').includes(env);
      });
    }
  });
  document.addEventListener('keydown', (event) => {
    const tab = (event.target as HTMLElement).closest?.('[data-v5-tab]');
    if (!tab || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    state.tab = state.tab === 'headlines' ? 'updates' : 'headlines';
    state.limit = 5;
    render();
    document.querySelector<HTMLElement>(`[data-v5-tab="${state.tab}"]`)?.focus({ preventScroll: true });
  });
  ([['v5Env', 'env'], ['v5Type', 'type'], ['v5Lang', 'lang'], ['v5Source', 'source']] as const).forEach(([id, key]) => {
    document.getElementById(id)?.addEventListener('change', () => {
      state[key] = (document.getElementById(id) as HTMLSelectElement).value;
      state.limit = 5;
      render();
    });
  });
  render();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initNews);
else initNews();
