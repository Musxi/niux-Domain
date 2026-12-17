/** v5 首页交互：趋势切换、环境筛选、项目深链预填。所有内容来自 #nx-home-data。 */
import { esc, fmtNum, trendSvg, v5Data } from './terminalV5Data';

function setService(kind: 'domain' | 'geo'): void {
  document.querySelectorAll<HTMLElement>('[data-nx-svc]').forEach((tab) => {
    const active = tab.dataset.nxSvc === kind;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll<HTMLElement>('.svcBody').forEach((body) => { body.hidden = body.id !== `svc-${kind}`; });
}

function applyDeepLink(): void {
  const params = new URLSearchParams(window.location.search);
  const data = v5Data();
  const prefix = params.get('prefix');
  const geo = params.get('geo');
  if (prefix && data?.projects.some((p) => p.slug === prefix)) {
    setService('domain');
    const input = document.getElementById('prefix') as HTMLInputElement | null;
    if (input) input.value = prefix;
    document.getElementById('domains')?.scrollIntoView({ block: 'start' });
  }
  if (geo && data?.projects.some((p) => p.slug === geo)) {
    setService('geo');
    const input = document.getElementById('geoUrl') as HTMLInputElement | null;
    if (input) {
      const project = data.projects.find((p) => p.slug === geo);
      const raw = project?.tryUrl || project?.docsUrl || project?.repoUrl || '';
      if (/^https?:\/\//i.test(raw)) input.value = raw;
    }
    document.getElementById('domains')?.scrollIntoView({ block: 'start' });
  }
}

function initHome(): void {
  const data = v5Data();
  if (!data || !document.querySelector('[data-nx-home]')) return;
  const isEn = data.lang === 'en';
  const tabs = document.getElementById('v5Types');
  const chart = document.getElementById('v5Trend');
  const meta = document.getElementById('v5TrendMeta');
  tabs?.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-v5-type]');
    if (!button) return;
    const key = button.dataset.v5Type || 'all';
    const trend = data.overview.trends[key];
    if (!trend) return;
    tabs.querySelectorAll<HTMLElement>('[data-v5-type]').forEach((tab) => tab.setAttribute('aria-pressed', String(tab === button)));
    if (chart) chart.innerHTML = trendSvg(trend.weeks);
    if (meta) meta.innerHTML = `<span><b>${esc(trend.label)}</b> · ${trend.count} ${isEn ? 'projects' : '个项目'}</span><span>${isEn ? '52-week commits' : '近 52 周提交'} <b>${fmtNum(trend.commits)}</b></span><span>${isEn ? 'Snapshot' : '快照'} ${esc(data.snapshotDate)}</span>`;
  });

  const filter = document.getElementById('v5Filters') as HTMLSelectElement | null;
  filter?.addEventListener('change', () => {
    const value = filter.value;
    document.querySelectorAll<HTMLElement>('#v5Shelf .v5Panel').forEach((panel) => {
      panel.hidden = value !== 'all' && panel.dataset.env !== value;
    });
  });

  applyDeepLink();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initHome);
} else {
  initHome();
}
