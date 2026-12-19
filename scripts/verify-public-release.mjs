#!/usr/bin/env node
// Public GETs only. Exit 0 covers this probe, not migration, scheduling or browser acceptance.
import { parseArgs, promisify, isDeepStrictEqual } from 'node:util';
import { execFile } from 'node:child_process';
import { matchingEditions } from './news/audit.mjs';

const run = promisify(execFile);
const { values: args } = parseArgs({ options: {
  url: { type: 'string' }, version: { type: 'string' }, since: { type: 'string' },
  catalog: { type: 'string' }, news: { type: 'string', default: 'auto' },
} });
const target = URL.canParse(args.url) && new URL(args.url);
const catalog = args.catalog?.split(',').sort() || [];
const validDay = day => /^\d{4}-\d{2}-\d{2}$/.test(day) &&
  Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day);
const today = new Date().toISOString().slice(0,10);
if (!target || target.href !== target.origin + '/' ||
    !(target.protocol === 'https:' || (target.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(target.hostname))) ||
    !args.version?.trim() || !validDay(args.since) || args.since > today ||
    !catalog.length || catalog.some(slug => !/^[\w-]+$/.test(slug)) ||
    new Set(catalog).size !== catalog.length || !['auto','empty','linked'].includes(args.news)) {
  console.error('Usage: node scripts/verify-public-release.mjs --url ORIGIN --version DISPLAY_VERSION --since YYYY-MM-DD --catalog slug,slug [--news auto|empty|linked]');
  process.exit(2);
}
const checks = [];
function check(name, pass, info) {
  checks.push({ name, pass: Boolean(pass), info });
}

