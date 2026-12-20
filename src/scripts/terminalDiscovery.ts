import { pickSlugs } from '../lib/homeRecommendations';
import { ecoBarsSvg, envLabel, libraryHref, esc, fmtNum, fmtStars, icon, newsProjectHref, projectUpdateOf, relatedNewsFor, resolveArt, spark, type V5Data, type V5Project, type V5News } from './terminalV5Data';

function cover(p: V5Project) {
  return ['kuma', 'coolify', 'ollama'].includes(p.slug) && !p.gallery.length ? '/images/'+p.slug+'.svg' : resolveArt(p).src;
}
export function homePicks(data: V5Data, configured?: string[], title = '', subtitle = ''): string {
  const en = data.lang === 'en';
  const lib = en ? '/en/projects' : '/projects';
  const projects = data.projects;
  const picks = pickSlugs(configured).flatMap(slug => projects.filter(p => p.slug === slug));
  const [p,...others] = configured?.length !== 0 && !picks.length ? projects.slice(0, 4) : picks;
  const heading = `<header class="phead intro"><h1>${esc(title || (en?'Discover open source projects to deploy':'发现值得部署的开源项目'))}</h1><small>${en?'Snapshot':'快照'} · ${esc(data.snapshotDate)}</small></header>${subtitle ? `<p class="pageSub">${esc(subtitle)}</p>` : ''}`;
  if (!p) return heading + `<a href="${lib}">${en ? 'Browse projects' : '浏览项目库'} →</a>`;
  const save = (x: V5Project) => `<button class="pick-sav" aria-pressed="false" data-nx-save="${esc(x.slug)}" aria-label="${en?'Save':'收藏'} ${esc(x.name)}">${icon('save')}</button>`;
  const tags = (x: V5Project) => x.env.map(e=>`<a class="envpick" href="${lib}?env=${encodeURIComponent(e)}">${esc(envLabel(e, data.lang))}</a>`).join('');
  const locate = (x: V5Project) => `<a class="locate" href="${esc(libraryHref(x.slug, data.lang))}">${en?'Library':'项目库'} →</a>`;
  const story = (x: V5Project) => {
    const n = relatedNewsFor(data,x.slug).sort((a,b)=>(b.isoDate||b.date).localeCompare(a.isoDate||a.date))[0];
    return n ? `<button class="storyLink" data-news-id="${esc(n.id)}"><strong>${en?'Read':'读头条'}</strong>${esc(n.title)}</button>` : '';
  };
  const viewLabel = (project: V5Project) => project.autoAdvice ? (en ? 'Deployment tip' : '部署提示') : (en ? 'NiuX view' : 'NiuX 观点');
  const shot = p.gallery[0];
  const gallery = shot ? `<div class="pick-gallery"><button id="bigShot" data-nx-lightbox="${esc(shot.src)}" data-nx-name="${esc(p.name)}"><img src="${esc(shot.src)}" alt="${esc(p.name)}"></button>
    <div class="pick-strip">${p.gallery.map((a,i)=>`<button data-pic="${esc(a.src)}" aria-label="${esc(p.name)} ${i+1}" aria-pressed="${i===0}"><img src="${esc(a.src)}" alt=""></button>`).join('')}</div></div>` : `<img class="coverArt" src="${esc(cover(p))}" alt="${esc(p.name)}">`;
  const envs = Array.from(new Set(projects.flatMap(x=>x.env)));
  return heading + `<article class="mainpick">${gallery}
    <div class="pick-pitch"><div class="pline"><strong>${en?'Featured':'本期推荐'}</strong>${tags(p)}${save(p)}</div>
    <h2><button data-nx-detail="${esc(p.slug)}">${esc(p.name)}</button> <small>${esc(p.release?.tag || '')}</small></h2>
    <h3>${esc(p.desc)}</h3><p>${esc(p.lead)}</p><p class="perspective"><strong>${viewLabel(p)}</strong>　${esc(p.view)}</p>
    <div class="pline"><button class="pick-go" data-nx-detail="${esc(p.slug)}">${en?'View project':'查看项目'} →</button>
    <button data-nx-detail="${esc(p.slug)}" data-install>${en?'Deployment':'部署方式'}</button>${locate(p)}</div>${story(p)}</div>
    <div class="pick-facts"><div class="pick-nums">${[['Stars',fmtStars(p.stars)],['Forks',fmtNum(p.forks)],[en?'Commits':'提交',fmtNum(p.commits)],[en?'Active weeks':'活跃周',p.weeks.length ? p.activeWeeks+'/'+p.weeks.length : '—']].map(([k,v])=>`<div><b>${v}</b>${k}</div>`).join('')}</div>
    ${spark(p.weeks,'pick-weeks')}<small>${p.weeks.length}${en?' weeks':' 周提交'}</small><small>${esc(p.language)} · ${esc(p.license)}</small></div></article>
    ${others.length ? `<div class="phead"><h2>${en?'Worth trying':'值得一试'}</h2><a href="${lib}">${en?'Project library':'浏览项目库'} →</a></div>
    <div class="triplet">${others.map(x=>`<article class="pickcard" data-nx-detail="${esc(x.slug)}" tabindex="0"><img class="coverArt" src="${esc(cover(x))}" alt="${esc(x.name)}">
    <div class="pick-read"><div class="pline"><h3>${esc(x.name)}</h3>${save(x)}</div><b>${esc(x.desc)}</b><p><strong>${viewLabel(x)}</strong>　${esc(x.view)}</p>
    <div>${tags(x)}${locate(x)}</div><small class="pickMeta">★ ${fmtStars(x.stars)} · ${x.weeks.length}${en?' weeks':' 周'} ${fmtNum(x.commits)} ${en?'commits':'次提交'}</small>${story(x)}</div></article>`).join('')}</div>` : ''}
    <div class="phead"><h2>${en?'Browse by deployment environment':'按部署环境发现'}</h2><a href="${lib}">${en?'All projects':'全部项目'} →</a></div>
    <div class="pick-paths">${envs.map(e=>`<a href="${lib}?env=${encodeURIComponent(e)}">${esc(envLabel(e, data.lang))}　<strong>${projects.filter(x=>x.env.includes(e)).length}</strong></a>`).join('')}</div>`;
}

