// Runs on the Actions runner. Only send selected fields from public repositories to NIUX.
import { readFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { execFileSync } from 'node:child_process';

const [planFile, cursor] = process.argv.slice(2);
const plan = JSON.parse(await readFile(planFile, 'utf8'));
if (!plan.ok) throw new Error('OSS planning failed');
const batch = {};
const origin = 'https://api.github.com';
const headers = { 'User-Agent': 'niux-oss-maintenance', Accept: 'application/vnd.github+json' };
if (process.env.GH_TOKEN) headers.Authorization = 'Bearer ' + process.env.GH_TOKEN;
else if (!process.env.NIUX_LOCAL_GH_CLI) throw new Error('Missing runner token');

async function read(path, select) {
  const url = origin + path;
  for (let attempt = 0; attempt < 4; attempt++) {
    let data;
    if (headers.Authorization) {
      const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(20000) });
      if (response.status === 202 && attempt < 3) {
        await wait(3000 * (attempt + 1));
        continue;
      }
      if (response.status !== 200) {
        batch[url] = { status: response.status };
        console.error('GitHub', path, response.status);
        return;
      }
      data = await response.json();
    } else {
      data = JSON.parse(execFileSync('gh', ['api', path], {encoding:'utf8',maxBuffer:2000000}));
    }
    batch[url] = { status: 200, data: select(data) };
    return;
  }
}

function readme(row, repo) {
  if (row.encoding !== 'base64' || !row.download_url?.startsWith('https://raw.githubusercontent.com/' + repo + '/')) {
    throw new Error('Unexpected README source');
  }
  const text = Buffer.from(row.content, 'base64').toString('utf8').slice(0, 64000);
  const features = text.split(/^#{1,3} [^\n]*(?:features|主要功能|功能特性)[^\n]*$/im)[1]
    ?.split(/^#/m)[0].split('\n').filter(line => /^[-*] /.test(line))
    .map(line => line.slice(2).replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*\x60]/g,'').trim())
    .filter(line => line.length >= 10 && line.length <= 160 && !/[<>]|https?:/i.test(line)).slice(0,3) || [];
  const images = [];
  for (const match of text.matchAll(/!\[([^\]]*)\]\(([^)\s]+)\)|<img\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>/gi)) {
    if (!/screenshot|dashboard|preview|截图/i.test(match[0])) continue;
    const url = new URL(match[2] || match[3], row.download_url);
    if (url.href.startsWith('https://raw.githubusercontent.com/' + repo + '/') &&
        /\.(png|jpe?g|webp)$/i.test(url.pathname) && !url.search && !url.hash) images.push(url.href);
    if (images.length === 3) break;
  }
  return {features, images};
}

function metadata(row) {
  if (row.private !== false) throw new Error('Expected a public repository');
  const { full_name, html_url, name, description, topics, stargazers_count, language,
    forks_count, open_issues_count, updated_at, pushed_at, archived } = row;
  return { full_name, html_url, name, description, topics, stargazers_count, language,
    forks_count, open_issues_count, updated_at, pushed_at, archived, license: {spdx_id:row.license?.spdx_id} };
}

if (Array.isArray(plan.repos) && plan.repos.length <= 3) {
  for (const repo of plan.repos) {
    if (!/^[\w-]+\/[\w.-]+$/.test(repo) || /\/\.{1,2}$/.test(repo)) throw new Error('Invalid repository');
    const root = '/repos/' + repo;
    await read(root, metadata);
    if (batch[origin + root].status !== 200) continue;
    try {
      await read(root + '/readme', row => readme(row, repo));
    } catch (error) {
      console.warn('README unavailable', repo, error.message);
    }
    await read(root + '/languages', data => data);
    await read(root + '/stats/commit_activity', data => data);
    await read(root + '/releases?per_page=1', data => data.map(({tag_name,published_at}) => ({tag_name,published_at})));
    for (const page of [1,2]) await read(root + '/stargazers/history?per_page=30&page=' + page, data => data);
  }
} else if (Array.isArray(plan.queries) && plan.queries.length <= 4) {
  for (const query of plan.queries) {
    await read('/search/repositories?' + query, data => ({items:data.items.filter(row => !row.private).map(metadata)}));
  }
} else throw new Error('Invalid OSS plan');
process.stdout.write(JSON.stringify({ limit:3, afterSlug:cursor || null, batch }));
