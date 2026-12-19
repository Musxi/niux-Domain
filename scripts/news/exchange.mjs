// The network steps run separately from the translation engine. No editorial or login credentials are passed to the model.
import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { join } from 'node:path';

const { NIUX_SITE_URL, CRON_SECRET, RUNNER_TEMP } = process.env;
const plan = process.argv[2] === 'plan';
if (!['plan','publish'].includes(process.argv[2]) || !CRON_SECRET || !RUNNER_TEMP) throw new Error('Missing operation, credentials or runner directory');
const target = new URL('/api/admin/intelligence/translations',NIUX_SITE_URL);
if (target.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(target.hostname)) throw new Error('Expected HTTPS');
const payload = plan ? '{"plan":true}' : await readFile(join(RUNNER_TEMP,'news-translated.json'),'utf8');
const response = await fetch(target,{
  method:'POST', headers:{'Content-Type':'application/json', Authorization:'Bearer '+CRON_SECRET},
  body:payload, redirect:'error', signal:AbortSignal.timeout(25000),
});
if (!response.ok) throw new Error('Translation exchange failed with HTTP ' + response.status);
const value = await response.json();
if (value.ok !== true) throw new Error('Invalid translation response');
if (plan) {
  if (!Array.isArray(value.items) || !value.site || value.items.length > 96) throw new Error('Invalid plan');
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, 'count=' + value.items.length + '\n');
  await writeFile(join(RUNNER_TEMP,'news-plan.json'), JSON.stringify(value), {mode:0o600});
  console.log('Translation candidates: '+value.items.length);
} else {
  const requested = JSON.parse(await readFile(join(RUNNER_TEMP,'news-plan.json'),'utf8')).items.length;
  if (![value.applied,value.withheld].every(n => Number.isInteger(n) && n >= 0) ||
      value.applied + value.withheld !== JSON.parse(payload).items.length || value.applied > requested)
    throw new Error('Invalid translation result');
  const message = 'Translations applied: ' + value.applied + '/' + requested + ', withheld: ' + (requested-value.applied);
  console.log((requested > value.applied ? '::warning::' : '') + message);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, message + '\n');
  if (requested && !value.applied) throw new Error('No valid translations returned. Check language and name validation.');
}
