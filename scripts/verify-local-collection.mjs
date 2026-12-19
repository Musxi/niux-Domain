import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const file = join(mkdtempSync(join(tmpdir(), 'oss-plan-')), 'plan.json');
async function post(body) {
  const response = await fetch('http://127.0.0.1:4393/api/admin/oss/sync', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { connection: 'close', authorization: 'Bearer local-rc-test-only', 'content-type': 'application/json' }, body
  });
  assert.equal(response.status, 200);
  return response.json();
}
const seen = new Set();
let afterSlug = null;
let total = 0;
do {
  assert(!seen.has(afterSlug) && seen.size < 10);
  seen.add(afterSlug);
  const plan = await post(JSON.stringify({plan:true, limit:3, afterSlug}));
  writeFileSync(file, JSON.stringify(plan));
  const body = execFileSync(process.execPath, ['scripts/prepare-oss-batch.mjs', file, afterSlug || ''],
    {stdio:['ignore','pipe','inherit'], maxBuffer: 3000000, timeout: 150000});
  const result = await post(body);
  console.log(JSON.stringify({ repos:plan.repos, ...result }));
  assert(result.ok && !result.pending.length && !result.failed.length && result.processed === result.captured);
  total += result.captured;
  afterSlug = result.nextCursor;
} while (afterSlug);
assert.equal(total, 10);
