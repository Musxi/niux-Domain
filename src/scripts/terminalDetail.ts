/** v5 项目详情抽屉：两栏事实与图集瀑布流，图片仅在详情内开灯箱。 */
import { esc, fmtNum, langBar, shell, trendSvg, v5Data, type V5Art, type V5Data, type V5News, type V5Project } from './terminalV5Data';

type Lang = 'zh' | 'en';
const copy = (lang: Lang) => (lang === 'en'
  ? {
    view: 'NiuX view', gallery: 'Project gallery', images: 'images', cards: 'data cards',
    enlarge: 'Enlarge', trend: 'Activity · 52 weeks', commits: 'commits', active: 'active', peak: 'peak',
    stack: 'Stack & deployment', licenseUnknown: 'License unknown', status: 'Latest status', snapshot: 'Snapshot',
    facts: 'Project facts', commits52: '52-week commits', activeWeeks: 'Active weeks',
    domain: 'Domain', geo: 'GEO audit', save: 'Save', repo: 'GitHub repo',
    headlines: 'Related headlines', updates: 'Project updates', seeNews: 'See related news',
    noHeadline: 'No related curated headlines yet.', noUpdate: 'No standalone updates; latest status is in the card above.',
    needs: 'Before you deploy', context: 'Project detail', stars: 'Stars', forks: 'Forks', issues: 'Issues',
  }
  : {
    view: 'NiuX 观点', gallery: '项目图集', images: '张图片', cards: '张数据卡',
    enlarge: '放大查看', trend: '活跃趋势 · 52 周', commits: '次提交', active: '活跃', peak: '峰值',
    stack: '技术栈与部署', licenseUnknown: '许可未知', status: '最新状态', snapshot: '快照',
    facts: '项目事实', commits52: '52 周提交', activeWeeks: '活跃周数',
    domain: '配域名', geo: '测 GEO', save: '收藏', repo: 'GitHub 仓库',
    headlines: '相关开源头条', updates: '项目动态流', seeNews: '在开源头条查看相关快讯',
    noHeadline: '暂无关联精选头条。', noUpdate: '暂无独立更新播报，最新状态见上方更新总结。',
    needs: '部署前置', context: '项目详情', stars: 'Stars', forks: 'Forks', issues: 'Issues',
  });

function shotHtml(project: V5Project, art: V5Art, lang: Lang): string {
  const t = copy(lang);
  const fallback = `<span class="nx-fallback" aria-hidden="true"><b>${esc(art.fallbackTitle)}</b><small>${esc(art.fallbackRepo)}</small><em>${esc(art.fallbackLanguage)}</em></span>`;
  return `<figure class="pdTile pdShotTile">
    <button type="button" class="pdShot nx-thumb${art.src ? '' : ' is-fallback'}" data-nx-lightbox="${esc(art.src)}" data-nx-name="${esc(project.name)}" aria-label="${t.enlarge} ${esc(project.name)} ${esc(art.caption)}">
      ${art.src ? `<img src="${esc(art.src)}" alt="${esc(project.name)} ${esc(art.caption)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.hidden=true;this.parentElement.classList.add('is-fallback')">` : ''}${fallback}
    </button>
    <figcaption>${esc(art.caption)}${art.isExternal ? (lang === 'en' ? ' · not a product screenshot' : ' · 非产品截图') : ''}</figcaption>
  </figure>`;
}