async function read(path, type = 'json', expected = 200) {
  const { stdout } = await run('curl', ['-q','--silent','--show-error','--max-time','15',
    '--write-out','\n%{http_code} %{content_type}', '--url', target.origin + path],
  { maxBuffer: 8 * 1024 * 1024 });
  const offset = stdout.lastIndexOf('\n');
  const [code, mime] = stdout.slice(offset+1).split(/[ ;]/);
  if (![expected].flat().includes(+code) || mime !== (type === 'json' ? 'application/json' : 'text/html')) {
    throw new Error('HTTP ' + code + ' ' + mime + ', expected ' + expected + ' ' + type);
  }
  const body = stdout.slice(0,offset);
  if (type === 'html') {
    const match = /<script\b[^>]*\bid=["']nx-home-data["'][^>]*>([\s\S]*?)<\/script>/i.exec(body);
    if (!match) throw new Error('missing nx-home-data');
    const page = JSON.parse(match[1]);
    if (path.endsWith('/news') && page.news.length) {
      const feed = body.match(/<div\b[^>]*id="v5FeedList"[^>]*>\s*<article\b[^>]*class="(hlItem|feedItem)\b/);
      const curated = page.news.filter(item => item.headline).length;
      const expected = curated === page.news.length || (curated >= 3 && page.news.some(n => n.headline && n.kind !== 'release')) ? 'hlItem' : 'feedItem';
      check(path + ' first article', feed?.[1] === expected, {expected, actual: feed?.[1] ?? 'empty'});
    }
    return page;
  }
  const result = JSON.parse(body);
  if (Array.isArray(expected) && result.ok !== (+code === 200)) throw new Error('Unexpected status in JSON');
  return result;
}
async function inspect(name, fn) {
  try { await fn(); }
  catch (error) { check(name, false, error.message.slice(0,180)); }
}
await inspect('health', async () => {
  const data = await read('/api/health');
  check('health', data.ok === true && data.version === args.version, data.version);
});

const paths = lang => lang === 'zh' ? ['/','/news','/projects'] : ['/en','/en/news','/en/projects'];
const detail = (lang,id) => '/api/oss/news/' + encodeURIComponent(id) + '?lang=' + lang;
for (const lang of ['zh','en']) {
  const prefix = lang + '.';
  const seedId = lang + '-immich-library-guide';
  await inspect(prefix + 'demo-detail', async () => {
    const denied = await read(detail(lang,seedId), 'json', 404);
    check(prefix + 'demo-detail', denied.ok === false && denied.error === 'not_found', 'HTTP 404');
  });
  await inspect(prefix + 'catalog', async () => {
    const data = await read('/api/oss/home?lang=' + lang);
    check(prefix + 'source', data.ok === true && data.lang === lang && !data.degraded &&
      data.projectsSource === 'd1' && data.newsSource === 'd1',
      {projects:data.projectsSource,news:data.newsSource,degraded:Boolean(data.degraded)});
    const ids = data.projects.map(p => p.slug).sort();
    check(prefix + 'projects', isDeepStrictEqual(ids,catalog), ids);
    const stale = data.projects.filter(p => p.source !== 'd1' || !validDay(p.snapshotDate) ||
      p.snapshotDate < args.since || p.snapshotDate > today);
    check(prefix + 'freshness', !stale.length, stale.map(p => p.slug));
    const news = data.news;
    const linked = news.find(item => item.kind === 'release' && item.relatedSlug) || news.find(item => item.relatedSlug);
    const matchesMode = args.news === 'auto' || (args.news === 'empty' ? !news.length : Boolean(linked));
    check(prefix + 'news', matchesMode && new Set(news.map(n => n.id)).size === news.length &&
      news.every(n => n.source_kind === 'd1' && n.locale === lang && n.title?.trim() &&
        /^[\w.:-]{1,128}$/.test(n.id) && !['.','..',seedId].includes(n.id) &&
        (!n.relatedSlug || ids.includes(n.relatedSlug))), {count:news.length,linked:Boolean(linked)});
    for (const path of paths(lang)) {
      await inspect(path, async () => {
        const page = await read(path,'html');
        check(path, page.lang === lang && page.newsSource === data.newsSource &&
          page.projectsSource === data.projectsSource && !page.degraded &&
          isDeepStrictEqual(page.projects,data.projects) && isDeepStrictEqual(page.news,data.news),
          'embedded projects and news vs public API');
      });
    }
    const opposite = lang === 'en' ? 'zh' : 'en';
    const second = await read('/api/oss/home?lang=' + opposite);
    const samples = new Set([linked, news.find(i => i.translatedFrom), news.find(i => i.kind === 'feed' && !i.translatedFrom), news[0]]);
    for (const sample of samples) {
      if (!sample || !/^[\w.:-]{1,128}$/.test(sample.id) || ['.','..'].includes(sample.id)) continue;
      const result = await read(detail(lang,sample.id));
      const item = result.item;
      const sameItem = (a,b) => a?.source_kind === 'd1' && a.locale === b.locale && a.id === b.id &&
        a.kind === b.kind && a.title === b.title && a.url === b.url && a.translatedFrom === b.translatedFrom &&
        (a.relatedSlug || '') === (b.relatedSlug || '');
      check(prefix + 'detail', result.ok === true && sameItem(item,sample) &&
        (sample.kind !== 'release' || Boolean(item.body?.trim())) &&
        (!sample.translatedFrom || (!item.body && !item.opinion && !item.note)), sample.id);
      const otherSample = second.news.find(n => n.id === sample.id);
      // Lists are individually ranked and capped. An unlisted counterpart can still have a public detail.
      const mayBePending = !otherSample && sample.kind === 'feed' && !sample.translatedFrom;
      const other = await read(detail(opposite,sample.id),'json',mayBePending ? [200,404] : 200);
      check(prefix + 'other-edition', other.ok === true
        ? other.item?.source_kind === 'd1' && other.item.title?.trim() && matchingEditions(item,other.item) &&
          (!otherSample || sameItem(other.item,otherSample)) &&
          (item.translatedFrom ? item.originalTitle === other.item.title :
            !other.item.translatedFrom || other.item.originalTitle === item.title)
        : mayBePending && other.ok === false && other.error === 'not_found', sample.id);
    }
  });
}
const failed = checks.filter(c => !c.pass).map(c => c.name);
console.log(JSON.stringify({ origin:target.origin, at:new Date().toISOString(), version:args.version,
  since:args.since, mode:args.news, ok:!failed.length, failed, checks }, null, 2));
process.exitCode = failed.length ? 1 : 0;
