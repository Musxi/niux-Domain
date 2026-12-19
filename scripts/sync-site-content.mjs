import { readFile } from 'node:fs/promises';
const { NIUX_SITE_URL, CRON_SECRET } = process.env;
if (!NIUX_SITE_URL || !CRON_SECRET) throw new Error('Missing content sync configuration');
const url = new URL('/api/admin/site-content', NIUX_SITE_URL);
if (url.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(url.hostname)) throw new Error('HTTPS required');
const body = await readFile(process.argv[2] || 'site-content.json', 'utf8');
const { revision } = JSON.parse(body);
const response = await fetch(url, { method: 'POST', redirect: 'error',
  headers: { authorization: 'Bearer ' + CRON_SECRET, 'content-type': 'application/json' },
  body, signal: AbortSignal.timeout(30000) });
const result = await response.json();
if (!response.ok || !result.ok || result.revision !== revision) {
  throw new Error('Content sync failed ' + response.status + ' ' + (result.code || 'unexpected response'));
}
console.log('Content revision verified', revision);