function dataCards(project: V5Project, lang: Lang, insights?: V5Data['insights']): string {
  const t = copy(lang);
  const trend = `<div class="pdCard pdCard--chart"><small>${t.trend}</small><b>${fmtNum(project.commits)}</b><em>${t.commits} · ${t.active} ${project.activeWeeks}/52 · ${t.peak} ${project.peak}</em><div class="pdChart">${trendSvg(project.weeks)}</div></div>`;
  const stack = `<div class="pdCard pdCard--square"><small>${t.stack}</small><div><span class="pdBig">${esc(project.language)}</span><em>${esc(project.license || t.licenseUnknown)}</em></div>${langBar(project.langs)}<div class="pdEnvRow">${project.env.map((e) => `<span>${esc(e)}</span>`).join('')}</div></div>`;
  const growth = insights?.projectGrowth.find((row) => row.slug === project.slug) || null;
  const asOfWeek = insights?.window.asOfWeek ? new Date(insights.window.asOfWeek * 1000).toISOString().slice(0, 10) : '';
  const fmtRate = (rate: number | null) => {
    if (rate === null || !Number.isFinite(rate)) return '—';
    const pct = rate * 100;
    return `${pct >= 0 ? '+' : ''}${pct.toFixed(Math.abs(pct) >= 100 ? 0 : 1)}%`;
  };
  const growthNote = !growth || growth.weeksCovered === 0
    ? (lang === 'en' ? 'Star growth: waiting for weekly history sync' : '星标增长：等待首次周历史采集')
    : growth.status === 'ok'
      ? (lang === 'en'
        ? `Star growth · last 4w +${fmtNum(growth.recent4w)} vs prior 4w ${fmtNum(growth.prev4w)} · ${fmtRate(growth.rate)}${asOfWeek ? ` · as of week ${asOfWeek}` : ''}`
        : `星标增长 · 近 4 周 +${fmtNum(growth.recent4w)} / 前 4 周 ${fmtNum(growth.prev4w)} · 增速 ${fmtRate(growth.rate)}${asOfWeek ? ` · 截至周 ${asOfWeek}` : ''}`)
      : (lang === 'en'
        ? `Star growth · last 4w +${fmtNum(growth.recent4w)} vs prior 4w ${fmtNum(growth.prev4w)} · ${growth.status === 'insufficient_history' ? 'needs 8 complete weeks' : 'insufficient prior base'}${asOfWeek ? ` · as of week ${asOfWeek}` : ''}`
        : `星标增长 · 近 4 周 +${fmtNum(growth.recent4w)} / 前 4 周 ${fmtNum(growth.prev4w)} · ${growth.status === 'insufficient_history' ? '需 8 个完整周' : '前 4 周基数不足'}${asOfWeek ? ` · 截至周 ${asOfWeek}` : ''}`);
  const sourceNote = lang === 'en'
    ? `Source: GitHub · snapshot ${project.snapshotDate}${asOfWeek ? ` · stars as of week ${asOfWeek}` : ''}`
    : `数据来源：GitHub · 快照 ${project.snapshotDate}${asOfWeek ? ` · 星标截至周 ${asOfWeek}` : ''}`;
  const status = `<div class="pdCard pdCard--snap"><small>${t.status}</small><strong class="pdUpdate">${esc(project.updateSummary)}</strong><div class="pdMetrics">
    <span><b>${esc(project.starsText)}</b><small>${t.stars}</small></span>
    <span><b>${fmtNum(project.forks)}</b><small>${t.forks}</small></span>
    <span><b>${fmtNum(project.issues)}</b><small>${t.issues}</small></span>
    <span><b>${esc(project.updated)}</b><small>${t.snapshot}</small></span>
  </div><p class="pdSource">${esc(growthNote)}</p><p class="pdSource">${esc(sourceNote)}</p></div>`;
  return trend + stack + status;
}

function relatedHtml(project: V5Project, news: Array<V5News & { index: number }>, lang: Lang): string {
  const t = copy(lang);
  const related = news.filter((n) => n.relatedSlug === project.slug).sort((a, b) => b.date.localeCompare(a.date));
  const headlines = related.filter((n) => n.headline);
  const updates = related.filter((n) => !n.headline);
  const items = (list: Array<V5News & { index: number }>, empty: string) => list.length
    ? `<div class="pdRelated">${list.map((n) => `<button type="button" data-v5-news="${n.index}">
        <small>${esc(n.source)} · ${esc(n.date)}${n.badge ? ` · ${esc(n.badge)}` : ''}</small><b>${esc(n.title)}</b>
      </button>`).join('')}</div>` : `<p class="pdEmpty">${empty}</p>`;
  return `<section class="pdPanel"><h4>${t.headlines}（${headlines.length}）</h4>${items(headlines, t.noHeadline)}</section>
    <section class="pdPanel"><h4>${t.updates}（${updates.length}）</h4>${items(updates, t.noUpdate)}<div class="pdActions"><a class="nx-act" href="${lang === 'en' ? '/en/news' : '/news'}?project=${encodeURIComponent(project.slug)}">${t.seeNews}</a></div></section>`;
}