export function repositoryTotals(items: V5Project[]) {
  const repos = new Map(items.map(p=>[p.repo || p.slug, p.commits]));
  return {count:repos.size, commits:[...repos.values()].reduce((a,b)=>a+b,0)};
}

export function libraryShelf(data: V5Data, items: V5Project[], layout: string) {
  const en = data.lang === 'en';
  const newsCount = (slug:string)=>relatedNewsFor(data,slug).length;
  function projectItemHtml(p: V5Project) {
    const art = {src:cover(p)};
    const img = art.src ? `<img src="${esc(art.src)}" alt="${esc(p.name)} ${en?'preview':'项目配图'}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.hidden=true;this.parentElement.classList.add('is-fallback')">` : '';
    const upd = projectUpdateOf(p);
    return `<article class="libBlock" data-slug="${esc(p.slug)}" data-nx-detail="${esc(p.slug)}" tabindex="0" aria-label="${esc(p.name)}">
      <button type="button" ${p.gallery.length?`data-nx-lightbox="${esc(art.src)}"`:`data-nx-detail="${esc(p.slug)}"`} class="nx-thumb libBlockThumb${art.src ? '' : ' is-fallback'}" data-lang="${esc(p.language.toLowerCase())}" aria-label="${esc(p.name)} ${en?"preview":"预览"}">${img}<span class="nx-fallback" aria-hidden="true"><b>${esc(p.name)}</b><small>${esc(p.repo)}</small><em>${esc(p.language)}</em></span></button>
      <div class="libBlockBody">
        <div class="libBlockTop">
          <h3><button type="button" data-nx-detail="${esc(p.slug)}">${esc(p.name)}</button></h3>
          <span class="libStars">★ ${fmtStars(p.stars)}</span>
        </div>
        <div class="libBlockMeta">
          <span class="libTag">${esc(p.typeLabels.join(' · '))}</span>
          ${p.env.map((e) => `<span class="libEnvTag">${esc(envLabel(e, data.lang))}</span>`).join('')}
          <span class="mxLang">${esc(p.language)}</span>
        </div>
        <p class="libBlockDesc">${esc(p.desc)}</p>
        <p class="libLicense">${en?"License":"许可"} · ${esc(p.license||(en?'Unspecified':'许可未标明'))} ${data.projects.some(q=>q.repo===p.repo && q.slug!==p.slug)?" · "+(en?"Shared repo":"所属仓库数据")+"":""}</p>
        <p class="libUpdate" title="${esc(upd.full)}">${esc(upd.full)}</p>
        <div class="libBlockViz">
          <span class="libViz" title="${en?'Weekly commits':'每周提交趋势'}"><small>${p.weeks.length} ${en?"weeks":"周"}</small>${spark(p.weeks)}<b>${fmtNum(p.commits)} ${en?"commits":"次提交"}</b></span>
          ${newsCount(p.slug)?'<a class="libNews" href="'+newsProjectHref(p.slug,data.lang)+'">'+newsCount(p.slug)+(en?(newsCount(p.slug)===1?' story':' stories'):' 篇报道')+' →</a>':''}
        </div>
        <div class="libBlockActions">
          <button type="button" class="nx-act nx-act--primary" data-nx-detail="${esc(p.slug)}">${en?"Details":"查看详情"}</button>
          <button type="button" class="nx-act nx-act--save" data-nx-save="${esc(p.slug)}" aria-pressed="false" aria-label="${en?"Save":"收藏"} ${esc(p.name)}">${icon('save')}</button>
        </div>
      </div>
    </article>`;
  }

  return items.length ? `<div class="${layout==='list'?'libRows':'libBlocks'}">${items.map(projectItemHtml).join('')}</div>` : '';
}

