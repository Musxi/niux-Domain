/** v5 项目详情抽屉：两栏事实与图集瀑布流，图片仅在详情内开灯箱。 */
import {
  envLabel, storySource, libraryHref, esc, fmtNum, fmtStars, icon, langBar, langLegendHtml, newsProjectHref, projectUpdateOf, relatedNewsFor,
  resolveArt, shell, trendSvg, v5Data, type V5Art, type V5Data, type V5News, type V5NewsDetail, type V5Project,
} from './terminalV5Data';

type Lang = 'zh' | 'en';
const copy = (lang: Lang) => (lang === 'en'
  ? {
    view: 'NiuX view', gallery: 'Project gallery', images: 'images', cards: 'data cards',
    enlarge: 'Enlarge', trend: 'Activity', commits: 'commits', active: 'active weeks', peak: 'peak',
    stack: 'Stack & deployment', licenseUnknown: 'License unknown', status: 'Latest status', snapshot: 'Snapshot',
    facts: 'Project facts',
    domain: 'Domain', geo: 'GEO audit', save: 'Save', repo: 'GitHub',
    headlines: 'Related open source news', updates: 'Project updates', seeNews: 'See related news',
    noRelated: 'No related updates yet; new releases and ecosystem stories will be collected here.',
    noUpdate: 'No standalone updates yet; see the latest status summary above.',
    needs: 'Before you deploy', context: 'Project detail', stars: 'Stars', forks: 'Forks', issues: 'Issues',
    notProductShot: ' · not a product screenshot', sideAria: 'Project details and related content',
    newsContext: 'Open Source News', readOriginal: 'Read source', openProject: 'Open related project',
    summary: 'Summary', why: 'Why it matters', badgeDefault: 'Curated', tags: 'Tags', citations: 'Sources & references',
    loading: 'Loading full story…', loadError: 'Could not load the full story. Please retry.', notFound: 'This item is no longer available or has been withdrawn.', retry: 'Retry',
    relatedProjectTitle: 'Related project', projectPage: 'Find in library', viewProject: 'View project profile',
    projectNeeds: 'Before you deploy', internalPage: 'Open linked page',
  }
  : {
    view: 'NiuX 观点', gallery: '项目图集', images: '张图片', cards: '张数据卡',
    enlarge: '放大查看', trend: '活跃趋势', commits: '次提交', active: '活跃', peak: '峰值',
    stack: '技术栈与部署', licenseUnknown: '许可未知', status: '最新状态', snapshot: '快照',
    facts: '项目事实',
    domain: '配域名', geo: '测 GEO', save: '收藏', repo: 'GitHub',
    headlines: '相关开源头条', updates: '项目动态流', seeNews: '查看相关快讯',
    noRelated: '暂无关联快讯；新版本与生态动态发布后会汇总到这里。',
    noUpdate: '暂无独立更新播报；最新状态见上方更新总结。',
    needs: '部署前置', context: '项目详情', stars: 'Stars', forks: 'Forks', issues: 'Issues',
    notProductShot: ' · 非产品截图', sideAria: '项目资料与关联内容',
    newsContext: '开源头条', readOriginal: '查看原文', openProject: '查看关联项目',
    summary: '摘要', why: 'NiuX 观点', badgeDefault: '精选', tags: '标签', citations: '引用与来源',
    loading: '正在加载完整内容…', loadError: '详情加载失败，请稍后重试。', notFound: '这条内容已不可用或已撤回。', retry: '重试',
    relatedProjectTitle: '关联项目', projectPage: '在项目库中定位', viewProject: '查看项目档案',
    projectNeeds: '部署前置', internalPage: '打开关联页面',
  });

function shotHtml(project: V5Project, art: V5Art, lang: Lang): string {
  const t = copy(lang);
  const fallback = `<span class="nx-fallback" aria-hidden="true"><b>${esc(art.fallbackTitle)}</b><small>${esc(art.fallbackRepo)}</small><em>${esc(art.fallbackLanguage)}</em></span>`;
  return `<figure class="pdTile pdShotTile">
    <button type="button" class="pdShot nx-thumb${art.src ? '' : ' is-fallback'}" data-nx-lightbox="${esc(art.src)}" data-nx-name="${esc(project.name)}" aria-label="${t.enlarge} ${esc(project.name)} ${esc(art.caption)}">
      ${art.src ? `<img src="${esc(art.src)}" alt="${esc(project.name)} ${esc(art.caption)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.hidden=true;this.parentElement.classList.add('is-fallback')">` : ''}${fallback}
    </button>
    <figcaption>${esc(art.caption)}${art.isExternal ? t.notProductShot : ''}</figcaption>
  </figure>`;
}

