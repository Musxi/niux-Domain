// Manual CI check. No access to the site, D1, CMS or cron credentials.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';

const dir = process.env.RUNNER_TEMP;
const site = 'smoke';
const items = [
  {seq:1,id:'en-title',title:'OpenWrt releases v1.2.3',brief:'The new release improves the network settings page.',target:'zh',preserve:['OpenWrt','v1.2.3']},
  {seq:2,id:'zh-title',title:'开源项目发布新版本',brief:'本次更新改进了对多个数据库的支持。',target:'en',preserve:[]},
  {seq:3,id:'repo',title:'immich-app/immich',brief:'Back up photos and videos to your own server.',target:'zh',preserve:['immich-app/immich']},
];
await writeFile(join(dir,'news-plan.json'),JSON.stringify({site,items}),{mode:0o600,flag:'wx'});
const start = performance.now();
await import('./translate.mjs');
const results = JSON.parse(await readFile(join(dir,'news-translated.json'),'utf8'));
assert.equal(results.site,site);
assert.equal(results.items.length,items.length);
for (const source of items) {
  const item = results.items.find(item => item.id === source.id);
  assert.equal(item.seq,source.seq);
  assert.equal(item.target,source.target);
  assert.ok(item.brief);
  assert.equal(/\p{Script=Han}/u.test(item.brief),item.target === 'zh');
  for (const token of source.preserve) assert.ok(item.title.includes(token));
}
console.log('Both language directions passed in ' + Math.ceil((performance.now()-start)/1000) + 's');