export function relatedPanel(data: V5Data, rows: V5News[], selected: string, filters = {env:'',type:'',lang:''}) {
  const eco = data.overview.eco;
  const en = data.lang === 'en';
  const counts = new Map<string,number>();
  for (const n of rows) if(n.relatedSlug) counts.set(n.relatedSlug,(counts.get(n.relatedSlug)||0)+1);
  const projects = data.projects.filter(p => (!filters.env || p.env.includes(filters.env)) &&
    (!filters.type || p.types.includes(filters.type)) && (!filters.lang || p.language === filters.lang))
    .sort((a,b)=>(counts.get(b.slug)||0)-(counts.get(a.slug)||0));
  const params = new URLSearchParams();
  if (filters.env) params.set('env', filters.env);
  if (filters.type) params.set('type', filters.type);
  if (selected) params.set('project', selected);
  const index = projects.map(p=>{
    const count = counts.get(p.slug);
    const action = p.slug === selected ? `<button data-clear-project>${en?'Clear':'清除'} ×</button>`
      : count ? `<button data-only="${esc(p.slug)}">${count} ${en?(count===1?'story':'stories'):'条报道'} ›</button>` : '';
    return `<div class="ecoIndexRow"><button data-nx-detail="${esc(p.slug)}">${esc(p.name)} ↗</button>${action || `<small>${esc(p.language)}</small>`}</div>`;
  }).join('');
  const list = `<details class="sidePanel ecoIndex" open><summary>${en?'Project index':'项目库索引'} · ${projects.length}</summary>
    ${index || (en?'No matching projects':'没有匹配的项目')}
    <a href="${en?'/en':''}/projects${params.size?'?'+esc(params.toString()):''}">${en?'Project library':'浏览项目库'} →</a></details>`;
  const metrics = `<details class="sidePanel ecoBoard" open>
    <summary>${en?'Open source activity':'开源生态'} <small>${en?'Library':'全库'} · ${esc(data.snapshotDate)}</small></summary>
    ${eco.weekly.length ? `<div class="ecoTotal"><b>${fmtNum(eco.totalCommits)}</b><span>${en?'commits · 52 weeks':'次提交 · 近 52 周'}</span></div>
      ${ecoBarsSvg(eco.weekly,data.lang,eco.weekEnd)}
      <small>${en?'Repositories':'覆盖仓库'} ${eco.validWeeks} / ${eco.repositories}</small>` : ''}
    ${eco.langs.length ? `<section class="ecoSub"><h3>${en?'Average language mix':'仓库平均语言构成'} · ${eco.validLanguages}</h3>
      <div class="ecoLangs">${eco.langs.map(l=>`<div class="ecoLangRow"><span>${esc(l.name)}</span><div class="ecoLangBar"><i style="width:${l.pct}%"></i></div><b>${l.pct}%</b></div>`).join('')}</div></section>` : ''}
    ${eco.envs.length ? `<section class="ecoSub"><h3>${en?'Projects by environment':'部署环境 · 项目数'}</h3>
      <div class="ecoEnvRow">${eco.envs.map(e=>`<span>${esc(envLabel(e.name,data.lang))} <b>${e.count}</b></span>`).join('')}</div></section>` : ''}
    </details>`;
  return selected ? list + metrics : metrics + list;
}
