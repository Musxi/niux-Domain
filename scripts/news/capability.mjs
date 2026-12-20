import { appendFile } from 'node:fs/promises';

const res = await fetch(new URL('/api/health', process.env.NIUX_SITE_URL), {
  redirect: 'error', signal: AbortSignal.timeout(15000)
});
if (!res.ok) throw new Error('News capability probe failed: ' + res.status);
const health = await res.json();
if (!health.ok) throw new Error('Unhealthy production environment');
const ready = health.newsContract === 1;
if (!ready) console.warn('::warning::News contract pending deployment. Skipping translation and edition audit.');
await appendFile(process.env.GITHUB_OUTPUT, 'ready=' + ready + '\n');
