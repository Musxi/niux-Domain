import { appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const day = 86400000;
const dateAt = (ms, offset = 0) => new Date(ms + offset * 3600000).toISOString().slice(0,10);
const han = /\p{Script=Han}/u;
function validUrl(url) {
  if (!URL.canParse(url)) return false;
  const u = new URL(url);
  return ['https:','http:'].includes(u.protocol) && !u.username && !u.password;
}

export function inspectEdition(lang, data, html, now = Date.now()) {
  const failures = new Set();
  const require = (condition, message) => { if (!condition) failures.add(message); };
  const items = Array.isArray(data?.news) ? data.news : [];
  const projects = new Map((data?.projects || []).map(p => [p.slug,p]));
  require(data?.ok === true && data.lang === lang && data.projectsSource === 'd1' &&
    data.newsSource === 'd1' && !data.degraded, 'live data unavailable');
  require(projects.size > 0, 'empty library');
  for (const p of projects.values()) {
    require(p.source === 'd1' && p.snapshotDate >= dateAt(now-day) && p.snapshotDate <= dateAt(now), 'stale project snapshots');
  }
  const feed = items.filter(n => n.kind === 'feed');
  const releases = items.filter(n => n.kind === 'release');
  const unknown = items.length-feed.length-releases.length;
  const translated = feed.filter(n => n.translatedFrom);
  const linked = items.filter(n => n.relatedSlug);
  const featured = items.filter(n => n.headline);
  require(items.length >= 3, 'fewer than 3 stories');
  require(feed.some(n => n.isoDate >= dateAt(now-2*day,8)), 'no recent Feed stories');
  require(linked.length > 0, 'no stories linked to library');
  require(new Set(items.map(n => n.id)).size === items.length, 'duplicate story');
  for (const n of items) {
    require(n.locale === lang && n.source_kind === 'd1' && ['feed','release'].includes(n.kind), 'wrong data source or locale');
    require(validUrl(n.url) && n.source && n.title?.trim() && !/^(?:Article URL:|Comments URL:|Read more$|点击查看原文)/i.test(n.title), 'missing or invalid source or title');
    require(Number.isFinite(Date.parse(n.isoDate)) && n.isoDate <= dateAt(now,8), 'invalid story date');
    require([n.title,n.brief,n.body].filter(Boolean).every(value => readable(value,lang)), 'language mismatch');
    if (n.translatedFrom) require(n.translatedFrom === (lang === 'zh' ? 'en' : 'zh') &&
      !n.editorial && !n.opinion && !n.note && !n.headline, 'translation presented as original or editorial');
    const p = projects.get(n.relatedSlug);
    if (n.relatedSlug) require(p, 'missing linked project');
    if (n.kind === 'release') {
      require(p?.release && p.release.date === n.isoDate && !p.repoUrl.includes('/tree/') &&
        n.url === 'https://github.com/' + p.repo + '/releases/tag/' + p.release.tag &&
        (!n.headline || !p.release.prerelease), 'release does not match project snapshot');
    }
  }
  const selected = featured.length > 0 ? featured : items;
  const first = html.match(/<div\b[^>]*id="v5FeedList"[^>]*>\s*<article\b[^>]*class="(hlItem|feedItem)\b[^>]*>([\s\S]*?)<\/article>/);
  const firstId = first?.[2].match(/data-news-id="([^"]+)"/)?.[1];
  require(firstId && firstId === selected[0]?.id && first[1] === (selected === featured ? 'hlItem' : 'feedItem'), 'empty or inconsistent default news list');
  return {lang, total:items.length, feed:feed.length, translated:translated.length, releases:releases.length, unknown,
    linked:linked.length, featured:featured.length, firstId, failures:[...failures]};
}

export function matchingEditions(a,b) {
  if (!a || !b || a.id !== b.id || a.url !== b.url || (a.relatedSlug || '') !== (b.relatedSlug || '') ||
      a.kind !== b.kind || !['zh','en'].includes(a.locale) || b.locale !== (a.locale === 'zh' ? 'en' : 'zh')) return false;
  if (a.kind === 'release') return !a.translatedFrom && !b.translatedFrom;
  return a.kind === 'feed' && (a.translatedFrom
    ? a.translatedFrom === b.locale && !b.translatedFrom
    : b.translatedFrom === a.locale);
}

export function coverage(zh, en) {
  const originals = [...zh,...en].filter(n => !n.translatedFrom);
  const translations = new Map([...zh,...en].filter(n => n.translatedFrom).map(n => [n.id,n]));
  const matches = originals.filter(n => matchingEditions(n,translations.get(n.id)));
  return {total:originals.length, paired:matches.length, ok:originals.length > 0 && matches.length >= originals.length * 0.8};
}

function readable(value,lang) {
  const text = value.replace(/https?:\/\/\S+|[\w.-]+\/[\w.-]+/gi,'');
  return lang === 'zh' ? /\p{Script=Han}.*\p{Script=Han}/su.test(text) : !han.test(text) && /[a-z]{2}/i.test(text);
}

async function audit(lang) {
  const load = async (path, json = true) => {
    const response = await fetch(new URL(path, process.env.NIUX_SITE_URL), {
      redirect:'error', signal:AbortSignal.timeout(18000), headers:{'Cache-Control':'no-cache'},
    });
    if (!response.ok) throw new Error('Public GET failed: HTTP ' + response.status);
    return json ? response.json() : response.text();
  };
  const [data,html] = await Promise.all([load('/api/oss/home?lang=' + lang),load(lang === 'zh' ? '/news' : '/en/news', false)]);
  const report = inspectEdition(lang,data,html);
  const sample = data.news.find(n => n.id === report.firstId);
  if (sample && /^[\w.:-]{1,128}$/.test(sample.id) && !['.','..'].includes(sample.id)) {
    const detail = await load('/api/oss/news/' + encodeURIComponent(sample.id) + '?lang=' + lang);
    if (!detail.ok || detail.item?.locale !== lang || detail.item.id !== sample.id ||
        (detail.item.body && !readable(detail.item.body,lang)) || detail.item.url !== sample.url || detail.item.title !== sample.title) report.failures.push('first story detail mismatch');
  }
  return {...report, stories:data.news.filter(n => n.kind === 'feed')};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const langs = ['zh','en'];
  const results = await Promise.allSettled(langs.map(audit));
  const summary = ['## Public content audit',''];
  for (const [i,result] of results.entries()) {
    const lang = langs[i];
    if (result.status === 'fulfilled') {
      const {total,feed,translated,releases,unknown,featured,linked} = result.value;
      const line = lang + ' — ' + total + ' stories, ' + feed + ' Feed (' + translated + ' translated), ' + releases +
        ' releases, ' + unknown + ' unknown, ' + featured + ' featured, ' + linked + ' linked';
      console.log(line);
      summary.push('- ' + line);
    }
    const errors = result.status === 'fulfilled' ? result.value.failures : ['public response unreadable or unavailable'];
    for (const error of errors) {
      if (['no recent Feed stories','no stories linked to library','fewer than 3 stories','stale project snapshots'].includes(error)) {
        console.warn('::warning::' + lang + ' ' + error);
        summary.push('- ⚠ ' + lang + ' ' + error);
        continue;
      }
      console.error('::error::' + lang + ' ' + error);
      summary.push('- ' + lang + ' failed: ' + error);
      process.exitCode = 1;
    }
  }
  if (results.every(r => r.status === 'fulfilled')) {
    const {total,paired,ok} = coverage(results[0].value.stories, results[1].value.stories);
    const line = 'Feed stories available in both editions: ' + paired + '/' + total;
    summary.push('- ' + line);
    console.log(line);
    if (!ok) {
      console.warn(total ? '::warning::Less than 80% of Feed originals have matching translations' : '::warning::No Feed originals');
    }
  }
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY,summary.join('\n')+'\n');
}