function fmtRate(rate: number | null): string {
  if (rate === null || !Number.isFinite(rate)) return '—';
  const pct = rate * 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(Math.abs(pct) >= 100 ? 0 : 1)}%`;
}

function dataCards(project: V5Project, lang: Lang, insights?: V5Data['insights']): string {
  const t = copy(lang);
  const weeks = project.weeks.length;
  const coverage = lang === 'en' ? weeks + ' weeks recorded' : '已采集 ' + weeks + ' 周';
  const trend = !weeks ? '<p>' + (lang === 'en' ? 'No weekly data yet' : '暂无周数据') + '</p>' : `<div class="pdCard pdCard--chart"><small>${t.trend} · ${coverage}</small><b>${fmtNum(project.commits)}</b><em>${t.commits} · ${t.active} ${project.activeWeeks}/${project.weeks.length}${lang === 'en' ? '' : ' 周'} · ${t.peak} ${project.peak}</em><div class="pdChart">${trendSvg(project.weeks, lang)}</div></div>`;
  const stack = `<div class="pdCard pdCard--square"><small>${t.stack}</small><div><span class="pdBig">${esc(project.language)}</span><em>${esc(project.license || t.licenseUnknown)}${lang === 'en' ? '' : ' 许可'}</em></div>${langBar(project.langs)}${langLegendHtml(project.langs)}<div class="pdEnvRow">${project.env.map((e) => `<span>${esc(envLabel(e, lang))}</span>`).join('')}</div></div>`;
  const growth = insights?.projectGrowth.find((row) => row.slug === project.slug) || null;
  const asOfWeek = insights?.window.asOfWeek ? new Date(insights.window.asOfWeek * 1000).toISOString().slice(0, 10) : '';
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
  const status = `<div class="pdCard pdCard--snap"><small>${t.status}</small><strong class="pdUpdate">${esc(projectUpdateOf(project).full)}</strong><div class="pdMetrics">

    <span><b>${fmtNum(project.issues)}</b><small>${t.issues}</small></span>
    <span><b>${esc(project.updated)}</b><small>${t.snapshot}</small></span>
  </div><p class="pdSource">${esc(growthNote)}</p><p class="pdSource">${esc(sourceNote)}</p></div>`;
  return trend + stack + status;
}

function relatedBodyHtml(project: V5Project, news: Array<V5News & { index: number }>, lang: Lang): string {
  const t = copy(lang);
  const related = news.filter((n) => n.relatedSlug === project.slug).sort((a, b) => (b.isoDate || b.year + b.date).localeCompare(a.isoDate || a.year + a.date));
  const relatedBlock = related.length
    ? `<div class="relatedNews">${related.map((n) => `<button type="button" class="relatedNewsItem" data-news-id="${esc(n.id)}">
        <span class="rnMeta"><strong>${esc(storySource(n))}</strong><span>${esc(n.date)}</span>${n.headline ? `<em>${esc(n.badge || t.badgeDefault)}</em>` : ''}</span>
        <b>${esc(n.title)}</b><small>${esc(n.brief)}</small>
      </button>`).join('')}</div>` : `<p class="pdEmpty">${t.noRelated}</p>`;
  return `${relatedBlock}<div class="pdActions"><a class="nx-act nx-act--primary" href="${esc(newsProjectHref(project.slug, lang))}">${t.seeNews}</a></div>`;
}


export function renderProjectDrawer(slug: string): void {
  const data = v5Data();
  const api = shell();
  const project = data?.projects.find((p) => p.slug === slug);
  if (!api || !project || !data) return;
  const lang: Lang = data.lang === 'en' ? 'en' : 'zh';
  const t = copy(lang);
  const body = projectBody(data, project, !!document.querySelector('[data-v5-projects]'));
  api.pushDrawer({ kind: 'project', key: 'project:'+slug, context: t.context, title: project.name, body, wide: true });
}

function deploymentLinks(p: V5Project, lang: Lang) {
  const en = lang === 'en';
  const docs = p.docsUrl.includes('/templates/') ? (en ? 'View template' : '查看模板')
    : p.docsUrl.includes('/download') ? (en ? 'Download' : '下载安装') : (en ? 'Deployment guide' : '部署指南');
  const links = [[p.docsUrl, docs], [p.tryUrl, en ? 'Try it' : '在线体验'], [p.modelUrl, en ? 'Model and license' : '模型与许可']];
  const seen = new Set([p.repoUrl, '']);
  return links.map(([url, label]) => {
    if (!url || seen.has(url)) return '';
    seen.add(url);
    return linkOut(url, label, lang, seen.size === 3);
  }).join('');
}

export function projectBody(data: V5Data, project: V5Project, inLibrary = false): string {
  const lang = data.lang === 'en' ? 'en' : 'zh';
  const t = copy(lang);
  const news = relatedNewsFor(data, project.slug);
  const shots = project.gallery.length ? project.gallery : [];
  const relatedCount = news.length;
  return `<div class="pdBody"><div class="pdLayout">
    <div class="pdMain">
      <p class="eyebrow">${esc(project.typeLabels.join(' · '))} · ${esc(project.env.map(e => envLabel(e, lang)).join(' / '))}</p>
      <h2>${esc(project.headline)}</h2>
      <p class="pdLead">${esc(project.lead)}</p>
      ${project.repoDescription && project.repoDescription !== project.lead && project.repoDescription !== project.desc
        ? `<p class="pdSource">${lang === 'en' ? 'GitHub description' : 'GitHub 原文'} · ${esc(project.repoDescription)}</p>` : ''}
      <div class="opinion"><b>${icon('spark')} ${project.autoAdvice ? (lang === 'en' ? 'Deployment tip' : '部署提示') : t.view}</b><p>${esc(project.view)}</p></div>
      ${shots.length?`<h3>${t.gallery} · ${shots.length}</h3><div class="pdGallery">${shots.map(art=>shotHtml(project,art,lang)).join('')}</div>`:''}
      <h3>${lang==='en'?'Project data':'项目数据'}</h3><div class="pdStats">${dataCards(project,lang,data.insights)}</div>
      <h3 data-install-target>${t.needs}</h3><p>${esc(project.needs)}</p>
      <div class="pdActions">${deploymentLinks(project, lang)}
        <button class="nx-act" data-nx-checklist="${esc(project.slug)}">${lang === 'en' ? 'Deployment checklist' : '查看部署清单'}</button>
      </div>
      <div class="liveHelp">${lang==='en'?'Already online?':'已有上线网址？可直接检测原网址。'}<div class="pdActions"><button class="nx-act" data-nx-to-domain="${esc(project.slug)}">${t.domain}</button><button class="nx-act" data-nx-to-geo="${esc(project.slug)}">${t.geo}</button></div></div>
    </div>
    <aside class="pdSide" aria-label="${t.sideAria}">
      <section class="pdPanel"><h4>${t.facts}</h4>
        <div class="pdFacts">
          <span><b>${fmtStars(project.stars)}</b><small>${t.stars}</small></span>
          <span><b>${fmtNum(project.forks)}</b><small>${t.forks}</small></span>
        </div>
        <div class="pdActions">

          <button type="button" class="nx-act nx-act--save" data-nx-save="${esc(project.slug)}" aria-pressed="false" aria-label="${t.save} ${esc(project.name)}">${icon('save')} <span data-nx-save-label>${t.save}</span></button>
          <a class="nx-act" href="${esc(project.repoUrl)}" target="_blank" rel="noopener noreferrer">${t.repo} ${icon('external')}</a>
        </div>
      </section>
      ${relatedCount?`<section class="pdPanel"><h4>${t.headlines}（${relatedCount}）</h4>${relatedBodyHtml(project, news, lang)}</section>`:''}
      ${inLibrary ? '' : `<a class="nx-act" href="${esc(libraryHref(project.slug, lang))}">${t.projectPage} →</a>`}
    </aside>
  </div></div>`;
}

const normText = (value: string): string => String(value || '').replace(/\s+/g, ' ').trim();

function paragraphHtml(value: string): string {
  return String(value || '')
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => `<p class="ndPara">${esc(part).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

function linkOut(href: string, label: string, lang: Lang, primary = false): string {
  const safe = /^https?:\/\//i.test(href) || href.startsWith('/');
  if (!safe || href === '#') return '';
  const external = /^https?:\/\//i.test(href);
  const cls = primary ? 'nx-act nx-act--primary' : 'nx-act';
  const text = external ? label : (lang === 'en' ? 'Open linked page' : '打开关联页面');
  return external
    ? `<a class="${cls}" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(text)} ${icon('external')}</a>`
    : `<a class="${cls}" href="${esc(href)}">${esc(text)}</a>`;
}

function relatedProjectCard(project: V5Project, lang: Lang, t: ReturnType<typeof copy>): string {
  const art = resolveArt(project);
  const img = art.src
    ? `<img src="${esc(art.src)}" alt="${esc(project.name)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.hidden=true;this.parentElement.classList.add('is-fallback')">`
    : '';
  const href = libraryHref(project.slug, lang);
  const meta = [
    ...(Array.isArray(project.typeLabels) ? project.typeLabels : []),
    ...(Array.isArray(project.env) ? project.env.map(e => envLabel(e, lang)) : []),
    project.language || '',
  ].filter(Boolean).join(' · ');
  return `<section class="ndProject" aria-label="${t.relatedProjectTitle}">
    <p class="ndSectionLabel">${t.relatedProjectTitle}</p>
    <div class="ndProjectMain">
      <button type="button" class="nx-thumb ndProjectThumb${art.src ? '' : ' is-fallback'}" data-lang="${esc(project.language.toLowerCase())}" data-nx-detail="${esc(project.slug)}" aria-label="${esc(t.openProject)} ${esc(project.name)}">
        ${img}<span class="nx-fallback" aria-hidden="true"><b>${esc(project.name)}</b><small>${esc(project.repo)}</small><em>${esc(project.language)}</em></span>
      </button>
      <div class="ndProjectInfo">
        <div class="ndProjectHead"><b>${esc(project.name)}</b><span>★ ${fmtStars(project.stars)}</span></div>
        <p class="ndProjectMeta">${esc(meta)}</p>
        <p class="ndProjectDesc">${esc(project.headline || project.desc)}</p>
        <p class="ndProjectLead">${esc(project.lead)}</p>
        <p class="ndProjectNeeds"><b>${t.projectNeeds}</b> ${esc(project.needs)}</p>
        <div class="ndProjectActions">
          <button type="button" class="nx-act nx-act--primary" data-nx-detail="${esc(project.slug)}">${t.viewProject}</button>
          <a class="nx-act" href="${esc(href)}">${t.projectPage} →</a>
        </div>
      </div>
    </div>
  </section>`;
}

function newsDetailHtml(detail: V5NewsDetail | V5News, data: V5Data, lang: Lang): string {
  const t = copy(lang);
  const base: V5NewsDetail = detail as V5NewsDetail;
  const brief = normText(base.brief);
  const seen = new Set<string>();
  if (brief) seen.add(brief);
  const bodyText = normText(base.body || '');
  const bodyHtml = bodyText && bodyText !== brief ? paragraphHtml(base.body || '') : '';
  if (bodyText) seen.add(bodyText);
  const note = normText(base.note);
  const showNote = !bodyText && note && !seen.has(note) && !(bodyText && bodyText.includes(note));
  if (showNote) seen.add(note);
  const opinion = normText(base.opinion);
  const showOpinion = opinion && !seen.has(opinion);
  const tags = (base.tags || []).filter(Boolean);
  const citations = (base.citations || []).filter((c) => c && c.url !== base.url && /^https?:\/\//i.test(c.url || ''));
  const citeSeen = new Set<string>();
  const citeHtml = citations.map((c) => {
    if (citeSeen.has(c.url)) return '';
    citeSeen.add(c.url);
    return `<li><a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.label || c.url)} ${icon('external')}</a></li>`;
  }).join('');
  const sourceLinks = base.url && !base.url.startsWith('/projects/') ? [linkOut(base.url, t.readOriginal, lang, true)].filter(Boolean) : [];
  const project = base.relatedSlug ? data.projects.find((p) => p.slug === base.relatedSlug) : undefined;
  const original = base.translatedFrom && base.originalTitle && base.originalTitle !== base.title
    ? `<section class="ndSection"><p class="ndSectionLabel">${lang === 'en' ? 'Original title' : '原文标题'}</p><p lang="${esc(base.translatedFrom)}">${esc(base.originalTitle)}</p></section>`
    : '';
  return `<article class="ndArticle">
    ${original}
    ${bodyHtml ? `<section class="ndSection ndBody">${bodyHtml}</section>` : ''}
    ${showNote ? `<section class="ndSection"><p class="ndSectionLabel">${t.summary}</p><p>${esc(note)}</p></section>` : ''}
    ${showOpinion ? `<section class="ndSection opinion"><b>${icon('spark')} ${t.why}</b><p>${esc(opinion)}</p></section>` : ''}
    ${tags.length ? `<div class="ndTags" aria-label="${t.tags}">${tags.map((tag) => `<span>${esc(tag)}</span>`).join('')}</div>` : ''}
    ${citeHtml ? `<section class="ndSection ndCitations"><p class="ndSectionLabel">${t.citations}</p><ul>${citeHtml}</ul></section>` : ''}
    ${sourceLinks.length ? `<div class="pdActions ndActions">${sourceLinks.join('')}</div>` : ''}
    ${project ? relatedProjectCard(project, lang, t) : ''}
  </article>`;
}

/** 单条新闻详情抽屉：先展示列表已有摘要，再按 id 拉取完整正文、引用与关联项目。 */
export function renderNewsDrawerById(news: V5News): boolean {
  const data = v5Data();
  const api = shell();
  if (!api || !data) return false;
  const lang: Lang = data.lang === 'en' ? 'en' : 'zh';
  const t = copy(lang);
  const project = news.relatedSlug ? data.projects.find((p) => p.slug === news.relatedSlug) : undefined;
  const meta = `<div class="feedMeta ndMeta">${news.badge ? `<span class="hlBadge">${esc(news.badge || t.badgeDefault)}</span>` : ''}<strong>${esc(storySource(news))}</strong><time>${esc(news.year)}.${esc(news.date)}</time>${project ? `<button type="button" class="feedProjectTag" data-nx-detail="${esc(project.slug)}">${lang==="en"?"Project":"查看项目"} · ${esc(project.name)}</button>` : ''}</div>`;
  const lead = news.brief ? `<p class="ndLead">${esc(news.brief)}</p>` : '';
  const staticBody = `<div class="nd">${meta}${lead}<div id="nx-news-detail" class="ndDetail" data-state="loading" aria-live="polite"><p class="ndLoading" role="status">${t.loading}</p></div></div>`;
  let controller: AbortController | null = null;
  api.pushDrawer({
    kind: 'news', key: 'news:'+news.id,
    context: t.newsContext,
    title: news.title,
    body: staticBody,
    wide: true,
    onClose: () => {
      controller?.abort();
      controller = null;
    },
    after: (drawerBody) => {
      const host = drawerBody.querySelector<HTMLElement>('#nx-news-detail');
      if (!host) return;
      if (!news.id) {
        host.dataset.state = 'ready';
        host.innerHTML = newsDetailHtml(news, data, lang);
        return;
      }
      const load = async (): Promise<void> => {
        controller?.abort();
        const current = new AbortController();
        controller = current;
        host.dataset.state = 'loading';
        host.innerHTML = `<p class="ndLoading" role="status">${t.loading}</p>`;
        try {
          const response = await fetch(`/api/oss/news/${encodeURIComponent(news.id)}?lang=${lang}`, {
            headers: { Accept: 'application/json' },
            credentials: 'same-origin',
            signal: current.signal,
          });
          if (!response.ok) {
            const code = response.status === 404 ? 'not_found' : 'error';
            throw new Error(code);
          }
          const payload = await response.json() as { ok?: boolean; item?: V5NewsDetail };
          if (!payload?.ok || !payload.item) throw new Error('invalid');
          if (!host.isConnected || current.signal.aborted) return;
          host.innerHTML = newsDetailHtml(payload.item, data, lang);
          host.dataset.state = 'ready';
        } catch (error) {
          if (current.signal.aborted || !host.isConnected) return;
          const notFound = error instanceof Error && error.message === 'not_found';
          host.dataset.state = 'error';
          host.innerHTML = `<div class="ndError"><p>${notFound ? t.notFound : t.loadError}</p><button type="button" class="nx-act nx-act--primary" data-nd-retry>${t.retry}</button></div>`;
          host.querySelector<HTMLElement>('[data-nd-retry]')?.addEventListener('click', () => { void load(); });
        }
      };
      void load();
    },
  });
  return true;
}

export function renderNewsDrawer(index: number): void {
  const data = v5Data();
  const news = data?.news[index];
  if (!data || !news) return;
  renderNewsDrawerById(news);
}