export function renderProjectDrawer(slug: string): void {
  const data = v5Data();
  const api = shell();
  const project = data?.projects.find((p) => p.slug === slug);
  if (!api || !project || !data) return;
  const lang: Lang = data.lang === 'en' ? 'en' : 'zh';
  const t = copy(lang);
  const news = data.news.map((n, index) => ({ ...n, index }));
  const shots = project.gallery.length ? project.gallery : [];
  const body = `<div class="pdLayout">
    <div class="pdMain">
      <p class="eyebrow">${esc(project.typeLabels.join(' · '))} · ${esc(project.env.join(' / '))}</p>
      <h2>${esc(project.headline)}</h2>
      <p class="pdLead">${esc(project.lead)}</p>
      <div class="opinion"><b>${t.view}</b><p>${esc(project.view)}</p></div>
      <h3>${t.gallery} <span class="pdCount">${shots.length} ${t.images} + 3 ${t.cards}</span></h3>
      <div class="pdGallery">${shots.map((art) => shotHtml(project, art, lang)).join('')}${dataCards(project, lang, data.insights)}</div>
      <h3>${t.needs}</h3><p>${esc(project.needs)}</p>
    </div>
    <aside class="pdSide" aria-label="${t.facts}">
      <section class="pdPanel"><h4>${t.facts}</h4>
        <div class="pdFacts">
          <span><b>${esc(project.starsText)}</b><small>${t.stars}</small></span>
          <span><b>${fmtNum(project.forks)}</b><small>${t.forks}</small></span>
          <span><b>${fmtNum(project.commits)}</b><small>${t.commits52}</small></span>
          <span><b>${project.activeWeeks}/52</b><small>${t.activeWeeks}</small></span>
        </div>
        <div class="pdActions">
          <button type="button" class="nx-act" data-nx-to-domain="${esc(project.slug)}">${t.domain}</button>
          <button type="button" class="nx-act" data-nx-to-geo="${esc(project.slug)}">${t.geo}</button>
          <button type="button" class="nx-act" data-nx-save="${esc(project.slug)}" aria-pressed="${api.isSaved(project.slug) ? 'true' : 'false'}">${t.save}</button>
          <a class="nx-act" href="${esc(project.repoUrl)}" target="_blank" rel="noopener noreferrer">${t.repo}</a>
        </div>
      </section>
      ${relatedHtml(project, news, lang)}
    </aside>
  </div>`;
  api.pushDrawer({ kind: 'project', context: t.context, title: project.name, body, wide: true });
}

export function renderNewsDrawer(index: number): void {
  const data = v5Data();
  const api = shell();
  const news = data?.news[index];
  if (!api || !news || !data) return;
  const lang: Lang = data.lang === 'en' ? 'en' : 'zh';
  const t = copy(lang);
  const project = data.projects.find((p) => p.slug === news.relatedSlug);
  const body = `<p>${esc(news.brief)}</p><div class="opinion"><b>${t.view}</b><p>${esc(news.opinion)}</p></div>
    <h3>${lang === 'en' ? 'Summary' : '摘要'}</h3><p>${esc(news.note)}</p>
    <div class="pdActions">
      <a class="nx-act" href="${esc(news.url)}" target="_blank" rel="noopener noreferrer">${lang === 'en' ? 'Read original' : '查看原文'}</a>
      ${project ? `<button type="button" class="nx-act" data-nx-detail="${esc(project.slug)}">${lang === 'en' ? 'Open related project' : '查看关联项目'}</button>` : ''}
    </div>`;
  api.pushDrawer({ kind: 'news', context: lang === 'en' ? 'Open Source News' : '开源头条', title: news.title, body, wide: false });
}
